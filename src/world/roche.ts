import * as THREE from 'three';
import { draw, pass } from './pass.ts';

/** Matières répétables calculées au chargement : pentes (rg), hauteur (b) et creux (a). `falaise` : bancs, diaclases ; `sol` : pierrier et touffes. */
export function rockTexture(r: THREE.WebGLRenderer, kind: 'falaise' | 'sol', n = 512) {
  const mk = (type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(n, n, { type, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 }), a = mk(THREE.HalfFloatType), b = mk(THREE.UnsignedByteType);
  const relief = pass(/* glsl */`out vec4 o; vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
    float vn(vec2 p, vec2 P){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(mod(i, P)).x, h2(mod(i + vec2(1, 0), P)).x, f.x), mix(h2(mod(i + vec2(0, 1), P)).x, h2(mod(i + vec2(1, 1), P)).x, f.x), f.y); }
    float fb(vec2 u, vec2 P, int n){ float a = 0.5, s = 0.0; for (int i = 0; i < n; i++) { s += a * vn(u * P, P); P *= 2.0; a *= 0.5; } return s; }
    vec3 wo(vec2 p, vec2 P){ vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0, id = 0.0; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 g = vec2(x, y), h = h2(mod(i + g, P)), d = g + h - f; float e = dot(d, d); if (e < a) { b = a; a = e; id = h.x; } else if (e < b) b = e; } return vec3(sqrt(a), sqrt(b), id); }
    void main(){ vec2 u = vUv; vec2 w = vec2(fb(u, vec2(4), 4), fb(u + 0.37, vec2(4), 4)) - 0.5; float h;
      ${kind === 'falaise' ? `float v = u.y * 6.0 + w.x * 1.8 + 0.5 * fb(u + 0.29, vec2(9, 5), 4), l = fract(v), bed = smoothstep(0.0, 0.10, l) * (0.55 + 0.45 * l) * (0.6 + 0.8 * h2(vec2(mod(floor(v), 6.0), 3.0)).x); vec2 q = u + w * 0.22 + 0.05 * (vec2(fb(u + 0.11, vec2(16), 3), fb(u + 0.53, vec2(16), 3)) - 0.45); vec3 A = wo(q * vec2(7.0, 3.0), vec2(7, 3)), B = wo(q * vec2(19.0, 8.0), vec2(19, 8)); float m = smoothstep(0.40, 0.62, fb(u + 0.83, vec2(3), 4));
      h = 0.20 * bed * smoothstep(0.36, 0.60, fb(u + 0.71, vec2(3, 5), 3)) + 0.16 * smoothstep(0.0, 0.34, A.y - A.x) * (0.3 + 0.9 * A.z) + 0.08 * m * smoothstep(0.0, 0.4, B.y - B.x) * (0.3 + B.z) + 0.52 * (1.0 - abs(2.0 * fb(u + w * 0.08, vec2(6, 5), 7) - 1.0)) + 0.20 * fb(q, vec2(23, 9), 5);`
      : `vec3 A = wo((u + w * 0.05) * 13.0, vec2(13)), B = wo((u - w * 0.04) * 37.0, vec2(37)); float t = smoothstep(0.50, 0.64, fb(u + 0.61, vec2(6), 4)); h = 0.30 * fb(u, vec2(5), 6) + 0.26 * step(0.55, A.z) * smoothstep(0.55, 0.12, A.x) + 0.10 * smoothstep(0.6, 0.1, B.x) + 0.42 * t * (0.55 + 0.6 * fb(u, vec2(48), 3));`}
      o = vec4(h); }`, {});
  const fin = pass(/* glsl */`out vec4 o; uniform sampler2D t; void main(){ vec2 e = vec2(1.0 / float(textureSize(t, 0).x), 0.0); float h = texture(t, vUv).r; vec2 s = vec2(texture(t, vUv + e.xy).r - texture(t, vUv - e.xy).r, texture(t, vUv + e.yx).r - texture(t, vUv - e.yx).r) * float(textureSize(t, 0).x) * 0.5 / 26.0; float c = (h - textureLod(t, vUv, 3.5).r) * 1.6 + (h - textureLod(t, vUv, 5.5).r) * 1.1; o = vec4(clamp(s * 0.5 + 0.5, 0.0, 1.0), clamp(h, 0.0, 1.0), clamp(0.5 + c, 0.0, 1.0)); }`, { t: { value: a.texture } });
  draw(r, relief, a); draw(r, fin, b); a.dispose(); relief.dispose(); fin.dispose(); return b;
}
