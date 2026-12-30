import * as THREE from 'three';
import { rng } from '../sim/math.ts';
import { inflate, type Terrain } from '../sim/world.ts';
import { ESTRAN } from './estran.ts';
import { BRUIT } from './bruit.ts';
import { AERIAL, HASH, SKY_READ } from './glsl.ts';
import { rockTexture } from './roche.ts';
import type { Sky } from './sky.ts';

const CH = 16;
/** Sols de Névez et de l'Aven : granit étagé, sable, vase, prairie, lande et sous-bois, d'après la photo aérienne. */
const SOLS = /* glsl */`
        void main(){ if (uMir > 0.5 && vW.y < 0.0) discard; vec2 uv = vW.xz / uWorld + 0.5, qt = vW.xz; vec3 b = texture(uBase, uv).rgb; if (uHas > 0.0) b = mix(b, texture(uTile, clamp(uv * 8.0 - uTileBox.xy, 0.001, 0.999)).rgb, uHas);
          vec3 n = normalize(vN), n0 = n; float dist = distance(vW, cameraPosition), slope = 1.0 - n.y, near = smoothstep(900.0, 80.0, dist), lum = dot(b, vec3(0.3, 0.59, 0.11)), green = smoothstep(0.002, 0.018, b.g - max(b.r, b.b * 1.02)), wood = smoothstep(0.8, 2.6, vT), L = large(vW), y = vW.y;
          float sable = smoothstep(0.17, 0.30, lum) * (1.0 - green) * smoothstep(5.0, 3.2, y) * smoothstep(0.20, 0.10, slope) * mix(0.12, 1.0, L), vase = (1.0 - L) * smoothstep(2.5, 1.7, y + 0.5 * (vnoise(qt * 0.11) - 0.5)) * (1.0 - sable) * smoothstep(0.25, 0.12, slope), roc = max(smoothstep(0.15, 0.30, slope) * (1.0 - 0.8 * green * smoothstep(2.0, 4.0, y)), smoothstep(7.0, 4.0, y + 2.0 * green) * L) * (1.0 - sable) * (1.0 - vase) * (1.0 - wood);
          vec2 qa = vW.zy, qb = vW.xy; float wx = smoothstep(0.35, 0.65, abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4)); vec3 bump = vec3(0.0); float cav = 0.0, touffe = 0.5;
          vec2 S[3] = vec2[3](vec2(1.0 / 61.0, 1.0 / 47.0), vec2(1.0 / 17.0, 1.0 / 13.0), vec2(1.0 / 4.3, 1.0 / 3.6)); float K[3] = float[3](0.75, 0.85, 0.7);
          for (int i = 0; i < 3; i++) { if (i == 2 && dist > 500.0) break; float k = K[i] * (i == 2 ? smoothstep(500.0, 160.0, dist) : 1.0); vec2 of = vec2(0.37, 0.21) * float(i); vec4 g = texture(uSol, qt * S[i].x * 1.3 + of); if (i == 1) touffe = g.b; float w = (1.0 - roc) * k * mix(0.42, 0.10, max(sable, vase)); bump -= w * vec3((g.r - 0.5) * 2.0, 0.0, (g.g - 0.5) * 2.0); cav += w * 0.8 * (g.a - 0.5);
            if (roc > 0.01) { vec4 a = texture(uRoc, qa * S[i] + of), c = texture(uRoc, qb * S[i] + of), t = texture(uRoc, qt * S[i].x + of); float up = smoothstep(0.55, 0.85, n.y); vec4 m = mix(mix(c, a, wx), t, up); bump -= roc * k * mix(mix(vec3(c.r - 0.5, c.g - 0.5, 0.0), vec3(0.0, a.g - 0.5, a.r - 0.5), wx), vec3(t.r - 0.5, 0.0, t.g - 0.5), up) * 2.0; cav += roc * k * (m.a - 0.5); } }
          float mou = 0.0, gros = fbm(qt * 0.035), fin = fbm(qt * 0.55 + 3.0); vec3 photo = b;
          // prairie, puis lande rase et fougères au bord de la mer
          vec3 pre = mix(vec3(0.060, 0.098, 0.024), vec3(0.155, 0.165, 0.058), smoothstep(0.35, 0.68, fin * 0.6 + gros * 0.4)) * (0.55 + 5.2 * min(lum, 0.16)); float lande = L * smoothstep(20.0, 9.0, y) * smoothstep(0.42, 0.58, gros + 0.35 * (touffe - 0.4)) * smoothstep(0.02, 0.09, slope); pre = mix(pre, mix(vec3(0.135, 0.085, 0.045), vec3(0.165, 0.075, 0.115), smoothstep(0.46, 0.60, fbm(qt * 0.21 + 60.0))), lande * 0.75);
          float chroma = max(b.r, max(b.g, b.b)) - min(b.r, min(b.g, b.b)), route = smoothstep(0.045, 0.018, chroma) * smoothstep(0.10, 0.17, lum) * smoothstep(2.0, 3.0, y); b = mix(mix(pre, photo * 1.05, 0.22), photo * 0.95, route); b *= 0.80 + 0.40 * mix(0.5, vnoise(qt * 5.0), smoothstep(150.0, 40.0, dist));
          if (wood < 0.5) b = mix(b, vec3(0.030, 0.040, 0.014), 0.75 * smoothstep(0.075, 0.035, lum) * (1.0 - route)); // sous-bois
          float humide = smoothstep(1.3, 0.2, y); vec3 sab = mix(vec3(0.56, 0.49, 0.375), photo * 1.25, 0.45); sab = mix(sab, sab * vec3(0.52, 0.50, 0.47), humide); sab = mix(sab, vec3(0.07, 0.055, 0.025), smoothstep(0.35, 0.0, abs(y - 1.9 - 0.8 * (gros - 0.45))) * smoothstep(0.50, 0.62, fin) * 0.75); b = mix(b, sab, sable);
          b = mix(b, mix(vec3(0.115, 0.100, 0.078), vec3(0.185, 0.165, 0.130), fin) * mix(vec3(1.0), vec3(0.75, 0.95, 0.55), smoothstep(0.5, 0.65, gros)), vase);
          if (roc > 0.01) { float m; vec3 r = estran(vW, clamp(n.y, 0.0, 1.0), cav, m); b = mix(b, r * mix(0.70, 1.0, smoothstep(260.0, 50.0, dist)) * (0.80 + 0.40 * gros), roc); mou = m * roc; } mou = max(mou, max(vase * 0.45, sable * humide)); b *= clamp(1.0 + cav * 1.0, 0.32, 1.5); n = normalize(n + bump * mix(0.5, 1.0, near) * mix(1.0, 0.75, roc));
          if (wood > 0.0) { float raide = smoothstep(0.30, 0.55, slope); vec2 fv = wx > 0.5 ? qa : qb; float crown = mix(fbm(qt * 0.34), fbm(fv * 0.34), raide), leaf = mix(fbm(qt * 2.1), fbm(fv * 2.1), raide), hole = smoothstep(0.62, 0.30, crown); vec3 fo = mix(vec3(0.024, 0.042, 0.012), vec3(0.100, 0.140, 0.036), smoothstep(0.25, 0.8, crown * 0.6 + leaf * 0.5)) * (0.7 + 4.0 * min(lum, 0.14)); fo *= mix(1.0, 0.42 + 0.5 * smoothstep(0.35, 0.65, crown), raide); b = mix(b, fo * (1.0 - 0.55 * hole), wood); n = normalize(n + wood * near * vec3(crown - 0.48, 0.35, leaf - 0.48) * 1.5); }
          vec2 rl = relief(vW.xz); float nl = max(dot(n, uSunDir), 0.0) * rl.x * smoothstep(-0.08, 0.10, dot(n0, uSunDir)), open = rl.y * clamp(1.0 + cav * 0.9, 0.35, 1.25); vec3 c = b * (uAmb * (0.55 + 0.45 * n.y) * 1.25 * mix(0.35, 1.0, open) + uSunCol * nl * 1.5 + uSunCol * vec3(1.0, 0.88, 0.66) * (0.05 + 0.10 * max(-n.x * uSunDir.x - n.z * uSunDir.z, 0.0)) * open);
          if (mou > 0.0) { vec3 V = (vW - cameraPosition) / dist, r = reflect(V, normalize(mix(n, n0, max(vase, sable) * 0.8))); r.y = abs(r.y); float f = 0.03 + 0.75 * pow(1.0 - max(dot(-V, n), 0.0), 5.0); c += mou * (skyLod(r, 3.0).rgb * f * open + uSunCol * pow(max(dot(r, uSunDir), 0.0), 80.0) * 0.4 * rl.x); }
          o = vec4(aerial(c, vW, cameraPosition), 1.0); }`;

