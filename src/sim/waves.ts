import { G, rng } from './math.ts';

/**
 * Mer du vent et houle : somme d'ondes dont les nombres d'onde tombent sur la grille d'une tuile, donc répétables.
 * Le processeur (flottaison) et la carte graphique (surface) évaluent exactement les mêmes ondes.
 */
export interface Cascade { size: number; count: number; /** kx, kz, amplitude, phase */ data: Float32Array; omega: Float32Array; /** pincement des crêtes, le même pour toutes les nappes */ chop: number }
export interface SeaState { wind: number; windDir: number; /** km */ fetch: number; swellHeight: number; swellPeriod: number; swellDir: number; /** océan ouvert : ondes plus longues, sur une tuile plus grande */ large?: boolean }

export const CASCADES = [
  { size: 389, lmin: 24, lmax: 190, count: 44 },
  { size: 97, lmin: 5.2, lmax: 24, count: 44 },
  { size: 23, lmin: 1.05, lmax: 5.2, count: 44 },
  { size: 5.3, lmin: 0.17, lmax: 1.05, count: 44 },
] as const;
/** Première nappe en pleine mer : la houle y mesure deux à quatre cents mètres d'une crête à l'autre. */
export const OCEAN = { size: 1167, lmin: 24, lmax: 430, count: 44 } as const;
export const CHOP = 0.82;
/** Plus il vente au large, plus les crêtes se pincent et se dressent. */
const pince = (s: SeaState) => s.large ? CHOP + 0.33 * Math.min(1, Math.max(0, (s.wind - 9) / 13)) : CHOP;

/** JONSWAP en nombre d'onde, m² / (rad/m). */
function jonswap(k: number, U: number, fetchKm: number) {
  const F = fetchKm * 1000, wp = 22 * Math.cbrt((G * G) / (Math.max(U, 0.5) * F)), w = Math.sqrt(G * k);
  const alpha = 0.076 * Math.pow((U * U) / (F * G), 0.22), s = w <= wp ? 0.07 : 0.09;
  const r = Math.exp(-((w - wp) ** 2) / (2 * s * s * wp * wp));
  const S = alpha * G * G / w ** 5 * Math.exp(-1.25 * (wp / w) ** 4) * 3.3 ** r;
  return S * 0.5 * Math.sqrt(G / k);
}

export function buildSea(s: SeaState): Cascade[] {
  const toX = -Math.sin(s.windDir), toZ = Math.cos(s.windDir); // le vent vient de windDir
  const sx = -Math.sin(s.swellDir), sz = Math.cos(s.swellDir);
  const kSwell = (2 * Math.PI / s.swellPeriod) ** 2 / G;
  return CASCADES.map((q, ci) => {
    const c = ci === 0 && s.large ? OCEAN : q;
    const r = rng(7919 + ci * 104729), data = new Float32Array(c.count * 4), omega = new Float32Array(c.count);
    const k0 = 2 * Math.PI / c.lmax, k1 = 2 * Math.PI / c.lmin, dk = 2 * Math.PI / c.size;
    for (let i = 0; i < c.count; i++) {
      const a = k0 * (k1 / k0) ** (i / c.count), b = k0 * (k1 / k0) ** ((i + 1) / c.count);
      const isSwell = ci === 0 && i % 5 === 2 && s.swellHeight > 0.02;
      let k = a + (b - a) * r(), dx = toX, dz = toZ, spread = (s.large ? 0.34 : 0.55) + ci * 0.18, amp: number;
      if (isSwell) {
        k = kSwell * (s.large ? 0.80 + 0.46 * r() : 0.72 + 0.62 * r()); dx = sx; dz = sz; spread = 0.16;
        amp = s.swellHeight / 4 * Math.SQRT2 / Math.sqrt(9);
      } else {
        let e = 0; for (let j = 0; j < 6; j++) { const kk = a + (b - a) * (j + 0.5) / 6; e += jonswap(kk, s.wind, s.fetch) * (b - a) / 6; }
        if (ci === 0) e *= 1.25;
        amp = Math.sqrt(2 * e);
      }
      const g = Math.sqrt(-2 * Math.log(r() + 1e-6)) * Math.cos(2 * Math.PI * r()), th = Math.max(-1.5, Math.min(1.5, g * spread));
      const cx = dx * Math.cos(th) - dz * Math.sin(th), cz = dx * Math.sin(th) + dz * Math.cos(th);
      let nx = Math.round(cx * k / dk), nz = Math.round(cz * k / dk); if (!nx && !nz) nx = 1;
      const kx = nx * dk, kz = nz * dk, kk = Math.hypot(kx, kz);
      amp = Math.min(amp, 0.24 / kk);
      data.set([kx, kz, amp, r() * 2 * Math.PI], i * 4); omega[i] = Math.sqrt(G * kk);
    }
    return { size: c.size, count: c.count, data, omega, chop: pince(s) };
  });
}

