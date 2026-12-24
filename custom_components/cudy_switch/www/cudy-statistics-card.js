// Karte "Cudy Statistics": Durchsatz und Datenmenge eines Ports als Verlauf, alle Switche zur Auswahl.
// Die Werte kommen von den Mengen-Sensoren der Ports: Stunden und Tage aus der Statistik von Home
// Assistant, der Durchsatz je Minute aus dem Verlauf. Die Sensoren sind ab Werk aus; die Karte schaltet
// sie auf Knopfdruck ein.
// Einstellung im Karteneditor: title.
import { led, sicher } from './basis.js';

const TEXTE = {
  de: {
    titel: 'Port-Statistik', leer: 'Noch kein Cudy-Switch ausgelesen.', keinLink: 'kein Link', sendet: 'Gerät sendet', empfaengt: 'Gerät empfängt',
    tag: 'Durchsatz · 24 Stunden', woche: 'Datenmenge je Stunde · 7 Tage', monat: 'Datenmenge je Tag · 30 Tage',
    aus: n => `Ports noch ohne Aufzeichnung: ${n}`, knopf: n => `Aufzeichnung einschalten (${n} Sensoren)`,
    admin: 'Ein Administrator kann sie in dieser Karte einschalten.', laeuft: 'Wird eingeschaltet …',
    portAus: 'Für diesen Port wird nichts aufgezeichnet.', warten: 'Noch keine Daten. Der Durchsatz erscheint wenige Minuten nach dem Einschalten, Stunden und Tage nach der nächsten vollen Stunde.', keineDaten: 'Noch keine Daten',
    fehler: 'Statistik nicht verfügbar', laden: 'Lädt …', skala: '„Sendet“ und „empfängt“ aus Sicht des Geräts am Port. Jedes Diagramm hat seine eigene Skala.',
  },
  en: {
    titel: 'Port statistics', leer: 'No Cudy switch has been read yet.', keinLink: 'no link', sendet: 'Device sends', empfaengt: 'Device receives',
    tag: 'Throughput · 24 hours', woche: 'Data volume per hour · 7 days', monat: 'Data volume per day · 30 days',
    aus: n => `Ports not yet recorded: ${n}`, knopf: n => `Turn on recording (${n} sensors)`,
    admin: 'An administrator can turn it on in this card.', laeuft: 'Turning on …',
    portAus: 'Nothing is recorded for this port.', warten: 'No data yet. Throughput appears a few minutes after turning on recording, hours and days after the next full hour.', keineDaten: 'No data yet',
    fehler: 'Statistics not available', laden: 'Loading …', skala: '“Sends” and “receives” from the point of view of the device on the port. Each chart has its own scale.',
  },
};
const LEER = ['unknown', 'unavailable', ''];
// Sicht des Geraets: Was der Port empfaengt, hat das Geraet gesendet
const RICHTUNG = { port_received: 'sendet', port_sent: 'empfaengt' };
const BEREICHE = ['tag', 'woche', 'monat'];
const MINUTE = 6e4, STUNDE = 36e5;
// So oft wird die Statistik neu geholt; Home Assistant ergaenzt sie stuendlich
const TAKT = 3e5;
// Masse der Diagramme in px
const HOEHE = 156, LINKS = 44, RECHTS = 14, OBEN = 22, UNTEN = 20;
// Letzte Auswahl; Home Assistant baut die Karte bei jedem Wechsel der Ansicht neu auf
const auswahl = { switch: null, port: null };

