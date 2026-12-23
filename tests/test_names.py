"""Rangfolge der Geraetenamen und der Dialog fuer eigene Namen; alle Werte sind erfunden."""

from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.cudy_switch.api import Abfrage, Geraet, Messwerte, mac_kurz, nur_mac
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState, HomeAssistant
from homeassistant.helpers import device_registry as dr

API = "custom_components.cudy_switch.api.CudyClient"
MAC = "020000000001"
LANG = "02:00:00:00:00:01"
TECHNISCH = "PC-02-00-00-00-00-01"


@pytest.fixture(autouse=True)
def _switch(hass: HomeAssistant):
    """Ein Switch mit einem Geraet an Port 1; Frontend und Webserver werden nicht gebraucht."""
    hass.config.components.update({"frontend", "http", "websocket_api"})
    messwerte = Messwerte(1.0, [True, False], [1000, 0], [1, 0], [1, 0])
    with (
        patch("custom_components.cudy_switch.async_setup", return_value=True),
        patch(f"{API}.erkennen", return_value=Geraet("Test", False)),
        patch(f"{API}.messen", return_value=messwerte),
        patch(
            f"{API}.lesen",
            side_effect=lambda *_: Abfrage("Test", "0200000000ff", "1", "1", {1: [MAC]}),
        ),
    ):
        yield


async def _einrichten(hass: HomeAssistant, fritzbox: str = "", namen: tuple = ()) -> MockConfigEntry:
    eintrag = MockConfigEntry(
        domain="cudy_switch",
        unique_id="0200000000ff",
        data={"host": "192.0.2.1", "password": "x", "fritzbox": fritzbox},
        options={"names": [{"mac": m, "name": n} for m, n in namen]},
    )
    eintrag.add_to_hass(hass)
    assert await hass.config_entries.async_setup(eintrag.entry_id)
    await hass.async_block_till_done()
    return eintrag


def _text(eintrag: MockConfigEntry) -> str:
    return eintrag.runtime_data.geraete.data[1]["text"]


def _tracker(hass: HomeAssistant, name: str, host: str | None = None, mac: str = LANG) -> None:
    hass.states.async_set(
        "device_tracker.test", "home", {"mac": mac, "friendly_name": name, "host_name": host}
    )


def _geraet(hass: HomeAssistant, name: str) -> dr.DeviceEntry:
    anderer = MockConfigEntry(domain="test")
    anderer.add_to_hass(hass)
    return dr.async_get(hass).async_get_or_create(
        config_entry_id=anderer.entry_id, connections={("mac", LANG)}, name=name
    )


@pytest.mark.parametrize("text", [LANG, "02-00-00-00-00-01", "0200.0000.0001", " 020000000001 "])
def test_mac_schreibweisen(text: str) -> None:
    assert mac_kurz(text) == MAC


@pytest.mark.parametrize("text", ["", "02:00", "02:00:00:00:00:0g", LANG + ":02"])
def test_mac_ungueltig(text: str) -> None:
    assert mac_kurz(text) is None


def test_nur_mac() -> None:
    assert nur_mac(TECHNISCH, MAC)
    assert not nur_mac("Drucker", MAC)
    assert not nur_mac("sensor-000001", MAC)


async def test_ohne_quelle_die_mac(hass: HomeAssistant) -> None:
    assert _text(await _einrichten(hass)) == LANG


@pytest.mark.parametrize("mac", [LANG, "02-00-00-00-00-01"])
async def test_tracker(hass: HomeAssistant, mac: str) -> None:
    _tracker(hass, "Drucker", mac=mac)
    assert _text(await _einrichten(hass)) == "Drucker"


async def test_technische_namen_werden_uebersprungen(hass: HomeAssistant) -> None:
    _geraet(hass, TECHNISCH)
    _tracker(hass, TECHNISCH, TECHNISCH)
    eintrag = await _einrichten(hass)
    assert _text(eintrag) == LANG
    _tracker(hass, TECHNISCH, "drucker")
    eintrag.runtime_data.geraete.neu_beschreiben()
    assert _text(eintrag) == "drucker"


async def test_geraeteliste_vor_tracker(hass: HomeAssistant) -> None:
    geraet = _geraet(hass, "Aus der Liste")
    _tracker(hass, "Tracker")
    eintrag = await _einrichten(hass)
    assert _text(eintrag) == "Aus der Liste"
    dr.async_get(hass).async_update_device(geraet.id, name_by_user="Umbenannt")
    eintrag.runtime_data.geraete.neu_beschreiben()
    assert _text(eintrag) == "Umbenannt"


async def test_fritzbox_vor_tracker_und_eigener_name_vor_allem(hass: HomeAssistant) -> None:
    _tracker(hass, "Tracker")
    with patch(
        "custom_components.cudy_switch.coordinator.fritz_name", return_value=("Fritz", False)
    ):
        assert _text(await _einrichten(hass, "192.0.2.2")) == "Fritz"
        eigener = await _einrichten(hass, "192.0.2.2", ((MAC, "Eigener"),))
    # Ohne Kabel bleibt ohne Kabel: der Name aendert nichts an der Uplink-Erkennung
    assert eigener.runtime_data.geraete.benennen()[MAC] == ("Eigener", False)


async def test_fritzbox_kennt_geraet_nicht(hass: HomeAssistant) -> None:
    _tracker(hass, "Tracker")
    with patch("custom_components.cudy_switch.coordinator.fritz_name", return_value=None):
        assert _text(await _einrichten(hass, "192.0.2.2")) == "Tracker"


async def test_tracker_erscheint_erst_beim_start(hass: HomeAssistant) -> None:
    hass.set_state(CoreState.starting)
    eintrag = await _einrichten(hass)
    assert _text(eintrag) == LANG
    _tracker(hass, "Drucker")
    hass.set_state(CoreState.running)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_STARTED)
    await hass.async_block_till_done()
    assert _text(eintrag) == "Drucker"


async def test_dialog(hass: HomeAssistant) -> None:
    eintrag = await _einrichten(hass)
    anderer = await _einrichten(hass)

    async def eingeben(*namen: tuple[str, str]) -> dict:
        dialog = await hass.config_entries.options.async_init(eintrag.entry_id)
        ergebnis = await hass.config_entries.options.async_configure(
            dialog["flow_id"], {"names": [{"mac": m, "name": n} for m, n in namen]}
        )
        await hass.async_block_till_done()
        return ergebnis

    assert (await eingeben(("falsch", "A")))["errors"] == {"names": "invalid_mac"}
    assert (await eingeben((LANG, "A"), (MAC, "B")))["errors"] == {"names": "duplicate_mac"}
    assert (await eingeben((LANG, " ")))["errors"] == {"names": "empty_name"}

    assert (await eingeben((LANG, " Drucker ")))["type"] == "create_entry"
    assert eintrag.options == {"names": [{"mac": MAC, "name": "Drucker"}]}
    assert _text(eintrag) == _text(anderer) == "Drucker"

    await eingeben()
    assert _text(eintrag) == _text(anderer) == LANG
