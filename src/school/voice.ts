/** Les consignes restent visibles même si aucune voix française n'est installée. */
export function frenchVoice(voices: SpeechSynthesisVoice[]) {
  const score = (v: SpeechSynthesisVoice) =>
    (/\b(Thomas|Daniel|Henri|Paul|Claude|Rémi|Remi|Nicolas|Louis|Alain|Mathieu|Pierre|male)\b/i.test(v.name) ? 8 : 0)
    + (/^fr[-_]FR$/i.test(v.lang) ? 4 : 0) + (v.localService ? 2 : 0) + (v.default ? 1 : 0);
  return voices.filter(v => /^fr([-_]|$)/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0];
}

export function spoken(text: string) {
  return text.replace(/\s*\((?:[←→↑↓A-Z]|Espace)\)/g, '')
    .replace(/9,60\s*m\b/g, 'neuf mètres soixante').replace(/(\d)\s*m\b/g, '$1 mètres')
    .replace(/°/g, ' degrés').replace(/→/g, 'flèche droite').replace(/←/g, 'flèche gauche')
    .replace(/↑/g, 'flèche haut').replace(/↓/g, 'flèche bas').replace(/\s+/g, ' ').trim();
}

type PlayClip = (line: string, start: () => void, end: () => void, failed: () => void) => (() => void) | undefined;

export class CoachVoice {
  private playClip?: PlayClip;
  private cancelClip?: () => void;
  private current?: SpeechSynthesisUtterance;
  private key = '';
  private line = '';
  private lastHint = '';
  private lastTime = -Infinity;
  private volume = 0;
  private state: (s: 'silent' | 'speaking' | 'error') => void;
  constructor(state: CoachVoice['state'], playClip?: PlayClip) {
    this.playClip = playClip;
    this.state = state;
    window.speechSynthesis?.getVoices();
  }

  stop() {
    if (this.cancelClip) {
      this.cancelClip();
      this.cancelClip = undefined;
      this.state('silent');
    }
    if (!this.current) return;
    this.current = undefined;
    window.speechSynthesis.cancel();
    this.state('silent');
  }

  reset() {
    this.stop();
    this.state('silent');
    this.key = this.lastHint = this.line = '';
    this.lastTime = -Infinity;
  }

  /** Une seule lecture par étape. Le sondeur peut changer à chaque image. */
  update(step: string, instruction: string, hint: string, urgent: boolean, volume: number) {
    this.volume = volume;
    this.line = hint || instruction;
    const id = hint.replace(/\d+([.,]\d+)?/g, '#');
    const key = step + '|' + id;
    if (key === this.key) return;
    const newStep = !this.key.startsWith(step + '|');
    this.key = key;
    this.stop();
    if (!this.line || !volume) return;
    if (hint) {
      const now = performance.now();
      if (!newStep && ((id === this.lastHint && now - this.lastTime < 15000) ||
          (!urgent && now - this.lastTime < 4000))) return;
      this.lastHint = id;
      this.lastTime = now;
    } else if (!newStep) return;
    this.replay();
  }

  replay() {
    this.stop();
    if (!this.line || !this.volume) return;
    const line = spoken(this.line);
    this.cancelClip = this.playClip?.(line, () => this.state('speaking'),
      () => { this.cancelClip = undefined; this.state('silent'); },
      () => { this.cancelClip = undefined; this.synthesize(line); });
    if (!this.cancelClip) this.synthesize(line);
  }

  private synthesize(line: string) {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) return this.state('error');
    const u = new SpeechSynthesisUtterance(line);
    const voice = frenchVoice(synth.getVoices());
    if (voice) u.voice = voice;
    u.lang = voice?.lang || 'fr-FR';
    u.volume = this.volume;
    u.rate = 0.96;
    u.pitch = 0.8;
    this.current = u;
    u.onstart = () => { if (this.current === u) this.state('speaking'); };
    const finish = (error: boolean) => {
      if (this.current !== u) return;
      this.current = undefined;
      this.state(error ? 'error' : 'silent');
    };
    u.onend = () => finish(false);
    u.onerror = () => finish(true);
    try { synth.speak(u); } catch { finish(true); }
  }
}

  /** Au doigt, les consignes nomment les boutons plutôt que les touches. */
export function touchLine(t: string) {
  const R: [RegExp, string][] = [[/Flèche haut, ou molette vers le bas/g, 'Fais glisser l’écoute de grand-voile vers le haut'], [/Flèche bas, ou molette vers le haut/g, 'Fais glisser l’écoute de grand-voile vers le bas'], [/flèche bas, ou molette vers le haut/g, 'fais glisser l’écoute vers le bas'], [/Touche \S+ pour choquer le génois/, 'Fais glisser l’écoute de génois vers le haut'], [/Touche R\./, 'Ouvre « Manœuvres », puis « Prendre un ris ».'], [/Touche F deux fois/, 'Ouvre « Manœuvres », puis « Rouler le génois » deux fois'], [/Touche J\./, 'Ouvre « Manœuvres », puis « Mouiller ».'], [/sans toucher à Espace/, 'sans passer le génois'], [/Glisse la souris \(ou le doigt\), ou change de vue avec V\./, 'Glisse un doigt sur le ciel, ou touche l’œil pour changer de vue.'], [/en glissant la souris/, 'en glissant un doigt sur le ciel'], [/ X accélère le temps\./, ' « Manœuvres » permet d’accélérer le temps.'], [/ avec V\./, '.'], [/ \((→|←|↑|↓|[A-Z]|Espace)\)/g, '']];
  return R.reduce((s, [a, b]) => s.replace(a, b), t);
}
