import * as THREE from 'three';
import type { Mark } from '../sim/world.ts';
import type { Sky } from './sky.ts';

/** Brume d'embruns : gouttelettes en suspension, invisibles sauf quand le soleil les traverse. */
export class Haze {
  readonly mesh: THREE.Points; private m: THREE.ShaderMaterial;
  constructor(sky: Sky, n: number) {
    const p = new Float32Array(n * 3).map(() => Math.random()), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, d: { value: new THREE.Vector2() }, k: { value: 0 }, px: { value: 900 }, uL: { value: sky.sun }, uS: { value: sky.sunColor } },
      vertexShader: `uniform float t, k, px; uniform vec2 d; uniform vec3 uL; out float a; void main(){ vec3 B = vec3(46.0, 7.0, 46.0), s = position; vec3 q = s * B; q.xz += d * (0.55 + 0.45 * fract(s.y * 17.0)); q.x += sin(t * 0.7 + s.z * 40.0) * 0.5; q.z += cos(t * 0.6 + s.x * 40.0) * 0.5; q.xz = mod(q.xz - cameraPosition.xz, B.xz) - B.xz * 0.5 + cameraPosition.xz; q.y = 0.15 + B.y * s.y * s.y + 0.25 * sin(t * 0.9 + s.x * 60.0);
        vec4 c = viewMatrix * vec4(q, 1.0); vec3 V = normalize(q - cameraPosition); float mu = max(dot(V, uL), 0.0), r = 0.006 + 0.012 * fract(s.x * 91.0), w = r * px / max(-c.z, 0.1); gl_Position = projectionMatrix * c; gl_PointSize = clamp(w, 1.0, 9.0); a = k * (0.05 + 2.4 * pow(mu, 14.0) + 0.5 * pow(mu, 3.0)) * min(w * w, 1.0) * smoothstep(23.0, 13.0, -c.z) * smoothstep(0.8, 2.6, -c.z) * (0.45 + 0.55 * sin(t * (2.0 + 5.0 * s.z) + s.x * 90.0)); }`,
      fragmentShader: `precision highp float; in float a; out vec4 o; uniform vec3 uS; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float v = a * smoothstep(1.0, 0.2, r); if (v < 0.003) discard; o = vec4(uS * vec3(1.0, 0.92, 0.78) * v, 1.0); }` }); this.mesh = new THREE.Points(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  update(t: number, dt: number, wx: number, wz: number, h: number) { const u = this.m.uniforms, w = Math.hypot(wx, wz); u.t.value = t % 1000; (u.d.value as THREE.Vector2).x = ((u.d.value as THREE.Vector2).x + wx * 0.45 * dt) % 4600; (u.d.value as THREE.Vector2).y = ((u.d.value as THREE.Vector2).y + wz * 0.45 * dt) % 4600; u.k.value = Math.min(1.3, 0.35 + w * 0.06); u.px.value = h; this.mesh.visible = (u.uS.value as THREE.Color).r > 0.03; }
}
/** Pluie : traits accrochés à la caméra. */
export class Rain {
  readonly mesh: THREE.LineSegments; private m: THREE.ShaderMaterial;
  constructor() { const N = 2600, p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1)); this.m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, w: { value: new THREE.Vector2() }, k: { value: 0 }, c: { value: new THREE.Color() } }, vertexShader: `in float e; uniform float t; uniform vec2 w; out float a; void main(){ vec3 B = vec3(26.0, 16.0, 26.0); vec3 vel = vec3(w.x * 0.6, -9.0, w.y * 0.6); vec3 p = position * B + vel * t; p = mod(p - cameraPosition, B) - B * 0.5 + cameraPosition; p -= vel * e * 0.028; a = 1.0 - e; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`, fragmentShader: `precision highp float; in float a; out vec4 o; uniform float k; uniform vec3 c; void main(){ o = vec4(c, (0.1 + 0.25 * a) * k); }` }); this.mesh = new THREE.LineSegments(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; }
  update(t: number, wx: number, wz: number, k: number, amb: THREE.Color) { this.mesh.visible = k > 0.02; this.m.uniforms.t.value = t % 500; this.m.uniforms.w.value.set(wx, wz); this.m.uniforms.k.value = k; this.m.uniforms.c.value.copy(amb).multiplyScalar(1.6); }
}

