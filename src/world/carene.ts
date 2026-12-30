import * as THREE from 'three';
import type { Ship } from '../sim/ships.ts';

/** La carène du bateau en service, partagée par l'eau et le film mouillé. */
export const CARENE: Record<string, THREE.IUniform> = { uH0: { value: new THREE.Vector4() }, uH1: { value: new THREE.Vector4() }, uH2: { value: new THREE.Vector4() }, uH3: { value: new THREE.Vector4() }, uKeelY: { value: new THREE.Vector4() }, uKeelZ: { value: new THREE.Vector4() }, uRudZ: { value: new THREE.Vector4() } };
export function setCarene(s: Ship) {
  const h = s.hull, k = h.keel, r = h.rud, S = (n: string, a: number, b: number, c: number, d: number) => (CARENE[n].value as THREE.Vector4).set(a, b, c, d);
  S('uH0', h.bow, h.len, h.half, h.depth); S('uH1', h.p, h.pw, h.nar, h.nar0); S('uH2', h.fb0, h.fb0 - h.fb1, h.flare, h.off); S('uH3', h.blunt, h.rake / h.len, Math.max(s.loa, 5) * 0.72, h.len / 9.3); S('uKeelY', k[0], k[1], r[0], r[1]); S('uKeelZ', k[2], k[3], k[4], k[5]); S('uRudZ', r[2], r[3], Math.min(0, h.tail) / h.len, h.tri ?? 0);
}
/** La carène en formule, dans le repère du bateau : coupe au ras de l'eau, contact et œuvres vives vues par transparence. */
export const CARENE_GLSL = /* glsl */`uniform vec4 uH0, uH1, uH2, uH3, uKeelY, uKeelZ, uRudZ;
float hullHalf(float s){ return uH0.z * max(pow(sin(1.5707963 * pow(s, uH1.x)), uH1.y), uH3.x * (1.0 - s)) * (1.0 - uH1.z * smoothstep(uH1.w, 1.0, s)); }
float hullS(vec3 q){ float s = (q.z - uH0.x) / uH0.y; return s - uH3.y * pow(1.0 - clamp(s, 0.0, 1.0), 6.0) * (1.0 - q.y / uH2.x); }
// trimaran : la coque du milieu, puis les flotteurs, un peu plus hauts
bool flotteur(float x){ return uH2.w > 0.0 && (uRudZ.w == 0.0 || abs(x) > uH2.w * 0.5); }
float hullX(float x){ return flotteur(x) ? abs(x) - uH2.w : x; }
// distance latérale à la coque, négative dedans
float hullSide(vec3 q, float s){ if (flotteur(q.x)) q.y -= uRudZ.w; float c = clamp(s, 0.004, 0.995), hw = hullHalf(c), ax = abs(hullX(q.x)); if (q.y > 0.0) return ax - hw - uH2.z * (0.7333 + smoothstep(0.0, 0.25, c)) * pow(min(q.y / (uH2.x * 0.896), 1.5), 0.8);
  float d = uH0.w, yk = -d * pow(max(0.0, sin(3.14159 * clamp(c * 0.93 + 0.05, 0.0, 1.0))), 0.75) + 0.1923 * d * smoothstep(0.85, 1.0, c), sa = pow(clamp(q.y / min(yk, -0.02), 0.0, 1.0), 0.87); return sa > 0.985 ? ax + 0.05 : ax - hw * pow(max(0.0, 1.0 - sa * sa), 0.36); }`;
