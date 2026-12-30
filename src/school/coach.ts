import type { Boat } from '../sim/boat.ts';
import { clamp, DEG, KT, wrap } from '../sim/math.ts';

export interface Tip { id: string; text: string; urgent?: boolean; term?: string }
/** Le conseil le plus utile du moment, ou rien quand tout va bien. */
export function coach(b: Boat, gust: number, keyMain = '↓', keyEase = '↑'): Tip | null {
  const twa = Math.abs(b.twa) / DEG, heel = Math.abs(b.heel) / DEG, side = b.twa >= 0 ? 'bâbord' : 'tribord', m = b.trim('main');
  if (b.anchor) return null;
  if (b.grounded) return { id: 'talon', text: `Tu as touché le fond. ${b.spec.engine ? 'Moteur' : 'Pagaie (N)'}, et tourne vers l’eau profonde.`, urgent: true };
  if (b.depth < b.spec.draft + b.margin && b.sog > 0.8) return { id: 'fond', text: `Attention, ${b.depth.toFixed(1).replace('.', ',')} m d’eau seulement et ${b.spec.draft.toFixed(2).replace('.', ',')} m de tirant d’eau. ${b.margin < 1 ? 'Reviens au milieu du chenal.' : 'Éloigne-toi de la côte.'}`, urgent: true };
  if (b.capsized) return { id: 'chavire', text: 'Chaviré. Laisse la voile choquée, l’équipage redresse le bateau.', urgent: true };
  if (twa < 34 && b.sog / KT < 1.4) return { id: 'fers', text: `Tu es face au vent, sans vitesse. Barre à fond vers ${side} et tiens bon : l’équipage met ${b.spec.jib ? 'le foc' : 'la voile'} à contre pour écarter l’étrave.`, urgent: true, term: 'manquer' };
  if (twa > 168 && Math.sign(b.boom) === Math.sign(b.twa) && b.mainSheet > 0.4) return { id: 'fausse', text: 'Risque d’empannage sauvage : lofe un peu, tout de suite.', urgent: true, term: 'empanner' };
  if (b.spi > 0.5 && Math.abs(b.awa) / DEG < 68) return { id: 'spi', text: `Le ${b.spec.spiName.toLowerCase()} ne porte plus si près du vent : abats, ou affale-le (Y).`, urgent: heel > 25 };
  if (b.spec.capsize && heel > b.spec.heelOK * 1.7) return { id: 'gite', text: `Tu vas chavirer : choque en grand (${keyEase}) ou lofe !`, urgent: true, term: 'gite' };
  if (b.spec.spi && !b.wantSpi && twa > 115 && b.tws / KT < 20) return { id: 'envoi', text: `Tu es au portant : envoie le ${b.spec.spiName.toLowerCase()} (Y).` };
  if (heel > 33) return { id: 'gite', text: `Trop de gîte : choque la grand-voile (${keyEase}).${b.spec.reefs && b.reef < 2 ? ' Si ça dure, prends un ris (R).' : ''}`, urgent: true, term: 'gite' };
  if (twa < 38 && b.sog / KT > 1.4) return { id: 'haut', text: `Trop près du vent, tu ralentis. Abats un peu vers ${side}.`, term: 'abattre' };
  if (heel > b.spec.heelOK + 2) return { id: 'gite2', text: 'Le bateau couche et le safran décroche. Choque un peu, ou lofe dans la risée.', term: 'gite' };
  if (b.mainLuff > 0.55) return { id: 'faseye', text: `La grand-voile faseye : borde (${keyMain}) jusqu’à ce qu’elle s’arrête de battre.`, term: 'faseyer' };
  if (m.fix > 0 && m.score < 0.62) return { id: 'borde', text: `Grand-voile trop bordée : l’air décroche. Choque (${keyEase}) jusqu’à la limite du faseyement.`, term: 'choquer' };
  if (m.fix < 0 && m.score < 0.62) return { id: 'choque', text: `Grand-voile trop ouverte : borde (${keyMain}).`, term: 'border' };
  if (!b.crewJib && b.jibBacked) return { id: 'contre', text: 'Génois à contre : il est bordé du mauvais côté. Fais-le passer (Espace).', term: 'cape' };
  if (b.spec.jib && !b.crewJib && b.furl < 0.9) { const j = b.trim('jib'); if (j.score < 0.55) return { id: 'genois', text: j.fix > 0 ? 'Voile d’avant trop bordée : le penon sous le vent s’agite. Choque-la (E).' : 'Voile d’avant trop ouverte : le penon au vent s’agite. Borde-la (A).', term: 'penon' }; }
  if (b.furl >= 0.8 && Math.abs(b.twa) / DEG < 80 && b.sog / KT < 3.5) return { id: 'roule', text: 'Génois roulé, le bateau ne remonte plus au vent. Déroules-en un peu (G).', term: 'enrouleur' };
  if (b.spec.reefs && b.reef === 0 && b.tws / KT > 21) return { id: 'ris', text: 'Le vent monte. Un ris te rendra plus rapide et plus tranquille (R).', term: 'ris' };
  if (b.reef > 0 && b.tws / KT < 11 && gust < 0.3) return { id: 'large', text: 'Le vent est tombé : largue un ris (T).', term: 'ris' };
  return null;
}

/** Cap à suivre pour rejoindre un point, bords compris. `mem.tack` garde l'amure en cours. */
export function sailTo(b: Boat, x: number, z: number, mem: { tack: number }, up = b.spec.up, down = b.spec.down) {
  const br = Math.atan2(x - b.x, -(z - b.z)), off = wrap(br - b.twd) / DEG, d = Math.hypot(x - b.x, z - b.z), near = clamp(d / 260, 0, 1); if (!mem.tack) mem.tack = b.tack;
  if (Math.abs(off) < up - 2) { const trig = up - 3 + (1 - near) * 2 - 14 * near; if (mem.tack > 0 && off > trig) mem.tack = -1; else if (mem.tack < 0 && off < -trig) mem.tack = 1; return wrap(b.twd - mem.tack * up * DEG); }
  const od = wrap(br - b.twd - Math.PI) / DEG, lim = 180 - down; if (Math.abs(od) < lim - 2) { const trig = (lim - 2) * (1 - 0.35 * near); if (mem.tack > 0 && od < -trig) mem.tack = -1; else if (mem.tack < 0 && od > trig) mem.tack = 1; return wrap(b.twd - mem.tack * down * DEG); }
  mem.tack = off < 0 ? 1 : -1; return br;
}
