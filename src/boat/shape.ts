import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';

/** Repère du modèle : x tribord, y haut (0 = flottaison), z vers l'arrière. */
export const BOW = -4.75, LEN = 9.3, MAST_Z = -0.72, DECK_TOP = 13.1, BOOM_Y = 2.28, BOOM_L = 3.75;
export const waterHalf = (s: number) => { s = clamp(s, 0, 1); return 1.56 * Math.pow(Math.sin(Math.PI / 2 * Math.pow(s, 0.72)), 0.92) * (1 - 0.30 * smooth(0.62, 1, s)); };
export const sheerHalf = (s: number) => waterHalf(s) * 1.0 + 0.055 + 0.075 * smooth(0, 0.25, s);
export const sheerY = (s: number) => lerp(1.34, 1.02, smooth(0, 0.8, s)) + 0.03 * smooth(0.8, 1, s);
const keelY = (s: number) => -0.52 * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(s * 0.93 + 0.05, 0, 1))), 0.75) + 0.10 * smooth(0.85, 1, s);
export const zOf = (s: number) => BOW + s * LEN;
export const sOf = (z: number) => (z - BOW) / LEN;

export class Mesher {
  p: number[] = []; uv: number[] = []; c: number[] = []; i: number[] = [];
  v(x: number, y: number, z: number, u = 0, w = 0, col?: readonly number[]) { this.p.push(x, y, z); this.uv.push(u, w); this.c.push(...(col ?? [1, 1, 1])); return this.p.length / 3 - 1; }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  build(crease = 0) {
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i);
    if (crease) g = creased(g, crease); else g.computeVertexNormals(); return g;
  }
}
/** Normales lissées sauf au-delà d'un angle. */
export function creased(src: THREE.BufferGeometry, angle: number) {
  const g = src.index ? src.toNonIndexed() : src, p = g.getAttribute('position'), n = p.count, fn: THREE.Vector3[] = [], map = new Map<string, number[]>(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const key = (i: number) => `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`;
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); fn.push(b.sub(a).cross(c.sub(a)).clone()); for (let k = 0; k < 3; k++) { const q = key(i + k), l = map.get(q); l ? l.push(i / 3) : map.set(q, [i / 3]); } }
  const out = new Float32Array(n * 3), cos = Math.cos(angle), unit = fn.map(f => f.clone().normalize());
  for (let i = 0; i < n; i++) { const f = i / 3 | 0; a.set(0, 0, 0); for (const j of map.get(key(i))!) if (unit[j].dot(unit[f]) > cos) a.add(fn[j]); a.normalize(); out.set([a.x, a.y, a.z], i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}

/** Point de la coque : s de l'étrave au tableau, t du livet (0) à la quille (1). */
export function hullPoint(s: number, t: number): [number, number, number] {
  const ys = sheerY(s), yk = keelY(s), bw = waterHalf(s), bs = sheerHalf(s), z = zOf(s); let x: number, y: number;
  if (t < 0.45) { const k = t / 0.45; y = lerp(ys, 0, k); x = lerp(bw, bs, Math.pow(1 - k, 0.8)); } else { const k = (t - 0.45) / 0.55, a = k * Math.PI / 2; y = yk * Math.pow(Math.sin(a), 1.15); x = bw * Math.pow(Math.max(Math.cos(a), 0), 0.72); }
  const rake = 0.28 * Math.pow(1 - s, 6) * (1 - y / ys), tr = 0.34 * smooth(0.93, 1, s) * (1 - y / ys);
  return [x, y, z + rake + tr];
}
export function hullGeometry(colors: { top: number[]; stripe: number[]; bottom: number[] }) {
  const m = new Mesher(), S = 56, T = 30, rows: number[][] = [];
  for (const side of [1, -1]) for (let i = 0; i <= S; i++) {
    const row: number[] = [], s = Math.pow(i / S, 1.25); for (let j = 0; j <= T; j++) { const [x, y, z] = hullPoint(s, j / T); row.push(m.v(x * side, y, z, s, j / T)); }
    rows.push(row); if (i > 0) { const a = rows[rows.length - 2]; for (let j = 0; j < T; j++) side > 0 ? m.quad(a[j], row[j], row[j + 1], a[j + 1]) : m.quad(row[j], a[j], a[j + 1], row[j + 1]); }
  }
  const R = rows[S], L = rows[2 * S + 1]; for (let j = 0; j < T; j++) { const v = (k: number) => m.v(m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]); m.quad(v(R[j]), v(L[j]), v(L[j + 1]), v(R[j + 1])); }
  const g = m.build(0); const p = g.getAttribute('position'), c = g.getAttribute('color'); void colors; void c; void p; return g;
}

