"""Nur lesender Zugriff auf die Weboberflaeche von Cudy-Switchen (synchron, laeuft im Executor).

Fehlertexte enthalten nie Passwort oder Cookie.
"""

import html
import http.client
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

SPEED = {1: 10, 2: 100, 3: 1000, 4: 2500}
NETZGERAET = re.compile(r"(?<![a-z])(fritz\.box|switch|repeater|router|access.?point)(?![a-z])", re.I)


class CudyFehler(Exception):
    """Switch nicht erreichbar oder Antwort unverstaendlich."""


class CudyAnmeldung(CudyFehler):
    """Der Switch hat das Passwort abgelehnt."""


@dataclass
class Geraet:
    """Was der Switch ohne Anmeldung ueber sich verraet."""

    modell: str
    braucht_benutzer: bool


@dataclass
class Messwerte:
    """Portwerte ohne Anmeldung; Listen fuer Port 1 bis n."""

    zeit: float
    link: list[bool]
    speed: list[int]
    rx: list[int]
    tx: list[int]


def _zahlen(text: str) -> list[int]:
    return [int(z) for z in text.split(",") if z.strip()]


def braucht_benutzer(seite: str) -> bool:
    """Neuere Firmware versteckt das Feld fuer den Benutzernamen, aeltere zeigt es."""
    feld = re.search(r'<INPUT[^>]*id="username"[^>]*>', seite, re.I)
    if not feld or 'type="hidden"' in feld[0].lower():
        return False
    zeile = seite[: feld.start()].lower().rfind("<tr")
    ende = seite.find(">", zeile)
    return zeile < 0 or "display:none" not in seite[zeile:ende].lower().replace(" ", "")


@dataclass
class Abfrage:
    """Ergebnis einer Abfrage."""

    name: str
    mac: str
    firmware: str
    hardware: str
    ports: dict[int, list[str]] = field(default_factory=dict)


