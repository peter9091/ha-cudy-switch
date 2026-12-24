// Datenfluss auf den Leitungen der Topologie-Karte.
//
// Eine Leitung ist { weg, breite, down, up, groesse, kind, eltern }: weg = SVG-Pfad vom Eltern- zum Kindkasten,
// breite = Strichdicke in px, down/up = Durchsatz in Mbit/s zum Kind hin und zurueck,
// groesse = Massstab der Animation (1 = normal), kind/eltern = Elemente, die bei "pulses" aufleuchten, oder null.

// Werte der Einstellung "animation"; true und false stammen aus Version 0.7.0
export const ARTEN = ['dashes', 'comets', 'stream', 'pulses', 'off'];
export const VORGABE = 'dashes';
export const artVon = wert => wert === false ? 'off' : ARTEN.includes(wert) ? wert : VORGABE;

// Unter 0,005 Mbit/s zeigt die Karte 0,00 an, dann fliesst auch nichts
const fliesst = rate => rate >= 0.005;
// Logarithmisch, sonst waere unter 100 Mbit/s kaum etwas zu sehen: 0,01 Mbit/s -> 0,01, 1 -> 0,26, 10 -> 0,5, 1000 -> 1
const stufe = rate => Math.min(1, Math.log10(1 + 10 * rate) / 4);
// Tempo in px/s je Stufe
const TEMPO = { dashes: st => 15 + 180 * st, comets: st => 35 + 215 * st, stream: st => 14 + 170 * st, pulses: st => 90 + 150 * st };
const FARBEN = {
  dunkel: { ab: '41,182,246', auf: '255,138,61' },
  hell: { ab: '2,119,189', auf: '217,82,8' },
};
// So weit ragt die Zeichenflaeche links und rechts ueber den Baum hinaus, damit kein Schein abgeschnitten wird, in px
export const RAND = 20;
// Abstand der Stuetzpunkte eines Weges und der Striche bei "dashes", in px
const SCHRITT = 2, STRICHE = 36;
// Mindestens so viele ms zwischen zwei Bildern: 30 Bilder/s halbieren die Last, auch an schnelleren Bildschirmen
const BILDABSTAND = 30;
const NS = 'http://www.w3.org/2000/svg';

// Punkte einer Spur im Abstand SCHRITT, um d px versetzt: positiv ist links beim Blick zum Kind
function spurVon(weg, d) {
  const pfad = document.createElementNS(NS, 'path');
  pfad.setAttribute('d', weg);
  const n = Math.max(1, Math.floor(pfad.getTotalLength() / SCHRITT));
  const mitte = Array.from({ length: n + 1 }, (_, i) => pfad.getPointAtLength(i * SCHRITT));
  return mitte.map((p, i) => {
    const a = mitte[Math.max(0, i - 1)], b = mitte[Math.min(n, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return [p.x - (b.y - a.y) / l * d, p.y + (b.x - a.x) / l * d];
  });
}

// Zeichnet die Spur von..bis (px) mit der Deckkraft alpha(px) in kurzen Stuecken, denn ein Verlauf ist gerade.
// lagen = [Breite in px, Anteil der Deckkraft] uebereinander, mit demselben Verlauf.
function zug(c, spur, von, bis, lagen, farbe, alpha) {
  const ende = Math.min(spur.length - 1, Math.round(bis / SCHRITT));
  for (let i = Math.max(0, Math.round(von / SCHRITT)); i < ende; i += 6) {
    const j = Math.min(ende, i + 6), a = alpha(i * SCHRITT), m = alpha((i + j) / 2 * SCHRITT), e = alpha(j * SCHRITT);
    if (Math.max(a, m, e) < 0.02) continue;
    const verlauf = c.createLinearGradient(...spur[i], ...spur[j]);
    [a, m, e].forEach((v, k) => verlauf.addColorStop(k / 2, `rgba(${farbe},${Math.min(1, Math.max(0, v)).toFixed(3)})`));
    c.strokeStyle = verlauf;
    c.beginPath();
    for (let k = i; k <= j; k++) c.lineTo(...spur[k]);
    for (const [breite, anteil] of lagen) {
      c.lineWidth = breite;
      c.globalAlpha = anteil;
      c.stroke();
    }
  }
  c.globalAlpha = 1;
}

function schein(c, [x, y], radius, farbe) {
  const g = c.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, `rgba(${farbe},.75)`);
  g.addColorStop(0.35, `rgba(${farbe},.34)`);
  g.addColorStop(1, `rgba(${farbe},0)`);
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, radius, 0, 7);
  c.fill();
}

