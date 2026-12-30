
export type ZoneId = 'rade' | 'aven' | 'large';
export interface Place { id: string; zone: ZoneId; name: string; note: string; lat: number; lon: number; /** allure de départ, en degrés */ twa?: number; /** cap de départ imposé, pour les passages étroits */ cap?: number; /** plus grand tirant d'eau conseillé, en mètres */ deep?: number }
/** Une zone de navigation : ses données, son soleil, son eau et les textes qui la nomment. */
export interface Zone {
  /** titre dans la liste des lieux, et comment on dit « en ce moment » ici */ pays: string; ici: string; /** place sur la carte isobarique */ iso: [number, number, string];
  id: ZoneId; dir: string; name: string; short: string; carte: string; facades: string; lat: number; /** midi solaire, heure légale d'été */ noon: number; live: { lat: number; lon: number; name: string; de: string };
  /** eau : absorption par mètre, couleur du large, couleur du fond clair ; `ria` : bande nord-sud (z monde) où l'eau devient verte et chargée */
  water: { K: [number, number, number]; deep: [number, number, number]; bed: [number, number, number]; ria: [number, number] }; /** roche des pentes, de l'ombre à la lumière */ rock: [[number, number, number], [number, number, number]]; places: Place[]; /** mouillages : centre, rayon, nombre de bateaux */ moored: [number, number, number, number][];
}
const at = (zone: ZoneId) => (id: string, name: string, note: string, lat: number, lon: number, o: Partial<Place> = {}): Place => ({ id, zone, name, note, lat, lon, ...o }), R = at('rade'), A = at('aven'), L = at('large');

export const ZONES: Record<ZoneId, Zone> = {
  rade: {
    id: 'rade', pays: 'Marseille', ici: 'à Marseille', iso: [250, 180, 'Marseille'], dir: 'data/', name: 'Marseille', short: 'Marseille', carte: 'Rade de Marseille', facades: 'Façades de Marseille', lat: 43.26, noon: 13.65, live: { lat: 43.27, lon: 5.30, name: 'Marseille, maintenant', de: 'la rade de Marseille' },
    water: { K: [0.36, 0.062, 0.040], deep: [0.0045, 0.034, 0.062], bed: [0.50, 0.46, 0.34], ria: [-1e6, -1e6 + 1] }, rock: [[0.33, 0.29, 0.235], [0.62, 0.575, 0.50]],
    places: [R('if', 'Château d’If', 'Entre la ville et le Frioul', 43.2745, 5.3285), R('vieuxport', 'Sortie du Vieux-Port', 'Devant le fort Saint-Jean et la Major', 43.2955, 5.3485), R('sud', 'Rade Sud', 'Plan d’eau du Prado, idéal pour apprendre', 43.2530, 5.3420),
      R('calanques', 'Calanques', 'Falaises de Sormiou et de Morgiou', 43.2020, 5.4180), R('riou', 'Archipel de Riou', 'Îles sauvages, courants d’air', 43.1960, 5.3700), R('planier', 'Phare de Planier', 'Le large, à huit milles', 43.2060, 5.2450), R('estaque', 'L’Estaque', 'Rade Nord, abritée du mistral', 43.3440, 5.2950)], moored: [],
  },
  aven: {
    id: 'aven', pays: 'Bretagne, Névez et l’Aven', ici: 'à Port Manec’h', iso: [109, 129, 'Névez'], dir: 'data/aven/', name: 'Névez et l’Aven', short: 'l’Aven', carte: 'De Raguenez à Pont-Aven', facades: 'Hameaux de Névez', lat: 47.80, noon: 14.25, live: { lat: 47.80, lon: -3.74, name: 'Port Manec’h, maintenant', de: 'Port Manec’h' },
    water: { K: [0.42, 0.105, 0.098], deep: [0.0050, 0.034, 0.043], bed: [0.52, 0.47, 0.35], ria: [-60, -1500] }, rock: [[0.17, 0.16, 0.145], [0.46, 0.43, 0.385]],
    places: [A('manech', 'Port Manec’h', 'Le phare, la plage et l’entrée de l’Aven', 47.7985, -3.7336, { cap: 335 }), A('kerdruc', 'Kerdruc', 'Dans la ria, entre les bois et les bateaux au mouillage', 47.8160, -3.7447, { cap: 352, deep: 2.5 }), A('rospico', 'Anse de Rospico', 'Une crique de sable au milieu des rochers', 47.7885, -3.7646, { cap: 335 }), A('raguenez', 'Île Raguénez', 'L’île accessible à pied à marée basse', 47.7800, -3.7850, { cap: 300 }),
      A('tahiti', 'Plage de Tahiti', 'Sable blanc et eau claire, à l’ouest de Raguenez', 47.7880, -3.8060, { cap: 320 }), A('henant', 'Le Hénant', 'Le coude de l’Aven, vasières et hérons', 47.8309, -3.7517, { cap: 345, deep: 2.5 }), A('belon', 'Entrée du Bélon', 'La ria voisine, pays des huîtres', 47.8045, -3.7250, { cap: 40 })],
    moored: [[47.8033, -3.7388, 150, 16], [47.8152, -3.7438, 150, 10], [47.8195, -3.7452, 230, 26], [47.8228, -3.7440, 170, 14], [47.8135, -3.7075, 260, 22], [47.8478, -3.7490, 170, 9]],
  },
  // aucun fichier : de l'eau jusqu'à l'horizon, trois mille mètres de fond
  large: {
    id: 'large', pays: 'Atlantique, pleine mer', ici: 'au large', iso: [26, 139, 'Au large'], dir: '', name: 'Pleine mer', short: 'le large', carte: 'Atlantique', facades: 'Houle du large', lat: 47.20, noon: 14.67, live: { lat: 47.20, lon: -10.0, name: 'Pleine mer, maintenant', de: 'l’Atlantique, à deux cents milles d’Ouessant' },
    water: { K: [0.38, 0.070, 0.036], deep: [0.0036, 0.026, 0.056], bed: [0.1, 0.1, 0.1], ria: [-1e6, -1e6 + 1] }, rock: [[0.2, 0.2, 0.2], [0.4, 0.4, 0.4]],
    places: [L('large', 'Pleine mer', 'À deux cents milles d’Ouessant, la houle pour seul relief', 47.20, -10.0, { twa: 118 })], moored: [],
  },
};
export const PLACES: Place[] = [...ZONES.rade.places, ...ZONES.aven.places, ...ZONES.large.places];
export const zoneOf = (id: string): ZoneId => PLACES.find(p => p.id === id)?.zone ?? 'rade';
