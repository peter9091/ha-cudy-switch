// Karte der Integration "Cudy Switch": Front, Geraete und Durchsatz eines Switches.
// Einstellungen im Karteneditor: device_id (Switch), title, heatmap (Vorgabe an)
// sowie heatmap_color und frame_color als [rot, gruen, blau], je 0 bis 255.
const TEXTE = {
  de: {
    switch: 'Switch', titel: 'Titel (optional)', aus: 'aus', keinLink: 'kein Link', durchsatz: 'Durchsatz', menge: 'Datenmenge seit Neustart',
    fehler: 'Fehler', gesehen: 'zuletzt gesehen', aktiv: (a, n) => `${a} von ${n} Ports aktiv`, laufzeit: 'Laufzeit', tage: 'Tage',
    keineDaten: 'keine Daten vom Switch', waehlen: 'Bitte im Karteneditor einen Cudy-Switch auswählen.',
    hinweis: 'Je Port oben Speed und Durchsatz, darunter die Datenmenge seit dem Neustart des Switches (↓ = am Port empfangen). Blasse Namen: zuletzt gesehen. Farbiger Rahmen: mehrere Geräte am Port; „Uplink → Port 5“ führt zu Port 5 eines anderen eingerichteten Cudy-Switches. Ein Klick auf den Namen zeigt alle Geräte, ein Klick auf die Buchse das passende Feld.',
    heatmap: 'Heatmap (Färbung nach Durchsatz und Datenmenge)', heatmapFarbe: 'Farbe der Heatmap', rahmen: 'Rahmenfarbe für Uplinks und mehrere Geräte', staerke: 'Je kräftiger die Färbung, desto mehr.',
    geraete: n => n === 1 ? '1 Gerät' : `${n} Geräte`, verbunden: 'Verbunden mit', dazwischen: 'Dazwischen', ohneNamen: 'Ohne Namen',
  },
  en: {
    switch: 'Switch', titel: 'Title (optional)', aus: 'off', keinLink: 'no link', durchsatz: 'Throughput', menge: 'Data since restart',
    fehler: 'Errors', gesehen: 'last seen', aktiv: (a, n) => `${a} of ${n} ports active`, laufzeit: 'uptime', tage: 'days',
    keineDaten: 'no data from the switch', waehlen: 'Please select a Cudy switch in the card editor.',
    hinweis: 'Per port: speed and throughput, below the data volume since the switch restarted (↓ = received on the port). Pale names: last seen. Colored frame: several devices on the port; “Uplink → Port 5” leads to port 5 of another configured Cudy switch. Click a name to see all devices, or a socket to find its tile.',
    heatmap: 'Heatmap (shading by throughput and data volume)', heatmapFarbe: 'Heatmap color', rahmen: 'Frame color for uplinks and several devices', staerke: 'The stronger the shading, the more.',
    geraete: n => n === 1 ? '1 device' : `${n} devices`, verbunden: 'Connected to', dazwischen: 'In between', ohneNamen: 'Without a name',
  },
};
let T = TEXTE.en, KOMMA = '.';
// Helleres Blau als die Heatmap, damit sich der Rahmen von ihr abhebt
const RAHMEN = [3, 169, 244];
const HEATMAP = [42, 120, 214];
const farbwert = (wert, vorgabe) => Array.isArray(wert) && wert.length === 3 && wert.every(v => v >= 0 && v <= 255) ? wert.map(Number) : vorgabe;
const helligkeit = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
const NUR_MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
const LEER = ['unknown', 'unavailable', ''];
const sicher = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const zahl = (v, n) => v == null || isNaN(v) ? '–' : v.toFixed(n).replace('.', KOMMA);
const tempo = v => v < 1000 ? `${v} Mbit/s` : `${String(v / 1000).replace('.', KOMMA)} Gbit/s`;
const rate = v => zahl(v, v < 10 ? 2 : v < 100 ? 1 : 0) + (v == null ? '' : '<small> Mbit/s</small>');
// Liefert die CSS-Variablen der Rahmenfarbe; die Schrift auf ihr ist je nach Helligkeit dunkel oder weiss
const rahmen = wert => {
  const rgb = farbwert(wert, RAHMEN);
  return { '--rahmen': rgb.join(','), '--rahmen-schrift': helligkeit(rgb) > 120 ? '#111' : '#fff' };
};
// Faerbt eine Zone, deckkraft 0 bis 1; die Schrift weicht nur vom Theme ab, wenn sie sonst schlecht lesbar waere
const faerbung = ({ rgb, dunkel }, deckkraft) => {
  const hell = helligkeit(rgb) * deckkraft + (dunkel ? 28 : 255) * (1 - deckkraft);
  const schrift = dunkel && hell > 120 ? ';color:#111' : !dunkel && hell < 105 ? ';color:#fff' : '';
  return `background:rgba(${rgb.join(',')},${deckkraft.toFixed(2)})${schrift}`;
};
const menge = b => {
  const v = b / 1e6;
  return b == null ? '–' : v < 1000 ? zahl(v, v < 10 ? 1 : 0) + ' MB'
    : v < 1e6 ? zahl(v / 1e3, v < 1e5 ? 1 : 0) + ' GB' : zahl(v / 1e6, 1) + ' TB';
};

