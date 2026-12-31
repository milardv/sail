import * as THREE from 'three';
import { bruit } from './bruit.ts';
import { clamp, DEG, lerp, rng, smooth } from '../sim/math.ts';
import { HASH, SKY_MAP, SKY_READ } from './glsl.ts';
import { draw, pass } from './pass.ts';

export interface SkySetup { /** 0..1 */ cover: number; /** épaisseur 0..1 */ dense: number; cirrus: number; /** 0 air pur, 1 brumeux */ haze: number; base: number; /** plafond sombre et déchiré, 0..1 */ lourd?: number }

const ATMO = /* glsl */`
const float RE = 6360e3, RA = 6420e3; const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
uniform vec3 uSun; uniform float uMie; uniform float uSunI;
vec2 rs(vec3 o, vec3 d, float r){ float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c; if (h < 0.0) return vec2(1e9, -1e9); h = sqrt(h); return vec2(-b - h, -b + h); }
vec3 sunT(vec3 p){
  float t = rs(p, uSun, RA).y / 5.0; vec2 od = vec2(0.0); float oz = 0.0;
  for (int i = 0; i < 5; i++){ float h = max(length(p + uSun * (float(i) + 0.5) * t) - RE, 0.0); od += exp(-h / vec2(8000.0, 1200.0)) * t; oz += max(0.0, 1.0 - abs(h - 25e3) / 15e3) * t; }
  float gr = rs(p, uSun, RE).x; float sh = gr > 0.0 && gr < 1e8 ? 0.0 : 1.0;
  return exp(-(BR * od.x + uMie * 1.1 * od.y + vec3(0.65e-6, 1.88e-6, 0.085e-6) * oz)) * sh;
}
vec3 atmosphere(vec3 d, out vec3 trans){
  vec3 o = vec3(0.0, RE + 20.0, 0.0); d = normalize(vec3(d.x, max(d.y, 0.002), d.z)); float T = rs(o, d, RA).y; vec3 R = vec3(0.0), M = vec3(0.0); vec2 od = vec2(0.0); float last = 0.0;
  for (int i = 0; i < 18; i++){ float s1 = pow(float(i + 1) / 18.0, 2.0) * T, s = (last + s1) * 0.5, ds = s1 - last; last = s1; vec3 p = o + d * s; float h = length(p) - RE; vec2 den = exp(-h / vec2(8000.0, 1200.0)) * ds; od += den; vec3 a = exp(-(BR * od.x + uMie * 1.1 * od.y)) * (sunT(p) + 0.004); R += a * den.x; M += a * den.y; }
  float mu = dot(d, uSun), g = 0.78, pr = 0.0596831 * (1.0 + mu * mu), pm = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  trans = exp(-(BR * od.x + uMie * 1.1 * od.y));
  return uSunI * (R * BR * (pr + 0.024) + M * uMie * (pm + 0.02));
}`;

/** Ciel : diffusion atmosphérique et nuages volumétriques calculés par bandes dans un panorama, relu par l'eau, la côte et le bateau. */
export class Sky {
  readonly sun = new THREE.Vector3(0, 1, 0); readonly sunColor = new THREE.Color(); readonly ambient = new THREE.Color(); readonly horizon = new THREE.Color();
  readonly light = new THREE.DirectionalLight(0xffffff, 3); readonly hemi = new THREE.HemisphereLight(0xffffff, 0x223344, 1);
  readonly dome: THREE.Mesh; readonly read: Record<string, THREE.IUniform>;
  setup: SkySetup = { cover: 0.3, dense: 0.5, cirrus: 0.4, haze: 0.2, base: 1300 };
  night = 0; hour = 15; windX = 0; windZ = 0; flash = 0;
  private rt: THREE.WebGLRenderTarget[]; private cur = 0; private row = 0; private mat: THREE.ShaderMaterial; private W: number; private Hh: number; private bands: number;
  private noise3: THREE.Data3DTexture; private env: THREE.WebGLRenderTarget | null = null; private pmrem: THREE.PMREMGenerator; private envScene = new THREE.Scene(); private envAge = 99; private t = 0;

