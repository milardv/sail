import * as THREE from 'three';
import type { Sky } from './sky.ts';

/** Poudrin : par gros temps, le vent arrache la crête des vagues et la couche en nappes. Tout vit dans la carte graphique, posé sur la même mer que le bateau. */
export class Poudrin {
  readonly mesh: THREE.Mesh; private mat: THREE.ShaderMaterial;
  constructor(sky: Sky, foam: THREE.Texture, sea: Record<string, THREE.IUniform>, n: number) {
    const g = new THREE.InstancedBufferGeometry(), r = new Float32Array(n * 4); for (let i = 0; i < r.length; i++) r[i] = Math.random();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iR', new THREE.InstancedBufferAttribute(r, 4)); g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uD: sea.uD, uL0: sea.uL0, uTime: sea.uTime, uS: { value: sky.sunColor }, uA: { value: sky.ambient }, uL: { value: sky.sun }, uF: { value: foam }, uC: { value: new THREE.Vector2() }, uVent: { value: new THREE.Vector2(0, 1) }, uFort: { value: 0 }, uSeuil: { value: new THREE.Vector2(0.5, 0.3) } },
      vertexShader: /* glsl */`in vec4 iR; out vec2 q; out vec3 k; out float fa, lit; uniform sampler2D uD[4]; uniform vec2 uL0, uC, uVent, uSeuil; uniform float uTime, uFort; uniform vec3 uL;
        void main(){ vec2 B = vec2(460.0), p = uC + (fract(iR.xy - uC / B) - 0.5) * B; vec4 D = textureLod(uD[0], p / uL0.x, 0.0); float brk = smoothstep(uSeuil.x, uSeuil.x - uSeuil.y, D.w), t = uTime * (0.42 + 0.35 * iR.z) + iR.w * 9.0, age = fract(t), d = distance(p, uC);
          fa = brk * uFort * smoothstep(0.0, 0.10, age) * pow(1.0 - age, 0.8) * (0.45 + 0.55 * iR.z) * smoothstep(5.0, 16.0, d) * smoothstep(230.0, 150.0, d); q = position.xy; k = vec3(iR.w + floor(t) * 0.37, age, iR.z);
          if (fa < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 w = vec3(p.x + D.x, D.y, p.y + D.z), W = normalize(vec3(uVent.x, 0.10, uVent.y)); w += W * age * (5.0 + 9.0 * uFort); w.y += 0.25 + age * (0.7 + 1.5 * iR.z);
          vec3 V = normalize(cameraPosition - w), U = normalize(cross(W, V) + vec3(0.0, 1e-3, 0.0)); if (U.y < 0.0) U = -U; w += W * position.x * (1.6 + 5.5 * age + 2.0 * iR.z) + U * position.y * (0.45 + 1.7 * age);
          lit = pow(max(dot(-V, uL), 0.0), 4.0); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: /* glsl */`precision highp float; in vec2 q; in vec3 k; in float fa, lit; out vec4 o; uniform vec3 uS, uA; uniform sampler2D uF;
        void main(){ float r = dot(q, q); if (r > 1.0) discard; vec2 s = vec2(fract(k.x * 7.13), fract(k.x * 13.7)); vec4 a = texture(uF, q * vec2(0.075, 0.10) + s), b = texture(uF, q * vec2(0.17, 0.30) + s.yx);
          float n = a.b * 0.62 + b.r * 0.30 + b.g * 0.18, v = smoothstep(0.30 + 0.34 * k.y, 0.92, n) * (1.0 - r) * (1.0 - r * 0.5) * fa * 1.5; v = min(v, 0.85); if (v < 0.004) discard; vec3 c = vec3(0.95, 0.97, 0.96) * (uA * 1.15 + uS * (0.55 + 2.2 * lit)); o = vec4(c * v, v); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
  }
  /** fort : 0 sans effet, 1 en tempête ; seuil : cambrure où la crête casse. */
  set(fort: number, dir: number, seuil: number, flou: number) { const u = this.mat.uniforms; u.uFort.value = fort; (u.uVent.value as THREE.Vector2).set(-Math.sin(dir), Math.cos(dir)); (u.uSeuil.value as THREE.Vector2).set(seuil, flou); this.mesh.visible = fort > 0; }
  update(x: number, z: number) { (this.mat.uniforms.uC.value as THREE.Vector2).set(x, z); }
}
