/**
 * Shared GLSL for the sky dome, the sky cube map the water reflects, and the horizon haze on the
 * water: one definition, so sky, reflections and fog always agree.
 */
export const ATMOSPHERE_GLSL = /* glsl */ `
float ahash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float anoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ahash(i), ahash(i + vec2(1, 0)), f.x), mix(ahash(i + vec2(0, 1)), ahash(i + vec2(1, 1)), f.x), f.y);
}
float afbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * anoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return v;
}

// Blue gradient, pale haze at the horizon, Mie halo and a small intensely bright sun.
vec3 skyBase(vec3 d, vec3 L, float sunK, float over) {
  float h = clamp(d.y, 0.0, 1.0);
  vec3 horizon = vec3(0.55, 0.70, 0.90);
  vec3 zenith = vec3(0.045, 0.22, 0.68);
  vec3 col = mix(horizon, zenith, pow(h, 0.45));
  vec3 grey = mix(vec3(0.50, 0.53, 0.58), vec3(0.24, 0.27, 0.33), h);
  col = mix(col, grey, over);
  float cs = max(dot(d, L), 0.0);
  vec3 sunC = vec3(1.0, 0.84, 0.60);
  col += sunC * sunK * (0.10 * pow(cs, 6.0) + 0.40 * pow(cs, 40.0) + 2.0 * pow(cs, 600.0));
  col += vec3(1.0, 0.96, 0.88) * sunK * 70.0 * smoothstep(0.99991, 0.99996, cs);
  return col;
}

// Soft lit/shaded cumulus layer: density from fbm, shading from a second sample towards the sun.
vec4 skyClouds(vec3 d, vec3 L, float time, float cover, float over, float sunK) {
  if (d.y < 0.015) return vec4(0.0);
  vec2 uv = d.xz / (d.y + 0.10) * 0.9 + vec2(time * 0.0045, time * 0.0016);
  float n = afbm(uv);
  vec2 toSun = normalize(L.xz + vec2(1e-4)) * 0.07;
  float n2 = afbm(uv + toSun);
  float thr = mix(0.80, 0.36, cover);
  float dens = smoothstep(thr, thr + 0.13, n);
  float lit = 1.0 - clamp((n2 - n) * 5.0 + 0.25, 0.0, 1.0) * 0.75;
  vec3 shadow = mix(vec3(0.42, 0.50, 0.62), vec3(0.26, 0.28, 0.32), over);
  vec3 sunlit = mix(vec3(1.25, 1.18, 1.05), vec3(0.62, 0.64, 0.68), over) * (0.55 + 0.45 * sunK);
  vec3 c = mix(shadow, sunlit, lit);
  c *= 1.0 - 0.22 * dens;                                   // thick cores are darker
  float cs = max(dot(d, L), 0.0);
  c += vec3(1.0, 0.9, 0.7) * sunK * pow(cs, 8.0) * 0.5 * (dens * (1.0 - dens)) * 4.0;  // silver lining
  float a = dens * smoothstep(0.015, 0.22, d.y);
  return vec4(c, a);
}

vec3 skyColor(vec3 d, vec3 L, float time, float cover, float over, float sunK) {
  vec3 col = skyBase(d, L, sunK, over);
  vec4 cl = skyClouds(d, L, time, cover, over, sunK);
  return mix(col, cl.rgb, cl.a);
}
`;
