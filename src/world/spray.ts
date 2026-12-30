import * as THREE from 'three';
import type { Boat } from '../sim/boat.ts';
import { clamp, DEG, lerp } from '../sim/math.ts';
import { STATIONS, STATION_STEP } from '../sim/waves.ts';
import { freeboard, halfAt } from '../sim/ships.ts';
import type { Sky } from './sky.ts';
import type { Wake } from './wake.ts';

/** 0 gouttes filées, 1 brume d'eau, 2 nappe déchirée contre l'étrave */
type Kind = 0 | 1 | 2;
const DRAG = [0.9, 3.0, 1.5], FALL = [9.4, 3.2, 8.6], GROW = [0.25, 1.7, 1.1];
const M = new THREE.Vector3();

/** Embruns : nés là où la coque frappe l'eau, emportés par le vent, ils laissent de l'écume en retombant. */
export class Spray {
  readonly mesh: THREE.Mesh; private p: Float32Array; private v: Float32Array; private k: Float32Array; private life: Float32Array; private i = 0; private alive = 0; private mat: THREE.ShaderMaterial; private at: THREE.InstancedBufferAttribute[]; private debt = 0; private g = new THREE.InstancedBufferGeometry(); private ap: Float32Array; private av: Float32Array; private ak: Float32Array;
  constructor(sky: Sky, foam: THREE.Texture, private wake: Wake, private n = 2200) {
    // p : position et taille ; v : vitesse et opacité ; k : nature, graine, âge, niveau de l'eau
    this.p = new Float32Array(n * 4); this.v = new Float32Array(n * 4); this.k = new Float32Array(n * 4); this.life = new Float32Array(n); this.ap = new Float32Array(n * 4); this.av = new Float32Array(n * 4); this.ak = new Float32Array(n * 4);
    const g = this.g; g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.at = [this.ap, this.av, this.ak].map(a => new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('iP', this.at[0]); g.setAttribute('iV', this.at[1]); g.setAttribute('iK', this.at[2]); g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uS: { value: sky.sunColor }, uA: { value: sky.ambient }, uL: { value: sky.sun }, uF: { value: foam }, uCamV: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */`in vec4 iP, iV, iK; out vec2 q; out vec4 k; out float fa; out float lit; out float wy; uniform vec3 uL;
        void main(){ vec4 c = viewMatrix * vec4(iP.xyz, 1.0); vec3 vv = mat3(viewMatrix) * iV.xyz; vec2 d = vv.xy; float sp = length(d); d = sp > 0.05 ? d / sp : vec2(0.0, 1.0); float a = iK.y * 6.2831; if (iK.x > 0.5) d = normalize(mix(vec2(cos(a), sin(a)), d, iK.x > 1.5 ? 0.65 : 0.25) + 1e-4);
          float len = iK.x < 0.5 ? 1.0 + min(sp * 0.22, 1.5) : iK.x > 1.5 ? 1.25 : 1.05; vec2 e = d * position.y * iP.w * len + vec2(d.y, -d.x) * position.x * iP.w; c.xy += e; c.z += iP.w * 0.3; q = position.xy; k = iK; wy = iP.y + e.y - iK.w; fa = iV.w * (iK.x > 0.5 && iK.x < 1.5 ? smoothstep(3.5, 11.0, -c.z) : smoothstep(0.35, 1.1, -c.z)); vec3 V = normalize(cameraPosition - iP.xyz); lit = pow(max(dot(-V, uL), 0.0), 5.0); gl_Position = projectionMatrix * c; }`,
      fragmentShader: /* glsl */`precision highp float; in vec2 q; in vec4 k; in float fa; in float lit; in float wy; out vec4 o; uniform vec3 uS, uA; uniform sampler2D uF;
        void main(){ float r = length(q); if (r > 1.0) discard; vec2 s = vec2(fract(k.y * 7.13), fract(k.y * 13.7)); float a, body = 1.0;
          if (k.x < 0.5) { vec4 t = texture(uF, q * vec2(0.120, 0.085) + s); float n = t.g * 0.75 + t.b * 0.5; a = smoothstep(0.62 + 0.42 * r + 0.18 * k.z, 0.86 + 0.42 * r + 0.18 * k.z, n + 0.34 * (1.0 - r)); }
          else if (k.x < 1.5) { vec4 t = texture(uF, q * 0.055 + s + k.z * 0.012); a = smoothstep(1.0, 0.15, r) * smoothstep(0.18 + 0.4 * k.z, 0.95, t.b * 0.75 + t.r * 0.45) * 0.42 * smoothstep(-0.05, 0.45, wy); }
          else { vec4 t = texture(uF, q * 0.085 + s); float v = t.r * 0.72 + t.g * 0.34; a = smoothstep(0.34 + 0.62 * k.z + 0.34 * r * r, 0.52 + 0.62 * k.z + 0.36 * r * r, v) * smoothstep(1.0, 0.7, r); body = 0.72 + 0.42 * v; }
          a *= fa; if (a < 0.004) discard; vec3 c = vec3(0.98, 0.97, 0.90) * (uA * 0.92 + uS * (0.62 + 1.7 * lit)) * body; o = vec4(c * a, a); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, kind: Kind, alpha: number, sea: number) { const i = this.i = (this.i + 1) % this.n, j = i * 4; this.p.set([x, y, z, size], j); this.v.set([vx, vy, vz, alpha], j); this.k.set([kind, Math.random(), life, sea], j); this.life[i] = life; }

  /** Embruns de carène : chaque couple de l'avant projette de l'eau selon sa vitesse d'entrée. dens : 1 pour le joueur. */
  hull(b: Boat, m: THREE.Matrix4, dt: number, dens: number) {
    const s = Math.sin(b.heading), c = Math.cos(b.heading), sh = Math.sin(b.heel), ch = Math.cos(b.heel), u = Math.max(0, b.u), at = (a: Float32Array, x: number) => { const f = clamp(x / (STATION_STEP * b.k.l) + 3, 0, STATIONS - 1), i = Math.min(STATIONS - 2, f | 0); return lerp(a[i], a[i + 1], f - i); };
    this.debt = Math.min(this.debt, 40); const N = 11; for (let i = 0; i < N; i++) for (const side of [-1, 1]) {
      const q = (i + Math.random()) / N * 0.40, H = b.spec.hull, x = -H.bow - H.len * q, half = halfAt(H, q), e = at(b.entry, x), sunk = at(b.sunk, x), nf = clamp((halfAt(H, q + 0.012) - half) / (0.012 * H.len), 0, 0.75), l = side * (half + 0.05) + (H.off ? H.tri ? H.off * (i % 3 - 1) : i & 1 ? H.off : -H.off : 0), yl = clamp((sunk + l * sh) / ch, -0.5, 1.5); if (sunk < -0.5 - 0.3 * q) continue;
      const vn = u * nf * 0.92 + Math.max(e, -0.4) * (0.55 + 0.5 * (1 - q * 2)) + side * b.v * 0.6 + side * b.heel * 0.7, I = vn - 0.80; if (I <= 0) continue;
      let k = Math.min(9, (34 * I ** 1.7 + 60 * Math.max(0, e - 0.7) ** 2) * dens * dt); k = Math.floor(k + Math.random()); while (k-- > 0) {
        const R = Math.random(), kind: Kind = R < 0.36 ? 2 : R < 0.36 + 0.14 * Math.min(1, I) ? 1 : 0, P = Math.min(I, 2.4), up = (0.35 + 1.55 * Math.random()) * (0.55 + P) * (kind === 2 ? 0.75 : 1) + Math.max(0, e) * 0.55, out = side * (0.45 + Math.random() * 1.25) * (0.35 + 0.75 * P), f = u * (kind === 2 ? 0.72 : 0.52 + Math.random() * 0.4), yy = Math.min(yl, freeboard(H, q)) + 0.03 + Math.random() * 0.10;
        M.set(l + side * 0.05 * yy, yy, -x).applyMatrix4(m); this.emit(M.x, M.y, M.z, s * f + c * out, up, -c * f + s * out, kind === 0 ? 0.11 + Math.random() * 0.17 * (0.7 + P) : kind === 1 ? 0.22 + 0.25 * P : 0.13 + Math.random() * 0.13 * (0.8 + P), kind === 2 ? 0.28 + Math.random() * 0.3 : kind === 1 ? 0.4 + Math.random() * 0.5 : 0.55 + Math.random() * 0.8, kind, kind === 1 ? 0.4 : 0.8, M.y - yy); }
    }
    // livet sous le vent dans l'eau : elle court sur le passavant
    const lee = Math.sign(b.heel), dip = Math.abs(sh) * b.spec.beam * 0.484 - b.spec.hull.fb1 * 0.78 + at(b.sunk, -0.6); if (dip > 0 && u > 1) { let k = Math.min(6, dip * 90 * u / 3 * dens * dt); k = Math.floor(k + Math.random()); while (k-- > 0) { const H = b.spec.hull, x = (1.9 - Math.random() * 5.2) * b.k.l, h = halfAt(H, (-H.bow - x) / H.len) + H.off + 0.1; M.set(lee * h, H.fb1, -x).applyMatrix4(m); const back = 0.25 + Math.random() * 0.4; this.emit(M.x, M.y, M.z, s * u * back + c * lee * 0.7, 0.5 + Math.random() * 1.1, -c * u * back + s * lee * 0.7, 0.14 + Math.random() * 0.2, 0.35 + Math.random() * 0.45, Math.random() < 0.6 ? 2 : 0, 0.9, M.y - 0.15); } }
  }
  /** Gerbe d'un choc d'étrave, des deux bords. */
  burst(b: Boat, m: THREE.Matrix4, p: number) {
    const s = Math.sin(b.heading), c = Math.cos(b.heading), n = 34 + p * 130 | 0; for (let i = 0; i < n; i++) { const side = Math.random() < 0.5 ? -1 : 1, q = 0.015 + Math.random() ** 1.5 * 0.3, R = Math.random(), kind: Kind = R < 0.3 ? 2 : R < 0.55 ? 1 : 0, up = (1.0 + Math.random() * 3.6) * (0.45 + p * 0.75), out = side * (0.7 + Math.random() * 2.6) * (0.5 + p * 0.6), f = b.u * (0.55 + Math.random() * 0.5); M.set(side * (halfAt(b.spec.hull, q) + 0.08) + (b.spec.hull.off ? Math.sign(Math.random() - 0.5) * b.spec.hull.off : 0), 0.15 + Math.random() * 0.4 * Math.min(1, b.k.l), b.spec.hull.bow + b.spec.hull.len * q).applyMatrix4(m);
      this.emit(M.x, M.y, M.z, s * f + c * out, up, -c * f + s * out, kind === 1 ? 0.35 + 0.4 * p : 0.12 + Math.random() * 0.22 * (0.7 + p), (kind === 1 ? 0.45 : 0.6) + Math.random() * (kind === 1 ? 0.6 : 1.1), kind, kind === 1 ? 0.45 : 0.95, M.y - 0.35); }
  }
  update(dt: number, wx: number, wz: number) {
    const { p, v, k, life, ap, av, ak } = this; let o = 0; for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue; const j = i * 4, L = life[i] -= dt, t = k[j], d = Math.exp(-dt * DRAG[t]); v[j] = wx * 0.7 + (v[j] - wx * 0.7) * d; v[j + 2] = wz * 0.7 + (v[j + 2] - wz * 0.7) * d; v[j + 1] = v[j + 1] * (t === 1 ? d : 1) - FALL[t] * dt; p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt; p[j + 3] *= 1 + dt * GROW[t];
      if (L <= 0) continue; if (p[j + 1] < k[j + 3] - 0.05 && v[j + 1] < 0) { life[i] = 0; if (t !== 1 && Math.random() < 0.4) this.wake.splat(p[j], p[j + 2], p[j + 3] * 2.6 + 0.15, 0.45); continue; }
      const age = 1 - L / k[j + 2], q = o * 4; ap[q] = p[j]; ap[q + 1] = p[j + 1]; ap[q + 2] = p[j + 2]; ap[q + 3] = p[j + 3]; av[q] = v[j]; av[q + 1] = v[j + 1]; av[q + 2] = v[j + 2]; av[q + 3] = v[j + 3] * Math.min(1, L * 5) * Math.min(1, 0.25 + age * 9); ak[q] = t; ak[q + 1] = k[j + 1]; ak[q + 2] = age; ak[q + 3] = k[j + 3]; o++;
    }
    this.alive = o; this.g.instanceCount = o; this.mesh.visible = o > 0; if (o) for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, o * 4); a.needsUpdate = true; }
  }
  get count() { return this.alive; }
}
void DEG;
