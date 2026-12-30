import type { Activity, Game } from '../game.ts';
import type { Action } from '../input.ts';
import type { BoatEvent } from '../sim/boat.ts';
import { clamp, DEG, KT, wrap } from '../sim/math.ts';
import { allure } from './glossary.ts';
import { emptyView, type View } from './lessons.ts';

/** Une étape : on explique au ralenti en montrant la pièce, puis l'élève fait le geste. */
interface Etape {
  titre: string; /** ce que c'est, à quoi ça sert */ pourquoi: string; /** le geste, au clavier puis au doigt */ geste: string; doigt?: string; touches?: string[]; vise?: 'barre' | 'gv' | 'ciel';
  /** pièce montrée pendant l'explication, et recul de la caméra en mètres */ piece?: [string, string, number]; but: string; bravo: string;
  debut?: (t: Tuto) => void; fait: (t: Tuto, dt: number) => number; aide?: (t: Tuto) => string | null; equipage?: boolean; focus?: View['focus'];
}
const twa = (t: Tuto) => Math.abs(t.b.twa) / DEG, kt = (t: Tuto) => t.b.sog / KT;
const tenir = (f: (t: Tuto) => boolean, n: number) => (t: Tuto, dt: number) => { t.m.t = clamp((t.m.t ?? 0) + (f(t) ? dt : -dt * 0.6), 0, n); return t.m.t / n; };
const auVent = (t: Tuto) => t.b.twa > 0 ? 'à droite' : 'à gauche', sousVent = (t: Tuto) => t.b.twa > 0 ? 'à gauche' : 'à droite';
const versVent = (t: Tuto) => t.b.twa > 0 ? '→' : '←', horsVent = (t: Tuto) => t.b.twa > 0 ? '←' : '→';
const G = 'Fais glisser l’écoute de grand-voile, à droite de l’écran,';

