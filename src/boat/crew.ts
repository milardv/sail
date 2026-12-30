import * as THREE from 'three';
import { clamp } from '../sim/math.ts';

type Prim = { a: number[]; b: number[]; r: number; r2?: number; c: number[]; k?: number };
/** Maillage lisse d'un ensemble de capsules fondues (surface nets) : silhouettes en ciré sans modèle externe. */
export function blob(prims: Prim[], res = 0.026) {
  const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of prims) for (let i = 0; i < 3; i++) { const R = Math.max(p.r, p.r2 ?? 0) + 0.06; lo[i] = Math.min(lo[i], p.a[i] - R, p.b[i] - R); hi[i] = Math.max(hi[i], p.a[i] + R, p.b[i] + R); }
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / res) + 1), D = new Float32Array(n[0] * n[1] * n[2]); const sd = (p: Prim, x: number, y: number, z: number) => { const bx = p.b[0] - p.a[0], by = p.b[1] - p.a[1], bz = p.b[2] - p.a[2], px = x - p.a[0], py = y - p.a[1], pz = z - p.a[2], h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-9), 0, 1); return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (p.r + ((p.r2 ?? p.r) - p.r) * h); };
  const f = (x: number, y: number, z: number) => { let d = 9; for (const p of prims) { const e = sd(p, x, y, z), k = p.k ?? 0.04, h = clamp(0.5 + 0.5 * (d - e) / k, 0, 1); d = d + (e - d) * h - k * h * (1 - h); } return d; };
  const at = (i: number, j: number, k: number) => (k * n[1] + j) * n[0] + i; for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) D[at(i, j, k)] = f(lo[0] + i * res, lo[1] + j * res, lo[2] + k * res);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], id = new Int32Array(D.length).fill(-1);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, sx = 0, sy = 0, sz = 0; for (let e = 0; e < 12; e++) { const ax = e >> 2, u = e & 1, v = (e >> 1) & 1, A = [0, 0, 0], B = [0, 0, 0]; A[(ax + 1) % 3] = B[(ax + 1) % 3] = u; A[(ax + 2) % 3] = B[(ax + 2) % 3] = v; B[ax] = 1; const d0 = D[at(i + A[0], j + A[1], k + A[2])], d1 = D[at(i + B[0], j + B[1], k + B[2])]; if ((d0 < 0) !== (d1 < 0)) { const t = d0 / (d0 - d1); sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; c++; } }
    if (!c) continue; const x = lo[0] + (i + sx / c) * res, y = lo[1] + (j + sy / c) * res, z = lo[2] + (k + sz / c) * res; id[at(i, j, k)] = pos.length / 3; pos.push(x, y, z); const e = 0.006, gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1; nor.push(gx / l, gy / l, gz / l);
    let best = prims[0], m = 9; for (const p of prims) { const d = sd(p, x, y, z); if (d < m) { m = d; best = p; } } col.push(...best.c);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) for (let ax = 0; ax < 3; ax++) {
    const B = [i, j, k]; B[ax]++; const d0 = D[at(i, j, k)], d1 = D[at(B[0], B[1], B[2])]; if ((d0 < 0) === (d1 < 0)) continue; const u = (ax + 1) % 3, v = (ax + 2) % 3, q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => { const P = [i, j, k]; P[u] -= a; P[v] -= b; return id[at(P[0], P[1], P[2])]; }); if (d0 < 0) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); else idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
}

