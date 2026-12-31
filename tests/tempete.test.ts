import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSea, sampleHull, sampleSea, significantHeight } from '../src/sim/waves.ts';
import { seaOf, weather, WEATHERS_LARGE } from '../src/sim/weather.ts';
import { Boat, type Env } from '../src/sim/boat.ts';
import { Pilot } from '../src/sim/pilot.ts';
import { SHIPS, type ShipId } from '../src/sim/ships.ts';
import { DEG, KT, rng } from '../src/sim/math.ts';

test('la tempête lève la plus grosse mer du jeu, sans que les crêtes se replient', () => {
  const H = (id: string) => significantHeight(buildSea({ ...seaOf(weather(id)), large: true })), t = H('tempete'); assert.ok(t > 15 && t < 20, `${t.toFixed(1)} m`); for (const w of WEATHERS_LARGE) if (w.id !== 'tempete') assert.ok(H(w.id) < t);
  const sea = buildSea({ ...seaOf(weather('tempete')), large: true }), r = rng(5); for (let n = 0; n < 4000; n++) { const x = r() * 1167, z = r() * 1167; let a = 1, b = 1, c = 0; const s = sea[0]; for (let i = 0; i < s.count; i++) { const [kx, kz, A, p] = s.data.subarray(i * 4, i * 4 + 4), C = Math.cos(kx * x + kz * z + p) * A / Math.hypot(kx, kz) * s.chop; a -= kx * kx * C; b -= kz * kz * C; c -= kx * kz * C; } assert.ok(a * b - c * c > 0); }
});
test('les quillards et le trimaran tiennent la tempête au portant', () => {
  const w = weather('tempete'), sea = buildSea({ ...seaOf(w), large: true }), W = w.kt * KT, d = w.dir * DEG; for (const id of ['sloop', 'cotre', 'class40', 'imoca', 'goelette', 'trimaran'] as ShipId[]) { let t = 0;
    const env: Env = { wind: (_x, _z, o) => { o.x = -Math.sin(d) * W; o.z = Math.cos(d) * W; }, sea: (x, z, o) => { sampleSea(sea, x, z, t, 1, o); }, depth: () => 3000, hull: (x, z, fx, fz, o) => { sampleHull(sea, x, z, fx, fz, t, 1, o); } };
    const b = new Boat(rng(2), SHIPS[id]), p = new Pilot(), hd = d - 125 * DEG; b.heading = hd; b.u = 4; p.reef(b, w.kt); for (let i = 0; i < 90 * 30; i++) { t += 1 / 90; p.steer(b, hd, 1 / 90); p.trim(b, 1 / 90, true, true, 4); b.step(1 / 90, env); assert.ok(!b.events.some(e => e.type === 'capsize'), id); b.events.length = 0; } assert.ok(Number.isFinite(b.x + b.y + b.heel) && b.sog > 4 * KT && Math.abs(b.heel) < 60 * DEG, `${id} : ${(b.sog / KT).toFixed(1)} nds`); }
});
