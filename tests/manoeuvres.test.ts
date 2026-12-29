import test from 'node:test';
import assert from 'node:assert/strict';
import { Boat, type Env } from '../src/sim/boat.ts';
import { headingFor, Pilot } from '../src/sim/pilot.ts';
import { DEG, KT, rng, wrap } from '../src/sim/math.ts';

const flat = (kt: number): Env => ({ wind: (_x, _z, o) => { o.x = 0; o.z = kt * KT; }, sea: (_x, _z, o) => { o.h = o.sx = o.sz = o.vx = o.vy = o.vz = 0; }, depth: () => 50 });
const run = (b: Boat, env: Env, secs: number, f: (dt: number) => void) => { const dt = 1 / 90; for (let t = 0; t < secs; t += dt) { f(dt); b.step(dt, env); b.events.length = 0; } };
const sail = (kt: number, twa: number) => { const b = new Boat(rng(1)), p = new Pilot(), h = headingFor(0, twa), e = flat(kt); b.heading = h; b.u = 2; p.reef(b, kt); run(b, e, 75, dt => { p.steer(b, h, dt); p.trim(b, dt); }); return b; };

test('planté face au vent, on repart en tenant la barre', () => {
  for (const furl of [0, 1]) for (const kt of [8, 12, 20, 26]) for (const helm of [1, -1]) {
    const b = sail(kt, 45); if (furl) b.furl = 1; const e = flat(kt), p = new Pilot(); run(b, e, 40, dt => { p.steer(b, 0, dt); p.trim(b, dt); }); const v0 = b.u / KT, a0 = b.twa / DEG; let out = 0, t = 0, side = 0;
    run(b, e, 60, dt => { t += dt; b.helm = helm; p.trim(b, dt); if (!out && Math.abs(b.twa) > 50 * DEG) { out = t; side = Math.sign(b.twa); } });
    console.log(`${kt} nds, génois ${furl ? 'roulé' : 'dehors'}, barre ${helm} : ${v0.toFixed(1)} nds à ${a0.toFixed(0)}°, dégagé en ${out.toFixed(1)} s côté ${side}`); assert.equal(side, -helm, 'dégagé du mauvais côté'); assert.ok(out > 0 && out < 25, `resté face au vent (${kt} nds, génois ${furl ? 'roulé' : 'dehors'}, barre ${helm})`);
  }
});
test('vitesse gardée dans un virement selon la barre', () => {
  for (const kt of [8, 12, 18]) for (const h of [0.35, 0.6, 1]) {
    const b = sail(kt, 45), e = flat(kt), p = new Pilot(), s = Math.sign(b.twa), v0 = b.u / KT; let min = 9, t = 0, done = 0; run(b, e, 25, dt => { t += dt; if (!done) { b.helm = s * h; if (Math.sign(b.twa) !== s && Math.abs(b.twa) > 40 * DEG) done = t; } else p.steer(b, headingFor(0, -s * 47), dt); p.trim(b, dt, true, true, 1.3); min = Math.min(min, b.u / KT); });
    console.log(`${kt} nds, barre ${h} : ${v0.toFixed(1)} → mini ${min.toFixed(1)}, ${done.toFixed(1)} s, après 25 s ${(b.u / KT).toFixed(1)}`); if (kt === 12 && h >= 0.6) assert.ok(done > 0 && min > 2, `vitesse mini ${min.toFixed(1)}`);
  }
});
void wrap;
