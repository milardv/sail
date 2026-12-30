import * as THREE from 'three';
import { Audio } from './audio.ts';
import { craft, type Craft, liveryFor, namesFor, shapeFor } from './boat/fleet.ts';
import { LIVERY, type Livery } from './boat/model.ts';
import { cur, SHIPS, type ShipId } from './sim/ships.ts';
import { CARENE, setCarene } from './world/carene.ts';
import { Input, rumble, type Action } from './input.ts';
import { Boat, type BoatEvent, type Env } from './sim/boat.ts';
import { clamp, DEG, ease, KT, lerp, smooth, wrap } from './sim/math.ts';
import { headingFor, Pilot } from './sim/pilot.ts';
import { sampleHull, sampleSea, significantHeight, type WaveSample } from './sim/waves.ts';
import { seaOf, weather, type Weather } from './sim/weather.ts';
import { Woods } from './world/woods.ts';
import { Moored } from './world/moored.ts';
import { ZONES, type Place, type Zone, type ZoneId } from './zones.ts';
import { inflate, Terrain, Wind, type WorldInfo } from './sim/world.ts';
import { buildCity, Coast } from './world/coast.ts';
import { Floater, Gulls, Haze, Marks, markMesh, Rain } from './world/fx.ts';
import { Spray } from './world/spray.ts';
import { WetHull } from './world/wet.ts';
import { Ocean } from './world/ocean.ts';
import { Plans } from './world/plans.ts';
import { Post } from './world/post.ts';
import { ReliefLight } from './world/relief.ts';
import { Sky } from './world/sky.ts';
import { Wake } from './world/wake.ts';

