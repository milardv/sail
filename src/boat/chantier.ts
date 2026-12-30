import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { freeboard, halfAt, type Hull, type Ship } from '../sim/ships.ts';
import { at, box, cleat, coil, cyl, plain, rope, winch } from './fittings.ts';
import { between, foilGeometry, Mesher, tube } from './shape.ts';

type G = THREE.BufferGeometry; export type Coat = 'mat' | 'brillant' | 'metal' | 'verre' | 'teck' | 'corde' | 'filet' | 'maille';
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Pièces d'un bateau, rangées par matière et teintées au sommet pour tenir en quelques appels de dessin. */
export class Bin {
  private bins: Partial<Record<Coat, G[]>> = {};
  add(coat: Coat, hex: number | string, ...gs: G[]) { const c = new THREE.Color(hex); for (const g0 of gs) { const g = plain(g0), n = g.getAttribute('position').count, C = new Float32Array(n * 3); if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); (this.bins[coat] ??= []).push(g); } return this; }
  build() { return Object.entries(this.bins).map(([k, l]) => [k as Coat, mergeGeometries(l!)!] as const); }
}
export const lines = (s: Ship) => { const h = s.hull, k = h.len / 9.3; return { h, k, s: (z: number) => (z - h.bow) / h.len, z: (q: number) => h.bow + q * h.len, half: (z: number) => { const q = (z - h.bow) / h.len; return halfAt(h, q) + h.flare * (0.7333 + smooth(0, 0.25, q)); }, sheer: (z: number) => { const q = (z - h.bow) / h.len; return freeboard(h, q) + 0.03 * k * smooth(0.8, 1, q); } }; };
export type Lines = ReturnType<typeof lines>;

function hullPoint(h: Hull, s: number, t: number): [number, number, number] {
  const k = h.len / 9.3, ys = freeboard(h, s) + 0.03 * k * smooth(0.8, 1, s), yk = -h.depth * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(s * 0.93 + 0.05, 0, 1))), 0.75) + 0.1923 * h.depth * smooth(0.85, 1, s), bw = halfAt(h, s), bs = bw + h.flare * (0.7333 + smooth(0, 0.25, s)); let x: number, y: number;
  if (t < 0.45) { const q = t / 0.45; y = lerp(ys, 0, q); x = lerp(bw, bs, Math.pow(1 - q, 0.8)); } else { const a = (t - 0.45) / 0.55 * Math.PI / 2; y = yk * Math.pow(Math.sin(a), 1.15); x = bw * Math.pow(Math.max(Math.cos(a), 0), 0.72); }
  return [x, y, h.bow + s * h.len + h.rake * Math.pow(1 - s, 6) * (1 - y / ys) + h.tail * smooth(0.93, 1, s) * (1 - y / ys)];
}
/** Bordé complet, une coque ou deux, étrave carrée comprise. */
export function hullOf(h: Hull): G {
  const m = new Mesher(), S = 52, T = 28; for (const off of h.off ? h.tri ? [0, h.off, -h.off] : [h.off, -h.off] : [0]) { const haut = off && h.tri || 0;
    const rows: number[][] = []; for (const side of [1, -1]) for (let i = 0; i <= S; i++) { const row: number[] = [], s = Math.pow(i / S, 1.25); for (let j = 0; j <= T; j++) { const [x, y, z] = hullPoint(h, s, j / T); row.push(m.v(x * side + off, y + haut, z, s, j / T)); } rows.push(row); if (i) { const a = rows[rows.length - 2]; for (let j = 0; j < T; j++) side > 0 ? m.quad(a[j], row[j], row[j + 1], a[j + 1]) : m.quad(row[j], a[j], a[j + 1], row[j + 1]); } }
    const cap = (R: number[], L: number[], flip: boolean) => { const v = (k: number) => m.v(m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]); for (let j = 0; j < T; j++) flip ? m.quad(v(L[j]), v(R[j]), v(R[j + 1]), v(L[j + 1])) : m.quad(v(R[j]), v(L[j]), v(L[j + 1]), v(R[j + 1])); }; cap(rows[S], rows[2 * S + 1], false); if (h.blunt) cap(rows[0], rows[S + 1], true);
  } return m.build(0);
}

