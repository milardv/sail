import { PLACES, ZONES, zoneOf, type ZoneId } from '../zones.ts';

/** Emprise des cartes produites par tools/cartes.py, et largeur montrée autour du lieu choisi, en mètres. */
const CARTES: Record<ZoneId, { size: number; lat: number; lon: number; mLon: number; vue: number; villes: [string, number, number][] }> = {
  rade: { size: 22528, lat: 43.26, lon: 5.34, mLon: 81069, vue: 14500, villes: [['Marseille', 43.2925, 5.392], ['Le Frioul', 43.279, 5.296]] },
  aven: { size: 12288, lat: 47.803, lon: -3.758, mLon: 74772, vue: 8200, villes: [['Pont-Aven', 47.8547, -3.7500], ['Névez', 47.8175, -3.7930], ['Moëlan', 47.8130, -3.6900]] },
};
const H = 3 / 4;
/** Situe un lieu de départ : carte de sa zone, centrée sur lui, où les autres lieux se choisissent aussi. */
export function situer(id: string, avant: string) {
  const z = zoneOf(id), C = CARTES[z], X = (lon: number) => 0.5 + (lon - C.lon) * C.mLon / C.size, Y = (lat: number) => 0.5 - (lat - C.lat) * 111100 / C.size, pc = (v: number) => (v * 100).toFixed(2) + '%';
  const cadre = (id: string) => { const p = PLACES.find(q => q.id === id)!, w = C.vue / C.size / 2, h = w * H, b = (v: number, m: number) => Math.min(1 - m, Math.max(m, v)); return [-(b(X(p.lon), w) - w) * 100, -(b(Y(p.lat), h) - h) * 100].map(v => v.toFixed(2) + '%').join(','); };
  const g = cadre(id).split(',').map(v => parseFloat(v) / 100), bord = (lon: number) => (X(lon) + g[0]) * C.size / C.vue > 0.6; const de = zoneOf(avant) === z ? cadre(avant) : cadre(id), a = cadre(id), km = z === 'rade' ? 2 : 1;
  return `<figure class="situer"><div class="fond" style="width:${pc(C.size / C.vue)};--de:translate(${de});--a:translate(${a})"><img src="${ZONES[z].dir}carte.webp" alt="Carte : ${ZONES[z].carte}" draggable="false">${C.villes.map(v => `<i style="left:${pc(X(v[2]))};top:${pc(Y(v[1]))}">${v[0]}</i>`).join('')}${ZONES[z].places.map(p => `<button tabindex="-1" data-do="lieu" data-v="${p.id}" class="${p.id === id ? 'ici' : ''}${bord(p.lon) ? ' gauche' : ''}" style="left:${pc(X(p.lon))};top:${pc(Y(p.lat))}"><span>${p.name}</span></button>`).join('')}</div><figcaption style="width:${pc(km * 1000 / C.vue)}">${km} km</figcaption></figure>`;
}
