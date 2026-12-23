// Karte der Integration "Cudy Switch": Front, Geraete und Durchsatz eines Switches.
// Einzige Einstellung ist der Switch (device_id), auswaehlbar im Karteneditor.
const TEXTE = {
  de: {
    switch: 'Switch', titel: 'Titel (optional)', aus: 'aus', keinLink: 'kein Link', durchsatz: 'Durchsatz in Mbit/s', menge: 'Datenmenge seit Neustart',
    fehler: 'Fehler', gesehen: 'zuletzt gesehen', aktiv: (a, n) => `${a} von ${n} Ports aktiv`, laufzeit: 'Laufzeit', tage: 'Tage',
    keineDaten: 'keine Daten vom Switch', waehlen: 'Bitte im Karteneditor einen Cudy-Switch auswählen.',
    hinweis: 'Je Port oben Speed und Durchsatz in Mbit/s, darunter die Datenmenge seit dem Neustart des Switches (↓ = am Port empfangen). Je kräftiger das Blau, desto mehr. Blasse Namen: zuletzt gesehen.',
  },
  en: {
    switch: 'Switch', titel: 'Title (optional)', aus: 'off', keinLink: 'no link', durchsatz: 'Throughput in Mbit/s', menge: 'Data since restart',
    fehler: 'Errors', gesehen: 'last seen', aktiv: (a, n) => `${a} of ${n} ports active`, laufzeit: 'uptime', tage: 'days',
    keineDaten: 'no data from the switch', waehlen: 'Please select a Cudy switch in the card editor.',
    hinweis: 'Per port: speed and throughput in Mbit/s, below the data volume since the switch restarted (↓ = received on the port). The stronger the blue, the more. Pale names: last seen.',
  },
};
let T = TEXTE.en, KOMMA = '.';
const LEER = ['unknown', 'unavailable', ''];
const sicher = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const zahl = (v, n) => v == null || isNaN(v) ? '–' : v.toFixed(n).replace('.', KOMMA);
const rate = v => zahl(v, v < 10 ? 2 : v < 100 ? 1 : 0);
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
  .oben { display: flex; align-items: center; gap: 4px; padding: 0 3px; }
  .oben b { font-size: 15px; }
  .led { flex: none; width: 10px; height: 7px; border-radius: 2px; box-sizing: border-box; border: 1px solid var(--secondary-text-color); }
  .speed { margin-left: auto; font-size: 11px; color: var(--secondary-text-color); }
  .name { padding: 0 4px; min-height: 17px; font-weight: 500; overflow-wrap: anywhere; }
  .blass { opacity: .55; }
  .werte { margin-top: auto; }
  .zone { padding: 4px; border-radius: 4px; margin-top: 3px; }
  .zone div { display: flex; justify-content: space-between; gap: 2px; white-space: nowrap; }
  .unten { padding: 3px 4px 0; font-size: 12px; color: var(--secondary-text-color); }
  .unten.fehler { color: var(--error-color); font-weight: 700; }
  .hinweis { margin-top: 8px; font-size: 12px; color: var(--secondary-text-color); }`;

const led = speed => speed >= 1000 ? '#8fe01c' : speed > 0 ? '#ffb000' : '';

function buchse(d, oben) {
  const kontakte = [17, 19.3, 21.6, 23.9, 26.2, 28.5, 30.8, 33.1]
    .map(x => `<path d="M${x} 30v7" stroke="#6b7f92" stroke-width="1"/>`).join('');
  const farbe = led(d.speed);
  const text = `Port ${d.p}${d.name ? ' · ' + d.name : ''}: ${d.speed > 0 ? d.speed + ' Mbit/s' : T.keinLink}`;
  const nr = `<div class="nr">${d.p}</div>`;
  const bild = `<svg viewBox="0 0 50 42"><title>${text}</title><defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="1">`
    + '<stop offset="0" stop-color="#f4f4f2"/><stop offset=".5" stop-color="#b9b9b6"/><stop offset="1" stop-color="#e6e6e3"/></linearGradient></defs>'
    + `<g${oben ? '' : ' transform="matrix(1 0 0 -1 0 42)"'}><rect x=".5" y=".5" width="49" height="41" fill="url(#m)" stroke="#77777a"/>`
    + `<path d="M5 38V13h8V8h5V4h14v4h5v5h8v25z" fill="#04203a"/>${kontakte}`
    + (farbe ? `<rect x="2.5" y="3.5" width="10" height="6.5" rx="1.2" fill="${farbe}" stroke="#4d5a1e" stroke-width=".8"/>` : '')
    + '</g></svg>';
  return `<div data-e="${sicher(d.eLink)}">${oben ? nr + bild : bild + nr}</div>`;
}

function zone(titel, rx, tx, fmt, min, max, ziel) {
  const summe = (rx || 0) + (tx || 0);
  const stufe = summe > min ? Math.min(1, Math.log(summe / min) / Math.log(max / min)) : 0;
  const farbe = summe > 0 ? `rgba(42,120,214,${(0.08 + 0.92 * stufe).toFixed(2)})` : 'transparent';
  return `<div class="zone" title="${titel}" data-e="${sicher(ziel)}" style="background:${farbe}">`
    + `<div><span>↓</span><span>${fmt(rx)}</span></div><div><span>↑</span><span>${fmt(tx)}</span></div></div>`;
}

function kachel(d, max) {
  const an = d.speed > 0;
  return `<div class="port${an ? '' : ' aus'}"><div class="oben" data-e="${sicher(d.eLink)}"><b>${d.p}</b>`
    + `<span class="led" style="background:${led(d.speed) || 'transparent'}"></span><span class="speed">${an ? d.speed : T.aus}</span></div>`
    + `<div class="name${d.blass ? ' blass' : ''}" data-e="${sicher(d.eName)}" title="${d.liste}${d.blass ? ` (${T.gesehen})` : ''}">${d.name}</div>`
    + `<div class="werte">${zone(T.durchsatz, d.rx_rate, d.tx_rate, rate, 0.01, 1000, d.eRate)}`
    + `${zone(T.menge, d.rx, d.tx, menge, max / 1000, max, d.eMenge)}</div>`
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
      + gruppen.map(g => `<div class="block ${einzeln ? 'reihe' : 'versetzt'}">${g.map(d => kachel(d, max)).join('')}</div>`).join('') + '</div></div>'
      + `<div class="hinweis">${T.hinweis}</div>` : '')
    + '</ha-card>';
}

class CudySwitchCard extends HTMLElement {
  setConfig(config) {
    this._config = config;
    this._stand = null;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${STIL}</style><div id="inhalt"></div>`;
      this.shadowRoot.addEventListener('click', e => {
        const entityId = e.target.closest?.('[data-e]')?.dataset.e;
        if (entityId) this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
      });
    }
    if (this._hass) this.hass = this._hass;
  }

  set hass(hass) {
    this._hass = hass;
    const id = this._config.device_id, geraet = hass.devices[id];
    const zustaende = Object.values(hass.entities)
      .filter(e => e.platform === 'cudy_switch' && e.device_id === id)
      .map(e => hass.states[e.entity_id]).filter(Boolean);
    // Nur neu zeichnen, wenn sich etwas geaendert hat
    const stand = [geraet, hass.language, ...zustaende];
    if (this._stand && this._stand.length === stand.length && stand.every((s, i) => s === this._stand[i])) return;
    this._stand = stand;
    const deutsch = (hass.language || '').startsWith('de');
    T = deutsch ? TEXTE.de : TEXTE.en;
    KOMMA = deutsch ? ',' : '.';
    this.shadowRoot.getElementById('inhalt').innerHTML = geraet && zustaende.length
      ? karte(this._lies(geraet, zustaende)) : `<ha-card>${T.waehlen}</ha-card>`;
  }

  _lies(g, zustaende) {
    const uebersicht = zustaende.find(s => Array.isArray(s.attributes.ports));
    const neustart = Date.parse(uebersicht?.attributes.last_restart);
    // Die Einzelsensoren eines Ports sind ab Werk aus; dann oeffnet ein Klick die Uebersicht
    const namen = {};
    for (const s of zustaende) if (s.attributes.port && Array.isArray(s.attributes.devices)) namen[s.attributes.port] = s;
    const ports = (uebersicht?.attributes.ports || []).map((d, i) => {
      const p = i + 1, s = namen[p], bekannt = s && !LEER.includes(s.state);
      return {
        ...d, p, fehler: d.errors, name: bekannt ? sicher(s.state) : '', blass: bekannt && !s.attributes.current,
        liste: bekannt ? sicher(s.attributes.devices.join(', ')) : '',
        eName: s?.entity_id, eLink: s?.entity_id, eRate: uebersicht.entity_id, eMenge: uebersicht.entity_id,
      };
    });
    return {
      name: this._config.title || g.name_by_user || g.name || '', modell: g.model, url: g.configuration_url, ports,
      laufzeit: isNaN(neustart) ? null : (Date.now() - neustart) / 36e5,
    };
  }

  getCardSize() { return 8; }
  getGridOptions() { return { columns: 'full', rows: 'auto' }; }
  static getStubConfig(hass) {
    return { device_id: Object.values(hass.entities).find(e => e.platform === 'cudy_switch')?.device_id || '' };
  }
  static getConfigForm() {
    const sprache = document.querySelector('home-assistant')?.hass?.language || navigator.language;
    const t = sprache.startsWith('de') ? TEXTE.de : TEXTE.en;
    return {
      schema: [
        { name: 'device_id', required: true, selector: { device: { filter: { integration: 'cudy_switch' } } } },
        { name: 'title', selector: { text: {} } },
      ],
      computeLabel: feld => feld.name === 'device_id' ? t.switch : t.titel,
    };
  }
}

if (!customElements.get('cudy-switch-card')) customElements.define('cudy-switch-card', CudySwitchCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'cudy-switch-card', name: 'Cudy Switch', preview: true, description: 'Ports, Geräte und Durchsatz · ports, devices and throughput' });