type Fn = (z: number) => number; const fn = (f: number | Fn): Fn => typeof f === 'number' ? () => f : f;
/** Tranches du pont, de l'avant vers l'arrière : pont nu, rouf ou cockpit creusé. */
export type Slice = { z0: number; z1: number; n?: number } & ({ k: 'pont' } | { k: 'rouf'; w: number | Fn; h: number | Fn } | { k: 'creux'; w: number | Fn; floor: number; seat?: number; foot?: number; coam?: number });
export interface DeckLook { wale: number; thick: number; camber: number; rail: string; deck: string; deckCoat?: Coat; wall: string; roof: string; floor: string; floorCoat?: Coat; seatCoat?: Coat; railCoat?: Coat }
export function deck(bin: Bin, L: Lines, slices: Slice[], o: DeckLook) {
  type P = [number, number, number]; // x, y, matière vers le point suivant : 0 liston, 1 pont, 2 paroi, 3 toit, 4 plancher, 5 banc
  const M = [0, 1, 2, 3, 4, 5].map(() => new Mesher()), prof = (z: number, q: Slice): P[] => {
    const b = Math.max(L.half(z), 0.012), y = L.sheer(z), th = Math.min(o.thick, b * 0.5), cam = (x: number) => y + o.camber * (1 - (x / b) ** 2), out: P[] = [[b + 0.006, y - 0.03 * Math.min(1, L.k * 2), 0], [b + 0.004, y + o.wale, 0], [b - th, y + o.wale, 0], [b - th - 0.004, cam(b - th), 1]], e = Math.max(b - th - 0.008, 0.002);
    if (q.k === 'pont') for (let i = 0; i < 8; i++) { const x = e * (1 - i / 7); out.push([x, cam(x), 1]); }
    else if (q.k === 'rouf') { const w = Math.min(fn(q.w)(z), e - 0.02), h = fn(q.h)(z), c = Math.min(0.12, h * 0.5, w * 0.3); out.push([w, cam(w) - 0.01, 2], [w - c * 0.35, y + h * 0.80, 2], [w - c, y + h * 0.96, 3], [w * 0.72 - c * 0.5, y + h, 3], [w * 0.5, y + h * 1.035, 3], [w * 0.3, y + h * 1.055, 3], [w * 0.12, y + h * 1.065, 3], [0, y + h * 1.07, 3]); }
    else { const w = Math.min(fn(q.w)(z), e - 0.012), co = q.coam ?? 0, f = q.seat ? q.foot ?? w * 0.42 : w * 0.7, sy = q.seat ?? q.floor; out.push([Math.min(w + (co ? 0.13 : 0.02), e), cam(w), 2], [w + (co ? 0.07 : 0.01), y + co + 0.004, 2], [w, y + co, 2], [w - 0.03, sy, 5], [f, sy - 0.01, q.seat ? 2 : 4], [f - 0.02, q.floor, 4], [f * 0.5, q.floor, 4], [0, q.floor, 4]); }
    return out;
  };
  let prev: P[] | null = null, pz = 0; const join = (A: P[], za: number, B: P[], zb: number, wall: boolean) => { for (const side of [1, -1]) for (let j = 0; j < A.length - 1; j++) { if (wall && j < 3) continue; const a0 = A[j], a1 = A[j + 1], b1 = B[j + 1], b0 = B[j]; if (wall && Math.abs(a0[1] - b0[1]) + Math.abs(a1[1] - b1[1]) + Math.abs(a0[0] - b0[0]) < 1e-4) continue; const m = M[wall ? 2 : A[j][2]], v = (p: P, z: number) => m.v(p[0] * side, p[1], z, p[0] * side, wall ? p[1] : z), a = v(a0, za), b = v(a1, za), c = v(b1, zb), d = v(b0, zb); side > 0 ? m.quad(a, b, c, d) : m.quad(b, a, d, c); if (wall) side > 0 ? m.quad(b, a, d, c) : m.quad(a, b, c, d); } };
  for (const q of slices) { const n = q.n ?? Math.max(2, Math.ceil((q.z1 - q.z0) / (0.22 * Math.max(L.k, 0.35)))); for (let i = 0; i <= n; i++) { const z = lerp(q.z0, q.z1, i / n), P = prof(z, q); if (prev) join(prev, pz, P, z, i === 0); prev = P; pz = z; } }
  const put = (i: number, coat: Coat, hex: string, crease = 0.5) => { if (M[i].i.length) bin.add(coat, hex, M[i].build(crease)); }; put(0, o.railCoat ?? 'brillant', o.rail); put(1, o.deckCoat ?? 'mat', o.deck); put(2, o.railCoat === 'brillant' && o.wall === o.rail ? 'brillant' : 'mat', o.wall); put(3, 'mat', o.roof); put(4, o.floorCoat ?? 'mat', o.floor); put(5, o.seatCoat ?? 'mat', o.floor);
}

