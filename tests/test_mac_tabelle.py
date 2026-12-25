"""Lesen der MAC-Tabelle, die der Switch in Teilen liefert; alle Werte sind erfunden."""

from unittest.mock import patch

import pytest

from custom_components.cudy_switch.api import CudyClient, CudyFehler

NEU = "/freshdynamicmac.cgi?firstreq=1&times=4"
WEITER = "/freshdynamicmac.cgi?firstreq=0&times=4"


def _macs(von: int, bis: int) -> list[str]:
    return [f"0200000000{i:02x}" for i in range(von, bis)]


def _teil(status: int, macs: list[str], port: int = 1) -> str:
    return ";".join([str(status), str(len(macs)), *(f"1,{m},{1 << port:x},0" for m in macs)])


def _lesen(*antworten: str) -> tuple[dict[int, list[str]], list[str]]:
    """Liest die Tabelle aus vorgegebenen Antworten; liefert sie und die abgerufenen Pfade."""
    pfade = []
    rest = iter(antworten)

    def abruf(_: CudyClient, pfad: str) -> str:
        pfade.append(pfad)
        return next(rest)

    with patch.object(CudyClient, "_abruf", abruf), patch("time.sleep"):
        return CudyClient("192.0.2.1")._tabelle(), pfade


def test_wiederholter_teil_zaehlt_einmal() -> None:
    a, b = _macs(0, 3), _macs(3, 5)
    ports, _ = _lesen("0;0", _teil(4, a), _teil(4, a), _teil(5, b, 2))
    assert ports == {1: a, 2: b}


def test_wiederholung_stoert_das_blaettern_nicht() -> None:
    """Nach je 64 Eintraegen muss die naechste Seite angefordert werden, und zwar nur einmal."""
    a, b, c = _macs(0, 32), _macs(32, 64), _macs(64, 70)
    ports, pfade = _lesen(
        _teil(4, a), _teil(4, a), _teil(4, b), _teil(4, b), _teil(5, c)
    )
    assert ports == {1: a + b + c}
    assert pfade[0] == NEU
    assert [i for i, p in enumerate(pfade) if p == WEITER] == [3]


def test_gleiche_mac_in_zwei_vlans_zaehlt_einmal() -> None:
    mac = _macs(0, 1)[0]
    assert _lesen(f"5;2;1,{mac},2,0;20,{mac},2,0")[0] == {1: [mac]}


def test_beendete_sitzung() -> None:
    with pytest.raises(CudyFehler):
        _lesen("<html>")