const STIL = `
  :host { display: block; }
  ha-card { padding: 12px; color: var(--primary-text-color); }
  [data-e] { cursor: pointer; }
  .kopf { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 0 12px; margin-bottom: 8px; }
  .titel { font-size: 18px; font-weight: 500; }
  .kopf a { font-size: 13px; color: var(--primary-color); }
  .info { flex-basis: 100%; font-size: 13px; color: var(--secondary-text-color); }
  .fehler { color: var(--error-color); }
  .front { display: flex; gap: 10px; }
  .gruppe { display: grid; flex: 0 1 232px; }
  .front.einzeln .gruppe { flex-basis: 464px; }
  .nr { font-size: 13px; line-height: 20px; text-align: center; }
  svg { display: block; width: 100%; }
  .raster { container-type: inline-size; margin-top: 12px; font-size: 13px; line-height: 17px; font-variant-numeric: tabular-nums; }
  .bloecke { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 12px; }
  .block { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
  .block.versetzt { grid-template-rows: auto auto; grid-auto-flow: column; }
  @container (min-width: 760px) { .block.reihe { grid-template-columns: repeat(8, minmax(0, 1fr)); } }
  .port { display: flex; flex-direction: column; min-width: 0; box-sizing: border-box; padding: 3px; border: 1px solid var(--divider-color); border-radius: 6px; }
  .aus { opacity: .5; }
  .buchse { cursor: pointer; }
  .port.hell, .hell svg { opacity: 1; outline: 3px solid var(--primary-text-color); position: relative; z-index: 1; }
  .hell .nr { font-weight: 700; }
  .oben { display: flex; flex-wrap: wrap; align-items: center; gap: 0 4px; padding: 0 3px; }
  .oben b { font-size: 15px; }
  .led { flex: none; width: 10px; height: 7px; border-radius: 2px; box-sizing: border-box; border: 1px solid var(--secondary-text-color); }
  small { font-size: 10px; }
  .speed { margin-left: auto; white-space: nowrap; font-size: 11px; color: var(--secondary-text-color); }
  .mehrere { border-color: rgb(var(--rahmen)); box-shadow: inset 0 0 0 1px rgb(var(--rahmen)); }
  @container (max-width: 480px) { .oben { padding: 0; column-gap: 2px; } .led { width: 8px; } .speed { font-size: 10px; } }
  .name { padding: 0 4px; min-height: 17px; font: inherit; font-weight: 500; overflow-wrap: anywhere; }
  button.name { border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
  .marke { display: block; width: fit-content; margin-top: 2px; padding: 0 5px; border-radius: 4px; font-size: 11px; background: rgba(var(--rahmen),.2); }
  .marke.uplink { background: rgb(var(--rahmen)); color: var(--rahmen-schrift); }
  .blass { opacity: .55; }
  .werte { margin-top: auto; }
  .zone { padding: 4px; border-radius: 4px; margin-top: 3px; }
  .zone div { display: flex; justify-content: space-between; gap: 2px; white-space: nowrap; }
  .unten { padding: 3px 4px 0; font-size: 12px; color: var(--secondary-text-color); }
  .unten.fehler { color: var(--error-color); font-weight: 700; }
  .hinweis { margin-top: 8px; font-size: 12px; color: var(--secondary-text-color); }
  #details { position: absolute; inset: auto; margin: 0; box-sizing: border-box; width: max-content; max-width: min(620px, calc(100vw - 16px)); max-height: 70vh; overflow: auto;
    padding: 12px 14px; border: 1px solid var(--divider-color); border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.35); font-size: 14px; line-height: 20px;
    background: var(--card-background-color, #fff); color: var(--primary-text-color); }
  .dkopf { display: flex; justify-content: space-between; gap: 24px; font-weight: 500; }
  .dkopf span, .dtitel { color: var(--secondary-text-color); font-weight: 400; }
  .dlink { margin-top: 6px; padding-left: 8px; border-left: 3px solid rgb(var(--rahmen)); }
  .dtitel { margin-top: 8px; font-size: 12px; }
  #details ul { margin: 6px 0 0; padding: 0; list-style: none; columns: 3 150px; column-gap: 20px; }
  #details ul.wenige { columns: auto; }
  #details .dtitel + ul { margin-top: 0; font-variant-numeric: tabular-nums; }
  #details li { break-inside: avoid; overflow-wrap: anywhere; }`;