/** Chandeliers et filières, balcons avant et arrière. */
export function guard(bin: Bin, L: Lines, z0: number, z1: number, n: number, h = 0.62, inb = 0.06, base = 0) {
  const p = (z: number, y: number) => V(L.half(z) - inb, L.sheer(z) + base + y, z), zs = Array.from({ length: n + 1 }, (_, i) => lerp(z0, z1, i / n)); for (const s of [1, -1]) { const f = (v: THREE.Vector3) => V(v.x * s, v.y, v.z); zs.forEach((z, i) => { bin.add('metal', 0xd2d7da, between(f(p(z, 0)), f(p(z, h)), 0.013, 7)); if (i) for (const y of [h * 0.52, h]) bin.add('metal', 0x9aa3a8, between(f(p(zs[i - 1], y)), f(p(z, y)), 0.0045, 4)); }); }
}
export function rails(bin: Bin, L: Lines, z: number, tip: number, h = 0.62, inb = 0.06, base = 0) { // balcon : du chandelier z jusqu'au bout tip
  const e = (q: number, y: number, s: number): number[] => [s * (L.half(q) - inb), L.sheer(q) + base + y, q], hw = Math.max(L.half(tip) - inb, 0.12); for (const y of [h * 0.52, h]) { const mid = lerp(z, tip, 0.75); bin.add('metal', 0xd2d7da, tube([e(z, y, 1), e(mid, y, 1), [hw * 0.8, L.sheer(tip) + base + y, tip], [-hw * 0.8, L.sheer(tip) + base + y, tip], e(mid, y, -1), e(z, y, -1)], 0.013, 40, 7)); } for (const s of [1, -1]) bin.add('metal', 0xd2d7da, between(V(s * hw * 0.8, L.sheer(tip) + base - 0.05, tip), V(s * hw * 0.8, L.sheer(tip) + base + h, tip), 0.013, 7));
}
export const spar = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, n = 14) => between(a, b, r0, n, r1);
export function winches(bin: Bin, list: number[][]) { for (const [x, y, z, k, a] of list) { const w = winch(x, y, z, k, a ?? 0.6); bin.add('metal', 0xd9dee0, ...w.steel).add('mat', 0x15181b, ...w.dark); } }
/** Réa et caisse de poulie en bois ou en noir. */
export const pulley = (x: number, y: number, z: number, r: number) => { const g = new THREE.SphereGeometry(r, 12, 10); g.scale(0.55, 1.2, 0.9); return at(g, x, y, z); };
/** Haubans à enfléchures : un éventail de câbles et des échelons. */
export function shrouds(bin: Bin, L: Lines, mz: number, top: number, n: number, spread: number, ratlines: boolean, color = 0x2a211a, r = 0.018, wale = 0) {
  for (const s of [1, -1]) { const feet = Array.from({ length: n }, (_, i) => { const z = mz + 0.15 + i * spread; return V(s * (L.half(z) + 0.03), L.sheer(z) + wale, z); }), up = V(s * 0.16, top, mz + 0.05); for (const f of feet) { const lash = f.clone().lerp(up, 0.75 / (top - f.y)); bin.add('mat', color, between(lash, up, r, 6)); if (ratlines) { bin.add('mat', 0x3a2a1c, pulley(lash.x, lash.y, lash.z, r * 4.2), pulley(f.x, f.y + 0.05, f.z, r * 4.2)); for (const o of [-1, 0, 1]) bin.add('corde', 0xe6dcc0, between(V(f.x, f.y + 0.05, f.z + o * r * 2), V(lash.x, lash.y, lash.z + o * r * 2), r * 0.45, 5)); } else bin.add('metal', 0xc9ced1, between(f, lash, r * 1.7, 7)); }
    if (ratlines) for (let y = feet[0].y + 1.15; y < top - 1.6; y += 0.42) { const at1 = (f: THREE.Vector3) => f.clone().lerp(up, (y - f.y) / (top - f.y)); bin.add('mat', 0x4a3a28, between(at1(feet[0]), at1(feet[n - 1]), r * 0.55, 4)); } }
}
export function keelOf(bin: Bin, s: Ship, bulb = 0) {
  const k = s.hull.keel, r = s.hull.rud; if (k[1] < 0 && k[0] !== k[1]) { const long = k[3] - k[2] > s.lwl * 0.4; if (long) { const m = new Mesher(), N = 26, rows: number[][] = []; for (const y of [0, 0.5, 1]) { const row: number[] = []; for (let i = 0; i <= N * 2; i++) { const a = i / N * Math.PI, u = (1 - Math.cos(a)) / 2, z = lerp(lerp(k[2], k[4], y), lerp(k[3], k[5], y), u), th = s.hull.half * 0.16 * Math.pow(Math.sin(Math.PI * Math.min(u * 0.96 + 0.02, 1)), 0.6) * (1 - 0.35 * y) * (i <= N ? 1 : -1); row.push(m.v(th, lerp(k[0] + 0.25, k[1], y * (u < 0.2 ? 0.55 + 2.25 * u : 1)), z)); } rows.push(row); } for (let j = 1; j < 3; j++) for (let i = 0; i < N * 2; i++) m.quad(rows[j - 1][i], rows[j - 1][i + 1], rows[j][i + 1], rows[j][i]); bin.add('mat', 0x5a2418, m.build(0.8)); }
    else { bin.add('mat', bulb ? 0x1d2226 : 0xe8e4d8, foilGeometry([k[2], k[3] - k[2], bulb ? 0.12 : 0.09], [k[4], k[5] - k[4], bulb ? 0.12 : 0.09], k[0] + 0.12, k[1] + bulb)); if (bulb) bin.add('mat', 0x1d2226, at(new THREE.CapsuleGeometry(bulb, bulb * 7, 8, 16), 0, k[1] + bulb, (k[4] + k[5]) / 2 + bulb, Math.PI / 2)); } }
  return foilGeometry([r[2] - r[2], r[3] - r[2], 0.11], [0.04, (r[3] - r[2]) * 0.75, 0.10], r[0], r[1]);
}
export { box, cleat, coil, cyl, rope, tube, V };
