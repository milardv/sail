import * as THREE from 'three';
import { CAMS, settings, type Game } from '../game.ts';
import { allure, fr, term } from '../school/glossary.ts';
import type { View } from '../school/lessons.ts';
import { Tuto } from '../school/tuto.ts';
import { jibLimit, mainLimit, jibSheetFor, mainSheetFor } from '../sim/boat.ts';
import { clamp, DEG, KT, wrap360 } from '../sim/math.ts';
import { beaufort } from '../sim/weather.ts';
import clips from '../school/repliques.json';
import { CoachVoice, touchLine } from '../school/voice.ts';
import { Race } from '../modes.ts';
import { Dial } from './dial.ts';
import { Mini } from './mini.ts';

const h = <T extends HTMLElement = HTMLElement>(html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as T; };
const ANAT = ['gv', 'genois', 'mat', 'bome', 'ecouteGV', 'ecouteG', 'barre', 'safran', 'quille', 'hauban', 'etai', 'pataras', 'winch', 'girouette', 'penons', 'guindant', 'chute', 'point', 'halebas', 'barres', 'enrouleur', 'filiere', 'balcon', 'proue', 'poupe'];
const NAMES: Record<string, string> = { gv: 'Grand-voile', genois: 'Génois', mat: 'Mât', bome: 'Bôme', ecouteGV: 'Écoute de grand-voile', ecouteG: 'Écoute de génois', barre: 'Barre franche', safran: 'Safran', quille: 'Quille', hauban: 'Hauban', etai: 'Étai', pataras: 'Pataras', winch: 'Winch', girouette: 'Girouette', penons: 'Penons', guindant: 'Guindant', chute: 'Chute', point: 'Point d’écoute', halebas: 'Hale-bas', barres: 'Barres de flèche', enrouleur: 'Enrouleur', filiere: 'Filières', balcon: 'Balcon', proue: 'Étrave', poupe: 'Poupe' };

