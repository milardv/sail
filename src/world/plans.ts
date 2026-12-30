import * as THREE from 'three';
import type { Game } from '../game.ts';
import { cur } from '../sim/ships.ts';
import { clamp, lerp, smooth, wrap } from '../sim/math.ts';

type Shot = 'contre-jour' | 'etrave' | 'loin' | 'grue' | 'voiles' | 'passage' | 'ciel';
const SUITE: Shot[] = ['contre-jour', 'etrave', 'loin', 'grue', 'voiles', 'passage', 'ciel'], DUREE: Record<Shot, number> = { 'contre-jour': 17, etrave: 11, loin: 16, grue: 17, voiles: 12, passage: 15, ciel: 14 };
/** Suite de plans lents autour du bateau, chacun composé sur ce que le paysage offre : le soleil, la falaise, l'étrave, le sillage. */
export class Plans {
  private i = -1; private t = 0; private k = 0; private at = new THREE.Vector3(); private look = new THREE.Vector3(); private a = 0; private s = 1; private hd = 0; private p0 = new THREE.Vector3(); fov = 40; /** vrai à l'image où le plan change */ cut = true;
  constructor(private g: Game) {}
  start() { this.i = -1; this.t = 0; this.k = 1; }
  /** Relève l'azimut où la côte monte le plus haut à l'horizon ; nul s'il n'y a que la mer. */
  private skyline() { const g = this.g, b = g.boat; let best = 0.02, az: number | null = null; for (let q = 0; q < 32; q++) { const a = q / 32 * Math.PI * 2; let up = 0; for (let d = 150; d < 7000; d *= 1.18) up = Math.max(up, g.terrain.at(b.x + Math.sin(a) * d, b.z - Math.cos(a) * d) / d); if (up > best) { best = up; az = a; } } return az; }
  private free(a: number, D: number) { const g = this.g, b = g.boat; for (let d = 6; d <= D; d += 6) if (g.terrain.at(b.x + Math.sin(a) * d, b.z - Math.cos(a) * d) > -0.5) return false; return true; }
  private begin() {
    const g = this.g, b = g.boat, S = cur.ship, f = S.far, sun = g.sky.sun, sa = Math.atan2(sun.x, -sun.z); this.hd = b.heading; this.s = Math.random() < 0.5 ? -1 : 1;
    for (let n = 0; n < SUITE.length; n++) {
      this.i = (this.i + 1) % SUITE.length; const s = SUITE[this.i]; let ok = true;
      if (s === 'contre-jour') { this.a = sa + Math.PI + this.s * 0.16; ok = sun.y > 0.01 && sun.y < 0.5 && this.free(this.a, 30 * f); }
      else if (s === 'loin') { const c = this.skyline(); this.a = (c ?? sa + this.s * 0.35) + Math.PI; if (!this.free(this.a, 105 * f)) ok = false; }
      else if (s === 'grue') { this.a = b.heading + Math.PI + this.s * 0.55; ok = this.free(this.a, 34 * f); }
      else if (s === 'etrave') this.a = b.heading + b.tack * -0.62;
      else if (s === 'passage') { const c = this.s * 7 * Math.max(0.6, f), d = 20 + b.u * 7; this.p0.set(b.x + Math.sin(b.heading) * d + Math.cos(b.heading) * c, 0, b.z - Math.cos(b.heading) * d + Math.sin(b.heading) * c); ok = g.terrain.at(this.p0.x, this.p0.z) < -1; }
      if (ok) break;
    }
    this.t = 0; this.k = DUREE[SUITE[this.i]]; this.cut = true;
  }
  /** Avance le plan courant et pose la caméra. */
  update(dt: number, C: THREE.PerspectiveCamera, sea: (x: number, z: number) => number) {
    const g = this.g; this.t += dt; this.cut = false; if (this.i < 0 || this.t > this.k) this.begin();
    const b = g.boat, S = cur.ship, f = S.far, q = clamp(this.t / this.k, 0, 1), e = smooth(0, 1, q), P = this.at, L = this.look, H = S.mastHeight, polar = (a: number, d: number, y: number) => P.set(b.x + Math.sin(a) * d, y, b.z - Math.cos(a) * d); let floor = 0.55;
    switch (SUITE[this.i]) {
      case 'contre-jour': polar(this.a + this.s * lerp(-0.12, 0.12, q), lerp(31, 26, e) * f, lerp(1.0, 1.7, e)); L.set(b.x, H * 0.44, b.z); this.fov = 40; break;
      case 'etrave': { this.a += wrap(b.heading + b.tack * -0.62 - this.a) * Math.min(1, dt); polar(this.a, lerp(9.5, 8, e) * f, lerp(1.0, 1.9, e) * Math.max(0.55, f)); L.set(b.x + Math.sin(b.heading) * S.loa * 0.22, S.aim * 0.62 + b.y * 0.3, b.z - Math.cos(b.heading) * S.loa * 0.22); this.fov = 44; break; }
      case 'loin': polar(this.a + this.s * lerp(-0.05, 0.05, q), 100 * f, 3.2); L.set(b.x, H * 0.52, b.z); this.fov = lerp(17, 14.5, e); break;
      case 'grue': polar(this.a + this.s * 0.25 * e, lerp(12, 27, e) * f, lerp(1.6, 13, e) * f); L.set(b.x + Math.sin(this.hd) * 6 * e, lerp(H * 0.3, H * 0.34, e), b.z - Math.cos(this.hd) * 6 * e); this.fov = 48; break;
      case 'voiles': { const M = g.model.group.matrixWorld; P.set(-b.tack * S.beam * 0.30, S.eye[1] + 0.25, S.loa * 0.40).applyMatrix4(M); L.set(0, H * lerp(0.28, 0.62, e), -S.loa * 0.18).applyMatrix4(M); this.fov = 62; floor = 0.9; break; }
      case 'passage': P.copy(this.p0).setY(0.9); L.set(b.x, S.aim * 1.5, b.z); this.fov = 42; break;
      case 'ciel': polar(this.hd + 2.6 + this.s * lerp(-0.35, 0.35, q), lerp(24, 28, e) * f, lerp(20, 25, e) * f); L.set(b.x, 0, b.z); this.fov = 40; break;
    }
    P.y = Math.max(P.y, sea(P.x, P.z) + floor * Math.max(0.6, Math.min(f, 1.4)), g.terrain.at(P.x, P.z) + 2.5); C.position.copy(P); C.up.set(0, 1, 0); C.lookAt(L); if (this.cut) C.fov = this.fov;
  }
  /** Reste à courir avant la coupe, pour préparer le fondu. */ get left() { return this.k - this.t; }
}
