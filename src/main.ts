import { goldFor, metres, passageKey, type ShipId, SHIPS } from './sim/ships.ts';
import '@fontsource-variable/bricolage-grotesque/standard.css';
import './ui/style.css';
import { Game, settings } from './game.ts';
import { Free, PASSAGES, Race, Voyage } from './modes.ts';
import { LESSONS, LessonRun, type View } from './school/lessons.ts';
import { KT } from './sim/math.ts';
import { liveWeather, weather, weathersOf } from './sim/weather.ts';
import { Tuto } from './school/tuto.ts';
import { Chart } from './ui/chart.ts';
import { Hud } from './ui/hud.ts';
import { PLACES, ZONES, zoneOf, type ZoneId } from './zones.ts';
import { Menu, persist, save, type Go } from './ui/menu.ts';

const ui = document.querySelector<HTMLElement>('#ui')!, load = document.createElement('div'); load.className = 'chargement'; load.innerHTML = '<h1 class="titre"><span>Grand</span><span>Largue</span></h1><p></p><i></i>'; ui.append(load);
const fail = (t: string) => { load.querySelector('p')!.textContent = t; load.classList.add('erreur'); };
const heure = (h: number) => `${Math.floor(h) % 24} h ${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
const params = new URLSearchParams(location.search);
async function boot() {
  let game: Game; try { game = new Game(document.querySelector('#vue')!); } catch { fail('Ton navigateur n’a pas pu ouvrir la 3D (WebGL 2). Active l’accélération matérielle, ou essaie Chrome, Edge ou Firefox à jour.'); return; }
  await Promise.all([game.load((p, t) => { load.querySelector('p')!.textContent = t; load.querySelector<HTMLElement>('i')!.style.transform = `scaleX(${p})`; }), document.fonts.load('700 40px "Bricolage Grotesque Variable"')]);
  let last: Go | null = null, menu: Menu, hud: Hud, chart: Chart; const view = () => (game.activity as { view?: View } | null)?.view ?? null;
  /** Sur téléphone : plein écran et écran allumé pendant la navigation. */
  let lock: WakeLockSentinel | null = null; const handheld = () => { if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {}); if (!lock || lock.released) void navigator.wakeLock?.request('screen').then(l => { lock = l; }).catch(() => {}); };
  const log = () => { save.miles += game.dist / 1852; save.top = Math.max(save.top, game.topSpeed / KT); game.dist = 0; persist(); };
  const learn = (ids: string[]) => { const n = ids.filter(t => !save.terms.includes(t)); save.terms.push(...n); persist(); return n; };
  const begin = () => { game.boat.crewMain = settings.crew && last?.type !== 'lesson' && last?.type !== 'tuto'; game.cinema = false; game.running = true; game.paused = false; game.photo = false; hud.hide(false); hud.show(true); menu.hide(); chart.reset(); game.audio.pad(false); game.audio.setVolume(settings.volume); };
  const finish = (f: () => void) => { log(); game.running = false; hud.show(false); game.cinema = true; f(); };
  /** Le voilier qui tourne derrière le menu. */
  const rest = () => { const z = game.zone; game.board(params.get('bateau') as ShipId | null ?? save.ship); game.setWeather(weathersOf(z.id)[0], z.noon + 6.75); game.place(z.places[0], 95); };
  /** Rejoint la zone demandée, écran noir ; faux si le réseau ne suit pas. */
  const sail = async (z: ZoneId) => { if (z === game.zone.id) return true; voile.textContent = `Cap sur ${ZONES[z].name}`; voile.classList.add('vu'); try { await game.travel(z); return true; } catch (e) { console.error(e); hud.note('Impossible de charger cette zone : vérifie la connexion'); return false; } finally { voile.classList.remove('vu'); } };
  const voile = document.createElement('p'); voile.className = 'cap-sur'; ui.append(voile);
  const go = (x: Go) => {
    if (x.type === 'resume') { game.paused = false; menu.hide(); hud.show(true); return; } if (x.type === 'restart') { if (last) go(last); return; }
    if (x.type === 'home') { log(); void game.cut(() => { game.clearScene(); game.running = false; game.paused = false; game.cinema = true; hud.show(false); rest(); menu.show('accueil'); game.audio.pad(true); }); return; }
    // la première fois, le tuto d'abord ; « Quitter le tuto » mène droit à ce qui était demandé ; contempler n'en a pas besoin
    if (!save.tuto && x.type !== 'tuto' && (!params.has('dev') || params.has('tuto')) && !(x.type === 'lesson' && x.l.quiz) && !(x.type === 'free' && x.zen)) { go({ type: 'tuto', then: x }); return; }
    last = x; menu.root.classList.add('part'); if (game.input.touch) handheld();
    if (x.type === 'lesson' && x.l.quiz) { menu.startQuiz(x.l, ok => { const st = ok === x.l.quiz!.length ? 3 : ok >= 3 ? 2 : 1; save.stars[x.l.id] = Math.max(save.stars[x.l.id] ?? 0, st); game.audio.star(); menu.lessonDone(x.l, st, x.l.quiz!.length - ok, learn(x.l.terms)); }); return; }
    void game.cut(async () => {
      game.clearScene(); if (!await sail(x.type === 'free' ? zoneOf(x.place) : x.type === 'voyage' ? PASSAGES.find(q => q.id === x.id)?.zone ?? 'rade' : 'rade')) { rest(); menu.show('accueil'); return; } const own = params.get('bateau') as ShipId | null, ship = x.type === 'tuto' || x.type === 'lesson' ? SHIPS.sloop : SHIPS[own ?? save.ship] ?? SHIPS.sloop; game.board(ship.id); game.aid = settings.aid; const P = (id: string) => { const p = PLACES.find(p => p.id === id) ?? PLACES[0], q = game.pos(p.lat, p.lon); if (game.terrain.depth(q.x, q.z) > ship.draft + 0.4 && ship.draft <= (p.deep ?? 99)) return p; const deep = PLACES.find(o => o.zone === p.zone)!; setTimeout(() => hud.note(`${ship.name} cale ${metres(ship.draft)} : départ de ${deep.name}`), 900); return deep; };
      if (x.type === 'tuto') { const w = { ...weather('thermique'), kt: 10, gust: 0.08, shift: 0.03 }; game.aid = 0; game.setWeather(w); game.place(P('sud'), 82); begin(); game.setCamera('poursuite'); hud.note('');
        game.activity = new Tuto(game, fini => { save.tuto = fini || save.tuto === 'fini' ? 'fini' : 'passe'; persist(); const n = x.then; if (!fini && n) { log(); go(n); return; } game.audio.star(); finish(() => { menu.onNext = () => { if (n) go(n); }; menu.tutoDone(fini, n ? n.type === 'lesson' ? `Leçon : ${n.l.title.toLowerCase()}` : n.type === 'race' ? 'Rejoindre la régate' : 'Larguer les amarres' : null); }); }, () => game.audio.good()); }
      else if (x.type === 'lesson') { const l = x.l, w = { ...weather(l.weather) }; if (l.kt) w.kt = l.kt; if (l.gust !== undefined) w.gust = l.gust; if (l.weather === 'thermique') w.shift = 0.05; game.aid = l.aid; game.setWeather(w, l.hour ?? w.hour); game.place(P(l.place), l.twa); game.boat.crewJib = l.crewJib ?? true; begin(); game.setCamera('poursuite'); game.activity = new LessonRun(game, l, (st, r) => { game.audio.star(); setTimeout(() => finish(() => { save.stars[l.id] = Math.max(save.stars[l.id] ?? 0, st); const n = learn(l.terms); menu.lessonDone(l, st, r.faults, n); }), 1100); }, () => game.audio.good()); }
      else if (x.type === 'free') { game.setWeather(x.w, x.hour); { const p = P(x.place); game.place(p, game.start(p)); } begin(); game.dayRate = 6; game.activity = new Free(game, n => { hud.note(n); if (!save.places.includes(n)) { save.places.push(n); persist(); } }); if (x.zen) game.contempler(true); else if (!params.has('dev') || params.has('film')) { game.setCamera('poursuite'); game.ouvre(); hud.carton(P(x.place).name, `${heure(x.hour)}, ${x.w.name.toLowerCase()}, ${Math.round(x.w.kt)} nœuds`); } }
      else if (x.type === 'race') { game.setWeather(x.w); game.place(P('sud'), 90); begin(); game.setCamera('poursuite'); game.activity = new Race(game, x.laps, (r, b, t) => finish(() => { save.races++; if (r === 1) save.wins++; persist(); if (r <= 3) game.audio.star(); menu.raceDone(r, b, t); })); }
      else if (x.type === 'voyage') { const p0 = PASSAGES.find(q => q.id === x.id)!, p = { ...p0, id: passageKey(p0.id, ship.id), gold: goldFor(p0.gold, ship) }, w = { ...weather(p.weather), ...p.wx }; game.setWeather(w, p.hour ?? w.hour); game.place({ lat: p.from[0], lon: p.from[1] }, p.twa); begin(); game.activity = new Voyage(game, p, (t, m) => finish(() => { const rec = !save.best[p.id] || t < save.best[p.id]; if (rec) save.best[p.id] = t; save.medals[p.id] = Math.max(save.medals[p.id] ?? 0, m); persist(); game.audio.star(); menu.voyageDone(p.name, t, m, rec); })); if (!params.has('dev') || params.has('film')) { game.setCamera('poursuite'); game.ouvre(); hud.carton(p.name, `${heure(p.hour ?? w.hour)}, ${Math.round(w.kt)} nœuds, ${ship.name.toLowerCase()}`); } }
    });
  };
  const act = (a: string) => { game.audio.start(); if (a.startsWith('tuto-')) { const t = game.activity; if (t instanceof Tuto) { game.audio.click(); if (a === 'tuto-jouer') t.jouer(); else if (a === 'tuto-passer') t.suivante(); else t.quitter(); } return; } game.action(a as never); }; menu = new Menu(game, go); menu.onShip = () => void game.cut(rest); hud = new Hud(game, act); chart = new Chart(game, () => toggleMap(false)); hud.mini.track = () => chart.track; ui.append(hud.root, hud.anatomy, menu.root, chart.root);
  const toggleMap = (v: boolean) => { if (v && !game.running) return; chart.show(v); game.paused = v; hud.show(!v); };
  let hidden = false; game.onNote = t => hud.note(t); game.onFaune = t => { if (!game.activity || game.activity instanceof Free) hud.note(t); }; game.onAction = a => { if (a === 'map') toggleMap(!chart.open); else if (a === 'pause') { if (chart.open) toggleMap(false); else if (game.photo) { game.photo = false; hud.hide(false); } else if (game.running && !game.paused) { game.paused = true; hud.show(false); menu.show('pause'); } else if (game.running && game.paused && menu.screen) go({ type: 'resume' }); else if (!game.running && menu.screen && !['accueil', 'fin'].includes(menu.screen)) menu.show('accueil'); } else if (a === 'photo') hud.hide(game.photo); else if (a === 'hud') { hidden = !hidden; hud.hide(hidden); } };
  game.onFrame = dt => { hud.update(dt, view()); if (game.running && !game.paused) chart.log(game.t); }; document.addEventListener('visibilitychange', () => { if (document.hidden && game.running && !game.paused && !params.has('dev')) game.action('pause'); }); addEventListener('pagehide', () => { if (game.running) log(); });
  rest(); game.cinema = true; load.classList.add('fini'); setTimeout(() => load.remove(), 1200); menu.show('accueil'); addEventListener('pointerdown', () => { game.audio.start(); if (!game.running) game.audio.pad(true); }, { once: true }); if (!params.has('dev')) for (const z of Object.values(ZONES)) void liveWeather(z).then(w => menu.setLive(z.id, w));
  if (params.has('dev')) { Object.assign(window, { game, menu, hud, chart, go, LESSONS, weather, PLACES, save }); const s = params.get('go'); if (s) { const [t, v, w] = s.split(':'); go(t === 'lesson' ? { type: 'lesson', l: LESSONS.find(l => l.id === v)! } : t === 'free' ? { type: 'free', place: v, w: weather(w ?? 'thermique'), hour: +(params.get('h') ?? weather(w ?? 'thermique').hour) } : t === 'tuto' ? { type: 'tuto' } : t === 'race' ? { type: 'race', w: weather(v ?? 'thermique'), laps: 1 } : { type: 'voyage', id: v }); } }
  game.r.setAnimationLoop(game.loop); Object.assign(window, { ready: true });
}
boot().catch(e => { console.error(e); fail('Le chargement a échoué. Vérifie la connexion, puis recharge la page.'); });
