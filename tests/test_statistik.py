"""Annahmen der Statistik-Karte ueber die Mengen-Sensoren im Entitaetsregister."""

import re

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