export const ETAPES: Etape[] = [
  { titre: 'Bienvenue à bord', pourquoi: 'Tu es sur un voilier de 9,60 m, en rade de Marseille. L’équipage tient les voiles, le bateau avance tout seul. On va prendre les commandes une par une, sans se presser.', geste: 'Glisse la souris en gardant le bouton appuyé pour regarder autour de toi.', doigt: 'Glisse un doigt sur le ciel pour regarder autour de toi.', vise: 'ciel', but: 'Regarde autour du bateau', bravo: 'Voilà ton terrain de jeu.',
    equipage: true, debut: t => { t.m.v = 0; }, fait: (t, dt) => { if (t.g.input.lookIdle < 0.25) t.m.v += dt; return t.m.v / 1.1; } },
  { titre: 'D’où vient le vent ?', pourquoi: 'C’est la première question du marin, avant toute manœuvre. Regarde la girouette en tête de mât et le cadran : la flèche jaune montre d’où vient le vent.', piece: ['girouette', 'Girouette', 7], geste: 'Tourne la vue jusqu’au repère « Le vent vient d’ici ».', doigt: 'Glisse un doigt sur le ciel jusqu’au repère « Le vent vient d’ici ».', vise: 'ciel', but: 'Regarde face au vent', bravo: 'Le vent vient de là. Tout se décide par rapport à lui.', focus: 'dial',
    equipage: true, debut: t => { const w = t.b.twd; t.view.target = { x: t.b.x + Math.sin(w) * 420, z: t.b.z - Math.cos(w) * 420, label: 'Le vent vient d’ici' }; }, fait: (t, dt) => tenir(q => { const d = q.g.cam.matrixWorld.elements; return Math.abs(wrap(Math.atan2(-d[8], d[10]) - q.b.twd)) < 0.42; }, 0.8)(t, dt) },
  { titre: 'La barre', pourquoi: 'Elle fait pivoter le safran, sous l’eau, et le bateau tourne. Comme sur un vélo, il lui faut de la vitesse : à l’arrêt, la barre ne sert à rien.', piece: ['barre', 'Barre franche', 4.2], geste: 'Garde la touche appuyée : le bateau tourne à droite, à tribord.', doigt: 'Pose le pouce sur la barre, en bas à gauche, et glisse vers la droite.', touches: ['→'], vise: 'barre', but: 'Tourne à droite de 15 degrés', bravo: 'À droite, c’est tribord. Regarde le sillage : il dessine ton virage.',
    equipage: true, debut: t => { t.m.h = t.b.heading; }, fait: t => clamp(wrap(t.b.heading - t.m.h) / DEG / 15, 0, 1), aide: () => 'Garde la touche → appuyée, sans la relâcher.' },
  { titre: 'Et de l’autre côté', pourquoi: 'À gauche, c’est bâbord. De petits gestes suffisent : une barre tournée à fond freine le bateau.', geste: 'Même geste, dans l’autre sens.', doigt: 'Glisse le pouce vers la gauche.', touches: ['←'], vise: 'barre', but: 'Reviens à gauche de 15 degrés', bravo: 'Bâbord et tribord : tu tiens le bateau.',
    equipage: true, debut: t => { t.m.h = t.b.heading; }, fait: t => clamp(-wrap(t.b.heading - t.m.h) / DEG / 15, 0, 1) },
  { titre: 'Aller tout droit', pourquoi: 'Quand tu lâches la barre, le bateau garde son cap. C’est le meilleur moment pour regarder les voiles et la mer.', geste: 'Lâche tout et laisse filer.', but: 'Ne touche à rien pendant 4 secondes', bravo: 'Un bon barreur barre peu.', vise: 'barre',
    equipage: true, fait: (t, dt) => tenir(q => !q.g.input.steering && Math.abs(q.b.r) < 0.12, 4)(t, dt) },
  { titre: 'Lofer', pourquoi: 'Se rapprocher du vent, c’est lofer. Le bateau penche davantage et le vent paraît plus fort. Cette inclinaison s’appelle la gîte : elle est normale, la quille lestée empêche de chavirer.', piece: ['quille', 'Quille', 10], geste: 'Tourne vers la flèche jaune du cadran.', but: 'Rapproche-toi du vent de 20 degrés', bravo: 'Tu viens de lofer. Sens comme il se couche et accélère.', vise: 'barre', focus: 'dial',
    equipage: true, debut: t => { t.m.a = twa(t); if (t.m.a < 65) t.m.a = 65; }, fait: t => clamp((t.m.a - twa(t)) / 20, 0, 1), aide: t => `D’où vient le vent : ${auVent(t)}. Touche ${versVent(t)}.` },
  { titre: 'Abattre', pourquoi: 'S’éloigner du vent, c’est abattre. Le bateau se redresse et tout s’adoucit. Lofer et abattre : avec ces deux mots, tu peux barrer n’importe quel voilier.', geste: 'Tourne à l’opposé de la flèche jaune.', but: 'Éloigne-toi du vent de 35 degrés', bravo: 'Abattu. Le vent est maintenant sur le côté : on est au travers.', vise: 'barre', focus: 'dial',
    equipage: true, debut: t => { t.m.a = twa(t); }, fait: t => clamp((twa(t) - t.m.a) / 35, 0, 1), aide: t => `Tourne ${sousVent(t)}. Touche ${horsVent(t)}.` },
  { titre: 'L’écoute de grand-voile', pourquoi: 'L’équipage te confie la grand-voile. Un seul cordage la règle : son écoute. La laisser filer, c’est choquer : la bôme s’ouvre et la voile se vide.', piece: ['ecouteGV', 'Écoute de grand-voile', 5], geste: 'Garde la touche appuyée, ou tourne la molette vers le bas.', doigt: G + ' vers le haut.', touches: ['↑'], vise: 'gv', but: 'Choque jusqu’à ce que la voile batte', bravo: 'Elle bat, elle faseye : une voile qui bat ne tire plus. C’est ton frein.', focus: 'main',
    debut: t => { t.m.t = 0; }, fait: (t, dt) => Math.max(tenir(q => q.b.mainLuff > 0.5, 0.7)(t, dt), t.b.mainSheet > 0.985 ? 1 : 0), aide: () => 'Continue de choquer : la voile doit claquer.' },
  { titre: 'Border', pourquoi: 'Ramener l’écoute, c’est border. La voile se remplit, le bateau repart. La bonne position : juste assez bordée pour que le bord d’attaque cesse de battre.', piece: ['guindant', 'Guindant', 7], geste: 'Borde doucement jusqu’à la zone jaune de la jauge.', doigt: G + ' vers le bas, jusqu’à la zone jaune.', touches: ['↓'], vise: 'gv', but: 'Trouve le bon réglage et garde-le', bravo: 'Réglage juste : écoute, elle s’est tue, et la vitesse monte.', focus: 'main',
    fait: (t, dt) => tenir(q => q.b.trim('main').score > 0.86, 2.5)(t, dt), aide: t => t.b.trim('main').fix > 0 ? 'Trop bordé : choque un peu (↑).' : 'Borde encore un peu (↓).' },
  { titre: 'Barre et écoute ensemble', pourquoi: 'Quand le cap change, la voile doit suivre : on borde en lofant, on choque en abattant. Une bouée orange t’attend.', geste: 'Mets l’étrave sur la bouée, puis règle la grand-voile.', touches: ['←', '→', '↑', '↓'], but: 'Rejoins la bouée', bravo: 'Belle route ! Tu viens de faire ton premier bord.', focus: 'main',
    debut: t => { const s = Math.sign(t.b.twa || 1), a = wrap(t.b.twd - s * 78 * DEG), d = 150; t.bouee(t.b.x + Math.sin(a) * d, t.b.z - Math.cos(a) * d, 'Bouée'); }, fait: t => t.reach(15), aide: t => t.b.trim('main').score < 0.6 ? (t.b.trim('main').fix > 0 ? 'Choque un peu la grand-voile (↑).' : 'Borde un peu la grand-voile (↓).') : 'Vise la bouée avec l’étrave.' },
  { titre: 'Remonter au vent', pourquoi: 'Aucun voilier n’avance face au vent. Au plus serré, à 45 degrés, on est au près : voiles bordées presque à fond.', piece: ['proue', 'Étrave', 9], geste: 'Lofe vers le vent en bordant la grand-voile.', touches: ['←', '→', '↓'], but: 'Tiens le près, à 45 degrés du vent', bravo: 'Au près, bien calé : tu grimpes au vent.', focus: 'dial',
    debut: t => { t.view.target = null; }, fait: (t, dt) => tenir(q => allure(twa(q)).id === 'pres' && kt(q) > 3, 4)(t, dt), aide: t => twa(t) > 55 ? `Rapproche-toi du vent (${versVent(t)}).` : twa(t) < 38 ? `Trop près : éloigne-toi un peu (${horsVent(t)}).` : 'Borde la grand-voile et laisse prendre de la vitesse.' },
  { titre: 'Virer de bord', pourquoi: 'Pour aller chercher un point au vent, on zigzague. Virer, c’est faire passer l’étrave face au vent. Tout se joue sur l’élan : on y va franchement et on ne s’arrête pas au milieu.', piece: ['genois', 'Génois', 11], geste: 'Garde la barre tournée vers le vent jusqu’à ce que les voiles changent de côté.', but: 'Passe de l’autre côté du vent', bravo: 'Viré ! Le vent souffle maintenant sur l’autre bord.', vise: 'barre', focus: 'dial',
    debut: t => { t.m.s = Math.sign(t.b.twa || 1); t.m.k = t.m.s > 0 ? 1 : -1; }, fait: t => Math.sign(t.b.twa) !== t.m.s && twa(t) > 32 && twa(t) < 150 ? 1 : Math.sign(t.b.twa) === t.m.s ? clamp((50 - twa(t)) / 100, 0, 0.5) : 0.75,
    aide: t => Math.sign(t.b.twa) === t.m.s ? (kt(t) < 1.6 ? 'Plus d’élan ! Éloigne-toi du vent, reprends de la vitesse, puis recommence.' : `Garde la barre ${t.m.k > 0 ? 'à droite (→)' : 'à gauche (←)'} sans la lâcher.`) : 'Continue encore un peu, puis redresse.' },
  { titre: 'Relancer', pourquoi: 'Après un virement, le bateau a perdu de la vitesse. On abat de quelques degrés, on laisse repartir, puis on revient au près.', geste: 'Écarte-toi un peu du vent et règle la grand-voile.', touches: ['←', '→', '↑', '↓'], but: 'Reviens à plus de 4 nœuds', bravo: 'C’est reparti. Deux virements comme ça et tu remontes n’importe où.', focus: 'main',
    fait: (t, dt) => tenir(q => kt(q) > 4, 2)(t, dt), aide: t => twa(t) < 48 ? `Éloigne-toi du vent (${horsVent(t)}).` : t.b.trim('main').fix > 0 ? 'Choque un peu (↑).' : 'Borde un peu (↓).' },
  { titre: 'S’arrêter', pourquoi: 'Un voilier n’a pas de frein. On met l’étrave face au vent et on choque tout : les voiles se vident et il s’arrête. C’est aussi le geste à faire si tu te sens dépassé.', geste: 'Tourne vers le vent et choque la grand-voile en grand.', touches: ['←', '→', '↑'], but: 'Passe sous 1,5 nœud', bravo: 'Arrêté, en sécurité. Tu sais maintenant quoi faire en cas de doute.', focus: 'main',
    debut: t => { t.m.k0 = Math.max(kt(t), 3); }, fait: t => clamp((t.m.k0 - kt(t)) / (t.m.k0 - 1.5), 0, 1), aide: t => twa(t) > 30 ? `Face au vent : tourne ${auVent(t)} (${versVent(t)}).` : 'Reste face au vent, voile choquée.' },
  { titre: 'Repartir', pourquoi: 'Sans vitesse, le safran a très peu de prise. On garde la barre d’un seul côté, l’étrave s’écarte du vent, puis on borde.', geste: 'Barre d’un côté, patience, puis borde.', touches: ['←', '→', '↓'], but: 'Repars à plus de 3 nœuds', bravo: 'Tu sais partir, tourner, virer, t’arrêter et repartir. Le bateau est à toi.', focus: 'main',
    fait: (t, dt) => tenir(q => kt(q) > 3 && twa(q) > 42, 1.5)(t, dt), aide: t => twa(t) < 45 ? 'Garde la barre du même côté, sans changer d’avis.' : t.b.trim('main').fix > 0 ? 'Choque un peu (↑).' : 'Borde la grand-voile (↓).' },
];

