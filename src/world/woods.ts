import * as THREE from 'three';
import type { Terrain } from '../sim/world.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import type { Sky } from './sky.ts';

const CELL = 96, PAS = 5.6, REACH = 430, NEAR = 150, hash = (a: number, b: number, c: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Houppier : sphère bosselée, plus large que haute, tronc compris. */
function crown(detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.17 * Math.sin(v.x * 5.1 + 1) * Math.sin(v.y * 4.3 + 2) + 0.13 * Math.sin(v.z * 6.7 + v.x * 3.1); v.multiplyScalar(k); if (v.y < 0) v.y *= 0.8; p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); const n = g.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); } g.deleteAttribute('uv'); return g;
}
/** Arbres de lisière autour du bateau, posés d'après la hauteur du couvert relevée au laser. */
export class Woods {
  readonly group = new THREE.Group(); private cells = new Map<string, Float32Array>(); private meshes: THREE.InstancedMesh[]; private x = 1e9; private z = 1e9; private m = new THREE.Matrix4(); private mat: THREE.ShaderMaterial;
  constructor(private t: Terrain, sky: Sky, light: boolean) {
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...sky.read, uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient } },
      vertexShader: `out vec3 vW, vN, vL; out float vI; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; vL = position; vN = normalize(mat3(instanceMatrix) * normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))); vI = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vW, vN, vL; in float vI; out vec4 o; uniform vec3 uSunDir, uSunCol, uAmb; ${SKY_READ} ${AERIAL} ${HASH}
        void main(){ vec3 n = normalize(vN), V = normalize(cameraPosition - vW); float dist = distance(vW, cameraPosition), near = smoothstep(260.0, 40.0, dist); vec3 a = abs(n); vec2 q = a.y > max(a.x, a.z) ? vW.xz : a.x > a.z ? vW.zy : vW.xy;
          float big = fbm(q * 0.55 + vI * 9.0), leaf = fbm(q * 2.6 + vI * 31.0), rim = abs(dot(n, V)); if (rim < 0.42 * (1.0 - smoothstep(0.30, 0.62, leaf * 0.7 + big * 0.35)) + 0.05) discard;
          float gx = fbm(q * 1.5 + 7.0) - 0.47, gy = fbm(q * 1.5 + 23.0) - 0.47; n = normalize(n + (0.5 + 0.7 * near) * vec3(gx, 0.25 * leaf, gy) * 1.7);
          vec3 b = mix(vec3(0.028, 0.050, 0.014), vec3(0.135, 0.180, 0.045), smoothstep(0.22, 0.78, leaf * 0.65 + big * 0.42)); b = mix(b, b * vec3(1.25, 1.02, 0.7), step(0.72, vI) * 0.8); b *= 0.82 + 0.45 * fract(vI * 7.0);
          float occ = mix(0.34, 1.0, smoothstep(-0.9, 0.55, vL.y)) * (0.62 + 0.5 * smoothstep(0.25, 0.6, big)); if (uMir > 0.5 && vW.y < 0.0) discard; vec2 rl = relief(vW.xz); occ *= mix(0.6, 1.0, rl.y); float nl = max(dot(n, uSunDir) * 0.85 + 0.15, 0.0) * rl.x, thru = pow(max(dot(-V, uSunDir), 0.0), 3.0) * 0.5;
          vec3 c = b * (uAmb * (0.6 + 0.4 * n.y) * 1.2 * occ + uSunCol * nl * 1.5 * occ + uSunCol * vec3(0.9, 1.1, 0.35) * thru * rl.x * occ); o = vec4(aerial(c, vW, cameraPosition), 1.0); }` });
    this.meshes = [new THREE.InstancedMesh(crown(light ? 1 : 2), this.mat, light ? 260 : 520), new THREE.InstancedMesh(crown(1), this.mat, light ? 900 : 2200)]; for (const m of this.meshes) { m.count = 0; m.frustumCulled = false; m.renderOrder = 1; this.group.add(m); } this.group.visible = !!t.trees;
  }
  /** Arbres d'une case : x, z, pied, hauteur, rayon. */
  private cell(i: number, j: number) {
    const k = `${i},${j}`, c = this.cells.get(k); if (c) return c; const T = this.t, W = T.trees!, n = T.info.n, H = T.info.size / 2, at = (x: number, z: number) => { const a = Math.round((x + H) / T.step), b = Math.round((z + H) / T.step); return a < 0 || b < 0 || a >= n || b >= n ? 0 : W[b * n + a]; }, out: number[] = [];
    for (let a = 0; a < CELL; a += PAS) for (let b = 0; b < CELL; b += PAS) { const x = i * CELL + a + hash(i, a, b) * PAS, z = j * CELL + b + hash(j, b, a) * PAS, h = at(x, z); if (h < 3) continue; let edge = false; for (let e = 0; e < 8 && !edge; e++) edge = at(x + Math.cos(e * 0.785) * 10, z + Math.sin(e * 0.785) * 10) < h * 0.35; if (!edge && hash(a, b, i + j) > 0.22) continue; const y = T.at(x, z); if (y < 0.15) continue; out.push(x, z, y, h, Math.min(5.2, 1.7 + h * 0.21) * (0.8 + 0.45 * hash(b, i, a))); }
    const f = Float32Array.from(out); this.cells.set(k, f); return f;
  }
  update(x: number, z: number, force = false) {
    if (!this.t.trees || (!force && Math.hypot(x - this.x, z - this.z) < 14)) return; this.x = x; this.z = z; const R = Math.ceil(REACH / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), n = [0, 0], all: [number, Float32Array, number][] = [];
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) { const c = this.cell(i, j); for (let q = 0; q < c.length; q += 5) { const d = Math.hypot(c[q] - x, c[q + 1] - z); if (d < REACH) all.push([d, c, q]); } } all.sort((a, b) => a[0] - b[0]);
    for (const [d, c, q] of all) { let k = d < NEAR ? 0 : 1; if (n[k] >= this.meshes[k].instanceMatrix.count) { if (k) break; k = 1; } const h = c[q + 3], r = c[q + 4] * Math.min(1, (REACH - d) / 60 + 0.25), v = Math.max(h * 0.46, 1.6), a = hash(c[q], c[q + 1], 3) * 6.283, co = Math.cos(a) * r, si = Math.sin(a) * r; this.m.set(co, 0, si, c[q], 0, v, 0, c[q + 2] + h * 0.60, -si, 0, co, c[q + 1], 0, 0, 0, 1); this.meshes[k].setMatrixAt(n[k]++, this.m); }
    this.meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; }); if (this.cells.size > 400) this.cells.clear();
  }
  dispose() { for (const m of this.meshes) { m.geometry.dispose(); m.dispose(); } this.mat.dispose(); }
}
