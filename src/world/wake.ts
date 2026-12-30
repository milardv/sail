import * as THREE from 'three';
import { draw, pass } from './pass.ts';

const SIZE = 112, LEVELS = 6, G1 = 0.62, NB = 6, SPLATS = 64;
/** Opérateur |k| recomposé à partir d'une pyramide de flous : poids calés pour rester à 10 % près au-delà de quatre points par vague. */
const BANDS = [1.681, -0.0149, 0.2938, 0.0715, 0.0366, 0.0358];
export interface WakeBoat { matrix: THREE.Matrix4; x: number; z: number; heading: number; speed: number }

/**
 * Vagues et écume faites par les bateaux, dans un carré qui les suit.
 * La carène, gîte et tangage compris, est dessinée vue de dessous : son enfoncement pousse sur l'eau. Les vagues obéissent
 * à la vraie dispersion (ω² = g·k), donc le sillage de Kelvin, la vague d'étrave et la bosse de vitesse limite viennent d'eux-mêmes.
 * État : r hauteur, g vitesse verticale, b écume, a eau brassée.
 */
export class Wake {
  readonly box = new THREE.Vector4(0, 0, 1 / SIZE, 0); readonly out: THREE.WebGLRenderTarget; readonly splats = new Float32Array(SPLATS * 4); private nSplat = 0;
  private st: THREE.WebGLRenderTarget[]; private dr: THREE.WebGLRenderTarget[]; private pyr: THREE.WebGLRenderTarget[] = []; private f = 0; private d = 0; private cx = 0; private cz = 0; private px = 0; private pz = 0; private started = false; private t = 0;
  private first: THREE.ShaderMaterial; private down: THREE.ShaderMaterial; private main: THREE.ShaderMaterial; private compose: THREE.ShaderMaterial; private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private hulls: THREE.InstancedMesh; private pts: THREE.Points; private C = new THREE.Vector2();
  constructor(private r: THREE.WebGLRenderer, hull: THREE.BufferGeometry, sea: Record<string, THREE.IUniform>, N = 640) {
    const rt = (n: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
    const rg = { format: THREE.RGFormat }; this.st = [rt(N), rt(N)]; this.dr = [rt(N, { samples: 4, ...rg }), rt(N, { samples: 4, ...rg })]; for (let l = 1; l <= LEVELS; l++) this.pyr.push(rt(N >> l, rg)); this.out = rt(N, { count: 2 }); const e = 1 / N, dx = SIZE / N;
    // carène et éclaboussures, repérées sur l'eau au repos
    const place = /* glsl */`uniform sampler2D uD[4]; uniform sampler2D uShelter; uniform float uWorld; uniform vec2 uC, uL0; vec3 disp(vec2 p){ return (textureLod(uD[0], p / uL0.x, 0.0).xyz + textureLod(uD[1], p / 97.0, 0.0).xyz + textureLod(uD[2], p / 23.0, 0.0).xyz) * textureLod(uShelter, p / uWorld + 0.5, 0.0).g; }
      vec2 rest(vec2 w, out vec3 D){ vec2 p = w; for (int i = 0; i < 2; i++){ D = disp(p); p = w - D.xz; } return p; }`;
    const uni = { uD: sea.uD, uShelter: sea.uShelter, uWorld: sea.uWorld, uL0: sea.uL0, uC: { value: this.C } }, over = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, side: THREE.DoubleSide, glslVersion: THREE.GLSL3 } as const;
    this.hulls = new THREE.InstancedMesh(hull, new THREE.ShaderMaterial({ ...over, uniforms: uni, vertexShader: `${place} out float vD; void main(){ vec3 w = (instanceMatrix * vec4(position, 1.0)).xyz, D; vec2 p = rest(w.xz, D); vD = D.y - w.y; gl_Position = vec4((p - uC) * ${(2 / SIZE).toFixed(8)}, 0.0, 1.0); }`, fragmentShader: 'in float vD; out vec4 o; void main(){ o = vec4(max(vD, 0.0), 0.0, 0.0, 1.0); }' }), NB); this.hulls.frustumCulled = false; this.hulls.count = 0;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPLATS * 3), 3)); g.setAttribute('splat', new THREE.BufferAttribute(this.splats, 4)); this.pts = new THREE.Points(g, new THREE.ShaderMaterial({ ...over, uniforms: uni, vertexShader: `${place} in vec4 splat; out float vS; void main(){ vec3 D; vec2 p = rest(splat.xy, D); vS = splat.w; gl_Position = vec4((p - uC) * ${(2 / SIZE).toFixed(8)}, 0.0, 1.0); gl_PointSize = max(2.0, splat.z * ${(1 / dx).toFixed(4)}); }`, fragmentShader: 'in float vS; out vec4 o; void main(){ float r = length(gl_PointCoord - 0.5); o = vec4(0.0, vS * smoothstep(0.5, 0.1, r), 0.0, 1.0); }' })); this.pts.frustumCulled = false; this.scene.add(this.hulls, this.pts); this.scene.matrixWorldAutoUpdate = false;

    const read = /* glsl */`uniform sampler2D t, dNow; uniform vec2 uShift; vec4 st(vec2 uv){ uv += uShift; return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? vec4(0.0) : texture(t, uv); }`, E = e.toFixed(8);
    // premier étage : pression sous la coque et volume d'eau déplacé par seconde
    this.first = pass(/* glsl */`out vec4 o; ${read} uniform sampler2D dPrev; uniform vec2 uPrev; uniform float uIv; void main(){ vec2 s = vec2(0.0); for (int i = 0; i < 4; i++){ vec2 q = vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * 0.75 * ${E}; float d = texture(dNow, q).r; s += vec2(st(q).r + d * ${G1}, (d - texture(dPrev, q + uPrev).r) * uIv); } o = vec4(s * 0.25, 0.0, 1.0); }`, { t: { value: null }, dNow: { value: null }, dPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uPrev: { value: new THREE.Vector2() }, uIv: { value: 60 } });
    this.down = pass(/* glsl */`out vec4 o; uniform sampler2D t; void main(){ vec2 e = 0.75 / vec2(textureSize(t, 0)); o = (texture(t, vUv + e) + texture(t, vUv - e) + texture(t, vUv + vec2(e.x, -e.y)) + texture(t, vUv + vec2(-e.x, e.y))) * 0.25; }`, { t: { value: null } });
    this.main = pass(/* glsl */`out vec4 o; ${read} uniform sampler2D uP[${LEVELS}]; uniform float uDt, uT, uInit; uniform vec2 uC;
      vec2 cubic(sampler2D s, vec2 uv){ vec2 n = vec2(textureSize(s, 0)), p = uv * n - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f; vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3, a = w0 + w1, b = w2 + w3; vec2 q0 = (i + 0.5 - 1.0 + w1 / a) / n, q1 = (i + 0.5 + 1.0 + w3 / b) / n; return a.y * (a.x * texture(s, q0).rg + b.x * texture(s, vec2(q1.x, q0.y)).rg) + b.y * (a.x * texture(s, vec2(q0.x, q1.y)).rg + b.x * texture(s, q1).rg); }
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main(){ const float e = ${E}; vec4 c = st(vUv), a = st(vUv + vec2(e, 0)), b = st(vUv - vec2(e, 0)), q = st(vUv + vec2(0, e)), g = st(vUv - vec2(0, e)); vec2 dn = texture(dNow, vUv).rg; if (uInit > 0.5) { o = vec4(-dn.r * ${G1}, 0.0, 0.0, 0.0); return; } float p0 = c.r + dn.r * ${G1}, G = 0.0; vec2 u1 = cubic(uP[0], vUv), u2 = cubic(uP[1], vUv), u3 = cubic(uP[2], vUv), u4 = cubic(uP[3], vUv), u5 = cubic(uP[4], vUv), u6 = cubic(uP[5], vUv);
        G = ${BANDS[0]} * (p0 - u1.r) + ${BANDS[1]} * (u1.r - u2.r) + ${BANDS[2]} * (u2.r - u3.r) + ${BANDS[3]} * (u3.r - u4.r) + ${BANDS[4]} * (u4.r - u5.r) + ${BANDS[5]} * (u5.r - u6.r);
        float v = c.g - uDt * 9.81 * G / ${dx.toFixed(6)}; v = mix(v, (a.g + b.g + q.g + g.g) * 0.25, min(uDt * 5.0, 0.3)); vec2 sl = vec2(a.r - b.r, q.r - g.r) / ${(2 * dx).toFixed(6)}; float br = smoothstep(0.30, 0.62, length(sl)) * step(dn.r, 0.02); v *= exp(-uDt * (0.05 + 5.0 * br)); float h = c.r + uDt * v; h = mix(h, (a.r + b.r + q.r + g.r) * 0.25, br * 0.12);
        // l'eau s'écarte devant la coque et se referme derrière le tableau, en emportant l'écume
        vec2 w = vec2(textureSize(uP[2], 0)), k = 1.0 / w; vec2 dE = vec2(texture(uP[2], vUv + vec2(k.x, 0)).g - texture(uP[2], vUv - vec2(k.x, 0)).g, texture(uP[2], vUv + vec2(0, k.y)).g - texture(uP[2], vUv - vec2(0, k.y)).g) / (2.0 * ${SIZE.toFixed(1)} * k); vec2 vel = clamp(-dE * 1.9, vec2(-2.2), vec2(2.2));
        vec2 P = (vUv - 0.5) * ${SIZE.toFixed(1)} + uC, z = P * 0.9 + vec2(0.0, uT * 0.12); float n0 = vn(z); vel += vec2(vn(z + vec2(0, 0.3)) - n0, n0 - vn(z + vec2(0.3, 0))) * 1.6 * smoothstep(0.0, 0.5, c.a); vec4 m = st(vUv - vel * uDt / ${SIZE.toFixed(1)});
        float foam = m.b, tu = m.a, spot = vn(P * 2.3 + uT * 0.7) * 0.6 + vn(P * 5.7 - uT) * 0.4; foam *= exp(-uDt * mix(0.10, 0.55, foam)); tu *= exp(-uDt * 0.07);
        float push = max(max(u1.g, u2.g * 1.5), 0.0), pull = max(-u2.g, 0.0); float bow = smoothstep(0.55, 1.7, push + (spot - 0.5) * 0.9), wash = smoothstep(0.18, 0.85, pull + (spot - 0.5) * 0.35);
        foam = max(foam, max(bow * (0.45 + 0.6 * spot), max(wash * (0.34 + 0.72 * spot), br * (0.5 + 0.4 * spot)))); foam = max(foam, dn.g * (0.4 + 0.6 * spot)); tu = max(tu, max(wash, 0.55 * bow));
        vec2 ed = smoothstep(vec2(0.0), vec2(0.06), min(vUv, 1.0 - vUv)); float k0 = ed.x * ed.y, soft = mix(0.9, 1.0, k0); o = vec4(clamp(h, -1.2, 1.2) * soft, clamp(v, -6.0, 6.0) * soft, clamp(vec2(foam, tu), 0.0, 1.0) * soft); }`,
      { t: { value: null }, dNow: { value: null }, uP: { value: this.pyr.map(x => x.texture) }, uShift: { value: new THREE.Vector2() }, uC: { value: this.C }, uDt: { value: 0.016 }, uT: { value: 0 }, uInit: { value: 0 } });
    // surface prête à lire : hauteur et pentes, écume, eau brassée, eau écrasée
    this.compose = pass(/* glsl */`layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; uniform sampler2D t, dNow, uE; const float e = ${E};
      float H(vec2 q){ const float s = 0.5 * e; float a = 0.0; for (int i = 0; i < 4; i++){ vec2 p = q + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * s; a += texture(t, p).r + texture(dNow, p).r * ${G1}; } return a * 0.25; }
      void main(){ vec2 ed = smoothstep(vec2(0.0), vec2(0.08), min(vUv, 1.0 - vUv)); float k = ed.x * ed.y; vec4 c = texture(t, vUv); o0 = vec4(H(vUv), vec2(H(vUv + vec2(e, 0)) - H(vUv - vec2(e, 0)), H(vUv + vec2(0, e)) - H(vUv - vec2(0, e))) / ${(2 * dx).toFixed(6)}, texture(uE, vUv).g) * k; o1 = vec4(c.b, c.a, texture(dNow, vUv).r, c.g) * k; }`, { t: { value: null }, dNow: { value: null }, uE: { value: this.pyr[1].texture } });
    this.clear();
  }
  /** Change de carène. */
  setHull(g: THREE.BufferGeometry) { this.hulls.geometry = g; this.clear(); }
  clear() { const a = this.r.getRenderTarget(), c = new THREE.Color(), k = this.r.getClearAlpha(); this.r.getClearColor(c); this.r.setClearColor(0, 0); for (const t of [...this.st, ...this.dr, ...this.pyr, this.out]) { this.r.setRenderTarget(t); this.r.clear(); } this.r.setRenderTarget(a); this.r.setClearColor(c, k); this.started = false; }
  /** Une gerbe retombe : elle laisse de l'écume. */
  splat(x: number, z: number, size: number, k: number) { if (this.nSplat < SPLATS) this.splats.set([x, z, size, k], this.nSplat++ * 4); }
  update(dt: number, boats: WakeBoat[]) {
    if (!boats.length || dt <= 0) { this.nSplat = 0; return; } const r = this.r, N = this.st[0].width, tx = SIZE / N, b0 = boats[0], near = boats.filter(b => Math.hypot(b.x - b0.x, b.z - b0.z) < SIZE * 0.55).slice(0, NB); near.forEach((b, i) => this.hulls.setMatrixAt(i, b.matrix)); this.hulls.count = near.length; this.hulls.instanceMatrix.needsUpdate = true;
    // le carré glisse par points entiers pour ne rien flouter
    const back = 34 * Math.min(1, Math.max(0, b0.speed) / 2.5), snap = (v: number) => Math.round(v / tx) * tx, gx = b0.x - Math.sin(b0.heading) * back, gz = b0.z + Math.cos(b0.heading) * back; let X = this.cx, Z = this.cz; const fresh = !this.started || Math.hypot(gx - X, gz - Z) > 90; if (fresh) { this.clear(); X = snap(gx); Z = snap(gz); this.cx = this.px = X; this.cz = this.pz = Z; this.started = true; } else { const k = Math.min(1, dt * 1.6); if (Math.hypot(gx - X, gz - Z) > 1.5) { X = snap(X + (gx - X) * k); Z = snap(Z + (gz - Z) * k); } }
    const sx = (X - this.cx) / SIZE, sz = (Z - this.cz) / SIZE; this.cx = X; this.cz = Z; this.C.set(X, Z); this.d ^= 1; const now = this.dr[this.d], prev = this.dr[this.d ^ 1], g = this.pts.geometry; g.setDrawRange(0, this.nSplat); this.pts.visible = this.nSplat > 0; if (this.nSplat) g.getAttribute('splat').needsUpdate = true; this.nSplat = 0;
    const old = r.getRenderTarget(), col = new THREE.Color(), al = r.getClearAlpha(); r.getClearColor(col); r.setClearColor(0, 0); r.setRenderTarget(now); r.clear(); r.render(this.scene, this.cam); r.setClearColor(col, al);
    const n = Math.min(4, Math.ceil(dt / 0.034)), h = Math.min(dt / n, 0.04), F = this.first.uniforms, M = this.main.uniforms; F.dNow.value = M.dNow.value = now.texture; F.dPrev.value = fresh ? now.texture : prev.texture; M.uInit.value = fresh ? 1 : 0; (F.uPrev.value as THREE.Vector2).set((X - this.px) / SIZE, (Z - this.pz) / SIZE); F.uIv.value = 1 / dt; this.px = X; this.pz = Z;
    for (let i = 0; i < n; i++) { this.t += h; (F.uShift.value as THREE.Vector2).set(i ? 0 : sx, i ? 0 : sz); (M.uShift.value as THREE.Vector2).copy(F.uShift.value as THREE.Vector2); F.t.value = M.t.value = this.st[this.f].texture; draw(r, this.first, this.pyr[0]); for (let l = 1; l < LEVELS; l++) { this.down.uniforms.t.value = this.pyr[l - 1].texture; draw(r, this.down, this.pyr[l]); } M.uDt.value = h; M.uT.value = this.t % 1000; this.f ^= 1; draw(r, this.main, this.st[this.f]); }
    this.compose.uniforms.t.value = this.st[this.f].texture; this.compose.uniforms.dNow.value = now.texture; draw(r, this.compose, this.out); r.setRenderTarget(old); this.box.set(X, Z, 1 / SIZE, 0);
  }
}