const led = speed => speed >= 1000 ? '#8fe01c' : speed > 0 ? '#ffb000' : '';

function buchse(d, oben) {
  const kontakte = [17, 19.3, 21.6, 23.9, 26.2, 28.5, 30.8, 33.1]
    .map(x => `<path d="M${x} 30v7" stroke="#6b7f92" stroke-width="1"/>`).join('');
  const farbe = led(d.speed);
  const text = `Port ${d.p}${d.name ? ' · ' + d.name : ''}: ${d.speed > 0 ? tempo(d.speed) : T.keinLink}`;
  const nr = `<div class="nr">${d.p}</div>`;
  const bild = `<svg viewBox="0 0 50 42"><title>${text}</title><defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="1">`
    + '<stop offset="0" stop-color="#f4f4f2"/><stop offset=".5" stop-color="#b9b9b6"/><stop offset="1" stop-color="#e6e6e3"/></linearGradient></defs>'
    + `<g${oben ? '' : ' transform="matrix(1 0 0 -1 0 42)"'}><rect x=".5" y=".5" width="49" height="41" fill="url(#m)" stroke="#77777a"/>`
    + (d.mehrere ? `<rect x="1.5" y="1.5" width="47" height="39" fill="none" style="stroke:rgb(var(--rahmen))" stroke-width="3"/>` : '')
    + `<path d="M5 38V13h8V8h5V4h14v4h5v5h8v25z" fill="#04203a"/>${kontakte}`
    + (farbe ? `<rect x="2.5" y="3.5" width="10" height="6.5" rx="1.2" fill="${farbe}" stroke="#4d5a1e" stroke-width=".8"/>` : '')
    + '</g></svg>';
  return `<div class="buchse" data-p="${d.p}">${oben ? nr + bild : bild + nr}</div>`;
}

function zone(titel, rx, tx, fmt, min, max, ziel, heatmap) {
  const summe = (rx || 0) + (tx || 0);
  const stufe = summe > min ? Math.min(1, Math.log(summe / min) / Math.log(max / min)) : 0;
  const stil = heatmap && summe > 0 ? faerbung(heatmap, 0.08 + 0.92 * stufe) : '';
  return `<div class="zone" title="${titel}" data-e="${sicher(ziel)}" style="${stil}">`
    + `<div><span>↓</span><span>${fmt(rx)}</span></div><div><span>↑</span><span>${fmt(tx)}</span></div></div>`;
}

function name(d) {
  if (!d.name) return '<div class="name"></div>';
  const marke = d.uplinks.length
    // Bei mehreren Gegenstellen stehen die Ports nur in den Details
    ? `<span class="marke uplink">Uplink${d.uplinks.length === 1 && d.uplinks[0].port ? ` →&nbsp;Port&nbsp;${Number(d.uplinks[0].port)}` : ''}</span>`
    : d.geraete.length > 1 ? `<span class="marke">${T.geraete(d.geraete.length)}</span>` : '';
  return `<button class="name${d.blass ? ' blass' : ''}" data-port="${d.p}">${d.name}${marke}</button>`;
}

