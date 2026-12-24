"""Annahmen der Statistik-Karte ueber die Mengen-Sensoren im Entitaetsregister."""

import re
from unittest.mock import patch

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .test_uplinks import A, B, _einrichten


async def test_mengen_sensoren_je_port(hass: HomeAssistant) -> None:
    """Je Port gibt es beide Richtungen, ab Werk aus, mit dem Port in der unique_id."""
    await _einrichten(hass, {A: {}, B: {}})
    gefunden = {
        (e.device_id, e.translation_key, int(re.search(r"_port_(\d+)_", e.unique_id)[1]))
        for e in er.async_get(hass).entities.values()
        if e.platform == "cudy_switch"
        and e.translation_key in ("port_received", "port_sent")
        and e.disabled_by is er.RegistryEntryDisabler.INTEGRATION
    }
    assert len(gefunden) == 2 * 2 * 8
    assert {port for _, _, port in gefunden} == set(range(1, 9))


async def test_zaehler_markiert_den_start(hass: HomeAssistant) -> None:
    """Bis zur zweiten Messung unbekannt: Daran erkennt die Karte die Auszeit von Home Assistant."""
    with patch("custom_components.cudy_switch.sensor.CudyMesswert.entity_registry_enabled_default", True):
        await _einrichten(hass, {A: {}})
    zaehler = [
        s.entity_id
        for s in hass.states.async_all("sensor")
        if s.attributes.get("state_class") == "total_increasing"
    ]
    assert len(zaehler) == 2 * 8
    assert {hass.states.get(z).state for z in zaehler} == {"unknown"}

    messung = hass.config_entries.async_entries("cudy_switch")[0].runtime_data.messung
    messung.async_set_updated_data(messung.data)
    await hass.async_block_till_done()
    assert "unknown" not in {hass.states.get(z).state for z in zaehler}