export const store = { get<T>(k: string, d: T): T { try { const v = localStorage.getItem('grand-largue.' + k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } }, set(k: string, v: unknown) { try { localStorage.setItem('grand-largue.' + k, JSON.stringify(v)); } catch { /* navigation privée */ } } };
/** 0 découverte, 1 initié, 2 marin */
export type Aid = 0 | 1 | 2;
export const settings = store.get('reglages', { aid: 0 as Aid, quality: matchMedia('(pointer: coarse)').matches ? 0 : 1, volume: 0.8, voice: true, marin: true, invert: false, mini: true, large: true, stable: 0.6, crew: matchMedia('(pointer: coarse)').matches });
export type CamMode = 'barre' | 'poursuite' | 'large' | 'mat' | 'etrave' | 'contempler'; export const CAMS: { id: CamMode; name: string }[] = [{ id: 'barre', name: 'À la barre' }, { id: 'poursuite', name: 'Poursuite' }, { id: 'large', name: 'Au ras de l’eau' }, { id: 'mat', name: 'Tête de mât' }, { id: 'etrave', name: 'Étrave' }, { id: 'contempler', name: 'Contempler' }];
export interface Rival { boat: Boat; pilot: Pilot; model: Craft; name: string; color: string; target: number; think: (r: Rival, dt: number) => void; skill: number }
/** Une leçon, une régate, une traversée ou la navigation libre. */
export interface Activity { update(dt: number): void; event?(e: BoatEvent): void; action?(a: Action): boolean; end?(): void; lesson?: boolean }
const HULLS: [string, string, string, string][] = [['Belle de Mai', '#7c1f1b', '#f1e7d2', '#d9a92c'], ['Tramontane', '#e9e4d6', '#1c4d6b', '#1c4d6b'], ['La Bonne Mère', '#1f4b3a', '#f1e7d2', '#c9452c'], ['Peuchère', '#d8a024', '#16242c', '#16242c']];

export class Game {
  zone: Zone = ZONES.rade; info!: WorldInfo; terrain!: Terrain; wind = new Wind(); sky!: Sky; ocean!: Ocean; coast!: Coast; marks!: Marks; moored!: Moored; woods!: Woods; wake!: Wake; post!: Post; spray!: Spray; film!: WetHull; rain!: Rain; gulls!: Gulls; audio = new Audio(); input: Input; r: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(58, 1, 0.08, 70000);
  boat!: Boat; pilot = new Pilot(); model!: Craft; rivals: Rival[] = []; floaters: Floater[] = []; activity: Activity | null = null; weather: Weather = weather('thermique');
  t = 0; clock = 0; running = false; paused = false; speedUp = 1; camMode: CamMode = 'poursuite'; photo = false; cinema = true; /** le bateau choisi, tourné en entier dans le menu */ vitrine = false; hold: number | null = null; aid: Aid = settings.aid; seaH = 1; coastD = 500; env!: Env; squall = 0; rainK = 0; private squallT = 95; fade = 0; private fadeTo = 1; dist = 0; topSpeed = 0; hour = 16; dayRate = 1;
  onFrame: (dt: number) => void = () => {}; onEvent: (e: BoatEvent) => void = () => {}; onAction: (a: Action) => void = () => {}; onNote: (t: string) => void = () => {}; onStart: () => void = () => {};
  private city!: { group: THREE.Group; mat: THREE.ShaderMaterial }; private orbit = { yaw: 0.55, pitch: 0.17, d: 15 }; private look = { yaw: 0, pitch: 0 }; private camP = new THREE.Vector3(); private camL = new THREE.Vector3(); private camSide = 1; private shake = 0; private last = 0; private scale = 1; private frames = 0; private roll = 0; private wet = 0; private reflect!: THREE.WebGLRenderTarget; private mirror = new THREE.PerspectiveCamera(); private clickAcc = 0; private started = 0; private exposure = 1.2; fps = 60; private camInit = true; fixedScale = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, reversedDepthBuffer: true, powerPreference: 'high-performance' }); this.r.setPixelRatio(1); this.r.toneMapping = THREE.NoToneMapping; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.shadowMap.autoUpdate = false; this.r.info.autoReset = false; this.cam.layers.enable(1); this.input = new Input(canvas); this.input.invert = settings.invert; this.input.onAction = a => this.action(a);
  }
  pos(lat: number, lon: number) { return { x: (lon - this.info.lon0) * this.info.mLon, z: -(lat - this.info.lat0) * this.info.mLat }; }
  latlon(x: number, z: number) { return { lat: this.info.lat0 - z / this.info.mLat, lon: this.info.lon0 + x / this.info.mLon }; }

  async load(progress: (p: number, t: string) => void) {
    const pause = () => new Promise(r => setTimeout(r, 0)); progress(0.05, 'Relevé des côtes'); await this.survey(this.zone); progress(0.25, 'Sondage des fonds'); await pause(); const q = settings.quality;
    progress(0.35, 'Lecture du ciel'); await pause(); this.sky = new Sky(this.r, q); this.sky.place = this.zone; this.sky.onEnv = e => { this.scene.environment = e; this.scene.environmentIntensity = 0.8; }; this.post = new Post(this.r, q === 2 ? 4 : 2, this.sky.read, q, q === 0 ? 5 : 6);
    this.reflect = new THREE.WebGLRenderTarget(q === 0 ? 384 : 640, q === 0 ? 216 : 360, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.ocean = new Ocean(this.r, this.sky, this.wind, this.terrain, this.reflect.texture, q === 0); this.wake = new Wake(this.r, shapeFor(cur.ship), this.ocean.shared, [448, 640, 832][q]); this.ocean.shared.uWake.value = this.wake.out.textures[0]; this.ocean.shared.uWakeB.value = this.wake.out.textures[1]; this.ocean.mat.uniforms.uReflectOn.value = 1; this.ocean.setWorld(this.terrain, this.zone.water); setCarene(cur.ship);
    progress(0.45, 'Photographies de la côte'); await pause(); await this.shoreline(p => progress(0.45 + p * 0.3, p < 0.5 ? 'Photographies de la côte' : this.zone.facades));
    progress(0.75, 'Balisage et phares'); await pause(); this.spray = new Spray(this.sky, this.ocean.foam, this.wake, [1200, 2200, 3200][q]); this.film = new WetHull(this.r, this.ocean.shared, this.ocean.foam, this.sky.sun, this.sky.sunColor); this.rain = new Rain(); this.haze = new Haze(this.sky, [260, 700, 1300][q]); this.gulls = new Gulls(this.sky); progress(0.82, 'Mise à l’eau du voilier'); await pause(); this.model = this.crafts.sloop = craft(cur.ship, LIVERY, true, settings.quality > 0, this.film.uniforms); this.boat = new Boat();
    const L = this.sky.light, sc = L.shadow.camera; sc.left = sc.bottom = -13; sc.right = sc.top = 13; sc.near = 1; sc.far = 90; L.shadow.bias = -0.0008; L.shadow.normalBias = 0.02; L.shadow.radius = q ? 2.6 : 1.4; L.target = this.model.group; this.scene.add(this.sky.dome, this.ocean.mesh, L, this.sky.hemi, this.spray.mesh, this.rain.mesh, this.haze.mesh, this.gulls.mesh, this.model.group);
    const w: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 }; void w; this.env = { wind: (x, z, o) => this.wind.sample(x, z, o), sea: (x, z, o) => { sampleSea(this.ocean.sea, x, z, this.t, this.wind.shelterAt(x, z, 1), o, 1); }, depth: (x, z) => this.terrain.depth(x, z), hull: (x, z, fx, fz, o) => { sampleHull(this.ocean.sea, x, z, fx, fz, this.t, this.wind.shelterAt(x, z, 1), o); } };
    progress(0.9, 'Bulletin météo'); await pause(); this.setWeather(weather('thermique')); this.place(this.zone.places[0], 95); progress(0.96, 'Largue les amarres'); await pause(); this.frame(0.016); progress(1, 'Prêt');
  }
  /** Carte et relief d'une zone, décodés. */
  private async survey(z: Zone) {
    const [info, raw, trees] = await Promise.all([fetch(z.dir + 'monde.json').then(r => r.json() as Promise<WorldInfo>), inflate(z.dir + 'relief.bin'), z.id === 'aven' ? inflate(z.dir + 'arbres.bin') : null]); this.info = info; this.terrain = Terrain.decode(info, raw, trees);
  }
  /** Côte, bâtiments, balises et bateaux au mouillage de la zone courante. */
  private async shoreline(progress: (p: number) => void = () => {}) {
    const z = this.zone, q = settings.quality; progress(0); this.coast = new Coast(this.terrain, this.sky, p => z.dir + p, q === 0 ? 2 : 4, z.rock, this.r); await this.coast.load(); progress(0.6); await new Promise(r => setTimeout(r, 0)); this.city = await buildCity(this.sky, this.terrain, z.dir + 'batiments.bin', z.id);
    this.relief = new ReliefLight(this.r, this.terrain, q === 0); this.woods = new Woods(this.terrain, this.sky, q === 0); this.marks = new Marks(this.info.marks, this.terrain.depth); this.moored = new Moored(this.terrain, z.moored.map(([la, lo, r, n]) => ({ ...this.pos(la, lo), r, n }))); this.scene.add(this.coast.group, this.city.group, this.marks.group, this.moored.group, this.woods.group); progress(1);
  }
  /** Change de zone de navigation, écran noir : libère l'ancienne, charge la nouvelle. */
  async travel(id: ZoneId) {
    if (id === this.zone.id) return; const old = [this.coast.group, this.city.group, this.marks.group, this.moored.group, this.woods.group], before = this.zone, had = { info: this.info, terrain: this.terrain, coast: this.coast, city: this.city, marks: this.marks, moored: this.moored, woods: this.woods, relief: this.relief }; this.moving = true;
    try { this.zone = ZONES[id]; await this.survey(this.zone); this.sky.place = this.zone; await this.shoreline(); }
    catch (e) { this.zone = before; Object.assign(this, had); this.sky.place = before; this.moving = false; throw e; }
    for (const g of old) { this.scene.remove(g); g.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); }); } had.coast.dispose(); had.woods.dispose(); had.relief.dispose(); this.ocean.setWorld(this.terrain, this.zone.water); this.moving = false;
  }
  private haze!: Haze; private plans = new Plans(this); private before: CamMode = 'poursuite'; /** bandes noires du format large, en pixels */ band = 0; private relief!: ReliefLight; /** part de soleil sur le bateau */ private lit = 1; private cut0 = true; private litTo = 1;
  private crafts: Partial<Record<ShipId, Craft>> = {};
  /** Change de bateau : modèle, carène dans l'eau, sillage et lumière. */
  board(id: ShipId) {
    const s = SHIPS[id]; if (cur.ship === s && this.model === this.crafts[id]) return; this.clearScene(); this.scene.remove(this.model.group); cur.ship = s; setCarene(s); const liv = liveryFor(s); this.model = this.crafts[id] ??= craft(s, liv, true, settings.quality > 0, this.film.uniforms); this.scene.add(this.model.group); this.wake.setHull(shapeFor(s));
    const u = this.ocean.mat.uniforms, L = this.sky.light, sc = L.shadow.camera, half = Math.max(5, s.mastHeight * 0.72, s.loa * 0.85); (u.uPaint.value as THREE.Color).set(liv.accent).multiplyScalar(0.62); (u.uTop.value as THREE.Color).set(liv.hull); L.target = this.model.group; sc.left = sc.bottom = s === SHIPS.sloop ? -13 : -half; sc.right = sc.top = -sc.left; sc.far = Math.max(90, half * 5); sc.updateProjectionMatrix(); this.boat = new Boat(); this.camInit = true;
  }
  /** Vrai pendant un changement de zone : rien n'avance, rien ne se dessine. */ moving = false;
  setWeather(w: Weather, hour = w.hour) {
    this.weather = w; this.wind.set({ speed: w.kt * KT, dir: w.dir * DEG, gust: w.gust, shift: w.shift }); this.wind.bake(this.terrain, w.dir * DEG); this.ocean.shelterChanged(); this.ocean.setSea(seaOf(w)); this.seaH = significantHeight(this.ocean.sea); this.sky.setup = { ...w.sky }; this.hour = hour; this.sky.setTime(hour); this.sky.refresh(); this.rainK = w.rain; this.squall = 0; this.squallT = 70;
  }
  /** Pose le bateau, lancé à l'allure donnée (angle au vent réel, positif : vent de tribord). */
  place(p: { lat: number; lon: number } | { x: number; z: number }, twa: number, speed = 2.6) {
    const q = 'lat' in p ? this.pos(p.lat, p.lon) : p, old = this.boat, b = this.boat = new Boat(); b.x = q.x; b.z = q.z; b.crewJib = true; void old; if (this.info.route) b.margin = 0.6; b.heading = headingFor(this.wind.dirAt(b.x, b.z), twa); b.u = speed; b.jibSide = twa >= 0 ? -1 : 1; b.boom = b.jibSide * 0.3; const kt = this.wind.speed / KT; this.pilot = new Pilot(); this.pilot.reef(b, kt); this.t += 0.01;
    const h = b.heading; for (let i = 0; i < 900; i++) { this.t += 1 / 90; this.pilot.steer(b, h, 1 / 90); this.pilot.trim(b, 1 / 90, true, true, 4); b.step(1 / 90, this.env); if (i === 500) { b.x = q.x; b.z = q.z; } } b.events.length = 0; b.x = q.x; b.z = q.z; this.hold = h; this.camInit = true; this.wake.clear(); this.camSide = b.tack; this.dist = 0; this.topSpeed = 0; b.helm = 0; for (let i = 0; i < 40; i++) this.coast.update(b.x, b.z, 12); this.woods.update(b.x, b.z, true);
  }
  /** Allure de départ : celle du lieu, ou le cap qui suit la rivière. */
  start(p: Place) { if (p.cap === undefined) return p.twa ?? 75; const d = wrap(this.weather.dir * DEG - p.cap * DEG) / DEG; return Math.abs(d) < 48 ? (d < 0 ? -48 : 48) : d; }
  clearScene() { for (const r of this.rivals) this.scene.remove(r.model.group); this.rivals = []; for (const f of this.floaters) this.scene.remove(f.group); this.floaters = []; this.activity?.end?.(); this.activity = null; this.speedUp = 1; this.hold = null; }
  float(x: number, z: number, m: THREE.Object3D | Parameters<typeof markMesh>[0]) { const f = new Floater(x, z, m instanceof THREE.Object3D ? m : markMesh(m)); this.floaters.push(f); this.scene.add(f.group); return f; }
  rival(i: number, x: number, z: number, heading: number, think: Rival['think'], skill = 1): Rival { const h = HULLS[i % HULLS.length], own = namesFor(cur.ship); const liv: Livery = { hull: h[1], stripe: h[2], accent: h[3], crew: [{ ...LIVERY.crew[0], jacket: h[1] === '#e9e4d6' ? '#1c4d6b' : h[1] }, { ...LIVERY.crew[1], jacket: h[3] }] }; const b = new Boat(); b.x = x; b.z = z; b.heading = heading; b.u = 2; this.pilot.reef(b, this.wind.speed / KT); const r: Rival = { boat: b, pilot: new Pilot(), model: craft(cur.ship, liv, false), name: own?.[i % own.length] ?? h[0], color: h[1], target: heading, think, skill }; this.rivals.push(r); this.scene.add(r.model.group); return r; }
  /** Fondu au noir autour d'un changement de décor. */
  async cut(f: () => void | Promise<void>) { this.fadeTo = 0; await new Promise(r => setTimeout(r, 420)); await f(); this.fadeTo = 1; }

  action(a: Action) {
    const b = this.boat; if (this.activity?.action?.(a)) return; if (['pause', 'map', 'ok', 'hud'].includes(a) || !this.running) { this.onAction(a); return; }
    switch (a) {
      case 'contempler': this.contempler(); break; case 'camera': { let n = CAMS[(CAMS.findIndex(c => c.id === this.camMode) + 1) % CAMS.length].id; if (n === 'contempler') { if (!this.activity?.lesson) { this.contempler(true); break; } n = 'barre'; } this.setCamera(n); this.onNote(CAMS.find(c => c.id === n)!.name); break; }
      case 'reef': if (!b.spec.reefs) { this.onNote('Pas de ris sur ce bateau : choque, ou sors au rappel'); break; } if (b.reef < 2) { b.reef++; this.winch(5); this.onNote(b.reef === 1 ? 'Premier ris pris' : 'Deuxième ris pris'); } break; case 'unreef': if (b.reef > 0) { b.reef--; this.winch(6); this.onNote(b.reef ? 'Deuxième ris largué' : 'Grand-voile haute'); } break;
      case 'furl': if (!b.spec.jib) { this.onNote('Une seule voile à bord'); break; } b.furl = Math.min(1, Math.round((b.furl + 0.2) * 10) / 10); this.winch(3); this.onNote(b.furl >= 1 ? `${b.spec.jibName} : roulé` : `${b.spec.jibName} : roulé à ${Math.round(b.furl * 100)} %`); break; case 'unfurl': if (!b.spec.jib) break; b.furl = Math.max(0, Math.round((b.furl - 0.2) * 10) / 10); this.audio.rope(); this.onNote(b.furl <= 0 ? `${b.spec.jibName} : déroulé en grand` : `${b.spec.jibName} : roulé à ${Math.round(b.furl * 100)} %`); break;
      case 'jib': b.passJib(); break; case 'crew': if (!b.spec.jib) break; b.crewJib = !b.crewJib; this.onNote(b.crewJib ? `L’équipier s’occupe de la voile d’avant` : 'À toi la voile d’avant'); break;
      case 'auto': if (this.activity?.lesson) break; b.crewMain = !b.crewMain; this.onNote(b.crewMain ? 'L’équipage règle la grand-voile' : 'À toi la grand-voile'); break;
      case 'engine': if (!b.spec.engine) { b.engine = b.engine ? 0 : 0.5; this.onNote(b.engine ? 'À la pagaie' : 'Pagaie rangée'); break; } b.engine = b.engine ? 0 : 0.8; this.onNote(b.engine ? 'Moteur en route' : 'Moteur arrêté'); break;
      case 'spi': if (!b.spec.spi) { this.onNote('Pas de spi sur ce bateau'); break; } b.wantSpi = !b.wantSpi; this.winch(b.wantSpi ? 10 : 4); this.onNote(b.wantSpi ? (Math.abs(b.awa) / DEG < 70 ? `${b.spec.spiName} à poste : abats, il ne porte qu’au portant` : `${b.spec.spiName} : on hisse`) : `${b.spec.spiName} : on affale`); break;
      case 'anchor': if (b.anchor) { b.anchor = null; b.hoisted = b.jibOut = 1; this.winch(8); this.onNote('Ancre à poste, voiles hautes'); } else if (b.sog > 1.1) this.onNote('Trop de vitesse pour mouiller : arrête d’abord le bateau'); else if (b.depth > 14) this.onNote(`Trop profond pour mouiller : ${b.depth.toFixed(0)} m`); else { b.anchor = { x: b.x, z: b.z }; b.hoisted = 0; b.jibOut = 0; this.audio.ground(); this.onNote(`Mouillé par ${b.depth.toFixed(0)} m de fond`); } break;
      case 'time': this.speedUp = this.speedUp === 1 ? 2 : this.speedUp === 2 ? 4 : 1; this.onNote(this.speedUp === 1 ? 'Temps réel' : `Temps accéléré ×${this.speedUp}`); break; case 'photo': this.photo = !this.photo; this.onAction(a); break;
    }
  }
  private winch(n: number) { for (let i = 0; i < n; i++) setTimeout(() => this.audio.winch(), i * 95 + Math.random() * 30); }
  /** Bandes du format large 2,39 : sur grand écran, en navigation seulement. */
  private frameBand() { const on = settings.large && this.running && !this.input.touch && !this.vitrine, h = (innerHeight - innerWidth / 2.39) / 2, b = on && h >= 58 && innerWidth > 900 ? Math.round(Math.min(h, innerHeight * 0.14)) : 0; if (b !== this.band) { this.band = b; document.documentElement.style.setProperty('--bande', `${b}px`); document.documentElement.classList.toggle('large', b > 0); } return b; }
  get contemple() { return this.camMode === 'contempler' && this.running; }
  /** Vues lentes, équipage à la manœuvre ; reprendre la barre ou une écoute rend la main. */
  contempler(on = !this.contemple) { if (on) { if (this.activity?.lesson) return; if (!this.contemple) this.before = this.camMode; this.setCamera('contempler'); this.input.pressed = false; this.onNote(this.input.touch ? 'Touche l’image pour reprendre la barre' : 'Reprends la barre quand tu veux'); } else if (this.contemple) this.setCamera(this.before === 'contempler' ? 'poursuite' : this.before); }
  private danger(b: Boat) { const s = Math.sin(b.heading), c = Math.cos(b.heading); for (let d = 25; d < 70 + b.sog * 22; d += 20) if (this.terrain.depth(b.x + s * d, b.z - c * d) < b.spec.draft + 1.2) return true; return false; }
  setCamera(m: CamMode) { if (m === 'contempler') { if (this.camMode !== m) this.hold = null; this.plans.start(); } this.camMode = m; this.look.yaw = this.look.pitch = 0; this.camInit = true; }

  /** Un pas de simulation du bateau du joueur, commandes comprises. */
  private control(dt: number) {
    const b = this.boat, i = this.input; if (!this.running) { this.pilot.steer(b, this.hold ?? b.heading, dt); this.pilot.trim(b, dt); this.pilot.kite(b); return; }
    if (this.contemple) { if (i.steering || i.main || i.jib || i.pressed) { i.pressed = false; this.contempler(false); this.onNote('À toi la barre'); } else if (this.frames % 20 === 0 && this.danger(b)) { this.contempler(false); this.onNote('Terre devant : à toi la barre'); this.audio.ground(); } else { this.hold ??= b.heading; this.pilot.steer(b, this.hold, dt, 0.7); this.pilot.trim(b, dt, true, true, 1.2); return; } } i.pressed = false;
    if (i.steering) { b.helm = i.steer; this.hold = null; } else if (this.aid < 2 && !b.grounded && b.sog > 0.5) { if (this.hold === null) { if (Math.abs(b.r) < 0.07) this.hold = b.heading; else b.helm = ease(b.helm, clamp(-b.r * 3.2, -0.7, 0.7), 8, dt); } if (this.hold !== null) { if (Math.abs(wrap(this.hold - b.heading)) > 0.32) this.hold = null; else this.pilot.steer(b, this.hold, dt, 0.8); } } else { this.hold = null; b.helm = ease(b.helm, 0, 5, dt); }
    const load = 1 - 0.45 * clamp(b.mainLoad / (b.spec.main * 193), 0, 1); if (i.main && b.crewMain) { b.crewMain = false; this.onNote('À toi la grand-voile'); } if (b.crewMain) this.pilot.trim(b, dt, true, false, 1.3); else if (i.main) { b.mainSheet = clamp(b.mainSheet + i.main * dt * (i.main < 0 ? 0.30 * load : 0.42), 0, 1); }
    if (b.crewJib) this.pilot.trim(b, dt, false, true, 1.3); else if (i.jib) b.jibSheet = clamp(b.jibSheet + i.jib * dt * (i.jib < 0 ? 0.32 : 0.45), 0, 1);
    this.clickAcc += (b.crewMain ? 0 : Math.max(0, -i.main)) * dt + (b.crewJib ? 0 : Math.max(0, -i.jib) * dt); if (this.clickAcc > 0.085) { this.clickAcc = 0; this.audio.winch(); } if ((i.main > 0 || (i.jib > 0 && !b.crewJib)) && Math.random() < dt * 9) this.audio.rope();
  }
  private events(dt: number) { const b = this.boat; for (const e of b.events) { if (e.type === 'slam') { this.shake = Math.max(this.shake, e.power * 0.5); this.audio.slam(clamp(e.power, 0.15, 1.2)); rumble(e.power * 0.7, 160); this.spray.burst(b, this.model.group.matrixWorld, e.power); if (this.camMode === 'barre' || this.camMode === 'etrave') this.wet = Math.min(1, this.wet + e.power * 0.6); } else if (e.type === 'gybe') { this.audio.gybe(clamp(e.power / 2.2, 0.4, 1.8)); this.shake = Math.max(this.shake, clamp(e.power * 0.28, 0, 1.3)); rumble(1, 260); } else if (e.type === 'boom') this.audio.gybe(0.3); else if (e.type === 'capsize') { this.audio.slam(1.2); this.shake = 1; rumble(1, 600); this.spray.burst(b, this.model.group.matrixWorld, 1); this.onNote('Chaviré ! L’équipage monte sur la dérive et redresse'); } else if (e.type === 'right') { this.audio.slam(0.4); this.onNote('Redressé. Reprends la barre, voile choquée'); } else if (e.type === 'ground') { this.audio.ground(); this.shake = 1; rumble(1, 500); } this.activity?.event?.(e); this.onEvent(e); } b.events.length = 0; void dt; }
  private foamUp(dt: number) { this.spray.hull(this.boat, this.model.group.matrixWorld, dt, settings.quality ? 1 : 0.6); const C = this.cam.position; for (const r of this.rivals) if (Math.hypot(r.boat.x - C.x, r.boat.z - C.z) < 45) this.spray.hull(r.boat, r.model.group.matrixWorld, dt, 0.3); }

  /** focale voulue, avant adaptation au format de l'écran */ private lens = 0;
  private camera(dt: number) {
    if (this.lens) this.cam.fov = this.lens;
    const b = this.boat, i = this.input, C = this.cam, P = this.camP, L = this.camL, V = new THREE.Vector3(), side = b.tack; this.camSide = ease(this.camSide, side, 1.8, dt); this.shake = ease(this.shake, 0, 3.4, dt); const sh = this.shake * 0.05, sx = Math.sin(this.t * 41) * sh, sy = Math.sin(this.t * 53 + 1) * sh; let fov = 58, roll = 0; const hd = b.heading, wp = this.wind.mean;
    void wp; const S = cur.ship, far = S.far; if (this.cinema) { // plans du menu
      if (this.vitrine) { const wide = C.aspect > 1.1, k = this.clock * 0.12, a = hd + 2.5 + Math.sin(k) * 0.9, H = S.mastHeight + 1.5, D = Math.max(H * (wide ? 1.32 : 1.9), S.loa * (wide ? 1.5 : 2.4)); P.set(b.x + Math.sin(a) * D, Math.max(1.1, H * 0.2), b.z - Math.cos(a) * D); L.set(b.x, H * (wide ? 0.4 : 0.12), b.z).addScaledVector(V.set(Math.cos(a), 0, Math.sin(a)), wide ? D * (C.aspect > 2 ? 0.44 : 0.36) : 0); C.position.copy(P); C.up.set(0, 1, 0); C.lookAt(L); C.fov = 50; this.camInit = true; return; }
      const k = this.clock * 0.035, a = hd + 2.4 + Math.sin(k) * 1.1; P.set(b.x + Math.sin(a) * 15 * far, (2.1 + 1.3 * Math.sin(k * 1.7)) * Math.max(far, 0.45), b.z - Math.cos(a) * 15 * far); L.set(b.x, 4.1 * far, b.z).addScaledVector(V.set(Math.cos(a), 0, Math.sin(a)), C.aspect > 1.1 ? 5.4 * far : 0); C.position.copy(P); C.up.set(0, 1, 0); C.lookAt(L); C.fov = 50; this.camInit = true; return;
    }
    if (this.contemple) { const s: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 }; this.plans.update(this.paused || this.photo ? 0 : dt, C, (x, z) => { this.env.sea(x, z, s); return s.h; }); if (this.plans.cut) { this.fade = Math.min(this.fade, 0.05); this.camInit = true; } this.fadeTo = this.plans.left < 0.4 ? 0 : Math.max(this.fadeTo, this.plans.left > 0.5 ? 1 : 0); fov = this.plans.fov; }
    else if (this.camMode === 'barre' || this.camMode === 'mat' || this.camMode === 'etrave') {
      this.look.yaw -= i.yaw * 0.9; this.look.pitch = clamp(this.look.pitch - i.pitch * 0.9, -1.2, 1.3); if (i.lookIdle > 5 && this.camMode === 'barre') { this.look.yaw = ease(this.look.yaw, 0, 1.2, dt); this.look.pitch = ease(this.look.pitch, 0, 1.2, dt); }
      const p = this.camMode === 'barre' ? V.set(this.camSide * S.eye[0], S.eye[1] + 0.06 * far * (1 - Math.abs(this.camSide)), S.eye[2]) : this.camMode === 'mat' ? V.set(S.top[0], S.top[1], S.top[2]) : V.set(this.camSide * S.fore[0], S.fore[1], S.fore[2]); P.copy(p).applyMatrix4(this.model.group.matrixWorld); const st = this.camMode === 'mat' ? 0.8 : settings.stable; roll = -b.heel * (1 - st); const pit = b.pitch * (1 - st), base = this.camMode === 'barre' ? -this.camSide * 0.16 + b.r * 0.5 : 0, yaw = hd + base - this.look.yaw, pi = pit + this.look.pitch + (this.camMode === 'mat' ? -0.95 : this.camMode === 'barre' ? 0.03 : -0.02); C.position.copy(P); C.position.y += sy; C.up.set(0, 1, 0); C.lookAt(P.x + Math.sin(yaw) * Math.cos(pi), P.y + sy + Math.sin(pi), P.z - Math.cos(yaw) * Math.cos(pi)); C.rotateZ(roll + sx * 0.4); fov = this.camMode === 'barre' ? 68 : 66; this.zoomFov = clamp(this.zoomFov + i.zoom * 12, -40, 12); fov += this.zoomFov;
    } else if (this.camMode === 'poursuite') {
      const o = this.orbit; o.yaw -= i.yaw; o.pitch = clamp(o.pitch + i.pitch, -0.12, 1.35); o.d = clamp(o.d * (1 + i.zoom * 0.8), 5, 70); this.follow = this.camInit ? hd : this.follow + wrap(hd - this.follow) * (1 - Math.exp(-dt * 1.6)); const a = this.follow + Math.PI + o.yaw * (this.photo ? 1 : 1), cp = Math.cos(o.pitch), D = o.d * far * (this.band ? 1.38 : 1); this.focus.lerp(V.set(b.x, S.aim + b.y * 0.5 + D * (this.band ? 0.075 : 0.10), b.z), this.camInit ? 1 : 1 - Math.exp(-dt * 14)); P.set(this.focus.x + Math.sin(a) * cp * D, this.focus.y + Math.sin(o.pitch) * D, this.focus.z - Math.cos(a) * cp * D); const s: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 }; this.env.sea(P.x, P.z, s); P.y = Math.max(P.y, s.h + 0.55 * Math.max(0.6, Math.min(far, 1.5)), this.terrain.at(P.x, P.z) + 2); C.position.copy(P); C.position.y += sy; C.up.set(0, 1, 0); C.lookAt(this.focus); C.rotateZ(sx * 0.3 - b.heel * 0.05); fov = 54 + clamp(b.u - 3, 0, 4) * 1.4;
    } else { // caméra posée sur l'eau, que le bateau vient frôler
      this.look.yaw -= i.yaw; const s = Math.sin(hd), c = Math.cos(hd), dx = P.x - b.x, dz = P.z - b.z, al = dx * s - dz * c; if (this.camInit || al < -26 || Math.hypot(dx, dz) > 75) { const q = Math.random() < 0.6 ? -b.tack : b.tack, l = q * (5.5 + Math.random() * 5) * Math.max(0.5, far), f = 24 + b.u * 3; P.set(b.x + s * f + c * l, 1, b.z - c * f + s * l); } const w: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 }; this.env.sea(P.x, P.z, w); P.y = ease(P.y, Math.max(w.h, -0.2) + 0.75, 6, dt); C.position.copy(P); C.up.set(0, 1, 0); C.lookAt(b.x, S.aim * 1.3, b.z); const d = Math.hypot(dx, dz); fov = clamp(1050 * Math.sqrt(far) / Math.max(d, 12), S.far < 0.7 ? 12 : 24, 62);
    }
    if (this.spot) { this.spotA.copy(this.model.anchor(this.spot.id)).applyMatrix4(this.model.group.matrixWorld); this.spotD = this.spot.d; } this.spotK = ease(this.spotK, this.spot ? 1 : 0, this.spot ? 2.6 : 4, dt);
    if (this.spotK > 0.004 && !this.photo) { // gros plan sur la pièce expliquée, vue du bord au vent
      const k = smooth(0, 1, this.spotK), A = this.spotA, a = hd + Math.PI + side * -0.62, d = this.spotD, look = L.copy(C.position).add(C.getWorldDirection(V).multiplyScalar(d + 4)); C.position.lerp(this.spotP.set(A.x + Math.sin(a) * d, Math.max(A.y + d * 0.5, 1.4), A.z - Math.cos(a) * d), k); { const w = C.aspect > 1.1 ? 0.24 * d : 0, h = C.aspect > 1.1 ? 0 : 0.2 * d; look.lerp(V.set(A.x + Math.cos(a) * w, A.y + h, A.z + Math.sin(a) * w), k); } C.up.set(0, 1, 0); C.lookAt(look); fov = lerp(fov, 46, k);
    }
    C.fov = this.camInit ? fov : ease(C.fov, fov, 5, dt); C.updateMatrixWorld(true); this.cut0 ||= this.camInit; this.camInit = false; i.yaw = i.pitch = i.zoom = 0;
  }
  private touched = 0; /** pièce du bateau montrée par le tuto, et recul en mètres */ spot: { id: string; d: number } | null = null; private spotK = 0; private spotP = new THREE.Vector3(); private spotA = new THREE.Vector3(); private spotD = 6;
  private zoomFov = 0; private follow = 0; private focus = new THREE.Vector3();

  private squalls(dt: number) {
    const w = this.weather; let target = 0; if (w.squalls && this.running) { this.squallT -= dt; const life = 75; if (this.squallT < 0) { target = smooth(0, -9, this.squallT) * (1 - smooth(-life + 20, -life, this.squallT)); if (this.squallT < -life) this.squallT = 100 + Math.random() * 70; } if (this.squallT < 28 && this.squallT + dt >= 28) { this.onNote('Grain en vue au vent : prépare-toi à réduire'); this.audio.thunder(1); } }
    this.squall = ease(this.squall, target, 0.7, dt); this.wind.boost = 1 + 0.85 * this.squall; this.wind.veer = 0.35 * this.squall; this.rainK = clamp(w.rain + this.squall * 1.1, 0, 1); this.sky.setup.cover = lerp(w.sky.cover, 0.97, this.squallT < 28 && w.squalls ? smooth(28, 0, this.squallT) * (this.squallT < 0 ? this.squall : 1) : this.squall * 0.9); this.sky.setup.haze = lerp(w.sky.haze, 0.62, this.squall); if (this.squall > 0.5 && Math.random() < dt * 0.05) { this.sky.flash = 1; this.audio.thunder(0.8 + Math.random() * 3); } this.sky.flash = ease(this.sky.flash, 0, 9, dt);
  }
  loop = (now: number) => { const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016); this.last = now; this.frame(dt); };
  /** Avance puis dessine une image. */
  frame(dt: number) {
    if (this.moving) return; const b0 = this.boat; this.frames++; this.clock += dt; this.input.enabled = this.running && !this.paused && !this.photo; this.input.update(dt); const wh = this.input.takeWheel(); if (wh && this.running && !this.paused) { b0.mainSheet = clamp(b0.mainSheet + wh * 0.03, 0, 1); wh < 0 ? this.audio.winch() : this.audio.rope(); }
    const live = !this.paused && !this.photo; if (live) {
      const n = this.running ? this.speedUp : 1; const T = Math.min(dt, 0.12) * n, K = Math.ceil(T * 90 - 0.3), step = T / Math.max(1, K); for (let i = 0; i < K; i++) { // pas calé sur l'image : sans reste, le bateau avance d'un mouvement égal
        this.t += step; this.wind.advance(step); this.control(step); const x = b0.x, z = b0.z; b0.step(step, this.env); if (this.running) this.dist += Math.hypot(b0.x - x, b0.z - z); for (const r of this.rivals) { r.think(r, step); r.pilot.steer(r.boat, r.target, step); r.pilot.trim(r.boat, step, true, true, 1.1 * r.skill); r.pilot.kite(r.boat); r.boat.step(step, this.env); r.boat.events.length = 0; } }
      if (this.running) { this.topSpeed = Math.max(this.topSpeed, b0.sog); this.activity?.update(dt * n); } this.events(dt); this.squalls(dt * n); this.foamUp(dt * n); this.hour = (this.hour + dt * n / 3600 * this.dayRate) % 24; if (this.frames % 30 === 0) this.sky.setTime(this.hour);
      const lim = this.info.size / 2 - 700; if (Math.abs(b0.x) > lim || Math.abs(b0.z) > lim) { b0.x = clamp(b0.x, -lim, lim); b0.z = clamp(b0.z, -lim, lim); if (this.frames % 240 === 0) this.onNote('Limite de la carte : fais demi-tour'); }
    }
    const b = this.boat, sd = live ? dt : 0; this.model.update(b, sd, this.sky.night, this.camMode === 'barre' && !this.cinema); for (const r of this.rivals) { const near = Math.hypot(r.boat.x - b.x, r.boat.z - b.z) < 2500; r.model.group.visible = near; if (near) { const d = Math.hypot(r.boat.x - this.cam.position.x, r.boat.z - this.cam.position.z); r.model.detail(d > 60); r.model.update(r.boat, sd, this.sky.night, false, d < 30 ? 1 : d < 120 ? 2 : d < 400 ? 4 : 8); } }
    this.camera(dt); const a = { x: 0, z: 0 }; this.wind.sample(b.x, b.z, a); this.spray.update(sd, a.x, a.z); this.rain.update(this.t, a.x, a.z, this.rainK, this.sky.ambient); this.haze.update(this.t, sd, a.x, a.z, this.canvas.height); const s: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0 }, hgt = (x: number, z: number) => { this.env.sea(x, z, s); return s.h; }; this.marks.update(this.t, this.sky.night, hgt, b.x, b.z); for (const f of this.floaters) f.update(this.t, hgt(f.x, f.z)); this.woods.update(b.x, b.z); this.moored.update(this.t, (x, z) => this.wind.dirAt(x, z), hgt, b.x, b.z);
    if (live && this.running) { const o = this.moored.hit(b.x, b.z); if (o) { const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz) || 1; b.x += dx / d * 0.12; b.z += dz / d * 0.12; if (b.u > 0.6) b.u *= 0.95; if (this.touched <= 0) { this.audio.ground(); this.shake = 0.6; this.onNote('Attention aux bateaux au mouillage'); } this.touched = 4; } this.touched -= dt; }
    if (this.frames % 40 === 0) { let d = 5000; for (let k = 0; k < 16; k++) for (let e = 60; e < d; e *= 1.5) if (this.terrain.at(b.x + Math.sin(k * 0.3927) * e, b.z - Math.cos(k * 0.3927) * e) > 0.3) { d = e; break; } this.coastD = d; } this.gulls.update(this.t, sd, b.x, b.z, this.coastD < 1900 && this.sky.night < 0.4);
    this.audio.update(dt, b, { sea: this.seaH * this.wind.shelterAt(b.x, b.z, 1), rain: this.rainK, cockpit: this.camMode === 'barre' ? 1 : 0, active: this.running && live, coast: this.coastD, night: this.sky.night }); this.wet = ease(this.wet, this.rainK * 0.55, 0.35, dt); this.onFrame(dt); this.render(dt, sd, a.x, a.z);
  }
  private times: number[] = []; private trial = { from: 1, dt: 0, tries: 0, wait: 0 };
  /** Baisse la définition seulement si cela rend vraiment le jeu plus fluide ; sinon la rétablit et n'insiste pas. */
  private pace(dt: number) {
    if (this.fixedScale || document.visibilityState !== 'visible' || !this.running) { this.times.length = 0; return; } const T = this.trial; T.wait -= dt; this.times.push(dt); if (this.times.length < 40) return;
    const m = this.times.slice(8).sort((a, b) => a - b)[16]; this.times.length = 0;
    if (T.tries && m < T.dt * 0.88) { T.from = this.scale; T.tries = 0; } // le palier a servi
    if (m > 0.0205) { if (T.tries >= 3) { this.scale = T.from; T.tries = 0; T.wait = 45; } else if (T.wait <= 0 && this.scale > 0.6) { if (!T.tries) { T.from = this.scale; T.dt = m; } T.tries++; this.scale = Math.max(0.6, this.scale - 0.1); } }
    else if (m < 0.0178 && this.scale < 1 && T.wait <= 0) { this.scale = Math.min(1, this.scale + 0.05); T.tries = 0; T.wait = 6; }
  }
  private shadowM = new THREE.Matrix4(); private shadowB = new THREE.Matrix4();
  /** Ombres recalculées une image sur deux ; entre-temps elles suivent le bateau d'un bloc. */
  private shadows() {
    const L = this.sky.light.shadow, sm = this.r.shadowMap; this.model.tinyShadows(this.cam.position.distanceTo(this.model.group.position) < 9); sm.needsUpdate = this.frames % 2 === 0 || this.frames < 8 || settings.quality === 2;
    if (!sm.needsUpdate) L.matrix.copy(this.shadowM).multiply(this.shadowB).multiply(this.model.inverse); return sm.needsUpdate;
  }
  private render(dt: number, sd: number, wx: number, wz: number) {
    const r = this.r, C = this.cam, b = this.boat; this.fps = ease(this.fps, 1 / Math.max(dt, 0.004), 1.2, dt); this.pace(dt);
    const full = innerHeight, cw = innerWidth, ch = full - 2 * this.frameBand(), dpr = Math.min(devicePixelRatio, 2), cap = [1.0e6, 2.1e6, 4.2e6][settings.quality], k = Math.min(1, Math.sqrt(cap / (cw * ch * dpr * dpr))) * (this.fixedScale || this.scale), w = Math.max(2, Math.round(cw * dpr * k)), h = Math.max(2, Math.round(ch * dpr * k)); if (this.canvas.width !== w || this.canvas.height !== h) r.setSize(w, h, false); this.post.size(w, h); C.aspect = cw / ch; this.lens = C.fov; if (C.aspect < 1) C.fov = Math.min(95, C.fov * 1.7); else if (ch < full) C.fov = 2 * Math.atan(Math.tan(C.fov * DEG / 2) * (ch / full) ** 0.6) / DEG; C.updateProjectionMatrix(); C.updateMatrixWorld();
    r.info.reset(); this.sky.update(sd, wx, wz); { const R = this.sky.read; this.relief.update(this.sky.sun); R.uRel.value = this.relief.rt.texture; R.uRelS.value = this.info.size; if (this.frames % 12 === 0 || this.camInit) this.litTo = this.sky.sun.y > 0 ? this.relief.sunAt(b.x, 3, b.z, this.sky.sun) : 1; this.lit = this.frames < 8 ? this.litTo : ease(this.lit, this.litTo, 1.2, dt); this.sky.light.intensity *= this.lit; } this.sky.light.position.copy(this.model.group.position).addScaledVector(this.sky.lightDir, 45); this.sky.light.position.y += 4; this.coast.update(C.position.x, C.position.z); const u = this.ocean.mat.uniforms, all = [{ q: b, m: this.model }, ...this.rivals.map(x => ({ q: x.boat, m: x.model }))]; this.ocean.update(this.t, sd, C, this.wind); this.wake.update(sd, all.map(({ q, m }) => ({ matrix: m.group.matrixWorld, x: q.x, z: q.z, heading: q.heading, speed: q.u }))); this.ocean.shared.uWakeBox.value = this.wake.box; if (sd) this.film.update(sd, this.t, this.model.group.matrixWorld, Math.max(0, b.u)); u.uHullN.value = Math.min(6, all.length); all.slice(0, 6).forEach(({ q, m }, i) => { (u.uHull.value as THREE.Matrix4[])[i].copy(m.inverse); (u.uHullC.value as THREE.Vector3[])[i].set(q.x, q.z, Math.max(0, q.u)); }); u.uNight.value = this.sky.night; u.uRain.value = this.rainK; (u.uRes.value as THREE.Vector2).set(w, h); this.city.mat.uniforms.uNight.value = this.sky.night;
    const fresh = this.shadows(); if (this.frames < 8 || (this.camMode === 'barre' && !this.cinema ? this.frames % 4 === 1 : settings.quality === 2 || this.frames % 2)) { r.shadowMap.needsUpdate = false; this.mirrorPass(); r.shadowMap.needsUpdate = fresh; } r.setRenderTarget(this.post.main); r.setClearColor(0, 1); r.clear(); r.render(this.scene, C); if (fresh) { this.shadowM.copy(this.sky.light.shadow.matrix); this.shadowB.copy(this.model.group.matrixWorld); } r.setRenderTarget(null); const sun = this.sky.sun.y, want = lerp(lerp(5, 1.65, smooth(-0.12, 0.06, sun)), 1.16, smooth(0.04, 0.45, sun)) * lerp(1, 1.3, this.sky.setup.cover * this.sky.setup.dense); this.exposure = this.frames < 5 ? want : ease(this.exposure, want, 1.5, dt); this.fade = ease(this.fade, this.fadeTo, this.fadeTo ? 2.6 : 9, dt); this.post.exposure = this.exposure; this.post.u.fade.value = this.fade; this.post.u.wet.value = this.camMode === 'mat' || this.cinema ? 0 : this.wet; { const S = cur.ship, s = this.sky.setup, low = 1 - smooth(0.05, 0.42, sun); if (this.cut0) this.post.jump(); this.cut0 = false; this.post.look(C, this.sky.lightDir, this.sky.sunColor, this.model.group.matrixWorld, { x: S.beam * 0.5 + S.mastHeight * 0.32, y: S.mastHeight * 1.12, z0: -S.loa * 0.62, z1: S.loa * 0.62 }, dt, lerp(0.00003, 0.00042, s.haze) * lerp(0.45, 1.5, low)); } this.post.finish(this.clock);
  }
  /** Reflet du bateau : même vue, renversée sous la surface. */
  private mirrorPass() {
    const C = this.cam, m = this.mirror, r = this.r; this.sky.read.uMir.value = 1; const hide = [this.sky.dome, this.ocean.mesh, this.marks.group, this.spray.mesh, this.rain.mesh, this.haze.mesh, this.gulls.mesh, ...this.rivals.filter(v => Math.hypot(v.boat.x - C.position.x, v.boat.z - C.position.z) > 110).map(v => v.model.group)], vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; }); m.fov = C.fov; m.aspect = C.aspect; m.near = C.near; m.far = 70000; m.updateProjectionMatrix(); const y0 = this.boat.y * 0.8, d = new THREE.Vector3(); C.getWorldDirection(d); const up = new THREE.Vector3(0, 1, 0).applyQuaternion(C.quaternion); m.position.set(C.position.x, 2 * y0 - C.position.y, C.position.z); m.up.set(-up.x, up.y, -up.z); m.lookAt(m.position.x + d.x, m.position.y - d.y, m.position.z + d.z); m.updateMatrixWorld(); m.matrixWorldInverse.copy(m.matrixWorld).invert(); m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; r.setRenderTarget(this.reflect); r.setClearColor(0, 0); r.clear(); r.render(this.scene, m); r.setRenderTarget(null); this.sky.read.uMir.value = 0; hide.forEach((o, i) => { o.visible = vis[i]; }); m.matrixAutoUpdate = true; m.matrixWorldAutoUpdate = true;
  }
}