const lin = (h: string) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
export interface Look { jacket: string; trim: string; trousers: string; hat: string; hair: string; skin: string }
/** Équipier assis, face à l'avant ; l'origine est le bord du siège, bras dirigés par cinématique inverse. */
export class Sailor {
  readonly root = new THREE.Group(); readonly head = new THREE.Group(); private torso = new THREE.Group(); private arms: { up: THREE.Mesh; lo: THREE.Mesh; hand: THREE.Mesh; side: number }[] = [];
  constructor(l: Look, mat: THREE.Material, fine = false) {
    const J = lin(l.jacket), T = lin(l.trim), P = lin(l.trousers), H = lin(l.hat), R = lin(l.hair), S = lin(l.skin), B = lin('#1a1d20'), V = lin('#e0502c'), G = lin('#dfe6e6'), K = lin('#0e1113'), res = fine ? 0.017 : 0.026, X = (p: Prim[]) => fine ? p : [], both = (f: (s: number) => Prim[]) => [...f(1), ...f(-1)];
    const add = (g: THREE.Object3D, geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    add(this.root, blob([
      { a: [-0.10, 0.09, 0.0], b: [0.10, 0.09, 0.0], r: 0.125, c: P }, { a: [0.10, 0.09, -0.02], b: [0.15, 0.13, -0.43], r: 0.092, r2: 0.072, c: P }, { a: [-0.10, 0.09, -0.02], b: [-0.15, 0.13, -0.43], r: 0.092, r2: 0.072, c: P },
      { a: [0.15, 0.13, -0.43], b: [0.15, -0.27, -0.38], r: 0.07, r2: 0.058, c: P }, { a: [-0.15, 0.13, -0.43], b: [-0.15, -0.27, -0.38], r: 0.07, r2: 0.058, c: P },
      { a: [0.15, -0.24, -0.38], b: [0.15, -0.38, -0.39], r: 0.066, c: B, k: 0.015 }, { a: [0.15, -0.39, -0.37], b: [0.16, -0.40, -0.54], r: 0.048, r2: 0.042, c: B, k: 0.02 }, { a: [-0.15, -0.24, -0.38], b: [-0.15, -0.38, -0.39], r: 0.066, c: B, k: 0.015 }, { a: [-0.15, -0.39, -0.37], b: [-0.16, -0.40, -0.54], r: 0.048, r2: 0.042, c: B, k: 0.02 },
      ...X(both(s => [{ a: [s * 0.155, 0.17, -0.44], b: [s * 0.153, 0.05, -0.455], r: 0.056, c: B, k: 0.006 }, { a: [s * 0.15, -0.425, -0.36], b: [s * 0.16, -0.432, -0.54], r: 0.03, c: G, k: 0.004 }])),
    ], res));
    add(this.torso, blob([
      { a: [-0.062, 0.0, 0.0], b: [-0.088, 0.40, 0.012], r: 0.112, r2: 0.122, c: J, k: 0.09 }, { a: [0.062, 0.0, 0.0], b: [0.088, 0.40, 0.012], r: 0.112, r2: 0.122, c: J, k: 0.09 }, { a: [-0.165, 0.455, 0.008], b: [0.165, 0.455, 0.008], r: 0.08, c: J, k: 0.07 }, { a: [-0.09, -0.035, 0.0], b: [0.09, -0.035, 0.0], r: 0.108, c: J, k: 0.05 }, { a: [0, 0.52, 0.0], b: [0, 0.585, -0.01], r: 0.082, r2: 0.074, c: T, k: 0.02 },
      { a: [-0.085, 0.46, -0.115], b: [-0.075, 0.24, -0.142], r: 0.036, c: V, k: 0.012 }, { a: [0.085, 0.46, -0.115], b: [0.075, 0.24, -0.142], r: 0.036, c: V, k: 0.012 }, { a: [-0.09, 0.44, 0.12], b: [0.09, 0.44, 0.12], r: 0.03, c: V, k: 0.02 },
      ...X([{ a: [0, 0.46, -0.112], b: [0, 0.0, -0.104], r: 0.018, c: J.map(v => v * 0.72), k: 0.008 }, { a: [-0.13, 0.225, -0.085], b: [0, 0.225, -0.13], r: 0.014, c: K, k: 0.004 }, { a: [0.13, 0.225, -0.085], b: [0, 0.225, -0.13], r: 0.014, c: K, k: 0.004 }, { a: [-0.015, 0.225, -0.142], b: [0.015, 0.225, -0.142], r: 0.016, c: G, k: 0.003 }, { a: [-0.065, 0.50, 0.085], b: [0.065, 0.50, 0.085], r: 0.042, c: J.map(v => v * 0.8), k: 0.03 }, ...both(s => [{ a: [s * 0.13, 0.10, -0.10], b: [s * 0.075, 0.09, -0.132], r: 0.011, c: T, k: 0.004 }])]),
    ], res)); this.torso.position.y = 0.10; this.root.add(this.torso);
    add(this.head, blob([
      { a: [0, 0.0, 0.0], b: [0, 0.07, -0.005], r: 0.05, c: S }, { a: [0, 0.115, -0.03], b: [0, 0.185, -0.012], r: 0.072, r2: 0.09, c: S }, { a: [0, 0.135, -0.105], b: [0, 0.155, -0.10], r: 0.016, c: S, k: 0.025 }, { a: [0.088, 0.15, 0.0], b: [0.088, 0.165, 0.0], r: 0.018, c: S, k: 0.01 }, { a: [-0.088, 0.15, 0.0], b: [-0.088, 0.165, 0.0], r: 0.018, c: S, k: 0.01 },
      { a: [0, 0.15, 0.045], b: [0, 0.10, 0.055], r: 0.066, r2: 0.05, c: R, k: 0.015 }, { a: [0, 0.215, 0.0], b: [0, 0.235, 0.012], r: 0.096, r2: 0.082, c: H, k: 0.008 }, { a: [-0.032, 0.212, -0.10], b: [0.032, 0.212, -0.10], r: 0.03, c: H, k: 0.03 }, ...(fine ? [...both(s => [{ a: [s * 0.022, 0.17, -0.094], b: [s * 0.046, 0.168, -0.085], r: 0.0165, c: K, k: 0.002 }, { a: [s * 0.055, 0.172, -0.076], b: [s * 0.09, 0.172, -0.005], r: 0.006, c: K, k: 0.002 }]), { a: [-0.018, 0.108, -0.099], b: [0.018, 0.108, -0.099], r: 0.007, c: lin('#8d4a3c'), k: 0.004 }, { a: [-0.02, 0.092, -0.085], b: [0.02, 0.092, -0.085], r: 0.022, c: S, k: 0.03 }, { a: [-0.05, 0.217, -0.125], b: [0.05, 0.217, -0.125], r: 0.011, c: H, k: 0.03 }, { a: [0, 0.305, 0.0], b: [0, 0.31, 0.0], r: 0.009, c: T, k: 0.004 }] : [{ a: [-0.03, 0.166, -0.088], b: [0.03, 0.166, -0.088], r: 0.013, c: B, k: 0.004 }]),
    ], fine ? 0.0085 : 0.0155)); this.head.position.set(0, 0.55, -0.005); this.torso.add(this.head);
    for (const side of [1, -1]) {
      const up = add(this.torso, blob([{ a: [0, 0, 0], b: [0, 0, 0.27], r: 0.07, r2: 0.055, c: J }, ...X([{ a: [0, 0, 0.13], b: [0, 0, 0.15], r: 0.063, c: G, k: 0.003 }])], fine ? 0.014 : 0.022)), lo = add(this.torso, blob([{ a: [0, 0, 0], b: [0, 0, 0.23], r: 0.055, r2: 0.043, c: J }, { a: [0, 0, 0.215], b: [0, 0, 0.235], r: 0.045, c: T, k: 0.004 }], fine ? 0.013 : 0.02)), hand = add(this.torso, fine ? blob([{ a: [-0.018, 0, 0.0], b: [0.018, 0, 0.035], r: 0.026, c: B, k: 0.012 }, ...[-0.027, -0.009, 0.009, 0.027].flatMap((x): Prim[] => [{ a: [x, 0.012, 0.045], b: [x, 0.002, 0.075], r: 0.0095, c: B, k: 0.004 }, { a: [x, 0.002, 0.075], b: [x, -0.026, 0.072], r: 0.0085, c: S, k: 0.004 }]), { a: [-0.03 * side, -0.004, 0.02], b: [-0.034 * side, -0.03, 0.055], r: 0.0105, c: S, k: 0.006 }], 0.0065) : blob([{ a: [0, 0, 0.0], b: [0, 0, 0.05], r: 0.036, c: B }, { a: [0.012 * side, 0.02, 0.01], b: [0.02 * side, 0.045, 0.05], r: 0.013, c: S }], 0.013));
      this.arms.push({ up, lo, hand, side });
    }
  }
  private t = new THREE.Vector3(); private s = new THREE.Vector3(); private e = new THREE.Vector3(); private d = new THREE.Vector3(); private o = new THREE.Vector3();
  /** Place les mains (points dans le repère du parent de root). */
  hands(right: THREE.Vector3, left: THREE.Vector3) {
    this.root.updateMatrix(); this.torso.updateMatrix(); const inv = this.root.matrix.clone().multiply(this.torso.matrix).invert();
    for (const a of this.arms) {
      const t = this.t.copy(a.side > 0 ? right : left).applyMatrix4(inv), s = this.s.set(0.215 * a.side, 0.455, 0.0), d = this.d.subVectors(t, s), L = Math.min(d.length(), 0.515); d.normalize(); const x = (L * L + 0.27 * 0.27 - 0.25 * 0.25) / (2 * L), h = Math.sqrt(Math.max(0, 0.27 * 0.27 - x * x));
      const pole = this.o.set(0.55 * a.side, -1, 0.35); pole.addScaledVector(d, -pole.dot(d)).normalize(); const e = this.e.copy(s).addScaledVector(d, x).addScaledVector(pole, h);
      aim(a.up, s, e); this.t.copy(s).addScaledVector(d, L); aim(a.lo, e, this.t); a.hand.position.copy(this.t); a.hand.quaternion.copy(a.lo.quaternion);
    }
  }
  get tips() { return this.arms.flatMap(a => [a.lo, a.hand]); }
  lean(x: number, z: number) { this.torso.rotation.set(x, 0, z); }
}
const Z = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3(); const aim = (m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) => { m.position.copy(a); m.quaternion.setFromUnitVectors(Z, dir.subVectors(b, a).normalize()); };