/** Pont, rouf et cockpit : un profil transversal de dix points promené de l'étrave au tableau. */
export function deckGeometry() {
  const teak = new Mesher(), gel = new Mesher();
  type P = [number, number, boolean]; // x, y, teck vers le point suivant
  const cab0 = -2.55, cab1 = 1.02, cp1 = 4.32, prof = (z: number, zone: 0 | 1 | 2): P[] => {
    const s = sOf(z), b = sheerHalf(s), y = sheerY(s), cam = (x: number) => y + 0.055 * (1 - (x / Math.max(b, 0.1)) ** 2);
    const rail: P[] = [[b + 0.004, y - 0.02, false], [b - 0.012, y + 0.052, false], [b - 0.05, y + 0.052, false], [b - 0.055, y + 0.004, true]];
    if (zone === 0) { const q = Math.max(b - 0.06, 0.01); return [...rail, [q * 0.8, cam(q * 0.8), true], [q * 0.6, cam(q * 0.6), true], [q * 0.45, cam(q * 0.45), true], [q * 0.3, cam(q * 0.3), true], [q * 0.15, cam(q * 0.15), true], [0, cam(0), true]]; }
    if (zone === 1) { const k = smooth(cab0, cab0 + 1.15, z), w = Math.min(lerp(0.34, 1.0, Math.pow(smooth(cab0, 0.9, z), 0.7)), b - 0.48), h = lerp(0.02, 0.43, k); return [...rail, [w + 0.02, cam(w), false], [w - 0.055, y + 0.05 + h * 0.86, false], [w - 0.12, y + 0.055 + h * 0.98, false], [w * 0.6, y + 0.075 + h * 1.04, false], [w * 0.3, y + 0.085 + h * 1.07, false], [0, y + 0.09 + h * 1.08, false]]; }
    const w = Math.min(1.02, b - 0.3), f = 0.44; return [...rail, [w + 0.13, cam(w), false], [w + 0.07, y + 0.27, false], [w, y + 0.27, false], [w - 0.05, 0.90, true], [f, 0.885, false], [f - 0.03, 0.44, true], [0, 0.44, true]];
  };
  const loft = (zs: number[], zone: 0 | 1 | 2) => { for (const side of [1, -1]) for (let i = 1; i < zs.length; i++) { const A = prof(zs[i - 1], zone), B = prof(zs[i], zone); for (let j = 0; j < A.length - 1; j++) { if (zone === 1 && j === A.length - 2 && zs[i - 1] > 0.4) continue; const m = A[j][2] ? teak : gel, za = zs[i - 1], zb = zs[i], V = (p: P, z: number) => m.v(p[0] * side, p[1], z, p[0] * side, z), a = V(A[j], za), b = V(A[j + 1], za), c = V(B[j + 1], zb), d = V(B[j], zb); side > 0 ? m.quad(a, b, c, d) : m.quad(b, a, d, c); } } };
  const range = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
  const fore = range(0, 1, 44).map(k => lerp(BOW + 0.02, cab0, Math.pow(k, 1.3)));
  loft(fore, 0); loft(range(cab0, cab1, 46), 1); loft(range(cab1, cp1, 24), 2); loft(range(cp1, BOW + LEN - 0.005, 2), 0);
  // cloisons : descente et tableau arrière
  const cap = (z: number, A: P[], floor: number, dir: number) => { const m = gel; for (const side of [1, -1]) for (let j = 4; j < A.length - 1; j++) { const hole = dir > 0 && j === A.length - 2, a = m.v(A[j][0] * side, hole ? 0.8 : A[j][1], z), b = m.v(A[j + 1][0] * side, hole ? 0.8 : A[j + 1][1], z), c = m.v(A[j + 1][0] * side, floor, z), d = m.v(A[j][0] * side, floor, z); side * dir > 0 ? m.quad(a, b, c, d) : m.quad(b, a, d, c); } };
  cap(cab1, prof(cab1, 1), 0.44, 1); cap(cab0, prof(cab0, 1), sheerY(sOf(cab0)), -1); { const A = prof(cp1, 0).slice(); cap(cp1, A, 0.44, -1); }
  return { teak: teak.build(0.5), gel: gel.build(0.6) };
}

