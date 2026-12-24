"""WebSocket-Befehl, der die Topologie-Karte versorgt."""

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr

from .api import mac_kurz, mac_lesbar, nur_mac
from .const import DOMAIN
from .coordinator import CudyCoordinator
from .topologie import Netz, standard_gateway, topologie


@callback
def registrieren(hass: HomeAssistant) -> None:
    """Meldet den Befehl an."""
    websocket_api.async_register_command(hass, ws_topologie)


def _netz(hass: HomeAssistant, switche: list[CudyCoordinator]) -> Netz:
    """Fasst Tabellen und Namen aller Switche und die Angaben der device_tracker zusammen."""
    netz = Netz({}, {})
    aliase: dict[str, str] = {}
    for c in switche:
        namen = c.benennen()
        netz.tabellen[c.info.mac] = c.tabelle(namen)
        for mac, (name, _) in namen.items():
            if mac not in netz.namen or nur_mac(netz.namen[mac], mac):
                netz.namen[mac] = name
        for mac, fritz in c.namen.items():
            if fritz:
                aliase[fritz[0].lower()] = mac
                netz.funk[mac] = not fritz[1]
    for c in switche:
        netz.namen.setdefault(c.info.mac, c.info.name)
    ziele = {}
    for tracker in hass.states.async_all("device_tracker"):
        werte = tracker.attributes
        if not (mac := mac_kurz(str(werte.get("mac", "")))):
            continue
        for name in (tracker.name, werte.get("host_name")):
            if name:
                aliase.setdefault(str(name).lower(), mac)
        if werte.get("connection_type"):
            netz.funk[mac] = werte["connection_type"] == "WLAN"
        if werte.get("connected_to"):
            ziele[mac] = str(werte["connected_to"])
    for mac, name in netz.namen.items():
        aliase.setdefault(name.lower(), mac)
    for mac, ziel in ziele.items():
        if (oben := mac_kurz(ziel) or aliase.get(ziel.lower())) and oben != mac:
            netz.haengt_an[mac] = oben
    return netz


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/topology", vol.Optional("router"): str}
)
@websocket_api.async_response
async def ws_topologie(
    hass: HomeAssistant, verbindung: websocket_api.ActiveConnection, nachricht: dict[str, Any]
) -> None:
    """Antwortet mit Baum, Router und den Geraeten, die als Router waehlbar sind."""
    switche = [
        e.runtime_data.geraete
        for e in hass.config_entries.async_entries(DOMAIN)
        if e.state is ConfigEntryState.LOADED
    ]
    netz = _netz(hass, switche)
    gewaehlt = mac_kurz(nachricht.get("router", ""))
    gateway = None if gewaehlt else await hass.async_add_executor_job(standard_gateway)
    baum = topologie(netz, gewaehlt or (gateway[1] if gateway else None))
    register = dr.async_get(hass)
    geraete = {
        c.info.mac: g.id
        for c in switche
        if (g := register.async_get_device_by_identifier((DOMAIN, c.info.mac), c.config_entry.entry_id))
    }
    verbindung.send_result(
        nachricht["id"],
        {
            "tree": baum,
            "router_ip": gateway[0] if gateway and baum and baum["mac"] == gateway[1] else None,
            "device_ids": geraete,
            "candidates": sorted(
                (
                    {"value": mac_lesbar(m), "label": n}
                    for m, n in netz.namen.items()
                    if m not in netz.tabellen and not nur_mac(n, m)
                ),
                key=lambda k: k["label"].lower(),
            ),
        },
    )
