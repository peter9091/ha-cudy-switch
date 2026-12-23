"""Freiwillige Zusatzwerte per SNMP v2c (nur lesend): Laufzeit und Fehlerzaehler je Port."""

import random
import socket

from .api import CudyFehler

LAUFZEIT = "1.3.6.1.2.1.1.3.0"
FEHLER = "1.3.6.1.2.1.2.2.1.14"
ZAHLEN = (0x02, 0x41, 0x42, 0x43, 0x46)  # Integer, Counter32, Gauge32, TimeTicks, Counter64


def _tlv(tag: int, inhalt: bytes) -> bytes:
    if (n := len(inhalt)) < 128:
        return bytes([tag, n]) + inhalt
    laenge = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([tag, 0x80 | len(laenge)]) + laenge + inhalt


def _zahl(wert: int) -> bytes:
    return _tlv(0x02, wert.to_bytes(wert.bit_length() // 8 + 1, "big"))


def _oid(text: str) -> bytes:
    teile = [int(t) for t in text.split(".")]
    aus = bytearray([teile[0] * 40 + teile[1]])
    for teil in teile[2:]:
        stueck = [teil & 0x7F]
        while teil := teil >> 7:
            stueck.append(0x80 | (teil & 0x7F))
        aus += bytes(reversed(stueck))
    return _tlv(0x06, bytes(aus))


def _lies(daten: bytes, pos: int) -> tuple[int, bytes, int]:
    tag, n, pos = daten[pos], daten[pos + 1], pos + 2
    if n & 0x80:
        k = n & 0x7F
        n, pos = int.from_bytes(daten[pos : pos + k], "big"), pos + k
    if pos + n > len(daten):
        raise ValueError("Antwort abgeschnitten")
    return tag, daten[pos : pos + n], pos + n


def _teile(daten: bytes) -> list[tuple[int, bytes]]:
    pos, aus = 0, []
    while pos < len(daten):
        tag, inhalt, pos = _lies(daten, pos)
        aus.append((tag, inhalt))
    return aus


def _antwort(daten: bytes, nummer: int) -> list[int] | None:
    """Werte der Antwort; None, wenn sie zu einer anderen Anfrage gehoert."""
    _, (_, _), (_, pdu) = _teile(_lies(daten, 0)[1])
    kennung, status, _, (_, werte) = _teile(pdu)
    if int.from_bytes(kennung[1], "big") != nummer:
        return None
    if any(status[1]):
        raise ValueError("SNMP-Fehler")
    aus = []
    for _, paar in _teile(werte):
        _, (tag, roh) = _teile(paar)
        if tag not in ZAHLEN:
            raise ValueError("Wert fehlt")
        aus.append(int.from_bytes(roh, "big"))
    return aus


def snmp_lesen(host: str, community: str, ports: int) -> tuple[float, list[int]]:
    """Liefert (Laufzeit in Sekunden, Fehler je Port)."""
    oids = [LAUFZEIT, *(f"{FEHLER}.{p}" for p in range(1, ports + 1))]
    nummer = random.randrange(1, 2**31 - 1)
    paare = b"".join(_tlv(0x30, _oid(o) + b"\x05\x00") for o in oids)
    pdu = _tlv(0xA0, _zahl(nummer) + _zahl(0) + _zahl(0) + _tlv(0x30, paare))
    paket = _tlv(0x30, _zahl(1) + _tlv(0x04, community.encode()) + pdu)
    try:
        with socket.create_connection((host, 80), timeout=5) as probe:
            ziel = probe.getpeername()  # loest den Namen auf und waehlt IPv4 oder IPv6
        with socket.socket(socket.AF_INET6 if ":" in ziel[0] else socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(2)
            s.connect((ziel[0], 161, *ziel[2:]))
            for _ in range(3):
                s.send(paket)
                try:
                    while (werte := _antwort(s.recv(65535), nummer)) is None:
                        pass
                except TimeoutError:
                    continue
                if len(werte) != len(oids):
                    raise ValueError("Antwort unvollstaendig")
                return werte[0] / 100, werte[1:]
    except (OSError, ValueError, IndexError) as err:
        raise CudyFehler(f"SNMP: {type(err).__name__}") from None
    raise CudyFehler("SNMP: keine Antwort")
