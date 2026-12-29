import * as THREE from 'three';
import { draw, pass } from './pass.ts';
import { HULL_GLSL } from './ocean.ts';

const SIZE = 150, N = 640;
/** Sillage : petite simulation d'ondes et d'écume dans un carré qui suit le bateau. r hauteur, g hauteur précédente, b écume, a eau brassée. */
export class Wake {
  private rt: THREE.WebGLRenderTarget[]; private f = 0; private mat: THREE.ShaderMaterial; private cx = 0; private cz = 0; private acc = 0; private started = false;
  readonly box = new THREE.Vector4(0, 0, 1 / SIZE, 0);
  constructor(private r: THREE.WebGLRenderer) {
    const mk = () => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.rt = [mk(), mk()];
    this.mat = pass(/* glsl */`out vec4 o; uniform sampler2D t; uniform vec2 uShift, uC; uniform float uDt; uniform vec4 uB[6]; uniform vec4 uV[6]; uniform int uN; ${HULL_GLSL}
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main(){ float e = 1.0 / ${N}.0; vec2 uv = vUv + uShift; vec4 c = texture(t, uv); if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) c = vec4(0.0);
        float l = texture(t, uv + vec2(e, 0)).r + texture(t, uv - vec2(e, 0)).r + texture(t, uv + vec2(0, e)).r + texture(t, uv - vec2(0, e)).r - 4.0 * c.r;
        float dx = ${(SIZE / N).toFixed(5)}, k = 5.2 * uDt * uDt / (dx * dx); float h = c.r + (c.r - c.g) * 0.992 + k * l; h *= 0.9975;
        float foam = c.b * exp(-uDt * mix(0.55, 0.17, c.a)), tu = c.a * exp(-uDt * 0.075); vec4 b4 = (texture(t, uv + vec2(e, e)) + texture(t, uv - vec2(e, e)) + texture(t, uv + vec2(e, -e)) + texture(t, uv + vec2(-e, e))) * 0.25; foam = mix(foam, b4.b * exp(-uDt * 0.3), 0.035); tu = mix(tu, b4.a, 0.05);
        vec2 p = (vUv - 0.5) * ${SIZE}.0 + uC;
        for (int i = 0; i < 6; i++) { if (i >= uN) break; vec2 q = p - uB[i].xy; vec2 f = uB[i].zw; float z = -dot(q, f), x = q.x * -f.y + q.y * f.x; float s = (z + 4.75) / 9.3, sp = uV[i].x, hs = uV[i].z; if (abs(z) > 9.0 || abs(x) > 5.0) continue;
          float hw = hullHalf(s), v = clamp(sp / 3.4, 0.0, 2.2), side = abs(x) - hw; float n = h21(floor(p * 5.0) + floor(uV[i].w * 13.0));
          if (s > 0.0 && s < 1.0) { float press = (0.30 * smoothstep(0.32, 0.0, s) - 0.17 * smoothstep(0.2, 0.5, s) * smoothstep(0.95, 0.6, s) + 0.16 * smoothstep(0.86, 1.0, s)) * v * v; float inn = smoothstep(0.35, -0.15, side); h = mix(h, press * 0.62, inn * min(uDt * 9.0, 0.6)); }
          float edge = smoothstep(0.34, 0.0, abs(side - 0.08)); if (s > -0.01 && s < 1.0) { foam = max(foam, edge * smoothstep(0.35, 1.0, v) * (0.35 + 0.65 * n) * (0.55 + 0.45 * smoothstep(0.35, 0.0, s) + uV[i].y * smoothstep(0.4, 0.0, s))); }
          if (s > 0.96 && s < 1.16) { float a = smoothstep(1.35, 0.5, abs(x)); foam = max(foam, a * smoothstep(0.2, 1.1, v) * (0.35 + 0.65 * n)); tu = max(tu, a * smoothstep(0.1, 0.8, v) * 0.9); }
          if (s > 0.8 && s < 1.05) { float a = smoothstep(0.5, 0.0, abs(x)) * abs(hs); foam = max(foam, a * v * n); } }
        float ed = smoothstep(0.0, 0.05, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y))); o = vec4(clamp(h, -0.7, 0.7) * ed, c.r * ed, foam * ed, tu * ed); }`,
      { t: { value: null }, uShift: { value: new THREE.Vector2() }, uC: { value: new THREE.Vector2() }, uDt: { value: 1 / 60 }, uB: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uV: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uN: { value: 0 } });
  }
  get texture() { return this.rt[this.f].texture; }
  clear() { for (const t of this.rt) { this.r.setRenderTarget(t); this.r.setClearColor(0, 0); this.r.clear(); } this.r.setRenderTarget(null); this.started = false; }
  /** boats : x, z, cap, vitesse, choc d'étrave, barre */
  update(dt: number, t: number, boats: { x: number; z: number; heading: number; speed: number; slam: number; rudder: number }[]) {
    if (!boats.length) return; this.acc = Math.min(this.acc + dt, 0.05); const texel = SIZE / N, u = this.mat.uniforms; const near = boats.filter(b => Math.hypot(b.x - boats[0].x, b.z - boats[0].z) < SIZE * 0.55).slice(0, 6);
    u.uN.value = near.length; near.forEach((b, i) => { (u.uB.value as THREE.Vector4[])[i].set(b.x, b.z, Math.sin(b.heading), -Math.cos(b.heading)); (u.uV.value as THREE.Vector4[])[i].set(b.speed, b.slam, b.rudder, t); });
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60; const nx = Math.round((boats[0].x - Math.sin(boats[0].heading) * 38) / texel) * texel, nz = Math.round((boats[0].z + Math.cos(boats[0].heading) * 38) / texel) * texel; if (!this.started) { this.cx = nx; this.cz = nz; this.started = true; }
      const k = 0.06, mx = Math.round((this.cx + (nx - this.cx) * k) / texel) * texel, mz = Math.round((this.cz + (nz - this.cz) * k) / texel) * texel; const far = Math.hypot(nx - this.cx, nz - this.cz) > 200; const X = far ? nx : Math.abs(nx - this.cx) < 9 * texel ? this.cx : mx, Z = far ? nz : Math.abs(nz - this.cz) < 9 * texel ? this.cz : mz;
      (u.uShift.value as THREE.Vector2).set((X - this.cx) / SIZE, (Z - this.cz) / SIZE); this.cx = X; this.cz = Z; (u.uC.value as THREE.Vector2).set(X, Z); u.t.value = this.rt[this.f].texture; draw(this.r, this.mat, this.rt[this.f ^ 1]); this.f ^= 1;
    }
    this.box.set(this.cx, this.cz, 1 / SIZE, 0);
  }
}
