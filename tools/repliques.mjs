import { ETAPES } from '../src/school/tuto.ts';
import { LESSONS } from '../src/school/lessons.ts';
import { spoken, touchLine } from '../src/school/voice.ts';
import { coach } from '../src/school/coach.ts';
import { DEG, KT } from '../src/sim/math.ts';

const lines = new Set();
const add = line => { if (line) lines.add(spoken(line)); };
for (const e of ETAPES) {
  add(e.titre + (e.titre.endsWith('?') ? ' ' : '. ') + e.pourquoi);
  add(e.geste); add(e.doigt); add(e.bravo);
}
// Exercices de barre, réglage, alertes et manœuvres, sur les deux amures.
for (const opts of [
  {grounded:true}, {grounded:true, engine:true}, {capsized:true}, {twa:172,boom:1},
  {heel:40, capsize:true}, {heel:40}, {heel:40, reefs:true}, {heel:26},
  {mainLuff:1}, {fix:1}, {fix:-1}, {jibBacked:true}, {jib:1, jibFix:1}, {jib:1,jibFix:-1},
  {furl:1, twa:55, sog:2}, {reefs:1,tws:23}, {reef:1,tws:10},
  ...[-1,1].flatMap(s=>[{twa:s*12,sog:0},{twa:s*12,sog:0,jib:1},{twa:s*36}]),
  ...['Spi','Gennaker'].flatMap(spiName=>[{spiName,spi:1},{spiName,twa:130}])
]) {
  const b = {spec:{heelOK:20, draft:1,spi:!!opts.spiName,...opts},depth:40, margin:1,mainSheet:0.6,
    reef:0, furl:0, ...opts, sog:(opts.sog??5)*KT,tws:(opts.tws??14)*KT,twa:(opts.twa??80)*DEG,
    heel:(opts.heel??0)*DEG,awa:0,trim:s=>({fix:s==='main'?opts.fix:opts.jibFix, score:0.4})};
  add(coach(b,0)?.text);
}
for (const l of LESSONS) for (const s of l.steps) add(s.say);
// Inclure les variantes tactiles et les conseils déclenchés par les erreurs courantes.
for (const l of LESSONS) for (const s of l.steps) add(touchLine(s.say));
for (const angle of [-145, -45, 28, 48, 73, 125, 172]) {
  const side = Math.sign(angle);
  const b = { x:0, z:0, twa:angle*DEG, twd:0, sog:angle>0?4*KT:0, heel:angle*DEG/2,
    mainSheet:side>0?0.7:0.1, jibBacked:side>0, depth:angle, furl:side>0?1:0, trim:()=>({fix:side}) };
  const ctx = { b, mem:{side,x:350,z:0}, m:{s:side,k:side}, view:{target:{x:12,z:0}},
    g:{input:{key:k=>k==='KeyQ'?'A':k.slice(3)},rivals:[{boat:{x:20,z:0}}]} };
  for (const e of ETAPES) add(e.aide?.(ctx));
  for (const l of LESSONS) for (const s of l.steps) {
    const hint = s.hint?.(ctx);
    if (hint && !hint.startsWith('Le nord est')) { add(hint); add(touchLine(hint)); }
  }
}
add('Garde le pouce à droite, sans le relâcher.');
add('Reste sous la ligne et garde de la vitesse. Il faut environ 30 secondes pour la rejoindre au près.');
add('Collision ! Le bateau tribord amures est prioritaire.');
add('Empannage sauvage ! La bôme a traversé le cockpit. Borde toujours avant.');
add('Échoué. Surveille la profondeur et la couleur de l’eau.');
console.log(JSON.stringify([...lines]));