class CudyClient:
    """Eine Anmeldung je Abfrage; der Switch erlaubt nur eine Sitzung gleichzeitig."""

    def __init__(self, host: str, passwort: str = "", benutzer: str = "admin") -> None:
        self._host = host
        self._benutzer = benutzer or "admin"
        self._passwort = passwort
        self._cookie = ""

    def _abruf(self, pfad: str, daten: str | None = None) -> str:
        kopf = {"Referer": f"http://{self._host}/index.html", "Connection": "close"}
        if self._cookie:
            kopf["Cookie"] = self._cookie
        if daten is not None:
            kopf["Content-Type"] = "application/x-www-form-urlencoded"
        verbindung = http.client.HTTPConnection(self._host, timeout=8)
        try:
            verbindung.request("GET" if daten is None else "POST", pfad, daten, kopf)
            antwort = verbindung.getresponse()
            text = antwort.read().decode("utf-8", "replace")
            if cookie := antwort.getheader("Set-Cookie"):
                self._cookie = cookie.split(";")[0]
            return text
        finally:
            verbindung.close()

    def erkennen(self) -> Geraet:
        """Liest Modell und noetige Anmeldefelder von der Anmeldeseite."""
        try:
            seite = self._abruf("/")
            if "logon.cgi" not in seite:
                raise CudyFehler("keine Cudy-Anmeldeseite gefunden")
            modell = re.search(r'document\.title\s*=\s*"([^"]+)"', seite)
            if not modell:
                texte = self._abruf("/str_info_english.js")
                modell = re.search(r'spn_productname\s*=\s*"([^"]+)"', texte)
            return Geraet(modell[1] if modell else "Switch", braucht_benutzer(seite))
        except (OSError, ValueError, http.client.HTTPException) as err:
            raise CudyFehler(type(err).__name__) from None

    def messen(self) -> Messwerte:
        """Liest Link, Speed und Zaehler; beruehrt keine offene Sitzung."""
        try:
            status = self._abruf("/portCur.xml").split("&")
            zaehler = self._abruf("/mibState.xml").split(";")
            zeit = time.monotonic()
            link = [bool(z) for z in _zahlen(status[0])]
            codes, tx, rx = _zahlen(status[1]), _zahlen(zaehler[0]), _zahlen(zaehler[1])
        except (OSError, ValueError, IndexError, http.client.HTTPException) as err:
            raise CudyFehler(type(err).__name__) from None
        if not link or not len(link) == len(codes) == len(tx) == len(rx):
            raise CudyFehler("Portwerte unvollstaendig")
        speed = [SPEED.get(c, 0) if an else 0 for an, c in zip(link, codes, strict=True)]
        return Messwerte(zeit, link, speed, rx, tx)

    def lesen(self, mit_tabelle: bool = True) -> Abfrage:
        """Meldet sich an und liest Geraetedaten und MAC-Tabelle."""
        try:
            return self._lesen(mit_tabelle)
        except (OSError, ValueError, http.client.HTTPException) as err:
            raise CudyFehler(type(err).__name__) from None

    def _lesen(self, mit_tabelle: bool) -> Abfrage:
        self._cookie = ""
        start = self._abruf("/")
        if "logon.cgi" not in start:
            raise CudyFehler("keine Cudy-Anmeldeseite gefunden")
        daten = {"username": self._benutzer, "password": self._passwort, "logon": "Login"}
        if "allow = 1" not in self._abruf("/logon.cgi", urllib.parse.urlencode(daten)):
            raise CudyAnmeldung("Anmeldung abgelehnt")
        info = self._abruf("/sys_SystemInfoRpm.html")

        def wert(schluessel: str) -> str:
            treffer = re.search(schluessel + r':\s*\["([^"]*)"', info)
            return treffer[1] if treffer else ""

        ergebnis = Abfrage(
            wert("sysnameStr") or self._host,
            wert("macStr").replace(":", "").lower(),
            wert("firmwareStr"),
            wert("hardwareStr"),
        )
        if not ergebnis.mac:
            raise CudyFehler("Geraetedaten fehlen")
        if mit_tabelle:
            ergebnis.ports = self._tabelle()
        return ergebnis

    def _tabelle(self) -> dict[int, list[str]]:
        ports: dict[int, list[str]] = {}
        # Der Switch liefert Teile manchmal doppelt; jeder Eintrag (VLAN, MAC) zaehlt nur einmal
        gelesen: set[tuple[str, str]] = set()
        pfad = "/freshdynamicmac.cgi?firstreq=1&times=4"
        for _ in range(100):
            teile = [t.strip() for t in self._abruf(pfad).split(";")]
            pfad = "/dynamicmacentry.xml"
            if not teile[0].isdigit():
                raise CudyFehler("Sitzung wurde beendet")
            # 4 und 6: weitere Eintraege folgen, 5 und 7: Ende, sonst: noch nicht so weit
            if teile[0] in "4567":
                vorher = len(gelesen)
                for eintrag in teile[2 : 2 + int(teile[1] or 0)]:
                    vlan, mac, bits, _ = eintrag.split(",")
                    mac = mac.lower()
                    gelesen.add((vlan, mac))
                    if int(mac[:2], 16) & 1:
                        continue  # Multicast-Gruppe, kein Geraet
                    maske = int(bits, 16)
                    for port in range(1, maske.bit_length()):
                        if maske >> port & 1 and mac not in ports.setdefault(port, []):
                            ports[port].append(mac)
                if teile[0] in "57":
                    return ports
                if len(gelesen) > vorher and len(gelesen) % 64 == 0:
                    pfad = "/freshdynamicmac.cgi?firstreq=0&times=4"
            time.sleep(0.15)
        raise CudyFehler("MAC-Tabelle unvollstaendig")


def mac_lesbar(mac: str) -> str:
    """Schreibt eine MAC mit Doppelpunkten."""
    return ":".join(mac[i : i + 2] for i in range(0, 12, 2)).upper()


def mac_kurz(text: str) -> str | None:
    """Wandelt jede uebliche Schreibweise in 12 Hexziffern klein; None, wenn es keine MAC ist."""
    mac = re.sub(r"[\s:.-]", "", text).lower()
    return mac if re.fullmatch(r"[0-9a-f]{12}", mac) else None


def nur_mac(name: str, mac: str) -> bool:
    """Router benennen unbekannte Geraete nach ihrer MAC; so ein Name sagt nichts aus."""
    return mac in re.sub(r"[^0-9a-z]", "", name.lower())


