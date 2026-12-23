"""Link je Port."""

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import CudyConfigEntry
from .entity import CudyEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: CudyConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Legt die Sensoren an."""
    ports = range(1, len(entry.runtime_data.messung.data.link) + 1)
    async_add_entities(CudyLink(entry, port) for port in ports)


class CudyLink(CudyEntity, BinarySensorEntity):
    """Ist am Port etwas angeschlossen?"""

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_translation_key = "port_link"
    _attr_entity_registry_enabled_default = False

    def __init__(self, entry: CudyConfigEntry, port: int) -> None:
        super().__init__(entry, entry.runtime_data.messung, f"port_{port}_link", port)

    @property
    def is_on(self) -> bool:
        """Zustand aus der letzten Messung."""
        return self.coordinator.data.link[self._port - 1]