const STIL = `
  :host { display: block; --sendet: #f47230; --empfaengt: #257de0; --akzent: 3,169,244; }
  :host(.dunkel) { --sendet: #e76624; --empfaengt: #338ced; }
  ha-card { padding: 16px 20px; color: var(--primary-text-color); font-size: 13px; line-height: 18px; }
  .kopf { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
  .titel { flex: 1 1 auto; font-size: 20px; line-height: 28px; font-weight: 500; }
  button { font: inherit; color: inherit; text-align: left; cursor: pointer; border: 1px solid var(--divider-color); border-radius: 10px; background: none; }
  button:focus-visible { outline: 2px solid rgb(var(--akzent)); outline-offset: 1px; }
  button[aria-pressed=true] { border-color: rgb(var(--akzent)); background: rgba(var(--akzent),.13); }
  .switch { padding: 7px 14px; }
  #ports { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 8px; }
  .port { padding: 7px 10px; min-width: 0; }
  .port.ohne { opacity: .5; }
  .port b { font-size: 14px; font-weight: 500; }
  .port i { float: right; width: 10px; height: 7px; margin-top: 5px; box-sizing: border-box; border: 1px solid var(--secondary-text-color); border-radius: 2px; }
  .port div { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-height: 18px; font-size: 12px; color: var(--secondary-text-color); }
  .meldung { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-top: 14px; padding: 10px 14px; border-radius: 10px; background: rgba(var(--akzent),.1); }
  .meldung button { padding: 6px 14px; border-color: rgb(var(--akzent)); font-weight: 500; }
  .wahl { margin: 20px 0 10px; font-size: 18px; line-height: 24px; font-weight: 500; overflow-wrap: anywhere; }
  .wahl span { margin-left: 8px; font-size: 13px; font-weight: 400; color: var(--secondary-text-color); }
  #diagramme { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .diagramm { position: relative; min-width: 0; box-sizing: border-box; padding: 12px 14px; border: 1px solid var(--divider-color); border-radius: 12px; }
  .art { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 500; }
  .art i { flex: none; width: 10px; height: 10px; border-radius: 3px; }
  .art span { margin-left: auto; font-size: 12px; font-weight: 400; text-align: right; color: var(--secondary-text-color); }
  svg { display: block; width: 100%; height: ${HOEHE}px; margin-top: 6px; touch-action: pan-y; }
  text { font-size: 11px; fill: var(--secondary-text-color); }
  .netz { stroke: var(--divider-color); }
  .zeiger { stroke: var(--secondary-text-color); stroke-dasharray: 3 3; visibility: hidden; }
  .ohneDaten { display: grid; place-items: center; height: ${HOEHE}px; margin-top: 6px; text-align: center; color: var(--secondary-text-color); }
  .allen { grid-column: 1 / -1; padding: 28px 20px; text-align: center; color: var(--secondary-text-color); }
  .tip { position: absolute; top: 36px; padding: 3px 9px; border: 1px solid var(--divider-color); border-radius: 8px; white-space: nowrap; pointer-events: none; font-size: 12px;
    background: var(--card-background-color, #fff); box-shadow: 0 2px 8px rgba(0,0,0,.25); font-variant-numeric: tabular-nums; }
  .hinweis { margin-top: 12px; font-size: 12px; color: var(--secondary-text-color); }
  .schmal #ports { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .schmal #diagramme { grid-template-columns: 1fr; }
  .schmal .wahl span { display: block; margin: 0; }
  [hidden] { display: none; }`;

// Kleinster runder Wert ab v fuer das Ende der Achse
const rund = v => {
  const zehner = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 8, 10].map(k => k * zehner).find(k => k >= v * 0.9999);
};

// Einheit passend zum groessten Wert: [Name, Faktor]
const einheitRate = max => max < 0.1 ? ['kbit/s', 1000] : ['Mbit/s', 1];
const einheitMenge = max => max < 1 ? ['kB', 1000] : max < 1000 ? ['MB', 1] : max < 1e6 ? ['GB', 1e-3] : ['TB', 1e-6];

// Umrechnung der Einheit eines Mengen-Sensors in MB; in Home Assistant ist sie je Sensor einstellbar
const inMB = einheit => {
  const [, vorsatz, binaer, art] = /^([kMGTPEZY]?)(i?)(B|bit)$/.exec(einheit) || [, 'M', '', 'B'];
  return (binaer ? 1024 : 1000) ** ' kMGTPEZY'.indexOf(vorsatz || ' ') / 1e6 / (art === 'bit' ? 8 : 1);
};

