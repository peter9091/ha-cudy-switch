"""Neuer Link an einem Port: Die Geraete werden bald neu gelesen; alle Werte sind erfunden."""

from unittest.mock import patch

import pytest

from custom_components.cudy_switch.api import Abfrage, Messwerte
from homeassistant.core import HomeAssistant

from .test_names import API, MAC, _einrichten, _switch  # noqa: F401

PC = "020000000002"


@pytest.mark.parametrize(
    ("links", "gelesen"),
    [
        ([True], 0),  # erst eine Messung spaeter
        ([True, True], 1),
        ([True, True, True], 1),  # nur einmal je neuem Link
        ([True, False, False], 0),  # Link gleich wieder weg
        ([False, False], 0),
    ],
)
async def test_neuer_link(hass: HomeAssistant, links: list[bool], gelesen: int) -> None:
    """links: Zustand von Port 2 in den Messungen nach der Einrichtung."""
    eintrag = await _einrichten(hass)
    daten = eintrag.runtime_data
    antwort = Abfrage("Test", "0200000000ff", "1", "1", {1: [MAC], 2: [PC]})
    with patch(f"{API}.lesen", return_value=antwort) as lesen:
        for i, link in enumerate(links, 2):
            daten.messung.async_set_updated_data(
                Messwerte(float(i), [True, link], [1000, 1000 * link], [i, i], [i, i])
            )
            await hass.async_block_till_done()
    assert lesen.call_count == gelesen
    assert (2 in daten.geraete.data) == bool(gelesen)
