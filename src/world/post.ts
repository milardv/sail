import * as THREE from 'three';
import { draw, pass } from './pass.ts';
import { HASH } from './glsl.ts';

/** Image HDR → halo lumineux → étalonnage (AgX), vignette, gouttes sur l'objectif. */
export class Post {
  main!: THREE.WebGLRenderTarget; private chain: THREE.WebGLRenderTarget[] = []; w = 1; h = 1; exposure = 1; readonly u: Record<string, THREE.IUniform>;
  private down: THREE.ShaderMaterial; private up: THREE.ShaderMaterial; private final: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer, private samples: number, private levels = 6) {
    this.down = pass(/* glsl */`out vec4 o; uniform sampler2D t; uniform float first; void main(){ vec2 e = 1.0 / vec2(textureSize(t, 0)); vec3 a = vec3(0.0); float W = 0.0; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ float w = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); vec3 c = texture(t, vUv + vec2(x, y) * e * 1.2).rgb; if (first > 0.5) { c = min(c, vec3(40.0)); w /= 1.0 + max(c.r, max(c.g, c.b)); } a += c * w; W += w; } o = vec4(max(a / W, 0.0), 1.0); }`, { t: { value: null }, first: { value: 0 } });
    this.up = pass(/* glsl */`out vec4 o; uniform sampler2D t; void main(){ vec2 e = 1.0 / vec2(textureSize(t, 0)); vec3 a = vec3(0.0); a += texture(t, vUv).rgb * 4.0; a += (texture(t, vUv + vec2(e.x, 0)).rgb + texture(t, vUv - vec2(e.x, 0)).rgb + texture(t, vUv + vec2(0, e.y)).rgb + texture(t, vUv - vec2(0, e.y)).rgb) * 2.0; a += texture(t, vUv + e).rgb + texture(t, vUv - e).rgb + texture(t, vUv + vec2(e.x, -e.y)).rgb + texture(t, vUv + vec2(-e.x, e.y)).rgb; o = vec4(a / 16.0, 0.62); }`, { t: { value: null } }, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true });
    this.final = pass(/* glsl */`out vec4 o; uniform sampler2D t, b; uniform float expo, vig, time, wet, sat, fade; uniform vec3 tint; ${HASH}
      vec3 agx(vec3 v){ const mat3 A = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104); v = A * v; v = clamp((log2(max(v, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
        vec3 x2 = v * v, x4 = x2 * x2; v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
        float l = dot(v, vec3(0.2126, 0.7152, 0.0722)); v = pow(max(v, 0.0), vec3(1.34, 1.32, 1.29)); v = l + (v - l) * sat;
        const mat3 B = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116); return clamp(B * v, 0.0, 1.0); }
      void main(){ vec2 uv = vUv; float drop = 0.0;
        if (wet > 0.01) { for (int k = 0; k < 2; k++) { float s = k == 0 ? 9.0 : 21.0; vec2 g = uv * vec2(s * 1.7, s), id = floor(g); float h = h21(id + float(k) * 51.0 + floor(time * 0.23 + h21(id) * 3.0)); vec2 c = fract(g) - 0.5 - (vec2(h, fract(h * 47.0)) - 0.5) * 0.5; c.y *= 0.82; float r = 0.07 + 0.2 * fract(h * 91.0), life = 1.0 - fract(time * 0.23 + h21(id) * 3.0); float m = smoothstep(r, r * 0.5, length(c)) * step(1.0 - wet * 0.32, h) * smoothstep(0.0, 0.5, life); uv -= c * m * 0.22; drop = max(drop, m); } }
        vec3 c = texture(t, uv).rgb, g = texture(b, uv).rgb; c = mix(c, g * 0.32, 0.075 + 0.16 * drop); vec2 q = vUv - 0.5; c *= 1.0 - vig * dot(q, q) * 1.5; c *= expo * tint; c = agx(c); c += (h21(gl_FragCoord.xy + time) - 0.5) / 255.0; o = vec4(c * fade, 1.0); }`,
      { t: { value: null }, b: { value: null }, expo: { value: 1 }, vig: { value: 0.5 }, time: { value: 0 }, wet: { value: 0 }, sat: { value: 1.36 }, tint: { value: new THREE.Vector3(1, 1, 1) }, fade: { value: 1 } });
    this.u = this.final.uniforms;
  }
  size(w: number, h: number) {
    if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.main?.dispose(); this.chain.forEach(t => t.dispose());
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType); this.main.resolveDepthBuffer = false;
    this.chain = Array.from({ length: this.levels }, (_, i) => new THREE.WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
  }
  finish(time: number, target: THREE.WebGLRenderTarget | null = null) {
    let src = this.main.texture; this.chain.forEach((c, i) => { this.down.uniforms.t.value = src; this.down.uniforms.first.value = i === 0 ? 1 : 0; draw(this.r, this.down, c); src = c.texture; });
    for (let i = this.levels - 1; i > 0; i--) { this.up.uniforms.t.value = this.chain[i].texture; draw(this.r, this.up, this.chain[i - 1]); }
    this.u.t.value = this.main.texture; this.u.b.value = this.chain[0].texture; this.u.expo.value = this.exposure; this.u.time.value = time % 1000; draw(this.r, this.final, target);
  }
}
