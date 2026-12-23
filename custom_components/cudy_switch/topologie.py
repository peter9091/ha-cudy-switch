"""Baut aus den MAC-Tabellen aller Switche einen Baum mit dem Router als Wurzel.

Ohne Zugriff auf Home Assistant, damit die Berechnung fuer sich testbar bleibt.
MACs sind immer 12 Hexziffern klein, Ports zaehlen ab 1.
"""

import socket
import struct
from dataclasses import dataclass, field
from pathlib import Path

from .api import NETZGERAET, mac_kurz, nur_mac

type Tabellen = dict[str, dict[int, list[str]]]


@dataclass
class Netz:
    """Alles, was ueber das Netz bekannt ist.

    namen: Anzeigename je MAC. funk: True, wenn das Geraet per WLAN haengt; fehlt, wenn unbekannt.
    haengt_an: MAC des Access Points oder Routers je Geraet, soweit ein device_tracker sie nennt.
    """

    tabellen: Tabellen
    namen: dict[str, str]
    funk: dict[str, bool] = field(default_factory=dict)
    haengt_an: dict[str, str] = field(default_factory=dict)


def standard_gateway(proc: Path = Path("/proc/net")) -> tuple[str, str] | None:
    """(IPv4, MAC) des Standard-Gateways aus Routing- und ARP-Tabelle von Linux, sonst None."""
    try:
        routen = [z.split() for z in (proc / "route").read_text().splitlines()[1:]]
        # Spalten: Schnittstelle, Ziel, Gateway, Flags (2 = Gateway), ..., Metrik an Stelle 6
        wege = [(int(r[6]), r[2]) for r in routen if r[1] == "00000000" and int(r[3], 16) & 2]
        if not wege:
            return None
        ip = socket.inet_ntoa(struct.pack("=L", int(min(wege)[1], 16)))
        for zeile in (proc / "arp").read_text().splitlines()[1:]:
            spalten = zeile.split()
            if spalten[0] == ip and (mac := mac_kurz(spalten[3])) and int(mac, 16):
                return ip, mac
    except (OSError, ValueError, IndexError):
        pass
    return None


def _port_mit(tabelle: dict[int, list[str]], mac: str) -> int | None:
    return next((port for port, macs in tabelle.items() if mac in macs), None)


def _port_nach_oben(eigene: str, wurzel: str, tabellen: Tabellen) -> int | None:
    """Port Richtung Wurzel; ist sie gerade nicht zu sehen, der einzige Port mit anderen Switchen."""
    if eigene == wurzel:
        return None
    if port := _port_mit(tabellen[eigene], wurzel):
        return port
    ports = [p for p, macs in tabellen[eigene].items() if any(m in tabellen for m in macs)]
    return ports[0] if len(ports) == 1 else None


def _port_darunter(oben: str, unten: str, hoch: dict[str, int | None], tabellen: Tabellen) -> int | None:
    """Port von `oben`, hinter dem `unten` haengt; None, wenn `unten` nicht darunter liegt."""
    port = _port_mit(tabellen[oben], unten)
    if port:
        return port if port != hoch[oben] else None
    # `unten` war laenger still: Dann verraten ihn seine Geraete, die auch `oben` sieht
    if hoch[unten] is None or oben not in tabellen[unten][hoch[unten]]:
        return None
    geraete = {m for p, macs in tabellen[unten].items() if p != hoch[unten] for m in macs}
    return next(
        (p for p, macs in tabellen[oben].items() if p != hoch[oben] and geraete & set(macs)), None
    )


