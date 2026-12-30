import * as THREE from 'three';
import { rng } from '../sim/math.ts';
import type { Terrain } from '../sim/world.ts';
import { BRUIT } from './bruit.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import type { Sky } from './sky.ts';

const CELL = 96, PAS = 5.6, REACH = 470, NEAR = 130, TUILE = 256, hash = (a: number, b: number, c: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Rameaux dessinés au chargement : chêne, pin, ajonc, hortensia. r : lumière de la feuille, g : fleur. */
function rameaux() {
  const c = new OffscreenCanvas(TUILE * 4, TUILE), x = c.getContext('2d', { willReadFrequently: true })!, r = rng(3), H = TUILE / 2, teinte = (v: number, f = 0) => `rgb(${Math.round(v * 255)},${Math.round(f * 255)},0)`;
  const feuille = (X: number, Y: number, a: number, l: number, w: number, col: string) => { x.save(); x.translate(X, Y); x.rotate(a); x.fillStyle = col; x.beginPath(); x.ellipse(l / 2, 0, l / 2, w, 0, 0, 7); x.fill(); x.restore(); };
  for (let k = 0; k < 4; k++) { const cx = k * TUILE + H; x.save(); x.beginPath(); x.rect(k * TUILE + 3, 3, TUILE - 6, TUILE - 6); x.clip();
    if (k === 0) for (let i = 0; i < 250; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * H * 0.86 * (0.78 + 0.22 * Math.sin(a * 5 + 1)); feuille(cx + Math.cos(a) * d, H + Math.sin(a) * d, a + (r() - 0.5) * 2, 15 + r() * 12, 4.5 + r() * 3, teinte(0.25 + 0.75 * (i / 250) * (0.6 + 0.4 * r()))); }
    if (k === 1) for (let i = 0; i < 40; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * H * 0.72, X = cx + Math.cos(a) * d, Y = H + Math.sin(a) * d, v = 0.3 + 0.7 * i / 40; x.lineWidth = 2.2; for (let q = 0; q < 20; q++) { const e = r() * 6.283, l = 14 + r() * 15; x.strokeStyle = teinte(v * (0.7 + 0.3 * r())); x.beginPath(); x.moveTo(X, Y); x.lineTo(X + Math.cos(e) * l, Y + Math.sin(e) * l * 0.8); x.stroke(); } }
    if (k === 2) { for (let i = 0; i < 70; i++) { const a = -Math.PI / 2 + (r() - 0.5) * 2.3, l = H * (0.7 + r() * 0.95), X = cx + (r() - 0.5) * H * 1.1; for (let q = 0; q < 16; q++) { const t = q / 16; feuille(X + Math.cos(a) * l * t, TUILE - 6 + Math.sin(a) * l * t, a + (q % 2 ? 0.8 : -0.8), 12 * (1.15 - t), 2.2, teinte(0.25 + 0.6 * t * (0.6 + 0.4 * r()))); if (t > 0.45 && r() < 0.42) { x.fillStyle = teinte(0.7 + 0.3 * r(), 1); x.beginPath(); x.arc(X + Math.cos(a) * l * t + (r() - 0.5) * 9, TUILE - 6 + Math.sin(a) * l * t, 3 + r() * 2.2, 0, 7); x.fill(); } } } }
    if (k === 3) { for (let i = 0; i < 130; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * H * 0.82; feuille(cx + Math.cos(a) * d, H + Math.sin(a) * d, r() * 6.3, 26 + r() * 14, 9 + r() * 4, teinte(0.22 + 0.55 * r())); } for (let i = 0; i < 11; i++) { const a = i * 2.4, d = Math.sqrt((i + 0.4) / 11) * H * 0.72, X = cx + Math.cos(a) * d, Y = H + Math.sin(a) * d, R = 19 + r() * 9; for (let q = 0; q < 75; q++) { const e = r() * 6.283, s = Math.sqrt(r()) * R; x.fillStyle = teinte(0.45 + 0.55 * (1 - (Y + Math.sin(e) * s - (Y - R)) / (2 * R)) * (0.7 + 0.3 * r()), 1); x.beginPath(); x.arc(X + Math.cos(e) * s, Y + Math.sin(e) * s, 3.4, 0, 7); x.fill(); } } }
    x.restore(); }
  const d = x.getImageData(0, 0, TUILE * 4, TUILE), u = new Uint8Array(d.data.buffer); for (let i = 0; i < u.length; i += 4) if (u[i + 3] < 8) { u[i] = 110; u[i + 1] = 0; } const t = new THREE.DataTexture(u, TUILE * 4, TUILE, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
type Port = 'chene' | 'pin' | 'touffe';
/** Un arbre en cartes de feuillage, normales prises sur le volume pour un modelé doux ; tronc en plus quand `tronc`. */
function plante(port: Port, tuile: number, cartes: number, taille: number, tronc: boolean, seed: number) {
  const r = rng(seed), P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), nappes = [[0, 0.72, 0, 0.62], [0.5, 0.42, 0.15, 0.5], [-0.42, 0.34, -0.3, 0.52], [0.1, 0.12, -0.55, 0.42], [-0.2, 0.5, 0.45, 0.45]];
  for (let k = 0; k < cartes; k++) {
    let x, y, z, s = taille * (0.75 + 0.5 * r()); const a = k * 2.39996 + r() * 0.5;
    if (port === 'pin') { const [nx, ny, nz, nr] = nappes[k % 5], d = Math.sqrt(r()) * nr; x = nx + Math.cos(a) * d; z = nz + Math.sin(a) * d; y = ny + 0.17 * (1 - (d / nr) ** 2) + (r() - 0.5) * 0.08; e.set(-1.05 + (r() - 0.5) * 0.9, a, (r() - 0.5) * 0.6); }
    else { const t = (k + 0.5) / cartes, h = port === 'touffe' ? t * 0.75 : 1 - 1.72 * t, d = Math.sqrt(Math.max(0.05, 1 - h * h)) * (0.62 + 0.24 * r()) * (1 + 0.16 * Math.sin(a * 3 + h * 4)); x = Math.cos(a) * d; z = Math.sin(a) * d; y = h * 0.86 + (r() - 0.5) * 0.1; e.set((r() - 0.5) * 1.1 - h * 0.7, Math.atan2(x, z) + (r() - 0.5) * 1.4, port === 'touffe' ? 0 : r() * 6.283); if (port === 'touffe') { s = taille; y = 0.42 + 0.12 * h; x *= 0.6; z *= 0.6; e.x *= 0.35; } }
    q.setFromEuler(e); const b = P.length / 3; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { v.set(i * s, j * s, 0).applyQuaternion(q); P.push(x + v.x, y + v.y, z + v.z); v.set(x + v.x * 0.5, port === 'pin' ? y * 0.4 + 0.75 : y + v.y * 0.5 + 0.25, z + v.z * 0.5).normalize(); N.push(v.x, v.y, v.z); U.push((tuile + 0.5 + i * 0.488) / 4, 0.5 - j * 0.488); } I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  if (tronc) { const T = port === 'pin' ? [[0, -1.3, 0, 0.085], [0.05, -0.4, 0.02, 0.066], [0, 0.65, 0, 0.034]] : [[0, -1.35, 0, 0.115], [0.03, -0.7, 0, 0.085], [0, 0.35, 0.02, 0.03]]; const b = P.length / 3; T.forEach(([x, y, z, w]) => { for (let i = 0; i < 6; i++) { const a = i * 1.0472; P.push(x + Math.cos(a) * w, y, z + Math.sin(a) * w); N.push(Math.cos(a), 0, Math.sin(a)); U.push(-1, i / 6); } }); for (let k = 0; k < 2; k++) for (let i = 0; i < 6; i++) { const j = (i + 1) % 6, A = b + k * 6 + i, B = b + k * 6 + j; I.push(A, A + 6, B, B, A + 6, B + 6); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
}
export interface Abords { /** 1 roche, 2 vert, 3 sable */ sol: (x: number, z: number) => number; /** hors des maisons */ libre: (x: number, z: number) => boolean; /** hortensias : x, y, z, rayon, teinte */ massifs: Float32Array }
/** Végétation autour du bateau : arbres d'après le couvert relevé au laser, lande du littoral et hortensias des façades. */
export class Woods {
  readonly group = new THREE.Group(); private cells = new Map<string, Float32Array>(); private bas = new Map<string, Float32Array>(); private meshes: THREE.InstancedMesh[] = []; private x = 1e9; private z = 1e9; private m = new THREE.Matrix4(); private mat!: THREE.ShaderMaterial; private tex!: THREE.DataTexture;
  constructor(private t: Terrain, sky: Sky, private light: boolean, private abords: Abords | null) {
    if (!t.trees) return; this.tex = rameaux();
    this.mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, glslVersion: THREE.GLSL3, uniforms: { ...sky.read, uT: { value: this.tex }, uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient } },
      vertexShader: `out vec3 vW, vN, vL; out vec2 vU; flat out float vI; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; vL = position; vU = uv; mat3 m = mat3(instanceMatrix); vN = normalize(m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])))); vI = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vW, vN, vL; in vec2 vU; flat in float vI; out vec4 o; uniform sampler2D uT; uniform vec3 uSunDir, uSunCol, uAmb; ${SKY_READ} ${AERIAL} ${HASH} ${BRUIT}
        void main(){ if (uMir > 0.5 && vW.y < 0.0) discard; vec3 n = normalize(vN), V = normalize(vW - cameraPosition), b; float alpha = 1.0, occ, thru = 0.0, k = floor(vU.x * 4.0);
          if (vU.x < -0.5) { b = mix(vec3(0.10, 0.082, 0.062), vec3(0.21, 0.175, 0.14), vnoise(vec2(vU.y * 40.0, vW.y * 2.0))); occ = 0.5; }
          else { vec2 px = fwidth(vU) * vec2(1024.0, 256.0); float lod = max(0.0, log2(max(px.x, px.y))); vec4 t = texture(uT, vU); float al = clamp((t.a * (1.0 + lod * 0.32) - 0.5) / max(fwidth(t.a), 0.08) + 0.5, 0.0, 1.0); if (al < 0.3) discard; alpha = al; float s = t.r, big = fbm(vL.xz * 1.9 + vL.y * 1.6 + vI * 9.0);
            vec3 a = vec3(0.026, 0.050, 0.013), c = vec3(0.150, 0.205, 0.048); if (k == 1.0) { a = vec3(0.016, 0.034, 0.018); c = vec3(0.090, 0.130, 0.055); } else if (k == 2.0) { a = vec3(0.030, 0.046, 0.016); c = vec3(0.120, 0.150, 0.050); }
            b = mix(a, c, s * 0.75 + 0.35 * (big - 0.4)); b = mix(b, b * vec3(1.35, 1.02, 0.62), step(0.70, vI) * 0.7); b *= 0.80 + 0.42 * fract(vI * 7.0);
            vec3 fl = k == 2.0 ? (vI < 0.62 ? vec3(0.78, 0.53, 0.035) : vec3(0.36, 0.13, 0.27)) : vI < 0.55 ? mix(vec3(0.17, 0.23, 0.62), vec3(0.33, 0.25, 0.62), fract(vI * 11.0)) : vI < 0.85 ? vec3(0.66, 0.22, 0.34) : vec3(0.70, 0.71, 0.66); b = mix(b, fl * (0.35 + 0.75 * s), t.g * (k == 2.0 ? 0.85 * step(fract(vI * 5.0), 0.72) : 1.0));
            occ = mix(0.36, 1.0, smoothstep(k > 1.5 ? -0.15 : -0.95, 0.75, vL.y + 0.25 * length(vL.xz))) * (0.55 + 0.45 * s) * (0.72 + 0.5 * big); thru = pow(max(dot(V, uSunDir), 0.0), 3.0) * 0.55 * s; }
          vec2 rl = relief(vW.xz); occ *= mix(0.62, 1.0, rl.y); float nl = max(dot(n, uSunDir) * 0.8 + 0.2, 0.0) * rl.x;
          vec3 c = b * (uAmb * (0.6 + 0.4 * n.y) * 1.2 * occ + uSunCol * nl * 1.45 * occ + uSunCol * vec3(0.95, 1.1, 0.35) * thru * rl.x * occ); o = vec4(aerial(c, vW, cameraPosition), alpha); }` }); this.mat.alphaToCoverage = true;
    const G: [THREE.BufferGeometry, number][] = [[plante('chene', 0, light ? 34 : 72, light ? 0.46 : 0.36, true, 5), light ? 120 : 330], [plante('pin', 1, light ? 30 : 60, light ? 0.40 : 0.32, true, 8), light ? 40 : 130], [plante('chene', 0, light ? 9 : 15, light ? 0.72 : 0.62, false, 11), light ? 900 : 2300], [plante('touffe', 2, light ? 4 : 7, 0.62, false, 13), light ? 250 : 900], [plante('touffe', 3, light ? 4 : 7, 0.6, false, 17), light ? 60 : 240]];
    for (const [g, n] of G) { const m = new THREE.InstancedMesh(g, this.mat, n); m.count = 0; m.frustumCulled = false; m.renderOrder = 1; this.meshes.push(m); this.group.add(m); }
  }
  /** Arbres d'une case : x, z, pied, hauteur, rayon, pin. */
  private cell(i: number, j: number) {
    const k = `${i},${j}`, c = this.cells.get(k); if (c) return c; const T = this.t, W = T.trees!, n = T.info.n, H = T.info.size / 2, at = (x: number, z: number) => { const a = Math.round((x + H) / T.step), b = Math.round((z + H) / T.step); return a < 0 || b < 0 || a >= n || b >= n ? 0 : W[b * n + a]; }, out: number[] = [];
    for (let a = 0; a < CELL; a += PAS) for (let b = 0; b < CELL; b += PAS) { const x = i * CELL + a + hash(i, a, b) * PAS, z = j * CELL + b + hash(j, b, a) * PAS, h = at(x, z); if (h < 3) continue; let edge = false; for (let e = 0; e < 8 && !edge; e++) edge = at(x + Math.cos(e * 0.785) * 10, z + Math.sin(e * 0.785) * 10) < h * 0.35; if (!edge && hash(a, b, i + j) > 0.34) continue; const y = T.at(x, z); if (y < 0.15) continue;
      const pin = h > 7 && hash(x, z, 4) < (z > -400 ? 0.42 : 0.10) ? 1 : 0; out.push(x, z, y, h, Math.min(5.4, 1.7 + h * 0.23) * (0.8 + 0.45 * hash(b, i, a)), pin); }
    const f = Float32Array.from(out); this.cells.set(k, f); return f;
  }
  /** Lande d'une case, ajoncs et bruyères entre la roche et les jardins : x, y, z, rayon. */
  private lande(i: number, j: number) {
    const k = `${i},${j}`, c = this.bas.get(k); if (c) return c; const T = this.t, A = this.abords!, W = T.trees!, n = T.info.n, H = T.info.size / 2, out: number[] = [], P = 3.3;
    for (let a = 0; a < CELL; a += P) for (let b = 0; b < CELL; b += P) { const x = i * CELL + a + hash(i, a, b + 5) * P, z = j * CELL + b + hash(j, b, a + 5) * P, y = T.at(x, z); if (y < 2.8 || y > 24) continue; const g = Math.round((x + H) / T.step), l = Math.round((z + H) / T.step); if (g < 0 || l < 0 || g >= n || l >= n || W[l * n + g] > 2 || A.sol(x, z) === 3) continue;
      const amas = 0.5 + 0.5 * Math.sin(x * 0.053 + 2 + Math.sin(z * 0.031) * 2) * Math.sin(z * 0.061); if (hash(x, z, 9) > amas * amas * 1.25 + 0.05) continue; let mer = false; for (let e = 0; e < 8 && !mer; e++) mer = T.at(x + Math.cos(e * 0.785) * 42, z + Math.sin(e * 0.785) * 42) < 0; if (!mer || !A.libre(x, z)) continue; out.push(x, y, z, 0.6 + 1.3 * hash(z, x, 2) * amas); }
    const f = Float32Array.from(out); this.bas.set(k, f); return f;
  }
  update(x: number, z: number, force = false) {
    if (!this.t.trees || (!force && Math.hypot(x - this.x, z - this.z) < 14)) return; this.x = x; this.z = z; const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), n = [0, 0, 0, 0, 0], all: [number, Float32Array, number][] = [], bas: [number, Float32Array, number][] = []; let R = Math.ceil(REACH / CELL);
    const pose = (k: number, X: number, y: number, Z: number, r: number, v: number) => { const a = hash(X, Z, 3) * 6.283, co = Math.cos(a) * r, si = Math.sin(a) * r; this.m.set(co, 0, si, X, 0, v, 0, y, -si, 0, co, Z, 0, 0, 0, 1); this.meshes[k].setMatrixAt(n[k]++, this.m); }, plein = (k: number) => n[k] >= this.meshes[k].instanceMatrix.count;
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) { const c = this.cell(i, j); for (let q = 0; q < c.length; q += 6) { const d = Math.hypot(c[q] - x, c[q + 1] - z); if (d < REACH) all.push([d, c, q]); } } all.sort((a, b) => a[0] - b[0]);
    for (const [d, c, q] of all) { const pin = c[q + 5]; let k = d < (pin ? REACH : NEAR) ? pin : 2; if (plein(k)) k = 2; if (plein(k)) break; const h = c[q + 3]; const bas = h < 5 ? 0.42 : k === 1 ? 0.56 : 0.60; pose(k, c[q], c[q + 2] + h * bas, c[q + 1], c[q + 4] * Math.min(1, (REACH - d) / 60 + 0.25), h * (h < 5 ? 0.58 : k === 1 ? 0.44 : 0.46)); }
    if (this.abords) { const L = this.light ? 150 : 260, M = this.abords.massifs; R = Math.ceil(L / CELL); for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) { const c = this.lande(i, j); for (let q = 0; q < c.length; q += 4) { const d = Math.hypot(c[q] - x, c[q + 2] - z); if (d < L) bas.push([d, c, q]); } } bas.sort((a, b) => a[0] - b[0]);
      for (const [d, c, q] of bas) { if (plein(3)) break; const r = c[q + 3] * Math.min(1, (L - d) / 40 + 0.1); pose(3, c[q], c[q + 1] - 0.08, c[q + 2], r, r * 0.85); } for (let q = 0; q < M.length && !plein(4); q += 5) if (Math.abs(M[q] - x) < L && Math.abs(M[q + 2] - z) < L) pose(4, M[q], M[q + 1] - 0.05, M[q + 2], M[q + 3], M[q + 3]); }
    this.meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; }); if (this.cells.size > 400) this.cells.clear(); if (this.bas.size > 200) this.bas.clear();
  }
  /** Ce qui ne compte pas dans les reflets. */ get menu() { return this.meshes.slice(3); }
  dispose() { for (const m of this.meshes) { m.geometry.dispose(); m.dispose(); } this.mat?.dispose(); this.tex?.dispose(); }
}
