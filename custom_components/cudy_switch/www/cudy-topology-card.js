// Karte "Cudy Topologie": Router, Switche und Access Points als Baum mit Durchsatz je Leitung.
// Der Baum kommt per WebSocket (cudy_switch/topology), die Portwerte aus den Uebersichtssensoren.
// Einstellungen im Karteneditor: title, router (MAC, falls die Erkennung nicht passt) und animation (dashes, comets, stream, pulses oder off).
import { anmelden, led, neben, sicher } from './basis.js';
import { ARTEN, artVon, Fluss, leitungsStil, RAND, VORGABE } from './fluss.js';

const TEXTE = {
  de: {
    netz: 'Netzwerk', titel: 'Titel (optional)', router: 'Router (leer = automatisch erkennen)', gateway: 'Standard-Gateway', switche: n => n === 1 ? '1 Switch' : `${n} Switche`,
    geraete: n => n === 1 ? '1 Gerät' : `${n} Geräte`, ports: (n, a) => `${n} Ports · ${a} aktiv`, weitere: n => `+${n} weitere`, offline: 'nicht erreichbar', unbekannt: 'unbekanntes Gerät',
    kabel: 'Kabel, dicker = mehr Durchsatz', wlan: 'WLAN', fluss: 'Datenfluss, schneller = mehr Durchsatz', animation: 'Animation des Datenflusses',
    arten: { dashes: 'Striche', comets: 'Kometen', stream: 'Lichtstrom', pulses: 'Pulse', off: 'Aus' }, leer: 'Noch kein Cudy-Switch ausgelesen.', fehler: 'Topologie nicht verfügbar',
    ohneRouter: 'Router nicht erkannt. Du kannst ihn im Karteneditor auswählen.',
  },
  en: {
    netz: 'Network', titel: 'Title (optional)', router: 'Router (empty = detect automatically)', gateway: 'Default gateway', switche: n => n === 1 ? '1 switch' : `${n} switches`,
    geraete: n => n === 1 ? '1 device' : `${n} devices`, ports: (n, a) => `${n} ports · ${a} active`, weitere: n => `+${n} more`, offline: 'not reachable', unbekannt: 'unknown device',
    kabel: 'Cable, thicker = more throughput', wlan: 'Wi-Fi', fluss: 'Data flow, faster = more throughput', animation: 'Data flow animation',
    arten: { dashes: 'Dashes', comets: 'Comets', stream: 'Light stream', pulses: 'Pulses', off: 'Off' }, leer: 'No Cudy switch has been read yet.', fehler: 'Topology not available',
    ohneRouter: 'Router not detected. You can select it in the card editor.',
  },
};
const texte = hass => (hass.language || '').startsWith('de') ? TEXTE.de : TEXTE.en;
// Fuer Switche gibt es in MDI nur einen Serverturm, deshalb eine eigene Front mit drei Ports
const SWITCH = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1m2 4v5h3v-5zm5.500 0v5h3v-5zM16 10v5h3v-5z"/></svg>';
const icon = name => `<ha-icon icon="mdi:${name}"></ha-icon>`;
const ICON = { router: icon('router-wireless'), switch: SWITCH, access_point: icon('wifi'), group: icon('lan') };

// Masse in px: Abstand der Kaesten nebeneinander, Hoehe fuer Leitungen, dasselbe im schmalen Aufbau, Einzug je Ebene
const LUECKE = 22, HOEHE = 104, HOEHE_SCHMAL = 42, EINZUG = 22;
// So viele Geraete zeigt ein Kasten ohne Ports, der Rest steht im Popover
const HOECHSTENS = 5;
// Groesse der Leitungen und ihrer Animation in den Kaesten der Switche, verglichen mit denen dazwischen
const KLEIN = 0.5;
// Strichdicke einer Leitung: 2 px in Ruhe, 8 px bei 1 Gbit/s, dazwischen logarithmisch
const staerke = w => Math.min(8, 2 + 2 * Math.log10(1 + (w?.down || 0) + (w?.up || 0)));

