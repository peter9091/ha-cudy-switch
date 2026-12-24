// Gemeinsame Helfer der Karten
export const NUR_MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
export const sicher = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// Farbe der LED zu einem Speed in Mbit/s; leer ohne Link
export const led = speed => speed >= 1000 ? '#8fe01c' : speed > 0 ? '#ffb000' : '';

// Setzt ein offenes Popover unter den Anker, bei Platzmangel darueber, immer in den sichtbaren Bereich
export function neben(popover, anker) {
  const a = anker.getBoundingClientRect(), b = popover.getBoundingClientRect(), rand = 8;
  const oben = a.bottom + 4 + b.height <= innerHeight - rand ? a.bottom + 4 : Math.max(rand, a.top - 4 - b.height);
  const links = Math.max(rand, Math.min(a.left, document.documentElement.clientWidth - rand - b.width));
  popover.style.top = `${oben + scrollY}px`;
  popover.style.left = `${links + scrollX}px`;
}

// Meldet eine Karte samt Editor an, sobald Home Assistant selbst gestartet ist. Sein Kern ersetzt beim
// Laden die Registry customElements; was vorher angemeldet wurde, findet das Dashboard nicht mehr
// und zeigt "Konfigurationsfehler".
export async function anmelden(klassen) {
  await customElements.whenDefined('home-assistant');
  for (const [name, klasse] of Object.entries(klassen)) if (!customElements.get(name)) customElements.define(name, klasse);
}
