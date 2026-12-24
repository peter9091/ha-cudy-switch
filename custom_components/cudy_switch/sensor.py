"""Geraete und Messwerte je Port sowie eine Uebersicht fuer die Karte."""

import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import EntityCategory, UnitOfDataRate, UnitOfInformation
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.restore_state import RestoreEntity

from .const import CONF_COMMUNITY
from .coordinator import CudyConfigEntry, MessCoordinator
from .entity import CudyEntity


@dataclass(frozen=True, kw_only=True)
class Messung(SensorEntityDescription):
    """Beschreibt einen Messwert je Port."""

    wert: Callable[[MessCoordinator, int], float | None]


RATE = {
    "device_class": SensorDeviceClass.DATA_RATE,
    "state_class": SensorStateClass.MEASUREMENT,
    "native_unit_of_measurement": UnitOfDataRate.MEGABITS_PER_SECOND,
}
MENGE = {
    "device_class": SensorDeviceClass.DATA_SIZE,
    "state_class": SensorStateClass.TOTAL_INCREASING,
    "native_unit_of_measurement": UnitOfInformation.BYTES,
    "suggested_unit_of_measurement": UnitOfInformation.MEGABYTES,
    "suggested_display_precision": 1,
}
MESSUNGEN = (
    Messung(key="speed", translation_key="port_speed", wert=lambda c, i: c.data.speed[i], **RATE),
    Messung(key="empfangen_rate", translation_key="port_receive_rate", wert=lambda c, i: c.rx_rate[i], **RATE),
    Messung(key="gesendet_rate", translation_key="port_send_rate", wert=lambda c, i: c.tx_rate[i], **RATE),
    Messung(key="empfangen_menge", translation_key="port_received", wert=lambda c, i: c.data.rx[i], **MENGE),
    Messung(key="gesendet_menge", translation_key="port_sent", wert=lambda c, i: c.data.tx[i], **MENGE),
)

FEHLER = Messung(
    key="fehler",
    translation_key="port_errors",
    wert=lambda c, i: c.fehler[i] if c.fehler else None,
    state_class=SensorStateClass.TOTAL_INCREASING,
)