export class Hud {
  readonly root: HTMLElement; private dial = new Dial(); private q: Record<string, HTMLElement> = {}; private v = new THREE.Vector3(); private noteT = 0; private next = 0; private lastSay = ''; private anat: { id: string; el: HTMLElement; line: SVGLineElement }[] = []; private anatBox: HTMLElement; private on = false; private ghost = false;
  private skipper = h(`<header class="skipper">
    <div><strong>Coach de navigation</strong><small>À bord avec toi</small></div>
    <button class="relecture" aria-label="Réécouter le conseil" title="Réécouter le conseil">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/></svg>
    </button></header>`);
  private replay = this.skipper.querySelector('button')!;
  private caption = this.skipper.querySelector('small')!;
  private voice = new CoachVoice(state => {
    this.g.audio.speaking = state === 'speaking';
    this.replay.classList.toggle('parle', this.g.audio.speaking);
    this.caption.textContent = state === 'error' ? 'Voix indisponible' : 'À bord avec toi';
  }, (line, start, end, failed) => {
    const name = (clips as Record<string, string>)[line];
    if (name && settings.marin) return this.g.audio.playVoice(name, start, end, failed);
  });
  private activity: Game['activity'] = null;
  constructor(private g: Game, act: (a: string) => void) {
    this.root = h(`<div class="hud" hidden>
      <div class="colonne"><section class="consigne" aria-live="polite"><p class="fil"><span data-k></span><span class="pas" data-pas></span></p><p class="dire" data-say></p><p class="but"><span data-goal></span><i data-bar></i></p></section>
      <div class="conseil" data-hint><p data-advice role="status"></p></div><ol class="classement" data-board hidden></ol></div>
      <section class="tuto" data-tu hidden><p class="fil"><span>Tuto à bord</span><span class="pas" data-tpas></span></p><h2 data-ttitre></h2><p class="pourquoi" data-tpq aria-live="polite"></p><div class="geste" data-tg><p data-tgeste></p><div class="grandes" data-tk></div></div><p class="but" data-tb><span data-tgoal></span><i data-tbar></i></p><p class="bravo" data-tbravo role="status"></p><p class="aide" data-taide role="status"></p><nav><button class="principal" data-a="tuto-jouer" data-tjouer><b>À moi de jouer</b></button><button class="lien" data-a="tuto-passer">Passer cette étape</button><button class="lien" data-a="tuto-quitter">Quitter le tuto</button></nav></section>
      <div class="piece" data-piece hidden><b></b></div>
      <section class="tete"><p class="chrono" data-clock hidden></p><p class="ventreel"><b data-tws></b><span data-bft></span></p><nav><button data-a="map" data-carte>Carte <kbd data-key="KeyM"></kbd></button><button data-a="camera"><span data-cam></span> <kbd data-key="KeyV"></kbd></button><button data-a="contempler" data-zen>Contempler <kbd data-key="KeyL"></kbd></button><button data-a="time"><span data-time></span> <kbd data-key="KeyX"></kbd></button><button data-a="pause">Pause <kbd>Échap</kbd></button></nav></section>
      <button class="mini" data-a="map" data-mini aria-label="Ouvrir la carte marine"><canvas></canvas><kbd data-key="KeyM"></kbd></button>
      <p class="note" data-note></p>
      <div class="carton" data-carton aria-live="polite"><h1></h1><p></p></div>
      <section class="loch"><p class="vitesse"><b data-spd></b><span>nœuds</span></p><dl><div><dt>Cap</dt><dd data-hdg></dd></div><div><dt>Gîte</dt><dd data-heel></dd></div><div><dt>Fond</dt><dd data-depth></dd></div><div><dt>Gain au vent</dt><dd data-vmg></dd></div></dl></section>
      <section class="allure"><p data-allure></p></section>
      <section class="ecoutes"><div class="ecoute" data-gv><p>Grand-voile</p><div class="bout"><em></em><u></u><i></i></div><p class="touches" data-mk></p></div><div class="ecoute" data-ge><p data-genom>Génois</p><div class="bout"><em></em><u></u><i></i></div><p class="touches" data-jk></p></div><p class="toile" data-toile></p></section>
      <div class="repere" data-wp hidden><b></b><span></span></div>
      <div class="tactile">
        <nav class="t-haut"><button data-tiroir aria-expanded="false">Manœuvres</button><button data-a="map" aria-label="Carte marine"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/></svg></button><button data-a="camera" aria-label="Changer de vue"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/></svg></button><button data-a="pause" aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg></button></nav>
        <div class="t-zone" data-t="barre"></div><div class="t-barre"><i></i><span>Barre</span></div>
        <div class="t-voile" data-axe="Jib" data-g><b data-tgenom>Génois</b><div><em></em><u></u><s></s><i></i></div></div>
        <div class="t-voile" data-axe="Main"><b>Grand-voile</b><div><em></em><u></u><s></s><i></i></div></div>
        <button class="t-auto" data-a="auto" data-auto aria-pressed="false">Équipage</button>
        <div class="t-tiroir" hidden><button data-a="reef" data-ris>Prendre un ris</button><button data-a="unreef" data-ris>Larguer un ris</button><button data-a="spi" data-kspi></button><button data-a="furl" data-foc>Rouler la voile d’avant</button><button data-a="unfurl" data-foc>Dérouler la voile d’avant</button><button data-a="crew" data-foc data-equip></button><button data-a="jib" data-foc>Passer la voile d’avant</button><button data-a="anchor" data-ancre>Mouiller</button><button data-a="time" data-tps></button><button data-a="contempler" data-zen2>Contempler</button><button data-a="photo">Photo</button><button data-a="engine" data-mot>Moteur</button><button data-anat>Nommer les pièces</button></div>
      </div></div>`);
    this.root.querySelector('.allure')!.append(this.dial.svg); for (const e of this.root.querySelectorAll<HTMLElement>('*')) for (const a of e.getAttributeNames()) if (a.startsWith('data-') && !['data-a', 'data-key', 'data-t', 'data-axe', 'data-g'].includes(a)) this.q[a.slice(5)] = e; this.root.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (b) { act(b.dataset.a!); b.blur(); } });
    this.replay.onclick = () => { this.g.audio.start(); this.voice.replay(); this.replay.blur(); };
    this.mini = new Mini(g, this.q.mini.querySelector('canvas')!); this.touchControls();
    this.anatBox = h('<div class="anatomie" hidden><svg></svg></div>'); const svg = this.anatBox.querySelector('svg')!; for (const id of ANAT) { const el = h(`<span>${NAMES[id]}</span>`), line = document.createElementNS('http://www.w3.org/2000/svg', 'line'); svg.append(line); this.anatBox.append(el); this.anat.push({ id, el, line }); }
  }
  private want: Record<'Main' | 'Jib', number | null> = { Main: null, Jib: null }; private drawer(v: boolean) { this.root.querySelector<HTMLElement>('.t-tiroir')!.hidden = !v; this.root.querySelector('[data-tiroir]')!.setAttribute('aria-expanded', String(v)); }
  /** Barre sous le pouce gauche, écoutes à glisser sous le pouce droit, le reste dans un tiroir. */
  private touchControls() {
    const g = this.g, one = <T extends HTMLElement>(q: string) => this.root.querySelector<T>(q)!, bar = one('.t-barre'), knob = bar.querySelector('i')!, zone = one('.t-zone'); let id = -1, x0 = 0, range = 90;
    const move = (e: PointerEvent) => { if (e.pointerId !== id) return; const k = clamp((e.clientX - x0) / range, -1, 1); g.input.touchSteer = Math.abs(k) < 0.05 ? 0.001 : Math.sign(k) * Math.pow(Math.abs(k), 1.25); knob.style.transform = `translateX(${k * (bar.clientWidth / 2 - 32)}px)`; }, end = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; g.input.touchSteer = 0; knob.style.transform = ''; bar.classList.remove('tenue'); };
    zone.onpointerdown = e => { if (id >= 0) return; e.preventDefault(); id = e.pointerId; zone.setPointerCapture(id); const r = bar.getBoundingClientRect(), on = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top - 8; range = r.width / 2 - 24; x0 = on ? r.left + r.width / 2 : e.clientX; bar.classList.add('tenue'); this.drawer(false); move(e); }; zone.onpointermove = move; zone.onpointerup = zone.onpointercancel = end;
    for (const t of this.root.querySelectorAll<HTMLElement>('.t-voile')) { const ax = t.dataset.axe as 'Main' | 'Jib', rail = t.querySelector('div')!; let p = -1, y0 = 0, v0 = 0; t.onpointerdown = e => { if (p >= 0) return; e.preventDefault(); p = e.pointerId; t.setPointerCapture(p); y0 = e.clientY; v0 = ax === 'Main' ? g.boat.mainSheet : g.boat.jibSheet; t.classList.add('tenue'); }; t.onpointermove = e => { if (e.pointerId === p) this.want[ax] = clamp(v0 + (y0 - e.clientY) / rail.clientHeight, 0, 1); }; t.onpointerup = t.onpointercancel = e => { if (e.pointerId === p) { p = -1; t.classList.remove('tenue'); } }; }
    this.root.addEventListener('contextmenu', e => e.preventDefault()); one('[data-tiroir]').addEventListener('click', () => this.drawer(!!one('.t-tiroir').hidden)); one('.t-tiroir').addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-a=anchor],[data-a=contempler],[data-a=photo],[data-a=crew],[data-a=jib]')) this.drawer(false); }); const an = one('[data-anat]'); an.onclick = () => { this.drawer(false); g.input.anatomy = true; const off = () => { g.input.anatomy = false; removeEventListener('pointerdown', off, true); }; setTimeout(() => addEventListener('pointerdown', off, true), 50); };
  }
  /** L'écoute suit le doigt à la vitesse du winch. */
  private ship = ''; mini: Mini; /** place de la mini-carte, que les repères évitent */ private box: DOMRect | null = null;
  private pullSheets() { const g = this.g, b = g.boat; for (const ax of ['Main', 'Jib'] as const) { const w = this.want[ax], v = ax === 'Main' ? b.mainSheet : b.jibSheet, k = ax === 'Main' ? 'touchMain' : 'touchJib', el = this.root.querySelector<HTMLElement>(`.t-voile[data-axe=${ax}]`)!, [em, u, s, i] = [...el.querySelector('div')!.children] as HTMLElement[]; if (w === null || Math.abs(w - v) < 0.012) { g.input[k] = 0; this.want[ax] = null; } else g.input[k] = clamp((w - v) * 12, -1, 1); s.style.bottom = `${(w ?? v) * 100}%`; s.style.opacity = w === null ? '0' : '1'; u.style.height = i.style.bottom = `${v * 100}%`; const src = this.q[ax === 'Main' ? 'gv' : 'ge'], z = src.querySelector('em')!; em.hidden = z.hidden; em.style.bottom = z.style.bottom; em.style.height = z.style.height; for (const c of ['juste', 'faseye', 'vise']) el.classList.toggle(c, src.classList.contains(c)); el.classList.toggle('auto', ax === 'Main' && b.crewMain); } }
  get anatomy() { return this.anatBox; }
  show(v: boolean) { if (!v) this.voice.reset(); this.on = v; this.root.hidden = !v; this.root.classList.toggle('doigt', this.g.input.touch); this.drawer(false); this.want.Main = this.want.Jib = null; for (const k of this.root.querySelectorAll<HTMLElement>('[data-key]')) k.textContent = this.g.input.key(k.dataset.key!); }
  hide(v: boolean) { if (v) this.voice.reset(); this.ghost = v; this.root.classList.toggle('efface', v); }
  /** Carton de titre : le lieu, l'heure et le vent, le temps du plan d'ouverture. */
  carton(t: string, s: string) { const c = this.q.carton; c.children[0].textContent = fr(t); c.children[1].textContent = fr(s); this.cartonT = 6.2; }
  private cartonT = 0;
  note(t: string) { this.q.note.textContent = fr(t); this.q.note.classList.add('vu'); this.noteT = 2.6; }
  private finger(t: string) { return this.g.input.touch ? touchLine(t) : t; }
  private set(k: string, v: string) { const e = this.q[k]; if (e.textContent !== v) e.textContent = v; }
  private project(p: THREE.Vector3) { const c = this.g.cam; this.v.copy(p).project(c); const front = p.clone().sub(c.position).dot(c.getWorldDirection(new THREE.Vector3())) > 0; return { x: (this.v.x * 0.5 + 0.5) * innerWidth, y: this.g.band + (0.5 - this.v.y * 0.5) * (innerHeight - 2 * this.g.band), front }; }
  update(dt: number, view: View | null) {
    this.noteT -= dt; if (this.noteT < 0) this.q.note.classList.remove('vu'); this.labels(); if (!this.on || this.ghost) return; if (!this.g.paused) this.cartonT -= dt; this.root.classList.toggle('ouverture', this.g.ouverture > 0.12); this.q.carton.classList.toggle('vu', this.cartonT > 0 && this.cartonT < 5.5 && (this.g.ouverture > 0.06 || this.cartonT > 2.2)); this.tuto(); const g = this.g, b = g.boat, tgt = view?.target ?? null; if (g.input.touch) this.pullSheets(); const brg = tgt ? Math.atan2(tgt.x - b.x, -(tgt.z - b.z)) : null; this.dial.update(b, g.aid === 0, brg);
    // repère flottant
    const wp = this.q.wp; if (tgt) { const d = Math.hypot(tgt.x - b.x, tgt.z - b.z), s = this.project(new THREE.Vector3(tgt.x, 4.5, tgt.z)), pad = 70, padR = g.input.touch && innerWidth > innerHeight ? 170 : 70, off = !s.front || s.x < pad || s.x > innerWidth - padR; let x = s.x; if (off) { const right = Math.sin((brg ?? 0) - Math.atan2(g.cam.getWorldDirection(this.v).x, -this.v.z)) > 0; x = right ? innerWidth - padR : pad; } let y = clamp(off ? innerHeight * 0.42 : s.y, 90, innerHeight * 0.72); const M = this.box; if (M && x > M.left - 72 && x < M.right + 72 && y > M.top - 52 && y < M.bottom + 40) x = M.left - 74; wp.hidden = false; wp.classList.toggle('bord', off); wp.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; const [n, m] = [wp.children[0], wp.children[1]]; const t = this.root.classList.contains('en-tuto') && tgt.label.startsWith('Le vent') ? '' : d > 1852 ? `${(d / 1852).toFixed(1).replace('.', ',')} M` : `${Math.round(d / 5) * 5} m`; if (n.textContent !== tgt.label) n.textContent = tgt.label; if (m.textContent !== t) m.textContent = t; } else wp.hidden = true;
    this.next -= dt; if (this.next > 0) return; this.next = 0.08; if (this.root.classList.toggle('a-mini', settings.mini && !this.root.classList.contains('en-tuto'))) { this.mini.update(tgt); const r = this.q.mini.getBoundingClientRect(); this.box = r.width ? r : null; } else this.box = null; this.root.classList.toggle('en-lecon', !!g.activity?.lesson); { const libre = !g.activity?.lesson && !(g.activity instanceof Race); this.root.classList.toggle('calme', !g.input.touch && libre && g.input.idle > 7 && !b.grounded && b.depth > b.spec.draft + 2 && (b.crewMain || b.mainLuff < 0.5)); this.root.classList.toggle('zen', g.contemple); this.q.zen.hidden = this.q.zen2.hidden = !!g.activity?.lesson; } const twa = Math.abs(b.twa) / DEG, heel = Math.abs(b.heel) / DEG, tws = b.tws / KT, N = (x: number, d = 1) => x.toFixed(d).replace('.', ',');
    this.set('spd', N(b.sog / KT)); this.set('hdg', String(Math.round(wrap360(b.heading / DEG))).padStart(3, '0') + '°'); this.set('heel', Math.round(heel) + '°'); this.q.heel.className = heel > 30 ? 'trop' : ''; this.set('depth', b.depth > 60 ? '60+ m' : N(Math.max(0, b.depth), b.depth < 10 ? 1 : 0) + ' m'); this.q.depth.className = b.depth < 4 ? 'trop' : ''; this.set('vmg', N(b.vmg / KT)); this.set('allure', b.anchor ? 'Au mouillage' : allure(twa).name); this.set('tws', `${Math.round(tws)} nœuds`); this.set('bft', `force ${beaufort(tws)}`); this.set('cam', CAMS.find(c => c.id === g.camMode)!.name); this.set('time', g.speedUp <= 1 ? 'Temps réel' : `Temps ×${g.speedUp}`);
    const gauge = (k: 'gv' | 'ge', val: number, ideal: number, tol: number, luff: number, off: boolean) => { const e = this.q[k], [z, m, c] = [...e.querySelector('.bout')!.children] as HTMLElement[]; void m; const y = clamp(val, 0, 1) * 100; c.style.bottom = `${y}%`; m.style.height = `${y}%`; z.style.bottom = `${clamp(ideal - tol, 0, 1) * 100}%`; z.style.height = `${(clamp(ideal + tol, 0, 1) - clamp(ideal - tol, 0, 1)) * 100}%`; z.hidden = g.aid !== 0 || b.ideal().luffing; e.classList.toggle('faseye', luff > 0.5); e.classList.toggle('juste', Math.abs(val - ideal) < tol); e.classList.toggle('auto', off); e.classList.toggle('vise', view?.focus === (k === 'gv' ? 'main' : 'jib')); }; const id = b.ideal(); gauge('gv', b.mainSheet, mainSheetFor(id.main), 0.06, b.mainLuff, b.crewMain); gauge('ge', b.jibSheet, jibSheetFor(id.jib), 0.08, b.jibLuff, b.crewJib); void mainLimit; void jibLimit;
    if (g.input.touch) { this.root.classList.add('doigt'); this.root.classList.toggle('a-genois', !b.crewJib); this.q.auto.setAttribute('aria-pressed', String(b.crewMain)); this.q.auto.hidden = !!g.activity?.lesson; this.set('equip', b.crewJib ? 'Prendre la voile d’avant' : 'Confier la voile d’avant'); this.set('mot', b.spec.engine ? b.engine ? 'Couper le moteur' : 'Moteur' : b.engine ? 'Ranger la pagaie' : 'Pagayer'); if (b.spec.spi) this.set('kspi', b.wantSpi ? `Affaler le ${b.spec.spiName.toLowerCase()}` : `Envoyer le ${b.spec.spiName.toLowerCase()}`); this.set('tps', g.speedUp === 1 ? 'Accélérer le temps' : `Temps ×${g.speedUp}`); this.q.ancre.hidden = !b.anchor && (b.depth > 14 || b.sog > 1.4); this.set('ancre', b.anchor ? 'Relever l’ancre' : 'Mouiller'); }
    if (this.ship !== b.spec.id) { this.ship = b.spec.id; const s = b.spec; this.root.classList.toggle('sans-foc', !s.jib); this.root.classList.toggle('sans-ris', !s.reefs); this.root.classList.toggle('sans-spi', !s.spi); }
    const S = b.spec, tuto = this.root.classList.contains('en-tuto'), nom = b.spi > 0.5 ? S.spiName : S.jibName; this.set('genom', nom); this.set('tgenom', nom); const K = (c: string) => `<kbd>${g.input.key(c)}</kbd>`, jk = b.crewJib ? `réglé par l’équipier${tuto ? '' : `<br>${K('KeyB')} prendre`}` : `${K('KeyE')} choquer<br>${K('KeyQ')} border<br><kbd>Espace</kbd> passer`; if (this.q.jk.innerHTML !== jk) this.q.jk.innerHTML = jk; const mk = b.crewMain ? `réglée par l’équipage${tuto ? '' : `<br>${K('KeyH')} prendre`}` : '<kbd>↑</kbd> choquer<br><kbd>↓</kbd> border'; if (this.q.mk.innerHTML !== mk) this.q.mk.innerHTML = mk; const toile = [b.capsized ? 'Chaviré' : b.reef ? `${b.reef} ris` : S.hike ? `Rappel ${Math.round(Math.abs(b.hiked) * 10) * 10} %` : 'Toute la toile', b.furl > 0 ? `${S.jibName.toLowerCase()} à ${Math.round((1 - b.furl) * 100)} %` : ''].filter(Boolean).join(', ') + (tuto ? '' : ` <span>${S.reefs ? `${K('KeyR')} ris ` : ''}${S.jib && S.reefs ? `${K('KeyF')} rouler ` : ''}${S.spi ? `${K('KeyY')} ${b.wantSpi ? 'affaler' : 'envoyer'} le ${S.spiName.toLowerCase()}` : ''}</span>`); if (this.q.toile.innerHTML !== toile) this.q.toile.innerHTML = toile;
    const c = this.root.querySelector<HTMLElement>('.consigne')!; c.hidden = !view || g.activity instanceof Tuto || (!view.say && !view.goal); if (view) { this.set('k', view.kicker); const pas = view.steps > 1 ? `${Math.min(view.step + 1, view.steps)} / ${view.steps}` : ''; this.set('pas', pas); if (view.say !== this.lastSay) { this.lastSay = view.say; this.q.say.textContent = fr(this.finger(view.say)); c.classList.remove('neuf'); void c.offsetWidth; c.classList.add('neuf'); } this.set('goal', fr(view.goal)); this.q.bar.style.transform = `scaleX(${view.progress})`; const hint = view.hint && !(g.activity instanceof Tuto) ? fr(this.finger(view.hint)) : ''; if (hint) this.set('advice', hint); this.q.hint.classList.toggle('vu', !!hint); this.q.hint.classList.toggle('urgent', view.urgent); this.q.clock.hidden = !view.clock; if (view.clock) this.set('clock', view.clock); const bd = view.board ?? []; this.q.board.hidden = !bd.length; const hb = bd.map(r => `<li class="${r.me ? 'moi' : ''}"><span>${r.name}</span><span>${r.info}</span></li>`).join(''); if (this.q.board.innerHTML !== hb) this.q.board.innerHTML = hb; this.coaching(view, c, hint); this.dial.svg.classList.toggle('vise', view.focus === 'dial'); }
  }
  private coaching(view: View, panel: HTMLElement, hint: string) {
    const activity = this.g.activity;
    if (this.activity !== activity) { this.activity = activity; this.voice.reset(); }
    const t = activity instanceof Tuto ? activity : null;
    const host = t ? this.q.tu : view.say ? panel : hint ? this.q.hint : null;
    if (!host || t?.done) {
      this.skipper.remove();
      this.voice.update(view.step + '/', '', '', false, 0);
      return;
    }
    if (this.skipper.parentElement !== host) host.prepend(this.skipper);
    const volume = settings.voice ? settings.volume : 0;
    this.replay.hidden = !volume;
    let line = this.q.say.textContent ?? '';
    if (t) {
      const e = t.etape;
      line = t.phase === 'explique' ? e.titre + (e.titre.endsWith('?') ? ' ' : '. ') + e.pourquoi
        : t.phase === 'bravo' ? e.bravo : this.q.tgeste.textContent ?? '';
      if (t.phase === 'fais' && t.view.hint) hint = this.q.taide.textContent ?? '';
    }
    this.voice.update(view.step + '/' + (t?.phase ?? ''), line, hint, view.urgent, volume);
  }
  private vu = -1; private tk: HTMLElement[] = [];
  /** Panneau du tuto : explication, geste attendu, touches à enfoncer, réussite. */
  private tuto() {
    const g = this.g, t = g.activity instanceof Tuto && !g.activity.done ? g.activity : null, Q = this.q; Q.tu.hidden = !t; this.root.classList.toggle('en-tuto', !!t); const spot = t && g.spot && t.phase === 'explique' ? t.etape.piece : null; Q.piece.hidden = !spot; if (spot) { const s = this.project(g.model.anchor(spot[0]).applyMatrix4(g.model.group.matrixWorld)); Q.piece.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`; const n = Q.piece.firstElementChild!; if (n.textContent !== spot[1]) n.textContent = spot[1]; }
    for (const v of ['barre', 'gv', 'ciel']) this.root.classList.toggle(`montre-${v}`, !!t && t.phase === 'fais' && t.etape.vise === v); if (!t) { this.vu = -1; return; }
    const e = t.etape, doigt = g.input.touch, F = t.phase; if (this.vu !== t.seen) { this.vu = t.seen; this.set('tpas', `${t.i + 1} / ${t.view.steps}`); this.set('ttitre', fr(e.titre)); this.set('tpq', fr(e.pourquoi)); this.set('tgeste', fr(doigt ? e.doigt ?? e.geste : e.geste)); this.set('tgoal', fr(e.but)); this.set('tbravo', fr(e.bravo)); Q.tu.dataset.phase = F; Q.tk.innerHTML = doigt ? '' : (e.touches ?? []).map(k => `<kbd data-touche="${k}">${k}</kbd>`).join(''); this.tk = [...Q.tk.children] as HTMLElement[]; Q.tu.classList.remove('neuf'); void Q.tu.offsetWidth; Q.tu.classList.add('neuf'); if (F === 'explique' && !doigt) Q.tjouer.focus({ preventScroll: true }); }
    const I = g.input, on: Record<string, boolean> = { '→': I.steer > 0.2, '←': I.steer < -0.2, '↑': I.main > 0.1, '↓': I.main < -0.1 }; for (const k of this.tk) k.classList.toggle('tenue', !!on[k.dataset.touche!]); Q.tbar.style.transform = `scaleX(${F === 'bravo' ? 1 : t.view.progress})`; const h = F === 'fais' && t.view.hint ? fr(doigt ? t.view.hint.replace(/ ?\((→|←|↑|↓)\)/g, '').replace(/ Touche (→|←)\./, '').replace('Garde la touche → appuyée, sans la relâcher.', 'Garde le pouce à droite, sans le relâcher.') : t.view.hint) : ''; if (h) this.set('taide', h); Q.taide.classList.toggle('vu', !!h);
  }
  /** Anatomie : les noms accrochés aux pièces, tant que la touche est tenue. */
  private labels() {
    const on = this.g.input.anatomy && !this.g.cinema; if (this.anatBox.hidden === on) { this.anatBox.hidden = !on; this.root.classList.toggle('efface', on || this.ghost); } if (!on) return; const M = this.g.model, pts = this.anat.map(a => { const p = this.project(M.anchor(a.id).applyMatrix4(M.group.matrixWorld)); return { a, ...p, vis: p.front && p.x > -80 && p.x < innerWidth + 80 && p.y > -60 && p.y < innerHeight + 60 }; }); const mid = pts.filter(p => p.vis).reduce((s, p) => s + p.x, 0) / Math.max(1, pts.filter(p => p.vis).length); for (const side of [-1, 1]) { const col = pts.filter(p => p.vis && (p.x < mid ? -1 : 1) === side).sort((a, b) => a.y - b.y); let y = 40; const gap = Math.min(38, (innerHeight - 80) / Math.max(col.length, 1)); let tot = col.length * gap; col.forEach((p, i) => { tot -= gap; y = clamp(p.y, Math.max(i ? y + gap : 40, 40), innerHeight - 40 - tot); const x = side < 0 ? Math.max(150, mid - Math.min(430, innerWidth * 0.3)) : Math.min(innerWidth - 190, mid + Math.min(400, innerWidth * 0.28)); p.a.el.style.transform = `translate(${x}px, ${y}px) translate(${side < 0 ? '-100%' : '0'}, -50%)`; const L = p.a.line; L.setAttribute('x1', String(x + side * -8)); L.setAttribute('y1', String(y)); L.setAttribute('x2', String(p.x)); L.setAttribute('y2', String(p.y)); }); } for (const p of pts) { p.a.el.style.display = p.vis ? '' : 'none'; p.a.line.style.display = p.vis ? '' : 'none'; }
  }
}
export { h, term };
