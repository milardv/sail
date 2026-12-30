import * as THREE from 'three';
import { rng } from '../sim/math.ts';

/** Carte de normales tirée d'un relief calculé, répétable. */
function normalMap(w: number, h: number, f: (u: number, v: number) => number, k: number, loop = true) {
  const H = new Float32Array(w * h), d = new Uint8Array(w * h * 4); for (let j = 0, i = 0; j < h; j++) for (let q = 0; q < w; q++, i++) H[i] = f((q + 0.5) / w, (j + 0.5) / h);
  const at = (x: number, y: number) => loop ? H[((y + h) % h) * w + (x + w) % w] : H[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let j = 0, i = 0; j < h; j++) for (let q = 0; q < w; q++, i += 4) { const x = (at(q - 1, j) - at(q + 1, j)) * k, y = (at(q, j - 1) - at(q, j + 1)) * k, l = 1 / Math.sqrt(x * x + y * y + 1); d[i] = (x * l * 0.5 + 0.5) * 255; d[i + 1] = (y * l * 0.5 + 0.5) * 255; d[i + 2] = (l * 0.5 + 0.5) * 255; d[i + 3] = 255; }
  return data(d, w, h);
}
function data(d: Uint8Array, w: number, h: number) { const t = new THREE.DataTexture(d, w, h); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; }
const memo = new Map<string, unknown>(), once = <T>(k: string, f: () => T) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k) as T; };

/** Teck : lattes bombées, joints creux, fil du bois ; occlusion (r) et rugosité (g) dans la même image. */
export const teakMaps = () => once('teck', () => {
  const N = 512, r = rng(3), G = new Float32Array(N * 8).map(() => r()), veine = (u: number, v: number) => { const x = u * 256, i = Math.floor(x), a = G[(i * 13) % (N * 8)], b = G[(i * 13 + 13) % (N * 8)], q = x - i; return (a + (b - a) * q) * (0.75 + 0.25 * Math.sin(v * 6.2832 * (1 + (i % 3)) + a * 9)); };
  const joint = (u: number) => { const f = u * 8 % 1; return Math.min(1, Math.max(0, Math.min(f - 0.055, 1 - f) / 0.05)); };
  const normalMap_ = normalMap(N, N, (u, v) => { const f = u * 8 % 1, j = joint(u); return j * (0.9 + 0.10 * Math.sin(Math.PI * f)) + veine(u, v) * 0.16 * j; }, 1.5), orm = new Uint8Array(N * N * 4);
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i += 4) { const u = x / N, j = joint(u); orm[i] = 255 * (0.45 + 0.55 * j); orm[i + 1] = 255 * (j < 0.5 ? 0.42 : 0.66 + 0.3 * veine(u, y / N)); orm[i + 3] = 255; }
  const t = data(orm, N, N); return { normalMap: normalMap_, roughnessMap: t, aoMap: t, roughness: 1, normalScale: new THREE.Vector2(0.8, 0.8) };
});
/** Cordage : fuseaux de la tresse. */
export const ropeMaps = () => once('bout', () => ({ normalMap: normalMap(128, 128, (u, v) => { const y = Math.floor(v * 8), a = y % 2 ? 0.7 : -0.7, x = (u * 8 % 1 - 0.5) * 2, z = (v * 8 % 1 - 0.5) * 2, p = x * Math.cos(a) + z * Math.sin(a), q = z * Math.cos(a) - x * Math.sin(a); return Math.sqrt(Math.max(0, 1 - p * p * 0.8 - q * q * 1.7)); }, 3), normalScale: new THREE.Vector2(0.9, 0.9) }));
/** Voile : laizes gonflées entre les coutures, plis qui partent des renforts, lattes en relief. */
export const sailMaps = (role: 'main' | 'jib', cloths = 15, vertical = false, battens = role === 'main') => once(['voile', role, cloths, vertical, battens].join(), () => {
  const pli = (u: number, v: number, x: number, y: number, n: number, L: number) => { const du = u - x, dv = (v - y) * 2, d = Math.hypot(du, dv), a = Math.atan2(dv, du); return Math.exp(-d / L) * Math.min(1, d * 9) * (Math.sin(a * n + d * 3) + 0.6 * Math.sin(a * n * 1.9 + 2)); };
  return { normalMap: normalMap(384, 768, (u, v) => { const c = vertical ? u * cloths : v * cloths + 0.012 * cloths * Math.sin(Math.PI * u), f = c - Math.floor(c), s = Math.min(f, 1 - f), seam = Math.exp(-((s / 0.035) ** 2)); let h = 0.55 * Math.pow(Math.sin(Math.PI * f), 0.6) + 0.26 * seam + 0.60 * (pli(u, v, 1, 0, 17, 0.24) + pli(u, v, 0, 0, 15, 0.20) + pli(u, v, 0, 1, 13, 0.20)) + 0.10 * Math.exp(-u / 0.05) * Math.sin(v * 150);
    if (battens) for (const b of [0.24, 0.45, 0.66, 0.84]) h += 0.9 * Math.exp(-(((v - b) / 0.004) ** 2)) * Math.min(1, Math.max(0, (u - 0.42) * 12)); return h; }, 1.15, false), normalScale: new THREE.Vector2(0.95, 0.95) };
});

