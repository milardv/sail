import { PLACES, ZONES, zoneOf, type ZoneId } from '../zones.ts';

/** Emprise des cartes produites par tools/cartes.py, et largeur montrée autour du lieu choisi, en mètres. */
const CARTES: Record<Exclude<ZoneId, 'large'>, { size: number; lat: number; lon: number; mLon: number; vue: number; villes: [string, number, number][] }> = {
  rade: { size: 22528, lat: 43.26, lon: 5.34, mLon: 81069, vue: 14500, villes: [['Marseille', 43.2925, 5.392], ['Le Frioul', 43.279, 5.296]] },
  aven: { size: 12288, lat: 47.803, lon: -3.758, mLon: 74772, vue: 8200, villes: [['Pont-Aven', 47.8547, -3.7500], ['Névez', 47.8175, -3.7930], ['Moëlan', 47.8130, -3.6900]] },
};
const H = 3 / 4;
/** Au large, la carte recule : la Bretagne à droite, et tout le reste est de l'eau. */
function large(id: string) {
  const fonds = [[0, 262], [14, 236], [30, 216]].map(([a, b], i) => `<path d="M${200 + a} 0C${188 + a * 1.4} 60 ${168 + a} 84 ${182 + a} 122S${b} 196 ${b + 26} 300" fill="none" stroke="#9cc4d6" stroke-width="${1.6 - i * 0.4}"/>`).join('');
  return `<figure class="situer large"><svg viewBox="0 0 400 300" role="img" aria-label="Carte : l’Atlantique à l’ouest de la Bretagne"><rect width="400" height="300" fill="#c3e0ea"/><path d="M200 0C188 60 168 84 182 122S262 196 288 300H400V0z" fill="#dcedf1"/>${fonds}<path d="M400 58L372 70 348 62 322 72 300 78 282 74 276 84 290 90 280 98 292 104 272 112 288 122 312 126 330 138 352 142 366 156 388 160 400 170zM258 82l7-1 1 5-6 1z" fill="#ecdbaa" stroke="#343a3a" stroke-width="1.2" stroke-linejoin="round"/><path d="M400 0H330L352 10 372 22 400 26z" fill="#ecdbaa" stroke="#343a3a" stroke-width="1.2"/><path d="M96 128L258 92" stroke="#9e2070" stroke-width="1.2" stroke-dasharray="9 5 2 5" fill="none"/></svg><i style="left:65%;top:25%">Ouessant</i><i style="left:85%;top:34%">Brest</i><i style="left:44%;top:33%">200 milles</i><button tabindex="-1" data-do="lieu" data-v="${id}" class="ici" style="left:24%;top:42.7%"><span>Pleine mer</span></button><figcaption style="width:${(50 / 200 * 41.5).toFixed(1)}%">50 M</figcaption></figure>`;
}
/** Situe un lieu de départ : carte de sa zone, centrée sur lui, où les autres lieux se choisissent aussi. */
export function situer(id: string, avant: string) {
  const z = zoneOf(id); if (z === 'large') return large(id); const C = CARTES[z], X = (lon: number) => 0.5 + (lon - C.lon) * C.mLon / C.size, Y = (lat: number) => 0.5 - (lat - C.lat) * 111100 / C.size, pc = (v: number) => (v * 100).toFixed(2) + '%';
  const cadre = (id: string) => { const p = PLACES.find(q => q.id === id)!, w = C.vue / C.size / 2, h = w * H, b = (v: number, m: number) => Math.min(1 - m, Math.max(m, v)); return [-(b(X(p.lon), w) - w) * 100, -(b(Y(p.lat), h) - h) * 100].map(v => v.toFixed(2) + '%').join(','); };
  const g = cadre(id).split(',').map(v => parseFloat(v) / 100), bord = (lon: number) => (X(lon) + g[0]) * C.size / C.vue > 0.6; const de = zoneOf(avant) === z ? cadre(avant) : cadre(id), a = cadre(id), km = z === 'rade' ? 2 : 1;
  return `<figure class="situer"><div class="fond" style="width:${pc(C.size / C.vue)};--de:translate(${de});--a:translate(${a})"><img src="${ZONES[z].dir}carte.webp" alt="Carte : ${ZONES[z].carte}" draggable="false">${C.villes.map(v => `<i style="left:${pc(X(v[2]))};top:${pc(Y(v[1]))}">${v[0]}</i>`).join('')}${ZONES[z].places.map(p => `<button tabindex="-1" data-do="lieu" data-v="${p.id}" class="${p.id === id ? 'ici' : ''}${bord(p.lon) ? ' gauche' : ''}" style="left:${pc(X(p.lon))};top:${pc(Y(p.lat))}"><span>${p.name}</span></button>`).join('')}</div><figcaption style="width:${pc(km * 1000 / C.vue)}">${km} km</figcaption></figure>`;
}
