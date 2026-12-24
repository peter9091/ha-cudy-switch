"""Erkennung der Verbindungen zwischen mehreren Switchen; alle Werte sind erfunden."""

from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, mock_restore_cache

from custom_components.cudy_switch.api import Abfrage, Geraet, Messwerte, ist_port_mac
from homeassistant.core import HomeAssistant, State

A, B, C = "0200000000a1", "0200000000b1", "0200000000c1"
ROUTER, PC, TV, HANDY = "020000000001", "020000000002", "020000000003", "020000000004"
NAMEN = {ROUTER: "Router", PC: "PC", TV: "TV", HANDY: "Handy"}


async def _einrichten(hass: HomeAssistant, tabellen: dict[str, dict]) -> dict[str, dict[int, dict]]:
    """Richtet je Tabelle einen Switch mit 8 Ports ein; liefert die Attribute je Switch und Port."""
    hass.config.components.update({"frontend", "http", "websocket_api"})
    messwerte = Messwerte(1.0, [True] * 8, [1000] * 8, [1] * 8, [1] * 8)
    api = "custom_components.cudy_switch.coordinator.CudyClient"
    class Client:
        def __init__(self, host: str, *_: str) -> None:
            self._mac = host

        def erkennen(self) -> Geraet:
            return Geraet("Test", False)

        def messen(self) -> Messwerte:
            return messwerte

        def lesen(self) -> Abfrage:
            return Abfrage(f"Switch {self._mac[-2].upper()}", self._mac, "1", "1", tabellen[self._mac])

    with (
        patch("custom_components.cudy_switch.async_setup", return_value=True),
        patch(api, Client),
    ):
        # Nacheinander wie von Hand: Namen und Uplinks der frueheren muessen nachziehen
        for mac in tabellen:
            eintrag = MockConfigEntry(
                domain="cudy_switch",
                unique_id=mac,
                data={"host": mac, "password": "x"},
                options={"names": [{"mac": m, "name": n} for m, n in NAMEN.items()]},
            )
            eintrag.add_to_hass(hass)
            assert await hass.config_entries.async_setup(eintrag.entry_id)
            await hass.async_block_till_done()
    return {
        mac: {
            s.attributes["port"]: s.attributes
            for s in hass.states.async_all("sensor")
            if "between" in s.attributes and s.entity_id.startswith(f"sensor.switch_{mac[-2]}_")
        }
        for mac in tabellen
    }


async def test_kette_nennt_nur_den_direkten_nachbarn(hass: HomeAssistant) -> None:
    """A Port 8 - Port 5 B Port 7 - Router - Port 1 C."""
    switche = await _einrichten(
        hass,
        {
            A: {2: [PC], 8: [B, C, ROUTER, TV, HANDY]},
            B: {5: [A, PC], 7: [C, ROUTER, TV, HANDY]},
            C: {1: [A, B, ROUTER, PC, HANDY], 3: [TV]},
        },
    )
    assert switche[A][8]["uplinks"] == [{"device": "Switch B", "port": 5}]
    assert switche[A][8]["between"] == []
    assert switche[B][5]["uplinks"] == [{"device": "Switch A", "port": 8}]
    assert switche[B][7]["uplinks"] == [{"device": "Switch C", "port": 1}]
    assert switche[B][7]["between"] == ["Router"]
    assert switche[C][1]["uplinks"] == [{"device": "Switch B", "port": 7}]
    assert switche[C][1]["between"] == ["Router"]
    assert switche[A][2]["uplinks"] == switche[C][3]["uplinks"] == []


async def test_stern_nennt_alle_switche(hass: HomeAssistant) -> None:
    """Hinter einem gemeinsamen Router ist kein Switch naeher als der andere."""
    switche = await _einrichten(
        hass,
        {A: {1: [B, C, ROUTER]}, B: {2: [A, C, ROUTER]}, C: {3: [A, B, ROUTER]}},
    )
    assert switche[A][1]["uplinks"] == [
        {"device": "Switch B", "port": 2},
        {"device": "Switch C", "port": 3},
    ]
    assert switche[A][1]["between"] == ["Router"]


async def test_gegenport_unbekannt(hass: HomeAssistant) -> None:
    """Der Nachbar hat uns gerade nicht in seiner Tabelle."""
    switche = await _einrichten(hass, {A: {1: [B, PC]}, B: {2: [TV]}})
    assert switche[A][1]["uplinks"] == [{"device": "Switch B", "port": None}]


@pytest.mark.parametrize("macs", [[PC], [PC, TV, HANDY]])
async def test_ohne_switch_kein_uplink(hass: HomeAssistant, macs: list[str]) -> None:
    port = (await _einrichten(hass, {A: {1: macs}}))[A][1]
    assert port["uplinks"] == []
    assert port["count"] == len(macs)


async def test_port_macs_gehoeren_zum_switch(hass: HomeAssistant) -> None:
    """B meldet sich bei A auch als Haupt-MAC + 5; so eine MAC mit eigenem Namen bleibt stehen."""
    port_mac, benannt = "0200000000b6", "0200000000b7"
    with patch.dict(NAMEN, {benannt: "Kamera"}):
        switche = await _einrichten(
            hass, {A: {1: [B, port_mac, benannt, PC]}, B: {5: [A], 6: [TV]}}
        )
    assert switche[A][1]["devices"] == ["Kamera", "PC", "Switch B"]
    assert switche[A][1]["count"] == 3
    assert switche[A][1]["uplinks"] == [{"device": "Switch B", "port": 5}]


@pytest.mark.parametrize(
    ("mac", "erwartet"),
    [
        ("0200000000b0", False),
        (B, False),
        ("0200000000b2", True),
        ("0200000000b9", True),
        ("0200000000ba", False),
        # Haupt-MAC eines zweiten Switches im Bereich des ersten
        ("0200000000b4", False),
    ],
)
def test_bereich_der_port_macs(mac: str, erwartet: bool) -> None:
    assert ist_port_mac(mac, {B: 8, "0200000000b4": 1}) is erwartet


async def test_letzter_uplink_bleibt_nach_neustart(hass: HomeAssistant) -> None:
    uplinks = [{"device": "Switch B", "port": 5}]
    alt = {"anzahl": 2, "geraete": ["Switch B", "TV"], "uplinks": uplinks, "between": []}
    mock_restore_cache(hass, [State("sensor.switch_a_port_4_device", "Switch B +1", alt)])
    port = (await _einrichten(hass, {A: {1: [PC]}}))[A][4]
    assert port["uplinks"] == uplinks
    assert port["count"] == 2
    assert port["current"] is False
