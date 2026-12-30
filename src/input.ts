import { clamp, ease } from './sim/math.ts';

export type Action = 'camera' | 'map' | 'pause' | 'reef' | 'unreef' | 'furl' | 'unfurl' | 'jib' | 'time' | 'photo' | 'engine' | 'anchor' | 'crew' | 'hud' | 'ok' | 'auto' | 'spi' | 'contempler';
const KEYS: Record<string, Action> = { KeyV: 'camera', KeyC: 'camera', KeyM: 'map', Escape: 'pause', KeyP: 'pause', KeyR: 'reef', KeyT: 'unreef', KeyF: 'furl', KeyG: 'unfurl', Space: 'jib', KeyX: 'time', KeyK: 'photo', KeyN: 'engine', KeyJ: 'anchor', KeyB: 'crew', KeyH: 'auto', KeyU: 'hud', KeyY: 'spi', KeyL: 'contempler', Enter: 'ok' };

/** Clavier, souris, manette et tactile, ramenés à quelques axes. */
export class Input {
  steer = 0; main = 0; jib = 0; /** impulsion de molette sur la grand-voile */ wheel = 0; anatomy = false; yaw = 0; pitch = 0; zoom = 0; lookIdle = 9; /** secondes depuis le dernier geste */ idle = 0; enabled = false; steering = false; touch = matchMedia('(pointer: coarse)').matches; invert = false;
  touchSteer = 0; touchMain = 0; touchJib = 0; onAction: (a: Action) => void = () => {}; labels: Record<string, string> = navigator.language.startsWith('fr') ? { KeyQ: 'A', KeyA: 'Q', KeyW: 'Z', KeyZ: 'W' } : {}; pad = false; analog = false;
  private down = new Set<string>(); private pads: boolean[] = []; private drag = new Map<number, { x: number; y: number }>(); private pinch = 0; /** toucher ou clic sur l'image, à consommer */ pressed = false;
  constructor(el: HTMLElement) {
    const typing = (e: Event) => /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
    addEventListener('keydown', e => { if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; if (e.code === 'Tab' && this.enabled) { this.anatomy = true; e.preventDefault(); return; } if (this.enabled && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.repeat) return; this.down.add(e.code); const a = KEYS[/^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : e.code.startsWith('Key') ? '' : e.code]; if (a && (this.enabled || a === 'pause' || a === 'map' || a === 'photo')) this.onAction(a); });
    addEventListener('keyup', e => { this.down.delete(e.code); if (e.code === 'Tab') this.anatomy = false; }); addEventListener('blur', () => { this.down.clear(); this.anatomy = false; });
    for (const n of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(n, () => { this.idle = 0; }, { passive: true, capture: true });
    el.addEventListener('pointerdown', e => { this.pressed = true; this.drag.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); if (e.pointerType === 'touch') this.touch = true; });
    el.addEventListener('pointermove', e => { const p = this.drag.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (this.drag.size === 2) { const [a, b] = [...this.drag.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (this.pinch) this.zoom += (this.pinch - d) * 0.006; this.pinch = d; return; } this.yaw += dx * 0.0042; this.pitch += dy * 0.0036; this.lookIdle = 0; });
    const up = (e: PointerEvent) => { this.drag.delete(e.pointerId); this.pinch = 0; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => { e.preventDefault(); const d = clamp(e.deltaY / 100, -1.5, 1.5); if (e.shiftKey || e.ctrlKey) this.zoom += (e.deltaY || e.deltaX) / 500; else this.wheel += d; }, { passive: false });
    const nav = navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }; nav.keyboard?.getLayoutMap().then(m => { for (const [k, v] of m) this.labels[k] = v.toUpperCase(); }).catch(() => {});
  }
  key(code: string) { const fix: Record<string, string> = { Space: 'Espace', Tab: 'Tab', Escape: 'Échap', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }; return fix[code] ?? (KEYS[code] ? code.replace('Key', '') : this.labels[code] ?? code.replace('Key', '')); }
  private any(...c: string[]) { return c.some(k => this.down.has(k)) ? 1 : 0; }
  update(dt: number) {
    let s = this.any('ArrowRight', 'KeyD') - this.any('ArrowLeft', 'KeyA'), m = this.any('ArrowUp', 'KeyW') - this.any('ArrowDown', 'KeyS'), j = this.any('KeyE') - this.any('KeyQ'); this.analog = false;
    const gp = navigator.getGamepads?.().find(g => g && g.connected && g.mapping === 'standard'); if (gp) {
      const dz = (v: number) => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86; const x = dz(gp.axes[0]); if (x) { s = x; this.analog = true; this.pad = true; } const tr = gp.buttons[7].value - gp.buttons[6].value; if (Math.abs(tr) > 0.05) { m = -tr; this.pad = true; } j += (gp.buttons[4].pressed ? 1 : 0) - (gp.buttons[5].pressed ? 1 : 0);
      const lx = dz(gp.axes[2]), ly = dz(gp.axes[3]); if (lx || ly) { this.yaw -= lx * 2.2 * dt; this.pitch += ly * 1.5 * dt; this.lookIdle = 0; } const map: [number, Action][] = [[0, 'ok'], [1, 'jib'], [2, 'reef'], [3, 'camera'], [8, 'map'], [9, 'pause'], [12, 'unfurl'], [13, 'furl'], [14, 'time'], [15, 'anchor']]; for (const [b, a] of map) { const on = gp.buttons[b]?.pressed; if (on && !this.pads[b]) this.onAction(a); this.pads[b] = on; } this.anatomy = this.anatomy || gp.buttons[10].pressed;
    }
    if (this.touchSteer) { s = this.touchSteer; this.analog = true; } m += this.touchMain; j += this.touchJib; if (!this.enabled) s = m = j = 0; if (this.invert) s = -s; this.steering = Math.abs(s) > 0.01; this.steer = this.analog ? s : ease(this.steer, s, 9, dt); this.main = clamp(m, -1, 1); this.jib = clamp(j, -1, 1); this.lookIdle += dt; this.idle = this.steering || this.main || this.jib ? 0 : this.idle + dt;
  }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
}
export const rumble = (a: number, ms: number) => { if (a > 0.55 && matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(Math.min(ms, 120) * clamp(a, 0, 1)); const gp = navigator.getGamepads?.().find(g => g?.connected) as (Gamepad & { vibrationActuator?: { playEffect(t: string, p: object): Promise<unknown> } }) | undefined; gp?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(a, 0, 1), weakMagnitude: clamp(a * 0.6, 0, 1) }).catch(() => {}); };
