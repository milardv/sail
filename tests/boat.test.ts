import test from 'node:test';
import assert from 'node:assert/strict';
import { Boat, type Env } from '../src/sim/boat.ts';
import { headingFor, Pilot } from '../src/sim/pilot.ts';
import { buildSea, CHINE, hullSea, sampleHull, sampleSea, significantHeight, stationX } from '../src/sim/waves.ts';
import { DEG, KT, rng, wrap } from '../src/sim/math.ts';

const flat = (kt: number, twd = 0): Env => ({
  wind: (_x, _z, o) => { o.x = -Math.sin(twd) * kt * KT; o.z = Math.cos(twd) * kt * KT; },
  sea: (_x, _z, o) => { o.h = o.sx = o.sz = o.vx = o.vy = o.vz = 0; }, depth: () => 50,
});
const run = (b: Boat, env: Env, secs: number, f: (dt: number) => void = () => {}) => { const dt = 1 / 90; for (let t = 0; t < secs; t += dt) { f(dt); b.step(dt, env); b.events.length > 200 && (b.events.length = 0); } };
const sail = (kt: number, twa: number) => { const b = new Boat(rng(1)), p = new Pilot(), h = headingFor(0, twa), e = flat(kt); b.heading = h; b.u = 2; p.reef(b, kt); run(b, e, 75, dt => { p.steer(b, h, dt); p.trim(b, dt); }); return b; };

