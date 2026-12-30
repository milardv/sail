import { clamp, lerp, smooth } from './math.ts';

export type ShipId = 'optimist' | 'laser' | 'hobie' | 'sloop' | 'cotre' | 'class40' | 'imoca' | 'goelette' | 'trimaran';
type Table = readonly (readonly [number, number])[];
/** Carène en formule, la même pour l'eau, le sillage, les embruns et le modèle. Repère du modèle : z vers l'arrière. */
export interface Hull {
  /** z de l'étrave et longueur du bordé */ bow: number; len: number; /** demi-largeur à la flottaison et creux sous l'eau */ half: number; depth: number;
  /** galbe : exposants de la courbe, pincement du tableau et couple où il commence */ p: number; pw: number; nar: number; nar0: number;
  /** franc-bord devant et derrière, évasement, élancement de l'étrave */ fb0: number; fb1: number; flare: number; rake: number;
  /** inclinaison du tableau : positif, le pont est plus court que la flottaison */ tail: number; /** écart entre l'axe et chaque coque (catamaran) */ off: number; /** trimaran : une coque au milieu, et les flotteurs relevés d'autant */ tri?: number; /** largeur minimale de l'étrave : 0 pointue, 1 carrée */ blunt: number;
  /** quille : haut, bas, puis bords avant et arrière en haut et en bas ; safran : haut, bas, avant, arrière */ keel: readonly number[]; rud: readonly number[];
}
export interface Ship {
  id: ShipId; name: string; type: string; note: string; level: string; crew: number;
  loa: number; lwl: number; beam: number; draft: number; mass: number;
  main: number; jib: number; spi: number; mastHeight: number; boom: number;
  xMain: number; xJib: number; zMain: number; zJib: number; xKeel: number; zKeel: number; xRudder: number;
  /** surfaces équivalentes : plan anti-dérive, envergure au carré, safran, eau mouillée, fardage */ keelA: number; span2: number; rudA: number; wet: number; windage: number;
  /** dérive, en degrés, où le plan décroche : une quille longue tient plus loin */ stall: number;
  /** couple de rappel de l'équipage, N·m */ hike: number; gz: Table; rr: Table;
  /** gîte à ne pas dépasser, en degrés */ heelOK: number; reefs: 0 | 2; engine: boolean; foil: number; /** le bateau peut se retourner, l'équipage le redresse */ capsize: boolean;
  /** meilleurs angles au vent pour gagner au près et au portant, en degrés */ up: number; down: number;
  /** vitesse habituelle rapportée au croiseur de 9,6 m, pour les chronos */ pace: number; jibName: string; spiName: string;
  hull: Hull;
  /** place du barreur (demi-largeur, hauteur, z), vue du mât, vue de l'étrave ; recul et hauteur de la poursuite */ eye: readonly number[]; top: readonly number[]; fore: readonly number[]; far: number; aim: number;
}
const GZ0: Table = [[0, 0], [10, .235], [20, .455], [30, .63], [40, .74], [50, .79], [60, .78], [75, .68], [90, .5], [110, .2], [125, 0], [150, -.25], [180, 0]];
/** Résistance résiduaire rapportée au poids, selon le nombre de Froude : carène à déplacement, carène qui déjauge, coque fine. */
const RR0: Table = [[0, 0], [.15, .0002], [.25, .0008], [.3, .0018], [.35, .0044], [.4, .0125], [.45, .035], [.5, .068], [.6, .112], [.8, .16], [1.1, .22]];
const RRP: Table = [[0, 0], [.15, .0003], [.25, .0012], [.3, .0028], [.35, .007], [.4, .017], [.45, .033], [.5, .048], [.6, .064], [.8, .078], [1.1, .1], [1.6, .14], [2.4, .2]];
const RRF: Table = [[0, 0], [.2, .0008], [.3, .003], [.4, .011], [.5, .021], [.6, .027], [.8, .034], [1.1, .046], [1.5, .068], [2.2, .11]];
/** Coques très fines, longueur sur largeur de dix-huit : presque pas de bosse à franchir. */
const RRT: Table = [[0, 0], [.2, .0005], [.3, .0016], [.4, .0045], [.5, .008], [.6, .011], [.8, .016], [1.1, .024], [1.5, .036], [2.2, .06]];
const DINGHY: Table = [[0, 0], [8, .085], [16, .145], [28, .175], [42, .13], [56, .05], [66, -.02], [90, -.16], [130, -.24], [180, -.1]];
const SPORT: Table = [[0, 0], [8, .5], [16, .92], [26, 1.22], [40, 1.36], [55, 1.28], [75, .92], [100, .4], [122, 0], [150, -.3], [180, 0]];