// Zaehlerstaende [{ s, lu in s }] zu [[Zeit in ms, Mbit/s], ...]; null = keine Messung.
// Home Assistant speichert nur Aenderungen: Ohne neuen Eintrag stand der Zaehler still, also 0.
function durchsatz(verlauf, von, jetzt, faktor) {
  const punkte = [];
  let alt = null;
  const ruhe = bis => {
    let z = alt.t + MINUTE;
    for (; z <= bis - MINUTE / 2; z += MINUTE) punkte.push([z, 0]);
    return z > alt.t + MINUTE;
  };
  for (const { s, lu } of verlauf) {
    const t = Math.max(von, lu * 1000), v = s === '' ? NaN : Number(s);
    if (isNaN(v)) {
      if (alt) punkte.push([t, null]);
      alt = null;
      continue;
    }
    if (alt && t > alt.t) {
      const dauer = ruhe(t) ? MINUTE : t - alt.t;
      // Kleinerer Stand: Der Zaehler des Switches hat neu begonnen
      punkte.push([t, v < alt.v ? null : (v - alt.v) * faktor * 8000 / dauer]);
    }
    alt = { t, v };
  }
  if (alt) ruhe(jetzt);
  return punkte;
}

class CudyStatisticsCard extends HTMLElement {
  setConfig(config) {
    this._config = config;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${STIL}</style><ha-card><div id="inhalt"><div class="kopf"></div><div id="ports"></div>`
        + '<div class="meldung" hidden></div><div class="wahl"></div><div id="diagramme"></div><div class="hinweis"></div></div></ha-card>';
      this._e = name => this.shadowRoot.querySelector(name);
      this.shadowRoot.addEventListener('click', e => this._klick(e));
      this.shadowRoot.addEventListener('pointermove', e => this._zeiger(e));
      this.shadowRoot.addEventListener('pointerdown', e => this._zeiger(e));
      this.addEventListener('pointerleave', () => this._zeiger());
      this._groesse = new ResizeObserver(() => this._breiteGeaendert());
    }
    this._stand = null;
    if (this._hass) this.hass = this._hass;
  }

  connectedCallback() {
    if (!this.shadowRoot) return;
    this._groesse.observe(this._e('#inhalt'));
    this._uhr = setInterval(() => this._sensoren ? this._hole() : this._suche(), TAKT);
    if (this._sensoren) this._hole();
  }

  disconnectedCallback() {
    this._groesse?.disconnect();
    clearInterval(this._uhr);
    this._abmelden();
    this._schluessel = null;
  }

  get _T() { return (this._hass.language || '').startsWith('de') ? TEXTE.de : TEXTE.en; }

  set hass(hass) {
    this._hass = hass;
    if (hass.entities !== this._entities) {
      this._entities = hass.entities;
      this._suche();
    }
    const eigene = Object.values(hass.entities).filter(e => e.platform === 'cudy_switch');
    const stand = [hass.language, hass.themes?.darkMode, hass.devices, ...eigene.map(e => hass.states[e.entity_id])];
    if (this._stand && this._stand.length === stand.length && stand.every((s, i) => s === this._stand[i])) return;
    this._stand = stand;
    this.classList.toggle('dunkel', !!hass.themes?.darkMode);
    this._switche = this._lies(eigene);
    this._zeichne();
  }

  // Switche mit ihren Ports: [{ id, name, ports: [{ p, name, speed }] }]
  _lies(eigene) {
    const switche = {};
    for (const e of eigene) {
      const s = this._hass.states[e.entity_id], g = this._hass.devices[e.device_id];
      if (!s || !g) continue;
      const ziel = switche[g.id] ??= { id: g.id, name: g.name_by_user || g.name || '', ports: [], werte: [] };
      if (Array.isArray(s.attributes.ports)) ziel.werte = s.attributes.ports;
      if (s.attributes.port && Array.isArray(s.attributes.devices)) ziel.ports.push({ p: s.attributes.port, name: LEER.includes(s.state) ? '' : s.state });
    }
    for (const s of Object.values(switche)) {
      s.ports.sort((a, b) => a.p - b.p);
      for (const d of s.ports) d.speed = s.werte[d.p - 1]?.speed || 0;
    }
    return Object.values(switche).filter(s => s.ports.length).sort((a, b) => a.name.localeCompare(b.name));
  }

  // Die Mengen-Sensoren aus dem Register; ausgeschaltete stehen nicht in hass.entities
  async _suche() {
    if (this._sucht) return;
    this._sucht = true;
    await new Promise(fertig => setTimeout(fertig, this._sensoren ? 500 : 0));
    this._sucht = false;
    try {
      const alle = await this._hass.callWS({ type: 'config/entity_registry/list' });
      this._sensoren = alle.filter(e => e.platform === 'cudy_switch' && RICHTUNG[e.translation_key]).map(e => ({
        id: e.entity_id, geraet: e.device_id, richtung: RICHTUNG[e.translation_key], aus: e.disabled_by,
        port: Number(/_port_(\d+)_/.exec(e.unique_id)?.[1]),
      }));
      this._fehler = null;
    } catch (err) {
      this._fehler = err.message || String(err);
    }
    this._zeichne();
    this._hole();
  }

  // Statistik des gewaehlten Ports; daten = { woche, monat }, je Richtung [[Beginn in ms, Wert in MB], ...]
  async _hole() {
    const { switch: geraet, port } = auswahl;
    const sensoren = (this._sensoren || []).filter(s => s.geraet === geraet && s.port === port && !s.aus);
    const schluessel = `${geraet}/${port}/${sensoren.map(s => s.id)}`;
    const neu = schluessel !== this._schluessel;
    this._schluessel = schluessel;
    this._aktiv = sensoren.length > 0;
    if (neu) {
      this._daten = null;
      this._abmelden();
      if (this._aktiv) this._abonniere(sensoren);
    }
    if (!this._aktiv) return this._diagramme();
    const heute = this._mitternacht(Date.now());
    const bereiche = { woche: ['hour', this._mitternacht(heute, -6)], monat: ['day', this._mitternacht(heute, -29)] };
    if (!this._daten) this._diagramme();
    try {
      const antworten = await Promise.all(Object.values(bereiche).map(([period, von]) => this._hass.callWS({
        type: 'recorder/statistics_during_period', start_time: new Date(von).toISOString(), period, types: ['change'],
        statistic_ids: sensoren.map(s => s.id), units: { information: 'MB' },
      })));
      if (schluessel !== this._schluessel) return;
      this._daten = {};
      Object.entries(bereiche).forEach(([name, [, von]], i) => {
        this._daten[name] = { von };
        for (const s of sensoren) this._daten[name][s.richtung] = (antworten[i][s.id] || []).filter(w => w.change != null).map(w => [w.start, w.change]);
      });
      this._fehler = null;
    } catch (err) {
      if (schluessel !== this._schluessel) return;
      this._fehler = err.message || String(err);
    }
    this._diagramme();
  }

  // Verlauf der letzten 24 Stunden; danach meldet Home Assistant jede neue Messung von selbst
  _abonniere(sensoren) {
    const abo = this._abo = { sensoren, verlauf: null };
    abo.ende = this._hass.connection.subscribeMessage(({ states }) => {
      if (abo !== this._abo) return;
      abo.verlauf ??= {};
      for (const [id, neu] of Object.entries(states)) {
        // Nach einem Verbindungsabbruch kommt der ganze Verlauf noch einmal
        if (neu.length) abo.verlauf[id] = [...(abo.verlauf[id] || []).filter(z => z.lu < neu[0].lu), ...neu];
      }
      this._diagramme();
    }, {
      type: 'history/stream', start_time: new Date(Date.now() - 24 * STUNDE).toISOString(), entity_ids: sensoren.map(s => s.id),
      minimal_response: true, no_attributes: true, significant_changes_only: false,
    });
    abo.ende.catch(err => {
      if (abo !== this._abo) return;
      abo.fehler = err.message || String(err);
      this._diagramme();
    });
  }

  _abmelden() {
    this._abo?.ende.then(ende => ende()).catch(() => {});
    this._abo = null;
  }

  _tag(jetzt) {
    const von = jetzt - 24 * STUNDE, tag = { von };
    for (const s of this._abo.sensoren) {
      const verlauf = this._abo.verlauf[s.id] || [];
      // Was aelter ist, faellt weg, bis auf den letzten Stand vor Beginn
      const ab = verlauf.findLastIndex(z => z.lu * 1000 <= von);
      if (ab > 0) verlauf.splice(0, ab);
      tag[s.richtung] = durchsatz(verlauf, von, jetzt, inMB(this._hass.states[s.id]?.attributes.unit_of_measurement));
    }
    return tag;
  }

  // Schaltet alle Mengen-Sensoren ein, die nur ab Werk aus sind; Home Assistant laedt die Integration danach selbst neu
  async _einschalten() {
    this._schaltet = true;
    this._zeichne();
    try {
      for (const s of this._sensoren.filter(x => x.aus === 'integration')) {
        await this._hass.callWS({ type: 'config/entity_registry/update', entity_id: s.id, disabled_by: null });
      }
    } catch (err) {
      this._fehler = err.message || String(err);
    }
    this._schaltet = false;
    this._suche();
  }

  _klick(e) {
    const knopf = e.target.closest('button');
    if (!knopf) return;
    if (knopf.dataset.switch) Object.assign(auswahl, { switch: knopf.dataset.switch, port: null });
    else if (knopf.dataset.port) auswahl.port = Number(knopf.dataset.port);
    else return this._einschalten();
    this._zeichne();
    this._hole();
  }

  _format(optionen) {
    return new Intl.DateTimeFormat(this._hass.language, { timeZone: this._hass.config.time_zone, ...optionen });
  }

  _zahl(v, stellen = v < 10 ? 2 : v < 100 ? 1 : 0) {
    return v.toLocaleString(this._hass.language, { maximumFractionDigits: stellen });
  }

  // Beginn des Tages in der Zeitzone von Home Assistant, um tage verschoben; auch bei Zeitumstellung richtig
  _mitternacht(ms, tage = 0) {
    const t = ms + tage * 24 * STUNDE + (tage ? 12 * STUNDE : 0);
    const uhr = new Intl.DateTimeFormat('en', { timeZone: this._hass.config.time_zone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' });
    const minuten = z => { const [h, m] = uhr.format(z).split(':').map(Number); return h * 60 + m; };
    let start = Math.floor(t / 6e4) * 6e4 - minuten(t) * 6e4;
    const rest = minuten(start);
    if (rest) start += (rest > 720 ? 1440 - rest : -rest) * 6e4;
    return start;
  }

  // Alles ausser den Diagrammen
  _zeichne() {
    if (!this._switche) return;
    const T = this._T, titel = `<div class="titel">${sicher(this._config.title || T.titel)}</div>`;
    const s = this._switche.find(x => x.id === auswahl.switch) || this._switche[0];
    if (!s) {
      this._e('.kopf').innerHTML = titel;
      this._e('.wahl').textContent = T.leer;
      for (const leer of ['#ports', '#diagramme', '.hinweis']) this._e(leer).innerHTML = '';
      this._e('.meldung').hidden = true;
      return;
    }
    const d = s.ports.find(x => x.p === auswahl.port) || s.ports.find(x => x.speed > 0) || s.ports[0];
    const neu = auswahl.switch !== s.id || auswahl.port !== d.p;
    Object.assign(auswahl, { switch: s.id, port: d.p });
    this._e('.kopf').innerHTML = titel + this._switche.map(x => `<button class="switch" data-switch="${sicher(x.id)}" aria-pressed="${x === s}">${sicher(x.name)}</button>`).join('');
    this._e('#ports').innerHTML = s.ports.map(x => `<button class="port${x.speed ? '' : ' ohne'}" data-port="${Number(x.p)}" aria-pressed="${x === d}" title="${sicher(x.name)}">`
      + `<i style="background:${led(x.speed) || 'transparent'}"></i><b>${Number(x.p)}</b><div>${sicher(x.name) || '–'}</div></button>`).join('');
    this._e('.wahl').innerHTML = `Port ${Number(d.p)}${d.name ? ` · ${sicher(d.name)}` : ''}<span>${sicher(s.name)} · ${d.speed ? `${Number(d.speed)} Mbit/s` : T.keinLink}</span>`;
    this._e('.hinweis').textContent = T.skala;
    const aus = (this._sensoren || []).filter(x => x.aus === 'integration'), meldung = this._e('.meldung');
    meldung.hidden = !aus.length && !this._schaltet;
    meldung.innerHTML = this._schaltet ? T.laeuft : `<span>${T.aus(new Set(aus.map(x => `${x.geraet}/${x.port}`)).size)}</span>`
      + (this._hass.user?.is_admin ? `<button>${T.knopf(aus.length)}</button>` : `<span>${T.admin}</span>`);
    if (neu) this._hole();
  }

  _breiteGeaendert() {
    const breite = this._e('#inhalt').clientWidth;
    if (!breite || breite === this._breite) return;
    this._breite = breite;
    this._e('#inhalt').classList.toggle('schmal', breite < 600);
    this._diagramme();
  }

  _diagramme() {
    if (!this._breite || !this._switche?.length) return;
    const T = this._T, richtungen = Object.values(RICHTUNG), jetzt = Date.now();
    const daten = this._daten && this._abo?.verlauf ? { ...this._daten, jetzt, tag: this._tag(jetzt) } : null;
    this._kurven = [];
    // Gilt eine Meldung fuer alle Diagramme, steht sie nur einmal da
    const fehler = this._fehler || this._abo?.fehler;
    const allen = fehler ? `${T.fehler}: ${fehler}` : !this._sensoren || (this._aktiv && !daten) ? T.laden : !this._aktiv ? T.portAus
      : BEREICHE.some(b => richtungen.some(r => daten[b][r]?.length)) ? null : T.warten;
    const kasten = (bereich, richtung) => {
      const werte = daten[bereich][richtung];
      return `<div class="diagramm"><div class="art"><i style="background:var(--${richtung})"></i>${T[richtung]}<span>${T[bereich]}</span></div>`
        + (werte?.some(p => p[1] != null) ? this._kurve(daten, bereich, richtung, werte) : `<div class="ohneDaten">${T.keineDaten}</div>`) + '</div>';
    };
    this._e('#diagramme').innerHTML = allen ? `<div class="diagramm allen">${sicher(allen)}</div>` : BEREICHE.flatMap(b => richtungen.map(r => kasten(b, r))).join('');
  }

  // Ein Diagramm als SVG: der Tag als Linie, Woche und Monat als Balken
  _kurve(daten, bereich, richtung, werte) {
    const { von } = daten[bereich], heute = this._mitternacht(daten.jetzt), linie = bereich === 'tag';
    const bis = linie ? daten.jetzt : this._mitternacht(heute, 1);
    // Innenbreite: eine oder zwei Spalten, abzueglich 12 px Luecke, 28 px Innenabstand und 2 px Rahmen je Kasten
    const breite = (this._breite < 600 ? this._breite : (this._breite - 12) / 2) - 30;
    const punkte = werte.filter(p => p[1] != null);
    const max = punkte.reduce((m, p) => Math.max(m, p[1]), 0);
    const [einheit, faktor] = (linie ? einheitRate : einheitMenge)(max || 1);
    const ende = max > 0 ? rund(max * faktor) : 1;
    const x = t => LINKS + (t - von) / (bis - von) * (breite - LINKS - RECHTS);
    const y = v => HOEHE - UNTEN - v * faktor / ende * (HOEHE - OBEN - UNTEN);
    const boden = y(0);

    let svg = `<text x="0" y="10">${einheit}</text>`;
    for (const teil of [0, 0.5, 1]) {
      const h = y(ende * teil / faktor);
      svg += `<path class="netz" d="M${LINKS} ${h}H${breite - RECHTS}"/><text x="${LINKS - 6}" y="${h + 4}" text-anchor="end">${this._zahl(ende * teil, 2)}</text>`;
    }
    const marken = [];
    if (linie) {
      for (const tag of [this._mitternacht(von), heute]) for (const h of [0, 6, 12, 18]) if (tag + h * STUNDE > von + STUNDE / 2) marken.push(tag + h * STUNDE);
    } else {
      const schritt = bereich === 'woche' ? 1 : 7;
      for (let i = 0; i * schritt < (bereich === 'woche' ? 7 : 30); i++) marken.push(this._mitternacht(heute, -i * schritt) + 12 * STUNDE);
    }
    const achse = this._format(linie ? { hour: 'numeric' } : { day: 'numeric', month: 'numeric' });
    for (const t of new Set(marken)) if (t < bis) svg += `<text x="${x(t)}" y="${HOEHE - 4}" text-anchor="middle">${achse.format(t)}</text>`;

    const farbe = `var(--${richtung})`;
    if (linie) {
      // Fehlt eine Messung, bleibt eine Luecke
      const stuecke = [[]];
      for (const p of werte) p[1] == null ? stuecke.push([]) : stuecke.at(-1).push(p);
      for (const s of stuecke.filter(x => x.length)) {
        const zug = 'M' + s.map(([t, v]) => `${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('L') + (s.length > 1 ? '' : 'h1');
        svg += `<path d="${zug}V${boden}H${x(s[0][0]).toFixed(1)}Z" style="fill:${farbe}" opacity=".12"/><path d="${zug}" fill="none" style="stroke:${farbe}" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/>`;
      }
    } else {
      const dauer = bereich === 'woche' ? STUNDE : 24 * STUNDE, luecke = bereich === 'woche' ? 0.6 : 3;
      for (const [t, v] of punkte) {
        if (!(v > 0)) continue;
        const b = Math.max(1, x(t + dauer) - x(t) - luecke), h = Math.max(1, boden - y(v)), r = Math.min(3, b / 3, h);
        svg += `<path style="fill:${farbe}" d="M${x(t).toFixed(1)} ${boden}v${(r - h).toFixed(1)}q0 ${-r} ${r} ${-r}h${(b - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}v${(h - r).toFixed(1)}z"/>`;
      }
    }
    this._kurven.push({ punkte, x, breite, bereich, mitte: linie ? 0 : (bereich === 'woche' ? 0.5 : 12) * STUNDE });
    return `<svg viewBox="0 0 ${breite} ${HOEHE}" data-k="${this._kurven.length - 1}" role="img" aria-label="${this._T[richtung]}, ${this._T[bereich]}">${svg}<path class="zeiger" d="M0 ${OBEN}V${boden}"/></svg><div class="tip" hidden></div>`;
  }

  // Zeigt den Wert unter Maus oder Finger
  _zeiger(e) {
    const svg = e?.target.closest?.('svg[data-k]');
    if (this._tip && this._tip !== svg) {
      this._tip.querySelector('.zeiger').style.visibility = '';
      this._tip.nextElementSibling.hidden = true;
    }
    this._tip = svg;
    if (!svg) return;
    const k = this._kurven[svg.dataset.k], rand = svg.getBoundingClientRect();
    const px = (e.clientX - rand.left) * k.breite / rand.width;
    const [t, v] = k.punkte.reduce((a, b) => Math.abs(k.x(b[0] + k.mitte) - px) < Math.abs(k.x(a[0] + k.mitte) - px) ? b : a);
    const [einheit, faktor] = (k.bereich === 'tag' ? einheitRate : einheitMenge)(v || 1);
    const zeit = this._format(k.bereich === 'monat' ? { day: 'numeric', month: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t);
    const mitte = k.x(t + k.mitte), linie = svg.querySelector('.zeiger'), tip = svg.nextElementSibling;
    linie.setAttribute('transform', `translate(${mitte})`);
    linie.style.visibility = 'visible';
    tip.textContent = `${zeit}: ${this._zahl(v * faktor)} ${einheit}`;
    tip.hidden = false;
    tip.style.left = `${Math.max(4, Math.min(mitte + 14 - tip.offsetWidth / 2, k.breite + 24 - tip.offsetWidth))}px`;
  }

  getCardSize() { return 14; }
  getGridOptions() { return { columns: 'full', rows: 'auto' }; }
  static getStubConfig() { return {}; }
  static getConfigForm() {
    return { schema: [{ name: 'title', selector: { text: {} } }], computeLabel: (_, localize) => localize('ui.panel.lovelace.editor.card.generic.title') };
  }
}

if (!customElements.get('cudy-statistics-card')) customElements.define('cudy-statistics-card', CudyStatisticsCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'cudy-statistics-card', name: 'Cudy Statistics', preview: true, description: 'Verlauf von Durchsatz und Datenmenge je Port · throughput and data volume history per port' });
