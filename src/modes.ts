import type { Activity, Game } from './game.ts';
import type { BoatEvent } from './sim/boat.ts';
import { clamp, DEG, KT, wrap } from './sim/math.ts';
import type { Weather } from './sim/weather.ts';
import type { ZoneId } from './zones.ts';
import { coach, sailTo } from './school/coach.ts';
import { cur, type Ship } from './sim/ships.ts';
import { emptyView } from './school/lessons.ts';

export const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
type P = { x: number; z: number };

/** Navigation libre : conseils, lieux à découvrir, rien à gagner. */
export class Free implements Activity {
  view = emptyView(); found = new Set<string>(); private keep = 0; private last = ''; private quiet = 0;
  constructor(private g: Game, private onPlace: (n: string) => void) {
    this.view.kicker = 'Navigation libre'; const w = g.wind.dir; for (let i = 0; i < 2; i++) { const a = w + (i ? 2.1 : -1.7), x = g.boat.x + Math.sin(a) * (260 + i * 190), z = g.boat.z - Math.cos(a) * (260 + i * 190); if (g.terrain.depth(x, z) < 7) continue; const mem = { tack: 0 }, home = { x, z }; let leg = i; const pts = [0, 1, 2, 3].map(k => ({ x: home.x + Math.sin(k * 1.57 + w) * 480, z: home.z - Math.cos(k * 1.57 + w) * 480 })).filter(p => g.terrain.depth(p.x, p.z) > 6); g.rival(i, x, z, w + 1.4, (r) => { const p = pts[leg % pts.length] ?? home; if (Math.hypot(p.x - r.boat.x, p.z - r.boat.z) < 45) leg++; r.target = avoid(g, r.boat, sailTo(r.boat, p.x, p.z, mem)); }); }
  }
  update(dt: number) {
    const g = this.g, b = g.boat, v = this.view; bump(g, null); for (const p of g.info.places) if (p.kind !== 'locality' && Math.hypot(p.x - b.x, p.z - b.z) < 330 && !this.found.has(p.name)) { this.found.add(p.name); this.onPlace(p.name); }
    if (g.aid === 0) { const t = coach(b, g.wind.gust, g.input.key('ArrowDown'), g.input.key('ArrowUp')); this.quiet -= dt; if (t && (t.id === this.last || this.quiet < 0)) { if (t.id !== this.last) { this.keep = 0; this.last = t.id; } this.keep += dt; if (this.keep > (t.urgent ? 0.8 : 2.8)) { v.hint = t.text; v.urgent = !!t.urgent; } } else if (v.hint) { this.keep -= dt * 3; if (this.keep <= 0 || !t) { v.hint = null; this.last = ''; this.quiet = 2.5; } } else this.last = ''; }
  }
}
/** Écarte un bateau automatique de ses voisins, de la terre, et laisse passer tribord amures. */
export function avoid(g: Game, b: Game['boat'], h: number) {
  const big = Math.max(0.5, cur.ship.loa / 9.6);
  for (const o of [g.boat, ...g.rivals.map(r => r.boat)]) { if (o === b) continue; const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz) / big; if (d > 34) continue; const rel = wrap(Math.atan2(dx, -dz) - b.heading); if (Math.abs(rel) > 1.35) continue; const give = b.tack < 0 && o.tack > 0 || b.tack === o.tack; if (give || d < 14) h = wrap(h - (rel >= 0 ? 1 : -1) * 0.42 * clamp((36 - d) / 20, 0.2, 1)); } const ah = g.terrain.depth(b.x + Math.sin(h) * 70, b.z - Math.cos(h) * 70); if (ah < cur.ship.draft + 2.1) h = wrap(h + (g.terrain.depth(b.x + Math.sin(h + 1) * 80, b.z - Math.cos(h + 1) * 80) > cur.ship.draft + 3 ? 1 : -1)); return h;
}
/** Les coques ne se traversent pas. */
function bump(g: Game, onHit: (() => void) | null) { const S = cur.ship; const all = [g.boat, ...g.rivals.map(r => r.boat)]; for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d > S.loa) continue; const al = Math.abs(dx * Math.sin(a.heading) - dz * Math.cos(a.heading)), la = Math.abs(dx * Math.cos(a.heading) + dz * Math.sin(a.heading)); if (al / (S.loa * 0.896) + la / (S.beam * 1.125) > 1) continue; const p = 0.09 * Math.max(1, S.loa / 9.6), nx = dx / (d || 1), nz = dz / (d || 1); a.x -= nx * p; a.z -= nz * p; b.x += nx * p; b.z += nz * p; if (a.u > 1.2) a.u *= 0.97; if (b.u > 1.2) b.u *= 0.97; if (i === 0) onHit?.(); } }

