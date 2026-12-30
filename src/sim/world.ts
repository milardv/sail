import { clamp, lerp, rng, smooth } from './math.ts';

export interface Mark { type: string; name: string | null; x: number; z: number; y: number; cat: string | null; light: string | null; color: string | null; period: string | null }
export interface WorldInfo { size: number; n: number; lat0: number; lon0: number; mLat: number; mLon: number; tiles: string[]; marks: Mark[]; places: { name: string; kind: string; x: number; z: number }[]; /** milieu du chenal, de la mer vers l'amont */ route?: [number, number][] }

export async function inflate(url: string) {
  const r = await fetch(url); if (!r.ok) throw new Error(`Fichier introuvable : ${url}`);
  return new Uint8Array(await new Response(r.body!.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}

/** Relief et fonds réels : décimètres, positif à terre, négatif sous l'eau. */
export class Terrain {
  readonly step: number; readonly info: WorldInfo; readonly h: Int16Array;
  /** hauteur du couvert, en mètres */ readonly trees: Uint8Array | null;
  constructor(info: WorldInfo, h: Int16Array, trees: Uint8Array | null = null) { this.trees = trees; this.info = info; this.h = h; this.step = info.size / (info.n - 1); }
  static decode(info: WorldInfo, raw: Uint8Array, trees: Uint8Array | null = null) {
    const n = info.n, h = new Int16Array(n * n), hi = n * n;
    for (let r = 0, i = 0, first = 0; r < n; r++) {
      let v = 0;
      for (let c = 0; c < n; c++, i++) { const d = (raw[i] | (raw[hi + i] << 8)) << 16 >> 16; if (c === 0) { v = first + d; first = v; } else v += d; h[i] = v; }
    }
    if (trees) for (let r = 0, i = 0; r < n; r++) for (let c = 0, v = 0; c < n; c++, i++) trees[i] = v = v + trees[i] & 255;
    return new Terrain(info, h, trees);
  }
  /** Pleine mer : un fond plat et trop profond pour la sonde. */
  static deep(lat: number, lon: number) { const n = 257; return new Terrain({ size: 40960, n, lat0: lat, lon0: lon, mLat: 111180, mLon: 111320 * Math.cos(lat * Math.PI / 180), tiles: [], marks: [], places: [] }, new Int16Array(n * n).fill(-30000)); }
  /** Altitude en mètres, interpolée. */
  at(x: number, z: number) {
    const n = this.info.n, u = clamp((x + this.info.size / 2) / this.step, 0, n - 1.001), v = clamp((z + this.info.size / 2) / this.step, 0, n - 1.001);
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * n + i, h = this.h;
    return ((h[k] * (1 - fu) + h[k + 1] * fu) * (1 - fv) + (h[k + n] * (1 - fu) + h[k + n + 1] * fu) * fv) * 0.1;
  }
  depth = (x: number, z: number) => -this.at(x, z);
}

const TILE = 1500, NN = 256;
export interface WindSetup { /** m/s */ speed: number; /** d'où vient le vent, rad */ dir: number; /** 0..1 */ gust: number; /** rad */ shift: number }

/** Champ de vent : risées qui défilent, bascules, dévent des reliefs. La même texture assombrit l'eau à l'écran. */
export class Wind {
  readonly tex = new Uint8Array(NN * NN * 4);
  static readonly tile = TILE; static readonly n = NN;
  readonly shelterN = 256; readonly shelter = new Uint8Array(256 * 256 * 4);
  speed = 6; dir = 0; gust = 0.25; shift = 0.12; ox = 0; oz = 0; t = 0; /** grain en cours : multiplicateur */ boost = 1; veer = 0;
  private size = 22528; private terrain: Terrain | null = null; private bakedDir = 99;
  constructor(seed = 5) {
    const make = (s: number, base: number, sx: number, sz: number) => {
      const out = new Float32Array(NN * NN); let amp = 1, tot = 0;
      for (let o = 0, f = base; o < 4; o++, f *= 2, amp *= 0.55) {
        const r = rng(s + o * 97), fx = Math.max(1, Math.round(f * sx)), fz = Math.max(1, Math.round(f * sz)), g = Float32Array.from({ length: fx * fz }, () => r()); tot += amp;
        for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) {
          const u = i / NN * fx, v = j / NN * fz, a = u | 0, b = v | 0, p = smooth(0, 1, u - a), q = smooth(0, 1, v - b);
          const G = (x: number, y: number) => g[(y % fz) * fx + (x % fx)];
          out[j * NN + i] += amp * lerp(lerp(G(a, b), G(a + 1, b), p), lerp(G(a, b + 1), G(a + 1, b + 1), p), q);
        }
      }
      let lo = 9, hi = -9; for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      return out.map(v => (v - lo) / (hi - lo));
    };
    const a = make(seed, 6, 1, 1), b = make(seed + 1000, 3, 1, 1), c = make(seed + 2000, 24, 1, 1);
    for (let i = 0; i < NN * NN; i++) { this.tex[i * 4] = a[i] * 255; this.tex[i * 4 + 1] = b[i] * 255; this.tex[i * 4 + 2] = c[i] * 255; this.tex[i * 4 + 3] = 255; }
    for (let i = 0; i < 256 * 256; i++) this.shelter.set([255, 255, 0, 255], i * 4);
  }
  set(w: WindSetup) { this.speed = w.speed; this.dir = w.dir; this.gust = w.gust; this.shift = w.shift; this.boost = 1; this.veer = 0; }
  get mean() { return this.speed * this.boost; }

  /** Précalcule le dévent et l'abri de la mer sous le vent des terres. Renvoie vrai si la carte a changé. */
  bake(terrain: Terrain, dir = this.dir) {
    if (this.terrain === terrain && Math.abs(dir - this.bakedDir) < 0.05) return false;
    this.terrain = terrain; this.bakedDir = dir; this.size = terrain.info.size;
    const N = this.shelterN, ux = Math.sin(dir), uz = -Math.cos(dir), H = this.size / 2;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N * this.size - H, z = (j + 0.5) / N * this.size - H; let ang = 0, fetch = 14000;
      for (let d = 45; d < 14000; d *= 1.32) {
        const px = x + ux * d, pz = z + uz * d; if (Math.abs(px) > H || Math.abs(pz) > H) break;
        const h = terrain.at(px, pz); if (h > 0.4) { if (fetch > d) fetch = d; if (d < 3200) ang = Math.max(ang, (h * 0.8) / (d + 60)); }
      }
      const k = (j * N + i) * 4;
      this.shelter[k] = 255 * (1 - 0.68 * smooth(0.02, 0.24, ang)); this.shelter[k + 1] = 255 * clamp(0.1 + 0.9 * Math.pow(fetch / 9000, 0.45), 0.08, 1);
    }
    return true;
  }
  private tap(x: number, z: number, ch: number) {
    const u = (((x - this.ox) / TILE) % 1 + 1) % 1 * NN - 0.5, v = (((z - this.oz) / TILE) % 1 + 1) % 1 * NN - 0.5;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, m = NN - 1, t = this.tex;
    const g = (a: number, b: number) => t[(((b & m) * NN) + (a & m)) * 4 + ch];
    return ((g(i, j) * (1 - fu) + g(i + 1, j) * fu) * (1 - fv) + (g(i, j + 1) * (1 - fu) + g(i + 1, j + 1) * fu) * fv) / 255;
  }
  shelterAt(x: number, z: number, ch: 0 | 1) {
    const N = this.shelterN, u = clamp((x / this.size + 0.5) * N - 0.5, 0, N - 1.01), v = clamp((z / this.size + 0.5) * N - 0.5, 0, N - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, k = (j * N + i) * 4 + ch, s = this.shelter;
    return ((s[k] * (1 - a) + s[k + 4] * a) * (1 - b) + (s[k + N * 4] * (1 - a) + s[k + N * 4 + 4] * a) * b) / 255;
  }
  advance(dt: number) {
    this.t += dt; const d = this.dir + this.veer, v = this.mean * 0.75;
    this.ox -= Math.sin(d) * v * dt; this.oz += Math.cos(d) * v * dt;
  }
  /** Coefficient de risée, environ -1 à 1 */
  gustAt(x: number, z: number) { return (this.tap(x, z, 0) - 0.42) * 2.1 + (this.tap(x, z, 2) - 0.5) * 0.35; }
  dirAt(x: number, z: number) { return this.dir + this.veer + this.shift * ((this.tap(x, z, 1) - 0.5) * 2.4 + 0.45 * Math.sin(this.t * 0.021)); }
  speedAt(x: number, z: number) { return Math.max(0.15, this.mean * (1 + this.gust * this.gustAt(x, z)) * this.shelterAt(x, z, 0)); }
  sample(x: number, z: number, out: { x: number; z: number }) { const d = this.dirAt(x, z), s = this.speedAt(x, z); out.x = -Math.sin(d) * s; out.z = Math.cos(d) * s; }
}
