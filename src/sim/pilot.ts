import { clamp, DEG, ease, wrap } from './math.ts';
import { Boat, jibSheetFor, mainSheetFor } from './boat.ts';

/** Équipier automatique : tient un cap ou une allure et règle les voiles. */
export class Pilot {
  private i = 0;
  steer(b: Boat, target: number, dt: number, gain = 1) {
    const e = wrap(target - b.heading); this.i = clamp(this.i + e * dt * 0.12, -0.35, 0.35);
    if (Math.abs(e) > 0.5) this.i = 0;
    b.helm = ease(b.helm, clamp((e * 1.9 - b.r * 1.7) * gain + this.i, -1, 1), 7, dt);
  }
  trim(b: Boat, dt: number, main = true, jib = true, rate = 1.6) {
    const id = b.ideal();
    const over = clamp((Math.abs(b.heel) / DEG - b.spec.heelOK + 2) / (b.spec.heelOK * 0.58), 0, 1) * (b.spec.capsize ? 0.5 : 0.22); // dans la risée, on choque
    if (main) b.mainSheet = ease(b.mainSheet, Math.min(1, mainSheetFor(id.main) + over), rate, dt);
    if (jib) b.jibSheet = ease(b.jibSheet, jibSheetFor(id.jib), rate, dt);
  }
  /** Réduction de voilure d'un équipage prudent, selon le vent réel en nœuds. */
  reef(b: Boat, kt: number) { if (!b.spec.reefs) return; b.reef = kt > 24 ? 2 : kt > 19 ? 1 : 0; b.furl = kt > 30 ? 0.65 : kt > 23 ? 0.42 : kt > 17.5 ? 0.18 : 0; }
  /** Spi au portant, tant que le vent le permet. */
  kite(b: Boat) { if (b.spec.spi) { const a = Math.abs(b.twa) / DEG; b.wantSpi = b.wantSpi ? a > 98 && b.tws < 12 : a > 112 && b.tws < 10.5; } }
}
export const headingFor = (twd: number, twaDeg: number) => wrap(twd - twaDeg * DEG);
