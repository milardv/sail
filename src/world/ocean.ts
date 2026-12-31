import * as THREE from 'three';
import { buildSea, CASCADES, restAt, significantHeight, type Cascade, type SeaState } from '../sim/waves.ts';
import { Wind, type Terrain } from '../sim/world.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import { draw, pass } from './pass.ts';
import { CARENE, CARENE_GLSL } from './carene.ts';
import type { Zone } from '../zones.ts';
import type { Sky } from './sky.ts';
import { FOAM_GLSL, foamTexture } from './foam.ts';

/** Finesse de chaque nappe de vagues : au moins quatre points pour la plus courte. */
const N = [128, 128, 128, 192];
/** À travers l'eau claire : bordés, quille et safran du bateau du joueur, de plus en plus bleus avec l'épaisseur d'eau. */
const UNDER = /* glsl */`if (dist < 45.0 && abs(hq.x) < uH0.z + uH2.w + 1.9 && hq.z > uH0.x - 1.3 && hq.z < uH0.x + uH0.y + 1.8 && nv > 0.10) {
            vec3 T = mat3(uHull[0]) * refract(-V, n, 0.752); float t = 0.0, st = 0.07 * uH3.w, hit = -1.0; vec3 q = hq;
            for (int i = 0; i < 9; i++){ float a = t; t += st; st *= 1.42; q = hq + T * t; float s = hullS(q); if (s > 0.002 && s < 0.99 && hullSide(q, s) < 0.0 && q.y > -1.08 * uH0.w) { for (int j = 0; j < 4; j++){ float m = (a + t) * 0.5; q = hq + T * m; if (hullSide(q, hullS(q)) < 0.0) t = m; else a = m; } hit = t; break; } }
            vec3 pc = q.y > 0.13 ? uTop : q.y > 0.075 ? vec3(0.58, 0.55, 0.46) : uPaint; float lit = 0.30 + 0.22 * smoothstep(-0.96 * uH0.w, 0.0, q.y);
            float tk = -hq.x / (abs(T.x) < 1e-4 ? 1e-4 : T.x); if (tk > 0.0 && tk < 7.0 && (hit < 0.0 || tk < hit)) { vec3 k = hq + T * tk; float v = clamp((uKeelY.x - 0.06 - k.y) / max(uKeelY.x - uKeelY.y - 0.31, 0.1), 0.0, 1.0); bool keel = uH2.w == 0.0 && k.y < uKeelY.x && k.y > uKeelY.y && k.z > mix(uKeelZ.x, uKeelZ.z, v) && k.z < mix(uKeelZ.y, uKeelZ.w, v), rud = uH2.w == 0.0 && k.y < uKeelY.z && k.y > uKeelY.w && k.z > uRudZ.x && k.z < uRudZ.y; if (keel || rud) { hit = tk; pc = vec3(0.012, 0.017, 0.022); lit = 0.9; } }
            if (hit > 0.0) { vec3 thru = exp(-vec3(0.62, 0.12, 0.08) * hit * 2.1 - 0.42 * hit) * 0.86; body = mix(body, pc * lum * lit * (0.55 + 0.45 * sh), thru * (1.0 - 0.8 * turb)); } }`;

export class Ocean {
  sea: Cascade[] = []; readonly mesh: THREE.Mesh; readonly mat: THREE.ShaderMaterial; readonly shared: Record<string, THREE.IUniform>;
  private spectra: THREE.ShaderMaterial[] = []; private rts: THREE.WebGLRenderTarget[][]; private flip = 0; private gustTex: THREE.DataTexture; private shelterTex: THREE.DataTexture;