class _Baum:
    """Rechenweg fuer einen Baum; `gesehen` verhindert, dass ein Geraet doppelt erscheint."""

    def __init__(self, netz: Netz, wurzel: str) -> None:
        self.netz = netz
        self.wurzel = wurzel
        tab = netz.tabellen
        self.hoch = {s: _port_nach_oben(s, wurzel, tab) for s in tab}
        ueber = {
            s: {o: p for o in tab if o != s and (p := _port_darunter(o, s, self.hoch, tab))}
            for s in tab
        }
        # Direkt darueber sitzt der Switch, der selbst am tiefsten im Baum haengt
        self.eltern: dict[str, tuple[str, int | None]] = {}
        for s in tab:
            if s == wurzel:
                continue
            oben = max(ueber[s], key=lambda o: (len(ueber[o]), o), default=None)
            self.eltern[s] = (oben, ueber[s][oben]) if oben else (wurzel, None)
        self.unten = {
            m for s, t in tab.items() for p, macs in t.items() if p != self.hoch[s] for m in macs
        }
        self.gesehen = {wurzel, *tab}

    def _neu(self, macs: list[str]) -> list[str]:
        """Noch nicht gezeigte Geraete."""
        neu = [m for m in dict.fromkeys(macs) if m not in self.gesehen]
        self.gesehen.update(neu)
        return neu

    def _geraete(self, macs: list[str], port: int | None = None) -> list[dict]:
        """Benannte zuerst, danach alphabetisch."""
        liste = [
            {"name": self.netz.namen.get(m, m), "port": port, "wireless": self.netz.funk.get(m)}
            for m in macs
        ]
        ohne = {id(g): nur_mac(g["name"], m) for g, m in zip(liste, macs, strict=True)}
        return sorted(liste, key=lambda g: (ohne[id(g)], g["name"].lower()))

    def _knoten(self, art: str, mac: str | None, geraete: list[dict], kinder: list[dict], **link) -> dict:
        """Ein Kasten der Karte; parent_port und port sind die beiden Enden der Leitung."""
        return {
            "type": art,
            "mac": mac,
            "name": self.netz.namen.get(mac, mac) if mac else None,
            "parent_port": link.get("parent_port"),
            "port": link.get("port"),
            "wireless": link.get("wireless", False),
            "devices": geraete,
            "children": kinder,
        }

    def _aufteilen(self, macs: list[str], port: int | None) -> tuple[list[dict], list[dict]]:
        """Teilt die Geraete an einem Port (None: am Router) in einzelne Geraete und Kaesten auf."""
        netz = self.netz
        if port and len({netz.namen.get(m, m) for m in macs}) < 2:
            # Auch ein Geraet mit zwei MACs gleichen Namens steht nur einmal da
            return self._geraete(macs[:1], port), []
        genannt = {netz.haengt_an.get(m) for m in macs}
        # Der Name allein genuegt nur am Switch-Port und nur bei Kabel
        koepfe = [
            m
            for m in macs
            if m in genannt
            or (port and not netz.funk.get(m) and NETZGERAET.search(netz.namen.get(m, "")))
        ]
        kabel = [k for k in koepfe if not netz.funk.get(k)]
        # Genau ein verkabelter Access Point am Port: Alles andere haengt an ihm
        haupt = kabel[0] if port and len(kabel) == 1 else None
        rest = [m for m in macs if m not in koepfe]
        kaesten = {}
        for k in koepfe:
            if k == haupt:
                continue
            eigene = [m for m in rest if netz.haengt_an.get(m) == k]
            rest = [m for m in rest if m not in eigene]
            kaesten[k] = self._knoten(
                "access_point", k, self._geraete(eigene), [],
                parent_port=None if haupt else port, wireless=bool(netz.funk.get(k)),
            )
        kinder = list(kaesten.values())
        if haupt:
            return [], [self._knoten("access_point", haupt, self._geraete(rest), kinder, parent_port=port)]
        if port and len(rest) > 1:
            return [], [*kinder, self._knoten("group", None, self._geraete(rest), [], parent_port=port)]
        return self._geraete(rest, port), kinder

    def _switch(self, mac: str) -> dict:
        geraete, kinder = [], []
        unter = {s: port for s, (oben, port) in self.eltern.items() if oben == mac}
        zweige = [self._switch(s) for s in sorted(unter, key=lambda s: (unter[s] or 0, s))]
        for port, macs in sorted(self.netz.tabellen[mac].items()):
            if port == self.hoch[mac]:
                continue
            neu = self._neu(macs)
            if port in unter.values():
                # Switche melden sich oft mit einer zweiten, namenlosen MAC
                neu = [m for m in neu if not nur_mac(self.netz.namen.get(m, m), m)]
            einzeln, kaesten = self._aufteilen(neu, port)
            geraete += einzeln
            kinder += kaesten
        kinder = sorted([*zweige, *kinder], key=lambda k: k["parent_port"] or 0)
        oben, parent_port = self.eltern.get(mac, (None, None))
        return self._knoten(
            "switch", mac, geraete, kinder, parent_port=parent_port, port=self.hoch[mac] if oben else None
        )

    def bauen(self) -> dict:
        if self.wurzel in self.netz.tabellen:
            return self._switch(self.wurzel)
        switche = [self._switch(s) for s, (oben, _) in sorted(self.eltern.items()) if oben == self.wurzel]
        # Was kein Switch an einem anderen Port sieht, haengt direkt oder per WLAN am Router
        macs = [
            m
            for s, t in self.netz.tabellen.items()
            for m in t.get(self.hoch[s], [])
            if m not in self.unten
        ]
        geraete, kaesten = self._aufteilen(self._neu(macs), None)
        return self._knoten("router", self.wurzel, geraete, [*switche, *kaesten])


def topologie(netz: Netz, router: str | None) -> dict | None:
    """Liefert den Baum; ohne bekannten Router beginnt er beim Switch mit den meisten Ports in Benutzung."""
    if not netz.tabellen:
        return None
    bekannt = {m for t in netz.tabellen.values() for macs in t.values() for m in macs}
    if router not in bekannt:
        router = max(netz.tabellen, key=lambda s: (len(netz.tabellen[s]), s))
    return _Baum(netz, router).bauen()
