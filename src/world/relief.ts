import * as THREE from 'three';
import type { Terrain } from '../sim/world.ts';
import { draw, pass } from './pass.ts';

/** Lumière sur le relief : ombres portées des falaises (r) et part de ciel vue de chaque point (g), lues par la côte, la ville, les arbres et l'eau. */
export class ReliefLight {
  readonly rt: THREE.WebGLRenderTarget; private h: THREE.DataTexture; private m: THREE.ShaderMaterial; private row = 0; private bands: number; private want = new THREE.Vector3(); private done = new THREE.Vector3(9, 9, 9);
  constructor(private r: THREE.WebGLRenderer, private t: Terrain, light: boolean) {
    const n = light ? 1024 : 2048, k = Math.floor((t.info.n - 1) / n) || 1, m = t.info.n, d = new Uint16Array(n * n), half = new Uint16Array(8192); for (let i = 0; i < 8192; i++) half[i] = THREE.DataUtils.toHalfFloat(i * 0.1);
    for (let j = 0, i = 0; j < n; j++) for (let q = 0; q < n; q++, i++) { const a = Math.min(m - 1, j * k) * m + Math.min(m - 1, q * k), y = t.h[a]; d[i] = y > 0 ? half[Math.min(8191, y + (t.trees ? t.trees[a] * 9 : 0))] : 0; }
    this.h = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.HalfFloatType); this.h.magFilter = THREE.LinearFilter; this.h.minFilter = THREE.LinearMipmapLinearFilter; this.h.generateMipmaps = true; this.h.needsUpdate = true;
    this.bands = light ? 24 : 32; this.rt = new THREE.WebGLRenderTarget(n, n, { format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.m = pass(/* glsl */`out vec4 o; uniform sampler2D t; uniform vec3 uSun; uniform float uSize;
      void main(){ float px = uSize / float(textureSize(t, 0).x), h0 = texture(t, vUv).r + 1.0; vec2 l = uSun.xz; float len = max(length(l), 0.02), rise = uSun.y / len, vis = 1.0, d = px * 1.2; l /= len;
        if (rise < 0.0) vis = 0.0; else for (int i = 0; i < 44; i++) { vec2 p = vUv + l * d / uSize; float ray = h0 + rise * d; if (ray > 620.0 || any(greaterThan(abs(p - 0.5), vec2(0.5)))) break; vis = min(vis, 0.5 + (ray - textureLod(t, p, log2(max(d / px * 0.045, 1.0))).r) / (d * 0.030 + 2.0)); if (vis <= 0.0) break; d *= 1.115; d += px * 0.35; }
        float sky = 0.0; for (int a = 0; a < 8; a++) { float an = (float(a) + 0.5) * 0.7853982, up = 0.0, e = px * 1.5; vec2 q = vec2(cos(an), sin(an)); for (int i = 0; i < 6; i++) { up = max(up, (textureLod(t, vUv + q * e / uSize, float(i) * 0.7).r - h0) / e); e *= 2.1; } sky += 1.0 - up / sqrt(1.0 + up * up); }
        o = vec4(clamp(vis, 0.0, 1.0), sky / 8.0, 0.0, 1.0); }`, { t: { value: this.h }, uSun: { value: this.want }, uSize: { value: t.info.size } });
  }
  private band(i: number, n: number) { const N = this.rt.width, a = Math.floor(i * N / n), b = Math.floor((i + 1) * N / n); this.rt.scissorTest = true; this.rt.scissor.set(0, a, N, b - a); draw(this.r, this.m, this.rt); this.rt.scissorTest = false; }
  /** Recalcule par bandes dès que le soleil a tourné d'un demi-degré ; d'un coup au changement de décor. */
  update(sun: THREE.Vector3) {
    if (!this.row) { const c = this.done.dot(sun); if (c > 0.99996 && this.done.y < 2) return; const all = this.done.y > 2 || c < 0.996; this.want.copy(sun); this.done.copy(sun); if (all) { for (let i = 0; i < 16; i++) this.band(i, 16); return; } }
    this.band(this.row, this.bands); this.row = (this.row + 1) % this.bands;
  }
  /** Part de soleil reçue en un point, pour éclairer le bateau quand il passe sous une falaise. */
  sunAt(x: number, y: number, z: number, sun: THREE.Vector3) { const l = Math.hypot(sun.x, sun.z) || 0.02, k = sun.y / l; let v = 1; for (let d = 12; d < 9000 && y + k * d < 620; d = d * 1.12 + 3) v = Math.min(v, 0.5 + (y + k * d - this.t.at(x + sun.x / l * d, z + sun.z / l * d)) / (d * 0.03 + 2)); return Math.max(0, v); }
  dispose() { this.rt.dispose(); this.h.dispose(); this.m.dispose(); }
}