async def async_setup_entry(
    hass: HomeAssistant, entry: CudyConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Legt die Sensoren an."""
    ports = range(1, len(entry.runtime_data.messung.data.link) + 1)
    sensoren: list[SensorEntity] = [CudyUebersicht(entry, "uebersicht")]
    sensoren += [CudyPort(entry, port) for port in ports]
    sensoren += [CudyMesswert(entry, port, m) for port in ports for m in MESSUNGEN]
    if entry.data.get(CONF_COMMUNITY):
        sensoren.append(CudyNeustart(entry, entry.runtime_data.messung, "neustart"))
        sensoren += [CudyMesswert(entry, port, FEHLER) for port in ports]
    async_add_entities(sensoren)


class CudyUebersicht(CudyEntity, SensorEntity):
    """Zahl der aktiven Ports; das Attribut ports versorgt die Karte."""

    _attr_translation_key = "active_ports"
    _attr_icon = "mdi:switch"
    _attr_state_class = SensorStateClass.MEASUREMENT
    _unrecorded_attributes = frozenset({"ports", "last_restart"})

    def __init__(self, entry: CudyConfigEntry, schluessel: str) -> None:
        super().__init__(entry, entry.runtime_data.messung, schluessel)

    @property
    def native_value(self) -> int:
        """Ports mit Link."""
        return sum(self.coordinator.data.link)

    @property
    def extra_state_attributes(self) -> dict:
        """Alle Portwerte: Speed und Raten in Mbit/s, Mengen in Byte."""
        c, d = self.coordinator, self.coordinator.data
        return {
            "ports": [
                {
                    "speed": d.speed[i],
                    "rx_rate": c.rx_rate[i],
                    "tx_rate": c.tx_rate[i],
                    "rx": d.rx[i],
                    "tx": d.tx[i],
                    "errors": c.fehler[i] if c.fehler else None,
                }
                for i in range(len(d.link))
            ],
            "last_restart": c.neustart.isoformat() if c.neustart else None,
        }


class CudyNeustart(CudyEntity, SensorEntity):
    """Zeitpunkt des letzten Neustarts, aus der Laufzeit per SNMP."""

    _attr_translation_key = "last_restart"
    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self) -> datetime | None:
        """Zeitpunkt oder None ohne SNMP-Antwort."""
        return self.coordinator.neustart


class CudyMesswert(CudyEntity, SensorEntity):
    """Ein Messwert eines Ports; bei Bedarf einschaltbar, die Karte braucht ihn nicht."""

    _attr_entity_registry_enabled_default = False

    entity_description: Messung

    def __init__(self, entry: CudyConfigEntry, port: int, messung: Messung) -> None:
        super().__init__(entry, entry.runtime_data.messung, f"port_{port}_{messung.key}", port)
        self.entity_description = messung
        # Home Assistant zeichnet seine eigene Auszeit nicht auf. Zaehler sind deshalb bis zur zweiten
        # Messung unbekannt; sonst saehe es aus, als waere alles aus dieser Zeit in einer Minute gelaufen.
        self._start = messung.state_class is SensorStateClass.TOTAL_INCREASING

    @property
    def native_value(self) -> float | None:
        """Wert aus der letzten Messung."""
        return None if self._start else self.entity_description.wert(self.coordinator, self._port - 1)

    @callback
    def _handle_coordinator_update(self) -> None:
        self._start = False
        super()._handle_coordinator_update()


class CudyPort(CudyEntity, SensorEntity, RestoreEntity):
    """Zeigt das zuletzt erkannte Geraet; das Attribut aktuell sagt, ob es gerade da ist."""

    _attr_translation_key = "port_device"
    _attr_icon = "mdi:ethernet"
    # Alte Attributnamen aus 0.1.0, damit bestehende Ansichten weiter funktionieren
    _unrecorded_attributes = frozenset({"anzahl", "geraete", "aktuell", "uplinks", "between"})

    def __init__(self, entry: CudyConfigEntry, port: int) -> None:
        super().__init__(entry, entry.runtime_data.geraete, f"port_{port}_geraet", port)
        self._merken(None, {}, False)
        self._uebernehmen()

    @property
    def available(self) -> bool:
        """Der letzte Stand bleibt auch bei einem Ausfall sichtbar."""
        return True

    def _merken(self, text: str | None, werte: Mapping, aktuell: bool) -> None:
        """Uebernimmt Werte des Coordinators oder die Attribute eines frueheren Zustands."""
        anzahl, geraete = werte.get("anzahl", 0), werte.get("geraete", [])
        self._attr_native_value = text
        self._attr_extra_state_attributes = {
            "port": self._port,
            "count": anzahl,
            "devices": geraete,
            "current": aktuell,
            "uplinks": werte.get("uplinks", []),
            "between": werte.get("between", []),
            "anzahl": anzahl,
            "geraete": geraete,
            "aktuell": aktuell,
        }

    def _umgesteckt(self) -> bool:
        """Haengen die zuletzt hier erkannten Geraete jetzt an einem anderen Port?"""
        if not self._attr_native_value:
            return False
        jetzt = {g for d in self.coordinator.data.values() for g in d["geraete"]}
        namen = re.sub(r" \+\d+$", "", self._attr_native_value).split(", ")
        return all(n in jetzt for n in namen)

    def _uebernehmen(self) -> None:
        daten = (self.coordinator.data or {}).get(self._port)
        if self.coordinator.last_update_success and daten:
            self._merken(daten["text"], daten, True)
        elif self.coordinator.last_update_success and self._umgesteckt():
            self._merken(None, {}, False)
        else:
            self._merken(self._attr_native_value, self._attr_extra_state_attributes, False)

    @callback
    def _handle_coordinator_update(self) -> None:
        self._uebernehmen()
        super()._handle_coordinator_update()

    async def async_added_to_hass(self) -> None:
        """Holt nach einem Neustart den letzten Stand zurueck."""
        await super().async_added_to_hass()
        alt = await self.async_get_last_state()
        if self._attr_native_value is None and alt:
            if alt.state not in ("unknown", "unavailable"):
                self._merken(alt.state, alt.attributes, False)
                self._uebernehmen()
