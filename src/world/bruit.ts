import * as THREE from 'three';
import { rng } from '../sim/math.ts';

const N = 256, P = 32;
/** Bruits de `HASH` calculés une fois pour toutes, répétés tous les 32 pas : r fbm, g vnoise. */
export function bruit() {
  const r = rng(77), O = [0, 1, 2, 3].map(k => { const n = P << k; return Float32Array.from({ length: n * n }, () => r()); }), d = new Uint8Array(N * N * 4), s = (t: number) => t * t * (3 - 2 * t);
  const v = (k: number, x: number, y: number) => { const n = P << k, a = O[k], i = Math.floor(x), j = Math.floor(y), u = s(x - i), w = s(y - j), i0 = i % n, i1 = (i + 1) % n, j0 = (j % n) * n, j1 = ((j + 1) % n) * n; return (a[j0 + i0] * (1 - u) + a[j0 + i1] * u) * (1 - w) + (a[j1 + i0] * (1 - u) + a[j1 + i1] * u) * w; };
  for (let j = 0, q = 0; j < N; j++) for (let i = 0; i < N; i++, q += 4) { const x = (i + 0.5) / N * P, y = (j + 0.5) / N * P, a = v(0, x, y); d[q] = 255 * (0.5 * a + 0.25 * v(1, x * 2, y * 2) + 0.125 * v(2, x * 4, y * 4) + 0.0625 * v(3, x * 8, y * 8)); d[q + 1] = 255 * v(0, y, P - x); d[q + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
/** À placer après `HASH` : les mêmes noms, lus dans la texture. */
export const BRUIT = /* glsl */`uniform sampler2D uBruit;
#define fbm(p) texture(uBruit, (p) * 0.03125).r
#define vnoise(p) texture(uBruit, (p) * 0.03125).g
`;
