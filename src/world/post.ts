import * as THREE from 'three';
import { draw, pass } from './pass.ts';
import { HASH, SKY_READ } from './glsl.ts';

/** Position dans le monde d'un point de l'image, à partir de la profondeur inversée. */
const DEPTH = /* glsl */`uniform sampler2D dep; uniform mat4 cw, pi; uniform vec2 nf; float lin(vec2 u){ return nf.x * nf.y / (nf.x + textureLod(dep, u, 0.0).r * (nf.y - nf.x)); }
vec3 ray(vec2 u){ vec4 p = pi * vec4(u * 2.0 - 1.0, 0.5, 1.0); return p.xyz / -p.z; } `;

/** Image HDR → occlusion et rayons de soleil → halo → flou de mouvement, brume, étalonnage, grain, gouttes sur l'objectif. */
export class Post {
  main!: THREE.WebGLRenderTarget; private chain: THREE.WebGLRenderTarget[] = []; w = 1; h = 1; exposure = 1; readonly u: Record<string, THREE.IUniform>;
  private down: THREE.ShaderMaterial; private up: THREE.ShaderMaterial; private final: THREE.ShaderMaterial; private light: THREE.ShaderMaterial; private soft: THREE.ShaderMaterial; private half: THREE.WebGLRenderTarget[] = []; private view: Record<string, THREE.IUniform>; private vp = new THREE.Matrix4(); private hull = new THREE.Matrix4(); private seen = false;
  constructor(private r: THREE.WebGLRenderer, private samples: number, sky: Record<string, THREE.IUniform>, private quality = 1, private levels = 6) {
    const V = this.view = { dep: { value: null }, cw: { value: new THREE.Matrix4() }, pi: { value: new THREE.Matrix4() }, nf: { value: new THREE.Vector2(0.08, 70000) }, sunUv: { value: new THREE.Vector3() } };
    // demi-définition : occlusion ambiante (r), soleil visible le long du rayon (g), distance (b)
    this.light = pass(/* glsl */`out vec4 o; ${DEPTH} uniform vec3 sunUv; uniform vec2 px; ${HASH}
      void main(){ float d = lin(vUv), n0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), ao = 1.0;
        if (d < 70.0) { vec3 P = ray(vUv) * d, X = dFdx(P), Y = dFdy(P); vec2 ex = vec2(px.x, 0.0), ey = vec2(0.0, px.y); vec3 a = ray(vUv + ex) * lin(vUv + ex) - P, b = P - ray(vUv - ex) * lin(vUv - ex), c = ray(vUv + ey) * lin(vUv + ey) - P, e = P - ray(vUv - ey) * lin(vUv - ey); X = abs(a.z) < abs(b.z) ? a : b; Y = abs(c.z) < abs(e.z) ? c : e; vec3 N = normalize(cross(X, Y));
          float R = 0.55, r = clamp(R / (d * pi[1][1]) * 0.5, px.y * 3.0, 0.16), s = 0.0; for (int i = 0; i < ${quality > 1 ? 14 : 9}; i++) { float k = (float(i) + n0) / ${quality > 1 ? '14.0' : '9.0'}, an = (float(i) + n0 * 3.0) * 2.399963; vec2 q = vUv + vec2(cos(an) * pi[1][1] / pi[0][0], sin(an)) * r * sqrt(k); vec3 v = ray(q) * lin(q) - P; float l = dot(v, v); s += max(dot(v, N) - 0.012 * d * 0.35 - 0.006, 0.0) / (l + 0.02) * smoothstep(R * R * 1.6, 0.0, l); }
          ao = mix(1.0, clamp(1.0 - s * 2.6 * R / ${quality > 1 ? '14.0' : '9.0'}, 0.0, 1.0), smoothstep(70.0, 35.0, d)); }
        float sh = 0.0; if (sunUv.z > 0.0) { vec2 st = (sunUv.xy - vUv) * ${quality ? 'vec2(1.0 / 14.0)' : 'vec2(1.0 / 8.0)'}; float w = 1.0, W = 0.0; for (int i = 0; i < ${quality ? 14 : 8}; i++) { vec2 q = vUv + st * (float(i) + n0); q = clamp(q, 0.002, 0.998); sh += w * step(textureLod(dep, q, 0.0).r, 2e-6); W += w; w *= 0.97; } sh /= W; } else sh = 1.0;
        o = vec4(ao, sh, min(d, 6e4), 1.0); }`, { ...V, px: { value: new THREE.Vector2() } });
    this.soft = pass(/* glsl */`out vec4 o; uniform sampler2D t; void main(){ vec2 e = 1.0 / vec2(textureSize(t, 0)); vec4 c = texture(t, vUv); vec3 a = vec3(0.0); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec4 q = textureLod(t, vUv + (vec2(x, y) - 1.5) * e * 1.15, 0.0); float w = 1.0 / (0.02 + abs(q.b - c.b) / max(c.b, 0.1) * 6.0); a += vec3(q.r * w, q.g, w); } o = vec4(a.r / a.b, a.g / 16.0, c.b, 1.0); }`, { t: { value: null } });
    this.down = pass(/* glsl */`out vec4 o; uniform sampler2D t; uniform float first; void main(){ vec2 e = 1.0 / vec2(textureSize(t, 0)); vec3 a = vec3(0.0); float W = 0.0; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ float w = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); vec3 c = texture(t, vUv + vec2(x, y) * e * 1.2).rgb; if (first > 0.5) { c = min(c, vec3(40.0)); w /= 1.0 + max(c.r, max(c.g, c.b)); } a += c * w; W += w; } o = vec4(max(a / W, 0.0), 1.0); }`, { t: { value: null }, first: { value: 0 } });
    this.up = pass(/* glsl */`out vec4 o; uniform sampler2D t; void main(){ vec2 e = 1.0 / vec2(textureSize(t, 0)); vec3 a = vec3(0.0); a += texture(t, vUv).rgb * 4.0; a += (texture(t, vUv + vec2(e.x, 0)).rgb + texture(t, vUv - vec2(e.x, 0)).rgb + texture(t, vUv + vec2(0, e.y)).rgb + texture(t, vUv - vec2(0, e.y)).rgb) * 2.0; a += texture(t, vUv + e).rgb + texture(t, vUv - e).rgb + texture(t, vUv + vec2(e.x, -e.y)).rgb + texture(t, vUv + vec2(-e.x, e.y)).rgb; o = vec4(a / 16.0, 0.62); }`, { t: { value: null } }, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true });
    this.final = pass(/* glsl */`out vec4 o; uniform sampler2D t, b; uniform float expo, vig, time, wet, sat, fade, shut, mist, grain; uniform vec3 tint, uSun, uSunC; uniform sampler2D lum; uniform mat4 was, wasB, inv; uniform vec3 box; uniform float box0; ${SKY_READ} ${DEPTH} ${HASH}
      vec3 agx(vec3 v){ const mat3 A = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104); v = A * v; v = clamp((log2(max(v, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
        vec3 x2 = v * v, x4 = x2 * x2; v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
        float l = dot(v, vec3(0.2126, 0.7152, 0.0722)); v = pow(max(v, 0.0), vec3(1.34, 1.32, 1.29)); v = l + (v - l) * sat;
        const mat3 B = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116); return clamp(B * v, 0.0, 1.0); }
      void main(){ vec2 uv = vUv; float drop = 0.0;
        if (wet > 0.01) { for (int k = 0; k < 2; k++) { float s = k == 0 ? 9.0 : 21.0; vec2 g = uv * vec2(s * 1.7, s), id = floor(g); float h = h21(id + float(k) * 51.0 + floor(time * 0.23 + h21(id) * 3.0)); vec2 c = fract(g) - 0.5 - (vec2(h, fract(h * 47.0)) - 0.5) * 0.5; c.y *= 0.82; float r = 0.07 + 0.2 * fract(h * 91.0), life = 1.0 - fract(time * 0.23 + h21(id) * 3.0); float m = smoothstep(r, r * 0.5, length(c)) * step(1.0 - wet * 0.32, h) * smoothstep(0.0, 0.5, life); uv -= c * m * 0.22; drop = max(drop, m); } }
        vec3 c = texture(t, uv).rgb, g = texture(b, uv).rgb; float z = lin(uv); vec3 rd = mat3(cw) * ray(uv), eye = cw[3].xyz, wp = eye + rd * min(z, 6e4); float dist = length(rd) * z; rd = normalize(rd);
        ${quality ? `// flou de mouvement : l'eau défile, le bateau suivi reste net
        if (shut > 0.0 && drop < 0.01) { vec3 q = (inv * vec4(wp, 1.0)).xyz; bool own = abs(q.x) < box.x && q.y > -0.1 && q.y < box.y && q.z > box0 && q.z < box.z; vec4 p = own ? wasB * vec4(q, 1.0) : was * vec4(wp, 1.0); vec2 v = (uv - (p.xy / p.w * 0.5 + 0.5)) * shut; float l = length(v); v *= min(1.0, 0.022 / max(l, 1e-5)); if (l * float(textureSize(t, 0).x) > 1.2) { float j = h21(gl_FragCoord.xy + fract(time)) - 0.5, W = 1.0; for (int i = 0; i < ${quality > 1 ? 8 : 5}; i++) { vec2 s = uv + v * ((float(i) + 0.5 + j) / ${quality > 1 ? '8.0' : '5.0'} - 0.5); float ok = step(z * 0.72, lin(s)); c += textureLod(t, s, 0.0).rgb * ok; W += ok; } c /= W; } }` : ''}
        vec4 lu = texture(lum, uv); float y0 = dot(c, vec3(0.3, 0.6, 0.1)); c *= mix(1.0, lu.r, 0.88 * (1.0 - 0.45 * smoothstep(0.5, 2.2, y0 * expo)));
        // lumière dans l'air : brume rasante au loin, halo du soleil que les voiles découpent
        float mu = max(dot(rd, uSun), 0.0), far = step(5.9e4, z), top = far > 0.5 ? eye.y + rd.y * 9000.0 : wp.y, dy = top - eye.y, L = far > 0.5 ? 9000.0 : dist, H = 26.0, a0 = exp(-max(eye.y, 0.0) / H), a1 = exp(-max(top, 0.0) / H), od = abs(dy) < 0.5 ? a0 * L : (a0 - a1) * H / dy * L;
        float fg = 1.0 - exp(-max(od - 90.0, 0.0) * mist); vec3 hc = skyLod(normalize(vec3(rd.x, 0.04, rd.z)), 4.5).rgb; c = mix(c, hc * 1.02 + uSunC * 0.05 * pow(mu, 8.0), fg * 0.66);
        float ph = 0.0075 / pow(1.0060 + 0.7744 - 1.76 * mu, 1.5), air = (1.0 - exp(-dist * 0.0011)) * (1.0 - 0.88 * far) + 0.016; c += uSunC * vec3(1.0, 0.90, 0.74) * ph * air * lu.g * lu.g * (0.55 + mist * 900.0);
        c = mix(c, g * 0.32, 0.085 + 0.16 * drop); { vec3 hot = max(g * 0.32 * expo - 0.55, 0.0); c += hot * vec3(0.10, 0.032, 0.008); } vec2 q = vUv - 0.5; c *= 1.0 - vig * dot(q, q) * 1.5; c *= expo * tint; c = agx(c);
        // étalonnage : ombres bleu canard, hautes lumières chaudes, noirs légèrement levés, grain de pellicule
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c *= mix(vec3(0.84, 0.985, 1.09), vec3(1.036, 0.995, 0.946), smoothstep(0.08, 0.64, l)); c = mix(c, smoothstep(-0.01, 0.985, c), 0.42); c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.93); c = c * 0.972 + vec3(0.012, 0.018, 0.022);
        vec3 g3 = fract(vec3(gl_FragCoord.xyx + floor(time * 24.0) * vec3(17.0, 59.0, 17.0)) * 0.1031); g3 += dot(g3, g3.yzx + 33.33); c += (fract((g3.x + g3.y) * g3.z) - 0.5) * (grain * (1.0 - 0.65 * l) + 0.004); o = vec4(c * fade, 1.0); }`,
      { ...sky, ...V, lum: { value: null }, uSun: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, shut: { value: 0 }, mist: { value: 0 }, grain: { value: 0.026 }, was: { value: new THREE.Matrix4() }, wasB: { value: new THREE.Matrix4() }, inv: { value: new THREE.Matrix4() }, box: { value: new THREE.Vector3(2, 15, 6) }, box0: { value: -6 }, t: { value: null }, b: { value: null }, expo: { value: 1 }, vig: { value: 0.62 }, time: { value: 0 }, wet: { value: 0 }, sat: { value: 1.24 }, tint: { value: new THREE.Vector3(1, 1, 1) }, fade: { value: 1 } });
    this.u = this.final.uniforms;
  }
  size(w: number, h: number) {
    if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.main?.dispose(); this.chain.forEach(t => t.dispose());
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType); this.main.resolveDepthBuffer = true; this.half.forEach(t => t.dispose()); this.half = [0, 1].map(() => new THREE.WebGLRenderTarget(w >> 1, h >> 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })); this.seen = false;
    this.chain = Array.from({ length: this.levels }, (_, i) => new THREE.WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
  }
  /** Point de vue de l'image : soleil à l'écran, mouvement depuis l'image d'avant (`dt` nul : image fixe). */
  look(cam: THREE.PerspectiveCamera, sun: THREE.Vector3, col: THREE.Color, boat: THREE.Matrix4, size: { x: number; y: number; z0: number; z1: number }, dt: number, mist: number) {
    const u = this.u, V = this.view, vp = M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); (V.cw.value as THREE.Matrix4).copy(cam.matrixWorld); (V.pi.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
    S.set(sun.x, sun.y, sun.z, 0).applyMatrix4(vp); const front = S.w > 0.05; (V.sunUv.value as THREE.Vector3).set(front ? S.x / S.w * 0.5 + 0.5 : 0, front ? S.y / S.w * 0.5 + 0.5 : 0, front ? 1 : 0); (u.uSun.value as THREE.Vector3).copy(sun); (u.uSunC.value as THREE.Color).copy(col); u.mist.value = mist;
    (u.was.value as THREE.Matrix4).copy(this.vp); (u.wasB.value as THREE.Matrix4).multiplyMatrices(this.vp, this.hull); (u.inv.value as THREE.Matrix4).copy(boat).invert(); (u.box.value as THREE.Vector3).set(size.x, size.y, size.z1); u.box0.value = size.z0; u.shut.value = this.seen && dt > 0 ? Math.min(0.6, 0.0105 / dt) : 0; this.vp.copy(vp); this.hull.copy(boat); this.seen = true;
  }
  /** Coupe : la caméra a sauté, pas de traînée. */ jump() { this.seen = false; }
  finish(time: number, target: THREE.WebGLRenderTarget | null = null) {
    this.view.dep.value = this.main.depthTexture; (this.light.uniforms.px.value as THREE.Vector2).set(1 / this.half[0].width, 1 / this.half[0].height); draw(this.r, this.light, this.half[0]); this.soft.uniforms.t.value = this.half[0].texture; draw(this.r, this.soft, this.half[1]); this.u.lum.value = this.half[1].texture;
    let src = this.main.texture; this.chain.forEach((c, i) => { this.down.uniforms.t.value = src; this.down.uniforms.first.value = i === 0 ? 1 : 0; draw(this.r, this.down, c); src = c.texture; });
    for (let i = this.levels - 1; i > 0; i--) { this.up.uniforms.t.value = this.chain[i].texture; draw(this.r, this.up, this.chain[i - 1]); }
    this.u.t.value = this.main.texture; this.u.b.value = this.chain[0].texture; this.u.expo.value = this.exposure; this.u.time.value = time % 1000; draw(this.r, this.final, target);
  }
}
const M = new THREE.Matrix4(), S = new THREE.Vector4();
