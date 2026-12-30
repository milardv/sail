import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../sim/math.ts';
import type { Terrain } from '../sim/world.ts';

type Col = [number, number, number];
const paint = (g: THREE.BufferGeometry, c: Col) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
/** Coque simple par sections : largeur au livet, au bouchain et tonture. */
function hull(L: number, B: number, F: number, stern: number, c: Col, deck: Col) {
  const S = 9, P: number[] = [], D: number[] = [], sec = (k: number) => { const t = k / (S - 1), w = B / 2 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.5 * stern + (1 - 0.5 * stern) * t)), 0.62) * (k === S - 1 ? 0 : 1), z = L / 2 - t * L, h = F * (1 + 0.38 * t * t); return [[w, h, z], [w * 0.86, F * 0.25, z * 0.98], [w * 0.4, -0.35, z * 0.9]]; };
  for (let k = 0; k < S - 1; k++) { const a = sec(k), b = sec(k + 1); for (const s of [1, -1]) { for (let j = 0; j < 2; j++) { const q = [a[j], a[j + 1], b[j + 1], b[j]].map(p => [p[0] * s, p[1], p[2]]); const t = s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]; for (const i of t) P.push(...q[i]); } } const q = [[-a[0][0], a[0][1] - 0.04, a[0][2]], [a[0][0], a[0][1] - 0.04, a[0][2]], [b[0][0], b[0][1] - 0.04, b[0][2]], [-b[0][0], b[0][1] - 0.04, b[0][2]]]; for (const i of [0, 1, 2, 0, 2, 3]) D.push(...q[i]); }
  const a = sec(0), T = [[-a[0][0], a[0][1], a[0][2]], [-a[1][0], a[1][1], a[1][2]], [a[1][0], a[1][1], a[1][2]], [a[0][0], a[0][1], a[0][2]]]; for (const i of [0, 1, 2, 0, 2, 3]) P.push(...T[i]);
  const mk = (v: number[], col: Col) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return paint(g, col); }; return [mk(P, c), mk(D, deck)];
}
const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: Col, rx = 0) => paint(new THREE.BoxGeometry(w, h, l).rotateX(rx).translate(x, y, z), c), stick = (r: number, l: number, x: number, y: number, z: number, c: Col, rx = 0) => paint(new THREE.CylinderGeometry(r * 0.7, r, l, 6).rotateX(rx).translate(x, y, z), c);
const ALU: Col = [0.72, 0.74, 0.76], BOIS: Col = [0.36, 0.20, 0.10], VITRE: Col = [0.03, 0.05, 0.07], BLANC: Col = [0.82, 0.82, 0.79], PONT: Col = [0.60, 0.56, 0.47], BLEU: Col = [0.05, 0.11, 0.24];
const wire = (y0: number, z0: number, y1: number, z1: number) => stick(0.014, Math.hypot(y1 - y0, z1 - z0), 0, (y0 + y1) / 2, (z0 + z1) / 2, [0.3, 0.32, 0.34], Math.atan2(z1 - z0, y1 - y0));
const KINDS: (() => THREE.BufferGeometry[])[] = [
  () => [...hull(8.6, 2.9, 0.95, 0.55, [1, 1, 1], BLANC), box(1.7, 0.42, 3.1, 0, 1.25, -0.5, BLANC), box(1.72, 0.14, 2.2, 0, 1.28, -0.6, VITRE), stick(0.075, 10.6, 0, 6.3, -0.9, ALU), stick(0.055, 3.5, 0, 2.1, 0.9, ALU, Math.PI / 2), stick(0.15, 3.3, 0, 2.28, 0.9, BLEU, Math.PI / 2), wire(1.3, -4.2, 11.4, -0.9), wire(1, 4.1, 11.5, -0.9), stick(0.09, 9.2, 0, 6, -2.65, BLANC, -0.316)],
  () => [...hull(6.2, 2.3, 0.72, 0.6, [1, 1, 1], PONT), stick(0.08, 6.4, 0, 3.8, -0.8, BOIS), stick(0.05, 3.6, 0, 1.75, 0.8, BOIS, Math.PI / 2), stick(0.17, 3.3, 0, 1.95, 0.7, [0.42, 0.13, 0.06], Math.PI / 2), stick(0.05, 1.9, 0, 1.15, -3.7, BOIS, Math.PI / 2), wire(1.1, -4.5, 6.6, -0.8)],
  () => [...hull(5.6, 2.15, 0.78, 0.7, [1, 1, 1], BLANC), box(1.45, 1.25, 1.5, 0, 1.5, -0.35, BLANC), box(1.48, 0.42, 1.2, 0, 1.72, -0.4, VITRE), box(1.65, 0.07, 1.8, 0, 2.16, -0.3, BLANC), box(0.42, 0.75, 0.4, 0, 0.95, 2.75, VITRE)],
  () => [...hull(3.1, 1.35, 0.42, 0.8, [1, 1, 1], BOIS), box(1.05, 0.05, 0.28, 0, 0.36, 0.3, BOIS), box(0.95, 0.05, 0.25, 0, 0.36, -0.7, BOIS)],
];
const TEINTES = ['#e9e6dc', '#e9e6dc', '#f2f0ea', '#14304a', '#7c1f1b', '#1f4b3a', '#2d6f92', '#d8b23a'], ORANGE: Col = [0.9, 0.25, 0.04];
interface Boat { x: number; z: number; r: number; p: number; k: number; i: number }

