import { clamp, DEG, ease, G, lerp, smooth, table, wrap } from './math.ts';
import { cur, halfAt, SHIPS, type Ship } from './ships.ts';
import { CHINE, type HullSea, hullSea, STATIONS, STATION_STEP, stationX, type WaveSample } from './waves.ts';

/** Repère : x monde = est, z = sud ; cap ψ horaire depuis le nord ; tribord et gîte tribord positifs. */
export const SPEC = SHIPS.sloop;
const RHO_A = 1.225, RHO_W = 1025;

const CL = [[0, 0], [3, .18], [6, .55], [10, 1.0], [14, 1.32], [18, 1.5], [22, 1.55], [27, 1.42], [35, 1.18], [50, .95], [65, .62], [90, 0], [115, -.6], [150, -.9], [168, -.5], [180, 0]] as const;
const CD = [[0, .07], [6, .05], [14, .06], [20, .12], [27, .28], [35, .48], [50, .8], [70, 1.1], [90, 1.25], [120, .95], [150, .45], [180, .1]] as const;

export interface Env {
  /** Vitesse de l'air (vers où il va), m/s à 10 m */
  wind(x: number, z: number, out: { x: number; z: number }): void;
  sea(x: number, z: number, out: WaveSample): void;
  depth(x: number, z: number): number;
  /** L'eau sous toute la carène ; à défaut, on interroge `sea` point par point. */
  hull?(x: number, z: number, fx: number, fz: number, out: HullSea): void;
}
export type BoatEvent = { type: 'gybe' | 'tack' | 'slam' | 'boom' | 'ground' | 'jib' | 'capsize' | 'right' | 'spi'; power: number };

/** Grandeurs tirées des dimensions, rapportées au croiseur de 9,6 m sur lequel le modèle est calé. */
function derive(S: Ship) {
  const l = S.lwl / 8.5, m = S.mass / 3700, h = S.hull, part = Array.from({ length: STATIONS }, (_, i) => halfAt(h, clamp((-h.bow - stationX(i) * l) / h.len, 0, 1))), t = part.reduce((a, b) => a + b, 0); for (let i = 0; i < STATIONS; i++) part[i] /= t;
  return { l, m, W: S.mass * G, part, lever: part.reduce((a, w, i) => a + w * (stationX(i) * l) ** 2, 0), trim: part.reduce((a, w, i) => a + w * stationX(i) * l, 0), /** creux */ d: h.depth / 0.52, /** raideur de flottaison */ k: 1 / Math.sqrt(Math.min(l, 1.6)), b2: (S.beam / 3.2) ** 2, yaw: S.wet / 21.5 * l * l, boom: S.boom / 3.75, bm: S.boom / 3.75 * S.main / 27, air: S.windage / 5.2, chine: CHINE * Math.min(1.6, Math.max(l, 0.3)) };
}
/** Évasement des œuvres mortes : l'étrave s'élargit en s'enfonçant, le tableau aussi. */
const FLARE = [0.5, 0.25, 0.15, 0.15, 0.3, 0.75, 1.5];

const SIDE_LIM = 88;
export const mainLimit = (sheet: number) => (2 + (SIDE_LIM - 2) * sheet) * DEG;
export const jibLimit = (sheet: number) => (10 + 62 * sheet) * DEG;
export const mainSheetFor = (deg: number) => clamp((deg - 2) / (SIDE_LIM - 2), 0, 1);
export const jibSheetFor = (deg: number) => clamp((deg - 10) / 62, 0, 1);
export const REEF_AREA = [1, 0.74, 0.52] as const;

