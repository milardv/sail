import * as THREE from 'three';
import { clamp, DEG, ease, lerp, rng } from '../sim/math.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), NU = 14, NV = 20;
const PROF = Array.from({ length: NU + 1 }, (_, i) => { const u = i / NU; return 2.5 * Math.pow(u, 0.72) * Math.pow(1 - u, 1.02); }), LUFF = Array.from({ length: NU + 1 }, (_, i) => Math.exp(-i / NU * 7) * i / NU * 9);
export type SailRole = 'main' | 'jib' | 'spi' | 'fleche';
/** Découpe d'une voile : guindant de `tack` à `head` (hauteur, z), cordes en bas et en haut, montée du point d'écoute et du pic. */
export interface Cut { role: SailRole; tack: [number, number]; head: [number, number]; c0: number; c1: number; pow?: number; roach?: number; rise0?: number; rise1?: number; depth?: number; scale?: number }
export interface Trim { angle: number; aoa: number; luff: number; aws: number; ease: number; reef: number; furl: number; hoist: number; full: number }
/** Voile de n'importe quelle coupe, recalculée à chaque image : triangulaire, aurique, à livarde, à corne ou spi. */
export class Cloth {
  readonly mesh: THREE.Mesh; readonly clew = V(0, 0, 0); readonly head = V(0, 0, 0); readonly throat = V(0, 0, 0); private P: Float32Array; private uv: THREE.BufferAttribute; private belly = 0; private tmp = V(0, 0, 0);
  constructor(readonly cut: Cut, mat: THREE.Material) {
    const g = new THREE.BufferGeometry(), n = (NU + 1) * (NV + 1); this.P = new Float32Array(n * 3); this.uv = new THREE.BufferAttribute(new Float32Array(n * 2), 2); g.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('uv', this.uv);
    const idx: number[] = []; for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1; idx.push(a, b, c + 1, a, c + 1, c); } g.setIndex(idx); this.mesh = new THREE.Mesh(g, mat); this.mesh.castShadow = this.mesh.receiveShadow = true; const m = (cut.tack[0] + cut.head[0]) / 2; g.boundingSphere = new THREE.Sphere(V(0, m, cut.tack[1]), Math.abs(cut.head[0] - cut.tack[0]) + cut.c0);
  }
  /** Point de la voile : u du guindant à la chute, v du bas au haut. */
  point(u: number, v: number, o: THREE.Vector3) { const a = clamp(u, 0, 1) * NU, b = clamp(v, 0, 1) * NV, i = Math.min(NU - 1, a | 0), j = Math.min(NV - 1, b | 0), f = a - i, g = b - j, k = (q: number, w: number, m: number) => { const n = (w * (NU + 1) + q) * 3; this.tmp.set(this.P[n], this.P[n + 1], this.P[n + 2]); o.addScaledVector(this.tmp, m); }; o.set(0, 0, 0); k(i, j, (1 - f) * (1 - g)); k(i + 1, j, f * (1 - g)); k(i, j + 1, (1 - f) * g); k(i + 1, j + 1, f * g); return o; }
  update(dt: number, t: number, s: Trim) {
    const C = this.cut, spi = C.role === 'spi', head = C.role === 'jib' || spi, hoist = clamp(s.hoist, 0, 1), size = Math.abs(C.head[0] - C.tack[0]); if (!(this.mesh.visible = hoist > 0.05 && s.furl < 0.96)) return;
    const want = clamp(s.aoa / (9 * DEG), -1, 1) * (1 - s.luff * 0.75) * (spi ? 0.25 + 0.75 * s.full : 1); this.belly = ease(this.belly, want, spi ? 3 : 7, dt); const B = this.belly, P = this.P, W = this.uv.array as Float32Array;
    const depth = (C.depth ?? (head ? 0.125 : 0.105)) + (spi ? 0 : 0.05 * s.ease), twist = B * (spi ? 8 : C.role === 'jib' ? 6 + 15 * s.ease : (C.rise1 ? 9 : 5) + 13 * s.ease) * DEG, slow = 1 / Math.sqrt(Math.max(size / 10, 0.3)), f = (7 + s.aws * 0.75) * slow, loose = spi ? Math.max(s.luff, 0.8 * (1 - s.full)) : s.luff, amp = loose * clamp(s.aws / 9, 0.05, 1) * (spi ? 0.09 : head ? 0.07 : 0.055);
    const ref = head || C.role === 'fleche' ? 1 : s.reef, tall = ref * hoist, r0 = C.rise0 ?? 0, r1 = C.rise1 ?? 0, pw = C.pow ?? 1;
    for (let j = 0, k = 0; j <= NV; j++) {
      const v = j / NV, w = 1 - (1 - v) * ref; let ly = lerp(C.tack[0], C.tack[0] + (C.head[0] - C.tack[0]) * tall, v), lz = lerp(C.tack[1], C.tack[1] + (C.head[1] - C.tack[1]) * tall, v), lx = 0;
      let c = (C.c1 + (C.c0 - C.c1) * Math.pow(Math.max(1 - w, 0), pw)) + (C.roach ?? 0) * Math.sin(Math.PI * Math.min(w * 1.02, 1)); if (C.role === 'jib') c = Math.max(0, c - C.c0 * s.furl);
      if (spi) { c = C.c0 * Math.pow(Math.max(1 - v, 0), 0.55) * (0.72 + 0.62 * v) * (0.35 + 0.65 * hoist); const bow = Math.sin(Math.PI * v) * size * 0.10 * s.full; lz -= bow * 0.7; lx = B * bow * 0.9; }
      const rise = lerp(r0, r1, v), row = B * depth * c * (0.55 + 0.45 * Math.min(1, 3 * v + 0.35)) * (1 - 0.35 * v * (r1 ? 1 : 0)), pouch = B * s.luff * (1 - s.luff) * 1.6 * depth * c, a = s.angle + twist * v, sa = Math.sin(a), ca = Math.cos(a), shake = amp > 1e-4;
      for (let i = 0; i <= NU; i++, k++) {
        const u = i / NU; let off = row * PROF[i] - pouch * LUFF[i]; if (shake) off += amp * c * Math.pow(u, 0.8) * (Math.sin(7.5 * u - t * f + v * 4) + 0.5 * Math.sin(13 * u - t * f * 1.7 + v * 9));
        const drop = C.role === 'jib' ? -0.05 * C.c0 * u * (1 - v) + 0.10 * C.c0 * u * (1 - v) * (1 - v) - 0.035 * C.c0 * Math.sin(Math.PI * u) * Math.max(0, 1 - v * 6) : spi ? 0.16 * C.c0 * u * (1 - v) * (1 - v) : 0;
        P[k * 3] = lx + sa * c * u + ca * off; P[k * 3 + 1] = ly + rise * u + drop; P[k * 3 + 2] = lz + ca * c * u - sa * off; W[k * 2] = u; W[k * 2 + 1] = w;
      }
    }
    this.normals(); this.mesh.geometry.getAttribute('position').needsUpdate = this.uv.needsUpdate = true; this.clew.fromArray(P, NU * 3); this.throat.fromArray(P, NV * (NU + 1) * 3); this.head.fromArray(P, (NV * (NU + 1) + NU) * 3);
  }
  private normals() {
    const A = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, N = A.array as Float32Array, P = this.P, W = (NU + 1) * 3; for (let j = 0, k = 0; j <= NV; j++) for (let i = 0; i <= NU; i++, k += 3) {
      const a = i ? k - 3 : k, b = i < NU ? k + 3 : k, c = j ? k - W : k, d = j < NV ? k + W : k, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[c], vy = P[d + 1] - P[c + 1], vz = P[d + 2] - P[c + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z); if (l > 1e-9) { N[k] = x / l; N[k + 1] = y / l; N[k + 2] = z / l; } else if (j) N.copyWithin(k, k - W, k - W + 3);
    } A.needsUpdate = true;
  }
}