/** Bateaux au mouillage de l'Aven, sur leurs corps-morts, étrave au vent. */
export class Moored {
  readonly group = new THREE.Group(); readonly list: Boat[] = []; private meshes: THREE.InstancedMesh[] = []; private buoys: THREE.InstancedMesh; private o = new THREE.Object3D(); private turn = 0;
  constructor(t: Terrain, spots: { x: number; z: number; r: number; n: number }[]) {
    const r = rng(23), R = t.info.route ?? [], clear = (x: number, z: number) => { let d = 1e9; for (let i = 1; i < R.length; i++) { const [ax, az] = R[i - 1], [bx, bz] = R[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - dx * k, z - az - dz * k)); } return d; };
    for (const s of spots) for (let i = 0, n = 0; i < s.n * 60 && n < s.n; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * s.r, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d, h = t.depth(x, z); if (h < 1.5 || h > 9 || clear(x, z) < 21 || this.list.some(b => Math.hypot(b.x - x, b.z - z) < 14)) continue; const q = r(), k = h < 2.2 ? (q < 0.5 ? 3 : 2) : q < 0.5 ? 0 : q < 0.68 ? 1 : q < 0.92 ? 2 : 3; this.list.push({ x, z, r: [4.3, 3.4, 2.9, 1.7][k], p: r() * 6.283, k, i: 0 }); n++; }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.02, side: THREE.DoubleSide }), col = new THREE.Color();
    KINDS.forEach((make, k) => { const B = this.list.filter(b => b.k === k), parts = make(), g = mergeGeometries(parts)!, m = new THREE.InstancedMesh(g, mat, Math.max(1, B.length)); // seule la coque prend la teinte du bateau
      const paintN = parts[0].attributes.position.count, only = new Float32Array(g.attributes.position.count).fill(0, paintN); only.fill(1, 0, paintN); g.setAttribute('own', new THREE.BufferAttribute(only, 1)); m.count = B.length; B.forEach((b, i) => { b.i = i; m.setColorAt(i, col.set(TEINTES[(r() * TEINTES.length) | 0])); }); m.frustumCulled = false; this.meshes.push(m); this.group.add(m); });
    mat.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float own;').replace('#include <color_vertex>', 'vColor = vec4(color * mix(vec3(1.0), instanceColor, own), 1.0);'); };
    const bg = paint(new THREE.SphereGeometry(0.32, 12, 8), ORANGE); this.buoys = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), Math.max(1, this.list.length)); this.buoys.count = this.list.length; this.buoys.frustumCulled = false; this.group.add(this.buoys); this.group.visible = this.list.length > 0;
  }
  /** Évite au vent en se dandinant ; la houle n'est calculée que pour les plus proches. */
  update(t: number, wind: (x: number, z: number) => number, sea: (x: number, z: number) => number, cx: number, cz: number) {
    if (!this.list.length) return; const all = this.turn++ % 45 === 0, o = this.o; let i = 0, moved = all; const near: boolean[] = [];
    for (const b of this.list) { const d = Math.hypot(b.x - cx, b.z - cz), j = i++; if (!(d < 380 || all)) continue; moved = true; near[b.k] = true; const h = d < 260 ? sea(b.x, b.z) : 0, a = -wind(b.x, b.z) + 0.16 * Math.sin(t * 0.11 + b.p); o.position.set(b.x + Math.sin(-a) * -b.r, h, b.z + Math.cos(a) * b.r); o.rotation.set(Math.sin(t * 0.9 + b.p) * 0.012, a, Math.sin(t * 1.25 + b.p * 2) * 0.03, 'YXZ'); o.updateMatrix(); this.meshes[b.k].setMatrixAt(b.i, o.matrix); o.position.set(b.x + Math.sin(a) * 1.1, h + 0.08, b.z + Math.cos(a) * -1.1); o.rotation.set(0, 0, 0); o.updateMatrix(); this.buoys.setMatrixAt(j, o.matrix); }
    if (!moved) return; this.meshes.forEach((m, k) => { if (all || near[k]) m.instanceMatrix.needsUpdate = true; }); this.buoys.instanceMatrix.needsUpdate = true;
  }
  /** Bateau touché par la coque du joueur, s'il y en a un. */
  hit(x: number, z: number) { for (const b of this.list) if (Math.abs(b.x - x) < 12 && Math.abs(b.z - z) < 12 && Math.hypot(b.x - x, b.z - z) < b.r + 1.9) return b; return null; }
}
