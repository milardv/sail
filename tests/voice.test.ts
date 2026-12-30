import test from 'node:test';
import assert from 'node:assert/strict';
import { CoachVoice, frenchVoice, spoken } from '../src/school/voice.ts';

test('La voix est française et privilégie un timbre masculin connu', () => {
  const voices = [{lang: 'en-US', name: 'Paul'}, {lang: 'fr-FR', name: 'Amélie'}, {lang: 'fr-FR', name: 'Thomas'}] as SpeechSynthesisVoice[];
  assert.equal(frenchVoice(voices)?.name, 'Thomas');
  assert.equal(frenchVoice(voices.slice(0, 1)), undefined);
  assert.equal(spoken('Tourne de 15° (→). Borde (↓). Fond 4,3\u00a0m.'), 'Tourne de 15 degrés. Borde. Fond 4,3 mètres.');
});

test('Les alertes remplacent la parole, la profondeur varie sans répétition et le silence est respecté', () => {
  const lines: SpeechSynthesisUtterance[] = [];
  let cancelled = 0;
  class Utterance { text: string; constructor(text: string) { this.text = text; } }
  const speechSynthesis = { speak: (u: SpeechSynthesisUtterance) => lines.push(u), cancel: () => cancelled++, getVoices: () => [] };
  const globals = { window: { speechSynthesis, SpeechSynthesisUtterance: Utterance }, SpeechSynthesisUtterance: Utterance };
  Object.assign(globalThis, globals);
  try {
    const voice = new CoachVoice(() => {});
    const tell = (hint: string) => voice.update('1', 'Vire.', hint, !!hint, 0.6);
    tell(''); tell(''); tell('Fond 2,1 m.'); tell('Fond 2,2 m.');
    assert.equal(cancelled, 1);
    assert.deepEqual(lines.map(u => u.text), ['Vire.', 'Fond 2,1 mètres.']);
    assert.equal(lines[1].volume, 0.6);
    voice.replay();
    assert.equal(lines[2].text, 'Fond 2,2 mètres.');
    voice.reset();
    voice.update('2', 'Borde.', '', false, 0);
    voice.replay();
    assert.equal(lines.length, 3);
    assert.equal(cancelled, 3);
  } finally { for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key); }
});

test('Le lecteur de bord coupe la réplique précédente et ne lance pas la synthèse système', () => {
  const events: string[] = [];
  Object.assign(globalThis, { window: {} });
  try {
    const voice = new CoachVoice(s => events.push(s), (line, start) => {
      events.push(line);
      start();
      return () => events.push('stop');
    });
    voice.update('1', 'Vire.', '', false, 1);
    voice.update('2', 'Borde.', '', false, 1);
    voice.stop();
    assert.deepEqual(events, ['Vire.', 'speaking', 'stop', 'silent', 'Borde.', 'speaking', 'stop', 'silent']);
  } finally { Reflect.deleteProperty(globalThis, 'window'); }
});
