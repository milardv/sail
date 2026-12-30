/** Fragments GLSL partagés : ciel panoramique, perspective aérienne, bruit. */
export const SKY_MAP = /* glsl */`
vec2 skyUv(vec3 d){ float e = asin(clamp(d.y, 0.0, 1.0)) / 1.5707963; return vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, sqrt(e)); }
vec3 skyDir(vec2 uv){ float e = uv.y * uv.y * 1.5707963, a = (uv.x - 0.5) * 6.2831853; return vec3(sin(a) * cos(e), sin(e), -cos(a) * cos(e)); }
`;
export const SKY_READ = /* glsl */`
uniform sampler2D uSkyA; uniform sampler2D uSkyB; uniform float uSkyMix; uniform sampler2D uRel; uniform float uRelS, uMir;
${SKY_MAP}
/** r : soleil, g : ciel visible */ vec2 relief(vec2 p){ vec2 u = p / uRelS + 0.5; return any(greaterThan(abs(u - 0.5), vec2(0.499))) ? vec2(1.0) : textureLod(uRel, u, 0.0).rg; }
vec4 skyLod(vec3 d, float lod){ vec2 uv = skyUv(d); return mix(textureLod(uSkyA, uv, lod), textureLod(uSkyB, uv, lod), uSkyMix); }
`;
export const AERIAL = /* glsl */`
uniform float uHaze;
vec3 aerial(vec3 col, vec3 p, vec3 eye){
  vec3 v = p - eye; float d = length(v); v /= d;
  float hh = exp(-max(p.y, 0.0) / 900.0), t = 1.0 - exp(-d * uHaze * mix(0.55, 1.0, hh));
  vec3 f = skyLod(normalize(vec3(v.x, 0.035, v.z)), 5.0).rgb;
  return mix(col, f, t * vec3(0.93, 0.97, 1.0));
}`;
export const HASH = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;
export const FULL_VERT = /* glsl */`out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