def fritz_name(fritzbox: str, mac: str) -> tuple[str, bool] | None:
    """Liefert (Name, haengt per Kabel) aus der FRITZ!Box."""
    dienst = "urn:dslforum-org:service:Hosts:1"
    anfrage = (
        '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
        's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
        f'<u:GetSpecificHostEntry xmlns:u="{dienst}"><NewMACAddress>{mac_lesbar(mac)}</NewMACAddress>'
        "</u:GetSpecificHostEntry></s:Body></s:Envelope>"
    )
    kopf = {"Content-Type": "text/xml", "SOAPAction": f"{dienst}#GetSpecificHostEntry"}
    try:
        with urllib.request.urlopen(
            urllib.request.Request(
                f"http://{fritzbox}:49000/upnp/control/hosts", anfrage.encode(), kopf
            ),
            timeout=4,
        ) as antwort:
            text = antwort.read().decode("utf-8", "replace")
    except (OSError, ValueError, http.client.HTTPException):
        return None
    name = re.search(r"<NewHostName>([^<]+)", text)
    if not name:
        return None
    return html.unescape(name[1]), "<NewInterfaceType>802.11" not in text


def ist_port_mac(mac: str, switche: dict[str, int]) -> bool:
    """Ob ein Switch die MAC fuer einen seiner Ports nutzt: Haupt-MAC + Portnummer.

    switche nennt je Haupt-MAC die Anzahl der Ports. Das Muster ist an Geraeten beobachtet, nicht
    dokumentiert.
    """
    return mac not in switche and any(
        1 <= int(mac, 16) - int(haupt, 16) <= ports for haupt, ports in switche.items()
    )


def direkte_nachbarn(eigene: str, macs: list[str], tabellen: dict[str, dict]) -> list[str]:
    """Findet unter mehreren Cudy-Switchen hinter einem Port den direkt angeschlossenen.

    Direkt ist ein Switch, der an seinem Port zu uns keinen der anderen sieht.
    """
    hier = [m for m in macs if m in tabellen]
    direkt = [
        m
        for m in hier
        if any(
            eigene in dort and not any(a in dort for a in hier if a != m)
            for dort in tabellen[m].values()
        )
    ]
    return direkt or hier


def dazwischen(eigene: str, macs: list[str], nachbarn: list[str], tabellen: dict) -> set[str]:
    """Geraete zwischen uns und dem Nachbarn, etwa ein Router: beide sehen sie zueinander hin."""
    return {
        m
        for n in nachbarn
        for dort in tabellen[n].values()
        if eigene in dort
        for m in macs
        if m in dort and m not in tabellen
    }


def gegenports(eigene: str, nachbarn: list[str], tabellen: dict[str, dict]) -> dict[str, int | None]:
    """Port je Nachbar, an dem er uns sieht; None, wenn er uns gerade nicht eindeutig sieht."""
    ports = {}
    for n in nachbarn:
        treffer = [port for port, dort in tabellen[n].items() if eigene in dort]
        ports[n] = treffer[0] if len(treffer) == 1 else None
    return ports


def beschreibe(
    macs: list[str], namen: dict, nachbarn: dict[str, int | None], zwischen: set[str] = frozenset()
) -> dict:
    """Fasst die Geraete eines Ports zusammen; nachbarn nennt je Switch dessen Gegenport."""
    alle = sorted((namen[m][0] for m in macs), key=str.lower)
    # Ein anderer Cudy-Switch am Port ist der Uplink, sonst zaehlen verkabelte Netzgeraete
    kandidaten = zwischen if nachbarn else macs
    vorn = sorted(namen[m][0] for m in kandidaten if namen[m][1] and NETZGERAET.search(namen[m][0]))
    dazwischen_namen = vorn if nachbarn else []
    vorn = vorn + [namen[m][0] for m in nachbarn]
    vorn = vorn or alle[:3]
    rest = len(alle) - len(vorn)
    return {
        "text": (", ".join(vorn) + (f" +{rest}" if rest else ""))[:250],
        "anzahl": len(alle),
        "geraete": alle,
        "uplinks": [{"device": namen[m][0], "port": port} for m, port in nachbarn.items()],
        "between": dazwischen_namen,
    }
