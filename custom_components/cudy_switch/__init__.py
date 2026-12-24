"""Cudy-Switch: Geraete je Port, Portwerte und drei Dashboard-Karten."""

import re
from collections.abc import Callable
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import DOMAIN
from .coordinator import CudyConfigEntry, CudyCoordinator, CudyDaten, MessCoordinator
from .websocket import registrieren

PLATFORMS = [Platform.BINARY_SENSOR, Platform.BUTTON, Platform.SENSOR]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
KARTEN = ("cudy-switch-card.js", "cudy-topology-card.js", "cudy-statistics-card.js")


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Stellt die Karten bereit; sie muessen nicht als Ressource eingetragen werden."""
    integration = await async_get_integration(hass, DOMAIN)
    # Version im Pfad statt als Parameter: So laedt der Browser nach einem Update auch basis.js neu
    adresse = f"/{DOMAIN}/{integration.version}"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(adresse, str(Path(__file__).parent / "www"), False)]
    )
    for karte in KARTEN:
        add_extra_js_url(hass, f"{adresse}/{karte}")
    registrieren(hass)
    return True


def _bei_neuem_link(hass: HomeAssistant, entry: CudyConfigEntry) -> Callable[[], None]:
    """Liest die Geraete neu, wenn ein Port Link bekommt, statt erst bei der naechsten Abfrage.

    Eine Messung spaeter, damit das Geraet schon gesendet hat und in der MAC-Tabelle steht.
    """
    messung, geraete = entry.runtime_data.messung, entry.runtime_data.geraete

    def aktive() -> set[int]:
        return {port for port, link in enumerate(messung.data.link, 1) if link}

    bisher, neu = aktive(), set()

    @callback
    def pruefen() -> None:
        nonlocal bisher, neu
        if not messung.last_update_success:
            return
        jetzt = aktive()
        if neu & jetzt:
            entry.async_create_task(hass, geraete.async_request_refresh())
        bisher, neu = jetzt, jetzt - bisher

    return pruefen


async def async_setup_entry(hass: HomeAssistant, entry: CudyConfigEntry) -> bool:
    """Richtet einen Switch ein."""
    messung = MessCoordinator(hass, entry)
    await messung.async_config_entry_first_refresh()
    geraete = CudyCoordinator(hass, entry, len(messung.data.link))
    await geraete.async_config_entry_first_refresh()
    entry.runtime_data = CudyDaten(geraete, messung)

    # Reste entfernen: Version 0.1.0 hat immer 16 Ports angelegt
    register = er.async_get(hass)
    for eintrag in er.async_entries_for_config_entry(register, entry.entry_id):
        port = re.search(r"_port_(\d+)_", eintrag.unique_id)
        if port and int(port[1]) > len(messung.data.link):
            register.async_remove(eintrag.entity_id)

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    # Erst jetzt steht dieser Switch mit Namen in der Geraeteliste
    geraete.andere_auffrischen()

    @callback
    def gestartet(_: HomeAssistant) -> None:
        geraete.neu_beschreiben()

    entry.async_on_unload(messung.async_add_listener(_bei_neuem_link(hass, entry)))

    # Beim Start von Home Assistant fehlen die device_tracker anderer Integrationen oft noch
    entry.async_on_unload(async_at_started(hass, gestartet))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: CudyConfigEntry) -> bool:
    """Entfernt einen Switch."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