export type Look = 'ecole' | 'laser' | 'hobie' | 'tan' | 'creme' | 'course' | 'carbone' | 'spi';
const cache = new Map<string, THREE.Material>();
/** Toile de chaque bateau : laizes, renforts, bandes de ris et marques. */
export function clothMaterial(look: Look, role: SailRole, accent: string, text = '') {
  const key = [look, role, accent, text].join(); const had = cache.get(key); if (had) return had; const big = role === 'main' || role === 'spi', w = big ? 1024 : 512, h = w * 2, el = document.createElement('canvas'); el.width = w; el.height = h; const c = el.getContext('2d')!, r = rng(7), F = 'Bricolage Grotesque Variable, sans-serif'; c.scale(w / 1024, w / 1024);
  const base = { ecole: '#f5f2ea', laser: '#f6f4ee', hobie: '#f7f3e8', tan: '#8c3a22', creme: '#ece2c8', course: '#e9ecec', carbone: '#2b3034', spi: '#f6f3ea' }[look]; c.fillStyle = base; c.fillRect(0, 0, 1024, 2048);
  if (look === 'hobie') { const K = ['#e4322b', '#f2801f', '#f7c325', '#2f9e55', '#1f6fb8', '#5b3a94']; K.forEach((k, i) => { c.fillStyle = k; c.beginPath(); const y = 2048 - 1500 + i * 190; c.moveTo(0, y); c.lineTo(1024, y - 330); c.lineTo(1024, y - 330 + 192); c.lineTo(0, y + 192); c.fill(); }); }
  if (look === 'spi') { c.fillStyle = accent; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(0, 2048 - i * 560); c.lineTo(1024, 1760 - i * 560); c.lineTo(1024, 1480 - i * 560); c.lineTo(0, 1768 - i * 560); c.fill(); } c.fillStyle = '#17303d'; c.fillRect(0, 0, 1024, 210); }
  if (look === 'course' && role === 'main') { c.fillStyle = accent; c.beginPath(); c.moveTo(0, 0); c.lineTo(1024, 0); c.lineTo(1024, 520); c.lineTo(0, 860); c.fill(); c.fillStyle = '#17303d'; c.beginPath(); c.moveTo(0, 880); c.lineTo(1024, 540); c.lineTo(1024, 600); c.lineTo(0, 940); c.fill(); }
  if (look === 'carbone') { c.strokeStyle = 'rgba(190,200,205,.14)'; c.lineWidth = 3; for (let i = 0; i < 46; i++) { c.beginPath(); c.moveTo(1024, 2048); c.quadraticCurveTo(1024 - i * 30, 1300, 40 + i * 21, 0); c.stroke(); c.beginPath(); c.moveTo(0, 2048); c.quadraticCurveTo(i * 26, 1200, 30 + i * 16, 0); c.stroke(); } if (role === 'main') { c.fillStyle = accent; c.fillRect(0, 0, 1024, 430); c.fillStyle = '#f4f1e8'; c.fillRect(0, 430, 1024, 26); } }
  const cloths = look === 'creme' || look === 'tan' ? 22 : 15, dark = look === 'tan' ? '45,14,8' : look === 'carbone' ? '0,0,0' : '110,102,84', vertical = look === 'tan' || look === 'creme';
  for (let i = 0; i < cloths; i++) { const d = (vertical ? 1024 : 2048) / cloths, p = i * d; c.fillStyle = `rgba(${r() < .5 ? '255,250,240' : dark},${0.03 + r() * 0.08})`; vertical ? c.fillRect(p, 0, d, 2048) : c.fillRect(0, p, 1024, d); c.strokeStyle = `rgba(${dark},.38)`; c.lineWidth = 3; c.beginPath(); if (vertical) { c.moveTo(p, 0); c.lineTo(p + 6, 2048); } else { c.moveTo(0, p); c.quadraticCurveTo(512, p + 20, 1024, p - 14); } c.stroke(); }
  for (const [x, y] of [[0, 2048], [1024, 2048], [0, 0], [1024, 0]]) for (let k = 4; k > 0; k--) { c.fillStyle = `rgba(${dark},.10)`; c.beginPath(); c.arc(x, y, k * 48, 0, 7); c.fill(); }
  if (role === 'main' && !['laser', 'ecole', 'hobie'].includes(look)) for (const v of [0.2, 0.37]) { const y = 2048 * (1 - v); c.fillStyle = `rgba(${dark},.28)`; c.fillRect(0, y - 14, 1024, 28); if (vertical) { c.strokeStyle = 'rgba(235,225,200,.8)'; c.lineWidth = 7; for (let i = 1; i < 15; i++) { c.beginPath(); c.moveTo(i * 68, y - 34); c.lineTo(i * 68 + 5, y + 48); c.stroke(); } } }
  if (role === 'main' && !vertical) for (const v of [0.24, 0.45, 0.66, 0.84]) { c.fillStyle = `rgba(${dark},.22)`; c.fillRect(vertical ? 0 : 1024 - (look === 'laser' ? 330 : 1024), 2048 * (1 - v) - 9, 1024, 18); }
  c.fillStyle = look === 'carbone' ? '#f4f1e8' : look === 'laser' ? '#b3261c' : '#17303d'; c.textAlign = 'center';
  if (look === 'laser') { c.save(); c.translate(440, 760); c.fillStyle = '#d6281d'; for (let i = 0; i < 12; i++) { c.rotate(Math.PI / 6); c.beginPath(); c.moveTo(-13, -44); c.lineTo(0, -190); c.lineTo(13, -44); c.fill(); } c.restore(); c.font = `800 118px ${F}`; c.fillText('214 607', 470, 1230); }
  if (look === 'ecole' && role === 'main') { c.lineWidth = 34; c.strokeStyle = '#17303d'; c.beginPath(); c.moveTo(370, 560); c.lineTo(370, 900); c.stroke(); c.beginPath(); c.ellipse(600, 730, 130, 150, 0, 0, 7); c.stroke(); c.font = `800 160px ${F}`; c.fillText('FRA 23', 500, 1230); }
  if (look === 'hobie' && role === 'main') { c.font = `800 200px ${F}`; c.fillText('16', 500, 420); }
  if (text && role === 'main') { c.font = `800 ${look === 'tan' ? 150 : 190}px ${F}`; if (look === 'tan') c.fillStyle = '#f0e4c8'; c.fillText(text, 480, look === 'tan' ? 900 : 1180); }
  const tex = new THREE.CanvasTexture(el); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const glow = look === 'carbone' ? 0.05 : look === 'tan' ? 0.12 : look === 'spi' ? 0.30 : 0.17;
  /** bande des numéros, retournée au verso pour se lire des deux bords */ const flip = role !== 'main' ? null : look === 'ecole' ? [0.37, 0.75, 0.488] : look === 'laser' ? [0.385, 0.47, 0.459] : look === 'hobie' ? [0.78, 0.9, 0.488] : text ? look === 'tan' ? [0.545, 0.645, 0.469] : [0.41, 0.53, 0.469] : null;
  const m = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: look === 'carbone' ? 0.5 : 0.8, envMapIntensity: 1.3 }); m.customProgramCacheKey = () => 'toile' + glow + (flip ?? ''); m.onBeforeCompile = s => { if (flip) s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `vec2 nu = vMapUv; if (!gl_FrontFacing && nu.y > ${flip[0].toFixed(3)} && nu.y < ${flip[1].toFixed(3)} && abs(nu.x - ${flip[2].toFixed(3)}) < 0.39) nu.x = ${(flip[2] * 2).toFixed(3)} - nu.x; diffuseColor *= textureGrad(map, nu, dFdx(vMapUv), dFdy(vMapUv));`); s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.93, 0.80) * directionalLights[0].color * (${glow} * max(dot(-normal, directionalLights[0].direction), 0.0) + 0.012);\n#endif`); }; cache.set(key, m); return m;
}
