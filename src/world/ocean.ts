import * as THREE from 'three';
import { buildSea, CASCADES, CHOP, type Cascade, type SeaState } from '../sim/waves.ts';
import { Wind, type Terrain } from '../sim/world.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import { draw, pass } from './pass.ts';
import type { Sky } from './sky.ts';

const N = 256;
export const HULL_GLSL = /* glsl */`
// demi-largeur de la coque à la flottaison (x : 0 à l'étrave, 1 au tableau)
float hullHalf(float s){ s = clamp(s, 0.0, 1.0); return 1.56 * pow(sin(1.5707963 * pow(s, 0.72)), 0.92) * (1.0 - 0.30 * smoothstep(0.62, 1.0, s)); }`;

export class Ocean {
  sea: Cascade[] = []; readonly mesh: THREE.Mesh; readonly mat: THREE.ShaderMaterial; readonly shared: Record<string, THREE.IUniform>;
  private spectra: THREE.ShaderMaterial[] = []; private rts: THREE.WebGLRenderTarget[][]; private flip = 0; private gustTex: THREE.DataTexture; private shelterTex: THREE.DataTexture;

  constructor(private r: THREE.WebGLRenderer, sky: Sky, wind: Wind, terrain: Terrain, reflect: THREE.Texture) {
    const mk = () => new THREE.WebGLRenderTarget(N, N, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
    this.rts = CASCADES.map(() => [mk(), mk()]);
    this.spectra = CASCADES.map((c, i) => pass(/* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
      uniform vec4 uW[${c.count}]; uniform float uO[${c.count}]; uniform float uT, uDt, uFoam; uniform sampler2D uPrev;
      void main(){ vec2 x = vUv * ${c.size.toFixed(1)}; vec3 D = vec3(0.0); vec2 S = vec2(0.0); vec3 J = vec3(0.0);
        for (int i = 0; i < ${c.count}; i++){ vec4 w = uW[i]; vec2 k = w.xy; float p = dot(k, x) - uO[i] * uT + w.w, C = cos(p) * w.z, s = sin(p) * w.z, il = 1.0 / length(k); D += vec3(-k.x * il * s, C, -k.y * il * s); S -= k * s; J -= vec3(k.x * k.x, k.y * k.y, k.x * k.y) * il * C; }
        J *= ${CHOP}; float jac = (1.0 + J.x) * (1.0 + J.y) - J.z * J.z;
        float f = texture(uPrev, vUv).z * exp(-uDt * ${i === 0 ? '0.22' : '0.5'}); f = max(f, smoothstep(uFoam, uFoam - 0.42, jac));
        o0 = vec4(D.x * ${CHOP}, D.y, D.z * ${CHOP}, jac); o1 = vec4(S, f, dot(S, S)); }`,
      { uW: { value: [] }, uO: { value: [] }, uT: { value: 0 }, uDt: { value: 0.016 }, uFoam: { value: 0.5 }, uPrev: { value: null } }));

    this.gustTex = new THREE.DataTexture(wind.tex, Wind.n, Wind.n); this.gustTex.wrapS = this.gustTex.wrapT = THREE.RepeatWrapping; this.gustTex.magFilter = THREE.LinearFilter; this.gustTex.minFilter = THREE.LinearMipmapLinearFilter; this.gustTex.generateMipmaps = true; this.gustTex.needsUpdate = true;
    this.shelterTex = new THREE.DataTexture(wind.shelter, wind.shelterN, wind.shelterN); this.shelterTex.magFilter = this.shelterTex.minFilter = THREE.LinearFilter; this.shelterTex.needsUpdate = true;
    const depth = depthTexture(terrain);
    this.shared = {
      uD: { value: this.rts.map(a => a[0].textures[0]) }, uS: { value: this.rts.map(a => a[0].textures[1]) },
      uGust: { value: this.gustTex }, uShelter: { value: this.shelterTex }, uGustOff: { value: new THREE.Vector2() }, uGustAmp: { value: 0.3 }, uWorld: { value: terrain.info.size }, uTime: { value: 0 },
      uWake: { value: null }, uWakeBox: { value: new THREE.Vector4(0, 0, 1, 0) },
    };
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, lights: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...sky.read, ...this.shared,
        uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient }, uDepth: { value: depth }, uWindK: { value: 0.4 }, uReflect: { value: reflect }, uReflectOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
        uHull: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] }, uHullN: { value: 0 }, uNight: { value: 0 }, uMoon: { value: new THREE.Vector3(-0.45, 0.62, 0.5).normalize() }, uRain: { value: 0 }, uLow: { value: 0 } },
      vertexShader: /* glsl */`
        #include <common>
        #include <shadowmap_pars_vertex>
        uniform sampler2D uD[4]; uniform sampler2D uShelter; uniform sampler2D uWake; uniform vec4 uWakeBox; uniform float uWorld;
        out vec2 vP; out vec3 vW; out float vAmp; out float vH;
        void main(){
          vec2 p = (modelMatrix * vec4(position, 1.0)).xz; float d = distance(p, cameraPosition.xz), cell = max(d * 0.026, 0.05);
          float a = texture(uShelter, p / uWorld + 0.5).g; if (max(abs(p.x), abs(p.y)) > uWorld * 0.499) a = 1.0;
          vec3 D = textureLod(uD[0], p / 389.0, log2(max(cell / 1.52, 1.0))).xyz + textureLod(uD[1], p / 97.0, log2(max(cell / 0.38, 1.0))).xyz * smoothstep(900.0, 300.0, d);
          if (d < 90.0) D += textureLod(uD[2], p / 23.0, log2(max(cell / 0.09, 1.0))).xyz * smoothstep(90.0, 40.0, d);
          D *= a; D.xz *= smoothstep(9000.0, 3000.0, d); vec2 wu = (p - uWakeBox.xy) * uWakeBox.z + 0.5; if (all(greaterThan(wu, vec2(0.01))) && all(lessThan(wu, vec2(0.99)))) D.y += textureLod(uWake, wu, 0.0).r;
          vec3 w = vec3(p.x + D.x, D.y, p.y + D.z); vP = p; vAmp = a; vH = D.y; vW = w;
          vec4 worldPosition = vec4(w, 1.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
          #include <shadowmap_vertex>
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <packing>
        #include <lights_pars_begin>
        #include <shadowmap_pars_fragment>
        #include <shadowmask_pars_fragment>
        in vec2 vP; in vec3 vW; in float vAmp; in float vH; out vec4 o;
        ${SKY_READ} ${AERIAL} ${HASH} ${HULL_GLSL}
        uniform sampler2D uS[4]; uniform sampler2D uGust, uShelter, uWake, uDepth, uReflect; uniform vec4 uWakeBox; uniform vec2 uGustOff, uRes; uniform float uGustAmp, uWorld, uTime, uWindK, uReflectOn, uNight, uRain; uniform vec3 uSunDir, uSunCol, uAmb, uMoon; uniform mat4 uHull[6]; uniform int uHullN;
        float bubbles(vec2 p){ vec2 i = floor(p), f = fract(p); float m = 1.0, m2 = 1.0; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ vec2 g = vec2(x, y); vec2 q = g + vec2(h21(i + g), h21(i + g + 31.7)) - f; float d = dot(q, q); if (d < m){ m2 = m; m = d; } else m2 = min(m2, d); } return sqrt(m2) - sqrt(m); }
        // dentelle d'écume : cellules déformées par le clapot, plus ou moins refermées
        float foamTex(vec2 p, vec2 warp, float a){ float n = fbm(p * 0.9); vec2 q = p + warp + 0.35 * vec2(n, fbm(p * 2.1 + 9.0)); float b = bubbles(q * 1.9), c = bubbles(q * 6.3 + 4.0); float lace = 1.0 - smoothstep(0.0, (0.12 + 0.7 * a) * (0.35 + 1.3 * n), b), fine = 1.0 - smoothstep(0.0, 0.6, c); float v = n * 0.62 + lace * (0.16 + 0.26 * a) + fine * 0.26; return clamp(smoothstep(1.02 - a, 1.55 - a * 0.95, v), 0.0, 1.0); }
        void main(){
          vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
          if (dist < 260.0) for (int i = 0; i < 6; i++){ if (i >= uHullN) break; vec3 q = (uHull[i] * vec4(vW, 1.0)).xyz; float s = (q.z + 4.75) / 9.3; s -= 0.0301 * pow(1.0 - clamp(s, 0.0, 1.0), 6.0) * (1.0 - q.y / 1.34); if (s > 0.0 && s < 0.995) { // section réelle : la carène se resserre sous la flottaison
              float yk = -0.52 * pow(max(0.0, sin(3.14159 * clamp(s * 0.93 + 0.05, 0.0, 1.0))), 0.75) + 0.10 * smoothstep(0.85, 1.0, s), r = clamp(q.y / min(yk, -0.02), 0.0, 1.0), sa = pow(r, 0.87); if (r < 0.98 && abs(q.x) < hullHalf(s) * pow(max(0.0, 1.0 - sa * sa), 0.36) * 0.985 - 0.02) discard; } }
          float gust = (texture(uGust, (vP - uGustOff) / 1500.0).r - 0.42) * 2.1 + (texture(uGust, (vP - uGustOff) / 1500.0).b - 0.5) * 0.35;
          float shel = texture(uShelter, vP / uWorld + 0.5).r; float w = clamp(uWindK * (1.0 + 1.5 * uGustAmp * gust) * shel, 0.0, 1.6);
          vec4 s0 = texture(uS[0], vP / 389.0), s1 = texture(uS[1], vP / 97.0), s2 = texture(uS[2], vP / 23.0), s3 = texture(uS[3], vP / 5.3);
          vec4 s4 = texture(uS[3], mat2(0.8, 0.6, -0.6, 0.8) * vP / 1.63);
          float rip = smoothstep(0.05, 0.5, w) * (0.55 + 0.75 * w), a2 = vAmp * (0.45 + 0.65 * min(w * 1.4, 1.2)), a4 = rip * 0.42 * smoothstep(40.0, 4.0, dist);
          vec2 S = (s0.xy + s1.xy) * vAmp + s2.xy * a2 + s3.xy * rip + mat2(0.8, -0.6, 0.6, 0.8) * s4.xy * a4;
          float var = max(s0.w - dot(s0.xy, s0.xy), 0.0) * vAmp * vAmp + max(s1.w - dot(s1.xy, s1.xy), 0.0) * vAmp * vAmp + max(s2.w - dot(s2.xy, s2.xy), 0.0) * a2 * a2 + max(s3.w - dot(s3.xy, s3.xy), 0.0) * rip * rip;
          float wakeF = 0.0, turb = 0.0; vec2 wu = (vP - uWakeBox.xy) * uWakeBox.z + 0.5;
          if (all(greaterThan(wu, vec2(0.004))) && all(lessThan(wu, vec2(0.996)))) { vec4 k = texture(uWake, wu); float e = 1.0 / float(textureSize(uWake, 0).x); float hx = texture(uWake, wu + vec2(e, 0.0)).r - texture(uWake, wu - vec2(e, 0.0)).r, hz = texture(uWake, wu + vec2(0.0, e)).r - texture(uWake, wu - vec2(0.0, e)).r; S += vec2(hx, hz) / (2.0 * e / uWakeBox.z); wakeF = k.b; turb = k.a; S *= 1.0 - 0.45 * turb; }
          if (uRain > 0.0 && dist < 60.0) { vec2 rp = vP * 3.2, id = floor(rp); float tt = fract(uTime * 1.7 + h21(id) * 7.0); vec2 c = fract(rp) - 0.5; float rr = length(c), ring = sin((rr - tt * 0.5) * 60.0) * smoothstep(0.08, 0.0, abs(rr - tt * 0.5)) * (1.0 - tt); S += c / max(rr, 0.02) * ring * 0.5 * uRain * smoothstep(60.0, 15.0, dist); }
          vec3 n = normalize(vec3(-S.x, 1.0, -S.y)); float nv = dot(n, V); if (nv < 0.03) { n = normalize(n + V * (0.03 - nv)); nv = 0.03; }
          float sig2 = 0.0009 + 2.0 * var * 0.5 + 0.0025 * w; float rough = sqrt(sig2);
          float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 11.0 * rough * smoothstep(0.35, 0.0, nv)); F = min(F, 1.0);
          vec3 R = reflect(-V, n); R.y = abs(R.y) + rough * 0.22; R = normalize(R); float lod = clamp(3.2 + log2(rough * 9.0 + 0.05) * 1.25, 0.0, 7.0);
          vec4 sk = skyLod(R, lod); vec3 refl = sk.rgb;
          float sh = 1.0;
          #if NUM_DIR_LIGHT_SHADOWS > 0
            if (dist < 90.0) sh = getShadowMask();
          #endif
          // le bateau se reflète autour de lui
          if (uReflectOn > 0.5 && dist < 120.0) { vec2 suv = gl_FragCoord.xy / uRes + vec2(n.x * viewMatrix[0][0] + n.z * viewMatrix[2][0], -abs(n.x * viewMatrix[0][2] + n.z * viewMatrix[2][2])) * vec2(0.16, 0.22); suv.y = 1.0 - suv.y; vec4 b = textureLod(uReflect, suv, clamp(rough * 9.0, 0.0, 3.0)); refl = mix(refl, b.rgb / max(b.a, 0.001), clamp(b.a, 0.0, 1.0)); }
          vec3 L = uSunDir; vec3 Hh = normalize(L + V); float hn = max(dot(Hh, n), 0.001), t2 = (1.0 - hn * hn) / (hn * hn); float Ds = exp(-t2 / sig2) / (3.14159 * sig2 * hn * hn * hn * hn);
          float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(Hh, V), 0.0), 5.0); vec3 spec = uSunCol * 7.0 * Ds * Fh / (4.0 * max(nv, 0.08)) * step(0.0, L.y) * sh; spec = min(spec, vec3(60.0)) * sk.a;
          if (uNight > 0.05) { vec3 Hm = normalize(uMoon + V); float hm = max(dot(Hm, n), 0.001), tm = (1.0 - hm * hm) / (hm * hm); spec += vec3(0.5, 0.62, 0.9) * 0.10 * uNight * min(exp(-tm / sig2) / (3.14159 * sig2 * hm * hm * hm * hm) * 0.03 / max(nv, 0.08), 40.0); }
          // couleur propre : bleu profond au large, turquoise sur les petits fonds, crêtes translucides
          float dep = texture(uDepth, vP / uWorld + 0.5).r * 60.0; if (max(abs(vP.x), abs(vP.y)) > uWorld * 0.498) dep = 60.0; dep = max(dep + vH * 0.5, 0.0);
          vec3 lum = uAmb * 1.15 + uSunCol * max(L.y, 0.0) * 2.1 * mix(0.55, 1.0, sh);
          vec3 K = vec3(0.36, 0.062, 0.040); float path = dep * (1.0 + 0.7 / max(V.y + 0.35, 0.35));
          vec3 bed = vec3(0.1, 0.12, 0.08); float caus = 1.0;
          if (dep < 24.0) { float posi = smoothstep(0.42, 0.60, fbm(vP / 46.0) + 0.12 * smoothstep(3.0, 9.0, dep)); bed = mix(vec3(0.50, 0.46, 0.34), vec3(0.055, 0.085, 0.050), posi * smoothstep(1.2, 3.0, dep)); }
          if (dep < 9.0 && dist < 220.0) { float cb = 1.0 - bubbles(vP * 0.55 + n.xz * 1.9 + s2.xy * 0.8 + uTime * 0.12); caus = 1.0 + 0.4 * smoothstep(9.0, 0.6, dep) * smoothstep(220.0, 90.0, dist) * (cb * cb * cb * 1.7 - 0.6); }
          vec3 deep = vec3(0.0045, 0.034, 0.062); vec3 body = deep * (1.0 - exp(-K * path)) + bed * caus * exp(-K * path) * 0.42; body += vec3(0.0, 0.021, 0.022) * exp(-dep * 0.05);
          float crest = clamp(vH * 0.55 + 0.25, 0.0, 1.6) * vAmp; float back = pow(max(dot(V, -normalize(L + n * 0.35)), 0.0), 3.0);
          vec3 sss = vec3(0.012, 0.115, 0.095) * uSunCol * crest * (back * 2.6 + 0.16 * pow(max(1.0 - nv, 0.0), 2.0)) * sh; body = body * lum + sss * 1.7 + vec3(0.03, 0.10, 0.10) * turb * lum * 0.55;
          // écume : moutons, sillage, ressac
          float cap = (s0.z * 0.75 + s1.z) * smoothstep(0.38, 0.72, w) * vAmp; float shore = dep > 2.6 ? 0.0 : smoothstep(1.5, 0.05, dep - 0.25 * sin(uTime * 0.7 + fbm(vP / 14.0) * 9.0)) * (0.35 + 0.75 * vAmp);
          float fa = clamp(cap * 0.95 + wakeF + shore * 0.8, 0.0, 1.0); float foam = 0.0; if (fa > 0.01) { float near = smoothstep(160.0, 25.0, dist); foam = mix(fa * fa * 0.75, foamTex(vP + s1.xy * 0.8, s3.xy * 0.3 + s2.xy * 0.7, fa), near); }
          vec3 col = mix(body, refl, F) + spec * (1.0 - foam); vec3 fc = vec3(0.86, 0.90, 0.92) * (uAmb * 0.85 + uSunCol * (0.25 + 0.75 * max(dot(n, L), 0.0)) * 1.05 * sh);
          col = mix(col, fc, foam * 0.94); o = vec4(aerial(col, vW, cameraPosition), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(polarGrid(), this.mat); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 2;
  }

  setSea(s: SeaState) {
    this.sea = buildSea(s); const kt = s.wind / 0.5144; const foam = Math.max(0.05, Math.min(0.72, 0.16 + kt * 0.0205));
    this.sea.forEach((c, i) => { const u = this.spectra[i].uniforms; u.uW.value = Array.from({ length: c.count }, (_, k) => new THREE.Vector4(...c.data.slice(k * 4, k * 4 + 4))); u.uO.value = Array.from(c.omega); u.uFoam.value = i === 0 ? foam + 0.1 : foam; });
  }
  shelterChanged() { this.shelterTex.needsUpdate = true; }
  update(t: number, dt: number, cam: THREE.Camera, wind: Wind) {
    const f = this.flip, g = f ^ 1; this.flip = g;
    this.spectra.forEach((m, i) => { m.uniforms.uT.value = t; m.uniforms.uDt.value = dt; m.uniforms.uPrev.value = this.rts[i][f].textures[1]; draw(this.r, m, this.rts[i][g]); (this.shared.uD.value as THREE.Texture[])[i] = this.rts[i][g].textures[0]; (this.shared.uS.value as THREE.Texture[])[i] = this.rts[i][g].textures[1]; });
    this.shared.uTime.value = t; (this.shared.uGustOff.value as THREE.Vector2).set(((wind.ox % 1500) + 1500) % 1500, ((wind.oz % 1500) + 1500) % 1500); this.shared.uGustAmp.value = wind.gust; this.mat.uniforms.uWindK.value = Math.min(wind.mean / 13, 1.5);
    this.mesh.position.set(cam.position.x, 0, cam.position.z); this.mesh.updateMatrixWorld();
  }
}

/** Grille polaire centrée sur la caméra : fine à côté, jusqu'à l'horizon. */
function polarGrid() {
  const A = 300, R = 210, pos = new Float32Array((A * R + 1) * 3), idx = new Uint32Array(A * (R - 1) * 6 + A * 3); pos.set([0, 0, 0], 0);
  for (let r = 0, i = 3; r < R; r++) { const rad = 0.35 * Math.pow(60000 / 0.35, Math.pow(r / (R - 1), 1.0)); for (let a = 0; a < A; a++, i += 3) { const t = (a + (r & 1) * 0.5) / A * Math.PI * 2; pos[i] = Math.sin(t) * rad; pos[i + 2] = Math.cos(t) * rad; } }
  let k = 0; for (let a = 0; a < A; a++) { idx[k++] = 0; idx[k++] = 1 + a; idx[k++] = 1 + (a + 1) % A; }
  for (let r = 0; r < R - 1; r++) for (let a = 0; a < A; a++) { const p = 1 + r * A + a, q = 1 + r * A + (a + 1) % A, s = p + A, t = q + A; if (r & 1) { idx.set([p, s, t, p, t, q], k); } else { idx.set([p, s, q, q, s, t], k); } k += 6; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); return g;
}
/** Profondeur sur 60 m, un octet, 11 m par point. */
function depthTexture(t: Terrain) {
  const n = 2048, d = new Uint8Array(n * n), m = t.info.n; for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) { const v = -t.h[j * 2 * m + k * 2] * 0.1; d[i] = v <= 0 ? 0 : Math.min(255, v / 60 * 255); }
  const x = new THREE.DataTexture(d, n, n, THREE.RedFormat); x.magFilter = THREE.LinearFilter; x.minFilter = THREE.LinearMipmapLinearFilter; x.generateMipmaps = true; x.unpackAlignment = 1; x.needsUpdate = true; return x;
}
