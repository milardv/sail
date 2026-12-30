import type { Game } from '../game.ts';
import type { Terrain } from '../sim/world.ts';
import { clamp } from '../sim/math.ts';

const N = 256, ROWS = 20, EAU: [number, number, number, number][] = [[50, 246, 249, 247], [20, 226, 240, 243], [10, 196, 226, 236], [5, 160, 208, 226], [0, 122, 186, 212]];
/** Une feuille de carte : carré de côté `size` centré sur x, z. */
interface Tile { c: HTMLCanvasElement; x: number; z: number; size: number; of: Terrain | null }
const sheet = (): Tile => { const c = document.createElement('canvas'); c.width = c.height = N; return { c, x: 0, z: 0, size: 0, of: null }; };

/** Mini-carte de navigation, nord en haut : le fond est dessiné quelques lignes à la fois pour ne jamais retenir l'image. */
export class Mini {
  /** route suivie, tenue par la carte marine */ track: () => number[] = () => [];
  private x: CanvasRenderingContext2D; private tile = sheet(); private next = sheet(); private row = N; private im = new ImageData(N, N); private span = 0;
  constructor(private g: Game, private c: HTMLCanvasElement) { this.x = c.getContext('2d')!; }
  private paint(rows: number) {
    const t = this.next, T = t.of!, D = this.im.data, s = t.size / N, x0 = t.x - t.size / 2, z0 = t.z - t.size / 2, risk = -(this.g.boat.spec.draft + 0.5);
    for (const end = Math.min(N, this.row + rows); this.row < end; this.row++) for (let i = 0, k = this.row * N * 4; i < N; i++, k += 4) {
      const x = x0 + (i + 0.5) * s, z = z0 + (this.row + 0.5) * s, h = T.at(x, z); let r = 236, g = 219, b = 170;
      if (h > 0) { const e = Math.max(s, T.step * 2), l = clamp(1 + (h - T.at(x - e, z - e)) / e * 0.55, 0.78, 1.1); r *= l; g *= l; b *= l; } else if (h > risk) { const q = (i + this.row) % 6 < 2 ? 1 : 0.86; r = 232 * q; g = 128 * q; b = 104 * q; } else for (const e of EAU) if (-h >= e[0]) { r = e[1]; g = e[2]; b = e[3]; break; }
      D[k] = r; D[k + 1] = g; D[k + 2] = b; D[k + 3] = 255;
    }
    if (this.row >= N) { t.c.getContext('2d')!.putImageData(this.im, 0, 0); this.next = this.tile; this.tile = t; }
  }
  update(target: { x: number; z: number } | null) {
    const g = this.g, b = g.boat, x = this.x, W = this.c.clientWidth; if (!W) return; const dpr = Math.min(devicePixelRatio, 2); if (this.c.width !== Math.round(W * dpr)) this.c.width = this.c.height = Math.round(W * dpr);
    // la portée suit la vitesse et s'ouvre pour garder le but en vue
    const d = target ? Math.hypot(target.x - b.x, target.z - b.z) : 0, want = clamp(Math.max(b.sog * 75, d * 1.18), g.info.route ? 260 : 420, 2600), R = this.span = this.span ? this.span + (want - this.span) * 0.05 : want, k = W / 2 / R, T = g.terrain, t = this.tile, off = Math.max(Math.abs(t.x - b.x), Math.abs(t.z - b.z));
    const lost = t.of !== T || off + R > t.size / 2; if (this.row >= N && (lost || off > t.size * 0.12 || t.size > R * 4.6)) { Object.assign(this.next, { x: b.x + Math.sin(b.heading) * R * 0.2, z: b.z - Math.cos(b.heading) * R * 0.2, size: R * 3.2, of: T }); this.row = 0; } if (this.row < N) { if (this.next.of !== T) this.row = N; else this.paint(t.of !== T ? N : ROWS); }
    const m = this.tile, X = (a: number) => (a - b.x) * k + W / 2, Z = (a: number) => (a - b.z) * k + W / 2; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.fillStyle = '#f6f9f7'; x.fillRect(0, 0, W, W); if (m.of === T) x.drawImage(m.c, X(m.x - m.size / 2), Z(m.z - m.size / 2), m.size * k, m.size * k);
    const line = (P: number, at: (i: number) => [number, number]) => { x.beginPath(); for (let i = 0; i < P; i++) { const p = at(i); i ? x.lineTo(X(p[0]), Z(p[1])) : x.moveTo(X(p[0]), Z(p[1])); } x.stroke(); }, dot = (px: number, pz: number, r: number, col: string) => { x.fillStyle = col; x.strokeStyle = '#1b2a30'; x.lineWidth = 1; x.beginPath(); x.arc(px, pz, r, 0, 7); x.fill(); x.stroke(); }, near = (a: number, c: number) => Math.abs(a - b.x) < R * 1.1 && Math.abs(c - b.z) < R * 1.1;
    const route = g.info.route; if (route) { x.strokeStyle = 'rgba(158,32,112,.7)'; x.lineWidth = 1.5; x.setLineDash([7, 4]); line(route.length, i => [route[i][0], route[i][1]]); x.setLineDash([]); }
    const tr = this.track(), n = Math.min(tr.length / 2, 400), s0 = tr.length / 2 - n; if (n > 1) { x.strokeStyle = '#c9371f'; x.lineWidth = 1.6; line(n + 1, i => i === n ? [b.x, b.z] : [tr[(s0 + i) * 2], tr[(s0 + i) * 2 + 1]]); }
    for (const q of g.info.marks) if (near(q.x, q.z)) dot(X(q.x), Z(q.z), 2.8, q.color === 'red' || q.cat === 'port' ? '#d4281c' : q.color === 'green' || q.cat === 'starboard' ? '#0f8a48' : '#e0ac00'); for (const f of g.floaters) if (near(f.x, f.z)) dot(X(f.x), Z(f.z), 3.6, '#ff7a1a');
    if (target) { const dx = (target.x - b.x) * k, dz = (target.z - b.z) * k, e = Math.max(Math.abs(dx), Math.abs(dz)) / (W / 2 - 9), f = Math.max(1, e); x.strokeStyle = '#c9371f'; x.lineWidth = 1.2; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(W / 2, W / 2); x.lineTo(W / 2 + dx / f, W / 2 + dz / f); x.stroke(); x.setLineDash([]); dot(W / 2 + dx / f, W / 2 + dz / f, 5, '#ff7a1a'); }
    const ship = (o: { x: number; z: number; heading: number }, col: string, s: number) => { x.save(); x.translate(X(o.x), Z(o.z)); x.rotate(o.heading); x.scale(s, s); x.fillStyle = col; x.strokeStyle = '#fff'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(0, -13); x.quadraticCurveTo(8, -2, 5, 10); x.lineTo(-5, 10); x.quadraticCurveTo(-8, -2, 0, -13); x.stroke(); x.fill(); x.restore(); }; for (const r of g.rivals) if (near(r.boat.x, r.boat.z)) ship(r.boat, r.color, 0.55); ship(b, '#0d2631', 0.9);
    // vent réel, dans le coin d'où l'on lit aussi l'échelle
    const F = '"Bricolage Grotesque Variable", sans-serif', a = b.twd; x.save(); x.translate(19, 19); x.fillStyle = 'rgba(246,249,247,.86)'; x.beginPath(); x.arc(0, 0, 13, 0, 7); x.fill(); x.rotate(a); x.strokeStyle = x.fillStyle = '#9e2070'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -9); x.lineTo(0, 4); x.stroke(); x.beginPath(); x.moveTo(0, 10); x.lineTo(-4.5, 2.5); x.lineTo(4.5, 2.5); x.fill(); x.restore();
    const step = [50, 100, 200, 500, 1000].find(v => v * k > W * 0.19) ?? 1000, L = step * k, y = W - 9; x.font = `650 11px ${F}`; x.lineWidth = 4; x.strokeStyle = 'rgba(246,249,247,.86)'; x.lineJoin = 'round'; const lab = step < 1000 ? `${step} m` : '1 km'; x.strokeText(lab, 9, y - 5); x.beginPath(); x.moveTo(9, y); x.lineTo(9 + L, y); x.stroke(); x.fillStyle = x.strokeStyle = '#1b2a30'; x.fillText(lab, 9, y - 5); x.lineWidth = 1.6; x.beginPath(); x.moveTo(9, y - 3); x.lineTo(9, y); x.lineTo(9 + L, y); x.lineTo(9 + L, y - 3); x.stroke();
  }
}