const STIL = `
  :host { display: block; --ab: #257de0; --auf: #f47230; }
  ha-card { padding: 16px 20px; color: var(--primary-text-color); font-size: 13px; line-height: 18px;
    --akzent: 3,169,244; --leitung: color-mix(in srgb, rgb(var(--akzent)) 35%, #9aa8b4);
    --matt: color-mix(in srgb, #8fa3b3 40%, var(--card-background-color, #fff)); }
  .kopf { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 0 12px; margin-bottom: 12px; }
  .titel { font-size: 20px; line-height: 28px; font-weight: 500; }
  .kopf span, .legende, .hinweis { color: var(--secondary-text-color); }
  .baum { position: relative; }
  .baum > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .baum > canvas { position: absolute; top: 0; left: -${RAND}px; width: calc(100% + ${2 * RAND}px); height: 100%; pointer-events: none; }
  .pulses .kasten::before, .pulses .kasten::after { content: ''; position: absolute; inset: -1px; border-radius: 12px; pointer-events: none;
    box-shadow: 0 0 0 2px var(--ab), 0 0 20px 4px var(--ab); opacity: var(--glut-ab, 0); }
  .pulses .kasten::after { box-shadow: 0 0 0 2px var(--auf), 0 0 20px 4px var(--auf); opacity: var(--glut-auf, 0); }
  .kasten { position: absolute; box-sizing: border-box; border: 1px solid var(--divider-color); border-radius: 12px;
    background: var(--card-background-color, #fff); box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 4px 14px rgba(0,0,0,.09); }
  .kasten.router { border-color: rgba(var(--akzent),.6); }
  .oben { display: flex; align-items: center; gap: 10px; padding: 10px 12px; }
  .oben > div:last-child { min-width: 0; }
  .oben[data-e] { cursor: pointer; }
  .icon { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 9px; background: rgba(var(--akzent),.14); color: rgb(var(--akzent)); --mdc-icon-size: 22px; }
  .icon svg { width: 22px; height: 22px; }
  .router .icon { background: rgb(var(--akzent)); color: #fff; }
  .name { font-size: 15px; font-weight: 500; overflow-wrap: anywhere; }
  .info { font-size: 12px; line-height: 15px; color: var(--secondary-text-color); }
  .info.fehler { color: var(--error-color); }
  .liste { display: grid; grid-template-columns: repeat(var(--spalten), minmax(0, 1fr)); gap: 3px 14px; padding: 9px 12px 11px; border-top: 1px solid var(--divider-color); }
  .geraet { display: flex; align-items: center; gap: 7px; min-width: 0; --mdc-icon-size: 14px; }
  .geraet span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .geraet .ader { flex: none; width: 36px; height: 1px; }
  .geraet ha-icon { flex: none; color: var(--secondary-text-color); }
  .nr { flex: none; min-width: 20px; box-sizing: border-box; padding: 0 2px; border-radius: 4px; text-align: center; font-size: 11px; line-height: 16px; font-weight: 500; background: rgba(127,127,127,.15); color: var(--secondary-text-color); }
  .led { flex: none; width: 8px; height: 8px; border-radius: 50%; box-sizing: border-box; border: 1px solid rgba(0,0,0,.25); }
  button { padding: 0; border: 0; background: none; font: inherit; text-align: left; color: var(--primary-color); cursor: pointer; }
  .port, .rate { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; }
  .port { padding: 0 7px; border-radius: 9px; font-size: 11px; font-weight: 500; background: rgb(var(--akzent)); color: #06202e; }
  .rate { display: flex; align-items: center; gap: 5px; padding: 2px 9px; border: 1px solid var(--divider-color); border-radius: 12px; font-size: 12px; line-height: 17px;
    background: var(--card-background-color, #fff); font-variant-numeric: tabular-nums; }
  .rate div { line-height: 15px; }
  .rate.links { transform: translate(-100%, -50%); }
  .rate.rechts { transform: translate(0, -50%); }
  .rate i { font-style: normal; color: var(--secondary-text-color); }
  .rate .ab, .ab { color: var(--ab); }
  .rate .auf, .auf { color: var(--auf); }
  .fluss { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
  @media (prefers-reduced-motion: reduce) { .fluss, canvas, .legende .bewegt { display: none; } }
  .legende { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 18px; font-size: 12px; }
  .legende div { display: flex; align-items: center; gap: 6px; }
  .hinweis { margin-top: 8px; font-size: 12px; }
  #details { position: absolute; inset: auto; margin: 0; box-sizing: border-box; width: max-content; max-width: min(620px, calc(100vw - 16px)); max-height: 70vh; overflow: auto;
    padding: 12px 14px; border: 1px solid var(--divider-color); border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.35); font-size: 14px; line-height: 20px;
    background: var(--card-background-color, #fff); color: var(--primary-text-color); }
  #details ul { margin: 6px 0 0; padding: 0; list-style: none; columns: 3 150px; column-gap: 20px; }
  #details li { break-inside: avoid; overflow-wrap: anywhere; }`;