  constructor(private r: THREE.WebGLRenderer, sky: Sky, wind: Wind, terrain: Terrain, reflect: THREE.Texture, light = false) {
    const mk = (n: number) => new THREE.WebGLRenderTarget(n, n, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
    this.rts = CASCADES.map((_, i) => [mk(N[i]), mk(N[i])]);
    this.spectra = CASCADES.map((c, i) => pass(/* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
      uniform vec4 uW[${c.count}]; uniform float uO[${c.count}]; uniform float uT, uDt, uFoam, uFlou, uL, uChop, uRaide; uniform sampler2D uPrev;
      void main(){ vec2 x = vUv * uL; vec3 D = vec3(0.0); vec2 S = vec2(0.0); vec3 J = vec3(0.0);
        for (int i = 0; i < ${c.count}; i++){ vec4 w = uW[i]; vec2 k = w.xy; float p = dot(k, x) - uO[i] * uT + w.w, C = cos(p) * w.z, s = sin(p) * w.z, il = 1.0 / length(k); D += vec3(-k.x * il * s, C, -k.y * il * s); S -= k * s; J -= vec3(k.x * k.x, k.y * k.y, k.x * k.y) * il * C; }
        J *= uChop; float jac = (1.0 + J.x) * (1.0 + J.y) - J.z * J.z;
        float f = texture(uPrev, vUv).z * exp(-uDt * ${i === 0 ? '0.22' : '0.5'}); f = max(f, smoothstep(uFoam, uFoam - uFlou, jac));
        if (uRaide > 0.0) S = mix(S, vec2((1.0 + J.y) * S.x - J.z * S.y, (1.0 + J.x) * S.y - J.z * S.x) / max(jac, 0.30), uRaide); // pente vraie d'une crête pincée
        o0 = vec4(D.x * uChop, D.y, D.z * uChop, jac); o1 = vec4(S, f, dot(S, S)); }`,
      { uL: { value: c.size }, uW: { value: [] }, uO: { value: [] }, uT: { value: 0 }, uDt: { value: 0.016 }, uFoam: { value: 0.5 }, uFlou: { value: 0.42 }, uChop: { value: 0.82 }, uRaide: { value: 0 }, uPrev: { value: null } }));

    this.gustTex = new THREE.DataTexture(wind.tex, Wind.n, Wind.n); this.gustTex.wrapS = this.gustTex.wrapT = THREE.RepeatWrapping; this.gustTex.magFilter = THREE.LinearFilter; this.gustTex.minFilter = THREE.LinearMipmapLinearFilter; this.gustTex.generateMipmaps = true; this.gustTex.needsUpdate = true;
    this.shelterTex = new THREE.DataTexture(wind.shelter, wind.shelterN, wind.shelterN); this.shelterTex.magFilter = this.shelterTex.minFilter = THREE.LinearFilter; this.shelterTex.needsUpdate = true;
    this.shared = {
      uL0: { value: new THREE.Vector2(CASCADES[0].size, CASCADES[0].size / N[0]) }, uD: { value: this.rts.map(a => a[0].textures[0]) }, uS: { value: this.rts.map(a => a[0].textures[1]) },
      uGust: { value: this.gustTex }, uShelter: { value: this.shelterTex }, uGustOff: { value: new THREE.Vector2() }, uGustAmp: { value: 0.3 }, uWorld: { value: terrain.info.size }, uTime: { value: 0 },
      uWake: { value: null }, uWakeB: { value: null }, uWakeBox: { value: new THREE.Vector4(0, 0, 1, 0) },
    };
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, lights: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...sky.read, ...this.shared,
        uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient }, uDepth: { value: null }, uK: { value: new THREE.Vector3(0.36, 0.062, 0.040) }, uDeep: { value: new THREE.Vector3(0.0045, 0.034, 0.062) }, uBed: { value: new THREE.Vector3(0.50, 0.46, 0.34) }, uRia: { value: new THREE.Vector2(-1e6, -1e6 + 1) }, uWindK: { value: 0.4 }, uReflect: { value: reflect }, uReflectOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
        ...CARENE, uHull: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] }, uHullC: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, uHullN: { value: 0 }, uFoamT: { value: foamTexture(r) }, uPaint: { value: new THREE.Color('#e4492a').multiplyScalar(0.62) }, uTop: { value: new THREE.Color('#12303f') }, uCreux: { value: 1 }, uLarge: { value: 0 }, uVent: { value: new THREE.Vector2(0, 1) }, uNight: { value: 0 }, uMoon: { value: new THREE.Vector3(-0.45, 0.62, 0.5).normalize() }, uRain: { value: 0 }, uLow: { value: 0 } },
      vertexShader: /* glsl */`
        #include <common>
        #include <shadowmap_pars_vertex>
        uniform sampler2D uD[4]; uniform sampler2D uShelter; uniform sampler2D uWake; uniform vec4 uWakeBox; uniform float uWorld; uniform vec2 uL0;
        out vec2 vP; out vec3 vW; out float vAmp; out float vH;
        void main(){
          vec2 p = (modelMatrix * vec4(position, 1.0)).xz; float d = distance(p, cameraPosition.xz), cell = max(d * 0.026, 0.05);
          float a = texture(uShelter, p / uWorld + 0.5).g; if (max(abs(p.x), abs(p.y)) > uWorld * 0.499) a = 1.0;
          vec3 D = textureLod(uD[0], p / uL0.x, log2(max(cell / uL0.y, 1.0))).xyz + textureLod(uD[1], p / 97.0, log2(max(cell / 0.76, 1.0))).xyz * smoothstep(900.0, 300.0, d);
          if (d < 90.0) D += textureLod(uD[2], p / 23.0, log2(max(cell / 0.18, 1.0))).xyz * smoothstep(90.0, 40.0, d);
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
        ${SKY_READ} ${AERIAL} ${HASH} ${CARENE_GLSL} ${FOAM_GLSL}
        uniform sampler2D uS[4]; uniform sampler2D uGust, uShelter, uWake, uWakeB, uDepth, uReflect; uniform vec3 uHullC[6], uPaint, uTop, uK, uDeep, uBed; uniform vec2 uRia; uniform vec4 uWakeBox; uniform vec2 uGustOff, uRes, uL0; uniform float uCreux, uLarge; uniform vec2 uVent; uniform float uGustAmp, uWorld, uTime, uWindK, uReflectOn, uNight, uRain; uniform vec3 uSunDir, uSunCol, uAmb, uMoon; uniform mat4 uHull[6]; uniform int uHullN;
        void main(){
          vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
          float edge = 9.0, edgeV = 0.0, edgeS = 0.0; vec3 hq = vec3(99.0); // coque voisine : découpe, contact
          if (dist < 260.0) for (int i = 0; i < 6; i++){ if (i >= uHullN) break; vec2 dc = vW.xz - uHullC[i].xy; if (dot(dc, dc) > uH3.z * uH3.z) continue; vec3 q = (uHull[i] * vec4(vW, 1.0)).xyz; float s = hullS(q), e = hullSide(q, s);
            if (s > 0.0 && s < 0.995 + uRudZ.z * clamp(1.15 - q.y / uH2.x, 0.0, 1.6) && e < -0.02 && q.y > -1.15 * uH0.w) discard; e = max(e, max(-s, s - 1.0) * uH0.y); if (e < edge){ edge = e; edgeV = uHullC[i].z; edgeS = s; } if (i == 0) hq = q; }
          float gust = (texture(uGust, (vP - uGustOff) / 1500.0).r - 0.42) * 2.1 + (texture(uGust, (vP - uGustOff) / 1500.0).b - 0.5) * 0.35;
          float shel = texture(uShelter, vP / uWorld + 0.5).r; float w = clamp(uWindK * (1.0 + 1.5 * uGustAmp * gust) * shel, 0.0, 1.6);
          vec4 s0 = texture(uS[0], vP / uL0.x), s1 = texture(uS[1], vP / 97.0), s2 = texture(uS[2], vP / 23.0), s3 = texture(uS[3], vP / 5.3);
          vec2 p4 = mat2(0.8, 0.6, -0.6, 0.8) * vP / 1.63, gx = dFdx(p4), gy = dFdy(p4); vec4 s4 = dist < 40.0 ? textureGrad(uS[3], p4, gx, gy) : vec4(0.0);
          float rip = smoothstep(0.05, 0.5, w) * (0.55 + 0.75 * w), a2 = vAmp * (0.45 + 0.65 * min(w * 1.4, 1.2)), a4 = rip * 0.42 * smoothstep(40.0, 4.0, dist);
          vec2 S = (s0.xy + s1.xy) * vAmp + s2.xy * a2 + s3.xy * rip + mat2(0.8, -0.6, 0.6, 0.8) * s4.xy * a4;
          float var = max(s0.w - dot(s0.xy, s0.xy), 0.0) * vAmp * vAmp + max(s1.w - dot(s1.xy, s1.xy), 0.0) * vAmp * vAmp + max(s2.w - dot(s2.xy, s2.xy), 0.0) * a2 * a2 + max(s3.w - dot(s3.xy, s3.xy), 0.0) * rip * rip;
          float wakeF = 0.0, turb = 0.0; vec2 wu = (vP - uWakeBox.xy) * uWakeBox.z + 0.5;
          if (all(greaterThan(wu, vec2(0.004))) && all(lessThan(wu, vec2(0.996)))) { vec4 k = texture(uWake, wu), k2 = texture(uWakeB, wu); S *= 1.0 - 0.5 * k2.g; S += k.yz; wakeF = k2.r; turb = k2.g; // l'eau brassée est lisse, ridée de petits remous
            if (dist < 45.0 && turb > 0.02) { vec2 e = vec2(0.012, 0.0), rp = vP / 2.3 + s2.xy * 0.05; float r0 = texture(uFoamT, rp).b; S += (vec2(texture(uFoamT, rp + e).b, texture(uFoamT, rp + e.yx).b) - r0) * 3.2 * turb * (1.0 - 0.5 * turb) * smoothstep(45.0, 12.0, dist); } }
          if (uRain > 0.0 && dist < 60.0) { vec2 rp = vP * 3.2, id = floor(rp); float tt = fract(uTime * 1.7 + h21(id) * 7.0); vec2 c = fract(rp) - 0.5; float rr = length(c), ring = sin((rr - tt * 0.5) * 60.0) * smoothstep(0.08, 0.0, abs(rr - tt * 0.5)) * (1.0 - tt); S += c / max(rr, 0.02) * ring * 0.5 * uRain * smoothstep(60.0, 15.0, dist); }
          vec3 n = normalize(vec3(-S.x, 1.0, -S.y)); float nv = dot(n, V); if (nv < 0.03) { n = normalize(n + V * (0.03 - nv)); nv = 0.03; }
          float sig2 = 0.0009 + 2.0 * var * 0.5 + 0.0025 * w; float rough = sqrt(sig2);
          float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 11.0 * rough * smoothstep(0.35, 0.0, nv)); F = min(F, 1.0);
          vec3 R = reflect(-V, n); R.y = abs(R.y) + rough * 0.22; R = normalize(R); float lod = clamp(3.2 + log2(rough * 9.0 + 0.05) * 1.25, 0.0, 7.0);
          vec4 sk = skyLod(R, lod); vec3 refl = sk.rgb;
          float sh = 1.0; float occ = 1.0 - 0.42 * exp(-max(edge, 0.0) * 3.2); // l'eau tout contre la coque voit moins de ciel
          #if NUM_DIR_LIGHT_SHADOWS > 0
            if (dist < 90.0) sh = getShadowMask();
          #endif
          vec2 rl = relief(vP); sh *= rl.x; // l'ombre des falaises court sur l'eau
          // reflet plan : bateau, falaises, arbres et maisons, étirés par le clapot
          if (uReflectOn > 0.5) { vec2 suv = gl_FragCoord.xy / uRes + vec2(n.x * viewMatrix[0][0] + n.z * viewMatrix[2][0], -abs(n.x * viewMatrix[0][2] + n.z * viewMatrix[2][2])) * vec2(0.16, 0.22); suv.y = 1.0 - suv.y; vec4 b = textureLod(uReflect, suv, clamp(0.6 + rough * 9.0, 0.0, mix(3.0, 4.2, smoothstep(60.0, 400.0, dist)))); refl = mix(refl, b.rgb / max(b.a, 0.001), clamp(b.a, 0.0, 1.0)); }
          vec3 L = uSunDir; vec3 Hh = normalize(L + V); float hn = max(dot(Hh, n), 0.001), t2 = (1.0 - hn * hn) / (hn * hn); float Ds = exp(-t2 / sig2) / (3.14159 * sig2 * hn * hn * hn * hn);
          float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(Hh, V), 0.0), 5.0); vec3 spec = uSunCol * 7.0 * Ds * Fh / (4.0 * max(nv, 0.08)) * step(0.0, L.y) * sh; spec = min(spec, vec3(60.0)) * sk.a;
          if (uNight > 0.05) { vec3 Hm = normalize(uMoon + V); float hm = max(dot(Hm, n), 0.001), tm = (1.0 - hm * hm) / (hm * hm); spec += vec3(0.5, 0.62, 0.9) * 0.10 * uNight * min(exp(-tm / sig2) / (3.14159 * sig2 * hm * hm * hm * hm) * 0.03 / max(nv, 0.08), 40.0); }
          // couleur propre : bleu profond au large, turquoise sur les petits fonds, crêtes translucides
          float dep = texture(uDepth, vP / uWorld + 0.5).r * 60.0; if (max(abs(vP.x), abs(vP.y)) > uWorld * 0.498) dep = 60.0; dep = max(dep + vH * 0.5, 0.0);
          vec3 lum = uAmb * 1.15 * mix(0.55, 1.0, rl.y) + uSunCol * max(L.y, 0.0) * 2.1 * mix(0.55, 1.0, sh);
          float ria = clamp((vP.y - uRia.x) / (uRia.y - uRia.x), 0.0, 1.0); vec3 K = mix(uK, vec3(0.62, 0.36, 0.52), ria); float path = dep * (1.0 + 0.7 / max(V.y + 0.35, 0.35));
          vec3 bed = vec3(0.1, 0.12, 0.08); float caus = 1.0;
          if (dep < 24.0) { float posi = smoothstep(0.42, 0.60, fbm(vP / 46.0) + 0.12 * smoothstep(3.0, 9.0, dep)); bed = mix(mix(uBed, vec3(0.21, 0.19, 0.13), ria), vec3(0.055, 0.085, 0.050), posi * smoothstep(1.2, 3.0, dep) * (1.0 - ria)); }
          if (dep < 9.0 && dist < 220.0) { float cb = min(texture(uFoamT, vP * 0.07 + n.xz * 0.24 + uTime * 0.011).a, texture(uFoamT, vP * 0.083 - n.zx * 0.2 - uTime * 0.013).a); caus = 1.0 + 0.55 * smoothstep(9.0, 0.6, dep) * smoothstep(220.0, 90.0, dist) * (cb * 3.4 - 0.45); }
          vec3 deep = mix(uDeep * mix(vec3(1.2), vec3(2.0, 2.4, 3.9), nv * nv), vec3(0.020, 0.036, 0.022), ria); vec3 body = deep * (1.0 - exp(-K * path)) + bed * caus * exp(-K * path) * 0.42; body += mix(vec3(0.0, 0.021, 0.022), vec3(0.006, 0.014, 0.008), ria) * exp(-dep * 0.05);
          float crest = clamp(vH * 0.55 * uCreux + 0.25, 0.0, 1.6) * vAmp; float back = pow(max(dot(V, -normalize(L + n * 0.35)), 0.0), 2.4);
          vec3 sss = vec3(0.012, 0.115, 0.095) * uSunCol * crest * (back * 2.6 + 0.16 * pow(max(1.0 - nv, 0.0), 2.0)) * sh; body = body * lum * occ + sss * mix(2.6, 1.5, ria) + vec3(0.03, 0.115, 0.112) * turb * (0.45 + 0.9 * texture(uFoamT, vP / 9.0).b) * lum * 0.62;
          ${UNDER}
          // écume : moutons, sillage, ressac
          float cap = (s0.z * 0.75 + s1.z) * smoothstep(0.38, 0.72, w) * vAmp; if (uLarge > 0.0) { float dur = smoothstep(1.2, 1.5, uWindK); cap = (s0.z * mix(1.15, 0.34 + 1.05 * smoothstep(0.34, 0.62, fbm(vP / 58.0)), dur) + s1.z * smoothstep(-0.6, 1.2, vH * uCreux)) * uLarge; float tr = smoothstep(1.0, 1.5, uWindK); if (tr > 0.0) { vec2 q = vec2(dot(vP, vec2(uVent.y, -uVent.x)), dot(vP, uVent)); float f = texture(uFoamT, vec2(q.x / 7.0 + 0.35 * sin(q.y / 23.0) / 7.0, q.y / 95.0)).b * 0.6 + texture(uFoamT, vec2(q.x / 17.0, q.y / 210.0)).b * 0.6; cap += tr * 0.30 * smoothstep(0.52, 0.90, f) * smoothstep(0.30, 0.70, fbm(vP / 90.0)) * 1.4; } } float shore = dep > 2.6 ? 0.0 : smoothstep(1.5, 0.05, dep - 0.25 * sin(uTime * 0.7 + fbm(vP / 14.0) * 9.0)) * (0.35 + 0.75 * vAmp) * (1.0 - 0.88 * ria);
          float fa = clamp(cap * 0.95 + wakeF + shore * 0.8, 0.0, 1.0);
          // liseré d'écume que la coque entretient en avançant
          float rim = 0.0; if (edge < 0.9) { float jit = texture(uFoamT, vP / 1.7).b; float sp = clamp(edgeV / 3.2, 0.0, 1.6); rim = smoothstep((0.05 + 0.42 * sp * jit) * (1.0 + 0.9 * smoothstep(0.45, 0.05, edgeS) * sp), 0.0, edge) * (0.22 + 0.62 * sp); fa = max(fa, clamp(rim * (0.55 + 0.7 * jit), 0.0, 1.0)); }
          fa = min(fa, 0.84); float foam = 0.0, relief = 0.5; if (fa > 0.01) { vec2 fp = vP + s1.xy * 0.5 + s2.xy * 0.25; foam = foamAt(fp, fa, relief); if (dist < 40.0) { vec2 ld = normalize(L.xz + 1e-4) * 0.05; relief += (relief - texture(uFoamT, (fp + ld) / 5.3).r * 0.434 - texture(uFoamT, mat2(0.78, 0.63, -0.63, 0.78) * (fp + ld) / 1.9 + 0.31).r * 0.266 - 0.15) * 1.5 * smoothstep(40.0, 15.0, dist); relief = clamp(relief, 0.0, 1.3); } foam = mix(mix(fa * fa * 0.75, fa * (0.30 + 0.62 * fa), uLarge * smoothstep(1.2, 1.5, uWindK)), foam, smoothstep(260.0, 60.0, dist)); }
          vec3 col = mix(body, refl, F) + spec * (1.0 - foam); vec3 fc = mix(vec3(0.50, 0.70, 0.72), vec3(0.90, 0.92, 0.92), smoothstep(0.15, 0.75, foam * (0.4 + 0.6 * fa))) * (uAmb * 0.85 + uSunCol * (0.25 + 0.75 * max(dot(n, L), 0.0)) * 1.05 * sh) * (0.70 + 0.42 * relief) * mix(1.0, occ, 0.5);
          col = mix(col, fc, foam * 0.94); o = vec4(aerial(col, vW, cameraPosition), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(polarGrid(light), this.mat); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 2;
  }

  /** cambrure où la crête part au vent : seuil et passage */ casse: [number, number] = [0.5, 0.3];
  setSea(s: SeaState) {
    this.sea = buildSea(s); const L = this.sea[0].size, n = s.large ? 2 * N[0] : N[0]; (this.shared.uL0.value as THREE.Vector2).set(L, L / n); this.spectra[0].uniforms.uL.value = L; if (this.rts[0][0].width !== n) this.rts[0].forEach(t => t.setSize(n, n)); this.mat.uniforms.uCreux.value = Math.min(1, 2.2 / significantHeight(this.sea)); const kt = s.wind / 0.5144; const foam = Math.max(0.05, Math.min(0.72, 0.16 + kt * 0.0205));
    this.sea.forEach((c, i) => { const u = this.spectra[i].uniforms; u.uW.value = Array.from({ length: c.count }, (_, k) => new THREE.Vector4(...c.data.slice(k * 4, k * 4 + 4))); u.uO.value = Array.from(c.omega); u.uFoam.value = i === 0 ? foam + 0.1 : foam; u.uFlou.value = 0.42; u.uChop.value = c.chop; u.uRaide.value = s.large && i < 2 ? 1 : 0; });
    // au large, les longues crêtes déferlent : le seuil suit la cambrure de la mer du jour
    const U = this.mat.uniforms; U.uLarge.value = s.large ? Math.min(1, Math.max(0, (kt - 9) / 12)) : 0; (U.uVent.value as THREE.Vector2).set(-Math.sin(s.windDir), Math.cos(s.windDir)); if (s.large) { const c = this.sea[0]; let v = 0; for (let i = 0; i < c.count; i++) v += (Math.hypot(c.data[i * 4], c.data[i * 4 + 1]) * c.data[i * 4 + 2]) ** 2 / 2; const e = c.chop * Math.sqrt(v), u = this.spectra[0].uniforms; u.uFoam.value = 1 - e * Math.max(1.0, 2.5 - kt * 0.036); u.uFlou.value = e * (kt > 38 ? Math.max(0.95, 1.5 - (kt - 38) * 0.055) : 1.5); this.casse = [1 - e * 1.1, e * 1.1]; }
  }
  get foam(): THREE.Texture { return this.mat.uniforms.uFoamT.value; }
  /** Fonds et couleur de l'eau de la zone. */
  setWorld(t: Terrain, w: Zone['water']) { const u = this.mat.uniforms, old = u.uDepth.value as THREE.Texture | null; old?.dispose(); u.uDepth.value = depthTexture(t); this.shared.uWorld.value = t.info.size; (u.uK.value as THREE.Vector3).fromArray(w.K); (u.uDeep.value as THREE.Vector3).fromArray(w.deep); (u.uBed.value as THREE.Vector3).fromArray(w.bed); (u.uRia.value as THREE.Vector2).fromArray(w.ria); }
  shelterChanged() { this.shelterTex.needsUpdate = true; }
  update(t: number, dt: number, cam: THREE.Camera, wind: Wind) {
    const f = this.flip, g = f ^ 1; this.flip = g;
    this.spectra.forEach((m, i) => { m.uniforms.uT.value = t; m.uniforms.uDt.value = dt; m.uniforms.uPrev.value = this.rts[i][f].textures[1]; draw(this.r, m, this.rts[i][g]); (this.shared.uD.value as THREE.Texture[])[i] = this.rts[i][g].textures[0]; (this.shared.uS.value as THREE.Texture[])[i] = this.rts[i][g].textures[1]; });
    this.shared.uTime.value = t; (this.shared.uGustOff.value as THREE.Vector2).set(((wind.ox % 1500) + 1500) % 1500, ((wind.oz % 1500) + 1500) % 1500); this.shared.uGustAmp.value = wind.gust; this.mat.uniforms.uWindK.value = Math.min(wind.mean / 13, 1.5);
    const o = restAt(this.sea, cam.position.x, cam.position.z, t, wind.shelterAt(cam.position.x, cam.position.z, 1)); this.mesh.position.set(o.x, 0, o.z); this.aim(cam as THREE.PerspectiveCamera); this.mesh.updateMatrixWorld();
  }
  private v = new THREE.Vector3(); private q = new THREE.Quaternion();
  /** Oriente la grille par pas entiers et ne garde que l'éventail visible. */
  private aim(cam: THREE.PerspectiveCamera) {
    const P = cam.projectionMatrix.elements, v = this.v, Q = this.q.setFromRotationMatrix(cam.matrixWorld), g = this.mesh.geometry; v.set(0, 0, -1).applyQuaternion(Q); const az = Math.atan2(v.x, v.z); let half = Math.hypot(v.x, v.z) < 0.15 ? Math.PI : 0;
    for (const x of [-1, 1]) for (const y of [-1, 1]) { v.set(x / P[0], y / P[5], -1).applyQuaternion(Q); const d = Math.atan2(v.x, v.z) - az; half = Math.max(half, Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))); }
    v.set(0, -1, 0).applyQuaternion(Q.invert()); if (v.z < 0 && Math.abs(v.x / v.z) * P[0] < 1.15 && Math.abs(v.y / v.z) * P[5] < 1.15) half = Math.PI;
    const st = 2 * Math.PI / SECTORS, n = Math.min(SECTORS, 2 * Math.ceil((half + 0.26) / st)); this.mesh.rotation.y = Math.round((az - n * st / 2) / st) * st; g.setDrawRange(0, CORE * SECTORS * 6 + SECTORS * 3 + n * PER_SECTOR);
  }
}

/** Grille polaire centrée sur la caméra : fine à côté, jusqu'à l'horizon. */
let SECTORS = 320, PER_SECTOR = 0; const CORE = 26;
function polarGrid(light: boolean) {
  SECTORS = light ? 240 : 320; const fin = light ? 1.35 : 1;
  // pas radial : large sous les pieds, 3 % de la distance là où passe la coque, puis de plus en plus lâche
  const radii = [0.35]; for (let r = 0.35; r < 60000;) { const g = r < 2.2 ? 0.13 : r < 34 ? 0.032 * fin : r < 160 ? 0.05 * fin : r < 3000 ? 0.085 : 0.3; radii.push(r *= 1 + g); }
  const A = SECTORS, R = radii.length, pos = new Float32Array((A * R + 1) * 3), idx = new Uint32Array(A * (R - 1) * 6 + A * 3); pos.set([0, 0, 0], 0);
  for (let r = 0, i = 3; r < R; r++) { const rad = radii[r]; for (let a = 0; a < A; a++, i += 3) { const t = (a + (r & 1) * 0.5) / A * Math.PI * 2; pos[i] = Math.sin(t) * rad; pos[i + 2] = Math.cos(t) * rad; } }
  let k = 0; for (let a = 0; a < A; a++) { idx[k++] = 0; idx[k++] = 1 + a; idx[k++] = 1 + (a + 1) % A; }
  // le cœur, tout autour des pieds, puis le reste rangé par secteur
  PER_SECTOR = (R - 1 - CORE) * 6; const quad = (r: number, a: number) => { const p = 1 + r * A + a, q = 1 + r * A + (a + 1) % A, s = p + A, t = q + A; if (r & 1) { idx.set([p, s, t, p, t, q], k); } else { idx.set([p, s, q, q, s, t], k); } k += 6; };
  for (let r = 0; r < CORE; r++) for (let a = 0; a < A; a++) quad(r, a); for (let a = 0; a < A; a++) for (let r = CORE; r < R - 1; r++) quad(r, a);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); return g;
}
/** Profondeur sur 60 m, un octet, 11 m par point. */
function depthTexture(t: Terrain) {
  if (t.info.n < 4097) { const x = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat); x.unpackAlignment = 1; x.needsUpdate = true; return x; }
  const n = 2048, d = new Uint8Array(n * n), m = t.info.n; for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) { const v = -t.h[j * 2 * m + k * 2] * 0.1; d[i] = v <= 0 ? 0 : Math.min(255, v / 60 * 255); }
  const x = new THREE.DataTexture(d, n, n, THREE.RedFormat); x.magFilter = THREE.LinearFilter; x.minFilter = THREE.LinearMipmapLinearFilter; x.generateMipmaps = true; x.unpackAlignment = 1; x.needsUpdate = true; return x;
}