export type Phase = 'explique' | 'fais' | 'bravo';
/** Le tuto à bord : explication au ralenti, geste, puis ce qu'il a changé. */
export class Tuto implements Activity {
  readonly lesson = true; view = emptyView(); i = -1; phase: Phase = 'explique'; m: Record<string, number> = {}; done = false; private wait = 0; private stuck = 0; private best = 0; seen = 0;
  constructor(readonly g: Game, private fin: (fini: boolean) => void, private bip: () => void) { this.view.kicker = 'Tuto à bord'; this.view.steps = ETAPES.length; this.b.crewJib = true; this.suivante(); }
  get b() { return this.g.boat; } get etape() { return ETAPES[Math.min(this.i, ETAPES.length - 1)]; }
  bouee(x: number, z: number, label: string) { this.g.float(x, z, 'course'); this.view.target = { x, z, label }; }
  reach(r: number) { const t = this.view.target; if (!t) return 0; const d = Math.hypot(t.x - this.b.x, t.z - this.b.z); this.m.d0 = Math.max(this.m.d0 ?? 0, d); return d < r ? 1 : clamp(1 - d / this.m.d0, 0, 0.95); }
  suivante() {
    if (this.done) return; this.i++; if (this.i >= ETAPES.length) { this.quitter(true); return; }
    this.m = {}; this.phase = 'explique'; this.wait = 0; this.stuck = this.best = 0; const e = this.etape; Object.assign(this.view, { step: this.i, progress: 0, hint: null, urgent: false, focus: null, target: null }); this.b.crewMain = !!e.equipage; this.g.speedUp = 0.12; this.g.spot = e.piece ? { id: e.piece[0], d: e.piece[2] } : null; this.seen++;
  }
  /** L'élève a lu : à lui de jouer. */
  jouer() { if (this.phase !== 'explique') return; this.phase = 'fais'; this.g.speedUp = 1; this.g.spot = null; this.g.hold = this.b.heading; this.wait = 0; this.view.focus = this.etape.focus ?? null; this.etape.debut?.(this); this.seen++; }
  quitter(fini = false) { if (this.done) return; this.done = true; this.g.speedUp = 1; this.g.spot = null; this.fin(fini); }
  end() { this.g.speedUp = 1; this.g.spot = null; }
  update(dt: number) {
    if (this.done) return; const e = this.etape, v = this.view; if (e.equipage) this.b.crewMain = true; if (this.phase === 'explique') return; this.wait += dt;
    if (this.phase === 'bravo') { if (this.wait > 1.4 + e.bravo.length / 26) this.suivante(); return; }
    const p = clamp(e.fait(this, dt), 0, 1); v.progress = p; if (p > this.best + 0.02) { this.best = p; this.stuck = 0; } else this.stuck += dt; v.hint = this.stuck > 6 ? e.aide?.(this) ?? null : null;
    if (p >= 1) { this.phase = 'bravo'; this.wait = 0; v.hint = null; v.focus = null; this.seen++; this.bip(); }
  }
  event(e: BoatEvent) { if (e.type === 'gybe' && e.power > 2.6 && this.phase === 'fais') { this.view.hint = 'La bôme a changé de côté d’un coup : c’est un empannage. Lofe pour t’éloigner du vent arrière.'; this.stuck = 6.1; } }
  action(a: Action) { if (a === 'ok' || a === 'jib') { this.jouer(); return true; } return !['camera', 'pause', 'hud'].includes(a); }
}
