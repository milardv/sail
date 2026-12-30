import test from 'node:test';
import assert from 'node:assert/strict';
import { Boat, type Env } from '../src/sim/boat.ts';
import { headingFor, Pilot } from '../src/sim/pilot.ts';
import { SHIPS, type ShipId } from '../src/sim/ships.ts';
import { DEG, KT, rng, wrap } from '../src/sim/math.ts';

const flat = (kt: number): Env => ({ wind: (_x, _z, o) => { o.x = 0; o.z = kt * KT; }, sea: (_x, _z, o) => { o.h = o.sx = o.sz = o.vx = o.vy = o.vz = 0; }, depth: () => 50 });
const run = (b: Boat, env: Env, secs: number, f: (dt: number) => void = () => {}) => { const dt = 1 / 90; for (let t = 0; t < secs; t += dt) { f(dt); b.step(dt, env); b.events.length > 200 && (b.events.length = 0); } };
const sail = (id: ShipId, kt: number, twa: number, secs = 70) => { const b = new Boat(rng(1), SHIPS[id]), p = new Pilot(), h = headingFor(0, twa), e = flat(kt); b.heading = h; b.u = 1.5; p.reef(b, kt); run(b, e, b.spec.lwl > 15 ? secs * 2 : secs, dt => { p.steer(b, h, dt); p.trim(b, dt); p.kite(b); }); return b; };
/** Vitesses attendues par 12 nœuds de vent : près, travers, grand largue. */
const EXPECT: Record<Exclude<ShipId, 'sloop'>, [number, number][]> = {
  optimist: [[2, 4], [2.8, 5.5], [2.2, 5]], laser: [[3.2, 5.6], [5, 9], [4, 8.5]], hobie: [[4.5, 11], [9, 17], [7, 15]], cotre: [[4, 7], [6, 9], [5, 8.5]],
  class40: [[6, 9], [8, 13], [8, 13]], imoca: [[7.5, 12], [11, 20], [11, 21]], goelette: [[5, 10], [7.5, 13], [6, 12]], trimaran: [[12, 22], [20, 34], [13, 32]],
};
for (const [id, want] of Object.entries(EXPECT) as [Exclude<ShipId, 'sloop'>, [number, number][]][]) test(`allures : ${SHIPS[id].name}`, () => {
  const rows: string[] = []; for (const kt of [6, 12, 20]) for (const a of [48, 90, 135, 170]) { const b = sail(id, kt, a); rows.push(`${kt}/${a}° ${(b.u / KT).toFixed(1)} nds gîte ${(b.heel / DEG).toFixed(0)}° dérive ${(b.leeway / DEG).toFixed(1)}° barre ${(b.helm * 32).toFixed(0)}°${b.spi ? ' spi' : ''}${b.capsized ? ' CHAVIRÉ' : ''}`); }
  console.log(SHIPS[id].name + '\n  ' + rows.join('\n  ')); [48, 90, 135].forEach((a, i) => { const b = sail(id, 12, a), k = b.u / KT; assert.ok(k >= want[i][0] && k <= want[i][1], `${a}° : ${k.toFixed(1)} nds`); assert.ok(Math.abs(b.helm) < 0.8, 'barre équilibrée'); assert.ok(!b.capsized); });
});
test('chaque bateau vire de bord', () => {
  for (const id of Object.keys(SHIPS) as ShipId[]) {
    const b = sail(id, 12, 50, 40), p = new Pilot(), h = headingFor(0, -52); let t = 0, done = 0, min = 99; run(b, flat(12), 90, dt => { t += dt; p.steer(b, h, dt); p.trim(b, dt); min = Math.min(min, b.u); if (!done && Math.abs(wrap(b.heading - h)) < 0.15) done = t; });
    console.log(`${id} : virement en ${done.toFixed(1)} s, mini ${(min / KT).toFixed(1)} nds, puis ${(b.u / KT).toFixed(1)}`); assert.ok(done > 0.8 && done < 60, id); assert.ok(b.u / KT > 1.5, id);
  }
});
test('un dériveur trop bordé chavire, puis se redresse', () => {
  const b = sail('laser', 12, 80, 20), e = flat(28), h = b.heading, p = new Pilot(); let over = false; run(b, e, 25, dt => { p.steer(b, h, dt); if (!b.capsized && !over) b.mainSheet = 0.1; over ||= b.capsized > 0; if (over) b.mainSheet = 0.9; });
  assert.ok(over); run(b, flat(8), 20, dt => p.trim(b, dt)); console.log('après', (b.heel / DEG).toFixed(0)); assert.equal(b.capsized, 0); assert.ok(Math.abs(b.heel) < 40 * DEG);
});