export const BUMP = /* glsl */`vec3 bosse(vec3 n, vec3 p, float h){ vec3 x = dFdx(p), y = dFdy(p), a = cross(y, n), b = cross(n, x); float d = dot(x, a); return normalize(abs(d) * n - sign(d) * (dFdx(h) * a + dFdy(h) * b)); }
float hg(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float ng(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hg(i), hg(i + vec3(1, 0, 0)), f.x), mix(hg(i + vec3(0, 1, 0)), hg(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hg(i + vec3(0, 0, 1)), hg(i + vec3(1, 0, 1)), f.x), mix(hg(i + vec3(0, 1, 1)), hg(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`;
/** Relief et rugosité de matière, en mètres, sans carte : `h` pour les bosses, `r` pour la rugosité, éteints dès que le grain passe sous le pixel. */
const GRAIN = {
  gel: 'float a = ng(vG * 9.0), k = smoothstep(0.02, 0.004, px); h = 0.0012 * a; vec2 q = fract(vG.xz * 62.0) - 0.5; float up = smoothstep(0.93, 0.965, vGn.y); h += 0.0007 * k * up * smoothstep(0.36, 0.2, length(q)) * GRIP; r = (ng(vG * vec3(3.0, 5.0, 2.2)) - 0.5) * 0.22 + 0.34 * GRIP * up;',
  bois: 'float k = smoothstep(0.012, 0.002, px), a = ng(vG * vec3(120.0, 120.0, 9.0)); h = 0.00035 * a * k + 0.0008 * ng(vG * 14.0); r = (a - 0.5) * 0.22 * k; diffuseColor.rgb *= 0.78 + 0.44 * mix(0.5, ng(vG * vec3(70.0, 70.0, 4.0)), smoothstep(0.03, 0.006, px)); { float l = dot(diffuseColor.rgb, vec3(0.35, 0.50, 0.15)); diffuseColor.rgb = mix(vec3(l) * vec3(1.18, 1.0, 0.72), diffuseColor.rgb, 0.68) * 0.86; }',
  tissu: 'float k = smoothstep(0.006, 0.0012, px); h = 0.00035 * k * (sin(vG.y * 2400.0) * sin((vG.x + vG.z) * 2400.0)) + 0.010 * ng(vG * vec3(16.0, 11.0, 16.0)) + 0.005 * ng(vG * 34.0); r = 0.1 * ng(vG * 20.0);',
  metal: 'float k = smoothstep(0.008, 0.001, px), a = ng(vG * vec3(340.0, 24.0, 340.0)); h = 0.00004 * a * k; r = (a - 0.5) * 0.16 * k + 0.14 * (ng(vG * 7.0) - 0.4);',
  peint: 'float a = ng(vG * 60.0); h = 0.0004 * a * smoothstep(0.02, 0.004, px) + 0.0010 * ng(vG * 8.0); r = (ng(vG * vec3(6.0, 9.0, 4.0)) - 0.5) * 0.24;',
};
export function grain<T extends THREE.MeshStandardMaterial>(m: T, kind: keyof typeof GRAIN, grip = 'step(0.0, -1.0)'): T {
  const had = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); m.customProgramCacheKey = () => kind + grip + key(); m.onBeforeCompile = (s, r) => { had.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG, vGn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = position; vGn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vG, vGn; ${BUMP}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nfloat gH = 0.0; { float h = 0.0, r = 0.0, px = length(fwidth(vG)); ${GRAIN[kind].replaceAll('GRIP', `(${grip})`)} gH = h; roughnessFactor = clamp(roughnessFactor + r, 0.04, 1.0); }`).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bosse(normal, -vViewPosition, gH);'); };
  return m;
}
/** Toile traversée par le soleil : diffusion à travers le tissu, plus vive quand on regarde vers la lumière. */
export const through = (k: number) => /* glsl */`#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ vec3 sL = directionalLights[0].direction; float back = max(dot(-normal, sL), 0.0), eye = max(dot(-geometryViewDir, sL), 0.0); vec3 toile = diffuseColor.rgb * mix(vec3(1.0), diffuseColor.rgb / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 0.05), 0.35) * smoothstep(0.0, 0.85, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))) * 1.12; reflectedLight.directDiffuse += toile * vec3(1.0, 0.90, 0.72) * directionalLights[0].color * (${k.toFixed(3)} * (0.25 + 0.75 * back) * step(0.001, back) * (0.85 + 1.5 * pow(eye, 5.0)) + 0.010); }
#endif`;