interface Chunk { i: number; j: number; cx: number; cz: number; land: boolean; lod: number; mesh: THREE.Mesh | null; cache: Map<number, THREE.BufferGeometry> }

/** Relief réel découpé en dalles, photo aérienne IGN et roche calcaire procédurale de près. */
export class Coast {
  readonly group = new THREE.Group(); private chunks: Chunk[] = []; private base = new THREE.Texture(); private mats: THREE.ShaderMaterial[] = []; private tiles = new Map<string, { tex: THREE.Texture | null; used: number }>();
  constructor(private t: Terrain, private sky: Sky, private url: (p: string) => string, private aniso: number, private rock: [number, number, number][], r: THREE.WebGLRenderer) {
    this.roc = [rockTexture(r, 'falaise'), rockTexture(r, 'sol')];
    const S = t.info.size / CH, m = (t.info.n - 1) / CH;
    for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
      let land = false; for (let b = 0; b <= m && !land; b += 2) for (let a = 0; a <= m; a += 2) if (t.h[(j * m + b) * t.info.n + i * m + a] > 0) { land = true; break; }
      this.chunks.push({ i, j, cx: (i + 0.5) * S - t.info.size / 2, cz: (j + 0.5) * S - t.info.size / 2, land, lod: -1, mesh: null, cache: new Map() });
    }
  }
  /** Rend la mémoire graphique au changement de zone. */
  dispose() { for (const c of this.chunks) for (const g of c.cache.values()) g.dispose(); for (const v of this.tiles.values()) v.tex?.dispose(); this.tiles.clear(); this.gone = true; for (const t of this.roc) t.dispose(); this.base.dispose(); for (const m of this.mats) m.dispose(); }
  private roc: THREE.WebGLRenderTarget[]; private gone = false; /** pas du relief rapporté à celui de Marseille */ private get fine() { return 22528 / this.t.info.size * 0.8; }
  private async texture(path: string) {
    const q = await fetch(this.url(path)); if (!q.ok) throw new Error(path); const x = new THREE.Texture(await createImageBitmap(await q.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }) as unknown as HTMLImageElement);
    x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = this.aniso; x.flipY = false; x.needsUpdate = true; return x;
  }
  private sols: Uint8Array | null = null; private cote = 0; /** pierre de près, partagée avec les blocs du rivage */ get pierre() { return this.roc[0].texture; }
  /** Garde de la photo aérienne ce qui sert à poser rochers et buissons : 1 roche, 2 végétation, 3 sable. */
  private lire(img: ImageBitmap) {
    const n = this.cote = img.width, x = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, n, n).data, s = this.sols = new Uint8Array(n * n);
    for (let i = 0, k = 0; i < s.length; i++, k += 4) { const r = d[k], g = d[k + 1], b = d[k + 2], l = r * 0.3 + g * 0.59 + b * 0.11; s[i] = g > Math.max(r, b * 1.02) + 2 ? 2 : l > 148 ? 3 : l > 52 ? 1 : 0; }
  }
  sol(x: number, z: number) { const n = this.cote, i = Math.floor((x / this.t.info.size + 0.5) * n), j = Math.floor((z / this.t.info.size + 0.5) * n); return this.sols && i >= 0 && j >= 0 && i < n && j < n ? this.sols[j * n + i] : 0; }
  async load() {
    if (!this.t.info.tiles.length) return; // pleine mer
    this.base = await this.texture('ortho/base.webp'); if (this.t.trees) this.lire(this.base.image as unknown as ImageBitmap);
    for (let k = 0; k < 64; k++) this.mats.push(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { ...this.sky.read, uBase: { value: this.base }, uRoc: { value: this.roc[0].texture }, uSol: { value: this.roc[1].texture }, uTile: { value: this.base }, uHas: { value: 0 }, uTileBox: { value: new THREE.Vector4(k % 8, k >> 3, 0, 0) }, uWorld: { value: this.t.info.size }, uSunDir: { value: this.sky.sun }, uSunCol: { value: this.sky.sunColor }, uAmb: { value: this.sky.ambient }, uRock0: { value: new THREE.Vector3(...this.rock[0]) }, uRock1: { value: new THREE.Vector3(...this.rock[1]) }, uBleu: { value: this.t.trees ? 1 : 0 } },
      vertexShader: `in float tree; out float vT; out vec3 vW; out vec3 vN; void main(){ vW = position; vN = normal; vT = tree; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vW; in vec3 vN; in float vT; out vec4 o; uniform sampler2D uBase, uTile, uRoc, uSol; uniform vec3 uRock0, uRock1; uniform float uBleu; uniform float uHas, uWorld; uniform vec4 uTileBox; uniform vec3 uSunDir, uSunCol, uAmb; ${SKY_READ} ${AERIAL} ${HASH} ${BRUIT} ${this.t.trees ? ESTRAN + SOLS : /* glsl */`
        void main(){ vec2 uv = vW.xz / uWorld + 0.5; vec3 b = texture(uBase, uv).rgb; if (uHas > 0.0) b = mix(b, texture(uTile, clamp(uv * 8.0 - uTileBox.xy, 0.001, 0.999)).rgb, uHas);
          if (uMir > 0.5 && vW.y < 0.0) discard;
          vec3 n = normalize(vN), gn = normalize(cross(dFdx(vW), dFdy(vW))); gn *= sign(dot(gn, cameraPosition - vW)); n = normalize(mix(n, gn, 0.85 * smoothstep(0.12, 0.40, n.y - gn.y) * smoothstep(3000.0, 900.0, distance(vW, cameraPosition)))); vec3 n0 = n; float dist = distance(vW, cameraPosition), slope = 1.0 - n.y, near = smoothstep(1500.0, 120.0, dist);
          float lum = dot(b, vec3(0.3, 0.59, 0.11)); float green = smoothstep(0.0, 0.03, b.g - max(b.r, b.b * 1.02)), wood = smoothstep(0.8, 2.6, vT), rk = max(smoothstep(0.14, 0.40, slope) * (1.0 - 0.55 * green), smoothstep(0.30, 0.50, slope)) * (1.0 - wood);
          // roche : bancs et diaclases à trois échelles sur les pentes, pierrier et touffes sur les replats
          vec2 qa = vW.zy, qb = vW.xy, qt = vW.xz; float wx = smoothstep(0.35, 0.65, abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4)); vec4 F[3], G = vec4(0.0); vec3 bump = vec3(0.0); float cav = 0.0, hue = 0.0, fine;
          vec2 L[3] = vec2[3](vec2(1.0 / 170.0, 1.0 / 120.0), vec2(1.0 / 37.0, 1.0 / 29.0), vec2(1.0 / 7.3, 1.0 / 6.1)); float K[3] = float[3](1.0, 0.68, 0.5);
          for (int i = 0; i < 3; i++) { if (i == 2 && dist > 700.0) break; float k = K[i] * (i == 2 ? smoothstep(700.0, 250.0, dist) : 1.0); vec2 of = vec2(0.37, 0.21) * float(i);
            if (rk > 0.01) { vec4 a = texture(uRoc, qa * L[i] + of), c = texture(uRoc, qb * L[i] + of); bump -= rk * k * (vec3(0.0, (a.g - 0.5) * 2.0, (a.r - 0.5) * 2.0) * wx + vec3((c.r - 0.5) * 2.0, (c.g - 0.5) * 2.0, 0.0) * (1.0 - wx)); vec4 m = mix(c, a, wx); cav += rk * k * (m.a - 0.5); hue += rk * k * (m.b - 0.45); }
            if (rk < 0.99) { vec4 g = texture(uSol, qt * L[i].x * 1.7 + of); float w = (1.0 - rk) * k * (1.0 - 0.75 * wood); bump -= w * 0.75 * vec3((g.r - 0.5) * 2.0, 0.0, (g.g - 0.5) * 2.0); cav += w * 0.8 * (g.a - 0.5); if (i == 1) G = g; } }
          fine = 0.48 + cav * 0.5; vec3 lime = mix(uRock0, uRock1, smoothstep(-0.55, 0.75, hue)); b.b = min(b.b, mix(1.0, max(b.g, b.r) * 0.96, uBleu)); lime = mix(lime, lime * vec3(1.12, 0.92, 0.74), 0.55 * smoothstep(0.52, 0.72, texture(uSol, vec2(qt.x + qt.y, vW.y * 0.35) / 410.0).b));
          b = mix(b * 1.12, lime * (0.60 + 0.78 * lum / 0.42), rk * mix(0.55, 0.80, near)); b *= clamp(1.0 + cav * 0.95, 0.32, 1.5);
          n = normalize(n + bump * mix(0.55, 1.0, near));
          if (wood > 0.0) { // couvert : houppiers, creux d'ombre, feuillage de près
            vec2 fq = vW.xz * 0.34 + vW.y * 0.21; float crown = fbm(fq), leaf = fbm(vW.xz * 2.1 + vW.yy * 1.7), hole = smoothstep(0.62, 0.30, crown); vec3 fo = mix(vec3(0.030, 0.052, 0.016), vec3(0.120, 0.165, 0.045), smoothstep(0.25, 0.8, crown * 0.6 + leaf * 0.5)) * (0.7 + 1.5 * lum / 0.42); b = mix(b, mix(b * 0.9, fo, 0.72) * (1.0 - 0.45 * hole), wood);
            n = normalize(n + wood * near * vec3(crown - 0.48, 0.35, leaf - 0.48) * 1.5); }
          // frange noire des embruns au ras de l'eau
          float wet = smoothstep(2.6 + 1.2 * fine, 0.7, vW.y) * (1.0 - wood); b *= mix(1.0, 0.34, wet * smoothstep(0.02, 0.2, slope + 0.1)); b = mix(b, b * vec3(0.75, 0.95, 0.65), wet * 0.5);
          vec2 rl = relief(vW.xz); float nl = max(dot(n, uSunDir), 0.0) * rl.x * smoothstep(-0.08, 0.10, dot(n0, uSunDir)), open = rl.y * clamp(1.0 + cav * 0.9, 0.35, 1.25); vec3 c = b * (uAmb * (0.55 + 0.45 * n.y) * 1.25 * mix(0.35, 1.0, open) + uSunCol * nl * 1.55 + uSunCol * (0.05 + 0.13 * max(-n.x * uSunDir.x - n.z * uSunDir.z, 0.0)) * open);
          o = vec4(aerial(c, vW, cameraPosition), 1.0); }`}`,
    }));
  }
  private build(c: Chunk, lod: number) {
    const g0 = c.cache.get(lod); if (g0) return g0;
    const n = this.t.info.n, m = (n - 1) / CH, s = 1 << lod, k = m / s, w = k + 1, H = this.t.h, st = this.t.step, half = this.t.info.size / 2, x0 = c.i * m, z0 = c.j * m;
    const F = this.t.trees, leaf = (a: number, b: number) => { if (!F || a < 3 || b < 3 || a >= n - 3 || b >= n - 3) return 0; const q = b * n + a, v = F[q]; if (lod || !v) return v * 0.92; let m = v; for (let e = 1; e < 4; e++) m = Math.min(m, F[q - e], F[q + e], F[q - e * n], F[q + e * n]); return m > 3 ? m * 0.62 : 0; };
    const pos = new Float32Array((w * w + 4 * w) * 3), nor = new Float32Array(pos.length), tree = new Float32Array(pos.length / 3), W = this.t.trees, idx = new Uint32Array(k * k * 6 + 4 * (w - 1) * 12), at = (a: number, b: number) => H[(b < 0 ? 0 : b >= n ? n - 1 : b) * n + (a < 0 ? 0 : a >= n ? n - 1 : a)] * 0.1 + leaf(a, b); let q0 = 0;
    for (let b = 0, i = 0; b < w; b++) for (let a = 0; a < w; a++, i += 3) {
      const X = x0 + a * s, Z = z0 + b * s, y = at(X, Z), e = Math.max(1, s >> 1), dx = (at(X - e, Z) - at(X + e, Z)) / (2 * e * st), dz = (at(X, Z - e) - at(X, Z + e)) / (2 * e * st), l = Math.sqrt(dx * dx + 1 + dz * dz);
      pos[i] = X * st - half; pos[i + 1] = y > 0 ? y : Math.max(y * 1.4 - 0.5, -9); pos[i + 2] = Z * st - half; nor[i] = dx / l; nor[i + 1] = 1 / l; nor[i + 2] = dz / l; if (W) tree[i / 3] = leaf(X, Z) && W[Math.min(n - 1, Z) * n + Math.min(n - 1, X)] * 0.92;
    }
    for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) { const p = b * w + a, q = p + 1, r = p + w, t = r + 1; if (pos[p * 3 + 1] < -2 && pos[q * 3 + 1] < -2 && pos[r * 3 + 1] < -2 && pos[t * 3 + 1] < -2) continue; idx[q0++] = p; idx[q0++] = r; idx[q0++] = q; idx[q0++] = q; idx[q0++] = r; idx[q0++] = t; }
    // jupes contre les fentes entre niveaux de détail
    const base = w * w, drop = 6 * s, edge = [(i: number) => i, (i: number) => (w - 1) * w + i, (i: number) => i * w, (i: number) => i * w + w - 1];
    edge.forEach((f, e) => { for (let i = 0; i < w; i++) { const p = f(i), q = base + e * w + i; pos[q * 3] = pos[p * 3]; pos[q * 3 + 1] = pos[p * 3 + 1] - drop; pos[q * 3 + 2] = pos[p * 3 + 2]; nor.copyWithin(q * 3, p * 3, p * 3 + 3); tree[q] = tree[p]; if (i < w - 1 && pos[p * 3 + 1] > 0) { const p2 = f(i + 1); idx.set([p, q, p2, p2, q, q + 1, p, p2, q, p2, q + 1, q], q0); q0 += 12; } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('tree', new THREE.BufferAttribute(tree, 1)); g.setIndex(new THREE.BufferAttribute(idx.slice(0, q0), 1)); g.computeBoundingSphere(); c.cache.set(lod, g); return g;
  }
  /** Ajuste niveaux de détail et photos chargées ; au plus `budget` dalles reconstruites par appel. */
  update(x: number, z: number, budget = 1) {
    const S = this.t.info.size / CH; let left = budget; const near = this.t.info.size < 15000 ? 0.62 : 1;
    for (const c of this.chunks) {
      if (!c.land) continue; const d = Math.max(0, Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z)) - S / 2), r = d * this.fine, want = r < 700 ? 0 : r < 2400 ? 1 : r < 6000 ? 2 : 3;
      if (c.mesh) c.mesh.renderOrder = 1 + d * 1e-5;
      if (want !== c.lod && left > 0) {
        left--; const g = this.build(c, want); c.lod = want;
        if (!c.mesh) { c.mesh = new THREE.Mesh(g, this.mats[(c.j >> 1) * 8 + (c.i >> 1)]); c.mesh.matrixAutoUpdate = false; this.group.add(c.mesh); } else c.mesh.geometry = g;
        for (const [k, v] of c.cache) if (k === 0 && k !== want && d > 2500) { v.dispose(); c.cache.delete(k); }
      }
    }
    const T = this.t.info.size / 8;
    for (const id of this.t.info.tiles) {
      const i = +id[1], j = +id[0], cx = (i + 0.5) * T - this.t.info.size / 2, cz = (j + 0.5) * T - this.t.info.size / 2, d = Math.max(0, Math.max(Math.abs(cx - x), Math.abs(cz - z)) - T / 2), cur = this.tiles.get(id), u = this.mats[j * 8 + i].uniforms;
      if (d < 3800 * near && !cur) { this.tiles.set(id, { tex: null, used: 0 }); this.texture(`ortho/${id}.webp`).then(x => { if (this.gone) { x.dispose(); return; } this.tiles.set(id, { tex: x, used: 0 }); u.uTile.value = x; }).catch(() => this.tiles.delete(id)); }
      else if (cur?.tex && d > 6500 * near) { u.uHas.value = 0; u.uTile.value = this.base; cur.tex.dispose(); this.tiles.delete(id); }
      if (cur?.tex && u.uHas.value < 1) u.uHas.value = Math.min(1, (u.uHas.value as number) + 0.04);
    }
  }
}