interface Runner { name: string; leg: number; fin: number; dist: number; me: boolean }
/** Taille du parcours : plus court pour un dériveur, un peu plus long pour les grands. */
export const courseScale = (s: Ship) => s.loa < 9.6 ? Math.max(0.55, s.loa / 9.6) : Math.min(1.3, 1 + 0.22 * (s.loa / 9.6 - 1));
/** Durée d'un tour, en minutes. */
export const lapTime = (s: Ship) => Math.ceil(6 * courseScale(s) / s.pace) + (s.mass > 12000 ? 3 : s.loa > 10 ? 1 : 0);
/** Régate banane : ligne de départ, bouée au vent, bouée sous le vent, deux tours. */
export class Race implements Activity {
  view = emptyView(); t = -65; done = false; /** taille du parcours, à l'échelle du bateau */ private K = courseScale(cur.ship); ocs = false; private wp: P[] = []; private a: P; private c: P; private run: Runner[]; private side = 0; private penalty = 0; private hit = 0; private seen = 99; private wx: number; private wz: number;
  constructor(private g: Game, readonly laps: number, private onDone: (rank: number, board: Runner[], time: number) => void) {
    const K = this.K, w = g.wind.dir, b = g.boat, ux = Math.sin(w), uz = -Math.cos(w), rx = Math.cos(w), rz = Math.sin(w); this.wx = ux; this.wz = uz; const O = { x: b.x + ux * 85 * K, z: b.z + uz * 85 * K }, at = (u: number, s: number) => ({ x: O.x + (ux * u + rx * s) * K, z: O.z + (uz * u + rz * s) * K }); this.a = at(0, -52); this.c = at(0, 52); g.float(this.a.x, this.a.z, 'courseY'); g.float(this.c.x, this.c.z, 'courseY'); const up = at(370, 0), dn = at(45, 0); g.float(up.x, up.z, 'course'); g.float(dn.x, dn.z, 'course');
    for (let l = 0; l < laps; l++) { this.wp.push(up); if (l < laps - 1) this.wp.push(dn); } this.run = [{ name: 'Toi', leg: -1, fin: 0, dist: 0, me: true }]; this.view.kicker = 'Régate';
    for (let i = 0; i < 4; i++) { const s = at(-95 - (i % 2) * 24, -42 + i * Math.max(26, cur.ship.beam * 1.7)), mem = { tack: 0 }, me: Runner = { name: '', leg: -1, fin: 0, dist: 0, me: false }, go = (cur.ship.mass > 12000 && !cur.ship.foil ? -70 : -43) - i * 2.2 + Math.random() * 5, S = cur.ship, up2 = S.up - 1 + Math.random() * 3; const r = g.rival(i, s.x, s.z, wrap(w - 0.8), (q) => {
      const o = q.boat; if (this.t < go) { q.target = wrap(o.twd - 34 * DEG); return; } if (me.leg < 0) { const lx = (o.x - O.x) * ux + (o.z - O.z) * uz; if (this.t < 0 && lx > -7 * K) { q.target = wrap(o.twd - 26 * DEG); return; } q.target = avoid(g, o, this.t < 0 ? wrap(o.twd - 46 * DEG) : sailTo(o, up.x, up.z, mem, up2)); return; }
      if (me.leg >= this.wp.length) { q.target = me.fin ? wrap(o.twd - 100 * DEG) : avoid(g, o, sailTo(o, O.x, O.z, mem, up2, S.down - 2)); return; } const p = this.wp[me.leg], south = me.leg % 2, k = 7 * K; q.target = avoid(g, o, sailTo(o, p.x + rx * k * (south ? -1 : 1), p.z + rz * k * (south ? -1 : 1), mem, up2, S.down - 2)); }, 0.75 + Math.random() * 0.4); me.name = r.name; this.run.push(me); }
  }
  private line(p: P) { return (p.x - this.a.x) * this.wx + (p.z - this.a.z) * this.wz; } private between(p: P) { const lx = this.c.x - this.a.x, lz = this.c.z - this.a.z, k = ((p.x - this.a.x) * lx + (p.z - this.a.z) * lz) / (lx * lx + lz * lz); return k > -0.02 && k < 1.02; }
  update(dt: number) {
    const g = this.g, v = this.view; this.t += dt; const sec = Math.ceil(-this.t); if (this.t < 0 && sec !== this.seen) { this.seen = sec; if (sec === 60 || sec === 30) g.audio.horn(true); else if (sec <= 10 && sec > 0) g.audio.tick(); } if (this.t >= 0 && this.seen !== -1) { this.seen = -1; g.audio.horn(); if (this.line(g.boat) > 0) { this.ocs = true; } }
    bump(g, () => { this.hit++; if (this.penalty < 0.1) { this.penalty = 4; this.view.hint = 'Collision ! Le bateau tribord amures est prioritaire.'; } }); this.penalty = Math.max(0, this.penalty - dt); const boats = [g.boat, ...g.rivals.map(r => r.boat)];
    this.run.forEach((r, i) => { const b = boats[i], l = this.line(b); if (r.leg < 0) { if (this.t >= 0) { if (r.me && this.ocs) { if (l < -2) this.ocs = false; } else if (l > 0 && this.between(b)) r.leg = 0; } r.dist = 9e5 + Math.max(0, -l); return; } if (r.fin) { r.dist = -1e6 + r.fin; return; } if (r.leg < this.wp.length) { const p = this.wp[r.leg], d = Math.hypot(p.x - b.x, p.z - b.z); const past = ((b.x - p.x) * this.wx + (b.z - p.z) * this.wz) * (r.leg % 2 ? -1 : 1); if (d < 32 * this.K && past > -1.5 * this.K) { r.leg++; if (r.me) g.audio.good(); } r.dist = (this.wp.length - r.leg) * 1000 + d; } else { r.dist = Math.abs(l); if (l < 0 && this.between(b)) { r.fin = this.t; if (r.me) { g.audio.horn(); } } } });
    const order = [...this.run].sort((x, y) => x.dist - y.dist), me = this.run[0], rank = order.indexOf(me) + 1, tgt = me.leg < 0 ? { x: (this.a.x + this.c.x) / 2, z: (this.a.z + this.c.z) / 2, label: 'Ligne de départ' } : me.leg < this.wp.length ? { ...this.wp[me.leg], label: me.leg % 2 ? 'Bouée sous le vent' : 'Bouée au vent' } : { x: (this.a.x + this.c.x) / 2, z: (this.a.z + this.c.z) / 2, label: 'Arrivée' }; v.target = tgt; v.clock = this.t < 0 ? `−${mmss(-this.t + 0.99)}` : mmss(this.t); v.board = order.map((r, i) => ({ name: r.name, info: r.fin ? mmss(r.fin) : i ? `+${Math.max(0, Math.round(r.dist - order[0].dist)) % 1000} m` : '', me: r.me })); if (this.t < 0) v.board = [];
    v.step = Math.max(0, me.leg); v.steps = this.wp.length + 1; v.progress = 0; const tip = coach(g.boat, 0); v.urgent = this.ocs || this.penalty > 0 || !!tip?.urgent;
    v.goal = this.t < 0 ? 'Coupe la ligne au coup de corne, lancé, pas avant' : this.ocs ? 'Rappel : tu étais devant la ligne. Repasse derrière.' : me.leg < 0 ? 'Coupe la ligne entre les deux bouées jaunes' : me.leg < this.wp.length ? `Contourne la ${me.leg % 2 ? 'bouée sous le vent' : 'bouée au vent'}` : 'Coupe la ligne d’arrivée'; if (this.penalty <= 0) v.hint = tip?.urgent ? tip.text : g.aid === 0 && this.t < -10 ? 'Reste sous la ligne et garde de la vitesse. Il faut environ 30 secondes pour la rejoindre au près.' : null; v.kicker = `Régate, ${rank}${rank === 1 ? 'er' : 'e'} sur ${this.run.length}`;
    if (me.fin && !this.done) { this.done = true; setTimeout(() => this.onDone(rank, order, me.fin), 2200); }
  }
  event(_: BoatEvent) { /* rien */ } action(a: string) { return a === 'time' || a === 'engine'; } get collisions() { return this.hit; }
}

