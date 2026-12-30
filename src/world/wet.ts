import * as THREE from 'three';
import { CARENE, CARENE_GLSL } from './carene.ts';
import { draw, pass } from './pass.ts';

const W = 128;
/** Eau sur la coque, bord par bord : r hauteur mouillée qui redescend, g ligne d'eau du moment, b écume accrochée. Hauteurs dans le repère du bateau. */
export class WetHull {
  private rt: THREE.WebGLRenderTarget[]; private f = 0; private m: THREE.ShaderMaterial; readonly uniforms: Record<string, THREE.IUniform>;
  constructor(private r: THREE.WebGLRenderer, sea: Record<string, THREE.IUniform>, foam: THREE.Texture, sun: THREE.Vector3, sunCol: THREE.Color) {
    this.rt = [0, 1].map(() => new THREE.WebGLRenderTarget(W, 2, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
    this.m = pass(/* glsl */`out vec4 o; uniform sampler2D uD[4], t, uShelter, uWake; uniform vec4 uWakeBox; uniform float uWorld, uDt; uniform vec2 uL0; uniform mat4 uM; ${CARENE_GLSL}
      float hit = 0.0; float sea(vec2 w){ vec2 p = w; vec3 D; float a = textureLod(uShelter, w / uWorld + 0.5, 0.0).g; for (int i = 0; i < 2; i++){ D = (textureLod(uD[0], p / uL0.x, 0.0).xyz + textureLod(uD[1], p / 97.0, 0.0).xyz + textureLod(uD[2], p / 23.0, 0.0).xyz) * a; p = w - D.xz; } vec4 k = textureLod(uWake, (p - uWakeBox.xy) * uWakeBox.z + 0.5, 0.0); hit = k.w; return D.y + k.r; }
      void main(){ float s = clamp(vUv.x, 0.004, 0.996), side = vUv.y < 0.5 ? -1.0 : 1.0, hw = hullHalf(s) + uH2.w, y = 0.0, up = uM[1].y; vec4 c = texture(t, vUv);
        for (int i = 0; i < 3; i++){ vec3 w = (uM * vec4(side * (hw + 0.10 * max(y, 0.0)) * (1.0 - 0.45 * smoothstep(-0.05, -0.96 * uH0.w, y)), y, uH0.x + uH0.y * s, 1.0)).xyz; y = clamp(y + (sea(w.xz) - w.y) / max(up, 0.45), -1.05 * uH0.w, uH2.x * 1.2); }
        float hitK = smoothstep(0.35, 1.8, hit), top = y + 0.03 + 0.22 * hitK; float wet = max(top, c.r - uDt * (0.03 + 0.42 * max(c.r - y, 0.0))); o = vec4(wet, y, max(c.b * exp(-uDt * 2.2), hitK), 1.0); }`,
      { ...CARENE, uD: sea.uD, uShelter: sea.uShelter, uL0: sea.uL0, uWorld: sea.uWorld, uWake: sea.uWake, uWakeBox: sea.uWakeBox, t: { value: null }, uDt: { value: 0.016 }, uM: { value: new THREE.Matrix4() } });
    this.uniforms = { uH0: CARENE.uH0, uWet: { value: this.rt[0].texture }, uWetF: { value: foam }, uWetT: { value: 0 }, uWetSun: { value: sun }, uWetSunC: { value: sunCol }, uWetV: { value: 0 } };
  }
  update(dt: number, t: number, m: THREE.Matrix4, speed: number) { const u = this.m.uniforms; u.t.value = this.rt[this.f].texture; u.uDt.value = dt; (u.uM.value as THREE.Matrix4).copy(m); this.f ^= 1; draw(this.r, this.m, this.rt[this.f]); this.uniforms.uWet.value = this.rt[this.f].texture; this.uniforms.uWetT.value = t % 1000; this.uniforms.uWetV.value = speed; }
}
/** À brancher dans la matière de la coque (vL : position dans le repère du bateau). */
export const WET_PARS = /* glsl */`uniform sampler2D uWet, uWetF; uniform float uWetT, uWetV; uniform vec3 uWetSun, uWetSunC; uniform vec4 uH0; float gFilm = 0.0, gFoam = 0.0; vec3 gCaus = vec3(0.0);
void wetHull(vec3 p, vec3 nL, vec3 nW, inout vec3 col){ float side = 1.0 - smoothstep(0.55, 0.85, nL.z); float s = (p.z - uH0.x) / uH0.y; vec4 w = texture(uWet, vec2(s, p.x < 0.0 ? 0.25 : 0.75)); vec2 q = vec2(p.z, p.y); float n = texture(uWetF, vec2(p.z * 0.9 + uWetT * 0.02 * uWetV, p.y * 0.10 + uWetT * 0.02)).b, n2 = texture(uWetF, vec2(p.z * 0.55, p.y * 0.12 + 0.4)).r;
  float top = w.r - 0.10 * n - 0.10 * n2 * smoothstep(0.0, 0.3, w.r - w.g); gFilm = smoothstep(0.035, -0.03, p.y - top); float h = p.y - w.g; gFilm = side * max(gFilm, 0.7 * smoothstep(0.30, 0.55, n2) * smoothstep(0.30, 0.02, p.y - w.r));
  float sp = clamp(uWetV / 3.4, 0.0, 1.5), amount = side * clamp((0.30 + 0.45 * sp) * smoothstep(0.02 + 0.10 * sp, 0.0, h) + (0.75 * w.b + 0.12 * sp) * smoothstep(0.10 + 0.34 * w.b, 0.0, h), 0.0, 1.0); vec2 fp = vec2(p.z - uWetT * uWetV * 0.8, p.y * 1.4 - uWetT * 0.10);
  float v = texture(uWetF, fp / 1.7).r * 0.6 + texture(uWetF, fp / 0.63 + 0.3).r * 0.4; gFoam = smoothstep(1.0 - amount, 1.22 - amount * 0.95, v) * smoothstep(1.0, 0.93, s) * smoothstep(-0.95, -0.55, nL.y); col *= mix(1.0, 0.74, gFilm); col = mix(col, vec3(0.86, 0.90, 0.92), gFoam * 0.93);
  float ca = min(texture(uWetF, vec2(p.z * 0.11 + uWetT * 0.021, p.y * 0.19 - uWetT * 0.017)).a, texture(uWetF, vec2(p.z * 0.13 - uWetT * 0.018, p.y * 0.16 + uWetT * 0.023 + 0.4)).a); gCaus = uWetSunC * ca * ca * 2.6 * smoothstep(1.25, 0.0, h) * smoothstep(-0.05, 0.08, h) * clamp(0.25 + dot(nW.xz, uWetSun.xz) * 1.1, 0.0, 1.0) * smoothstep(0.0, 0.25, uWetSun.y); }`;