function details(d) {
  const liste = namen => `<ul${namen.length > 8 ? '' : ' class="wenige"'}>${namen.map(n => `<li>${sicher(n)}</li>`).join('')}</ul>`;
  const benannt = d.geraete.filter(n => !NUR_MAC.test(n)), rest = d.geraete.filter(n => NUR_MAC.test(n));
  return `<div class="dkopf">Port ${d.p}<span>${T.geraete(d.geraete.length)}${d.blass ? ` · ${T.gesehen}` : ''}</span></div>`
    + d.uplinks.map(u => `<div class="dlink">${T.verbunden} <b>${sicher(u.device)}</b>${u.port ? `, Port ${Number(u.port)}` : ''}</div>`).join('')
    + (d.dazwischen.length ? `<div class="dlink">${T.dazwischen}: ${sicher(d.dazwischen.join(', '))}</div>` : '')
    + (benannt.length ? liste(benannt) : '')
    + (rest.length ? `<div class="dtitel">${T.ohneNamen} (${rest.length})</div>${liste(rest)}` : '');
}

function kachel(d, max, heatmap) {
  const an = d.speed > 0;
  return `<div class="port${an ? '' : ' aus'}${d.mehrere ? ' mehrere' : ''}" data-p="${d.p}"><div class="oben" data-e="${sicher(d.eLink)}"><b>${d.p}</b>`
    + `<span class="led" style="background:${led(d.speed) || 'transparent'}"></span><span class="speed">${an ? tempo(d.speed) : T.aus}</span></div>`
    + name(d)
    + `<div class="werte">${zone(T.durchsatz, d.rx_rate, d.tx_rate, rate, 0.01, 1000, d.eRate, heatmap)}`
    + `${zone(T.menge, d.rx, d.tx, menge, max / 1000, max, d.eMenge, heatmap)}</div>`
    + (d.fehler == null ? '' : `<div class="unten${d.fehler > 0 ? ' fehler' : ''}">${T.fehler} ${zahl(d.fehler, 0)}</div>`) + '</div>';
}

const teile = (liste, n) => Array.from({ length: Math.ceil(liste.length / n) }, (_, i) => liste.slice(i * n, i * n + n));

function karte(s) {
  // Bis 8 Ports sitzen alle in einer Reihe, darueber ungerade oben und gerade unten
  const einzeln = s.ports.length <= 8;
  const gruppen = teile(s.ports, 8);
  const max = Math.max(1000, ...s.ports.map(d => (d.rx || 0) + (d.tx || 0)));
  const aktiv = s.ports.filter(d => d.speed > 0).length;
  const h = s.laufzeit;
  const info = s.ports.length
    ? T.aktiv(aktiv, s.ports.length) + (h == null ? '' : ` · ${T.laufzeit} ` + (h < 48 ? zahl(h, 1) + ' h' : Math.floor(h / 24) + ` ${T.tage}`))
    : '<span class="fehler">' + T.keineDaten + '</span>';
  const link = /^https?:\/\//.test(s.url || '') ? `<a href="${sicher(s.url)}" target="_blank" rel="noreferrer">${sicher(s.url.replace(/^https?:\/\//, ''))}</a>` : '';
  const spalten = g => `grid-template-columns:repeat(${einzeln ? g.length : Math.ceil(g.length / 2)},minmax(0,1fr))`;
  const front = gruppen.map(g => `<div class="gruppe" style="${spalten(g)}">`
    + (einzeln ? g.map(d => buchse(d, true)) : [...g.filter(d => d.p % 2).map(d => buchse(d, true)), ...g.filter(d => d.p % 2 === 0).map(d => buchse(d, false))]).join('')
    + '</div>').join('');
  return `<ha-card><div class="kopf"><span class="titel">${sicher(s.name)}</span>${link}<span class="info">${s.modell ? sicher(s.modell) + ' · ' : ''}${info}</span></div>`
    + (s.ports.length ? `<div class="front${einzeln ? ' einzeln' : ''}">${front}</div><div class="raster"><div class="${einzeln ? '' : 'bloecke'}">`
      + gruppen.map(g => `<div class="block ${einzeln ? 'reihe' : 'versetzt'}">${g.map(d => kachel(d, max, s.heatmap)).join('')}</div>`).join('') + '</div></div>'
      + `<div class="hinweis">${T.hinweis}${s.heatmap ? ` ${T.staerke}` : ''}</div>` : '')
    + '</ha-card>';
}