// Flache Liste aller Knoten, Eltern vor Kindern; ergaenzt parent und depth
function flach(knoten, parent = null, depth = 0) {
  Object.assign(knoten, { parent, depth });
  return [knoten, ...knoten.children.flatMap(k => flach(k, knoten, depth + 1))];
}

// Kinder des Routers haben keine Portnummer als Reihenfolge: Der groesste Zweig kommt in die Mitte
function mittig(kinder) {
  const groesse = k => 1 + k.children.reduce((s, c) => s + groesse(c), 0);
  return [...kinder].sort((a, b) => groesse(b) - groesse(a)).reduce((liste, k, i) => i % 2 ? [k, ...liste] : [...liste, k], []);
}

// Breiter Aufbau: setzt k.x relativ zum Elternknoten und liefert je Ebene den Umriss [links, rechts]
function ordne(k) {
  const umriss = [[-k.w / 2, k.w / 2]];
  if (!k.children.length) return umriss;
  const gesamt = [];
  for (const kind of k.children) {
    const eigen = ordne(kind);
    const x = Math.max(...eigen.map(([l], i) => gesamt[i] ? gesamt[i][1] + LUECKE - l : -Infinity));
    kind.x = isFinite(x) ? x : 0;
    eigen.forEach(([l, r], i) => { gesamt[i] = [gesamt[i] ? Math.min(gesamt[i][0], kind.x + l) : kind.x + l, kind.x + r]; });
  }
  const mitte = (k.children[0].x + k.children.at(-1).x) / 2;
  for (const kind of k.children) kind.x -= mitte;
  return [...umriss, ...gesamt.map(([l, r]) => [l - mitte, r - mitte])];
}

