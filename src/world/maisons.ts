import * as THREE from 'three';
import { rng } from '../sim/math.ts';
import { inflate, type Terrain } from '../sim/world.ts';
import { BRUIT } from './bruit.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import type { Sky } from './sky.ts';

type V3 = [number, number, number];
/** Ce que porte une face ; le shader en tire ses pierres, ses ardoises et ses ouvertures. */
const MUR = 0, PIGNON = 1, ARDOISE = 2, CHAUME = 3, GRANIT = 4, LUCARNE = 5, PEINT = 6, MURET = 7, CABINE = 8;
const TERRE = 0, ZINC = 1, BLANC = 2, FAITE = 3;
const CREPI = 0, PIERRE = 1;

/** Accumule les faces d'une case de la carte. */
class Lot {
  p: number[] = []; n: number[] = []; a: number[] = []; b: number[] = []; i: number[] = []; /** faces de détail, oubliées au loin */ j: number[] = []; menu = false;
  /** `st` : abscisse et hauteur de chaque sommet le long de la face, en mètres. */
  face(q: V3[], n: V3, st: [number, number][], L: number, H: number, kind: number, id: number, style = 0, x = 0) {
    const s = this.p.length / 3; q.forEach((v, k) => { this.p.push(...v); this.n.push(...n); this.a.push(st[k][0], st[k][1], L, H); this.b.push(kind, id, style, x); });
    const I = this.menu ? this.j : this.i; I.push(s, s + 1, s + 2); if (q.length > 3) I.push(s, s + 2, s + 3);
  }
}

interface Rect { u0: number; u1: number; v0: number; v1: number }
/** Découpe une emprise en rectangles, du plus grand au plus petit : corps de logis, ailes, appentis. */
function decoupe(P: [number, number][]): Rect[] {
  const axis = (k: 0 | 1) => { const out: number[] = []; for (const v of P.map(p => p[k]).sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 0.9) out.push(v); return out; }, U = axis(0), V = axis(1), nu = U.length - 1, nv = V.length - 1; if (nu < 1 || nv < 1 || nu > 14 || nv > 14) return [];
  const inside = (x: number, y: number) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [a, b] = P[i], [e, f] = P[j]; if (b > y !== f > y && x < (e - a) * (y - b) / (f - b) + a) c = !c; } return c; }, full: boolean[] = [], out: Rect[] = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) full.push(inside((U[i] + U[i + 1]) / 2, (V[j] + V[j + 1]) / 2));
  while (out.length < 5) {
    let best = 9, R: number[] | null = null;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { let w = nu; for (let l = j; l < nv && w > i; l++) { let k = i; while (k < w && full[l * nu + k]) k++; w = k; if (w <= i) break; const du = U[w] - U[i], dv = V[l + 1] - V[j], s = du * dv; if (Math.min(du, dv) > 1.8 && s > best) { best = s; R = [i, j, w, l + 1]; } } }
    if (!R) break; out.push({ u0: U[R[0]], v0: V[R[1]], u1: U[R[2]], v1: V[R[3]] }); for (let j = R[1]; j < R[3]; j++) for (let i = R[0]; i < R[2]; i++) full[j * nu + i] = false;
  }
  return out;
}

/** Repère d'un corps de bâtiment : u le long du faîte, v en travers, y au-dessus du seuil. */
class Corps {
  constructor(readonly lot: Lot, private cx: number, private cz: number, private y: number, private ux: number, private uz: number, readonly id: number, readonly style: number) {}
  at(u: number, v: number, y: number): V3 { return [this.cx + u * this.ux - v * this.uz, this.y + y, this.cz + u * this.uz + v * this.ux]; }
  dir(u: number, v: number, y = 0): V3 { return [u * this.ux - v * this.uz, y, u * this.uz + v * this.ux]; }
  /** Mur vertical de a vers b ; l'abscisse croît dans le sens attendu par le shader (haut × normale). */
  mur(a: [number, number], b: [number, number], n: [number, number], H: number, kind: number, face = 0, low = -3.5, style = this.style) {
    const N = this.dir(n[0], n[1]), A = this.at(a[0], a[1], 0), B = this.at(b[0], b[1], 0), L = Math.hypot(b[0] - a[0], b[1] - a[1]); if ((B[0] - A[0]) * N[2] - (B[2] - A[2]) * N[0] < 0) [a, b] = [b, a];
    this.lot.face([this.at(a[0], a[1], low), this.at(b[0], b[1], low), this.at(b[0], b[1], H), this.at(a[0], a[1], H)], N, [[0, low], [L, low], [L, H], [0, H]], L, H, kind, this.id, style, face); return [a, b];
  }
  pan(q: [number, number, number][], n: V3, st: [number, number][], L: number, H: number, kind: number, x = 0) { this.lot.face(q.map(p => this.at(p[0], p[1], p[2])), n, st, L, H, kind, this.id, this.style, x); }
  /** Bloc droit, sans dessous. */
  bloc(u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, kind: number, x = 0) {
    for (const [a, b, n] of [[[u0, v0], [u1, v0], [0, -1]], [[u1, v0], [u1, v1], [1, 0]], [[u1, v1], [u0, v1], [0, 1]], [[u0, v1], [u0, v0], [-1, 0]]] as [number, number][][]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); this.pan([[a[0], a[1], y0], [b[0], b[1], y0], [b[0], b[1], y1], [a[0], a[1], y1]], this.dir(n[0], n[1]), [[0, y0], [L, y0], [L, y1], [0, y1]], L, y1, kind, x); }
    this.pan([[u0, v0, y1], [u1, v0, y1], [u1, v1, y1], [u0, v1, y1]], [0, 1, 0], [[0, 0], [u1 - u0, 0], [u1 - u0, v1 - v0], [0, v1 - v0]], u1 - u0, v1 - v0, kind, x);
  }
}

