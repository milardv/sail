import * as THREE from 'three';
import { FULL_VERT } from './glsl.ts';

const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const mesh = new THREE.Mesh(tri); mesh.frustumCulled = false; scene.add(mesh);

/** Dessine un shader plein cadre dans une cible. */
export function draw(r: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
  const prev = r.getRenderTarget(), auto = r.autoClear; mesh.material = mat; r.autoClear = false; r.setRenderTarget(target); r.render(scene, cam); r.setRenderTarget(prev); r.autoClear = auto;
}
export const pass = (frag: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader: `precision highp float;\nin vec2 vUv;\n${frag}`, uniforms, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });
