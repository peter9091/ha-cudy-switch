"""Topologie aus erfundenen MAC-Tabellen, Router-Erkennung und WebSocket-Befehl."""

from pathlib import Path
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from custom_components.cudy_switch.topologie import Netz, standard_gateway, topologie
from custom_components.cudy_switch.websocket import registrieren
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

from .test_uplinks import _einrichten

A, B, C = "0200000000a1", "0200000000b1", "0200000000c1"
ROUTER, PC, TV, HANDY, NAS, AP, FUNK, KAMERA = (f"0200000000{i:02}" for i in range(1, 9))
NAMEN = {
    A: "Switch A", B: "Switch B", C: "Switch C", ROUTER: "Router", PC: "PC", TV: "TV",
    HANDY: "Handy", NAS: "NAS", AP: "Access Point", FUNK: "Garten", KAMERA: "Kamera",
}
# A Port 8 - Port 5 B Port 7 - Router - Port 1 C; Access Point an B Port 1, Garten per WLAN am Router
TABELLEN = {
    A: {2: [PC], 8: [B, C, ROUTER, TV, HANDY, AP, NAS, FUNK, KAMERA]},
    B: {1: [AP, HANDY], 3: [NAS], 5: [A, PC], 7: [C, ROUTER, TV, FUNK, KAMERA]},
    C: {1: [A, B, ROUTER, PC, HANDY, AP, NAS, FUNK, KAMERA], 3: [TV]},
}


def _netz(tabellen: dict = TABELLEN, **angaben) -> Netz:
    return Netz(tabellen, dict(NAMEN), **angaben)


def _kurz(k: dict) -> tuple:
    """(Name, Port am Elternknoten, eigener Port, Geraete, Kinder) zum Vergleichen."""
    return (
        k["name"], k["parent_port"], k["port"], [g["name"] for g in k["devices"]],
        [_kurz(c) for c in k["children"]],
    )


def test_baum() -> None:
    netz = _netz(funk={FUNK: True, KAMERA: True, HANDY: True}, haengt_an={KAMERA: FUNK})
    baum = topologie(netz, ROUTER)
    assert _kurz(baum) == (
        "Router", None, None, [],
        [
            ("Switch B", None, 7, ["NAS"], [
                ("Access Point", 1, None, ["Handy"], []),
                ("Switch A", 5, 8, ["PC"], []),
            ]),
            ("Switch C", None, 1, ["TV"], []),
            ("Garten", None, None, ["Kamera"], []),
        ],
    )
    assert baum["children"][2]["wireless"] is True
    assert baum["children"][0]["wireless"] is False


def test_ohne_tracker_haengt_der_rest_am_router() -> None:
    baum = topologie(_netz(), ROUTER)
    assert [g["name"] for g in baum["devices"]] == ["Garten", "Kamera"]
    assert len(baum["children"]) == 2


@pytest.mark.parametrize("router", [None, "0200000000ff"])
def test_unbekannter_router(router: str | None) -> None:
    baum = topologie(_netz(), router)
    assert (baum["type"], baum["name"]) == ("switch", "Switch B")
    assert {k["name"] for k in baum["children"]} >= {"Switch A", "Switch C"}


def test_kette_aus_drei_switchen() -> None:
    tabellen = {A: {1: [ROUTER], 2: [B, C, PC]}, B: {1: [ROUTER, A], 2: [C, PC]}, C: {1: [ROUTER, A, B], 2: [PC]}}
    assert _kurz(topologie(_netz(tabellen), ROUTER)) == (
        "Router", None, None, [],
        [("Switch A", None, 1, [], [("Switch B", 2, 1, [], [("Switch C", 2, 1, ["PC"], [])])])],
    )


def test_stiller_switch_wird_ueber_seine_geraete_gefunden() -> None:
    tabellen = {A: {1: [ROUTER], 2: [PC]}, B: {1: [ROUTER, A], 2: [PC]}}
    oben = topologie(_netz(tabellen), ROUTER)["children"][0]
    assert _kurz(oben) == ("Switch A", None, 1, [], [("Switch B", 2, 1, ["PC"], [])])


def test_mehrere_geraete_ohne_access_point() -> None:
    kind = topologie(_netz({A: {1: [ROUTER], 2: [PC, TV]}}), ROUTER)["children"][0]["children"][0]
    assert (kind["type"], kind["name"], len(kind["devices"])) == ("group", None, 2)


def test_zwei_macs_mit_gleichem_namen_sind_ein_geraet() -> None:
    netz = _netz({A: {1: [ROUTER], 2: [PC, TV]}})
    netz.namen[TV] = "PC"
    schalter = topologie(netz, ROUTER)["children"][0]
    assert [(g["name"], g["port"]) for g in schalter["devices"]] == [("PC", 2)]