/** Appendice profilé (quille, safran). */
export function foilGeometry(top: [number, number, number], bottom: [number, number, number], y0: number, y1: number) {
  const m = new Mesher(), N = 14, V = 5, rows: number[][] = []; for (let j = 0; j <= V; j++) { const k = j / V, z = lerp(top[0], bottom[0], k), c = lerp(top[1], bottom[1], k), t = lerp(top[2], bottom[2], k), row: number[] = []; for (let i = 0; i <= N * 2; i++) { const a = i / N * Math.PI, u = (1 - Math.cos(a)) / 2, th = 5 * t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4) * (i <= N ? 1 : -1) * c; row.push(m.v(th, lerp(y0, y1, k), z + u * c)); } rows.push(row); if (j) for (let i = 0; i < N * 2; i++) m.quad(rows[j - 1][i], rows[j - 1][i + 1], row[i + 1], row[i]); }
  const l = rows[V]; for (let i = 1; i < N; i++) m.i.push(l[i], l[i + 1], l[2 * N - i], l[i], l[2 * N - i], l[2 * N - i + 1]); return m.build(0.8);
}
export const between = (a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 6, r2 = r) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), sides, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; };
export const tube = (pts: number[][], r: number, seg = 24, sides = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p as [number, number, number])), false, 'catmullrom', 0.2), seg, r, sides);

/** Cordage souple mis à jour à chaque image. */
export class Rope {
  readonly mesh: THREE.Mesh; private n: number; private P: Float32Array; private a = new THREE.Vector3(); private side = new THREE.Vector3(); private up = new THREE.Vector3(); private r: number;
  constructor(mat: THREE.Material, r = 0.009, n = 14) { this.n = n; this.r = r; this.P = new Float32Array((n + 1) * 15); const idx: number[] = []; for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) { const a = i * 5 + k, b = i * 5 + (k + 1) % 5; idx.push(a, a + 5, b, b, a + 5, b + 5); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.P.length), 3)); g.setIndex(idx); this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; }
  /** Passe par les points, avec un mou donné en mètres. */
  set(pts: THREE.Vector3[], sag = 0) {
    const segs = pts.length - 1, N = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, nr = N.array as Float32Array; for (let i = 0; i <= this.n; i++) {
      const f = i / this.n * segs, k = Math.min(segs - 1, f | 0), t = f - k; this.a.lerpVectors(pts[k], pts[k + 1], t); this.a.y -= sag * 4 * t * (1 - t); this.side.subVectors(pts[k + 1], pts[k]).normalize(); this.up.set(0, 1, 0); if (Math.abs(this.side.y) > 0.9) this.up.set(1, 0, 0); this.up.cross(this.side).normalize(); const u = this.up, w = this.side.cross(u);
      for (let q = 0; q < 5; q++) { const c = Math.cos(q * 1.2566), s = Math.sin(q * 1.2566), j = (i * 5 + q) * 3, nx = u.x * c + w.x * s, ny = u.y * c + w.y * s, nz = u.z * c + w.z * s; nr[j] = nx; nr[j + 1] = ny; nr[j + 2] = nz; this.P[j] = this.a.x + nx * this.r; this.P[j + 1] = this.a.y + ny * this.r; this.P[j + 2] = this.a.z + nz * this.r; }
    }
    this.mesh.geometry.getAttribute('position').needsUpdate = true; N.needsUpdate = true;
  }
}