  constructor(private r: THREE.WebGLRenderer, quality: number) {
    this.W = [2048, 3072, 4096][quality]; this.Hh = this.W / 4; this.bands = [144, 120, 96][quality];
    const mk = () => new THREE.WebGLRenderTarget(this.W, this.Hh, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
    this.rt = [mk(), mk(), mk()]; for (const t of this.rt) t.texture.generateMipmaps = false;
    this.noise3 = cloudNoise();
    this.read = { uSkyA: { value: this.rt[0].texture }, uSkyB: { value: this.rt[0].texture }, uSkyMix: { value: 0 }, uHaze: { value: 2.5e-5 }, /** lumière sur le relief, côté du monde, vrai pendant le reflet */ uRel: { value: null }, uRelS: { value: 1 }, uMir: { value: 0 }, uBruit: { value: bruit() } };
    this.mat = pass(/* glsl */`
      out vec4 o; ${SKY_MAP} ${ATMO} ${HASH}
      precision highp sampler3D; uniform sampler3D uN; uniform vec2 uWind; uniform float uCover, uDense, uCirrus, uBase, uNight, uLourd; uniform vec3 uAmb;
      float dens(vec3 p, float k){
        float h = (p.y - uBase) / 1500.0; if (h < 0.0 || h > 1.0) return 0.0;
        vec2 w = p.xz + uWind; float big = texture(uN, vec3(w / 17000.0, 0.31)).r * 0.65 + texture(uN, vec3(w / 6200.0, 0.72)).r * 0.35;
        float cov = smoothstep(1.0 - uCover * 1.12, 1.28 - uCover * 0.85, big + 0.12); if (cov <= 0.0) return 0.0;
        float top = mix(0.35, 1.0, cov); float prof = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(top * 0.45, top, h));
        vec4 n = texture(uN, vec3(w.x, p.y * 1.25, w.y) / 2300.0); float e = n.r * 0.62 + n.g * 0.38;
        float d = cov * prof - (1.0 - e) * 0.62; if (d <= 0.0) return 0.0;
        if (k > 0.5) { float f = texture(uN, vec3(w.x, p.y, w.y) / 520.0).g; d -= (1.0 - f) * 0.17 * (1.0 - d); }
        return max(d, 0.0) * (0.6 + 1.4 * uDense);
      }
      void main(){
        vec3 d = skyDir(vUv), T; vec3 col = atmosphere(d, T); float tr = 1.0;
        vec3 sc = sunT(vec3(0.0, RE + 2500.0, 0.0)) * uSunI * 0.052; float mu = dot(d, uSun);
        vec3 amb = uAmb;
        // cirrus
        if (d.y > 0.01 && uCirrus > 0.0) { float t = 8000.0 / (d.y + 0.03); vec2 p = d.xz * t + uWind * 0.4; vec2 q = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6); float w = fbm(q / vec2(2600.0, 700.0) + 1.6 * fbm(q / 5200.0)); float c = smoothstep(0.42, 0.95, w) * uCirrus * smoothstep(0.02, 0.16, d.y); col = mix(col, sc * (0.55 + 0.9 * pow(max(mu, 0.0), 8.0)) + amb * 0.7, c * 0.55); tr *= 1.0 - c * 0.5; }
        if (d.y > 0.004 && uCover > 0.01) {
          vec3 o3 = vec3(0.0, RE, 0.0); float t0 = rs(o3, d, RE + uBase).y, t1 = rs(o3, d, RE + uBase + 1500.0).y; t1 = min(t1, t0 + 9000.0);
          const int N = 44; float ds = (t1 - t0) / float(N), t = t0 + ds * h21(gl_FragCoord.xy); float T2 = 1.0; vec3 L = vec3(0.0); float tw = 0.0;
          float g1 = 0.72, g2 = -0.18; float ph = mix(0.0796 * (1.0 - g1 * g1) / pow(1.0 + g1 * g1 - 2.0 * g1 * mu, 1.5), 0.0796 * (1.0 - g2 * g2) / pow(1.0 + g2 * g2 - 2.0 * g2 * mu, 1.5), 0.45) * 12.57;
          for (int i = 0; i < N; i++) {
            vec3 q = d * t; vec3 p = vec3(q.x, length(q + o3) - RE, q.z); float de = dens(p, 1.0);
            if (de > 0.002) { float ld = 1.0; if (uLourd > 0.0) { vec2 v = (p.xz + uWind); float m = texture(uN, vec3(v / vec2(5200.0, 3300.0), 0.43)).r * 0.6 + texture(uN, vec3(v / 1500.0, 0.17)).g * 0.4; ld = mix(1.0, 0.30 + 1.55 * smoothstep(0.36, 0.72, m), uLourd); }
              float od = 0.0; for (int j = 0; j < 4; j++) { float s = 55.0 * pow(2.1, float(j)); od += dens(p + uSun * s, 0.0) * s * 1.1; }
              float ext = de * 0.011; float h = clamp((p.y - uBase) / 1500.0, 0.0, 1.0);
              float be = max(exp(-od * 0.011), 0.42 * exp(-od * 0.0026)); float pw = 1.0 - 0.72 * exp(-de * 9.0);
              vec3 S = sc * be * pw * ph * 1.35 + amb * (0.55 + 0.75 * h) * ld + uNight * vec3(0.10, 0.075, 0.045) * (1.0 - h) * 0.02;
              float a = 1.0 - exp(-ext * ds); L += T2 * a * S; tw += T2 * a * t; T2 *= 1.0 - a; if (T2 < 0.01) break;
            }
            t += ds;
          }
          float ca = 1.0 - T2; if (ca > 0.001) { float dist = tw / ca; float fade = exp(-dist * (1.6e-5 + uMie * 1.4)); col = mix(col, col * T2 + L, fade); tr *= mix(1.0, T2, fade); }
        }
        o = vec4(col, tr);
      }`, { uSun: { value: this.sun }, uMie: { value: 4e-6 }, uSunI: { value: 22 }, uN: { value: this.noise3 }, uWind: { value: new THREE.Vector2() }, uCover: { value: 0 }, uDense: { value: 0 }, uCirrus: { value: 0 }, uBase: { value: 1300 }, uNight: { value: 0 }, uAmb: { value: new THREE.Color() }, uLourd: { value: 0 } });
    const dg = new THREE.SphereGeometry(1, 48, 32);
    const dm = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false, uniforms: { ...this.read, uSun: { value: this.sun }, uSunCol: { value: this.sunColor }, uNight: { value: 0 }, uTime: { value: 0 }, uEnv: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: `out vec3 vD; uniform float uEnv; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0); if (uEnv < 0.5) p.z = ${r.capabilities.reversedDepthBuffer ? '0.0' : 'p.w'}; gl_Position = p; }`, // au fond : dessiné en dernier, là où rien ne le cache
      fragmentShader: /* glsl */`precision highp float; in vec3 vD; out vec4 o; ${SKY_READ} ${HASH} uniform vec3 uSun, uSunCol; uniform float uNight, uTime, uEnv, uFlash;
        void main(){ vec3 d = normalize(vD); float below = smoothstep(0.0, -0.35, d.y); vec4 s = skyLod(vec3(d.x, max(d.y, 0.0), d.z), 0.0); vec3 c = s.rgb;
          if (uEnv < 0.5) { float m = dot(d, uSun); float disk = smoothstep(0.999945, 0.999975, m); c += uSunCol * (disk * 260.0 + 1.6 * pow(max(m, 0.0), 1800.0) + 0.12 * pow(max(m, 0.0), 90.0)) * s.a * s.a;
            if (uNight > 0.01 && d.y > 0.0) { vec3 q = d * 190.0, id = floor(q); float h = h21(id.xy + id.z * 37.7); vec3 f = fract(q) - 0.5; float st = step(0.988, h) * smoothstep(0.32, 0.0, length(f)) * (0.35 + 0.65 * fract(h * 713.0)); st *= 0.75 + 0.25 * sin(uTime * (2.0 + 6.0 * fract(h * 97.0)) + h * 900.0); c += st * uNight * vec3(0.85, 0.92, 1.0) * 0.55 * s.a * smoothstep(0.0, 0.2, d.y);
              float mw = fbm(d.xz * 3.0 + d.y) * smoothstep(0.35, 0.0, abs(dot(d, normalize(vec3(0.6, 0.35, 0.7))))); c += mw * uNight * vec3(0.012, 0.014, 0.022) * s.a; } }
          c += uFlash * vec3(0.5, 0.55, 0.8) * (1.0 - s.a);
          if (uEnv > 0.5) c = mix(c, vec3(0.02, 0.075, 0.11) * (0.25 + 1.4 * skyLod(vec3(0.0, 1.0, 0.0), 6.0).g), below);
          o = vec4(c, 1.0); }`,
    });
    this.dome = new THREE.Mesh(dg, dm); this.dome.frustumCulled = false; this.dome.renderOrder = 10;
    const em = dm.clone(); em.uniforms = { ...dm.uniforms, uEnv: { value: 1 } }; const ed = new THREE.Mesh(dg, em); ed.frustumCulled = false; this.envScene.add(ed);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.light.castShadow = true; { const n = quality ? 2048 : 1024; this.light.shadow.mapSize.set(n, n); }
  }

