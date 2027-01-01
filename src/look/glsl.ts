// Small GLSL noise kit shared by the land and the sea. Prefixed ln_ so it never clashes with three.js chunks.
export const NOISE = /* glsl */ `
float ln_hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float ln_noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  float a = ln_hash(i), b = ln_hash(i + vec2(1.0, 0.0)), c = ln_hash(i + vec2(0.0, 1.0)), d = ln_hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float ln_fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * ln_noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s / 0.97;
}
float ln_fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * ln_noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s / 0.875;
}
`;
