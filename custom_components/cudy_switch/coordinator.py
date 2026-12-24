"""Regelmaessige Abfragen eines Switches."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.const import CONF_HOST, CONF_MAC, CONF_NAME, CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api import (
    Abfrage,
    CudyAnmeldung,
    CudyClient,
    CudyFehler,
    Geraet,
    Messwerte,
    beschreibe,
    dazwischen,
    direkte_nachbarn,
    fritz_name,
    gegenports,
    ist_port_mac,
    mac_kurz,
    mac_lesbar,
    nur_mac,
)
from .const import (
    CONF_COMMUNITY,
    CONF_FRITZBOX,
    CONF_INTERVAL,
    CONF_NAMES,
    DEFAULT_INTERVAL,
    DOMAIN,
)
from .snmp import snmp_lesen

_LOGGER = logging.getLogger(__name__)


@dataclass
class CudyDaten:
    """Laufzeitdaten eines Eintrags."""

    geraete: CudyCoordinator
    messung: MessCoordinator


type CudyConfigEntry = ConfigEntry[CudyDaten]


class MessCoordinator(DataUpdateCoordinator[Messwerte]):
    """Liest jede Minute Link, Speed und Zaehler, ganz ohne Anmeldung."""

    config_entry: CudyConfigEntry
    geraet: Geraet

    def __init__(self, hass: HomeAssistant, entry: CudyConfigEntry) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN} {entry.data[CONF_HOST]} Messwerte",
            update_interval=timedelta(minutes=1),
        )
        self._client = CudyClient(entry.data[CONF_HOST])
        self._community = entry.data.get(CONF_COMMUNITY, "")
        self._snmp_ok = True
        self.fehler: list[int] | None = None
        self.neustart: datetime | None = None
        self.rx_rate: list[float | None] = []
        self.tx_rate: list[float | None] = []

    async def _async_setup(self) -> None:
        try:
            self.geraet = await self.hass.async_add_executor_job(self._client.erkennen)
        except CudyFehler as err:
            raise UpdateFailed(str(err)) from None

    async def _async_update_data(self) -> Messwerte:
        try:
            neu = await self.hass.async_add_executor_job(self._client.messen)
        except CudyFehler as err:
            raise UpdateFailed(str(err)) from None
        if self._community:
            await self._snmp_abfragen(len(neu.link))
        self.rx_rate = self._raten("rx", neu)
        self.tx_rate = self._raten("tx", neu)
        return neu

    async def _snmp_abfragen(self, ports: int) -> None:
        """Ein Ausfall von SNMP betrifft nur Fehlerzaehler und Laufzeit."""
        try:
            sekunden, self.fehler = await self.hass.async_add_executor_job(
                snmp_lesen, self.config_entry.data[CONF_HOST], self._community, ports
            )
        except CudyFehler as err:
            if self._snmp_ok:
                _LOGGER.warning("%s: %s", self.config_entry.data[CONF_HOST], err)
            self._snmp_ok = False
            self.fehler = self.neustart = None
            return
        self._snmp_ok = True
        neustart = dt_util.utcnow().replace(microsecond=0) - timedelta(seconds=int(sekunden))
        # Kleine Abweichungen sind Messungenauigkeit, kein neuer Neustart
        if self.neustart is None or abs(neustart - self.neustart) > timedelta(minutes=2):
            self.neustart = neustart

    def _raten(self, feld: str, neu: Messwerte) -> list[float | None]:
        """Mbit/s seit der letzten Messung; None direkt nach dem Start oder Zaehlerneustart."""
        werte = getattr(neu, feld)
        alt = getattr(self.data, feld) if self.data else []
        if len(alt) != len(werte) or (dauer := neu.zeit - self.data.zeit) <= 0:
            return [None] * len(werte)
        return [
            round((n - a) * 8 / 1e6 / dauer, 3) if n >= a else None
            for n, a in zip(werte, alt, strict=True)
        ]


class CudyCoordinator(DataUpdateCoordinator[dict[int, dict]]):
    """Liest MAC-Tabelle und Namen; data enthaelt nur Ports mit erkannten Geraeten."""

    config_entry: CudyConfigEntry
    info: Abfrage
    namen: dict[str, tuple[str, bool] | None]

    def __init__(self, hass: HomeAssistant, entry: CudyConfigEntry, anzahl_ports: int) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN} {entry.data[CONF_HOST]}",
            update_interval=timedelta(minutes=entry.data.get(CONF_INTERVAL, DEFAULT_INTERVAL)),
        )
        self._client = CudyClient(
            entry.data[CONF_HOST], entry.data[CONF_PASSWORD], entry.data.get(CONF_USERNAME, "")
        )
        self.anzahl_ports = anzahl_ports

    def _abfragen(self) -> tuple[Abfrage, dict[str, tuple[str, bool] | None]]:
        info = self._client.lesen()
        fritzbox = self.config_entry.data.get(CONF_FRITZBOX, "")
        macs = {m for ms in info.ports.values() for m in ms}
        return info, {m: fritz_name(fritzbox, m) if fritzbox else None for m in macs}

    def _eigene_namen(self) -> dict[str, str]:
        """Von Hand vergebene Namen aller Switche; bei Widerspruch gilt der eigene Eintrag."""
        eintraege = self.hass.config_entries.async_entries(DOMAIN)
        eintraege.sort(key=lambda e: e.entry_id == self.config_entry.entry_id)
        return {
            n[CONF_MAC]: n[CONF_NAME] for e in eintraege for n in e.options.get(CONF_NAMES, [])
        }

    def _tracker_namen(self) -> dict[str, str]:
        """Namen der device_tracker, die eine MAC melden."""
        namen: dict[str, str] = {}
        for tracker in self.hass.states.async_all("device_tracker"):
            mac = mac_kurz(str(tracker.attributes.get("mac", "")))
            if not mac:
                continue
            for name in (tracker.name, tracker.attributes.get("host_name")):
                if name and not nur_mac(name, mac):
                    namen.setdefault(mac, name)
        return namen

    def _ha_name(self, mac: str, tracker: dict[str, str]) -> str | None:
        """Name aus der Geraeteliste von Home Assistant, sonst vom device_tracker."""
        geraete = dr.async_get(self.hass).async_get_devices(
            connections={(dr.CONNECTION_NETWORK_MAC, dr.format_mac(mac))}
        )
        for geraet in geraete:
            if geraet.name_by_user:
                return geraet.name_by_user
        for geraet in geraete:
            if geraet.name and not nur_mac(geraet.name, mac):
                return geraet.name
        return tracker.get(mac)

    def benennen(self) -> dict[str, tuple[str, bool]]:
        """(Name, haengt per Kabel) je MAC: von Hand, FRITZ!Box, Home Assistant, sonst die MAC."""
        eigene = self._eigene_namen()
        tracker = self._tracker_namen()
        namen = {}
        for mac, fritz in self.namen.items():
            name, kabel = fritz or (self._ha_name(mac, tracker), True)
            name = eigene.get(mac) or name
            namen[mac] = (name, kabel) if name else (mac_lesbar(mac), False)
        return namen

    def _andere(self) -> list[CudyCoordinator]:
        return [
            e.runtime_data.geraete
            for e in self.hass.config_entries.async_entries(DOMAIN)
            if e.entry_id != self.config_entry.entry_id
            and e.state in (ConfigEntryState.LOADED, ConfigEntryState.SETUP_IN_PROGRESS)
            and getattr(e, "runtime_data", None)
        ]

    def tabelle(self, namen: dict[str, tuple[str, bool]]) -> dict[int, list[str]]:
        """MACs je Port ohne die Port-MACs der Switche; benannte MACs bleiben immer stehen."""
        switche = {c.info.mac: c.anzahl_ports for c in (self, *self._andere())}
        ports = {
            port: [m for m in macs if not (nur_mac(namen[m][0], m) and ist_port_mac(m, switche))]
            for port, macs in self.info.ports.items()
        }
        return {port: macs for port, macs in ports.items() if macs}

    def beschreiben(self) -> dict[int, dict]:
        """Benennt die Ports; braucht fuer Uplinks die Tabellen der anderen Switche."""
        namen = self.benennen()
        tabellen = {c.info.mac: c.tabelle(c.benennen()) for c in self._andere()}
        ports = {}
        for port, macs in self.tabelle(namen).items():
            nachbarn = direkte_nachbarn(self.info.mac, macs, tabellen)
            zwischen = dazwischen(self.info.mac, macs, nachbarn, tabellen)
            ports[port] = beschreibe(
                macs, namen, gegenports(self.info.mac, nachbarn, tabellen), zwischen
            )
        return ports

    @callback
    def neu_beschreiben(self) -> None:
        """Rechnet Namen und Uplinks ohne neue Abfrage des Switches nach."""
        self.data = self.beschreiben()
        self.async_update_listeners()

    def andere_auffrischen(self) -> None:
        """Rechnet die Uplinks der anderen Switche mit unserer neuen Tabelle nach."""
        for anderer in self._andere():
            anderer.neu_beschreiben()

    async def _async_update_data(self) -> dict[int, dict]:
        try:
            info, namen = await self.hass.async_add_executor_job(self._abfragen)
        except CudyAnmeldung as err:
            raise ConfigEntryAuthFailed(str(err)) from None
        except CudyFehler as err:
            raise UpdateFailed(str(err)) from None
        self.info = info
        self.namen = namen
        self.andere_auffrischen()
        return self.beschreiben()