  /** Latitude et midi solaire du lieu. */ place = { lat: 43.26, noon: 13.65 };
  /** Position du soleil, à la mi-juin par défaut. */
  setTime(hour: number, dayOfYear = 165) {
    this.hour = hour; const dec = 23.44 * DEG * Math.sin(2 * Math.PI * (dayOfYear - 81) / 365), lat = this.place.lat * DEG, H = (hour - this.place.noon) * 15 * DEG;
    const sy = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H), east = -Math.cos(dec) * Math.sin(H), north = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H);
    this.sun.set(east, sy, -north).normalize(); this.night = smooth(-0.02, -0.2, sy);
  }
  /** Transmittance du soleil au sol, calculée comme dans le shader. */
  private transmittance(y: number) {
    const mie = this.mat.uniforms.uMie.value as number, m = 1 / (Math.max(y, 0) + 0.15 * Math.pow(Math.max(93.885 - Math.acos(clamp(y, -0.04, 1)) / DEG, 0.6), -1.253));
    return [5.8e-6, 13.5e-6, 33.1e-6].map((b, i) => Math.exp(-(b * 8000 + mie * 1.1 * 1200 + [0.65e-6, 1.88e-6, 0.085e-6][i] * 15000) * m));
  }
  private prepare() {
    const u = this.mat.uniforms, s = this.setup; u.uMie.value = lerp(2.2e-6, 2.4e-5, s.haze); u.uCover.value = s.cover; u.uDense.value = s.dense; u.uCirrus.value = s.cirrus; u.uBase.value = s.base; u.uLourd.value = s.lourd ?? 0; u.uNight.value = this.night;
    this.read.uHaze.value = lerp(1.3e-5, 2.4e-4, s.haze ** 1.6);
    const y = this.sun.y, T = this.transmittance(y), day = smooth(-0.055, 0.02, y), shade = 1 - smooth(0.45, 0.95, s.cover) * (0.55 + 0.4 * s.dense);
    this.sunColor.setRGB(T[0], T[1], T[2]).multiplyScalar(day * shade);
    const k = smooth(-0.22, 0.5, y), g = 1 - 0.35 * s.cover * s.dense;
    this.ambient.setRGB(lerp(0.007, 0.34, k), lerp(0.011, 0.46, k), lerp(0.021, 0.66, k)); if (s.cover > 0.4) { const l = this.ambient.g; this.ambient.lerp(new THREE.Color(l, l, l * 1.06), smooth(0.4, 1, s.cover) * 0.8); } this.ambient.multiplyScalar(g);
    (u.uAmb.value as THREE.Color).copy(this.ambient);
    const moon = this.night * 0.42; const lc = this.light.color, li = Math.max(this.sunColor.r, this.sunColor.g, this.sunColor.b);
    if (li > 0.004) { lc.copy(this.sunColor).multiplyScalar(1 / li); this.light.intensity = 4.4 * li; } else { lc.setRGB(0.55, 0.68, 1); this.light.intensity = moon; }
    this.hemi.color.copy(this.ambient); this.hemi.groundColor.setRGB(0.05, 0.12, 0.16).multiplyScalar(this.ambient.g); this.hemi.intensity = 0.55;
  }
  /** Direction de la lumière principale : soleil, ou lune la nuit. */
  get lightDir() { return this.sun.y > -0.03 ? this.sun : MOON; }

  /** Recalcule tout le panorama d'un coup (chargement, changement de météo). */
  refresh() {
    this.prepare(); const t = this.rt[this.cur];
    for (let b = 0; b < 24; b++) this.band(t, b, 24);
    this.mips(t); this.read.uSkyA.value = this.read.uSkyB.value = t.texture; this.read.uSkyMix.value = 0; this.row = 0; this.next = (this.cur + 1) % 3; this.environment();
  }
  private next = 1;
  private band(t: THREE.WebGLRenderTarget, i: number, n: number) {
    (this.mat.uniforms.uWind.value as THREE.Vector2).set(this.windX, this.windZ);
    const y0 = Math.floor(i * this.Hh / n), y1 = Math.floor((i + 1) * this.Hh / n); t.scissorTest = true; t.scissor.set(0, y0, this.W, y1 - y0); draw(this.r, this.mat, t); t.scissorTest = false;
  }
  private mips(t: THREE.WebGLRenderTarget) { const gl = this.r.getContext() as WebGL2RenderingContext, p = this.r.properties.get(t.texture) as { __webglTexture: WebGLTexture }; this.r.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture); gl.generateMipmap(gl.TEXTURE_2D); this.r.state.unbindTexture(); }
  private environment() { const old = this.env; this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: this.W > 2048 ? 256 : 128 }); this.envScene.updateMatrixWorld(); old?.dispose(); this.envAge = 0; this.onEnv?.(this.env.texture); }
  onEnv: ((t: THREE.Texture) => void) | null = null;

  update(dt: number, wx: number, wz: number) {
    this.t += dt; this.windX -= wx * 1.5 * dt; this.windZ -= wz * 1.5 * dt; this.prepare(); this.envAge += dt;
    const dm = (this.dome.material as THREE.ShaderMaterial).uniforms; dm.uNight.value = this.night; dm.uTime.value = this.t; dm.uFlash.value = this.flash;
    // une bande par image, puis fondu vers le panorama terminé
    this.band(this.rt[this.next], this.row, this.bands); this.row++; this.read.uSkyMix.value = Math.min(1, this.row / (this.bands - 1));
    if (this.row >= this.bands) {
      this.mips(this.rt[this.next]); this.read.uSkyA.value = this.read.uSkyB.value; this.read.uSkyB.value = this.rt[this.next].texture; this.read.uSkyMix.value = 0; this.row = 0;
      this.cur = this.next; this.next = this.rt.findIndex(t => t.texture !== this.read.uSkyA.value && t.texture !== this.read.uSkyB.value); if (this.envAge > 6) this.environment();
    }
  }
}
const MOON = new THREE.Vector3(-0.45, 0.62, 0.5).normalize();

