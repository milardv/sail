import * as THREE from 'three';
import { rng } from '../sim/math.ts';
import type { Terrain } from '../sim/world.ts';
import { FLOTTILLE, flottilleMaterial } from './flottille.ts';

const TEINTES = ['#e9e6dc', '#e9e6dc', '#f2f0ea', '#14304a', '#7c1f1b', '#1f4b3a', '#2d6f92', '#d8b23a'], RAYON = [4.3, 3.1, 3.9, 2.8, 3.3], FIN = [16, 8, 10, 10, 6], PRES = 120;
interface Boat { x: number; z: number; r: number; p: number; k: number; i: number; c: THREE.Color }

/** Bateaux au mouillage de l'Aven, sur leurs corps-morts, étrave au vent. */
export class Moored {
  readonly group = new THREE.Group(); readonly list: Boat[] = []; private meshes: THREE.InstancedMesh[] = []; /** les plus proches, en détail */ private fins: THREE.InstancedMesh[] = []; private nul = new THREE.Matrix4().makeScale(0, 0, 0); private buoys: THREE.InstancedMesh; private o = new THREE.Object3D(); private turn = 0;
  constructor(t: Terrain, spots: { x: number; z: number; r: number; n: number }[]) {
    const r = rng(23), R = t.info.route ?? [], clear = (x: number, z: number) => { let d = 1e9; for (let i = 1; i < R.length; i++) { const [ax, az] = R[i - 1], [bx, bz] = R[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - dx * k, z - az - dz * k)); } return d; };
    for (const s of spots) for (let i = 0, n = 0; i < s.n * 60 && n < s.n; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * s.r, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d, h = t.depth(x, z); if (h < 1.5 || h > 9 || clear(x, z) < 21 || this.list.some(b => Math.hypot(b.x - x, b.z - z) < 14)) continue; const q = r(), k = h < 2.2 ? (q < 0.55 ? 3 : q < 0.8 ? 1 : 4) : q < 0.46 ? 0 : q < 0.62 ? 1 : q < 0.78 ? 2 : q < 0.95 ? 3 : 4; this.list.push({ x, z, r: RAYON[k], p: r() * 6.283, k, i: 0, c: new THREE.Color() }); n++; }
    const mat = flottilleMaterial(), col = new THREE.Color();
    FLOTTILLE.forEach((make, k) => { const B = this.list.filter(b => b.k === k), m = new THREE.InstancedMesh(make(false), mat, Math.max(1, B.length)), f = new THREE.InstancedMesh(make(true), mat, FIN[k]); m.count = B.length; f.count = 0; B.forEach((b, i) => { b.i = i; m.setColorAt(i, b.c.set(TEINTES[(r() * TEINTES.length) | 0])); }); for (let i = 0; i < FIN[k]; i++) f.setColorAt(i, col); m.frustumCulled = f.frustumCulled = false; f.castShadow = false; this.meshes.push(m); this.fins.push(f); this.group.add(m, f); });
    const bg = new THREE.SphereGeometry(0.32, 18, 12).scale(1, 0.88, 1); this.buoys = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ color: 0xe04a12, roughness: 0.55 }), Math.max(1, this.list.length)); this.buoys.count = this.list.length; this.buoys.frustumCulled = false; this.group.add(this.buoys); this.group.visible = this.list.length > 0;
  }
  /** Évite au vent en se dandinant ; la houle n'est calculée que pour les plus proches. */
  update(t: number, wind: (x: number, z: number) => number, sea: (x: number, z: number) => number, cx: number, cz: number) {
    if (!this.list.length) return; const all = this.turn++ % 45 === 0, o = this.o; let i = 0, moved = all; const near: boolean[] = [], fin = [0, 0, 0, 0, 0]; if (all) { const n = [0, 0, 0, 0, 0]; for (const b of this.list) { b.i = Math.hypot(b.x - cx, b.z - cz) < 1700 ? n[b.k]++ : -1; if (b.i >= 0) this.meshes[b.k].setColorAt(b.i, b.c); } this.meshes.forEach((m, k) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceColor!.needsUpdate = true; }); }
    for (const b of this.list) { const d = Math.hypot(b.x - cx, b.z - cz), j = i++; if (!(d < 380 || all)) continue; moved = true; near[b.k] = true; const h = d < 260 ? sea(b.x, b.z) : 0, a = -wind(b.x, b.z) + 0.16 * Math.sin(t * 0.11 + b.p); o.position.set(b.x + Math.sin(-a) * -b.r, h, b.z + Math.cos(a) * b.r); o.rotation.set(Math.sin(t * 0.9 + b.p) * 0.012, a, Math.sin(t * 1.25 + b.p * 2) * 0.03, 'YXZ'); o.updateMatrix(); const F = this.fins[b.k], pres = d < PRES && fin[b.k] < FIN[b.k]; if (pres) { F.setColorAt(fin[b.k], b.c); F.setMatrixAt(fin[b.k]++, o.matrix); } if (b.i >= 0) this.meshes[b.k].setMatrixAt(b.i, pres ? this.nul : o.matrix); o.position.set(b.x + Math.sin(a) * 1.1, h + 0.08, b.z + Math.cos(a) * -1.1); o.rotation.set(0, 0, 0); o.updateMatrix(); this.buoys.setMatrixAt(j, o.matrix); }
    this.fins.forEach((f, k) => { f.count = fin[k]; f.visible = fin[k] > 0; f.instanceMatrix.needsUpdate = true; f.instanceColor!.needsUpdate = true; }); if (!moved) return; this.meshes.forEach((m, k) => { if (all || near[k]) m.instanceMatrix.needsUpdate = true; }); this.buoys.instanceMatrix.needsUpdate = true;
  }
  /** Bateau touché par la coque du joueur, s'il y en a un. */
  hit(x: number, z: number) { for (const b of this.list) if (Math.abs(b.x - x) < 12 && Math.abs(b.z - z) < 12 && Math.hypot(b.x - x, b.z - z) < b.r + 1.9) return b; return null; }
}