export interface Passage { id: string; name: string; note: string; weather: string; hour?: number; from: [number, number]; gates: [number, number, string][]; gold: number; twa: number; wx?: Partial<Weather>; zone?: ZoneId; /** plus grand tirant d'eau qui passe, en mètres */ deep?: number }
export const PASSAGES: Passage[] = [
  { id: 'if', name: 'Le tour du château d’If', note: 'Près, travers, largue : tout y passe. Attention au dévent derrière l’île.', weather: 'thermique', from: [43.2765, 5.3350], gates: [[43.2835, 5.3255, 'Nord de l’île'], [43.2795, 5.3215, 'Passe de l’ouest'], [43.2760, 5.3260, 'Sud de l’île'], [43.2765, 5.3345, 'Arrivée']], gold: 900, twa: 60 },
  { id: 'port', name: 'Sortir du Vieux-Port', note: 'Mistral dans le nez, digues à éviter, ville derrière toi.', weather: 'mistral', from: [43.2958, 5.3530], gates: [[43.2960, 5.3440, 'La Désirade'], [43.2930, 5.3340, 'Le large'], [43.2850, 5.3300, 'Face à If']], gold: 680, twa: 60 },
  { id: 'riou', name: 'Entre les îles de Riou', note: 'Houle d’est dans le dos, passages étroits, falaises. Pour équipage formé.', weather: 'est', from: [43.1830, 5.4040], gates: [[43.1940, 5.3880, 'Canal de Riou'], [43.2030, 5.3600, 'Entre Jarre et la côte'], [43.2085, 5.3470, 'Sortie des îles']], gold: 1400, twa: 130 },
  { id: 'planier', name: 'Cap sur Planier, de nuit', note: 'Un seul repère : un éclat blanc toutes les cinq secondes.', weather: 'nuit', wx: { dir: 325, line: 'Nord-ouest, 11 nœuds', kt: 11 }, from: [43.2260, 5.2880], gates: [[43.2110, 5.2520, 'Approche'], [43.2045, 5.2355, 'Phare de Planier']], gold: 1350, twa: 90 },
  { id: 'aven', zone: 'aven', name: 'Remonter l’Aven', note: 'De la mer au port de Pont-Aven, entre les bois et les vasières. Reste dans le chenal : il n’y a parfois que trois mètres d’eau.', weather: 'brise', from: [47.7985, -3.7336], twa: -118, deep: 2.5, gold: 2100,
    gates: [[47.80675, -3.7389, 'Entrée de la ria'], [47.8135, -3.74344, 'Anse de Poulguin'], [47.82025, -3.74508, 'Kerdruc et Rosbras'], [47.82701, -3.7448, 'Le grand coude'], [47.8289, -3.74745, 'Les vasières'], [47.82962, -3.75026, 'La courbe'], [47.83124, -3.75198, 'Le Hénant'], [47.83286, -3.75258, 'Le moulin à marée'], [47.83584, -3.75234, 'Anse de Trémor'], [47.83935, -3.74909, 'La grande ligne droite'], [47.84178, -3.74777, 'Le goulet'], [47.8434, -3.74893, 'Les bois'], [47.84448, -3.74929, 'Premier méandre'], [47.84521, -3.75026, 'Virage à gauche'], [47.84537, -3.75146, 'Dernier méandre'], [47.84645, -3.75174, 'Virage à droite'], [47.84693, -3.75062, 'Le Bourg Neuf'], [47.84769, -3.74901, 'Les quais'], [47.84877, -3.74821, 'Port de Pont-Aven']] },
  { id: 'raguenez', zone: 'aven', name: 'Le tour de l’île Raguénez', note: 'Houle d’Atlantique, vent de terre et cailloux : garde de l’eau autour de l’île.', weather: 'nordet', from: [47.7872, -3.7700], twa: 100, gold: 1500,
    gates: [[47.7800, -3.7850, 'Sud-est de l’île'], [47.7760, -3.7960, 'Pointe sud'], [47.7815, -3.8060, 'Ouest de l’île'], [47.7868, -3.8060, 'Plage de Tahiti']] },
  { id: 'surf', zone: 'large', name: 'Surfer la grande houle', note: 'Trois bords de portant avec la mer dans le dos. Attrape une vague, garde-la, empanne dans le creux.', weather: 'houle', from: [47.20, -10.0], twa: 148, gold: 1250,
    gates: [[47.2057, -9.9820, 'Première descente'], [47.1969, -9.9636, 'Empannage'], [47.2034, -9.9432, 'Arrivée']] },
];
/** Parcours chronométré entre portes, temps de navigation (l'accélération compte). */
export class Voyage implements Activity {
  view = emptyView(); t = 0; i = 0; done = false; private pts: (P & { label: string })[];
  constructor(private g: Game, readonly p: Passage, private onDone: (time: number, medal: 0 | 1 | 2 | 3) => void) { this.pts = p.gates.map(([la, lo, label]) => ({ ...g.pos(la, lo), label })); this.pts.forEach((q, i) => { g.float(q.x, q.z, i === this.pts.length - 1 ? 'courseY' : 'course'); }); this.view.kicker = p.name; this.view.steps = this.pts.length; }
  update(dt: number) { const g = this.g, v = this.view, q = this.pts[this.i]; this.t += dt; v.clock = mmss(this.t); v.step = this.i; if (this.done) return; const d = Math.hypot(q.x - g.boat.x, q.z - g.boat.z); v.target = q; v.goal = `Rejoins « ${q.label} »`; v.progress = 0; const t = coach(g.boat, g.wind.gust); v.hint = t && (t.urgent || g.aid === 0) ? t.text : null; v.urgent = !!t?.urgent; if (d < 40) { this.i++; g.audio.good(); if (this.i >= this.pts.length) { this.done = true; const m = this.t < this.p.gold ? 3 : this.t < this.p.gold * 1.3 ? 2 : this.t < this.p.gold * 1.8 ? 1 : 0; setTimeout(() => this.onDone(this.t, m as 0), 1500); } } }
  action(a: string) { return a === 'engine'; }
}
void KT;
