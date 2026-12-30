import * as THREE from 'three';
import type { Terrain } from '../sim/world.ts';
import { ESTRAN } from './estran.ts';
import { BRUIT } from './bruit.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import type { Sky } from './sky.ts';

const CELL = 64, PAS = 2.9, REACH = 380, NEAR = 95, hash = (a: number, b: number, c: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Bloc de granit : plans de diaclase usés par la mer, arêtes arrondies. */
function bloc(seed: number, detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), N: [THREE.Vector3, number][] = [], h = (i: number) => hash(seed, i, 1);
  for (let i = 0; i < 6; i++) { const d = new THREE.Vector3(+(i < 2), +(i > 1 && i < 4), +(i > 3)).multiplyScalar(i % 2 ? 1 : -1); d.x += (h(i) - 0.5) * 0.55; d.y += (h(i + 9) - 0.5) * 0.45; d.z += (h(i + 19) - 0.5) * 0.55; N.push([d.normalize(), 0.62 + 0.24 * h(i + 29)]); }
  for (let i = 0; i < 4; i++) { const a = h(i + 40) * 6.283, y = h(i + 50) * 1.4 - 0.4; N.push([new THREE.Vector3(Math.cos(a), y, Math.sin(a)).normalize(), 0.78 + 0.16 * h(i + 60)]); }
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); let s = 0; for (const [n, d] of N) { const c = v.dot(n) / d; if (c > 0) s += c ** 24; } const r = s ** (-1 / 24) * (1 + 0.035 * Math.sin(v.x * 9 + seed) * Math.sin(v.y * 11) + 0.03 * Math.sin(v.z * 17 + v.x * 7)); p.setXYZ(i, v.x * r, v.y * r, v.z * r); }
  // sommets partagés : arêtes lisses
  const key = new Map<string, number>(), idx: number[] = [], P: number[] = []; for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`; let j = key.get(k); if (j === undefined) { key.set(k, j = P.length / 3); P.push(p.getX(i), p.getY(i), p.getZ(i)); } idx.push(j); }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setIndex(idx); q.computeVertexNormals(); g.dispose(); return q;
}
/** Chaos de granit le long du rivage, posés autour du bateau là où la photo aérienne montre de la roche. */
export class Rocks {
  readonly group = new THREE.Group(); private cells = new Map<string, Float32Array>(); private meshes: THREE.InstancedMesh[] = []; private x = 1e9; private z = 1e9; private m = new THREE.Matrix4(); private e = new THREE.Euler(); private q = new THREE.Quaternion(); private mat: THREE.ShaderMaterial;
  constructor(private t: Terrain, sky: Sky, roc: THREE.Texture, private roche: (x: number, z: number) => number, private light: boolean) {
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...sky.read, uRoc: { value: roc }, uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient } },
      vertexShader: `out vec3 vW, vN, vL; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; vL = mat3(instanceMatrix) * position; mat3 m = mat3(instanceMatrix); vN = normalize(m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])))); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vW, vN, vL; out vec4 o; uniform sampler2D uRoc; uniform vec3 uSunDir, uSunCol, uAmb; ${SKY_READ} ${AERIAL} ${HASH} ${BRUIT} ${ESTRAN}
        void main(){ if (uMir > 0.5 && vW.y < 0.0) discard; vec3 n = normalize(vN), n0 = n, V = normalize(cameraPosition - vW); float dist = distance(vW, cameraPosition), near = smoothstep(260.0, 60.0, dist); vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z; vec3 bump = vec3(0.0); float cav = 0.0;
          for (int i = 0; i < 2; i++) { float s = i == 0 ? 0.13 : 0.46; vec4 a = texture(uRoc, vW.zy * s + 0.3), b = texture(uRoc, vW.xz * s), c = texture(uRoc, vW.xy * s + 0.7), m = a * w.x + b * w.y + c * w.z; bump -= (i == 0 ? 1.0 : 0.7 * near) * (vec3(0.0, a.g - 0.5, a.r - 0.5) * w.x + vec3(b.r - 0.5, 0.0, b.g - 0.5) * w.y + vec3(c.r - 0.5, c.g - 0.5, 0.0) * w.z) * 2.0; cav += (i == 0 ? 1.0 : 0.7) * (m.a - 0.5); }
          float mou; vec3 b = estran(vW, clamp(n.y * 0.8 + 0.4, 0.0, 1.0), cav, mou) * clamp(1.0 + cav * 1.1, 0.35, 1.5); n = normalize(n + bump * 0.85);
          vec2 rl = relief(vW.xz); float occ = mix(0.38, 1.0, smoothstep(-0.35, 0.75, vL.y)) * clamp(1.0 + cav * 0.8, 0.4, 1.2) * mix(0.6, 1.0, rl.y), nl = max(dot(n, uSunDir), 0.0) * rl.x * smoothstep(-0.1, 0.1, dot(n0, uSunDir));
          vec3 c = b * (uAmb * (0.58 + 0.42 * n.y) * 1.2 * occ + uSunCol * nl * 1.5 + uSunCol * vec3(1.0, 0.85, 0.62) * 0.07 * occ); vec3 r = reflect(-V, n); r.y = abs(r.y); float f = 0.03 + 0.6 * pow(1.0 - max(dot(V, n), 0.0), 5.0); c += mou * (skyLod(r, 3.5).rgb * f * occ + uSunCol * pow(max(dot(r, uSunDir), 0.0), 60.0) * 0.55 * rl.x);
          o = vec4(aerial(c, vW, cameraPosition), 1.0); }` });
    for (let k = 0; k < 3; k++) this.meshes.push(new THREE.InstancedMesh(bloc(k + 1, light ? 3 : 5), this.mat, light ? 90 : 190)); this.meshes.push(new THREE.InstancedMesh(bloc(5, 2), this.mat, light ? 700 : 1800)); for (const m of this.meshes) { m.count = 0; m.frustumCulled = false; m.renderOrder = 1; this.group.add(m); }
  }
  /** Blocs d'une case : x, y, z, taille. */
  private cell(i: number, j: number) {
    const k = `${i},${j}`, c = this.cells.get(k); if (c) return c; const T = this.t, out: number[] = [];
    for (let a = 0; a < CELL; a += PAS) for (let b = 0; b < CELL; b += PAS) { const x = i * CELL + a + hash(i, a, b + j) * PAS, z = j * CELL + b + hash(j, b, a + i) * PAS, y = T.at(x, z); if (y < -0.55 || y > 6.5) continue; const e = 5, s = Math.hypot(T.at(x + e, z) - T.at(x - e, z), T.at(x, z + e) - T.at(x, z - e)) / (2 * e), ria = z < -500; let p = this.roche(x, z) * (0.35 + Math.min(1, s * 2.2)); p *= y > 4 ? 0.45 : 1; if (ria) p *= s > 0.2 ? 0.5 : 0.12; const amas = 0.5 + 0.5 * Math.sin(x * 0.071 + 1.3) * Math.sin(z * 0.083 + x * 0.02); if (hash(x, z, 7) > p * (0.4 + 0.9 * amas)) continue;
      const q = hash(z, x, 3), r = (0.32 + 2.7 * q ** 4.5 + 0.7 * amas * q) * (ria ? 0.6 : 1); out.push(x, y, z, r); }
    const f = Float32Array.from(out); this.cells.set(k, f); return f;
  }
  update(x: number, z: number) {
    if (Math.hypot(x - this.x, z - this.z) < 12) return; this.x = x; this.z = z; const reach = this.light ? 260 : REACH, R = Math.ceil(reach / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), n = [0, 0, 0, 0], all: [number, Float32Array, number][] = [];
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) { const c = this.cell(i, j); for (let q = 0; q < c.length; q += 4) { const d = Math.hypot(c[q] - x, c[q + 2] - z); if (d < reach) all.push([d - c[q + 3] * 12, c, q]); } } all.sort((a, b) => a[0] - b[0]);
    // feuilletage orienté comme le massif
    for (const [d, c, q] of all) { const a = hash(c[q], c[q + 2], 5), r = c[q + 3] * Math.min(1, (reach - d) / 50 + 0.1); let k = d < NEAR ? (a * 3) | 0 : 3; if (n[k] >= this.meshes[k].instanceMatrix.count) { if (k === 3) break; k = 3; if (n[3] >= this.meshes[3].instanceMatrix.count) break; } this.place(c, q, r); this.meshes[k].setMatrixAt(n[k]++, this.m); }
    this.meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; }); if (this.cells.size > 500) this.cells.clear();
  }
  /** Ce qui ne compte pas dans les reflets. */ get menu() { return this.meshes.slice(3); }
  private v = new THREE.Vector3(); private s = new THREE.Vector3(); private essai = new THREE.Mesh(); private rayon = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  private place(c: Float32Array, q: number, r: number) { const a = hash(c[q], c[q + 2], 5), b = hash(c[q + 2], c[q], 6); this.e.set((b - 0.5) * 0.5, 0.6 + (a - 0.5) * 1.5 + (b > 0.7 ? 1.57 : 0), 0.20 + (a - 0.5) * 0.4); this.m.compose(this.v.set(c[q], c[q + 1] + r * (0.12 - 0.2 * b), c[q + 2]), this.q.setFromEuler(this.e), this.s.set(r * (1.15 + 0.75 * b), r * (0.48 + 0.42 * a * b), r * (0.8 + 0.4 * a))); }
  /** Hauteur exacte du dessus des blocs en un point, ou `sol` s'il n'y en a pas. */
  haut(x: number, z: number, sol: number) { const F = (v: number) => Math.floor(v / CELL); let y = sol; for (let j = F(z - 7); j <= F(z + 7); j++) for (let i = F(x - 7); i <= F(x + 7); i++) { const c = this.cell(i, j); for (let q = 0; q < c.length; q += 4) { if (Math.hypot(c[q] - x, c[q + 2] - z) > c[q + 3] * 2) continue; this.place(c, q, c[q + 3]); this.essai.geometry = this.meshes[(hash(c[q], c[q + 2], 5) * 3) | 0].geometry; this.essai.matrixWorld.copy(this.m); this.essai.material = this.dur; this.rayon.ray.origin.set(x, 60, z); const h = this.rayon.intersectObject(this.essai, false)[0]; if (h) y = Math.max(y, h.point.y); } } return y; }
  private dur = new THREE.MeshBasicMaterial();
  /** Sommets des blocs d'un carré : x, y, z, taille. */
  perchoirs(x: number, z: number, h: number) { const out: [number, number, number, number][] = [], F = (v: number) => Math.floor(v / CELL); for (let j = F(z - h); j <= F(z + h); j++) for (let i = F(x - h); i <= F(x + h); i++) { const c = this.cell(i, j); for (let q = 0; q < c.length; q += 4) { const X = c[q], Z = c[q + 2], r = c[q + 3]; if (r < 0.95 || Math.abs(X - x) > h || Math.abs(Z - z) > h) continue; const a = hash(X, Z, 5), b = hash(Z, X, 6); out.push([X, c[q + 1] + r * (0.12 - 0.2 * b) + r * (0.48 + 0.42 * a * b) * 0.74, Z, r]); } } return out; }
  dispose() { for (const m of this.meshes) { m.geometry.dispose(); m.dispose(); } this.mat.dispose(); }
}
