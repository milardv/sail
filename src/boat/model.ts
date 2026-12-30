import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Boat } from '../sim/boat.ts';
import { clamp, DEG, ease, KT, lerp, smooth } from '../sim/math.ts';
import { Sailor, type Look } from './crew.ts';
import { CARENE } from '../world/carene.ts';
import { WET_PARS } from '../world/wet.ts';
import { between, BOOM_L, BOOM_Y, BOW, deckGeometry, DECK_TOP, foilGeometry, hullGeometry, LEN, MAST_Z, Mesher, Rope, sheerHalf, sheerY, sOf, tube } from './shape.ts';
import { at, cabW, fittings, roof, plain, winch as winchGear, type Fine } from './fittings.ts';
import { BUMP, grain, ropeMaps, sailMaps, teakMaps, through } from './matieres.ts';
import { bowTexture, flagTexture, ropeTexture, sailTexture, sternTexture, teakTexture } from './textures.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export interface Kit { teak: THREE.Material; gel: THREE.Material; steel: THREE.Material; alu: THREE.Material; dark: THREE.Material; glass: THREE.Material; wood: THREE.Material; wire: THREE.Material; ropeA: THREE.Material; ropeB: THREE.Material; bottom: THREE.Material; flag: THREE.Material; crew: THREE.Material; yellow: THREE.Material; ropeC: THREE.Material; cloth: THREE.Material; paint: THREE.Material; glow: THREE.Material; geo: Record<string, THREE.BufferGeometry> }
let kit: Kit | null = null, fine: Fine | null = null;
/** Creux du cockpit assombris et, sur le gelcoat, panneaux antidérapants. */
function shade(m: THREE.MeshStandardMaterial, grip = false) { // l'intérieur, sans lumière directe, s'assombrit vers l'avant
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vUp = normal.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying float vUp;').replace('#include <color_fragment>', `#include <color_fragment>
      float inCk = step(1.03, vL.z) * step(vL.z, 4.31) * step(abs(vL.x), 1.0); diffuseColor.rgb *= mix(1.0, mix(0.5, 1.0, smoothstep(0.42, 1.0, vL.y)), inCk); float inCab = step(vL.z, 1.02) * step(-1.3, vL.z) * step(abs(vL.x), 0.57) * step(vL.y, 1.545); diffuseColor.rgb *= mix(1.0, mix(0.16, 0.85, smoothstep(-1.1, 1.0, vL.z)) * mix(0.55, 1.0, smoothstep(0.0, 0.5, vL.y)), inCab);
      ${grip ? `float ax = abs(vL.x), cz = fract((vL.z + 1.3) / 0.74), g = smoothstep(0.93, 0.965, vUp) * smoothstep(0.375, 0.385, ax) * smoothstep(0.80, 0.79, ax) * smoothstep(0.03, 0.045, cz) * smoothstep(0.97, 0.955, cz) * step(-1.3, vL.z) * step(vL.z, 0.92) * step(1.3, vL.y);
      vec2 q = fract(vL.xz * 62.0) - 0.5; float d = smoothstep(0.34, 0.2, length(q)) * smoothstep(0.02, 0.004, fwidth(vL.x)); diffuseColor.rgb *= 1.0 - g * (0.16 - 0.10 * d);` : ''}`);
  }; return m;
}
/** Matériaux et géométries fixes, partagés par tous les bateaux. */
export const hullShape = () => getKit().geo.hull;
export function getKit(): Kit {
  if (kit) return kit; const S = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const deck = deckGeometry(), steel: THREE.BufferGeometry[] = [], alu: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], wire: THREE.BufferGeometry[] = [], wood: THREE.BufferGeometry[] = [], gel: THREE.BufferGeometry[] = [deck.gel], yellow: THREE.BufferGeometry[] = [];
  const edge = (z: number, inb = 0.05) => sheerHalf(sOf(z)) - inb, sy = (z: number) => sheerY(sOf(z)) + 0.05;
  // chandeliers, filières, balcons
  const posts = [-3.35, -1.7, -0.05, 1.6, 3.2]; for (const s of [1, -1]) {
    for (const z of posts) steel.push(between(V(s * edge(z), sy(z) - 0.03, z), V(s * (edge(z) + 0.02), sy(z) + 0.6, z), 0.0125, 8));
    const P = [-4.05, ...posts, 4.0]; for (const h of [0.32, 0.6]) for (let i = 1; i < P.length; i++) wire.push(between(V(s * (edge(P[i - 1]) + 0.02 * h), sy(P[i - 1]) + h, P[i - 1]), V(s * (edge(P[i]) + 0.02 * h), sy(P[i]) + h, P[i]), 0.0045, 5));
    steel.push(between(V(s * edge(-4.05), sy(-4.05) - 0.03, -4.05), V(s * edge(-4.05), sy(-4.05) + 0.6, -4.05), 0.0125, 8), between(V(s * edge(4.0), sy(4) - 0.03, 4.0), V(s * edge(4.0), sy(4) + 0.6, 4.0), 0.0125, 8), between(V(s * edge(4.45), sy(4.45) - 0.03, 4.45), V(s * edge(4.45), sy(4.45) + 0.6, 4.45), 0.0125, 8));
    steel.push(tube([[s * edge(4.0), sy(4) + 0.6, 4.0], [s * edge(4.45), sy(4.4) + 0.6, 4.42], [s * 0.42, sy(4.4) + 0.6, 4.5]], 0.0125, 16), tube([[s * edge(4.0), sy(4) + 0.32, 4.0], [s * edge(4.45), sy(4.4) + 0.32, 4.42], [s * 0.42, sy(4.4) + 0.32, 4.5]], 0.01, 16), between(V(s * 0.42, sy(4.4) - 0.03, 4.5), V(s * 0.42, sy(4.4) + 0.6, 4.5), 0.0125, 8));
    // haubans, barres de flèche, galhaubans, pataras
    const sp1 = V(s * 0.92, 5.35, MAST_Z + 0.22), sp2 = V(s * 0.72, 8.9, MAST_Z + 0.18), ch = V(s * 1.42, 1.12, MAST_Z + 0.24), m = (y: number) => V(s * 0.05, y, MAST_Z);
    wire.push(between(ch, sp1, 0.006, 5), between(sp1, sp2, 0.006, 5), between(sp2, m(DECK_TOP - 0.25), 0.006, 5), between(V(s * 1.38, 1.12, MAST_Z + 0.1), m(5.3), 0.005, 5), between(sp1, m(8.85), 0.004, 5)); alu.push(between(m(5.32), sp1, 0.026, 8, 0.016), between(m(8.88), sp2, 0.024, 8, 0.014));
    wire.push(between(V(0, 5.2, 2.7), V(s * 1.05, 1.1, 4.42), 0.005, 5)); steel.push(between(V(s * 1.42, 1.02, MAST_Z + 0.24), V(s * 1.415, 1.3, MAST_Z + 0.235), 0.013, 6));
    // winchs, taquets, rails de fargue
    const winch = (x: number, y: number, z: number, k: number) => { const w = winchGear(x, y, z, k * 0.9, s > 0 ? Math.PI : 0); steel.push(...w.steel); dark.push(...w.dark); };
    winch(s * 1.07, 1.29, 2.1, 1.15); winch(s * 1.07, 1.29, 3.05, 0.85); winch(s * 0.62, 1.55, 0.72, 0.85);
    wood.push(tube([-0.95, -0.6, -0.2, 0.2, 0.55].map(z => [s * (cabW(z) * 0.78), roof(cabW(z) * 0.78, z) + 0.062, z]), 0.016, 24));
    // hublots de rouf
    const M = new Mesher(), n = 12; const cw = (z: number) => Math.min(lerp(0.34, 1.0, Math.pow(smooth(-2.55, 0.9, z), 0.7)), sheerHalf(sOf(z)) - 0.48), ch2 = (z: number) => lerp(0.02, 0.43, smooth(-2.55, -1.4, z)); let pa = -1, pb = -1; for (let i = 0; i <= n; i++) { const z = lerp(-1.45, 0.7, i / n), w = cw(z), h = ch2(z), y = sheerY(sOf(z)), t = Math.sin(Math.PI * clamp(i / n, 0.02, 0.98)) ** 0.25, lo = 0.52 - 0.24 * t, hi = 0.52 + 0.22 * t, X = (k: number) => s * (w + 0.02 - 0.075 * k + 0.007), Y = (k: number) => y + 0.05 + h * 0.86 * k; const a = M.v(X(lo), Y(lo), z), b = M.v(X(hi), Y(hi), z); if (i) s > 0 ? M.quad(pa, pb, b, a) : M.quad(pb, pa, a, b); pa = a; pb = b; } glass.push(plain(M.build()));
  }
  steel.push(tube([[edge(-4.05), sy(-4.05) + 0.6, -4.05], [0.3, sy(-4.6) + 0.6, -4.55], [0, sy(-4.7) + 0.61, -4.7], [-0.3, sy(-4.6) + 0.6, -4.55], [-edge(-4.05), sy(-4.05) + 0.6, -4.05]], 0.0125, 30), between(V(0, sy(-4.5), -4.5), V(0, sy(-4.6) + 0.6, -4.69), 0.0125, 8));
  wire.push(between(V(0, DECK_TOP, MAST_Z + 0.08), V(0, 5.2, 2.7), 0.006, 5)); alu.push(at(new THREE.CylinderGeometry(0.075, 0.095, DECK_TOP - 1.55, 18, 6), 0, (DECK_TOP + 1.55) / 2, MAST_Z)); const mast = alu[alu.length - 1].getAttribute('position'); for (let i = 0; i < mast.count; i++) mast.setX(i, mast.getX(i) * 0.68);
  dark.push(at(new THREE.CylinderGeometry(0.085, 0.1, 0.16, 18), 0, 1.5, -4.53, 0.3)); // tambour d'enrouleur
  glass.push(at(new THREE.BoxGeometry(0.5, 0.03, 0.5), 0, 1.36, -3.05), at(new THREE.BoxGeometry(0.42, 0.03, 0.36), 0, 1.605, -1.45)); gel.push(plain(at(new THREE.BoxGeometry(0.58, 0.05, 0.58), 0, 1.335, -3.05)));
  const lid = [plain(at(new THREE.BoxGeometry(0.72, 0.06, 0.66), 0, 1.60, 0.72)), plain(at(new THREE.BoxGeometry(0.62, 1.1, 0.02), 0, 1.03, 1.028))]; dark.push(at(new THREE.BoxGeometry(1.0, 0.05, 0.05), 0, 0.93, 2.35), at(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 28), -0.62, 1.27, 1.04, Math.PI / 2), at(new THREE.BoxGeometry(0.62, 0.2, 0.03), 0.63, 1.27, 1.035));
  yellow.push(at(new THREE.TorusGeometry(0.2, 0.062, 10, 26, Math.PI * 1.55), -0.82, 1.5, 4.36, 0.1, 0.25, -1.17 + 0.78));
  steel.push(at(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 8), 0.62, 1.95, 4.52, 0.2));
  const M = (a: THREE.BufferGeometry[]) => mergeGeometries(a.map(plain))!;
  const wireM = S({ color: 0x9aa3a8, metalness: 0.9, roughness: 0.35 });
  return kit = {
    teak: shade(S({ map: teakTexture(), ...teakMaps() })), gel: grain(shade(S({ color: 0xeee9dd, roughness: 0.30 }), true), 'gel', 'step(0.375, abs(vG.x)) * step(abs(vG.x), 0.80) * step(-1.3, vG.z) * step(vG.z, 0.92) * step(1.3, vG.y)'), steel: grain(S({ color: 0xd5dadc, metalness: 1, roughness: 0.17 }), 'metal'), alu: grain(S({ color: 0xc9ced1, metalness: 0.75, roughness: 0.38 }), 'metal'), dark: S({ color: 0x15181b, roughness: 0.5 }), glass: S({ color: 0x0b1216, roughness: 0.06, metalness: 0.4 }), wood: grain(shade(S({ color: 0x8a4b22, roughness: 0.30 })), 'bois'), wire: wireM,
    ropeA: S({ color: 0xffffff, map: ropeTexture('#ece7da', '#c8391f'), ...ropeMaps(), roughness: 0.9 }), ropeB: S({ map: ropeTexture('#ece7da', '#1f4f86'), ...ropeMaps(), roughness: 0.9 }), bottom: S({ color: 0x1d2226, roughness: 0.6 }), flag: S({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.9 }), crew: grain(S({ vertexColors: true, roughness: 0.66 }), 'tissu'), yellow: S({ color: 0xf2b01e, roughness: 0.6 }), ropeC: S({ map: ropeTexture('#ece7da', '#2b7d4c'), ...ropeMaps(), roughness: 0.9 }), cloth: grain(S({ color: 0x1c3a4c, roughness: 0.88, side: THREE.DoubleSide }), 'tissu'), paint: grain(shade(S({ vertexColors: true, roughness: 0.52 })), 'peint'), glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc27a).multiplyScalar(2.2) }),
    geo: { hull: hullGeometry({ top: [], stripe: [], bottom: [] }), teak: deck.teak, gel: M(gel), steel: M(steel), alu: M(alu), dark: M(dark), glass: M(glass), wire: M(wire), wood: M(wood), yellow: M(yellow), lid: M(lid), keel: foilGeometry([-0.75, 1.75, 0.13], [-0.25, 1.15, 0.12], -0.42, -1.72), bulb: at(new THREE.CapsuleGeometry(0.19, 1.3, 8, 16), 0, -1.78, 0.35, Math.PI / 2), rudder: foilGeometry([-0.12, 0.52, 0.13], [-0.08, 0.36, 0.12], -0.22, -1.5) },
  };
}

const NU = 16, NV = 24;
/** Profil de voile le long de la corde : creux, amplitude du faseyement, poche au guindant. */
const PROF = Array.from({ length: NU + 1 }, (_, i) => { const u = i / NU; return 3.05 * Math.pow(u, 0.72) * Math.pow(1 - u, 1.02) * 0.82; }), FLAP = Array.from({ length: NU + 1 }, (_, i) => Math.pow(i / NU, 0.8)), LUFF = Array.from({ length: NU + 1 }, (_, i) => Math.exp(-i / NU * 7) * i / NU * 9);
/** Voile recalculée à chaque image : creux, vrillage, faseyement, ris et enroulement. */
class Sail {
  readonly mesh: THREE.Mesh; private pos: THREE.BufferAttribute; private uvs: THREE.BufferAttribute; belly = 0; private kind: 'main' | 'jib';
  readonly clew = V(0, 0, 0); readonly head = V(0, 0, 0); private tmp = V(0, 0, 0);
  constructor(kind: 'main' | 'jib', mat: THREE.Material) {
    this.kind = kind; const g = new THREE.BufferGeometry(), n = (NU + 1) * (NV + 1); this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.uvs = new THREE.BufferAttribute(new Float32Array(n * 2), 2); g.setAttribute('position', this.pos); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('uv', this.uvs);
    const idx: number[] = []; for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; idx.push(a, b, d, a, d, c); } g.setIndex(idx); this.mesh = new THREE.Mesh(g, mat); this.mesh.castShadow = this.mesh.receiveShadow = true; g.boundingSphere = new THREE.Sphere(V(0, 6.5, -1), 9);
  }
  /** Point de la voile : u du guindant à la chute, v du point d'amure à la drisse. */
  point(u: number, v: number, o: THREE.Vector3) { const a = clamp(u, 0, 1) * NU, b = clamp(v, 0, 1) * NV, i = Math.min(NU - 1, a | 0), j = Math.min(NV - 1, b | 0), k = (q: number, w: number) => this.tmp.fromBufferAttribute(this.pos, w * (NU + 1) + q), f = a - i, g = b - j; o.set(0, 0, 0); o.addScaledVector(k(i, j), (1 - f) * (1 - g)); o.addScaledVector(k(i + 1, j), f * (1 - g)); o.addScaledVector(k(i, j + 1), (1 - f) * g); return o.addScaledVector(k(i + 1, j + 1), f * g); }
  /** Normales par différences sur la grille, bien moins coûteuses que la méthode générale. */
  private normals(P: Float32Array) {
    const A = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, N = A.array as Float32Array, W = (NU + 1) * 3;
    for (let j = 0, k = 0; j <= NV; j++) for (let i = 0; i <= NU; i++, k += 3) {
      const a = i ? k - 3 : k, b = i < NU ? k + 3 : k, c = j ? k - W : k, d = j < NV ? k + W : k, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[c], vy = P[d + 1] - P[c + 1], vz = P[d + 2] - P[c + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z);
      if (l > 1e-9) { N[k] = x / l; N[k + 1] = y / l; N[k + 2] = z / l; } else if (j) N.copyWithin(k, k - W, k - W + 3);
    } A.needsUpdate = true;
  }
  update(dt: number, t: number, angle: number, aoa: number, luff: number, aws: number, ease01: number, reefScale: number, furl: number, hoist: number) {
    const want = clamp(aoa / (9 * DEG), -1, 1) * (1 - luff * 0.75); this.belly = ease(this.belly, want, 7, dt); const B = this.belly, P = this.pos.array as Float32Array, W = this.uvs.array as Float32Array, main = this.kind === 'main';
    const depth = (main ? 0.105 : 0.125) + 0.05 * ease01, twist = B * (main ? 5 + 13 * ease01 : 6 + 15 * ease01) * DEG, f = 7 + aws * 0.75, amp = luff * clamp(aws / 9, 0.05, 1) * (main ? 0.055 : 0.07);
    const Lf = (DECK_TOP - 0.4 - BOOM_Y - 0.12) * (main ? reefScale * hoist : 1);
    for (let j = 0, k = 0; j <= NV; j++) {
      const v = j / NV, w = main ? 1 - (1 - v) * reefScale : v; let lx = 0, ly: number, lz: number, c: number;
      if (main) { ly = BOOM_Y + 0.12 + Lf * v; lz = MAST_Z + 0.1; c = BOOM_L * 0.97 * (Math.pow(Math.max(1 - w, 0), 0.86) * 0.96 + 0.04) + 0.12 * w; }
      else { ly = lerp(1.62, DECK_TOP - 0.75, v); lz = lerp(-4.5, MAST_Z - 0.18, v * 0.985); c = 4.75 * Math.max(0, 1 - v - furl) * (1 + 0.03 * Math.sin(Math.PI * v)); }
      const row = B * depth * c * (0.55 + 0.45 * Math.min(1, 3 * v + 0.35)), pouch = B * luff * (1 - luff) * 1.6 * depth * c, shake = amp > 1e-4; const a = angle + twist * (main ? v : v * 0.9), sa = Math.sin(a), ca = Math.cos(a);
      for (let i = 0; i <= NU; i++, k++) {
        const u = i / NU; let off = row * PROF[i] - pouch * LUFF[i];
        if (shake) off += amp * c * FLAP[i] * (Math.sin(7.5 * u - t * f + v * 4.0) + 0.5 * Math.sin(13 * u - t * f * 1.7 + v * 9));
        const drop = main ? 0 : -0.28 * u * (1 - v) + 0.5 * u * (1 - v) * (1 - v), foot = main ? 0 : -0.16 * Math.sin(Math.PI * u) * Math.max(0, 1 - v * 6);
        P[k * 3] = lx + sa * c * u + ca * off; P[k * 3 + 1] = ly + drop + foot; P[k * 3 + 2] = lz + ca * c * u - sa * off; W[k * 2] = main ? u : 1 - (1 - u) * (1 - furl); W[k * 2 + 1] = w;
      }
    }
    this.normals(P); this.pos.needsUpdate = this.uvs.needsUpdate = true; this.clew.fromArray(P, NU * 3); this.head.fromArray(P, NV * (NU + 1) * 3); this.mesh.visible = (main ? hoist > 0.06 : furl < 0.96);
  }
}

/** Petits rubans (penons, faveurs) qui montrent l'écoulement de l'air. */
export class Ribbons {
  readonly mesh: THREE.Mesh; private P: Float32Array; private n: number; private a = V(0, 0, 0);
  constructor(colors: number[]) { this.n = colors.length; const SEG = 7; this.P = new Float32Array(this.n * (SEG + 1) * 6); const col = new Float32Array(this.P.length), idx: number[] = [], c = new THREE.Color(); colors.forEach((h, r) => { c.set(h); for (let i = 0; i <= SEG; i++) { const k = r * (SEG + 1) * 2 + i * 2; col.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 3); if (i < SEG) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; }
  /** flow : direction ; calm : 0 file droit, 1 s'agite et retombe */
  set(r: number, o: THREE.Vector3, flow: THREE.Vector3, len: number, calm: number, t: number) { const S = 7, w = Math.min(0.016, len * 0.1); for (let i = 0; i <= S; i++) { const u = i / S, k = (r * (S + 1) + i) * 6, wob = Math.sin(t * (9 + calm * 14) - u * 7 + r * 2.1), y = o.y + flow.y * len * u + wob * (0.015 + 0.2 * calm) * u * len + calm * u * len * 0.32 * Math.sin(t * 3.1 + r * 1.7) - calm * u * u * len * 0.25; this.a.set(o.x + flow.x * len * u * (1 - 0.35 * calm) + flow.z * wob * 0.03 * u, y, o.z + flow.z * len * u * (1 - 0.35 * calm)); this.P.set([this.a.x, y - w, this.a.z, this.a.x, y + w, this.a.z], k); } }
  done() { this.mesh.geometry.getAttribute('position').needsUpdate = true; }
}

let lumpG: THREE.BufferGeometry | null = null, lumpM: THREE.MeshStandardMaterial | null = null;
/** Pont, accastillage et gréement fondus en une seule pièce teintée, pour les bateaux éloignés. */
function lumped(k: Kit) {
  if (lumpG) return lumpG; const g = k.geo, L: [THREE.BufferGeometry, number][] = [[g.teak, 0xa07c52], [g.gel, 0xeee9dd], [g.steel, 0xb4babd], [g.alu, 0xb0b5b8], [g.dark, 0x15181b], [g.glass, 0x10181c], [g.wire, 0x8a9296], [g.wood, 0x8a4b22], [g.yellow, 0xf2b01e], [g.keel, 0x1d2226], [g.bulb, 0x1d2226], [g.lid, 0x15181b]];
  return lumpG = mergeGeometries(L.map(([a, h]) => { const q = plain(a.clone()), n = q.getAttribute('position').count, c = new THREE.Color(h), C = new Float32Array(n * 3); for (let i = 0; i < n; i++) C.set([c.r, c.g, c.b], i * 3); q.setAttribute('color', new THREE.BufferAttribute(C, 3)); return q; }))!;
}
export interface Livery { hull: string; stripe: string; accent: string; crew: Look[] }
export const LIVERY: Livery = { hull: '#12303f', stripe: '#f1e7d2', accent: '#e4492a', crew: [
  { jacket: '#d8412a', trim: '#22333e', trousers: '#1d2b35', hat: '#f3ead6', hair: '#3a2418', skin: '#c98f6c' }, { jacket: '#e9b13a', trim: '#1d2b35', trousers: '#1d2b35', hat: '#12303f', hair: '#1e1512', skin: '#8f5a3c' }] };

/** Décors de coque : 1 filet, 2 livrée de course en biais, 3 bordés de bois peints, 4 coque unie. */
const DECO = /* glsl */`if (uDeco.x > 1.5 && uDeco.x < 2.5 && vL.y > 0.135 * uDeco.y) { float dg = hs * 2.6 - (vL.y / uH2.x) * 0.42, fw = fwidth(dg) + 0.001; hc = mix(hc, cA, smoothstep(1.62, 1.62 + fw, dg)); hc = mix(hc, cS, smoothstep(1.50, 1.50 + fw, dg) * smoothstep(1.58 + fw, 1.58, dg)); hc = mix(hc, cA, smoothstep(0.30 + fw, 0.30, dg)); }
  if (uDeco.x > 2.5 && uDeco.x < 3.5) { float pl = fract((vL.y - sh) * 5.2 / uDeco.y), fp = fwidth(vL.y) * 5.2 / uDeco.y; hc *= 1.0 - 0.30 * smoothstep(0.05 + fp, 0.0, pl) * smoothstep(0.5, 0.1, fp) * step(0.0, vL.y); hc = mix(hc, cS, smoothstep(w, 0.0, abs(vL.y - sh + 0.10 * uDeco.y) - 0.035 * uDeco.y)); }`;
/** Vie de la coque : sel, coulures sous le liston, moustache à la flottaison, éraflures ; bordés en relief sur les coques bois. */
const PATINE = /* glsl */`float gSel = 0.0, gBosse = 0.0; vec3 patine(vec3 c, vec3 p, float sh, float px){ float u = uDeco.y, haut = clamp((sh - p.y) / max(sh, 0.1), 0.0, 1.0), a = ng(vec3(p.x, p.y * 0.7, p.z * 1.1) * 1.9), v = ng(vec3(p.x * 3.0, p.y * 0.55, p.z * 11.0)), f = ng(p * vec3(26.0, 26.0, 9.0)), vif = smoothstep(0.10 * u, 0.16 * u, p.y), bois = step(2.5, uDeco.x) * step(uDeco.x, 3.5);
  c *= 0.94 + 0.12 * a; float coule = smoothstep(0.56, 0.86, v) * smoothstep(0.0, 0.10, haut) * smoothstep(1.0, 0.25, haut) * vif; c = mix(c, c * vec3(0.66, 0.58, 0.45), coule * (0.20 + 0.25 * bois)); gSel = vif * smoothstep(0.40, 0.75, a * 0.7 + f * 0.3) * smoothstep(0.35, 0.95, haut); c = mix(c, vec3(0.62, 0.65, 0.66), gSel * 0.11);
  float mous = smoothstep(0.30 * u, 0.13 * u, p.y - 0.10 * u * (v - 0.5)) * vif; c = mix(c, vec3(0.20, 0.17, 0.075), mous * (0.18 + 0.30 * f)); c = mix(c, c * 0.55 + vec3(0.012, 0.022, 0.008), (1.0 - vif) * smoothstep(0.42, 0.7, a) * 0.6);
  float r1 = abs(fract((p.y + p.z * 0.13) * 3.7 / u + a * 1.6) - 0.5), ray = smoothstep(0.010 + px, 0.0, r1) * smoothstep(0.62, 0.78, ng(p * vec3(2.0, 5.0, 1.4) + 7.0)) * smoothstep(0.02, 0.004, px); c = mix(c, c * 1.25 + 0.05, ray * 0.45 * vif); c *= 1.0 - 0.35 * smoothstep(0.05 * u, 0.0, abs(sh - 0.02 * u - p.y));
  gBosse = 0.0016 * ng(vec3(p.x, p.y * 1.5, p.z) * 2.6) + 0.00012 * f; if (bois > 0.5) { float q = (p.y - sh) * 5.2 / u, i = floor(q), l = fract(q), d = min(l, 1.0 - l) / 5.2 * u; gBosse += 0.004 * smoothstep(0.0, 0.010 + px * 0.5, d) * smoothstep(0.03, 0.006, px) + 0.0010 * hg(vec3(i, 3.0, 5.0)); float ab = fract(p.z / 3.4 + hg(vec3(i, 1.0, 2.0))) * 3.4; c *= 1.0 - 0.10 * smoothstep(0.004 + px, 0.0, abs(ab - 1.7)) * vif * smoothstep(0.02, 0.005, px); c *= 0.98 + 0.04 * hg(vec3(i, floor(p.z / 3.4 + hg(vec3(i, 1.0, 2.0))), 4.0)); }
  return c; }`;
/** Bordé verni : œuvres vives, liston, décor, et l'eau qui ruisselle quand `wet` est fourni. */
export function hullMaterial(liv: Livery, wet: Record<string, THREE.IUniform> | null, deco = 1, band = 1) {
    const hull = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.30, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.05, side: THREE.DoubleSide }); const cols = [liv.hull, liv.stripe, liv.accent].map(c => new THREE.Color(c));
    hull.onBeforeCompile = s => { s.uniforms.uH0 ??= CARENE.uH0; s.uniforms.uH2 = CARENE.uH2; s.uniforms.uDeco = { value: new THREE.Vector4(deco, band, 0, 0) }; s.uniforms.cH = { value: cols[0] }; s.uniforms.cS = { value: cols[1] }; s.uniforms.cA = { value: cols[2] }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; uniform vec3 cH, cS, cA; uniform vec4 uH2, uDeco;' + (wet ? '' : ' uniform vec4 uH0;') + BUMP + PATINE).replace('#include <color_fragment>', `float w = fwidth(vL.y) + 0.001; vec3 hc = mix(cA * 0.62, cS, smoothstep(0.075 * uDeco.y, 0.075 * uDeco.y + w, vL.y)); hc = mix(hc, cH, smoothstep(0.135 * uDeco.y, 0.135 * uDeco.y + w, vL.y)); float hs = (vL.z - uH0.x) / uH0.y, sh = uH2.x - uH2.y * smoothstep(0.0, 0.8, hs); if (uDeco.x < 1.5) hc = mix(hc, cS, smoothstep(w, 0.0, abs(vL.y - sh + 0.14 * uDeco.y) - 0.014 * uDeco.y)); ${DECO} hc = patine(hc, vL, sh, w); diffuseColor.rgb = hc;`).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bosse(normal, -vViewPosition, gBosse);').replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = normal;').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= smoothstep(0.08, 0.16, vL.y) * (1.0 - 0.45 * gSel); material.clearcoatRoughness = clamp(material.clearcoatRoughness + 0.10 * gSel, 0.03, 1.0);').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.05, roughnessFactor, smoothstep(0.1, 0.55, vL.y)); if (vL.y < 0.075) roughnessFactor = 0.42; roughnessFactor = min(1.0, roughnessFactor + 0.25 * gSel);'); };
    if (wet) { // eau qui ruisselle, liseré d'écume et reflets dansants
      const dry = hull.onBeforeCompile; hull.customProgramCacheKey = () => 'coque-mouillee'; hull.onBeforeCompile = (s, r) => { dry(s, r); Object.assign(s.uniforms, wet); s.vertexShader = s.vertexShader.replace('varying vec3 vL;', 'varying vec3 vL; varying vec3 vNW, vNL;').replace('vL = position;', 'vL = position; vNL = normal; vNW = mat3(modelMatrix) * normal;');
        s.fragmentShader = s.fragmentShader.replace('varying vec3 vL;', `varying vec3 vL; varying vec3 vNW, vNL; ${WET_PARS}`).replace('diffuseColor.rgb = hc;', 'wetHull(vL, normalize(vNL), normalize(vNW), hc); diffuseColor.rgb = hc;').replace('if (vL.y < 0.075) roughnessFactor = 0.42;', 'if (vL.y < 0.075) roughnessFactor = 0.42; roughnessFactor = mix(mix(roughnessFactor, 0.06, gFilm), 0.95, gFoam);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gCaus * (diffuseColor.rgb + 0.035);'); };
    }
    return hull;
}

export class BoatModel {
  readonly group = new THREE.Group(); readonly body = new THREE.Group(); readonly main: Sail; readonly jib: Sail; readonly inverse = new THREE.Matrix4(); readonly skipper: Sailor; readonly mate: Sailor;
  private boom = new THREE.Group(); private roll: THREE.Mesh; private furlRoll: THREE.Mesh; private tiller = new THREE.Group(); private windex = new THREE.Group(); private rudder: THREE.Mesh; private ropes: Record<string, Rope> = {}; private rib: Ribbons; private flag: THREE.Mesh; private flagBase: Float32Array; private side = 1; private mateSide = -1; private t = Math.random() * 50;
  private card: THREE.Mesh; private dial: { c: HTMLCanvasElement; tex: THREE.CanvasTexture; next: number } | null = null; readonly lights = new THREE.Group(); private a = V(0, 0, 0); private b = V(0, 0, 0); private c = V(0, 0, 0); private f = V(0, 0, 0); hailed = 0;
  constructor(liv: Livery = LIVERY, readonly player = true, shadows = true, wet: Record<string, THREE.IUniform> | null = null) {
    const k = getKit(), g = k.geo, body = this.body; this.group.rotation.order = 'YXZ'; this.group.add(body); const add = (geo: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = body) => { const x = new THREE.Mesh(geo, m); x.castShadow = x.receiveShadow = true; p.add(x); return x; };
    const hull = hullMaterial(liv, wet);
    add(g.hull, hull); add(g.teak, k.teak); add(g.gel, k.gel); add(g.steel, k.steel); add(g.alu, k.alu); add(g.dark, k.dark); add(g.glass, k.glass); add(g.wire, k.wire).receiveShadow = false; add(g.wood, k.wood); add(g.yellow, k.yellow); add(g.keel, k.bottom); add(g.bulb, k.bottom); if (player) {
      const F = fine ??= fittings(), lit = (geo: THREE.BufferGeometry, m: THREE.Material, p?: THREE.Object3D) => { const x = add(geo, m, p); x.layers.set(1); x.castShadow = shadows; return x; }; lit(F.steel, k.steel); lit(F.alu, k.alu); lit(F.dark, k.dark); lit(F.gel, k.gel); lit(F.wood, k.wood); lit(F.ropeA, k.ropeA); lit(F.ropeB, k.ropeB); lit(F.ropeC, k.ropeC); lit(F.cloth, k.cloth); lit(F.paint, k.paint); lit(F.glass, k.glass); lit(F.glow, k.glow).castShadow = false; lit(F.boomSteel, k.steel, this.boom).castShadow = false; lit(F.boomDark, k.dark, this.boom); lit(F.boomRope, k.ropeB, this.boom); lit(F.bag, k.cloth, this.boom); this.group.traverse(o => { if (o.layers.mask === 2 && o.castShadow && ![F.bag, F.cloth].includes((o as THREE.Mesh).geometry)) this.tiny.push(o); });
      const decal = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }); lit(F.decalStern, decal(sternTexture())).castShadow = false; lit(F.decalBow, decal(bowTexture(liv.accent, liv.stripe))).castShadow = false;
    } else add(g.lid, k.dark);
    if (!player) { this.fixed = body.children.filter(o => (o as THREE.Mesh).geometry !== g.hull); this.lump = add(lumped(k), lumpM ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 })); this.lump.layers.set(31); }
    this.rudder = add(g.rudder, k.bottom); this.rudder.position.z = 3.95;
    // bôme
    this.boom.position.set(0, BOOM_Y, MAST_Z + 0.1); const bg = at(new THREE.CylinderGeometry(0.062, 0.062, BOOM_L, 14), 0, 0, BOOM_L / 2, Math.PI / 2); add(bg, k.alu, this.boom); const cloth = this.sailMat('main', liv); const jcloth = this.sailMat('jib', liv);
    this.roll = add(at(new THREE.CapsuleGeometry(0.1, BOOM_L - 0.7, 6, 14), 0, 0.12, BOOM_L / 2 - 0.1, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe9e3d3, roughness: 0.9 }), this.boom); body.add(this.boom); this.main = new Sail('main', cloth); this.jib = new Sail('jib', jcloth); body.add(this.main.mesh, this.jib.mesh);
    const A = V(0, 1.5, -4.53), H = V(0, DECK_TOP - 0.55, MAST_Z - 0.12); this.furlRoll = add(between(A, H, 1, 10), new THREE.MeshStandardMaterial({ color: liv.hull, roughness: 0.85 })); { const d = H.clone().sub(A), q = this.furlRoll; q.geometry = new THREE.CylinderGeometry(0.55, 1, d.length(), 10, 1); q.position.copy(A).add(H).multiplyScalar(0.5); q.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); }
    // barre franche et son stick
    this.tiller.position.set(0, 0.95, 3.95); add(at(new THREE.CylinderGeometry(0.018, 0.03, 1.32, 12), 0, 0.12, -0.62, -Math.PI / 2 + 0.14), k.wood, this.tiller); add(at(new THREE.CylinderGeometry(0.045, 0.05, 0.14, 14), 0, 0.0, 0.02), k.steel, this.tiller); body.add(this.tiller);
    // girouette
    this.windex.position.set(0, DECK_TOP + 0.42, MAST_Z); add(at(new THREE.CylinderGeometry(0.006, 0.006, 0.44, 6), 0, DECK_TOP + 0.2, MAST_Z), k.dark); const wm = new THREE.MeshBasicMaterial({ color: 0xff4a24, side: THREE.DoubleSide }), arrow = new Mesher(); arrow.i.push(arrow.v(0, 0.02, -0.34), arrow.v(0.055, 0.02, -0.2), arrow.v(-0.055, 0.02, -0.2)); const q = [arrow.v(-0.01, 0.02, -0.2), arrow.v(0.01, 0.02, -0.2), arrow.v(0.01, 0.02, 0.2), arrow.v(-0.01, 0.02, 0.2)]; arrow.quad(q[0], q[1], q[2], q[3]); const r = [arrow.v(0, -0.07, 0.16), arrow.v(0, 0.11, 0.16), arrow.v(0, 0.13, 0.36), arrow.v(0, -0.09, 0.36)]; arrow.quad(r[0], r[1], r[2], r[3]); const w = new THREE.Mesh(arrow.build(), wm); this.windex.add(w); body.add(this.windex);
    for (const n of ['main1', 'main2', 'jibL', 'jibR', 'vang']) { const R = new Rope(n.startsWith('jib') ? k.ropeB : k.ropeA, n === 'vang' ? 0.007 : 0.009); this.ropes[n] = R; body.add(R.mesh); }
    this.rib = new Ribbons([0xe2281c, 0x12924a, 0xe2281c, 0x12924a, 0xe2281c, 0x12924a, 0xff5a24, 0xff5a24, 0xff5a24, 0xe2281c, 0x12924a]); body.add(this.rib.mesh);
    const fg = new THREE.PlaneGeometry(0.66, 0.44, 12, 4); fg.translate(0.33, 0, 0); this.flagBase = (fg.getAttribute('position').array as Float32Array).slice(); this.flag = add(fg, k.flag); this.flag.position.set(0.62, 2.28, 4.6);
    this.skipper = new Sailor(liv.crew[0], k.crew, player); this.mate = new Sailor(liv.crew[1], k.crew, player); body.add(this.skipper.root, this.mate.root);
    // compas de cloison
    const cc = document.createElement('canvas'); cc.width = cc.height = 256; const c = cc.getContext('2d')!; c.fillStyle = '#0c1114'; c.fillRect(0, 0, 256, 256); c.translate(128, 128); for (let i = 0; i < 36; i++) { c.save(); c.rotate(i * 10 * DEG); c.fillStyle = '#f3ead6'; c.fillRect(-1.5, -122, 3, i % 3 ? 10 : 20); if (i % 3 === 0) { c.font = `700 ${i % 9 ? 25 : 36}px sans-serif`; c.fillStyle = i ? '#f3ead6' : '#ff5a36'; c.textAlign = 'center'; c.fillText(i % 9 ? String(i) : 'NESO'[i / 9], 0, i % 9 ? -76 : -68); } c.restore(); }
    const ct = new THREE.CanvasTexture(cc); ct.colorSpace = THREE.SRGBColorSpace; this.card = new THREE.Mesh(new THREE.CircleGeometry(0.092, 40), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.25, emissiveMap: ct, emissive: 0xffffff, emissiveIntensity: 0.12 })); this.card.position.set(-0.62, 1.27, 1.068); body.add(this.card); const lub = new THREE.Mesh(new THREE.PlaneGeometry(0.006, 0.05), new THREE.MeshBasicMaterial({ color: 0xff5a36 })); lub.position.set(-0.62, 1.34, 1.071); body.add(lub);
    if (player) { const dc = document.createElement('canvas'); dc.width = 768; dc.height = 240; const tex = new THREE.CanvasTexture(dc); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; this.dial = { c: dc, tex, next: 0 }; const m = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.18), new THREE.MeshStandardMaterial({ color: 0x111111, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.3 })); m.position.set(0.63, 1.27, 1.053); body.add(m); }
    const lamp = (x: number, y: number, z: number, h: number, s = 0.035) => { const m = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(h).multiplyScalar(9) })); m.position.set(x, y, z); this.lights.add(m); }; lamp(-0.13, 1.95, -4.62, 0xff1a0a); lamp(0.13, 1.95, -4.62, 0x0aff5a); lamp(0, 1.55, 4.56, 0xfff2d8); lamp(0, DECK_TOP + 0.12, MAST_Z + 0.1, 0xfff2d8, 0.03); body.add(this.lights); this.lights.visible = false;
    const moving = new Set<THREE.Object3D>([this.rudder, this.furlRoll, this.flag, this.card, this.main.mesh, this.jib.mesh]); for (const o of body.children) if ((o as THREE.Mesh).isMesh && !moving.has(o)) { o.updateMatrix(); o.matrixAutoUpdate = false; }
    if (!player) { const keep = (o?: THREE.Object3D) => { if (o) o.traverse(q => { if ((q as THREE.Mesh).isMesh) this.small.push(q); }); }; keep(this.rib.mesh); keep(this.windex); keep(this.tiller); keep(this.card); keep(lub); Object.values(this.ropes).forEach(R => keep(R.mesh)); for (const s of [this.skipper, this.mate]) s.tips.forEach(keep); }
  }
  private sailMat(kind: 'main' | 'jib', liv: Livery) {
    const m = new THREE.MeshStandardMaterial({ map: sailTexture(kind, liv.accent), ...sailMaps(kind), side: THREE.DoubleSide, roughness: 0.72, envMapIntensity: 1.25 });
    m.onBeforeCompile = s => { if (kind === 'main') s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec2 nu = vMapUv; if (!gl_FrontFacing && nu.y > 0.436 && nu.y < 0.5 && nu.x > 0.15 && nu.x < 0.709) nu.x = 0.8594 - nu.x; diffuseColor *= textureGrad(map, nu, dFdx(vMapUv), dFdy(vMapUv));'); /* le numéro se lit des deux côtés */ s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', through(0.30)); }; return m;
  }
  private tiny: THREE.Object3D[] = []; private tinyOn = true;
  /** Ombres de la petite accastillage : utiles de près seulement. */
  tinyShadows(on: boolean) { if (on !== this.tinyOn) { this.tinyOn = on; for (const o of this.tiny) o.castShadow = on; } }
  private late = 0; private turn = 9; private small: THREE.Object3D[] = []; private fixed: THREE.Object3D[] = []; private lump: THREE.Mesh | null = null; private far = false;
  /** Loin, on range ce qui ne fait même plus un point à l'écran. */
  detail(far: boolean) { if (far === this.far) return; this.far = far; for (const o of [...this.small, ...this.fixed]) o.layers.set(far ? 31 : 0); this.lump?.layers.set(far ? 0 : 31); }
  /** Place et anime le modèle d'après la simulation ; `every` : une image sur combien pour voiles, bouts et équipage. */
  update(b: Boat, dt: number, night: number, firstPerson = false, every = 1) {
    const G = this.group; G.position.set(b.x, b.y, b.z); G.rotation.set(b.pitch, -b.heading, -b.heel); this.lights.visible = night > 0.15; this.late += dt; if (++this.turn < every) { G.updateMatrixWorld(true); this.inverse.copy(G.matrixWorld).invert(); return; } dt = this.late; this.late = this.turn = 0; this.t += dt; const t = this.t; G.updateMatrixWorld(true); this.inverse.copy(G.matrixWorld).invert();
    this.rudder.rotation.y = this.tiller.rotation.y = b.rudder; this.boom.rotation.y = b.boom; const rs = [1, 0.8, 0.63][b.reef]; this.roll.scale.setScalar(1); this.roll.scale.x = this.roll.scale.y = b.hoisted < 0.95 ? 1.5 - 0.7 * b.hoisted : [0.45, 0.85, 1.15][b.reef];
    this.reefNow = ease(this.reefNow, rs, 1.6, dt); this.furlNow = ease(this.furlNow, b.furl + (1 - b.jibOut), 1.8, dt);
    this.main.update(dt, t, b.boom, b.mainAoA, b.mainLuff, b.aws, b.mainSheet, this.reefNow, 0, b.hoisted); this.jib.update(dt, t + 3, b.jibAngle, b.jibAoA, b.jibLuff, b.aws, b.jibSheet, 1, clamp(this.furlNow, 0, 1), 1);
    const fr = 0.028 + 0.075 * Math.sqrt(clamp(this.furlNow, 0, 1)); this.furlRoll.scale.set(fr, 1, fr);
    // écoutes
    const sb = Math.sin(b.boom), cb = Math.cos(b.boom), slackM = clamp(1 - b.mainLoad / 260, 0, 1) * 0.16, bz = MAST_Z + 0.1; const B = this.a.set(sb * 3.1, BOOM_Y - 0.08, bz + cb * 3.1), T = this.b.set(clamp(b.boom * 0.6, -0.42, 0.42), 0.97, 2.35); this.ropes.main1.set([B.clone().add(V(0.03, 0, 0)), T.clone().add(V(0.035, 0, 0))], slackM); this.ropes.main2.set([B.clone().add(V(-0.03, 0, 0)), T.clone().add(V(-0.035, 0, 0))], slackM * 0.7);
    this.ropes.vang.set([V(sb * 1.05, BOOM_Y - 0.06, bz + cb * 1.05), V(0, 1.62, MAST_Z + 0.12)], 0); const sj = b.jibPass > 0 ? 0.35 : clamp(1 - b.jibLoad / 200, 0, 1) * 0.25, C = this.jib.clew; for (const s of [1, -1]) { const on = s === b.jibSide, R = this.ropes[s > 0 ? 'jibR' : 'jibL'], car = V(s * 1.16, 1.14, 0.75), win = V(s * 1.07, 1.39, 2.1); if (on && b.jibPass <= 0) R.set([C.clone(), car, win], sj * 0.6); else R.set([C.clone(), V(C.x * 0.3 + s * 0.35, 1.75, lerp(C.z, 0, 0.25)), V(s * 1.2, 1.5, -0.1), car, win], 0.1); R.mesh.visible = this.furlNow < 0.97; }
    // penons : au vent ils s'agitent si l'on serre trop, sous le vent si la voile décroche
    const inc = Math.abs(b.jibAoA) / DEG, lee = Math.sign(b.jibAoA) || 1, pinch = clamp((13 - inc) / 6, 0, 1), stall = clamp((inc - 22) / 6, 0, 1), F = this.f, still = clamp(1 - b.aws / 2.2, 0, 1); for (let i = 0; i < 3; i++) { const v = 0.16 + 0.24 * i; this.jib.point(0.1, v, this.a); this.jib.point(0.3, v, this.b); F.subVectors(this.b, this.a).normalize(); for (const s of [-1, 1]) { this.c.copy(this.a); this.c.x += s * 0.03; this.rib.set(i * 2 + (s > 0 ? 1 : 0), this.c, F, this.furlNow > 0.6 ? 0.001 : 0.42, Math.max(s === lee ? stall : pinch, still), t); } }
    const mi = Math.abs(b.mainAoA) / DEG; for (let i = 0; i < 3; i++) { const v = 0.3 + 0.24 * i; this.main.point(1, v, this.a); this.main.point(0.8, v, this.b); F.subVectors(this.a, this.b).normalize(); this.rib.set(6 + i, this.a, F, b.hoisted > 0.5 ? 0.4 : 0.001, Math.max(clamp((mi - 24) / 7, 0, 1), b.mainLuff * 0.4, still), t); }
    const wx = -Math.sin(b.awa), wz = Math.cos(b.awa); F.set(wx, -0.35 * still, wz).normalize(); for (const s of [-1, 1]) this.rib.set(s < 0 ? 9 : 10, this.a.set(s * 1.25, 2.75, MAST_Z + 0.24), F, 0.45, still, t); this.rib.done(); this.windex.rotation.y = ease(this.windex.rotation.y, -b.awa, 6, dt);
    const fp = this.flag.geometry.getAttribute('position') as THREE.BufferAttribute, P = fp.array as Float32Array, k0 = this.flagBase, st = clamp(b.aws / 6, 0.12, 1); for (let i = 0; i < fp.count; i++) { const u = k0[i * 3] / 0.66; P[i * 3] = k0[i * 3] * lerp(0.35, 0.97, st); P[i * 3 + 1] = k0[i * 3 + 1] - (1 - st) * u * 0.42; P[i * 3 + 2] = Math.sin(u * 6.5 - t * (5 + b.aws)) * 0.075 * u; } fp.needsUpdate = true; this.flag.geometry.computeVertexNormals(); this.flag.rotation.y = Math.atan2(-wz, wx);
    // équipage au vent, qui change de bord dans les virements
    const ws = Math.abs(b.awa) < 2.75 ? (b.awa >= 0 ? 1 : -1) : Math.sign(this.side) || 1; this.side = ease(this.side, ws, 2.4, dt); this.mateSide = ease(this.mateSide, Math.abs(b.heel) / DEG > 14 && !firstPerson ? ws : -ws, 1.7, dt); const place = (s: Sailor, k: number, z: number, yaw: number) => { s.root.position.set(k * 0.83, 0.905 - 0.10 * (1 - k * k), z); s.root.rotation.set(0, k * yaw, clamp(b.heel, -0.5, 0.5) * 0.35); }; place(this.skipper, this.side, 3.12, 1.05); place(this.mate, this.mateSide, 1.75, 1.2); this.skipper.lean(-0.06 + clamp(-b.pitch, -0.1, 0.1), clamp(b.heel * Math.cos(1.05), -0.35, 0.35) * 0.5);
    const tz = -1.12, ty = 0.17; this.a.set(-Math.sin(b.rudder) * 1.12, 0.95 + ty, 3.95 + Math.cos(b.rudder) * tz); this.b.set(this.side * 0.55, 1.12, 2.78); const k = this.side; k > 0 ? this.skipper.hands(this.b.clone().setX(0.6), this.a.clone()) : this.skipper.hands(this.a.clone(), this.b.clone().setX(-0.6)); const m = this.mateSide, wn = V(Math.sign(m) * 0.95, 1.34, 2.0); this.a.set(m * 0.55, 1.15, 1.42); m > 0 ? this.mate.hands(wn, this.a) : this.mate.hands(this.a, wn); this.skipper.root.visible = !firstPerson; this.skipper.head.rotation.y = -k * 0.75 + 0.15 * Math.sin(t * 0.3); this.mate.head.rotation.y = -m * 0.9 + 0.5 * Math.sin(t * 0.23 + 1); this.card.rotation.z = b.heading;
    if (this.dial && t > this.dial.next) { this.dial.next = t + 0.4; const c = this.dial.c.getContext('2d')!; c.fillStyle = '#0a0e10'; c.fillRect(0, 0, 768, 240); const cell = (x: number, l: string, v: string, un: string) => { c.fillStyle = '#8fa3a8'; c.font = '600 28px "Bricolage Grotesque Variable", sans-serif'; c.textAlign = 'left'; c.fillText(l, x + 22, 46); c.fillStyle = '#eef6ee'; c.font = '600 124px "Bricolage Grotesque Variable", sans-serif'; c.fillText(v, x + 18, 172); c.fillStyle = '#8fa3a8'; c.font = '500 28px "Bricolage Grotesque Variable", sans-serif'; c.fillText(un, x + 22, 218); }; cell(0, 'LOCH', (Math.max(0, b.waterSpeed) / KT).toFixed(1).replace('.', ','), 'nœuds'); cell(256, 'VENT APP.', String(Math.round(Math.abs(b.awa) / DEG)), b.awa >= 0 ? 'degrés tribord' : 'degrés bâbord'); cell(512, 'FORCE', String(Math.round(b.aws / KT)), 'nœuds'); c.fillStyle = '#26343a'; c.fillRect(255, 22, 2, 196); c.fillRect(511, 22, 2, 196); this.dial.tex.needsUpdate = true; }
  }
  private reefNow = 1; private furlNow = 0; get sailFurl() { return this.furlNow; }
  /** Points nommés pour l'anatomie du bateau, repère du modèle. */
  anchor(id: string): THREE.Vector3 {
    const s = -Math.sign(this.side) || 1; switch (id) {
      case 'gv': return this.main.point(0.45, 0.42, V(0, 0, 0)); case 'genois': return this.jib.point(0.45, 0.35, V(0, 0, 0)); case 'bome': return V(Math.sin(this.boom.rotation.y) * 2.2, BOOM_Y, MAST_Z + Math.cos(this.boom.rotation.y) * 2.2); case 'mat': return V(0, 7.2, MAST_Z); case 'etai': return V(0, 3.2, -4.0); case 'hauban': return V(1.2 * s, 3.2, MAST_Z + 0.23); case 'pataras': return V(0, 5.2, 2.7); case 'barre': return V(-Math.sin(this.tiller.rotation.y) * 0.8, 1.1, 3.1); case 'safran': return V(0, -0.8, 4.1); case 'quille': return V(0, -1.1, 0.1);
      case 'ecouteGV': return V(Math.sin(this.boom.rotation.y) * 1.6, 1.6, 2.35); case 'ecouteG': return this.jib.clew.clone().lerp(V(1.16 * this.jibSideNow, 1.14, 0.75), 0.5); case 'winch': return V(-1.07 * s, 1.4, 2.1); case 'girouette': return V(0, DECK_TOP + 0.45, MAST_Z); case 'penons': return this.jib.point(0.14, 0.4, V(0, 0, 0)); case 'chute': return this.main.point(1, 0.55, V(0, 0, 0)); case 'guindant': return this.main.point(0, 0.55, V(0, 0, 0)); case 'bordure': return this.main.point(0.5, 0, V(0, 0, 0)); case 'point': return this.jib.clew.clone(); case 'drisse': return this.main.head.clone(); case 'filiere': return V(-1.5 * s, 1.65, 0.7); case 'balcon': return V(0, 1.95, BOW + 0.08); case 'proue': return V(0, 1.2, BOW + 0.1); case 'poupe': return V(0, 0.8, BOW + LEN); case 'halebas': return V(Math.sin(this.boom.rotation.y) * 0.5, 1.95, MAST_Z + 0.55); case 'barres': return V(0.7 * s, 5.35, MAST_Z + 0.2); case 'enrouleur': return V(0, 1.5, -4.53); default: return V(0, 1, 0);
    }
  }
  get jibSideNow() { return Math.sign(this.jib.clew.x) || 1; }
}