// Je Art: zeichnet eine Richtung einer Leitung. f = { spur, n (Laenge in px), st (Stufe), g (Massstab), s (gelaufene px), farbe, ab, treffer }
const MALER = {
  // Leuchtpunkte mit Schweif; Anzahl, Groesse und Tempo wachsen
  comets(c, f, dunkel) {
    const { spur, n, st, g, s, farbe } = f, schweif = (22 + 62 * st) * g, r = (1.8 + 2.6 * st) * g, runde = n + schweif;
    // Auf langen Leitungen entsprechend mehr, damit die Dichte ueberall dasselbe bedeutet
    const anzahl = Math.max(1, Math.round((1 + 5 * st) * n / (130 * g)));
    for (let i = 0; i < anzahl; i++) {
      const kopf = (s + i * runde / anzahl) % runde, ort = x => f.ab ? x : n - x;
      const enden = [ort(Math.max(0, kopf - schweif)), ort(Math.min(n, kopf))].sort((a, b) => a - b);
      const rest = x => Math.max(0, 1 - (kopf - ort(x)) / schweif);
      zug(c, spur, ...enden, [[r * 3.6, 0.28], [r * 1.7, 1]], farbe, x => 0.95 * rest(x) ** 1.5);
      if (kopf >= n) continue;
      const p = spur[Math.min(spur.length - 1, Math.round(ort(kopf) / SCHRITT))];
      schein(c, p, r * 4.5, farbe);
      c.fillStyle = dunkel ? '#fff' : `rgb(${farbe})`;
      c.beginPath();
      c.arc(...p, r * 0.95, 0, 7);
      c.fill();
    }
  },
  // Die Leitung leuchtet in Wellen
  stream(c, { spur, n, st, g, s, farbe, ab }, dunkel) {
    const breite = (2 + 4.5 * st) * g, welle = 64 * g;
    const hell = x => {
      const h = ((((ab ? x : n - x) - s) % welle + welle) % welle) / welle;
      return h < 0.85 ? (h / 0.85) ** 2.4 : (1 - h) / 0.15;
    };
    zug(c, spur, 0, n, [[breite * 3, 0.32 * (0.4 + st)], [breite, 1]], farbe, x => 0.22 + 0.2 * st + 0.7 * hell(x));
    if (dunkel) zug(c, spur, 0, n, [[breite * 0.55, 1]], '255,255,255', x => 0.9 * hell(x) ** 5);
  },
  // Einzelne Stoesse; am Ziel leuchtet der Kasten auf
  pulses(c, f) {
    const { spur, n, st, g, s, farbe } = f, abstand = (330 - 250 * st) * g, r = (5 + 5 * st) * g, laenge = (9 + 9 * st) * g;
    for (let p = s % abstand; p < n + f.ds; p += abstand) {
      if (p >= n) { f.treffer(0.55 + 0.45 * st); continue; }
      const x = f.ab ? p : n - p;
      schein(c, spur[Math.min(spur.length - 1, Math.round(x / SCHRITT))], r * 3.4, farbe);
      zug(c, spur, x - laenge, x + laenge, [[r * 0.85, 1]], farbe, () => 0.95);
      zug(c, spur, x - laenge * 0.6, x + laenge * 0.6, [[r * 0.35, 1]], '255,255,255', () => 0.95);
    }
  },
};

// Strichdicke und Farbe der Leitung selbst passend zur Animation; w = Dicke ohne Animation (2 bis 8 px)
export const leitungsStil = (art, w) => art === 'stream' ? { breite: 6 + 1.5 * w, matt: true }
  : art === 'comets' || art === 'pulses' ? { breite: 0.6 * w, matt: true } : { breite: w, matt: false };

// Laufende Animation einer Karte. zeige() uebernimmt neue Leitungen, ohne dass die Bewegung springt.
export class Fluss {
  constructor() {
    this._strecken = new Map();
    this._sicht = new IntersectionObserver(e => { this._sichtbar = e.at(-1).isIntersecting; this._weiter(); });
  }