export const SHIPS: Record<ShipId, Ship> = {
  optimist: {
    id: 'optimist', name: 'Optimist', type: 'Dériveur d’école', note: 'Une coque, une voile, une écoute. Il réagit à tout : le meilleur professeur de vent.', level: 'Pour débuter', crew: 1,
    loa: 2.36, lwl: 2.18, beam: 1.13, draft: 0.78, mass: 82, main: 3.5, jib: 0, spi: 0, mastHeight: 2.95, boom: 2.0,
    xMain: 0.02, xJib: 0.9, zMain: 1.32, zJib: 1.2, xKeel: -0.05, zKeel: -0.42, xRudder: -1.15, keelA: 0.24, span2: 0.36, rudA: 0.075, wet: 3.1, windage: 0.45,
    stall: 17, hike: 300, gz: DINGHY, rr: RRP, heelOK: 14, reefs: 0, engine: false, foil: 0, capsize: true, up: 47, down: 165, pace: 0.55, jibName: '', spiName: '',
    hull: { bow: -1.18, len: 2.3, half: 0.50, depth: 0.12, p: 0.5, pw: 0.5, nar: 0.16, nar0: 0.55, fb0: 0.34, fb1: 0.27, flare: 0.06, rake: 0.16, tail: -0.02, off: 0, blunt: 0.5, keel: [-0.05, -0.80, -0.02, 0.27, -0.02, 0.27], rud: [0.05, -0.52, 1.14, 1.36] },
    eye: [0.34, 0.98, 0.42], top: [0.3, 3.6, 0.9], fore: [0.1, 0.75, -0.8], far: 0.36, aim: 0.75,
  },
  laser: {
    id: 'laser', name: 'Laser', type: 'Dériveur solitaire', note: 'Léger et nerveux. C’est ton poids en rappel qui le tient droit ; trop de toile, et tu passes à l’eau.', level: 'Sportif', crew: 1,
    loa: 4.23, lwl: 3.81, beam: 1.37, draft: 0.8, mass: 142, main: 7.06, jib: 0, spi: 0, mastHeight: 5.9, boom: 2.74,
    xMain: 0.0, xJib: 1.5, zMain: 2.35, zJib: 2.0, xKeel: -0.1, zKeel: -0.42, xRudder: -2.0, keelA: 0.31, span2: 0.5, rudA: 0.115, wet: 3.0, windage: 0.6,
    stall: 17, hike: 830, gz: DINGHY, rr: RRP, heelOK: 14, reefs: 0, engine: false, foil: 0, capsize: true, up: 45, down: 162, pace: 0.82, jibName: '', spiName: '',
    hull: { bow: -2.11, len: 4.1, half: 0.60, depth: 0.13, p: 0.68, pw: 0.85, nar: 0.18, nar0: 0.55, fb0: 0.34, fb1: 0.2, flare: 0.08, rake: 0.22, tail: 0.02, off: 0, blunt: 0, keel: [-0.05, -0.82, -0.12, 0.26, -0.02, 0.22], rud: [0.08, -0.62, 1.98, 2.24] },
    eye: [0.62, 0.95, 0.75], top: [0.4, 6.6, 1.6], fore: [0.15, 0.8, -1.5], far: 0.5, aim: 1.4,
  },
  hobie: {
    id: 'hobie', name: 'Hobie Cat 16', type: 'Catamaran de plage', note: 'Deux coques et un trampoline. Dans la risée, la coque au vent décolle : choque pour la reposer.', level: 'Sensations', crew: 2,
    loa: 5.05, lwl: 4.8, beam: 2.41, draft: 0.45, mass: 292, main: 13.8, jib: 5.1, spi: 0, mastHeight: 8.0, boom: 2.35,
    xMain: -0.5, xJib: 1.25, zMain: 3.7, zJib: 2.5, xKeel: -0.12, zKeel: -0.2, xRudder: -2.4, keelA: 0.8, span2: 0.62, rudA: 0.22, wet: 4.7, windage: 1.3,
    stall: 17, hike: 1450, gz: [[0, 0], [3, .55], [6, .9], [10, .97], [20, .9], [35, .72], [50, .45], [65, .12], [72, -.02], [90, -.38], [130, -.8], [180, -.9]], rr: RRF, heelOK: 12, reefs: 0, engine: false, foil: 0, capsize: true, up: 48, down: 140, pace: 1.35, jibName: 'Foc', spiName: '',
    hull: { bow: -2.5, len: 4.9, half: 0.155, depth: 0.27, p: 0.6, pw: 0.7, nar: 0.55, nar0: 0.55, fb0: 0.42, fb1: 0.3, flare: 0.03, rake: 0.2, tail: 0.12, off: 0.98, blunt: 0, keel: [0, 0, 0, 0, 0, 0], rud: [0.1, -0.6, 2.28, 2.5] },
    eye: [0.62, 1.5, 1.15], top: [0.5, 8.8, 1.8], fore: [0.2, 1.1, -0.9], far: 0.62, aim: 1.9,
  },
  sloop: {
    id: 'sloop', name: 'Grand Largue', type: 'Croiseur de 9,6 m', note: 'Le bateau de l’école. Deux voiles, des ris, un moteur : il pardonne presque tout.', level: 'Polyvalent', crew: 2,
    loa: 9.6, lwl: 8.5, beam: 3.2, draft: 1.9, mass: 3700, main: 27, jib: 29, spi: 0, mastHeight: 12.4, boom: 3.75,
    xMain: -0.95, xJib: 2.0, zMain: 5.5, zJib: 4.7, xKeel: 0.3, zKeel: -0.95, xRudder: -3.9, keelA: 2.05, span2: 2.9, rudA: 0.5, wet: 21.5, windage: 5.2,
    stall: 17, hike: 0, gz: GZ0, rr: RR0, heelOK: 24, reefs: 2, engine: true, foil: 0, capsize: false, up: 45, down: 152, pace: 1, jibName: 'Génois', spiName: '',
    hull: { bow: -4.75, len: 9.3, half: 1.56, depth: 0.52, p: 0.72, pw: 0.92, nar: 0.30, nar0: 0.62, fb0: 1.34, fb1: 1.02, flare: 0.075, rake: 0.28, tail: 0.34, off: 0, blunt: 0, keel: [-0.36, -1.97, -0.75, 1.0, -0.25, 0.9], rud: [-0.10, -1.5, 3.84, 4.34] },
    eye: [0.93, 1.72, 3.05], top: [0.75, 14.7, 1.9], fore: [0.5, 2.05, -3.5], far: 1, aim: 2.6,
  },
  cotre: {
    id: 'cotre', name: 'Cotre breton', type: 'Vieux gréement, 13 m', note: 'Voile aurique, bout-dehors et dix-sept tonnes d’élan. Il vire lentement et file droit : prévois large.', level: 'Tradition', crew: 3,
    loa: 13.2, lwl: 11.8, beam: 3.9, draft: 1.95, mass: 17000, main: 70, jib: 46, spi: 0, mastHeight: 15.4, boom: 7.0,
    xMain: -1.3, xJib: 4.6, zMain: 6.1, zJib: 5.2, xKeel: 0.72, zKeel: -0.95, xRudder: -5.6, keelA: 4.6, span2: 3.0, rudA: 1.15, wet: 45, windage: 15,
    stall: 26, hike: 0, gz: [[0, 0], [10, .2], [20, .39], [30, .55], [40, .66], [55, .7], [75, .56], [95, .28], [115, 0], [150, -.25], [180, 0]], rr: RR0, heelOK: 20, reefs: 2, engine: true, foil: 0, capsize: false, up: 51, down: 155, pace: 0.95, jibName: 'Focs', spiName: '',
    hull: { bow: -6.5, len: 12.9, half: 1.86, depth: 0.95, p: 0.56, pw: 0.85, nar: 0.46, nar0: 0.55, fb0: 1.75, fb1: 1.15, flare: 0.12, rake: 0.18, tail: -0.75, off: 0, blunt: 0, keel: [-0.6, -1.95, -3.6, 5.0, -1.6, 5.0], rud: [-0.1, -1.9, 5.0, 5.75] },
    eye: [1.0, 2.35, 4.7], top: [0.9, 17.4, 2.6], fore: [0.7, 2.75, -4.7], far: 1.4, aim: 3.9,
  },
  class40: {
    id: 'class40', name: 'Class40', type: 'Course au large, 12,2 m', note: 'Large, puissant, deux safrans. Au portant, envoie le spi et il part au planning.', level: 'Régatier', crew: 2,
    loa: 12.19, lwl: 11.9, beam: 4.5, draft: 3.0, mass: 4700, main: 74, jib: 45, spi: 165, mastHeight: 18.6, boom: 5.6,
    xMain: -1.75, xJib: 2.9, zMain: 8.3, zJib: 6.6, xKeel: -0.28, zKeel: -1.5, xRudder: -5.3, keelA: 2.7, span2: 6.6, rudA: 0.72, wet: 27, windage: 7.5,
    stall: 17, hike: 0, gz: SPORT, rr: RRP, heelOK: 20, reefs: 2, engine: true, foil: 0, capsize: false, up: 45, down: 142, pace: 1.45, jibName: 'Solent', spiName: 'Spi',
    hull: { bow: -6.05, len: 12.0, half: 2.02, depth: 0.36, p: 0.62, pw: 0.7, nar: 0.04, nar0: 0.6, fb0: 1.35, fb1: 1.05, flare: 0.16, rake: 0.05, tail: 0.12, off: 0, blunt: 0, keel: [-0.3, -3.0, -0.35, 0.55, -0.25, 0.4], rud: [0.1, -1.5, 5.3, 5.75] },
    eye: [1.35, 2.35, 3.9], top: [0.9, 21, 3.0], fore: [0.8, 2.3, -4.6], far: 1.35, aim: 3.6,
  },
  imoca: {
    id: 'imoca', name: 'IMOCA à foils', type: 'Tour du monde, 18 m', note: 'Le bateau du Vendée Globe. Au-delà de treize nœuds, le foil soulève la coque et tout s’accélère.', level: 'Extrême', crew: 1,
    loa: 18.28, lwl: 17.9, beam: 5.7, draft: 4.5, mass: 8600, main: 165, jib: 105, spi: 290, mastHeight: 28.2, boom: 7.6,
    xMain: -2.6, xJib: 4.3, zMain: 11.8, zJib: 9.2, xKeel: -0.35, zKeel: -1.7, xRudder: -8.1, keelA: 4.0, span2: 13, rudA: 0.95, wet: 47, windage: 11,
    stall: 17, hike: 0, gz: [[0, 0], [6, .75], [12, 1.45], [20, 2.05], [30, 2.4], [45, 2.45], [65, 2.0], [85, 1.2], [110, .3], [122, 0], [150, -.4], [180, 0]], rr: RRP, heelOK: 20, reefs: 2, engine: true, foil: 1, capsize: false, up: 45, down: 143, pace: 2, jibName: 'Foc', spiName: 'Gennaker',
    hull: { bow: -9.1, len: 18.1, half: 2.45, depth: 0.42, p: 0.6, pw: 0.72, nar: 0.05, nar0: 0.6, fb0: 1.75, fb1: 1.25, flare: 0.32, rake: -0.12, tail: 0.15, off: 0, blunt: 0, keel: [-0.35, -4.5, -0.2, 0.5, -0.15, 0.45], rud: [0.2, -1.7, 8.1, 8.6] },
    eye: [2.0, 3.5, 5.0], top: [1.2, 31, 4.5], fore: [1.0, 2.9, -7.0], far: 2, aim: 5.4,
  },
  goelette: {
    id: 'goelette', name: 'Goélette', type: 'Deux-mâts de 32 m', note: 'Cent quarante tonnes, deux mâts, cinq voiles. Anticipe chaque manœuvre d’une longueur, puis d’une autre.', level: 'Majestueux', crew: 4,
    loa: 32, lwl: 26, beam: 7.0, draft: 3.4, mass: 140000, main: 330, jib: 165, spi: 0, mastHeight: 30.5, boom: 13.5,
    xMain: -3.4, xJib: 10.2, zMain: 11.6, zJib: 10.2, xKeel: 0.6, zKeel: -1.7, xRudder: -12.4, keelA: 34, span2: 9.6, rudA: 4.2, wet: 200, windage: 60,
    stall: 32, hike: 0, gz: [[0, 0], [10, .22], [20, .43], [30, .6], [40, .7], [55, .72], [75, .55], [95, .28], [115, 0], [150, -.25], [180, 0]], rr: RR0, heelOK: 18, reefs: 2, engine: true, foil: 0, capsize: false, up: 50, down: 152, pace: 1.3, jibName: 'Focs', spiName: '',
    hull: { bow: -15.2, len: 30.2, half: 3.35, depth: 1.75, p: 0.62, pw: 0.88, nar: 0.52, nar0: 0.55, fb0: 3.1, fb1: 2.0, flare: 0.2, rake: 1.1, tail: -2.4, off: 0, blunt: 0, keel: [-1.2, -3.4, -8.5, 11.4, -5.5, 11.2], rud: [-0.2, -3.3, 11.4, 12.9] },
    eye: [1.5, 4.1, 11.3], top: [1.5, 34, 6], fore: [1.2, 4.9, -11.5], far: 3, aim: 8,
  },
  trimaran: {
    id: 'trimaran', name: 'Maxi-trimaran', type: 'Record de l’océan, 32 m', note: 'Trois coques, vingt-trois mètres de large, cinq cents mètres carrés de toile. Le flotteur au vent quitte l’eau, puis tout le bateau se lève : il va deux fois plus vite que le vent.', level: 'Hors normes', crew: 4,
    loa: 32, lwl: 31.2, beam: 23, draft: 4.5, mass: 15500, main: 325, jib: 185, spi: 430, mastHeight: 36.6, boom: 12,
    xMain: -3.4, xJib: 6.6, zMain: 15.5, zJib: 11.8, xKeel: -0.35, zKeel: -1.9, xRudder: -14.6, keelA: 7.0, span2: 24, rudA: 2.2, wet: 40, windage: 17,
    stall: 17, hike: 0, gz: [[0, 0], [1.5, 2.6], [4, 6.2], [7, 8.8], [11, 9.6], [18, 9.4], [30, 8], [50, 5.4], [75, 2.4], [100, .8], [122, 0], [150, -.4], [180, 0]], rr: RRT, heelOK: 9, reefs: 2, engine: true, foil: 1, capsize: false, up: 48, down: 128, pace: 2.8, jibName: 'Trinquette', spiName: 'Gennaker',
    hull: { bow: -16, len: 31.7, half: 0.86, depth: 0.78, p: 0.56, pw: 0.72, nar: 0.34, nar0: 0.6, fb0: 2.35, fb1: 1.8, flare: 0.34, rake: -0.5, tail: 0.35, off: 10.6, tri: 0.55, blunt: 0, keel: [0, 0, 0, 0, 0, 0], rud: [0.2, -2.3, 14.5, 15.1] },
    eye: [0.95, 4.0, 8.3], top: [1.5, 39.5, 6.5], fore: [1.0, 3.9, -11.5], far: 3.1, aim: 8.6,
  },
};
export const SHIP_LIST = Object.values(SHIPS);
/** Le bateau de la partie en cours : la carène de l'eau, des embruns et des modèles. */
export const cur = { ship: SHIPS.sloop };

/** Demi-largeur à la flottaison, s de l'étrave (0) au tableau (1). */
export const halfAt = (h: Hull, s: number) => { s = clamp(s, 0, 1); return h.half * Math.max(Math.pow(Math.sin(Math.PI / 2 * Math.pow(s, h.p)), h.pw), h.blunt * (1 - s)) * (1 - h.nar * smooth(h.nar0, 1, s)); };
export const freeboard = (h: Hull, s: number) => lerp(h.fb0, h.fb1, smooth(0, 0.8, s));

export const metres = (v: number) => `${v.toFixed(2).replace('.', ',').replace(/0$/, '')} m`;
/** Temps à battre d'un parcours, à la mesure du bateau. */
export const goldFor = (gold: number, s: Ship) => Math.round(gold / s.pace / 10) * 10;
/** Clé d'enregistrement d'un parcours : un chrono par bateau, sans perdre ceux du croiseur. */
export const passageKey = (id: string, ship: ShipId) => ship === 'sloop' ? id : `${id}@${ship}`;