class CudySwitchCard extends HTMLElement {
  setConfig(config) {
    this._config = config;
    this._stand = null;
    for (const [name, wert] of Object.entries(rahmen(config.frame_color))) this.style.setProperty(name, wert);
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${STIL}</style><div id="inhalt"></div><div id="details" popover></div>`;
      this._ports = [];
      this._maus();
      this.shadowRoot.addEventListener('click', e => {
        if (!e.target.closest('#details')) this._leuchte(e.target.closest('[data-p]')?.dataset.p);
        const port = e.target.closest('[data-port]')?.dataset.port;
        if (port) return this._zeige(port, true);
        const entityId = e.target.closest?.('[data-e]')?.dataset.e;
        if (entityId) this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
      });
    }
    if (this._hass) this.hass = this._hass;
  }

  // Die Maus zeigt die Details beim Ueberfahren; ein Klick oder Antippen haelt sie offen
  _maus() {
    const nach = (ms, was) => { clearTimeout(this._uhr); this._uhr = setTimeout(was, ms); };
    const weg = () => nach(250, () => { if (!this._fest) this._details.hidePopover(); });
    this._details = this.shadowRoot.getElementById('details');
    this._details.addEventListener('toggle', e => {
      if (e.newState !== 'closed') return;
      if (this._fest && this._hell === this._offen) this._leuchte();
      this._offen = this._fest = null;
    });
    this.shadowRoot.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || this._fest) return;
      if (!e.target.closest('#details')) this._leuchte(e.target.closest('[data-p]')?.dataset.p);
      const port = e.target.closest('[data-port]')?.dataset.port;
      if (port) nach(this._offen ? 80 : 250, () => this._zeige(port, false));
      else if (e.target.closest('#details')) clearTimeout(this._uhr);
      else weg();
    });
    this.addEventListener('pointerleave', e => {
      if (e.pointerType !== 'mouse' || this._fest) return;
      this._leuchte();
      weg();
    });
  }

  // Hebt Feld und Buchse eines Ports gemeinsam hervor; ohne Port erlischt beides
  _leuchte(port) {
    this._hell = port;
    this.shadowRoot.querySelectorAll('[data-p]').forEach(e => e.classList.toggle('hell', e.dataset.p === port));
  }

  disconnectedCallback() { clearTimeout(this._uhr); }

  _zeige(port, fest) {
    clearTimeout(this._uhr);
    const d = this._ports.find(x => x.p === Number(port)), anker = this.shadowRoot.querySelector(`[data-port="${port}"]`);
    if (!d || !anker) return;
    this._details.innerHTML = details(d);
    this._details.scrollTop = 0;
    this._details.showPopover();
    this._offen = port;
    this._fest = fest;
    // Unter den Namen, bei Platzmangel darueber, immer im sichtbaren Bereich
    const a = anker.getBoundingClientRect(), b = this._details.getBoundingClientRect(), rand = 8;
    const oben = a.bottom + 4 + b.height <= innerHeight - rand ? a.bottom + 4 : Math.max(rand, a.top - 4 - b.height);
    const links = Math.max(rand, Math.min(a.left, document.documentElement.clientWidth - rand - b.width));
    this._details.style.top = `${oben + scrollY}px`;
    this._details.style.left = `${links + scrollX}px`;
  }

  set hass(hass) {
    this._hass = hass;
    const id = this._config.device_id, geraet = hass.devices[id];
    const zustaende = Object.values(hass.entities)
      .filter(e => e.platform === 'cudy_switch' && e.device_id === id)
      .map(e => hass.states[e.entity_id]).filter(Boolean);
    // Nur neu zeichnen, wenn sich etwas geaendert hat
    const stand = [geraet, hass.language, hass.themes?.darkMode, ...zustaende];
    if (this._stand && this._stand.length === stand.length && stand.every((s, i) => s === this._stand[i])) return;
    this._stand = stand;
    const deutsch = (hass.language || '').startsWith('de');
    T = deutsch ? TEXTE.de : TEXTE.en;
    KOMMA = deutsch ? ',' : '.';
    const s = geraet && zustaende.length ? this._lies(geraet, zustaende) : null;
    this._ports = s ? s.ports : [];
    this.shadowRoot.getElementById('inhalt').innerHTML = s ? karte(s) : `<ha-card>${T.waehlen}</ha-card>`;
    this._leuchte(this._hell);
    const offen = this._offen && this._ports.find(d => d.p === Number(this._offen));
    if (offen) this._details.innerHTML = details(offen);
  }

  _lies(g, zustaende) {
    const uebersicht = zustaende.find(s => Array.isArray(s.attributes.ports));
    const neustart = Date.parse(uebersicht?.attributes.last_restart);
    // Die Einzelsensoren eines Ports sind ab Werk aus; dann oeffnet ein Klick die Uebersicht
    const namen = {};
    for (const s of zustaende) if (s.attributes.port && Array.isArray(s.attributes.devices)) namen[s.attributes.port] = s;
    const ports = (uebersicht?.attributes.ports || []).map((d, i) => {
      const p = i + 1, s = namen[p], bekannt = s && !LEER.includes(s.state), a = bekannt ? s.attributes : {};
      const geraete = a.devices || [], uplinks = a.uplinks || [];
      return {
        ...d, p, fehler: d.errors, name: bekannt ? sicher(s.state) : '', blass: bekannt && !a.current,
        geraete, uplinks, dazwischen: a.between || [], mehrere: !!a.current && (geraete.length > 1 || uplinks.length > 0),
        eLink: s?.entity_id, eRate: uebersicht.entity_id, eMenge: uebersicht.entity_id,
      };
    });
    return {
      name: this._config.title || g.name_by_user || g.name || '', modell: g.model, url: g.configuration_url, ports,
      heatmap: this._config.heatmap !== false && { rgb: farbwert(this._config.heatmap_color, HEATMAP), dunkel: !!this._hass.themes?.darkMode },
      laufzeit: isNaN(neustart) ? null : (Date.now() - neustart) / 36e5,
    };
  }

  getCardSize() { return 8; }
  getGridOptions() { return { columns: 'full', rows: 'auto' }; }
  static getStubConfig(hass) {
    return { device_id: Object.values(hass.entities).find(e => e.platform === 'cudy_switch')?.device_id || '' };
  }
  static getConfigElement() { return document.createElement('cudy-switch-card-editor'); }
}

// Formular im Karteneditor. Eigenes Element, weil getConfigForm die Vorgaben nicht anzeigen kann
const VORGABEN = { heatmap: true, heatmap_color: HEATMAP, frame_color: RAHMEN };
class CudySwitchCardEditor extends HTMLElement {
  setConfig(config) { this._config = config; this._zeichne(); }
  set hass(hass) { this._hass = hass; this._zeichne(); }

  _zeichne() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      const t = (this._hass.language || '').startsWith('de') ? TEXTE.de : TEXTE.en;
      const namen = { device_id: t.switch, title: t.titel, heatmap: t.heatmap, heatmap_color: t.heatmapFarbe, frame_color: t.rahmen };
      this._form = document.createElement('ha-form');
      this._form.schema = [
        { name: 'device_id', required: true, selector: { device: { filter: { integration: 'cudy_switch' } } } },
        { name: 'title', selector: { text: {} } },
        { name: 'heatmap', selector: { boolean: {} } },
        { name: 'heatmap_color', selector: { color_rgb: {} } },
        { name: 'frame_color', selector: { color_rgb: {} } },
      ];
      this._form.computeLabel = feld => namen[feld.name];
      this._form.addEventListener('value-changed', e => {
        e.stopPropagation();
        // Vorgaben nicht mit abspeichern
        const config = Object.fromEntries(Object.entries(e.detail.value).filter(([k, v]) => String(v) !== String(VORGABEN[k])));
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
      });
      this.append(this._form);
    }
    this._form.hass = this._hass;
    this._form.data = { ...VORGABEN, ...this._config };
  }
}

if (!customElements.get('cudy-switch-card')) {
  customElements.define('cudy-switch-card', CudySwitchCard);
  customElements.define('cudy-switch-card-editor', CudySwitchCardEditor);
}
window.customCards = window.customCards || [];
window.customCards.push({ type: 'cudy-switch-card', name: 'Cudy Switch', preview: true, description: 'Ports, Geräte und Durchsatz · ports, devices and throughput' });
