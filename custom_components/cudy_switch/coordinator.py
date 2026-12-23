"""Regelmaessige Abfragen eines Switches."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.const import CONF_HOST, CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import HomeAssistant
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
    mac_lesbar,
)
from .const import CONF_COMMUNITY, CONF_FRITZBOX, CONF_INTERVAL, DEFAULT_INTERVAL, DOMAIN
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

    def __init__(self, hass: HomeAssistant, entry: CudyConfigEntry) -> None:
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

    def _abfragen(self) -> tuple[Abfrage, dict[str, tuple[str, bool] | None]]:
        info = self._client.lesen()
        fritzbox = self.config_entry.data.get(CONF_FRITZBOX, "")
        macs = {m for ms in info.ports.values() for m in ms}
        return info, {m: fritz_name(fritzbox, m) if fritzbox else None for m in macs}

    def _name(self, mac: str) -> tuple[str, bool]:
        """Ersatzname, wenn die FRITZ!Box fehlt oder das Geraet nicht kennt."""
        geraete = dr.async_get(self.hass).async_get_devices(
            connections={(dr.CONNECTION_NETWORK_MAC, dr.format_mac(mac))}
        )
        name = next((n for g in geraete if (n := g.name_by_user or g.name)), None)
        return name or mac_lesbar(mac), name is not None

    def _andere(self) -> list[CudyCoordinator]:
        return [
            e.runtime_data.geraete
            for e in self.hass.config_entries.async_entries(DOMAIN)
            if e.entry_id != self.config_entry.entry_id
            and e.state in (ConfigEntryState.LOADED, ConfigEntryState.SETUP_IN_PROGRESS)
            and getattr(e, "runtime_data", None)
        ]

    def beschreiben(self) -> dict[int, dict]:
        """Benennt die Ports; braucht fuer Uplinks die Tabellen der anderen Switche."""
        namen = {m: n or self._name(m) for m, n in self.namen.items()}
        tabellen = {c.info.mac: c.info.ports for c in self._andere()}
        ports = {}
        for port, macs in self.info.ports.items():
            nachbarn = direkte_nachbarn(self.info.mac, macs, tabellen)
            zwischen = dazwischen(self.info.mac, macs, nachbarn, tabellen)
            ports[port] = beschreibe(macs, namen, nachbarn, zwischen)
        return ports

    def andere_auffrischen(self) -> None:
        """Rechnet die Uplinks der anderen Switche mit unserer neuen Tabelle nach."""
        for anderer in self._andere():
            anderer.data = anderer.beschreiben()
            anderer.async_update_listeners()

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