export const significantHeight = (c: Cascade[]) => { let m = 0; for (const x of c) for (let i = 0; i < x.count; i++) m += x.data[i * 4 + 2] ** 2 / 2; return 4 * Math.sqrt(m); };

export interface WaveSample { h: number; /** pentes dh/dx, dh/dz */ sx: number; sz: number; /** vitesse orbitale */ vx: number; vy: number; vz: number }

/** Point de l'eau au repos qui se trouve en (x, z) à cet instant : les vagues déplacent aussi l'eau à l'horizontale. */
export function restAt(sea: Cascade[], x: number, z: number, t: number, scale: number, levels = 2) {
  let px = x, pz = z; const CH = sea[0].chop, n = CH > CHOP ? 7 : 3;
  for (let it = 0; it < n; it++) {
    let ox = 0, oz = 0;
    for (let c = 0; c < levels; c++) { const { data, omega, count } = sea[c]; for (let i = 0, j = 0; i < count; i++, j += 4) { const kx = data[j], kz = data[j + 1], s = Math.sin(kx * px + kz * pz - omega[i] * t + data[j + 3]) * data[j + 2] / Math.hypot(kx, kz); ox -= kx * s; oz -= kz * s; } }
    px = x - ox * CH * scale; pz = z - oz * CH * scale;
  }
  return { x: px, z: pz };
}

/** Hauteur, pente et vitesse de l'eau en un point du monde (les deux premières cascades portent le bateau). */
export function sampleSea(sea: Cascade[], x: number, z: number, t: number, scale: number, out: WaveSample, iterations = 2, levels = 2) {
  let px = x, pz = z; const CH = sea[0].chop; if (CH > CHOP) iterations += 3;
  for (let it = 0; it < iterations; it++) {
    let ox = 0, oz = 0;
    for (let c = 0; c < levels; c++) {
      const { data, omega, count } = sea[c];
      for (let i = 0, j = 0; i < count; i++, j += 4) {
        const kx = data[j], kz = data[j + 1], a = data[j + 2], s = Math.sin(kx * px + kz * pz - omega[i] * t + data[j + 3]) * a / Math.hypot(kx, kz);
        ox -= kx * s; oz -= kz * s;
      }
    }
    px = x - ox * CH * scale; pz = z - oz * CH * scale;
  }
  let h = 0, sx = 0, sz = 0, vx = 0, vy = 0, vz = 0;
  for (let c = 0; c < levels; c++) {
    const { data, omega, count } = sea[c];
    for (let i = 0, j = 0; i < count; i++, j += 4) {
      const kx = data[j], kz = data[j + 1], a = data[j + 2], w = omega[i], p = kx * px + kz * pz - w * t + data[j + 3], C = Math.cos(p) * a, S = Math.sin(p) * a, kk = Math.hypot(kx, kz);
      h += C; sx -= kx * S; sz -= kz * S; vy += w * S; vx += kx / kk * w * C; vz += kz / kk * w * C;
    }
  }
  out.h = h * scale; out.sx = sx * scale; out.sz = sz * scale; out.vx = vx * scale; out.vy = vy * scale; out.vz = vz * scale;
  return out;
}

