import type { Boat } from './sim/boat.ts';
import { clamp, DEG, ease } from './sim/math.ts';

type Loop = { g: GainNode; f: BiquadFilterNode; p: StereoPannerNode };
/** Le son de la mer est synthétisé : il suit en continu le vent apparent, la vitesse, la gîte et l'état des voiles. */
export class Audio {
  ctx: AudioContext | null = null; private out!: GainNode; private amb!: GainNode; private loops: Record<string, Loop> = {}; private noise!: AudioBuffer; private brown!: AudioBuffer; private verb!: ConvolverNode; private flap = 0; private slap = 0; private creak = 3; private gull = 6; private halyard = 1; volume = 0.8; private music: { stop(): void } | null = null;
  start() {
    if (this.ctx) { void this.ctx.resume(); return; } const c = this.ctx = new AudioContext(), n = c.sampleRate * 4; this.out = c.createGain(); this.out.gain.value = this.volume; const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3.5; this.out.connect(comp).connect(c.destination); this.amb = c.createGain(); this.amb.connect(this.out); this.amb.gain.value = 0;
    this.noise = c.createBuffer(1, n, c.sampleRate); this.brown = c.createBuffer(1, n, c.sampleRate); const w = this.noise.getChannelData(0), b = this.brown.getChannelData(0); let l = 0; for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.5; } for (let i = 0; i < 4000; i++) { const k = i / 4000; w[i] = w[i] * k + w[n - 4000 + i] * (1 - k); b[i] = b[i] * k + b[n - 4000 + i] * (1 - k); }
    this.verb = c.createConvolver(); const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); } this.verb.buffer = ir; const vg = c.createGain(); vg.gain.value = 0.5; this.verb.connect(vg).connect(this.out);
    const loop = (id: string, buf: AudioBuffer, type: BiquadFilterType, f: number, q: number, rate = 1) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; const p = c.createStereoPanner(); s.connect(fl).connect(g).connect(p).connect(this.amb); s.start(0, Math.random() * 3); this.loops[id] = { g, f: fl, p }; };
    loop('wind', this.brown, 'bandpass', 300, 0.6); loop('rig', this.noise, 'bandpass', 900, 9); loop('rig2', this.noise, 'bandpass', 1370, 14, 0.9); loop('sea', this.brown, 'lowpass', 480, 0.3, 0.8); loop('wash', this.noise, 'bandpass', 700, 0.5); loop('hiss', this.noise, 'highpass', 3200, 0.3); loop('gurgle', this.brown, 'bandpass', 210, 2.2, 1.7); loop('rain', this.noise, 'highpass', 4200, 0.4, 0.7); loop('motor', this.brown, 'lowpass', 160, 3, 2);
  }
  speaking = false;
  /** Le lecteur passe par le volume général. Un changement de cap peut annuler le chargement. */
  playVoice(name: string, start: () => void, end: () => void, failed: () => void) {
    const ctx = this.ctx;
    if (!ctx) return;
    const controller = new AbortController();
    const { signal } = controller;
    const source = ctx.createBufferSource();
    source.connect(this.out);
    source.onended = () => { source.disconnect(); if (!signal.aborted) end(); };
    void fetch('./voix/' + name + '.mp3', { signal })
      .then(response => {
        if (!response.ok) throw new Error('Audio indisponible');
        return response.arrayBuffer();
      })
      .then(data => ctx.decodeAudioData(data))
      .then(buffer => {
        if (signal.aborted) return;
        source.buffer = buffer;
        source.start();
        start();
      }).catch(() => { source.disconnect(); if (!signal.aborted) failed(); });
    return () => {
      controller.abort();
      if (source.buffer) source.stop();
      source.disconnect();
    };
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  private lv(id: string, g: number, f?: number, pan?: number) { const l = this.loops[id], t = this.ctx!.currentTime; l.g.gain.setTargetAtTime(g, t, 0.09); if (f) l.f.frequency.setTargetAtTime(f, t, 0.1); if (pan !== undefined) l.p.pan.setTargetAtTime(pan, t, 0.15); }
  /** Souffle de bruit filtré : base de tous les bruits brefs. */
  private burst(o: { f0: number; f1?: number; q?: number; type?: BiquadFilterType; a?: number; d: number; g: number; pan?: number; wet?: number; brown?: boolean; at?: number }) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + (o.at ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = o.brown ? this.brown : this.noise; f.type = o.type ?? 'bandpass'; f.Q.value = o.q ?? 1; f.frequency.setValueAtTime(o.f0, t); f.frequency.exponentialRampToValueAtTime(o.f1 ?? o.f0, t + o.d); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.g, t + (o.a ?? 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + o.d); p.pan.value = clamp(o.pan ?? 0, -1, 1); s.connect(f).connect(g).connect(p); p.connect(this.out); if (o.wet) { const w = c.createGain(); w.gain.value = o.wet; p.connect(w).connect(this.verb); } s.start(t, Math.random() * 3); s.stop(t + o.d + 0.05);
  }
  private tone(f: number, d: number, g: number, o: { type?: OscillatorType; f1?: number; a?: number; wet?: number; at?: number; pan?: number } = {}) { const c = this.ctx; if (!c) return; const t = c.currentTime + (o.at ?? 0), s = c.createOscillator(), a = c.createGain(), p = c.createStereoPanner(); s.type = o.type ?? 'sine'; s.frequency.setValueAtTime(f, t); if (o.f1) s.frequency.exponentialRampToValueAtTime(o.f1, t + d); a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + (o.a ?? 0.005)); a.gain.exponentialRampToValueAtTime(0.0001, t + d); p.pan.value = o.pan ?? 0; s.connect(a).connect(p); p.connect(this.out); if (o.wet) { const w = c.createGain(); w.gain.value = o.wet; p.connect(w).connect(this.verb); } s.start(t); s.stop(t + d + 0.05); }
  slam(p: number) { this.burst({ f0: 150, f1: 45, brown: true, type: 'lowpass', d: 0.5, g: 1.1 * p, q: 1.5 }); this.burst({ f0: 900, f1: 2600, d: 0.9, a: 0.05, g: 0.22 * p, at: 0.07 }); }
  gybe(p: number) { this.burst({ f0: 260, f1: 60, brown: true, type: 'lowpass', d: 0.45, g: Math.min(2, 0.7 * p), wet: 0.2 }); this.burst({ f0: 1800, f1: 500, d: 0.22, g: 0.25 * p }); this.tone(92, 0.35, 0.25 * p, { f1: 48 }); }
  winch() { this.burst({ f0: 2600 + Math.random() * 400, d: 0.035, g: 0.13, q: 5 }); this.tone(1250 + Math.random() * 90, 0.03, 0.025, { type: 'square' }); }
  rope() { this.burst({ f0: 1500, f1: 900, d: 0.11, a: 0.03, g: 0.05, q: 1.2 }); }
  ground() { this.burst({ f0: 95, f1: 38, brown: true, type: 'lowpass', d: 1.4, a: 0.05, g: 1.6 }); }
  horn(short = false) { for (const f of [311, 392]) this.tone(f, short ? 0.5 : 1.7, 0.10, { type: 'sawtooth', a: 0.05, wet: 0.5 }); }
  tick() { this.tone(880, 0.07, 0.05, { type: 'triangle' }); }
  good() { [523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, 0.9, 0.055, { at: i * 0.085, type: 'triangle', wet: 0.5 })); }
  star() { [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 1.8, 0.055, { at: i * 0.12, type: 'triangle', wet: 0.8 })); }
  click() { this.burst({ f0: 3200, d: 0.025, g: 0.05, q: 3 }); }
  thunder(d: number) { this.burst({ f0: 130, f1: 40, brown: true, type: 'lowpass', d: 4.5, a: 0.3, g: 1.2, wet: 0.7, at: d }); }
  private cry() { const p = Math.random() * 1.6 - 0.8, n = 2 + Math.random() * 4 | 0, f = 1150 + Math.random() * 350, g = 0.012 + Math.random() * 0.016; for (let i = 0; i < n; i++) { this.tone(f * 1.25, 0.26, g, { f1: f * 0.72, type: 'sawtooth', a: 0.03, at: i * 0.31, wet: 1.2, pan: p }); this.tone(f * 2.5, 0.2, g * 0.35, { f1: f * 1.5, a: 0.03, at: i * 0.31, wet: 1, pan: p }); } }
  /** Boucle d'ambiance musicale du menu : nappe lente, jouée par synthèse. */
  pad(on: boolean) {
    const c = this.ctx; if (!c) return; if (!on) { this.music?.stop(); this.music = null; return; } if (this.music) return; const bus = c.createGain(); bus.gain.value = 0; bus.gain.linearRampToValueAtTime(0.5, c.currentTime + 4); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; bus.connect(lp); lp.connect(this.out); lp.connect(this.verb); const ch = [[146.83, 220, 277.18, 329.63], [130.81, 196, 246.94, 329.63], [110, 220, 261.63, 392], [98, 196, 246.94, 293.66]]; let k = 0, live = true;
    const play = () => { if (!live) return; const t = c.currentTime; for (const f of ch[k++ % 4]) for (const d of [-3, 4]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = d; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.028, t + 3.2); g.gain.linearRampToValueAtTime(0, t + 9.5); o.connect(g).connect(bus); o.start(t); o.stop(t + 9.6); } const m = [587.33, 659.25, 440, 739.99, 880][Math.random() * 5 | 0]; const o = c.createOscillator(), g = c.createGain(); o.frequency.value = m; g.gain.setValueAtTime(0, t + 3); g.gain.linearRampToValueAtTime(0.03, t + 3.05); g.gain.exponentialRampToValueAtTime(0.0004, t + 6.5); o.connect(g).connect(bus); o.start(t + 3); o.stop(t + 6.6); timer = window.setTimeout(play, 6300); }; let timer = 0; play();
    this.music = { stop: () => { live = false; clearTimeout(timer); bus.gain.cancelScheduledValues(c.currentTime); bus.gain.setTargetAtTime(0, c.currentTime, 0.8); setTimeout(() => bus.disconnect(), 5000); } };
  }
  update(dt: number, b: Boat | null, o: { sea: number; rain: number; cockpit: number; active: boolean; coast: number; night: number }) {
    if (!this.ctx) return; const t = this.ctx.currentTime; this.amb.gain.setTargetAtTime(this.speaking ? 0.28 : o.active ? 1 : 0.35, t, this.speaking ? 0.07 : 0.5); if (!b) return; const v = Math.max(0, b.waterSpeed), a = b.aws, h = Math.abs(b.heel) / DEG, w = clamp(a / 18, 0, 1.4), side = -Math.sin(b.awa) * -0.6;
    this.lv('wind', 0.045 + 0.95 * w * w, 190 + 420 * w + 60 * Math.sin(t * 0.7), side * 0.5); this.lv('rig', 0.13 * clamp((a - 7) / 11, 0, 1) ** 1.6, 620 + a * 34, 0.2); this.lv('rig2', 0.10 * clamp((a - 10) / 11, 0, 1) ** 1.7, 980 + a * 47, -0.3); this.lv('sea', 0.10 + 0.32 * clamp(o.sea / 1.6, 0, 1), 380 + o.sea * 140); const k = clamp(v / 4, 0, 1.3); const bw = b.bowWash; this.lv('wash', 0.17 * k ** 1.7 + 0.13 * bw * bw, 420 + 520 * k, Math.sign(b.heel) * 0.35 * clamp(h / 20, 0, 1)); this.lv('hiss', 0.04 * k ** 2.2 + 0.035 * clamp(bw - 0.45, 0, 1) ** 1.5 + 0.09 * clamp((h - 22) / 14, 0, 1) * k, 2800); this.lv('gurgle', 0.30 * clamp(v / 2, 0, 1) * (1 - 0.6 * clamp(v / 4, 0, 1)), 190 + 50 * Math.sin(t * 2.3)); this.lv('rain', o.rain * 0.11); this.lv('motor', Math.abs(b.engine) * 0.8, 90 + 90 * Math.abs(b.engine));
    // voile qui faseye : claquements irréguliers
    const luff = Math.max(b.mainLuff * b.hoisted, b.jibLuff * (1 - b.furl)), p = luff * clamp(a / 7, 0, 1.6); this.flap -= dt; if (p > 0.12 && this.flap <= 0) { this.flap = 0.05 + Math.random() * 0.13 / clamp(a / 8, 0.5, 2); this.burst({ f0: 380 + Math.random() * 500, f1: 160, d: 0.07 + Math.random() * 0.05, g: 0.38 * p * (0.4 + Math.random()), pan: Math.random() * 0.8 - 0.4, q: 0.8 }); if (Math.random() < 0.5) this.burst({ f0: 2400, f1: 1200, d: 0.03, g: 0.09 * p }); }
    this.slap -= dt * (1 + o.sea); if (this.slap <= 0) { this.slap = 0.5 + Math.random() * 2; const g = (0.04 + 0.05 * o.sea) * (1.3 - 0.8 * k); if (g > 0.02) this.burst({ f0: 500 + Math.random() * 500, f1: 220, d: 0.16 + Math.random() * 0.2, a: 0.03, g, pan: Math.random() * 1.4 - 0.7, q: 1.6 }); }
    this.creak -= dt; if (this.creak <= 0) { this.creak = 2 + Math.random() * 6; const load = clamp((b.mainLoad + b.jibLoad) / 5000, 0, 1); if (load > 0.15) this.tone(170 + Math.random() * 130, 0.28, 0.016 + 0.03 * load, { type: 'sawtooth', f1: 120 + Math.random() * 140, a: 0.08 }); }
    this.halyard -= dt; if (this.halyard <= 0) { this.halyard = 0.35 + Math.random() * 2.2; if (v < 1.2 && a > 5) this.tone(1900 + Math.random() * 500, 0.09, 0.012, { type: 'triangle', wet: 0.6, pan: 0.2 }); }
    this.gull -= dt; if (this.gull <= 0) { this.gull = 9 + Math.random() * 26; if (o.coast < 1800 && o.night < 0.4 && a < 15) this.cry(); } void ease;
  }
}
