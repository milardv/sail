/** Granit breton étagé par la marée : goémon, balanes, lichen noir, lichens jaunes et gris. Demande HASH. `large` : 1 face à l'océan, 0 au fond de la ria. */
export const ESTRAN = /* glsl */`
float large(vec3 p){ return smoothstep(-900.0, -100.0, p.z); }
vec3 estran(vec3 p, float up, float cav, out float mouille){
  float a = fbm(p.xz * 0.31 + p.y * 0.23), b = fbm(p.zx * 1.7 + p.y * 1.3 + 9.0), g = vnoise(p.xz * 13.0 + p.y * 17.0), y = p.y + (a - 0.47) * 1.5 + (b - 0.47) * 0.7, L = large(p);
  vec3 r = mix(vec3(0.235, 0.222, 0.205), vec3(0.50, 0.465, 0.415), smoothstep(0.25, 0.72, a * 0.55 + b * 0.45)); r = mix(r, r * vec3(1.14, 0.95, 0.86), smoothstep(0.45, 0.65, fbm(p.xz * 0.09 + 31.0))); r *= 0.86 + 0.26 * g;
  r = mix(r, vec3(0.455, 0.475, 0.385), 0.55 * smoothstep(0.50, 0.66, fbm(p.xz * 0.9 + p.y * 0.8 + 50.0)) * smoothstep(3.0, 5.0, y)); // ramaline
  r = mix(r, vec3(0.50, 0.315, 0.050) * (0.75 + 0.5 * g), 0.80 * smoothstep(0.50, 0.57, (0.5 * fbm(p.zx * 2.1 + p.y * vec2(1.9, -1.4) + 77.0) + 0.5 * fbm(p.xz * 1.9 + p.y * vec2(-0.6, 2.3) + 21.0))) * smoothstep(0.40, 0.58, a) * smoothstep(2.2, 2.9, y) * smoothstep(8.5, 4.5, y) * mix(0.25, 1.0, L)); // xanthorie
  float noir = smoothstep(1.35, 1.7, y) * smoothstep(3.0, 2.2, y); r = mix(r, vec3(0.040, 0.039, 0.036) * (0.8 + 0.6 * g), noir * 0.86);
  float bal = smoothstep(1.75, 1.4, y); r = mix(r, mix(vec3(0.235, 0.215, 0.180), vec3(0.40, 0.375, 0.33), smoothstep(0.42, 0.72, 0.5 * g + 0.5 * vnoise(p.zx * 37.0 + p.y * vec2(41.0, 29.0)))) * 0.85, bal * 0.70 * smoothstep(0.30, 0.55, b + 0.12));
  float goe = smoothstep(1.05, 0.62, y); vec3 algue = mix(vec3(0.045, 0.036, 0.010), vec3(0.150, 0.110, 0.022), fbm(p.xz * vec2(5.0, 5.0) + p.y * 3.0)); algue = mix(algue, vec3(0.085, 0.140, 0.020), smoothstep(0.55, 0.68, fbm(p.xz * 0.6 + 12.0)) * 0.7); r = mix(r, algue, goe * mix(0.55, 0.92, up));
  mouille = smoothstep(1.5, 0.5, y); return r; }
`;