const std = (c: number | string, r = 0.55) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const M = { red: std('#c41a14'), green: std('#0c7a3c'), yellow: std('#f4b400'), black: std('#15171a'), white: std('#efece4', 0.7), stone: std('#cfc4ae', 0.9), course: std('#ff7a1a', 0.45), courseY: std('#ffd21f', 0.45), grey: std('#7a7f82', 0.8) };
const cyl = (r0: number, r1: number, h: number, y: number, m: THREE.Material, s = 20) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, s), m); o.position.y = y; o.castShadow = true; return o; }; const cone = (r: number, h: number, y: number, up: boolean, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.ConeGeometry(r, h, 18), m); o.position.y = y; if (!up) o.rotation.x = Math.PI; return o; };
export type Cardinal = 'north' | 'south' | 'east' | 'west';
/** Voyants et couleurs du système AISM, région A. */
export function markMesh(kind: 'port' | 'starboard' | Cardinal | 'danger' | 'special' | 'course' | 'courseY' | 'tower' | 'planier', color?: string | null) {
  const g = new THREE.Group(); const top = (y: number, up1: boolean, up2: boolean) => g.add(cone(0.34, 0.62, y + 0.85, up1, M.black), cone(0.34, 0.62, y, up2, M.black)); const pile = (cols: THREE.Material[]) => { const h = 3.6 / cols.length; cols.forEach((m, i) => g.add(cyl(0.5 - i * 0.12 / cols.length, 0.5 - (i + 1) * 0.12 / cols.length, h, 0.3 + h * (i + 0.5), m))); g.add(cyl(1.0, 0.95, 0.9, 0.05, cols[0], 26), cyl(0.06, 0.06, 1.0, 4.3, M.black, 8)); };
  switch (kind) {
    case 'port': g.add(cyl(0.95, 0.9, 1.3, 0.25, M.red, 26), cyl(0.4, 0.3, 2.6, 2.1, M.red), cyl(0.42, 0.42, 0.7, 3.9, M.red)); break; case 'starboard': g.add(cyl(0.95, 0.9, 1.3, 0.25, M.green, 26), cyl(0.4, 0.3, 2.6, 2.1, M.green), cone(0.46, 0.85, 3.9, true, M.green)); break;
    case 'north': pile([M.yellow, M.black]); top(4.6, true, true); break; case 'south': pile([M.black, M.yellow]); top(4.6, false, false); break; case 'east': pile([M.black, M.yellow, M.black]); top(4.6, true, false); break; case 'west': pile([M.yellow, M.black, M.yellow]); top(4.6, false, true); break;
    case 'danger': pile([M.black, M.red, M.black]); for (const y of [4.8, 5.4]) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), M.black); s.position.y = y; g.add(s); } break; case 'special': g.add(cyl(0.8, 0.75, 1.1, 0.3, M.yellow), cyl(0.05, 0.05, 1.6, 1.5, M.black, 8)); break;
    case 'course': case 'courseY': { const m = kind === 'course' ? M.course : M.courseY; g.add(cyl(0.95, 0.95, 2.2, 0.95, m, 28), cyl(0.98, 0.98, 0.16, 1.5, M.white, 28), cyl(0.98, 0.98, 0.16, 0.6, M.white, 28)); break; }
    case 'tower': { const m = color === 'red' ? M.red : color === 'green' ? M.green : M.white; g.add(cyl(1.1, 0.85, 6.5, 3.2, M.white), cyl(1.15, 1.15, 0.25, 6.5, m), cyl(0.6, 0.6, 1.3, 7.2, m), cone(0.75, 0.6, 8.1, true, m)); break; }
    case 'planier': g.add(cyl(4.6, 3.2, 52, 26, M.white, 36), cyl(4.4, 4.4, 0.9, 52.3, M.stone, 36), cyl(2.3, 2.3, 4.6, 55, M.black, 24), cone(2.8, 2.4, 58.6, true, M.grey), cyl(8, 8, 6, 2.5, M.stone, 8)); break;
  }
  return g;
}
interface Lamp { s: THREE.Sprite; period: number; n: number; long: boolean; phase: number; size: number }
/** Balisage réel de la rade, feux compris. */
export class Marks {
  readonly group = new THREE.Group(); private lamps: Lamp[] = []; readonly floats: { g: THREE.Object3D; x: number; z: number }[] = []; private near: { g: THREE.Object3D; x: number; z: number }[] = []; private n = 0;
  constructor(list: Mark[], private depth: (x: number, z: number) => number) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const q = c.getContext('2d')!, r = q.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.15, 'rgba(255,255,255,.75)'); r.addColorStop(0.4, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = r; q.fillRect(0, 0, 64, 64); const tex = new THREE.CanvasTexture(c); const done: Mark[] = [];
    for (const m of list) {
      if (done.some(d => Math.hypot(d.x - m.x, d.z - m.z) < 25)) continue; done.push(m); let kind: Parameters<typeof markMesh>[0] = 'tower', h = 7.4; if (m.type === 'landmark') { kind = 'planier'; h = 55; } else if (m.type.includes('cardinal')) { kind = (m.cat as Cardinal) ?? 'north'; h = 5.8; } else if (m.type.includes('lateral')) { kind = m.cat === 'starboard' ? 'starboard' : 'port'; h = 4.6; } else if (m.type.includes('danger')) { kind = 'danger'; h = 6; } else if (m.type.includes('special')) { kind = 'special'; h = 2.5; }
      const g = markMesh(kind, m.color ?? (m.cat === 'port' ? 'red' : 'green')); g.position.set(m.x, m.y, m.z); this.group.add(g); if (this.depth(m.x, m.z) > 1.5 && kind !== 'planier') this.floats.push({ g, x: m.x, z: m.z });
      const col = m.color === 'red' ? 0xff2a18 : m.color === 'green' ? 0x18ff70 : 0xfff0cf; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(col).multiplyScalar(kind === 'planier' ? 16 : 6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, sizeAttenuation: false })); s.position.set(m.x, m.y + h, m.z); const size = kind === 'planier' ? 0.024 : 0.011; this.group.add(s); s.updateMatrix(); if (kind !== 'planier') this.near.push({ g, x: m.x, z: m.z }); this.lamps.push({ s, period: parseFloat(m.period ?? '4') || 4, n: m.light?.startsWith('Q') || m.light?.startsWith('VQ') ? 9 : 1, long: !!m.light?.match(/Iso|Oc/), phase: m.x * 0.013, size });
    }
  }
  update(t: number, night: number, sea: (x: number, z: number) => number, cx: number, cz: number) { if (this.n++ % 20 === 0) for (const m of this.near) m.g.visible = Math.hypot(m.x - cx, m.z - cz) < 3200; for (const l of this.lamps) { l.s.visible = night > 0.05; if (!l.s.visible) continue; const p = ((t + l.phase) % l.period) / l.period; const on = l.n > 1 ? Math.sin((t + l.phase) * 6.283) > 0.2 : l.long ? p < 0.5 : p * l.period < 0.7; const k = on ? l.size * (0.5 + 0.5 * night) : 0.0001; l.s.scale.set(k, k, 1); } for (const f of this.floats) if (Math.abs(f.x - cx) < 900 && Math.abs(f.z - cz) < 900) { f.g.position.y = sea(f.x, f.z); f.g.rotation.z = Math.sin(t * 0.9 + f.x) * 0.06; f.g.rotation.x = Math.sin(t * 0.7 + f.z) * 0.06; } }
}

/** Bouée ou naufragé posé sur l'eau, suivi par le jeu. */
export class Floater { readonly group = new THREE.Group(); constructor(public x: number, public z: number, mesh: THREE.Object3D) { this.group.add(mesh); this.group.position.set(x, 0, z); } update(t: number, h: number) { this.group.position.set(this.x, h, this.z); this.group.rotation.set(Math.sin(t * 1.1 + this.x) * 0.07, 0, Math.sin(t * 0.8 + this.z) * 0.08); } }