test('polaires d’un croiseur de 9,6 m', () => {
  const rows: string[] = [], sp: Record<string, number> = {};
  for (const kt of [6, 12, 18, 25]) for (const a of [32, 42, 50, 60, 90, 120, 150, 178]) {
    const b = sail(kt, a); sp[`${kt}/${a}`] = b.u / KT;
    rows.push(`${kt} nds ${a}° : ${(b.u / KT).toFixed(1)} nds, VMG ${(b.vmg / KT).toFixed(1)}, gîte ${(b.heel / DEG).toFixed(0)}°, dérive ${(b.leeway / DEG).toFixed(1)}°, barre ${(b.helm * 32).toFixed(0)}°, AWA ${(b.awa / DEG).toFixed(0)}, AWS ${(b.aws / KT).toFixed(0)}`);
  }
  console.log(rows.join('\n'));
  assert.ok(sp['12/42'] > 4.8 && sp['12/42'] < 6.6); assert.ok(sp['12/90'] > 6.2 && sp['12/90'] < 8);
  assert.ok(sp['6/42'] > 2.6 && sp['6/42'] < 4.8); assert.ok(sp['12/178'] > 3.8 && sp['12/178'] < sp['12/120']);
  assert.ok(sp['12/32'] < sp['12/42'] - 0.5, 'trop près du vent, on ralentit');
});
test('virement de bord réussi avec de la vitesse', () => {
  const b = sail(12, 45), p = new Pilot(), e = flat(12); const tgt = headingFor(0, -45); let min = 9, done = 0, t = 0;
  run(b, e, 25, dt => { t += dt; p.steer(b, tgt, dt); p.trim(b, dt); min = Math.min(min, b.u); if (!done && Math.abs(wrap(b.heading - tgt)) < 0.1) done = t; });
  console.log(`virement en ${done.toFixed(1)} s, vitesse mini ${(min / KT).toFixed(1)}, après 25 s ${(b.u / KT).toFixed(1)}`);
  assert.ok(done > 3 && done < 14); assert.ok(min > 0.5 && b.u / KT > 4); assert.equal(b.jibSide, Math.sign(b.boom));
});
test('face au vent, le bateau s’arrête puis cule', () => {
  const b = sail(12, 45), e = flat(12), p = new Pilot(); run(b, e, 30, dt => { p.steer(b, 0, dt); b.jibSheet = 1; }); console.log('face au vent', (b.u / KT).toFixed(2)); assert.ok(b.u < 0.6);
});
test('empannage : la bôme traverse', () => {
  const b = sail(14, 160), e = flat(14), p = new Pilot(); b.events.length = 0; const side = Math.sign(b.boom); run(b, e, 14, dt => { p.steer(b, headingFor(0, -150), dt); });
  const ev = b.events.filter(x => x.type === 'gybe' || x.type === 'boom').map(x => x.power.toFixed(1)); console.log('empannage', ev); assert.equal(Math.sign(b.boom), -side); assert.ok(ev.length > 0);
});
test('cape : foc à contre, barre dessous, presque arrêté', () => {
  const b = sail(20, 48), e = flat(20), p = new Pilot(); b.crewJib = false;
  let t = 0, log = '';
  run(b, e, 100, dt => { t += dt; if (b.twa > -0.35 && t < 20) p.steer(b, headingFor(0, -42), dt); else { b.helm = Math.sign(b.twa); b.mainSheet = 0.14; } if (t % 8 < dt) log += ` ${t.toFixed(0)}s:${(b.twa / DEG).toFixed(0)}°/${(b.u / KT).toFixed(1)}`; });
  console.log(log);
  console.log('cape', (b.sog / KT).toFixed(2), 'TWA', (b.twa / DEG).toFixed(0), 'à contre', b.jibBacked, 'r', b.r.toFixed(3)); assert.ok(b.sog / KT < 2.6); assert.ok(Math.abs(b.twa) / DEG > 25 && Math.abs(b.twa) / DEG < 90);
});
test('trop de toile : départ au lof', () => {
  const b = sail(12, 80), e = flat(33), p = new Pilot(); b.reef = 0; b.furl = 0; b.mainSheet = 0.3; b.jibSheet = .3; const h = b.heading; let heel = 0; run(b, e, 14, dt => { p.steer(b, h, dt); heel = Math.max(heel, Math.abs(b.heel)); });
  console.log('gîte max', (heel / DEG).toFixed(0), 'écart de cap', (wrap(b.heading - h) / DEG).toFixed(0)); assert.ok(heel / DEG > 38); assert.ok(heel / DEG < 100);
});
test('mer : hauteur réaliste et bateau stable', () => {
  for (const [w, f] of [[4, 10], [8, 30], [14, 40]]) { const s = buildSea({ wind: w, windDir: 5.5, fetch: f, swellHeight: 0.4, swellPeriod: 6, swellDir: 4 }); console.log(`vent ${w} m/s, fetch ${f} km : Hs ${significantHeight(s).toFixed(2)} m`); }
  const sea = buildSea({ wind: 11, windDir: 0, fetch: 40, swellHeight: 0.4, swellPeriod: 6, swellDir: 4 }); let t = 0;
  const e: Env = { ...flat(21), sea: (x, z, o) => { sampleSea(sea, x, z, t, 1, o); }, hull: (x, z, fx, fz, o) => { sampleHull(sea, x, z, fx, fz, t, 1, o); } }, b = new Boat(rng(2)), p = new Pilot(), h = headingFor(0, 48); b.heading = h; b.u = 2; p.reef(b, 21); let pm = 0, st = performance.now();
  run(b, e, 60, dt => { t += dt; p.steer(b, h, dt); p.trim(b, dt); pm = Math.max(pm, Math.abs(b.pitch)); });
  console.log(`dans la mer : ${(b.u / KT).toFixed(1)} nds, tangage max ${(pm / DEG).toFixed(0)}°, chocs ${b.events.filter(x => x.type === 'slam').length}, coût ${((performance.now() - st) / 5400).toFixed(3)} ms/pas`); assert.ok(b.u / KT > 3.5); assert.ok(pm / DEG < 25);
});
test('la carène lit la même mer que le reste du jeu', () => {
  const sea = buildSea({ wind: 11, windDir: 0, fetch: 40, swellHeight: 0.4, swellPeriod: 6, swellDir: 4 }), o = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 }, H = hullSea(); let e2 = 0, h2 = 0, n = 0;
  for (let k = 0; k < 60; k++) { const x = k * 7.3, z = k * -4.1, a = k * 0.7, f = [Math.sin(a), -Math.cos(a)], t = k * 1.9; sampleHull(sea, x, z, f[0], f[1], t, 1, H); for (let i = 0; i < 13; i++) { const q = i - 7, d = stationX(i < 7 ? i : 1 + (q >> 1) * 2), l = i < 7 ? 0 : q & 1 ? -CHINE : CHINE; sampleSea(sea, x + f[0] * d - f[1] * l, z + f[1] * d + f[0] * l, t, 1, o, 3); e2 += (o.h - H.h[i]) ** 2; h2 += o.h ** 2; n++; } }
  console.log(`écart ${(Math.sqrt(e2 / n) * 100).toFixed(1)} cm pour une mer de ${(Math.sqrt(h2 / n) * 100).toFixed(0)} cm`); assert.ok(e2 / h2 < 0.02);
});
test('la coque suit la houle et retrouve son assiette', () => {
  const e = flat(0), b = new Boat(rng(1)); b.y = 0.4; b.pitch = 0.12; run(b, e, 4, () => {}); assert.ok(Math.abs(b.y) < 0.02 && Math.abs(b.pitch) < 0.01, `y ${b.y}, tangage ${b.pitch}`); run(b, e, 6, () => { assert.ok(Math.abs(b.y) < 0.02); });
});