  // svg nimmt die Striche von "dashes" auf, flaeche (canvas) alles andere
  zeige({ art, svg, flaeche, leitungen, dunkel }) {
    this.halt();
    if (art === 'off') return;
    const farben = FARBEN[dunkel ? 'dunkel' : 'hell'], bahnen = [];
    leitungen.forEach((l, i) => {
      const seite = art === 'stream' ? 0.22 * l.breite : l.breite / 2 + (art === 'dashes' ? 3.5 : 2.5) * l.groesse;
      for (const [name, rate, d, ziel] of [['ab', l.down, seite, l.kind], ['auf', l.up, -seite, l.eltern]]) {
        if (!fliesst(rate)) continue;
        const spur = spurVon(l.weg, d), st = stufe(rate);
        bahnen.push({
          schluessel: `${i}${name}`, name, ab: name === 'ab', spur, n: (spur.length - 1) * SCHRITT, st, g: l.groesse, tempo: TEMPO[art](st) * l.groesse, farbe: farben[name],
          treffer: kraft => { if (ziel) this._glut.set(ziel, { ...this._glut.get(ziel), [name]: kraft }); },
        });
      }
    });
    if (art === 'dashes') return this._striche(svg, bahnen);
    Object.assign(this, { _art: art, _flaeche: flaeche, _bahnen: bahnen, _dunkel: dunkel, _glut: new Map(), _sichtbar: true });
    // Mehr als doppelte Aufloesung sieht man nicht, sie kostet nur Rechenzeit
    this._mass = Math.min(2, devicePixelRatio || 1);
    flaeche.width = Math.round(flaeche.clientWidth * this._mass);
    flaeche.height = Math.round(flaeche.clientHeight * this._mass);
    // Pfeile und aufleuchtende Kaesten in denselben Farben
    for (const name of ['ab', 'auf']) flaeche.parentElement.style.setProperty(`--${name}`, `rgb(${farben[name]})`);
    this._sicht.observe(flaeche);
    this._weiter();
  }

  halt() {
    cancelAnimationFrame(this._bild);
    this._bild = null;
    this._sicht.disconnect();
    this._bahnen = null;
  }

  _striche(svg, bahnen) {
    for (const { spur, ab, name, tempo, g } of bahnen) {
      const strich = document.createElementNS(NS, 'path');
      strich.setAttribute('class', `fluss ${name}`);
      strich.setAttribute('d', `M${(ab ? spur : [...spur].reverse()).map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}`);
      strich.setAttribute('stroke-width', 3.5 * g);
      strich.setAttribute('stroke-dasharray', `${8 * g} ${(STRICHE - 8) * g}`);
      svg.append(strich);
      // Fester Startpunkt: Beim Neuzeichnen jede Minute laeuft eine unveraenderte Leitung ohne Sprung weiter
      strich.animate({ strokeDashoffset: [STRICHE * g, 0] }, { duration: STRICHE * g / tempo * 1000, iterations: Infinity }).startTime = 0;
    }
  }

  // Laeuft nur, solange die Karte zu sehen ist
  _weiter() {
    if (this._bild || !this._bahnen || !this._sichtbar) return;
    let zuletzt = performance.now();
    const takt = jetzt => {
      this._bild = null;
      if (!this._bahnen || !this._sichtbar || !this._flaeche.isConnected) return;
      if (jetzt - zuletzt >= BILDABSTAND) {
        // Nach einer Pause nicht springen
        this._male(Math.min(0.1, (jetzt - zuletzt) / 1000));
        zuletzt = jetzt;
      }
      this._bild = requestAnimationFrame(takt);
    };
    this._bild = requestAnimationFrame(takt);
  }

  // dauer = Sekunden seit dem letzten Bild
  _male(dauer) {
    const c = this._flaeche.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this._flaeche.width, this._flaeche.height);
    c.setTransform(this._mass, 0, 0, this._mass, RAND * this._mass, 0);
    c.lineJoin = 'round';
    for (const b of this._bahnen) {
      b.ds = b.tempo * dauer;
      b.s = (this._strecken.get(b.schluessel) || 0) + b.ds;
      this._strecken.set(b.schluessel, b.s);
      MALER[this._art](c, b, this._dunkel);
    }
    for (const [kasten, glut] of this._glut) {
      for (const name of ['ab', 'auf']) {
        kasten.style.setProperty(`--glut-${name}`, (glut[name] || 0).toFixed(2));
        glut[name] = (glut[name] || 0) * Math.exp(-4 * dauer);
      }
    }
  }
}
