import * as THREE from 'three';
import { draw, pass } from './pass.ts';

/** Motif d'écume répétable, calculé une fois. r : ordre dans lequel la mousse se déchire, g : bulles, b : bruit doux, a : caustiques. */
export function foamTexture(r: THREE.WebGLRenderer, n = 1024) {
  const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
  const m = pass(/* glsl */`out vec4 o;
    vec2 h22(vec2 p){ vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
    float vn(vec2 p, float n){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h22(mod(i, n)).x, h22(mod(i + vec2(1, 0), n)).x, f.x), mix(h22(mod(i + vec2(0, 1), n)).x, h22(mod(i + vec2(1, 1), n)).x, f.x), f.y); }
    float fb(vec2 u, float n){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vn(u * n, n); n *= 2.0; a *= 0.5; u += 0.137; } return s; }
    vec2 cell(vec2 u, float n){ vec2 p = u * n, i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ vec2 g = vec2(x, y), q = g + h22(mod(i + g, n)) - f; float d = dot(q, q); if (d < a){ b = a; a = d; } else b = min(b, d); } return sqrt(vec2(a, b)); }
    void main(){ vec2 u = vUv, w = vec2(fb(u, 5.0), fb(u + 0.37, 5.0)) - 0.5, w2 = vec2(fb(u + 0.11, 17.0), fb(u + 0.71, 17.0)) - 0.5; float big = fb(u + 0.23, 4.0), mid = fb(u + 0.53, 11.0);
      vec2 a = cell(u + w * 0.24 + w2 * 0.05, 8.0), b = cell(u + w * 0.10 + w2 * 0.05, 21.0), c = cell(u + w2 * 0.03, 53.0), d = cell(u, 120.0);
      float ra = 1.0 - smoothstep(0.0, 0.10 + 0.55 * mid, a.y - a.x), rb = 1.0 - smoothstep(0.0, 0.16 + 0.6 * big, b.y - b.x), rc = 1.0 - smoothstep(0.0, 0.7, c.y - c.x);
      float v = 0.40 * ra * (0.35 + 1.1 * big) + 0.27 * rb * (0.3 + 1.3 * mid) + 0.13 * rc + 0.62 * (big - 0.5) + 0.40 * (mid - 0.5) + 0.12;
      float bub = 0.55 * (1.0 - smoothstep(0.1, 0.62, d.x)) + 0.45 * (1.0 - smoothstep(0.1, 0.7, c.x)); vec2 e = cell(u + w * 0.12, 7.0), g = cell(u - w * 0.10 + 0.31, 11.0); float ca = pow(1.0 - smoothstep(0.0, 0.42, e.y - e.x), 2.2) * 0.6 + pow(1.0 - smoothstep(0.0, 0.46, g.y - g.x), 2.2) * 0.5;
      o = vec4(smoothstep(-0.12, 0.78, v), bub, clamp((big - 0.5) * 1.7 + 0.5, 0.0, 1.0), clamp(ca, 0.0, 1.0)); }`, {});
  draw(r, m, t); m.dispose(); return t.texture;
}
/** Lecture : fa est la quantité de mousse (0 à 1), la dentelle se déchire quand elle baisse. */
export const FOAM_GLSL = /* glsl */`
uniform sampler2D uFoamT;
float foamAt(vec2 p, float fa, out float relief){ vec4 a = texture(uFoamT, p / 5.3), b = texture(uFoamT, mat2(0.78, 0.63, -0.63, 0.78) * p / 1.9 + 0.31); float v = a.r * 0.62 + b.r * 0.38, th = 1.02 - fa * 1.05; relief = v * 0.7 + b.g * 0.3; return smoothstep(th - 0.02, th + 0.16 + 0.22 * fa, v) * (0.88 + 0.12 * b.g); }`;
