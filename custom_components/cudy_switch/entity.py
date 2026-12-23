"""Gemeinsame Basis der Entitaeten."""

from homeassistant.const import CONF_HOST
from homeassistant.helpers.device_registry import CONNECTION_NETWORK_MAC, DeviceInfo, format_mac
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import CudyConfigEntry


class CudyEntity(CoordinatorEntity):
    """Entitaet eines Switches."""

    _attr_has_entity_name = True

    def __init__(self, entry: CudyConfigEntry, coordinator, schluessel: str, port: int | None = None) -> None:
        super().__init__(coordinator)
        info = entry.runtime_data.geraete.info
        self._attr_unique_id = f"{info.mac}_{schluessel}"
        if port is not None:
            self._port = port
            self._attr_translation_placeholders = {"port": str(port)}
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, info.mac)},
            connections={(CONNECTION_NETWORK_MAC, format_mac(info.mac))},
            name=info.name,
            manufacturer="Cudy",
            model=entry.runtime_data.messung.geraet.modell,
            sw_version=info.firmware,
            hw_version=info.hardware,
            configuration_url=f"http://{entry.data[CONF_HOST]}",
        )