class CudyTopologyCard extends HTMLElement {
  setConfig(config) {
    const neu = this._config && this._config.router !== config.router;
    this._config = config;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${STIL}</style><ha-card><div id="inhalt"></div></ha-card><div id="details" popover></div>`;
      this._inhalt = this.shadowRoot.getElementById('inhalt');
      this._details = this.shadowRoot.getElementById('details');
      this.shadowRoot.addEventListener('click', e => this._klick(e));
      this._groesse = new ResizeObserver(() => this._setze());
      this._fluss = new Fluss();
    }
    if (neu) this._stand = null;
    this._werte = null;
    if (this._hass) this.hass = this._hass;
  }

  connectedCallback() {
    if (!this._inhalt) return;
    this._groesse.observe(this._inhalt);
    // Nach dem Trennen steht die Animation still, bis neu gezeichnet wird
    this._breite = null;
    this._setze();
  }
  disconnectedCallback() {
    this._groesse?.disconnect();
    this._fluss?.halt();
  }

  set hass(hass) {
    this._hass = hass;
    if (this.isConnected) this._groesse.observe(this._inhalt);
    const eigene = Object.values(hass.entities).filter(e => e.platform === 'cudy_switch').map(e => hass.states[e.entity_id]).filter(Boolean);
    const gleich = (a, b) => a && a.length === b.length && a.every((s, i) => s === b[i]);
    // Der Baum aendert sich nur mit den Geraeten an den Ports, die Portwerte jede Minute
    const stand = eigene.filter(s => Array.isArray(s.attributes.devices));
    const werte = [hass.language, ...eigene.filter(s => Array.isArray(s.attributes.ports))];
    if (!gleich(this._stand, stand)) {
      this._stand = stand;
      this._hole();
    }
    if (gleich(this._werte, werte)) return;
    this._werte = werte;
    this._zeichne();
  }

  async _hole() {
    // Beim Start aendern sich viele Sensoren zugleich; eine Abfrage danach genuegt. Nach einem Fehler 10 s Pause
    if (this._wartet) return;
    this._wartet = true;
    await new Promise(fertig => setTimeout(fertig, this._fehler ? 10000 : this._daten ? 500 : 0));
    this._wartet = false;
    const router = this._config.router;
    try {
      const daten = await this._hass.callWS({ type: 'cudy_switch/topology', ...(router ? { router } : {}) });
      if (router !== this._config.router) return this._hole();
      if (daten.tree?.type === 'router') daten.tree.children = mittig(daten.tree.children);
      this._daten = daten;
      this._fehler = null;
    } catch (err) {
      this._fehler = err.message || String(err);
      this._stand = null;
    }
    this._zeichne();
  }

  // Uebersichtssensor eines Switches
  _switch(mac) {
    const id = this._daten.device_ids[mac];
    return this._werte.find(s => s?.entity_id && this._hass.entities[s.entity_id]?.device_id === id);
  }

  // Speed und Durchsatz der Leitung zum Elternknoten, down = zum Kind hin; null, wenn kein Switch sie misst
  _leitung(k) {
    const ende = (mac, port) => port ? this._switch(mac)?.attributes.ports?.[port - 1] : null;
    const oben = k.parent.type === 'switch' && ende(k.parent.mac, k.parent_port);
    if (oben) return { speed: oben.speed, down: oben.tx_rate, up: oben.rx_rate };
    const unten = k.type === 'switch' && ende(k.mac, k.port);
    return unten ? { speed: unten.speed, down: unten.rx_rate, up: unten.tx_rate } : null;
  }

  _zahl(v) {
    if (v == null) return '–';
    const stellen = v < 10 ? 2 : v < 100 ? 1 : 0;
    return v.toLocaleString(this._hass.language, { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
  }

  _kasten(k, i) {
    const T = texte(this._hass), s = k.type === 'switch' && this._switch(k.mac), ports = s?.attributes?.ports;
    const wert = p => p?.speed > 0 ? `\n↓ ${this._zahl(p.tx_rate)} ↑ ${this._zahl(p.rx_rate)} Mbit/s` : '';
    const geraet = g => `<div class="geraet" title="${sicher(g.name + (g.port ? wert(ports?.[g.port - 1]) : ''))}">`
      + (g.port ? `<b class="nr">${Number(g.port)}</b><i class="led" style="background:${led(ports?.[g.port - 1]?.speed) || 'transparent'}"></i><i class="ader" data-port="${Number(g.port)}"></i>` : g.wireless ? icon('wifi') : '')
      + `<span>${sicher(g.name)}</span></div>`;
    // Auch Verkehr an Ports zeigen, deren Geraet noch nicht erkannt ist
    const belegt = new Set([k.port, ...k.devices.map(g => g.port), ...k.children.map(c => c.parent_port)]);
    const fremd = (ports || []).flatMap((p, n) => p.speed > 0 && !belegt.has(n + 1) ? [{ name: T.unbekannt, port: n + 1 }] : []);
    const alle = fremd.length ? [...k.devices, ...fremd].sort((a, b) => a.port - b.port) : k.devices, kurz = k.type !== 'switch' && alle.length > HOECHSTENS ? alle.slice(0, HOECHSTENS - 1) : alle;
    let info = T.geraete(alle.length);
    if (k.type === 'router') info = this._daten.router_ip ? `${T.gateway} · ${this._daten.router_ip}` : 'Router';
    if (k.type === 'switch') info = ports ? T.ports(ports.length, ports.filter(p => p.speed > 0).length) : T.offline;
    k.breit = k.type === 'switch' && alle.length > 6;
    return `<div class="kasten ${k.type}" data-i="${i}"><div class="oben"${s ? ` data-e="${sicher(s.entity_id)}"` : ''}>`
      + `<div class="icon">${ICON[k.type]}</div><div><div class="name">${sicher(k.name || T.geraete(alle.length))}</div>`
      + (k.name ? `<div class="info${k.type === 'switch' && !ports ? ' fehler' : ''}">${sicher(info)}</div>` : '') + '</div></div>'
      + (alle.length ? `<div class="liste">${kurz.map(geraet).join('')}${kurz.length < alle.length ? `<button data-mehr="${i}">${T.weitere(alle.length - kurz.length)}</button>` : ''}</div>` : '')
      + '</div>';
  }

  _zeichne() {
    if (!this._werte || (!this._daten && !this._fehler)) return;
    const T = texte(this._hass), baum = this._daten?.tree;
    const titel = `<div class="titel">${sicher(this._config.title || T.netz)}</div>`;
    if (this._fehler || !baum) {
      this._fluss.halt();
      this._knoten = [];
      this._inhalt.innerHTML = `<div class="kopf">${titel}</div>${this._fehler ? `${T.fehler}: ${sicher(this._fehler)}` : T.leer}`;
      return;
    }
    this._knoten = flach(baum);
    const switche = this._knoten.filter(k => k.type === 'switch').length;
    const geraete = this._knoten.reduce((n, k) => n + k.devices.length + (k.type !== 'switch' && k.mac ? 1 : 0), 0);
    const strich = muster => `<svg width="26" height="6"><path d="M0 3H26" style="stroke:var(--leitung)" stroke-width="3" ${muster}/></svg>`;
    this._inhalt.innerHTML = `<div class="kopf">${titel}<span>${T.switche(switche)} · ${T.geraete(geraete)}</span></div>`
      + `<div class="baum ${this._art()}">${this._knoten.map((k, i) => this._kasten(k, i)).join('')}<svg></svg><canvas></canvas><div class="marken"></div></div>`
      + `<div class="legende"><div><i class="led" style="background:${led(1000)}"></i>≥ 1 Gbit/s</div><div><i class="led" style="background:${led(100)}"></i>10/100 Mbit/s</div>`
      + `<div>${strich('')}${T.kabel}</div>${this._knoten.some(k => k.wireless) ? `<div>${strich('stroke-dasharray="5 4"')}${T.wlan}</div>` : ''}`
      + (this._art() !== 'off' ? `<div class="bewegt"><b class="ab">↓</b><b class="auf">↑</b>${T.fluss}</div>` : '') + '</div>'
      + (baum.type === 'router' ? '' : `<div class="hinweis">${T.ohneRouter}</div>`);
    this._knoten.forEach((k, i) => { k.element = this._inhalt.querySelector(`[data-i="${i}"]`); });
    this._breite = null;
    this._setze();
  }

  // Berechnet die Plaetze: als Diagramm, wenn die Breite reicht, sonst eingerueckt untereinander
  _setze() {
    const breite = this._inhalt.clientWidth, knoten = this._knoten;
    if (!knoten?.length || !breite || breite === this._breite) return;
    this._breite = breite;
    for (const k of knoten) k.w = k.type === 'switch' ? (k.breit ? 460 : 256) : k.type === 'router' ? 250 : 220;
    const umriss = ordne(knoten[0]);
    const links = Math.min(...umriss.map(u => u[0])), rechts = Math.max(...umriss.map(u => u[1]));
    const schmal = rechts - links > breite;
    for (const k of knoten) {
      if (schmal) k.w = Math.max(160, breite - k.depth * EINZUG);
      k.element.style.width = `${k.w}px`;
      k.element.style.setProperty('--spalten', schmal ? (k.w >= (k.type === 'switch' ? 420 : 260) ? 2 : 1) : k.breit ? 2 : 1);
    }
    for (const k of knoten) k.h = k.element.offsetHeight;
    let hoehe = 0;
    if (schmal) {
      for (const k of knoten) {
        k.links = k.depth * EINZUG;
        k.oben = hoehe + (k.parent ? HOEHE_SCHMAL : 0);
        hoehe = k.oben + k.h;
      }
    } else {
      const ebenen = [];
      for (const k of knoten) ebenen[k.depth] = Math.max(ebenen[k.depth] || 0, k.h);
      const y = ebenen.map((_, i) => ebenen.slice(0, i).reduce((s, h) => s + h + HOEHE, 0));
      for (const k of knoten) {
        k.mitte = k.parent ? k.parent.mitte + k.x : (breite - links - rechts) / 2;
        k.links = k.mitte - k.w / 2;
        k.oben = y[k.depth];
        hoehe = Math.max(hoehe, k.oben + k.h);
      }
    }
    for (const k of knoten) Object.assign(k.element.style, { left: `${k.links}px`, top: `${k.oben}px` });
    const baum = this._inhalt.querySelector('.baum');
    baum.style.height = `${hoehe}px`;
    const leitungen = knoten.slice(1).map(k => this._verbinde(k, schmal));
    const adern = knoten.flatMap(k => this._adern(k));
    baum.querySelector(':scope > svg').innerHTML = [...leitungen, ...adern].map(l => l.pfad).join('');
    baum.querySelector('.marken').innerHTML = leitungen.map(l => l.marken).join('');
    this._fluss.zeige({
      art: this._art(), svg: baum.querySelector(':scope > svg'), flaeche: baum.querySelector('canvas'), leitungen: [...leitungen, ...adern], dunkel: !!this._hass.themes?.darkMode,
    });
  }

  // Erlaubt das Geraet keine Bewegung, sieht die Karte aus wie ohne Animation
  _art() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : artVon(this._config.animation); }

  // Kurze Leitungen im Kasten eines Switches, je vom Port zum Geraet daran
  _adern(k) {
    const ports = k.type === 'switch' && this._switch(k.mac)?.attributes.ports;
    if (!ports) return [];
    return [...k.element.querySelectorAll('.ader')].map(e => {
      const p = ports[e.dataset.port - 1], w = { down: p?.tx_rate || 0, up: p?.rx_rate || 0 };
      const { breite, matt } = leitungsStil(this._art(), staerke(w)), b = breite * KLEIN;
      // 1 px Rahmen des Kastens
      const x = k.links + 1 + e.offsetLeft, y = k.oben + 1.5 + e.offsetTop, weg = `M${x} ${y}H${x + e.offsetWidth}`;
      return { pfad: this._strich(weg, b, matt), weg, breite: b, ...w, kind: null, eltern: null, groesse: KLEIN };
    });
  }

  _strich(d, breite, matt, mehr = '') {
    return `<path d="${d}" fill="none" style="stroke:var(${matt ? '--matt' : '--leitung'})" stroke-width="${breite.toFixed(1)}"${mehr}/>`;
  }

  _verbinde(k, schmal) {
    const T = texte(this._hass), p = k.parent, w = this._leitung(k);
    const art = this._art(), stil = l => leitungsStil(art, staerke(l));
    // Ohne Messwert bleibt die Leitung, wie sie ohne Animation aussieht
    const { breite, matt } = w ? stil(w) : { breite: k.wireless ? 2.5 : 2, matt: false };
    const unten = p.oben + p.h;
    let d, x, y, ports, weg, seite = '', fluss = [w];
    const index = p.children.indexOf(k);
    const port = (nr, px, py) => nr ? `<div class="port" style="left:${px}px;top:${py}px">Port ${Number(nr)}</div>` : '';
    if (schmal) {
      const vx = p.links + 10, ky = k.oben + 28;
      const bis = `V${ky - 10}Q${vx} ${ky} ${vx + 10} ${ky}H${k.links}`;
      d = `M${vx} ${unten}${bis}`;
      // Den gemeinsamen Strang teilen sich die Geschwister: Jedes zeigt das Stueck ab dem vorigen
      // Abzweig, mit der Summe aller, deren Daten dort noch durchlaufen
      weg = `M${vx} ${index ? p.children[index - 1].oben + 28 : unten}${bis}`;
      fluss = p.children.slice(index).map(g => this._leitung(g));
      y = k.oben - HOEHE_SCHMAL / 2;
      const text = [k.parent_port, k.port].filter(Boolean).map(Number);
      ports = text.length ? `<div class="port" style="left:${k.links + 44}px;top:${y}px">${text.length > 1 ? text.join(' → ') : `Port ${text[0]}`}</div>` : '';
      x = k.links + (text.length ? 172 : 60);
    } else {
      const ax = p.links + p.w * (index + 1) / (p.children.length + 1), m = (unten + k.oben) / 2;
      d = `M${ax} ${unten}C${ax} ${m + 8} ${k.mitte} ${m - 22} ${k.mitte} ${k.oben}`;
      // Neben der Leitung, auf der Seite, von der sie nicht kommt
      seite = ax > k.mitte + 1 ? 'links' : 'rechts';
      x = k.mitte + (seite === 'links' ? -14 : 14);
      y = k.oben - 36;
      ports = port(k.parent_port, ax, unten) + port(k.port, k.mitte, k.oben);
    }
    const summiert = art => w ? fluss.reduce((s, l) => s + (l?.[art] || 0), 0) : 0;
    const pfeil = (name, zeichen) => `<i${art === 'off' ? '' : ` class="${name}"`}>${zeichen}</i>`;
    const hin = w && `${pfeil('ab', '↓')} ${this._zahl(w.down)}`, her = w && `${pfeil('auf', '↑')} ${this._zahl(w.up)}`;
    const rate = w ? `<i class="led" style="background:${led(w.speed) || 'transparent'}"></i>${schmal ? `<span>${hin}</span><span>${her}</span>` : `<div>${hin}<br>${her}</div>`}<i>Mbit/s</i>` : k.wireless ? T.wlan : '';
    return {
      pfad: this._strich(d, breite, matt, k.wireless ? ' stroke-dasharray="7 7"' : ''),
      weg: weg || d, down: summiert('down'), up: summiert('up'), breite: Math.max(...fluss.map(l => stil(l).breite)),
      // Im gemeinsamen Strang erreicht nur das erste Stueck den Elternkasten
      groesse: 1, kind: k.element, eltern: schmal && index ? null : p.element,
      marken: ports + (rate ? `<div class="rate ${seite}" style="left:${x}px;top:${y}px">${rate}</div>` : ''),
    };
  }

  _klick(e) {
    const mehr = e.target.closest('[data-mehr]');
    if (mehr) {
      const k = this._knoten[mehr.dataset.mehr];
      this._details.innerHTML = `<b>${sicher(k.name || texte(this._hass).geraete(k.devices.length))}</b><ul>${k.devices.map(g => `<li>${sicher(g.name)}</li>`).join('')}</ul>`;
      this._details.showPopover();
      return neben(this._details, mehr);
    }
    const entityId = e.target.closest('[data-e]')?.dataset.e;
    if (entityId) this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: 'full', rows: 'auto' }; }
  static getStubConfig() { return {}; }
  static getConfigElement() { return document.createElement('cudy-topology-card-editor'); }
}

const VORGABEN = { animation: VORGABE };
// Eigenes Element, weil die Auswahl des Routers erst per WebSocket kommt
class CudyTopologyCardEditor extends HTMLElement {
  setConfig(config) { this._config = config; this._zeichne(); }
  set hass(hass) {
    const erster = !this._hass;
    this._hass = hass;
    if (erster) this._lade();
    this._zeichne();
  }

  async _lade() {
    try { this._auswahl = (await this._hass.callWS({ type: 'cudy_switch/topology' })).candidates; } catch { this._auswahl = []; }
    this._zeichne();
  }

  _zeichne() {
    if (!this._hass || !this._config) return;
    const T = texte(this._hass);
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.computeLabel = feld => ({ title: T.titel, router: T.router, animation: T.animation })[feld.name];
      this._form.addEventListener('value-changed', e => {
        e.stopPropagation();
        const config = Object.fromEntries(Object.entries(e.detail.value).filter(([k, v]) => v !== '' && v != null && v !== VORGABEN[k]));
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
      });
      this.append(this._form);
    }
    if (this._form.auswahl !== this._auswahl || !this._form.schema) {
      this._form.auswahl = this._auswahl;
      this._form.schema = [
        { name: 'title', selector: { text: {} } },
        { name: 'router', selector: { select: { mode: 'dropdown', custom_value: true, options: this._auswahl || [] } } },
        { name: 'animation', selector: { select: { mode: 'dropdown', options: ARTEN.map(value => ({ value, label: T.arten[value] })) } } },
      ];
    }
    this._form.hass = this._hass;
    this._form.data = { ...this._config, animation: artVon(this._config.animation) };
  }
}

anmelden({ 'cudy-topology-card': CudyTopologyCard, 'cudy-topology-card-editor': CudyTopologyCardEditor });
window.customCards = window.customCards || [];
window.customCards.push({ type: 'cudy-topology-card', name: 'Cudy Topology', preview: true, description: 'Netzwerk-Übersicht mit Router und Switchen · network overview with router and switches' });