/** Points de la carène où l'on relève l'eau : sept couples de la quille, puis trois paires de bouchains. */
export const STATIONS = 7, STATION_STEP = 1.3, CHINE = 1.15;
export const stationX = (i: number) => (i - 3) * STATION_STEP;
export interface HullSea { /** hauteur : 7 couples d'arrière en avant, puis tribord et bâbord aux couples 1, 3 et 5 */ h: Float64Array; /** vitesse verticale de l'eau aux 7 couples */ vy: Float64Array; vx: number; vz: number; /** écart entre couples et demi-largeur des bouchains */ step: number; chine: number }
export const hullSea = (): HullSea => ({ step: STATION_STEP, chine: CHINE, h: new Float64Array(STATIONS + 6), vy: new Float64Array(STATIONS), vx: 0, vz: 0 });
const DX = new Float64Array(STATIONS + 6), DZ = new Float64Array(STATIONS + 6), GX = new Float64Array(STATIONS + 6), GZ = new Float64Array(STATIONS + 6);
/** Relève toute la carène d'un coup : la phase tourne d'un couple au suivant, trois angles suffisent par onde. (fx, fz) : cap du bateau. */
export function sampleHull(sea: Cascade[], x: number, z: number, fx: number, fz: number, t: number, scale: number, out: HullSea, levels = 2) {
  const h = out.h, vy = out.vy; h.fill(0); vy.fill(0); DX.fill(0); DZ.fill(0); GX.fill(0); GZ.fill(0); let vx = 0, vz = 0;
  // on part de l'eau au repos sous le milieu du bateau : la grande houle la déplace de plusieurs mètres
  const CH = sea[0].chop, o = restAt(sea, x, z, t, scale, levels), K = CH * Math.max(scale, 1e-3), dx = (x - o.x) / K, dz = (z - o.z) / K; x = o.x; z = o.z; const add = (n: number, C: number, S: number, kx: number, kz: number, ik: number) => { h[n] += C; GX[n] -= kx * S; GZ[n] -= kz * S; DX[n] -= kx * ik * S; DZ[n] -= kz * ik * S; };
  for (let c = 0; c < levels; c++) {
    const { data, omega, count } = sea[c];
    for (let i = 0, j = 0; i < count; i++, j += 4) {
      const a = data[j + 2]; if (a < 2e-4) continue; const kx = data[j], kz = data[j + 1], w = omega[i], ik = G / (w * w), df = (kx * fx + kz * fz) * out.step, ds = (kz * fx - kx * fz) * out.chine, p0 = kx * x + kz * z - w * t + data[j + 3] - 3 * df;
      const cf = Math.cos(df), sf = Math.sin(df), cs = Math.cos(ds), ss = Math.sin(ds); let C = Math.cos(p0) * a, S = Math.sin(p0) * a;
      for (let n = 0; n < STATIONS; n++) { add(n, C, S, kx, kz, ik); vy[n] += w * S; if (n === 3) { vx += kx * ik * w * C; vz += kz * ik * w * C; } if (n & 1) { const m = STATIONS + n - 1; add(m, C * cs - S * ss, S * cs + C * ss, kx, kz, ik); add(m + 1, C * cs + S * ss, S * cs - C * ss, kx, kz, ik); } const q = C * cf - S * sf; S = S * cf + C * sf; C = q; }
    }
  }
  for (let n = 0; n < h.length; n++) h[n] = scale * (h[n] - CH * scale * ((DX[n] - dx) * GX[n] + (DZ[n] - dz) * GZ[n])); for (let n = 0; n < STATIONS; n++) vy[n] *= scale; out.vx = vx * scale; out.vz = vz * scale; return out;
}