def test_repeater_per_wlan_hinter_access_point() -> None:
    netz = _netz(
        {A: {1: [ROUTER], 2: [AP, FUNK, KAMERA, HANDY]}},
        funk={FUNK: True, KAMERA: True, HANDY: True},
        haengt_an={KAMERA: FUNK, HANDY: AP},
    )
    kasten = topologie(netz, ROUTER)["children"][0]["children"]
    assert [_kurz(k) for k in kasten] == [
        ("Access Point", 2, None, ["Handy"], [("Garten", None, None, ["Kamera"], [])])
    ]


def test_namenlose_mac_des_nachbarswitches_fehlt() -> None:
    fremd = "0200000000b2"
    baum = topologie(_netz({A: {1: [ROUTER], 2: [B, fremd]}, B: {1: [ROUTER, A]}}), ROUTER)
    assert baum["children"][0]["devices"] == []


def test_ohne_switch() -> None:
    assert topologie(_netz({}), ROUTER) is None


ROUTE = "Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\n"
ARP = "IP address HW type Flags HW address Mask Device\n"


@pytest.mark.parametrize(
    ("route", "arp", "erwartet"),
    [
        ("e0 00000000 010200C0 0003 0 0 100 0 0 0 0\n", "192.0.2.1 0x1 0x2 02:00:00:00:00:01 * e0\n", ("192.0.2.1", ROUTER)),
        # Zwei Wege: der mit der kleineren Metrik gilt
        (
            "w0 00000000 020200C0 0003 0 0 600 0 0 0 0\ne0 00000000 010200C0 0003 0 0 100 0 0 0 0\n",
            "192.0.2.2 0x1 0x2 02:00:00:00:00:02 * w0\n192.0.2.1 0x1 0x2 02:00:00:00:00:01 * e0\n",
            ("192.0.2.1", ROUTER),
        ),
        ("e0 00000000 010200C0 0003 0 0 100 0 0 0 0\n", "192.0.2.1 0x1 0x0 00:00:00:00:00:00 * e0\n", None),
        ("e0 000200C0 00000000 0001 0 0 100 0 0 0 0\n", "", None),
        ("kaputt\n", "", None),
    ],
)
def test_standard_gateway(tmp_path: Path, route: str, arp: str, erwartet: tuple | None) -> None:
    (tmp_path / "route").write_text(ROUTE + route)
    (tmp_path / "arp").write_text(ARP + arp)
    assert standard_gateway(tmp_path) == erwartet


def test_standard_gateway_ohne_linux(tmp_path: Path) -> None:
    assert standard_gateway(tmp_path) is None


async def test_port_mac_erscheint_nicht_am_router(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, caplog: pytest.LogCaptureFixture
) -> None:
    """Nur A, das unter B haengt, sieht die Port-MAC von B (Haupt-MAC + 5) an seinem Uplink."""
    assert await async_setup_component(hass, "websocket_api", {})
    registrieren(hass)
    client = await hass_ws_client(hass)
    await _einrichten(
        hass, {A: {2: [PC], 8: [B, "0200000000b6", ROUTER]}, B: {5: [A, PC], 7: [ROUTER]}}
    )
    await client.send_json_auto_id({"type": "cudy_switch/topology", "router": ROUTER})
    antwort = (await client.receive_json())["result"]
    assert _kurz(antwort["tree"]) == (
        "Router", None, None, [], [("Switch B", None, 7, [], [("Switch A", 5, 8, ["PC"], [])])],
    )
    assert set(antwort["device_ids"]) == {A, B}
    assert "deprecated" not in caplog.text


async def test_websocket(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    for name, mac, ziel, art in (("Garten", FUNK, "Router", "WLAN"), ("Kamera", KAMERA, "Garten", "WLAN")):
        hass.states.async_set(
            f"device_tracker.{name.lower()}", "home",
            {"mac": mac, "friendly_name": name, "connected_to": ziel, "connection_type": art},
        )
    # Vor den Switchen, denn der Testaufbau meldet Frontend und Webserver nur als geladen
    assert await async_setup_component(hass, "websocket_api", {})
    registrieren(hass)
    client = await hass_ws_client(hass)
    await _einrichten(hass, TABELLEN)

    async def fragen(**angaben) -> dict:
        await client.send_json_auto_id({"type": "cudy_switch/topology", **angaben})
        return (await client.receive_json())["result"]

    with patch(
        "custom_components.cudy_switch.websocket.standard_gateway",
        return_value=("192.0.2.1", ROUTER),
    ):
        antwort = await fragen()
        gewaehlt = await fragen(router="02:00:00:00:00:02")
    assert antwort["router_ip"] == "192.0.2.1"
    assert set(antwort["device_ids"]) == {A, B, C}
    assert antwort["tree"]["name"] == "Router"
    garten = antwort["tree"]["children"][-1]
    assert (garten["name"], garten["wireless"]) == ("Garten", True)
    assert garten["devices"] == [{"name": "Kamera", "port": None, "wireless": True}]
    assert {"value": "02:00:00:00:00:01", "label": "Router"} in antwort["candidates"]
    assert (gewaehlt["tree"]["mac"], gewaehlt["router_ip"]) == (PC, None)