interface Forme { H: number; rise: number; chaume: boolean; souches: number; lucarnes: number; /** côté de la façade, -1 ou 1 en v */ face: number }
/** Corps de logis à deux pans : murs, pignons, toit épais, faîtage, souches de cheminée et lucarnes. */
function logis(c: Corps, r: Rect, f: Forme) {
  const { u0, u1, v0, v1 } = r, { H, rise } = f, vm = (v0 + v1) / 2, w = (v1 - v0) / 2, L = u1 - u0, top = H + rise, sl = Math.hypot(rise, w), ny = w / sl, nv = rise / sl, e = f.chaume ? 0.5 : 0.28, g = f.chaume ? 0.3 : 0.14, ep = f.chaume ? 0.34 : 0.09, kind = f.chaume ? CHAUME : ARDOISE;
  c.mur([u0, v0], [u1, v0], [0, -1], H, MUR, f.face < 0 ? 1 : 0); c.mur([u0, v1], [u1, v1], [0, 1], H, MUR, f.face > 0 ? 1 : 0);
  for (const [u, s] of [[u0, -1], [u1, 1]]) { const [a, b] = c.mur([u, v0], [u, v1], [s, 0], H, PIGNON); c.pan([[u, a[1], H], [u, b[1], H], [u, vm, top]], c.dir(s, 0), [[0, H], [2 * w, H], [w, top]], 2 * w, H, PIGNON); }
  for (const s of [-1, 1]) { // les deux pans, leur rive et leur égout
    const ve = vm + s * (w + e), ye = H - e * rise / w, n = c.dir(0, s * nv, ny), T = sl * (w + e) / w, A = u0 - g, B = u1 + g, up = ep / ny;
    c.pan([[A, ve, ye + up], [B, ve, ye + up], [B, vm, top + up], [A, vm, top + up]], n, [[0, 0], [B - A, 0], [B - A, T], [0, T]], B - A, T, kind);
    c.lot.menu = true; c.pan([[A, ve, ye - 0.03], [B, ve, ye - 0.03], [B, ve, ye + up], [A, ve, ye + up]], c.dir(0, s), [[0, 0], [B - A, 0], [B - A, ep], [0, ep]], B - A, ep, f.chaume ? CHAUME : PEINT, f.chaume ? 1 : ZINC);
    for (const [u, q] of [[A, -1], [B, 1]]) c.pan([[u, ve, ye - 0.03], [u, vm, top - 0.03], [u, vm, top + up], [u, ve, ye + up]], c.dir(q, 0), [[0, 0], [T, 0], [T, ep], [0, ep]], T, ep, f.chaume ? CHAUME : PEINT, f.chaume ? 1 : ZINC); c.lot.menu = false;
  }
  c.lot.menu = true;
  { const h = top + ep / ny, k = f.chaume ? 0.3 : 0.13, d = k * rise / w; for (const s of [-1, 1]) c.pan([[u0 - g, vm + s * k, h - d + 0.05], [u1 + g, vm + s * k, h - d + 0.05], [u1 + g, vm, h + 0.09], [u0 - g, vm, h + 0.09]], c.dir(0, s * 0.6, 0.8), [[0, 0], [L, 0], [L, k], [0, k]], L, k, f.chaume ? CHAUME : PEINT, f.chaume ? 2 : FAITE); }
  // souches dans l'épaisseur des pignons, couronnées d'une dalle et de mitrons
  for (let k = 0; k < f.souches; k++) { const u = k ? u1 - 0.36 : u0 + 0.36, y = top + (f.chaume ? 0.75 : 0.95) + ((c.id * 13.7 + k * 0.37) % 1) * 0.35, d = Math.min(0.62, w * 0.2); c.lot.menu = false; c.bloc(u - 0.34, u + 0.34, vm - d, vm + d, top - d * rise / w - 0.3, y, GRANIT); c.lot.menu = true; c.bloc(u - 0.43, u + 0.43, vm - d - 0.09, vm + d + 0.09, y, y + 0.11, GRANIT); for (const o of d > 0.45 ? [-0.27, 0.27] : [0]) c.bloc(u - 0.11, u + 0.11, vm + o - 0.11, vm + o + 0.11, y + 0.11, y + 0.42, PEINT, TERRE); }
  // lucarnes à fronton de granit, à l'aplomb de la façade
  if (f.lucarnes) { const s = f.face, vf = vm + s * w, hw = 0.68, hb = 1.42, hp = 0.78, t = w / rise, wy = H + hb; for (let k = 0; k < f.lucarnes; k++) { const u = u0 + L * (k + 0.5) / f.lucarnes, q = (y: number) => vf - s * (y - H) * t; if (hb + hp > rise - 0.25) break;
    const N = c.dir(0, s); c.pan([[u - hw, vf + s * 0.03, H - 0.45], [u + hw, vf + s * 0.03, H - 0.45], [u + hw, vf + s * 0.03, wy], [u - hw, vf + s * 0.03, wy]], N, [[-hw, -0.45], [hw, -0.45], [hw, hb], [-hw, hb]], hw, hb, LUCARNE); c.pan([[u - hw, vf + s * 0.03, wy], [u + hw, vf + s * 0.03, wy], [u, vf + s * 0.03, wy + hp]], N, [[0, 0], [2 * hw, 0], [hw, hp]], 2 * hw, hp, GRANIT);
    for (const d of [-1, 1]) { c.pan([[u + d * hw, vf, H], [u + d * hw, vf, wy], [u + d * hw, q(wy), wy]], c.dir(d, 0), [[0, 0], [0, hb], [hb * t, hb]], hb, hb, ARDOISE); const o = d * (hw + 0.16), yo = wy - 0.16 * hp / hw; c.pan([[u + o, vf + s * 0.2, yo + 0.07], [u, vf + s * 0.2, wy + hp + 0.07], [u, q(wy + hp), wy + hp + 0.07], [u + o, q(yo), yo + 0.07]], c.dir(d * 0.75, 0, 0.66), [[0, 0], [0, 1.1], [(hb + hp) * t, 1.1], [hb * t, 0]], 2, 1.1, ARDOISE, 1); c.pan([[u + o, vf + s * 0.2, yo - 0.03], [u, vf + s * 0.2, wy + hp - 0.03], [u, vf + s * 0.2, wy + hp + 0.07], [u + o, vf + s * 0.2, yo + 0.07]], N, [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], 1, 0.1, PEINT, ZINC); } } }
  c.lot.menu = false;
}
/** Appentis à un seul pan, adossé en v = `from`. */
function appentis(c: Corps, r: Rect, from: number, to: number, hi: number, lo: number) {
  const s = Math.sign(to - from), D = Math.abs(to - from), sl = Math.hypot(D, hi - lo), n = c.dir(0, s * (hi - lo) / sl, D / sl), L = r.u1 - r.u0, T = sl * (D + 0.22) / D, ve = to + s * 0.22, ye = lo - 0.22 * (hi - lo) / D; c.mur([r.u0, to], [r.u1, to], [0, s], lo, MUR);
  for (const [u, q] of [[r.u0, -1], [r.u1, 1]]) { const [a, b] = c.mur([u, from], [u, to], [q, 0], lo, PIGNON, 1); c.pan([[u, a[1], lo], [u, b[1], lo], [u, from, hi]], c.dir(q, 0), [[0, lo], [D, lo], [a[1] === from ? 0 : D, hi]], D, lo, PIGNON, 1); }
  c.pan([[r.u0 - 0.1, ve, ye + 0.09], [r.u1 + 0.1, ve, ye + 0.09], [r.u1 + 0.1, from, hi + 0.09], [r.u0 - 0.1, from, hi + 0.09]], n, [[0, 0], [L, 0], [L, T], [0, T]], L, T, ARDOISE, 1); c.pan([[r.u0 - 0.1, ve, ye - 0.03], [r.u1 + 0.1, ve, ye - 0.03], [r.u1 + 0.1, ve, ye + 0.09], [r.u0 - 0.1, ve, ye + 0.09]], c.dir(0, s), [[0, 0], [L, 0], [L, 0.1], [0, 0.1]], L, 0.1, PEINT, ZINC);
}