/** Vraies emprises de la BD TOPO, extrudées à leur hauteur, façades et fenêtres procédurales. */
export async function buildCity(sky: Sky, t: Terrain, url: string) {
  const raw = await inflate(url), v = new DataView(raw.buffer), n = v.getUint32(0, true), group = new THREE.Group(), T = t.info.size / 8, r = rng(11);
  const cells = new Map<number, { p: number[]; n: number[]; c: number[]; i: number[] }>(); let o = 4; const walls = [[.80, .72, .60], [.86, .80, .70], [.74, .64, .52], [.88, .85, .79], [.78, .66, .55], [.70, .68, .64]];
  for (let b = 0; b < n; b++) {
    const cx = v.getFloat32(o, true), cz = v.getFloat32(o + 4, true), y = v.getUint16(o + 8, true) / 10, h = v.getUint16(o + 10, true) / 10, rc = [v.getUint8(o + 12) / 255, v.getUint8(o + 13) / 255, v.getUint8(o + 14) / 255].map(x => x ** 2.2 * 1.25), m = v.getUint8(o + 15); o += 16;
    const fort = t.info.places.some(p => /d.If$/.test(p.name) && Math.hypot(p.x - cx, p.z - cz) < 220); const pts: THREE.Vector2[] = []; for (let i = 0; i < m; i++, o += 4) pts.push(new THREE.Vector2(cx + v.getInt16(o, true) / 10, cz + v.getInt16(o + 2, true) / 10));
    const key = Math.floor((cz + t.info.size / 2) / T) * 8 + Math.floor((cx + t.info.size / 2) / T); let g = cells.get(key); if (!g) cells.set(key, g = { p: [], n: [], c: [], i: [] });
    const w = walls[(r() * walls.length) | 0], k = 0.8 + r() * 0.25, id = fort ? -1 : r(), y0 = y - 3, y1 = y + h; let ccw = THREE.ShapeUtils.area(pts); if (ccw < 0) { pts.reverse(); ccw = -ccw; }
    let run = 0; for (let i = 0; i < m; i++) { const a = pts[i], c = pts[(i + 1) % m], L = Math.hypot(c.x - a.x, c.y - a.y); if (L < 0.2) continue; const nx = (c.y - a.y) / L, nz = -(c.x - a.x) / L, s = g.p.length / 3; g.p.push(a.x, y0, a.y, c.x, y0, c.y, c.x, y1, c.y, a.x, y1, a.y); for (let q = 0; q < 4; q++) { g.n.push(nx, 0, nz); g.c.push(w[0] * k, w[1] * k, w[2] * k, id); } g.i.push(s, s + 2, s + 1, s, s + 3, s + 2); run += L; }
    const s = g.p.length / 3; for (const p of pts) { g.p.push(p.x, y1, p.y); g.n.push(0, 1, 0); g.c.push(rc[0], rc[1], rc[2], id); } for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) g.i.push(s + f[0], s + f[2], s + f[1]);
  }
  const mat = new THREE.ShaderMaterial({ 
    glslVersion: THREE.GLSL3, uniforms: { ...sky.read, uSunDir: { value: sky.sun }, uSunCol: { value: sky.sunColor }, uAmb: { value: sky.ambient }, uNight: { value: 0 } },
    vertexShader: `in vec4 tint; out vec3 vW; out vec3 vN; out vec4 vC; void main(){ vW = position; vN = normal; vC = tint; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`precision highp float; in vec3 vW; in vec3 vN; in vec4 vC; out vec4 o; uniform vec3 uSunDir, uSunCol, uAmb; uniform float uNight; ${SKY_READ} ${AERIAL} ${HASH}
      void main(){ vec3 b = vC.rgb, n = normalize(vN); vec3 em = vec3(0.0); float dist = distance(vW, cameraPosition), lod = smoothstep(2600.0, 700.0, dist);
        if (vC.a < -0.5) { if (n.y < 0.5) { vec2 f = vec2(dot(vW.xz, vec2(-n.z, n.x)) / 1.1, vW.y / 0.55); f.x += 0.5 * mod(floor(f.y), 2.0); vec2 m = fract(f); b = vec3(0.70, 0.61, 0.46) * (0.82 + 0.3 * h21(floor(f))) * (1.0 - 0.22 * step(m.y, 0.08) - 0.22 * step(m.x, 0.05)); vec2 e = vec2(dot(vW.xz, vec2(-n.z, n.x)) / 7.0, vW.y / 6.0); vec2 q = fract(e) - 0.5; b *= 1.0 - 0.75 * step(abs(q.x), 0.035) * step(abs(q.y), 0.12); } }
        else if (n.y < 0.5) { vec2 f = vec2(dot(vW.xz, vec2(-n.z, n.x)) / 2.9, vW.y / 3.1), id = floor(f), q = fract(f); float win = smoothstep(0.26, 0.31, q.x) * smoothstep(0.74, 0.69, q.x) * smoothstep(0.2, 0.25, q.y) * smoothstep(0.86, 0.81, q.y), h = h21(id + vC.a * 91.0); vec3 g = mix(vec3(0.10, 0.12, 0.14), vec3(0.42, 0.45, 0.42), step(0.55, h)); b = mix(b * 0.93, mix(b, g, win), lod); b *= 0.9 + 0.2 * fbm(vW.xy * 0.2 + vC.a * 40.0);
          em = vec3(1.0, 0.66, 0.32) * win * step(0.8, h21(id * 1.7 + vC.a * 13.0)) * uNight * 0.55 * mix(0.45, 1.0, lod) + vec3(1.0, 0.6, 0.28) * 0.035 * uNight; }
        if (uMir > 0.5 && vW.y < 0.0) discard; vec2 rl = relief(vW.xz); vec3 c = b * (uAmb * (0.62 + 0.38 * n.y) * 1.15 * mix(0.5, 1.0, rl.y) + uSunCol * max(dot(n, uSunDir), 0.0) * 1.4 * rl.x + uSunCol * (0.05 + 0.10 * max(-dot(n, uSunDir), 0.0))) + em; o = vec4(aerial(c, vW, cameraPosition), 1.0); }`,
  });
  for (const g of cells.values()) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); q.setAttribute('tint', new THREE.Float32BufferAttribute(g.c, 4)); q.setIndex(g.i); const mesh = new THREE.Mesh(q, mat); mesh.matrixAutoUpdate = false; mesh.renderOrder = 1; group.add(mesh); }
  return { group, mat };
}