export class Boat {
  x = 0; z = 0; heading = 0; u = 0; v = 0; r = 0;
  heel = 0; p = 0; pitch = 0; q = 0; y = 0; w = 0;
  // commandes
  /** -1 (vers bâbord) à 1 (vers tribord) : sens dans lequel le bateau doit tourner */
  helm = 0; mainSheet = 0.15; jibSheet = 0.05; reef = 0; furl = 0; /** génois déroulé 0..1 */
  jibSide: 1 | -1 = 1; crewJib = true; /** l'équipage règle aussi la grand-voile */ crewMain = false; engine = 0; hoisted = 1; jibOut = 1;
  anchor: { x: number; z: number } | null = null;
  // état dérivé, lu par l'affichage
  boom = 0; boomV = 0; jibAngle = 0; jibPass = 0; rudder = 0;
  awa = 0; aws = 0; twa = 0; tws = 0; twd = 0; mainAoA = 0; jibAoA = 0; mainLuff = 0; jibLuff = 0; mainLoad = 0; jibLoad = 0;
  leeway = 0; drive = 0; side = 0; grounded = false; depth = 99; helmLoad = 0; rudderStall = 0; jibBacked = false; waterSpeed = 0; assist: 0 | 1 | -1 = 0; private stuckT = 0;
  events: BoatEvent[] = [];
  private tackSign = 0; private slamWait = 0; readonly k: ReturnType<typeof derive>; private jibWait = 0;
  private air = { x: 0, z: 0 }; private wv: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 };
  private hs = hullSea(); /** vitesse à laquelle l'eau monte sur chaque couple, et enfoncement par rapport au repos (arrière vers avant) */ readonly entry = new Float32Array(STATIONS); readonly sunk = new Float32Array(STATIONS); /** eau écrasée par l'étrave, lissée : son et embruns */ bowWash = 0; readonly rnd: () => number;
  /** rappel de l'équipage : -1 à bâbord, 1 à tribord */ hiked = 0; /** spi envoyé 0..1 et demandé */ spi = 0; wantSpi = false; spiFull = 0; /** part du poids portée par le foil */ lifted = 0; /** secondes passées couché dans l'eau */ capsized = 0;
  readonly spec: Ship; /** eau voulue sous la quille, en mètres */ margin = 1.7;
  constructor(rnd: () => number = Math.random, spec: Ship = cur.ship) { this.rnd = rnd; this.spec = spec; this.k = derive(spec); this.hs.step = STATION_STEP * this.k.l; this.hs.chine = this.k.chine; }

  get sog() { return Math.hypot(this.u, this.v); }
  /** Route fond, rad */
  get cog() { const s = Math.sin(this.heading), c = Math.cos(this.heading), vx = this.u * s + this.v * c, vz = -this.u * c + this.v * s; return Math.atan2(vx, -vz); }
  /** Composante de la vitesse vers le vent */
  get vmg() { return this.sog * Math.cos(wrap(this.cog - this.twd)); }
  /** 1 : tribord amures (vent venant de tribord), -1 : bâbord amures */
  get tack(): 1 | -1 { return this.awa >= 0 ? 1 : -1; }

  passJib() { if (this.jibPass <= 0) { this.jibPass = 1; this.events.push({ type: 'jib', power: 1 }); } }

  /** Force d'une voile dans le repère du bateau. */
  private static sail(af: number, as: number, chord: number, area: number, out: { x: number; y: number; n: number; a: number }) {
    const V2 = af * af + as * as, flag = Math.atan2(as, -af), a = wrap(flag - chord), d = Math.abs(a) / DEG, q = 0.5 * RHO_A * V2 * area;
    const cl = table(CL, d) * Math.sign(a), cd = table(CD, d) + cl * cl / 12.5;
    const cf = Math.cos(flag), sf = Math.sin(flag);
    out.x = q * (-cd * cf + cl * sf); out.y = q * (cd * sf + cl * cf);
    out.n = out.x * Math.sin(chord) + out.y * Math.cos(chord); out.a = a;
    return out;
  }
  private fm = { x: 0, y: 0, n: 0, a: 0 }; private fj = { x: 0, y: 0, n: 0, a: 0 };

  private probe(env: Env, s: number, c: number) {
    const H = this.hs, wv = this.wv; for (let i = 0; i < STATIONS + 6; i++) { const k = i - STATIONS, f = stationX(i < STATIONS ? i : 1 + (k >> 1) * 2) * this.k.l, l = i < STATIONS ? 0 : k & 1 ? -H.chine : H.chine; env.sea(this.x + s * f + c * l, this.z - c * f + s * l, wv); H.h[i] = wv.h; if (i < STATIONS) H.vy[i] = wv.vy; if (i === 3) { H.vx = wv.vx; H.vz = wv.vz; } }
  }
  step(dt: number, env: Env) {
    const SPEC = this.spec, R = this.k, WEIGHT = R.W, PART = R.part, LEVER = R.lever, TRIM0 = R.trim, l = R.l, down = this.capsized > 0 ? 0.12 : 1;
    const s = Math.sin(this.heading), c = Math.cos(this.heading), ch = Math.cos(this.heel), sh = Math.sin(this.heel);
    // --- eau : sept couples et trois paires de bouchains
    const wv = this.wv, H = this.hs; if (env.hull) env.hull(this.x, this.z, s, -c, H); else this.probe(env, s, c);
    const wu = (H.vx * s - H.vz * c) * 0.55, wvS = (H.vx * c + H.vz * s) * 0.55; let hMean = 0, tilt = 0; for (let i = 0; i < STATIONS; i++) { hMean += PART[i] * H.h[i]; tilt += PART[i] * stationX(i) * l * H.h[i]; }
    const slopeF = (tilt - TRIM0 * hMean) / (LEVER - TRIM0 * TRIM0), sB = (H.h[11] - H.h[12]) / (2 * H.chine), sM = (H.h[9] - H.h[10]) / (2 * H.chine), sS = (H.h[7] - H.h[8]) / (2 * H.chine), slopeS = (sB + 2 * sM + sS) / 4; void wv;
    this.hoistSpi(dt); const u = this.u - wu, v = this.v - wvS, V = Math.hypot(u, v); this.waterSpeed = V;

    // --- vent apparent
    env.wind(this.x, this.z, this.air);
    const A = this.air; this.tws = Math.hypot(A.x, A.z); this.twd = Math.atan2(-A.x, A.z);
    this.twa = wrap(this.twd - this.heading);
    const wf = A.x * s - A.z * c, ws = A.x * c + A.z * s;
    const kite = this.spi, zm = SPEC.zMain * (1 - 0.13 * this.reef), zj = SPEC.zJib * (1 - 0.25 * this.furl * (1 - kite)) * (1 + 0.12 * kite), xj = SPEC.xJib + SPEC.loa * 0.22 * kite;
    const af = wf - this.u, as = ws - this.v;
    this.aws = Math.hypot(af, as); this.awa = Math.atan2(-as, -af);

    // --- grand-voile : la bôme est libre jusqu'à ce que l'écoute la retienne
    const gm = 0.955, gj = 0.94; // gradient de vent
    const mAs = (ws * gm - this.v - this.r * SPEC.xMain - this.p * zm) * ch, mAf = wf * gm - this.u;
    const areaM = SPEC.main * REEF_AREA[this.reef] * this.hoisted;
    const fm = Boat.sail(mAf, mAs, this.boom, areaM, this.fm);
    const lim = mainLimit(this.mainSheet), I = 95;
    const flutter = Math.abs(fm.a) < 7 * DEG ? (this.rnd() - 0.5) * this.aws * this.aws * 2.2 * this.hoisted : 0;
    // fausse panne : quand le vent passe par la chute, la voile finit par se retourner
    const byLee = mAf > 0 ? Math.atan2(-Math.sign(this.boom) * mAs, mAf) / DEG : 0, lee = smooth(16, 30, byLee);
    const tq = fm.n * 1.65 * R.boom / R.bm * (1 - lee) - Math.sign(this.boom) * lee * 0.5 * RHO_A * (mAf * mAf + mAs * mAs) * areaM * 1.5 * R.boom / R.bm + 60 * G * 1.3 * sh * Math.cos(this.boom) + flutter - this.boomV * (55 + 14 * this.aws * this.hoisted);
    const tenue = Math.abs(this.boom) > lim - 0.015; this.boomV += tq / I * dt; this.boom += this.boomV * dt;
    if (Math.abs(this.boom) > lim) {
      const hit = Math.abs(this.boomV), out = Math.sign(this.boom) === Math.sign(this.boomV);
      if (out && hit > 0.9 && !tenue) this.events.push({ type: hit > 1.7 ? 'gybe' : 'boom', power: hit });
      // une écoute que l'on borde ramène la bôme sans à-coup
      this.boom = Math.sign(this.boom) * Math.max(lim, Math.abs(this.boom) - 0.9 * dt);
      if (out) this.boomV *= -0.12;
    }
    this.mainAoA = fm.a; this.mainLoad = Math.abs(fm.n);
    this.mainLuff = ease(this.mainLuff, areaM > 0.3 ? clamp(1 - (Math.abs(fm.a) / DEG - 3) / 6, 0, 1) : 0, 6, dt);

    // --- génois
    const jAs = (ws * gj - this.v - this.r * xj - this.p * zj) * ch, jAf = wf * gj - this.u;
    const flag = Math.atan2(jAs, -jAf), jl = jibLimit(this.jibSheet), sd = this.jibSide;
    // manqué à virer : l'équipier tient le génois à contre du côté qui dégage l'étrave
    const bare = this.furl >= 0.9 || !SPEC.jib, stuck = (this.crewJib || bare) && this.jibOut > 0.5 && Math.abs(this.awa) < (this.assist ? 52 : 26) * DEG && this.u < (this.assist ? 1.5 : 1.0) && Math.abs(this.helm) > 0.35;
    this.stuckT = stuck && (this.assist || Math.abs(this.r) < 0.09) ? this.stuckT + dt : 0;
    this.assist = this.stuckT > 1.2 ? (Math.sign(this.helm) as 1 | -1) : 0;
    let chord: number, back = false;
    if (this.assist) { this.jibPass = 0; this.jibSide = -this.assist as 1 | -1; chord = -this.assist * 40 * DEG; back = true; }
    else if (this.jibPass > 0) { chord = flag; } else if (sd * flag >= jl) chord = sd * jl; else if (sd * flag >= -0.05 || jl > 42 * DEG) chord = flag; else { chord = sd * jl; back = true; }
    this.jibBacked = back && !bare;
    this.jibAngle += clamp(wrap(chord - this.jibAngle), -4 * dt, 4 * dt);
    let areaJ = Math.max(lerp(SPEC.jib * (1 - this.furl) * this.jibOut, SPEC.spi, kite), this.assist ? (SPEC.jib ? SPEC.jib * 16 / 29 : SPEC.main * 0.5) : 0); // sans génois, l'équipier pousse la bôme à contre : même effet sur l'étrave
    const fj = Boat.sail(jAf, jAs, chord, areaJ, this.fj);
    if (kite > 0.02) { this.spiFull = ease(this.spiFull, smooth(48, 68, Math.abs(this.awa) / DEG) * down, 1.6, dt); const f = lerp(1, 0.15 + 0.85 * this.spiFull, kite); fj.x *= f; fj.y *= f; fj.n *= f; } else this.spiFull = 0;
    // la grand-voile masque le génois au vent arrière, sauf voiles en ciseaux
    const deep = clamp((Math.abs(this.awa) / DEG - 138) / 30, 0, 1), sameSide = Math.sign(chord) === Math.sign(this.boom || 1);
    let mask = sameSide ? 1 - (0.75 - 0.45 * kite) * deep : 1; if (back) mask *= this.assist ? 1.15 : 0.6; fj.x *= mask; fj.y *= mask; fj.n *= mask;
    this.jibAoA = fj.a; this.jibLoad = Math.abs(fj.n);
    this.jibLuff = ease(this.jibLuff, areaJ > 0.3 ? (this.jibPass > 0 ? 1 : clamp(1 - (Math.abs(fj.a) / DEG - 3) / 6, 0, 1)) : 0, 6, dt);
    if (this.jibPass > 0) { this.jibPass -= dt / 1.7; if (this.jibPass <= 0.45 && this.jibPass + dt / 1.7 > 0.45) this.jibSide = (flag >= 0 ? 1 : -1); }
    if (this.crewJib && !this.assist && this.jibPass <= 0 && areaJ > 0.3) {
      this.jibWait = sd * flag < -9 * DEG ? this.jibWait + dt : 0;
      if (this.jibWait > 0.25) { this.jibWait = 0; this.passJib(); }
    }

    if (this.assist) { fm.x *= 0.3; fm.y *= 0.3; } // grand-voile choquée le temps de dégager
    if (down < 1) { fm.x *= down; fm.y *= down; fj.x *= down; fj.y *= down; }
    const windage = 0.5 * RHO_A * this.aws * SPEC.windage;
    let X = fm.x + fj.x + windage * af * 0.8, Y = (fm.y + fj.y) * ch + windage * as * 1.5;
    this.drive = fm.x + fj.x; this.side = fm.y + fj.y;
    let N = SPEC.xMain * fm.y * ch + xj * fj.y * ch - zm * sh * fm.x - zj * sh * fj.x;
    let K = (fm.y * (zm + 0.2) + fj.y * (zj + 0.2)) + windage * as * 2.2 * l;

    // --- quille, safran, coque
    const foil = (a: number, st = 17 * DEG) => { const d = Math.abs(a), l = d < st ? 1 : Math.max(0.72, 1 - (d - st) * 1.3); return Math.sign(a) * Math.min(d, st) * l * Math.max(0, Math.cos(a)); };
    const q0 = 0.5 * RHO_W * V * V, au = Math.abs(u) + 1e-3, dir = u >= 0 ? 1 : -1;
    const lam = Math.atan2(v, au); this.leeway = V > 0.3 ? lam : 0;
    const Lk = q0 * SPEC.keelA * 4.3 * foil(lam, SPEC.stall * DEG) * ch * ch;
    Y -= Lk; N -= Lk * SPEC.xKeel * dir; K -= Lk * SPEC.zKeel;
    X -= dir * (q0 > 1 ? Math.min(Lk * Lk / (q0 * Math.PI * SPEC.span2), Math.abs(Lk) * 1.15 * Math.abs(Math.tan(lam))) : 0);
    for (let i = -2; i <= 2; i++) { const xs = i * 1.7 * l, vs = v + this.r * xs, F = 0.5 * RHO_W * 0.85 * 0.62 * R.d * 1.7 * l * vs * Math.abs(vs) * (i === 0 ? 2.4 : 1); Y -= F; N -= F * xs; }
    N -= this.r * (900 + 2300 * au) * R.yaw;

    this.rudder = ease(this.rudder, clamp(this.helm, -1, 1) * 32 * DEG * (this.assist && u < -0.05 ? -1 : 1), l > 1.2 ? 9 / l : 9, dt); // en culant, la barre s'inverse
    const vr = v * 0.62 + this.r * SPEC.xRudder, ar = Math.atan2(vr, au) + this.rudder * dir;
    const vent = 1 - 0.62 * clamp((Math.abs(this.heel) / DEG - 24) / 20, 0, 1); // le safran sort de l'eau à la gîte
    const Lr = q0 * SPEC.rudA * 4.1 * foil(ar) * vent * ch + (this.engine > 0 ? this.engine * 260 * R.m * this.rudder : 0);
    this.rudderStall = clamp((Math.abs(ar) - 15 * DEG) / (8 * DEG), 0, 1) * clamp(V / 2, 0, 1); this.helmLoad = Lr;
    Y -= Lr; N -= Lr * SPEC.xRudder; K -= Lr * -0.6 * l;
    X -= dir * q0 * SPEC.rudA * (0.012 + 1.15 * Math.sin(ar) ** 2 * 0.9);

    const Fn = au / Math.sqrt(G * SPEC.lwl), hd = Math.abs(this.heel) / DEG;
    // foil : il porte une part croissante du poids, la coque s'allège
    if (SPEC.foil) this.lifted = ease(this.lifted, clamp((au - 6) / 5.5, 0, 0.78) * SPEC.foil * down, 1.1, dt); const fl = this.lifted;
    const Rt = 0.5 * RHO_W * SPEC.wet * (1 - 0.72 * fl) * 0.0040 * u * u + WEIGHT * (table(SPEC.rr, Fn) * (1 - fl) + 0.028 * fl) * (1 + 0.28 * (hd / 30) ** 2);
    X -= dir * Rt + 14 * u * Math.min(R.m, 4); if (u < 0) X += 420 * u * u * R.m ** (2 / 3); if (down < 1) X -= u * 260 * R.m * 4; // le tableau arrière freine en marche arrière
    X -= dir * 5500 * R.m * l * this.q * this.q * clamp(au / 2.8, 0.05, 1.1) + WEIGHT * slopeF * 0.85; Y -= WEIGHT * slopeS * 0.35;
    N -= WEIGHT * 0.25 * 0.35 * 2 * H.step * (sB - sS); // une mer de l'arrière cherche à mettre le bateau en travers

    // --- moteur, mouillage, échouement
    X += this.engine * 1150 * R.m ** 0.9 * clamp(1 - u / (4.2 * Math.sqrt(l)) * Math.sign(this.engine || 1), 0, 1.2);
    if (this.anchor) {
      const dx = this.anchor.x - this.x, dz = this.anchor.z - this.z, d = Math.hypot(dx, dz), over = d - 20 * Math.max(1, l);
      if (over > 0) { const T = Math.min(over * 900, 9000) * R.m, Fx = (dx * s - dz * c) / d * T, Fy = (dx * c + dz * s) / d * T; X += Fx; Y += Fy; N += 4.3 * l * Fy; }
      X -= u * 160 * R.m; Y -= v * 160 * R.m;
    }
    this.depth = env.depth(this.x, this.z);
    const under = this.depth + hMean - SPEC.draft * ch, touch = under < 0;
    if (touch) {
      const f = clamp(-under * 3, 0.25, 3) * WEIGHT * 0.35, sp = Math.max(this.sog, 0.25);
      X -= f * this.u / sp; Y -= f * this.v / sp; N -= this.r * 40000 * R.m * l * l;
      if (!this.grounded && this.sog > 0.4) this.events.push({ type: 'ground', power: this.sog });
    }
    this.grounded = touch;

    // --- intégration
    const m = SPEC.mass, mu = m * 1.08, mv = m * 1.75, Iz = m * 5.6 * 1.5 * l * l, Ix = m * 2.6 * 1.45 * R.b2;
    const du = X / mu + this.v * this.r, dv = Y / mv - this.u * this.r * (mu / mv);
    this.u += du * dt; this.v += dv * dt; this.r += N / Iz * dt;
    if (touch && this.sog < 0.12) { this.u *= 0.9; this.v *= 0.9; }
    this.r = clamp(this.r, -1.3, 1.3);
    const rel = this.heel + Math.atan(slopeS) * 0.75, d = Math.abs(rel) / DEG;
    K -= Math.sign(rel) * WEIGHT * (table(SPEC.gz, d) + 0.35 * fl * Math.min(d / 12, 1)) + (this.p * (4200 + 1500 * V) + 5200 * this.p * Math.abs(this.p)) * R.m * R.b2;
    if (SPEC.hike) { // rappel : l'équipage sort au vent dès que le bateau penche, et rentre quand il se redresse
      const want = down < 1 ? 0 : clamp((this.heel + this.p * 0.35) / (7 * DEG), -1, 1); this.hiked = ease(this.hiked, -want, 3.2, dt); K += this.hiked * SPEC.hike * ch;
      if (SPEC.capsize) this.overturn(dt, d, WEIGHT * SPEC.beam * 0.35, k => { K += k; });
    }
    this.p += K / Ix * dt; this.heel = clamp(this.heel + this.p * dt, -2.2, 2.2);

    this.heading = wrap(this.heading + this.r * dt);
    this.x += (this.u * s + this.v * c) * dt; this.z += (-this.u * c + this.v * s) * dt;

    // tangage et pilonnement : chaque couple flotte pour son compte
    const squat = clamp(Fn - 0.33, 0, 0.3) * 0.09 - this.drive * 2.6e-6 / (R.m * l) - 0.02 * sh * sh; const rise = SPEC.foil ? this.lifted * 0.55 : 0; let lift = 0, trim = 0, hit = 0;
    for (let i = 0; i < STATIONS; i++) {
      const x = stationX(i) * l, d = H.h[i] + rise * (1 + x * 0.03) - this.y - this.pitch * x, e = H.vy[i] - this.w - this.q * x + this.u * (this.pitch - slopeF) * 0.6; this.sunk[i] = d; this.entry[i] = e;
      const dry = -0.40 * R.d, wet = d < dry ? dry : d > 0 ? d * (1 + FLARE[i] * Math.min(d, 1)) : d; let f = 15 * R.k * R.k * wet + (d > dry ? 3.2 * R.k : 0.4) * e; if (d < dry) f -= Math.max(0, G + 15 * R.k * R.k * dry) * Math.min(1, (dry - d) / (0.35 * R.d)); // hors de l'eau, il retombe de tout son poids
      if (i > 3 && e > 0.6 && d > -0.35 && d < 0.7) { const p = FLARE[i] * (e - 0.6) ** 2; f += 5 * p; hit += p * PART[i]; } // l'étrave évasée tape
      lift += PART[i] * f; trim += PART[i] * x * f;
    }
    this.w += lift * dt; this.y += this.w * dt; this.q += ((trim - TRIM0 * lift) / LEVER * 0.78 + 9 * squat) * dt; this.pitch += this.q * dt; this.u *= 1 - Math.min(0.02, hit * 0.55 * dt);
    const top = STATIONS - 1, e6 = this.entry[top], d6 = this.sunk[top]; this.bowWash = ease(this.bowWash, clamp((e6 * 0.55 + Math.max(u, 0) * 0.16) * (d6 > -0.45 ? 1 : 0), 0, 1.6), 9, dt); this.slamWait -= dt;
    if (e6 > 1.0 && d6 > -0.12 && d6 < 0.45 && this.slamWait <= 0 && this.u > 1) {
      const pw = clamp((e6 - 0.8) * 0.55 * this.u / 3, 0, 1.6); this.u *= 1 - 0.04 * pw; this.slamWait = 0.7; if (pw > 0.12) this.events.push({ type: 'slam', power: pw });
    }

    const sg = this.twa >= 0 ? 1 : -1;
    if (this.tackSign && sg !== this.tackSign && Math.abs(this.twa) < 1) this.events.push({ type: 'tack', power: 1 });
    this.tackSign = sg;
  }

  /** Chavirage : passé un angle, la voile touche l'eau. L'équipage grimpe sur la dérive et redresse le bateau. */
  private overturn(dt: number, d: number, power: number, push: (k: number) => void) {
    if (!this.capsized) { if (d > 72) { this.capsized = 0.01; this.events.push({ type: 'capsize', power: 1 }); } return; }
    this.capsized += dt; const s = Math.sign(this.heel); if (d > 88) push(-s * power * 1.6 * clamp((d - 88) / 12, 0, 2)); this.p *= 1 - Math.min(0.9, 1.6 * dt); this.mainSheet = Math.max(this.mainSheet, 0.75); if (this.capsized > 4.5) push(-s * power * clamp((this.capsized - 4.5) / 2.5, 0, 1.7));
    if (d < 22 && this.capsized > 4.5) { this.capsized = 0; this.p *= 0.2; this.events.push({ type: 'right', power: 1 }); }
  }
  /** Envoie ou affale le spi, une affaire de quelques secondes. */
  private hoistSpi(dt: number) { if (!this.spec.spi) return; const before = this.spi; this.spi = clamp(this.spi + (this.wantSpi ? dt / 5 : -dt / 3.5), 0, 1); if (before < 0.5 !== this.spi < 0.5) this.events.push({ type: 'spi', power: this.wantSpi ? 1 : 0 }); }

  /** Meilleurs angles de voile pour le vent apparent du moment, en degrés. */
  ideal(): { main: number; jib: number; luffing: boolean } {
    const a = Math.abs(this.awa) / DEG;
    if (a < 24) return { main: 3, jib: 10, luffing: true };
    // au près, la gîte fait préférer une incidence faible ; au portant, on ouvre jusqu'aux haubans
    const heelEase = clamp((Math.abs(this.heel) / DEG - this.spec.heelOK) * 0.9, 0, 14);
    const inc = lerp(17, 23, clamp((a - 30) / 60, 0, 1)), port = clamp((a - 115) / 50, 0, 1);
    return { main: clamp(lerp(a - inc, 86, port) + heelEase, 4, 86), jib: clamp(lerp(a - inc - 0.5, 72, port), 10, 72), luffing: false };
  }
  /** Rendement du réglage de 0 à 1, et sens de la correction (+1 : choquer, -1 : border). */
  trim(which: 'main' | 'jib') {
    if (which === 'jib' && !this.spec.jib) return { score: 1, fix: 0, err: 0 };
    const id = this.ideal(), cur = which === 'main' ? mainLimit(this.mainSheet) / DEG : jibLimit(this.jibSheet) / DEG, err = id[which] - cur;
    const tol = which === 'main' ? 5 : 5, span = 26;
    return { score: id.luffing ? 0 : clamp(1 - (Math.abs(err) - tol) / span, 0, 1), fix: Math.abs(err) < tol ? 0 : Math.sign(err), err };
  }
}