export interface Hameaux { group: THREE.Group; mat: THREE.ShaderMaterial; /** pieds d'hortensias au bas des façades : x, y, z, rayon, teinte */ massifs: Float32Array; /** faux dans l'emprise d'une maison */ libre: (x: number, z: number) => boolean }
/** Maisons de Névez et de l'Aven, bâties sur les vraies emprises de la BD TOPO : longères, chaumières, murets et pierres debout. */
export async function buildHamlets(sky: Sky, t: Terrain, url: string): Promise<Hameaux> {
  const raw = await inflate(url), v = new DataView(raw.buffer), n = v.getUint32(0, true), group = new THREE.Group(), T = t.info.size / 20, r = rng(11), lots = new Map<number, Lot>(), fleurs: number[] = []; let o = 4;
  const lot = (x: number, z: number) => { const k = Math.floor((z + t.info.size / 2) / T) * 20 + Math.floor((x + t.info.size / 2) / T); let g = lots.get(k); if (!g) lots.set(k, g = new Lot()); return g; }, taken = new Map<string, [number, number, number][]>(), todo: (() => void)[] = [];
  const libre = (x: number, z: number) => { for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) for (const [a, b, d] of taken.get(`${Math.floor(x / 40) + i},${Math.floor(z / 40) + j}`) ?? []) if (Math.hypot(a - x, b - z) < d) return false; return true; };
  for (let b = 0; b < n; b++) {
    const cx = v.getFloat32(o, true), cz = v.getFloat32(o + 4, true), h = v.getUint16(o + 10, true) / 10, m = v.getUint8(o + 15); o += 16; const pts: [number, number][] = []; for (let i = 0; i < m; i++, o += 4) pts.push([v.getInt16(o, true) / 10, v.getInt16(o + 2, true) / 10]);
    let best = 0, ux = 1, uz = 0; for (let i = 0; i < m; i++) { const a = pts[i], q = pts[(i + 1) % m], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L > best) { best = L; ux = (q[0] - a[0]) / L; uz = (q[1] - a[1]) / L; } }
    const R = decoupe(pts.map(p => [p[0] * ux + p[1] * uz, -p[0] * uz + p[1] * ux])); if (!R.length) continue; const g = lot(cx, cz), id = r(), petit = R.length < 3 && h < 5.6, area = (q: Rect) => (q.u1 - q.u0) * (q.v1 - q.v0), chaume = petit && cx < 900 && area(R[0]) < 150 && r() < 0.16, style = r() < (chaume ? 0.6 : 0.34) ? PIERRE : CREPI; let main = 0;
    R.forEach((q, k) => {
      let turn = q.v1 - q.v0 > q.u1 - q.u0; const a = turn ? { u0: q.v0, u1: q.v1, v0: -q.u1, v1: -q.u0 } : q, X = turn ? -uz : ux, Z = turn ? ux : uz, L = a.u1 - a.u0, D = a.v1 - a.v0, mu = (a.u0 + a.u1) / 2, mv = (a.v0 + a.v1) / 2, w0 = [cx + mu * X - mv * Z, cz + mu * Z + mv * X];
      { const key = `${Math.floor(w0[0] / 40)},${Math.floor(w0[1] / 40)}`; if (!taken.has(key)) taken.set(key, []); taken.get(key)!.push([w0[0], w0[1], Math.hypot(L, D) / 2 + 0.6]); }
      let sol = 0; for (const [i, j] of [[a.u0, a.v0], [a.u1, a.v0], [a.u0, a.v1], [a.u1, a.v1], [mu, mv]]) sol += Math.max(0.4, t.at(cx + i * X - j * Z, cz + i * Z + j * X)) / 5; const c = new Corps(g, cx, cz, sol + 0.12, X, Z, (id + k * 0.173) % 1, style), face = X > 0 ? 1 : -1; // façade au sud
      if (D > 13.5 || h > 11) { const H = Math.min(h, 14); logis(c, a, { H, rise: Math.min(D * 0.24, 5.5), chaume: false, souches: 0, lucarnes: 0, face }); return; }
      const part = area(q) / area(R[0]), H = k === 0 ? main = Math.min(6.1, Math.max(2.55, h * 0.8)) : Math.max(2.3, main * (part > 0.6 ? 0.95 : 0.72)); if (D < 3.4 && k > 0) { appentis(c, a, face > 0 ? a.v0 : a.v1, face > 0 ? a.v1 : a.v0, Math.min(main, 3.4), 2.25); return; }
      const body = { ...a }, max = 6.6 + c.id * 1.3; if (D > max + 1.6 && k === 0) { const cut = D - max; if (face > 0) { body.v0 = a.v0 + cut; appentis(c, a, body.v0, a.v0, Math.min(H - 0.1, 2.3 + cut * 0.42), 2.2); } else { body.v1 = a.v1 - cut; appentis(c, a, body.v1, a.v1, Math.min(H - 0.1, 2.3 + cut * 0.42), 2.2); } }
      const d = body.v1 - body.v0, rise = d / 2 * (chaume ? 1.12 : 1.02 + c.id * 0.16); logis(c, body, { H: chaume ? Math.min(H, 2.75) : H, rise, chaume, souches: k ? (part > 0.6 ? 1 : 0) : L > 8.5 ? 2 : 1, lucarnes: k || chaume || H > 4.35 && c.id > 0.4 ? 0 : Math.min(4, Math.max(1, Math.floor(L / 4.2))), face });
      if (k) return; const vf = face > 0 ? body.v1 : body.v0;
      for (let i = 0; i < 6; i++) { const u = a.u0 + (i + 0.2 + r() * 0.6) * L / 6; if (r() < 0.5 || Math.abs(u - mu) < 1) continue; const p = c.at(u, vf + face * (0.6 + r() * 0.3), 0), y = t.at(p[0], p[2]); if (y > 1.5) fleurs.push(p[0], y, p[2], 0.5 + r() * 0.45, r()); }
      const clos = r(), debout = cx < 900 && clos < 0.2; if (clos < 0.55) todo.push(() => enclos(c, g, t, a, vf, face, r, debout, libre));
    });
  }
  for (const g of lots.values()) g.menu = true; for (const f of todo) f(); for (const g of lots.values()) g.menu = false; cabines(lot(1250, -150), t);
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, glslVersion: THREE.GLSL3, uniforms: { ...sky.read, uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient }, uNight: { value: 0 } },
    vertexShader: `in vec4 fa, fb; out vec3 vW; out vec2 vS; flat out vec3 vN; flat out vec2 vD; flat out vec4 vB; void main(){ vW = position; vN = normal; vS = fa.xy; vD = fa.zw; vB = fb; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, fragmentShader: FACADES });
  for (const g of lots.values()) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); q.setAttribute('fa', new THREE.Float32BufferAttribute(g.a, 4)); q.setAttribute('fb', new THREE.Float32BufferAttribute(g.b, 4)); q.setIndex(g.i.concat(g.j)); q.computeBoundingSphere(); const mesh = new THREE.Mesh(q, mat), gros = g.i.length, tout = gros + g.j.length, S = q.boundingSphere!; mesh.matrixAutoUpdate = false; mesh.renderOrder = 1; mesh.onBeforeRender = (_r, _s, cam) => { q.setDrawRange(0, sky.read.uMir.value || cam.position.distanceTo(S.center) - S.radius > 650 ? gros : tout); }; group.add(mesh); }
  return { group, mat, massifs: Float32Array.from(fleurs), libre };
}

/** Clôture du jardin côté façade : muret de pierre sèche, ou les pierres debout propres à Névez. */
function enclos(c: Corps, g: Lot, t: Terrain, a: Rect, vf: number, face: number, r: () => number, debout: boolean, libre: (x: number, z: number) => boolean) {
  const m = 2.5 + r() * 4, d = 6 + r() * 6, u0 = a.u0 - m, u1 = a.u1 + m, v1 = vf + face * d, path: [number, number][] = [[u0, vf], [u0, v1], [u1, v1], [u1, vf]], gate = (u0 + u1) / 2;
  for (let k = 0; k < 3; k++) { const [ax, ay] = path[k], [bx, by] = path[k + 1], L = Math.hypot(bx - ax, by - ay), n = Math.ceil(L / (debout ? 0.62 : 1.9)), du = (bx - ax) / L, dv = (by - ay) / L;
    for (let i = 0; i < n; i++) {
      const s = i * L / n, e = (i + 1) * L / n, um = ax + du * (s + e) / 2, vm = ay + dv * (s + e) / 2; if (k === 1 && Math.abs(um - gate) < 1.4) continue; const A = c.at(ax + du * s, ay + dv * s, 0), B = c.at(ax + du * e, ay + dv * e, 0), ya = t.at(A[0], A[2]), yb = t.at(B[0], B[2]); if (Math.min(ya, yb) < 1.8 || Math.abs(ya - yb) > 1.3 || !libre((A[0] + B[0]) / 2, (A[2] + B[2]) / 2)) continue;
      const nx = (B[2] - A[2]) * n / L, nz = -(B[0] - A[0]) * n / L, id = r(), w = debout ? 0.09 : 0.22, h = debout ? 1.05 + id * 0.45 : 0.95, low = -0.7, j = debout ? 0.06 : 0; const p = (q: V3, y: number, o: number, k: number): V3 => [q[0] + nx * o * w - nz * k, y, q[2] + nz * o * w + nx * k];
      for (const o of [-1, 1]) g.face([p(A, ya + low, o, -j), p(B, yb + low, o, j), p(B, yb + h, o, j), p(A, ya + h - (debout ? id * 0.16 : 0), o, -j)], [nx * o, 0, nz * o], [[s, low], [e, low], [e, h], [s, h]], L, h, debout ? GRANIT : MURET, id, 1, 1);
      g.face([p(A, ya + h - (debout ? id * 0.16 : 0), -1, -j), p(B, yb + h, -1, j), p(B, yb + h, 1, j), p(A, ya + h - (debout ? id * 0.16 : 0), 1, -j)], [0, 1, 0], [[s, 0], [e, 0], [e, 2 * w], [s, 2 * w]], L, h, debout ? GRANIT : MURET, id, 1, 1);
      if (debout) for (const [q, y, k2, sg] of [[A, ya, -j, -1], [B, yb, j, 1]] as [V3, number, number, number][]) g.face([p(q, y + low, -1, k2), p(q, y + low, 1, k2), p(q, y + h - (sg < 0 ? id * 0.16 : 0), 1, k2), p(q, y + h - (sg < 0 ? id * 0.16 : 0), -1, k2)], [-nz * sg, 0, nx * sg], [[0, low], [2 * w, low], [2 * w, h], [0, h]], 2 * w, h, GRANIT, id, 1, 1);
    } }
}
/** Les cabines de bain blanches de la plage de Port Manec'h. */
function cabines(g: Lot, t: Terrain) {
  const a = [1238, -188], b = [1262, -128], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, n = 16; let y = 0; for (let k = 0; k <= n; k++) y = Math.max(y, t.at(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)); if (y < 1.5 || y > 12) return;
  for (let k = 0; k < n; k++) { const c = new Corps(g, a[0] + ux * (k + 0.5) * L / n, a[1] + uz * (k + 0.5) * L / n, t.at(a[0] + ux * (k + 0.5) * L / n, a[1] + uz * (k + 0.5) * L / n) + 0.25, ux, uz, (k * 0.618) % 1, CREPI), w = 0.95, d = 0.95, H = 2.05, p = 0.62; for (const s of [-1, 1]) { c.mur([-w, s * d], [w, s * d], [0, s], H, CABINE, 1, -1.5); c.pan([[-w, s * d, H], [w, s * d, H], [0, s * d, H + p]], c.dir(0, s), [[0, H], [2 * w, H], [w, H + p]], 2 * w, H, CABINE); c.mur([s * w, -d], [s * w, d], [s, 0], H, CABINE, 0, -1.5); c.pan([[s * (w + 0.12), -d - 0.2, H - 0.05], [s * (w + 0.12), d + 0.2, H - 0.05], [0, d + 0.2, H + p + 0.05], [0, -d - 0.2, H + p + 0.05]], c.dir(s * 0.55, 0, 0.83), [[0, 0], [2, 0], [2, 1], [0, 1]], 2, 1, PEINT, ZINC); } }
}

const FACADES = /* glsl */`precision highp float; in vec3 vW; in vec2 vS; flat in vec3 vN; flat in vec2 vD; flat in vec4 vB; out vec4 o; uniform vec3 uSunDir, uSunCol, uAmb; uniform float uNight; ${SKY_READ} ${AERIAL} ${HASH} ${BRUIT}
  float fw; float h1(float x){ return fract(sin(x * 127.1 + 3.7) * 43758.5453); }
  /** 1 dans le rectangle centré, bords adoucis à la taille du pixel */ float dans(vec2 p, vec2 h){ vec2 d = smoothstep(-fw, fw, h - abs(p)); return d.x * d.y; }
  /** moellons de granit : teinte de chaque pierre, a = joint */ vec4 moellons(vec2 p, float id, float haut){ float fin = smoothstep(0.22, 0.05, fw); p += (vec2(vnoise(p * 1.7 + id * 9.0), vnoise(p * 1.7 + 40.0)) - 0.5) * 0.16 + (vec2(vnoise(p * 5.3 + 11.0), vnoise(p * 5.3 + 70.0)) - 0.5) * 0.07; float r = floor(p.y / haut), k = h21(vec2(r, id * 71.0)); vec2 c = vec2(p.x / (haut * (1.35 + 0.7 * k)) + k * 13.0, p.y / haut), i = floor(c), f = fract(c); vec2 e = min(f, 1.0 - f) * vec2(haut * 1.6, haut); float j = (1.0 - smoothstep(0.004, 0.026 + fw, min(e.x, e.y))) * fin, a = h21(i + id * 31.0), b = h21(i * 1.7 + 5.0);
    vec3 s = mix(vec3(0.270, 0.256, 0.236), vec3(0.445, 0.412, 0.360), a * a); s = mix(s, s * vec3(1.16, 0.98, 0.74), step(0.78, b) * 0.7); s = mix(s, s * vec3(1.05, 0.95, 0.91), step(b, 0.16)); s = mix(vec3(0.345, 0.318, 0.275), s, fin); s *= 0.86 + 0.28 * vnoise(p * 23.0); return vec4(s * (0.80 + 0.28 * smoothstep(0.0, 0.35, min(f.y, 1.0 - f.y))), j); }
  vec3 granit(vec2 p){ return mix(vec3(0.30, 0.285, 0.26), vec3(0.47, 0.44, 0.385), fbm(p * 2.1 + vB.y * 50.0)) * (0.84 + 0.32 * vnoise(p * 34.0)); }
  vec3 volet(float id){ float q = h1(id * 3.1); return q < 0.30 ? vec3(0.045, 0.15, 0.30) : q < 0.46 ? vec3(0.62, 0.62, 0.58) : q < 0.62 ? vec3(0.10, 0.20, 0.14) : q < 0.76 ? vec3(0.24, 0.36, 0.42) : q < 0.88 ? vec3(0.28, 0.045, 0.035) : vec3(0.16, 0.30, 0.32); }
  /** ouverture la plus proche : centre, demi-taille, type (1 fenêtre, 2 porte, 3 grange) */ float baie(vec2 p, float L, float H, float id, bool pignon, bool face, out vec2 c, out vec2 h, out float w){
    c = vec2(0.0); h = vec2(0.0); w = 9.0; float ns = H > 4.35 ? max(2.0, floor((H + 0.5) / 2.8)) : 1.0, et = clamp(floor((p.y + 0.1) / 2.8), 0.0, ns - 1.0);
    if (pignon && face) return 0.0; if (pignon && L < 9.5) { if (L < 4.0) return 0.0; if (p.y > H - 0.25) { c = vec2(L * 0.5, H + 0.75); h = vec2(0.30, 0.42); return h1(id * 5.3 + vN.x) < 0.65 ? 1.0 : 0.0; } c = vec2(L * (0.32 + 0.36 * h1(id * 2.0 + et + vN.x)), et * 2.8 + 1.5); h = vec2(0.42, 0.55); if (c.y + h.y > H - 0.2) c.y = H - 0.2 - h.y; return h1(id * 9.1 + et * 3.0 + vN.z) < 0.50 ? 1.0 : 0.0; } if (p.y > H) return 0.0;
    float n = floor((L - 0.7) / (2.6 + 0.7 * h1(id * 7.0))); if (n < 1.0) return 0.0; w = (L - 0.7) / n; float i = clamp(floor((p.x - 0.35) / w), 0.0, n - 1.0); c.x = 0.35 + (i + 0.5) * w; float q = h21(vec2(i + 3.0, et + id * 57.0));
    if (face && et < 0.5 && i == floor(n * 0.5)) { c.y = 1.06; h = vec2(0.50, 1.04); return 2.0; }
    if (face && et < 0.5 && n > 3.5 && i == n - 1.0 && q < 0.45) { h = vec2(min(1.15, w * 0.5 - 0.35), 1.08); c.y = 1.08; return 3.0; }
    if (q < (face ? 0.06 : 0.42)) return 0.0; h = et > 0.5 ? vec2(0.46, min(0.60, (H - et * 2.8 - 0.5) * 0.5)) : vec2(0.50, 0.64); c.y = et > 0.5 ? min(H - 0.26 - h.y, et * 2.8 + 1.55) : 1.52; if (et < 0.5 && c.y + h.y > H - 0.16) c.y = H - 0.16 - h.y; return 1.0; }
  void main(){ if (uMir > 0.5 && vW.y < 0.0) discard;
    vec3 n = normalize(vN), V = vW - cameraPosition; float dist = length(V); V /= dist; vec2 p = vS; fw = max(max(fwidth(p.x), fwidth(p.y)) * 0.7, 0.002); int k = int(vB.x + 0.5); float id = vB.y, L = vD.x, H = vD.y, occ = 1.0, sun = 1.0, refl = 0.0; vec3 b = vec3(0.5), em = vec3(0.0), rn = n; bool pierre = vB.z > 0.5;
    vec3 Tn = vec3(n.z, 0.0, -n.x); float sn = max(dot(uSunDir, n), 0.02), near = smoothstep(140.0, 40.0, dist);
    if (k <= 1 || k == 5) {
      bool pign = k == 1; vec4 m = moellons(p, id, 0.215); vec3 chaux = mix(vec3(0.80, 0.775, 0.71), vec3(0.74, 0.69, 0.58), step(0.72, h1(id * 11.0))) * (0.93 + 0.12 * fbm(p * 1.3 + id * 40.0)); chaux *= 1.0 - 0.10 * smoothstep(0.52, 0.75, fbm(vec2(p.x * 2.6, p.y * 0.25) + id * 9.0));
      vec3 mur = pierre ? mix(m.rgb, vec3(0.50, 0.46, 0.385), m.a * 0.75) : chaux; vec3 taille = granit(p); float al = step(0.5, fract(p.y / 0.62)); b = mur; if (!pierre) b = mix(b, mix(m.rgb, vec3(0.45, 0.42, 0.36), m.a * 0.6), smoothstep(0.42 + fw, 0.36 - fw, p.y + 0.08 * vnoise(p * 3.0)));
      if (k < 5) { float q = min(p.x, L - p.x); b = mix(b, taille, smoothstep(fw, -fw, q - mix(0.26, 0.46, al)) * step(p.y, H + (pign ? 0.0 : 9.0)) * (pierre ? 0.75 : 1.0)); }
      vec2 c, h; float w, ty; vec3 pe = volet(id); if (k == 5) { c = vec2(0.0, 0.62); h = vec2(0.42, 0.58); ty = 1.0; w = 1.0; b = taille; } else ty = baie(p, L, H, id, pign, vB.w > 0.5, c, h, w);
      if (ty > 0.5) {
        vec2 d = p - c; bool in0 = all(lessThan(abs(d), h)); // encadrement de granit : jambages harpés, linteau d'un bloc, appui
        float enc = max(max(dans(d, vec2(h.x + mix(0.15, 0.27, al), h.y)), dans(d - vec2(0.0, h.y + 0.13), vec2(h.x + 0.27, 0.14))), ty < 1.5 ? dans(d + vec2(0.0, h.y + 0.07), vec2(h.x + 0.22, 0.075)) : 0.0); if (k < 5) b = mix(b, taille * (1.0 - 0.25 * smoothstep(0.03, 0.0, abs(abs(d.y - h.y - 0.13) - 0.14)) * near), enc);
        if (ty < 1.5 && k < 5 && !pign && w > 2.35 && h1(id * 17.0) > 0.28) { vec2 q = vec2(abs(d.x) - h.x - 0.31, d.y); float v = dans(q, vec2(0.24, h.y)); vec3 bois = pe * (0.86 + 0.14 * smoothstep(0.008, 0.02 + fw, abs(fract(q.x / 0.12) - 0.5) * 0.12)); bois *= 1.0 - 0.35 * dans(vec2(q.x, abs(q.y) - h.y * 0.6), vec2(0.24, 0.045)) * near; b = mix(b, b * 0.55, dans(q + vec2(0.0, 0.05), vec2(0.27, h.y + 0.02)) * (1.0 - v) * near); b = mix(b, bois, v); }
        if (in0) { float dn = max(-dot(V, n), 0.12), R = ty > 1.5 ? 0.16 : 0.21; vec2 q = d + vec2(dot(V, Tn), V.y) * R / dn; vec2 z = h - abs(q);
          if (min(z.x, z.y) < 0.0) { b = taille * 0.92; occ = 0.62; n = z.x < z.y ? -Tn * sign(q.x) : vec3(0.0, -sign(q.y), 0.0); } // tableau de la baie
          else { vec2 s = q + vec2(dot(uSunDir, Tn), uSunDir.y) * R / sn; sun = smoothstep(-0.03, 0.03, h.x - abs(s.x)) * smoothstep(-0.03, 0.03, h.y - abs(s.y)); occ = 0.75;
            float cadre = 1.0 - dans(q, h - 0.065); vec3 peint = h1(id * 23.0) < 0.62 ? vec3(0.74, 0.74, 0.70) : pe;
            if (ty > 1.5) { b = pe * (0.80 + 0.2 * smoothstep(0.006, 0.018 + fw, abs(fract(q.x / 0.14) - 0.5) * 0.14)); vec2 g = vec2(abs(q.x) - 0.2, q.y - 0.55); float ver = ty < 2.5 ? dans(g, vec2(0.13, 0.28)) : 0.0; b = mix(b, vec3(0.03), ver); refl = ver * 0.6; if (ty > 2.5) b *= 1.0 - 0.5 * smoothstep(0.02 + fw, 0.0, abs(q.x)); }
            else { float bois = max(cadre, 1.0 - smoothstep(0.034, 0.034 + fw * 1.5, abs(q.x))), row = 2.0 * h.y / 3.0; bois = max(bois, (1.0 - smoothstep(0.013, 0.013 + fw * 1.5, abs(fract((q.y + h.y) / row + 0.5) - 0.5) * row)) * smoothstep(0.10, 0.02, fw)); float rid = smoothstep(0.35, 0.5, abs(q.x) / h.x + 0.12 * q.y) * step(0.35, h1(id * 31.0 + floor(c.x) + floor(c.y))) , e = h21(vec2(floor(c.x * 3.0) + 7.0, floor(c.y) + id * 13.0)); vec3 vitre = mix(vec3(0.018, 0.020, 0.022), vec3(0.34, 0.33, 0.30), rid * 0.7);
              b = mix(vitre, peint, bois); refl = (1.0 - bois); em = vec3(1.0, 0.62, 0.28) * (1.0 - bois) * step(0.62, e) * uNight * 0.6 * (0.55 + 0.45 * rid); } } } }
      if (k < 5) { float dy = (pign ? 9.0 : H - p.y), po = 0.30 * max(uSunDir.y, 0.0) / sn; sun *= smoothstep(po - 0.04, po + 0.04 + fw, dy + 0.18); occ *= mix(0.55, 1.0, smoothstep(-0.25, 1.5, p.y)) * (pign ? 1.0 : mix(0.72, 1.0, smoothstep(0.0, 0.8, dy))); float mous = smoothstep(1.3, 0.0, p.y) * smoothstep(0.35, 0.65, fbm(p * 1.8 + id * 20.0)); b = mix(b, b * vec3(0.60, 0.68, 0.46), mous * 0.65); }
      n = normalize(n + near * 0.22 * (pierre ? 1.0 : 0.35) * vec3(vnoise(p * 9.0) - 0.5, vnoise(p * 9.0 + 17.0) - 0.5, vnoise(p * 9.0 + 31.0) - 0.5));
    } else if (k == 2) { // ardoises de Bretagne, lichen et mousse
      float fin = smoothstep(0.14, 0.03, fw), r = p.y / 0.15, i = floor(r); vec2 a = vec2(floor(p.x / 0.21 + 0.5 * mod(i, 2.0)), i); float e = h21(a + id * 17.0), g = fbm(p * 0.75 + id * 60.0); b = vec3(0.098, 0.108, 0.128) * mix(1.0, 0.70 + 0.62 * e, fin) * (0.82 + 0.36 * h1(id * 41.0)); b = mix(b, b * vec3(1.25, 1.0, 0.85), step(0.86, e) * fin * 0.6); b *= 1.0 - 0.42 * fin * smoothstep(0.22, 0.02, fract(r));
      float li = smoothstep(0.50, 0.66, g + 0.18 * vnoise(p * 9.0)); b = mix(b, vec3(0.235, 0.225, 0.155), li * 0.55); b = mix(b, vec3(0.085, 0.115, 0.035), smoothstep(0.54, 0.70, fbm(p * 1.1 + id * 23.0 + 9.0)) * smoothstep(2.6, 0.0, p.y) * 0.7);
      refl = 0.30 * (1.0 - li); rn = normalize(n + 0.10 * (vec3(e, h21(a + 9.0), h21(a + 4.0)) - 0.5) * fin);
      if (vB.w < 0.5 && h1(id * 61.0) < 0.42 && H > 3.4) { float nb = floor(L / 4.5), w = L / max(nb, 1.0), j = floor(p.x / w); vec2 d = vec2(p.x - (j + 0.5) * w, p.y - H * 0.52); float v = dans(d, vec2(0.42, 0.56)), g2 = dans(d, vec2(0.34, 0.48)); if (h21(vec2(j, id * 7.0)) < 0.5) { b = mix(b, vec3(0.05), v); b = mix(b, vec3(0.02), g2); refl = mix(refl, 0.9, g2); em = vec3(1.0, 0.62, 0.28) * g2 * uNight * 0.35 * step(0.6, h1(id * 5.0 + j)); } }
    } else if (k == 3) { // chaume patiné ; le faîte est planté d'iris
      float br = vnoise(vec2(p.x * 22.0, p.y * 1.7)) * 0.6 + vnoise(vec2(p.x * 7.0, p.y * 0.9 + 5.0)) * 0.4; b = mix(vec3(0.125, 0.100, 0.068), vec3(0.33, 0.265, 0.17), mix(0.5, br, smoothstep(0.3, 0.05, fw))) * (0.85 + 0.3 * fbm(p * 0.6 + id * 30.0)); b = mix(b, vec3(0.105, 0.125, 0.045), smoothstep(0.46, 0.68, fbm(p * 0.9 + id * 12.0)) * 0.6); if (vB.w > 1.5) b = mix(vec3(0.16, 0.135, 0.10), vec3(0.07, 0.15, 0.035), smoothstep(0.35, 0.6, vnoise(vec2(p.x * 5.0, id * 9.0)))); else if (vB.w > 0.5) b *= 0.62; n = normalize(n + near * 0.5 * vec3(vnoise(p * vec2(22.0, 2.0)) - 0.5, 0.0, vnoise(p * vec2(22.0, 2.0) + 9.0) - 0.5));
    } else if (k == 4) { vec2 q = vB.w > 0.5 ? p * vec2(1.0, 0.8) : p; b = granit(q); if (vB.w < 0.5) { vec4 m = moellons(p, id, 0.25); b = mix(m.rgb, vec3(0.40, 0.37, 0.31), m.a * 0.7); } b = mix(b, vec3(0.52, 0.36, 0.07), smoothstep(0.60, 0.70, fbm(vW.xz * 2.3 + vW.y * 1.9)) * 0.6); b = mix(b, vec3(0.42, 0.44, 0.35), smoothstep(0.52, 0.66, fbm(vW.zx * 1.7 + vW.y * 2.3 + 8.0)) * 0.45); if (vB.w > 0.5) occ = mix(0.5, 1.0, smoothstep(-0.1, 0.7, p.y));
      n = normalize(n + near * 0.35 * vec3(vnoise(p * 11.0) - 0.5, vnoise(p * 11.0 + 7.0) - 0.5, vnoise(p * 11.0 + 23.0) - 0.5));
    } else if (k == 7) { vec4 m = moellons(p, id * 0.01 + 0.3, 0.19); b = mix(m.rgb * 0.95, vec3(0.045), m.a * 0.85); b = mix(b, vec3(0.44, 0.46, 0.36), smoothstep(0.5, 0.68, fbm(p * 1.9 + 3.0)) * 0.5); b = mix(b, vec3(0.09, 0.13, 0.04), smoothstep(0.50, 0.64, fbm(p * 0.8 + 30.0)) * 0.75); occ = mix(0.45, 1.0, smoothstep(-0.1, 0.6, p.y)); if (n.y > 0.5) occ = 1.0;
    } else if (k == 8) { b = vec3(0.80, 0.79, 0.75) * (1.0 - 0.22 * smoothstep(0.012 + fw, 0.0, abs(fract(p.y / 0.16) - 0.5) * 0.16) * near); if (vB.w > 0.5) { float d = dans(p - vec2(L * 0.5, 0.92), vec2(0.40, 0.92)); b = mix(b, mix(vec3(0.07, 0.22, 0.42), vec3(0.75, 0.74, 0.70), step(0.5, h1(id * 3.0))), d); } occ = mix(0.6, 1.0, smoothstep(-0.2, 0.9, p.y));
    } else { int q = int(vB.w + 0.5); b = q == 0 ? vec3(0.42, 0.17, 0.085) : q == 1 ? vec3(0.17, 0.18, 0.19) : q == 2 ? vec3(0.76, 0.75, 0.71) : mix(vec3(0.36, 0.17, 0.10), vec3(0.32, 0.31, 0.28), step(0.4, h1(id * 19.0))) * (0.8 + 0.3 * step(0.5, fract(p.x / 0.7))); }
    vec2 rl = relief(vW.xz); float dif = max(dot(n, uSunDir), 0.0) * rl.x * sun; vec3 c = b * occ * (uAmb * (0.62 + 0.38 * n.y) * 1.12 * mix(0.55, 1.0, rl.y) + uSunCol * vec3(1.0, 0.86, 0.62) * (0.055 + 0.12 * max(-dot(n, uSunDir), 0.0) + 0.05 * (1.0 - n.y)) * smoothstep(-0.05, 0.2, uSunDir.y)) + b * uSunCol * dif * 1.42 + em;
    if (refl > 0.0) { vec3 r = reflect(V, rn); float f = 0.05 + 0.95 * pow(1.0 - max(-dot(V, rn), 0.0), 5.0); r.y = abs(r.y) + 0.02; vec3 s = skyLod(normalize(r), k == 2 ? 4.5 : 1.5).rgb; c += refl * f * s * mix(0.6, 1.0, rl.y) * (k == 2 ? 0.8 : 1.25) + refl * uSunCol * rl.x * pow(max(dot(normalize(r), uSunDir), 0.0), k == 2 ? 24.0 : 260.0) * (k == 2 ? 0.10 : 5.0); }
    o = vec4(aerial(c, vW, cameraPosition), 1.0); }`;