/** Bruit 3D répétable : Perlin-Worley (r) et Worley fin (g). */
function cloudNoise() {
  const N = 64, r = rng(42), out = new Uint8Array(N * N * N * 4);
  const cells = (f: number) => { const p = new Float32Array(f * f * f * 3).map(() => r()); return (x: number, y: number, z: number) => { const X = x * f, Y = y * f, Z = z * f, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z); let m = 9; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = ((((c + k + f) % f) * f + ((b + j + f) % f)) * f + ((a + i + f) % f)) * 3, dx = a + i + p[q] - X, dy = b + j + p[q + 1] - Y, dz = c + k + p[q + 2] - Z; m = Math.min(m, dx * dx + dy * dy + dz * dz); } return 1 - Math.min(1, Math.sqrt(m)); }; };
  const value = (f: number) => { const g = new Float32Array(f * f * f).map(() => r()); return (x: number, y: number, z: number) => { const X = x * f, Y = y * f, Z = z * f, a = X | 0, b = Y | 0, c = Z | 0, u = smooth(0, 1, X - a), v = smooth(0, 1, Y - b), w = smooth(0, 1, Z - c), G = (i: number, j: number, k: number) => g[((k % f) * f + (j % f)) * f + (i % f)]; return lerp(lerp(lerp(G(a, b, c), G(a + 1, b, c), u), lerp(G(a, b + 1, c), G(a + 1, b + 1, c), u), v), lerp(lerp(G(a, b, c + 1), G(a + 1, b, c + 1), u), lerp(G(a, b + 1, c + 1), G(a + 1, b + 1, c + 1), u), v), w); }; };
  const w1 = cells(4), w2 = cells(8), w3 = cells(15), v1 = value(5), v2 = value(10), v3 = value(20);
  for (let k = 0, i = 0; k < N; k++) for (let j = 0; j < N; j++) for (let l = 0; l < N; l++, i += 4) {
    const x = l / N, y = j / N, z = k / N, W = w1(x, y, z) * 0.6 + w2(x, y, z) * 0.4, P = v1(x, y, z) * 0.55 + v2(x, y, z) * 0.3 + v3(x, y, z) * 0.15;
    out[i] = 255 * clamp((P * 0.5 + W * 0.62 - 0.22) * 1.35, 0, 1); out[i + 1] = 255 * clamp(w2(x, y, z) * 0.45 + w3(x, y, z) * 0.55, 0, 1); out[i + 3] = 255;
  }
  const t = new THREE.Data3DTexture(out, N, N, N); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
