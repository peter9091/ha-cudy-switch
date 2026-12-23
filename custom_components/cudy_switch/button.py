"""Button zum sofortigen Abfragen."""

from homeassistant.components.button import ButtonEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import CudyConfigEntry
from .entity import CudyEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: CudyConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Legt den Button an."""
    async_add_entities([CudyButton(entry, entry.runtime_data.geraete, "aktualisieren")])


class CudyButton(CudyEntity, ButtonEntity):
    """Fragt den Switch sofort ab."""

    _attr_translation_key = "refresh"
    _attr_icon = "mdi:refresh"

    @property
    def available(self) -> bool:
        """Auch nach einem Fehler bedienbar."""
        return True

    async def async_press(self) -> None:
        """Startet die Abfrage."""
        await self.coordinator.async_refresh()
