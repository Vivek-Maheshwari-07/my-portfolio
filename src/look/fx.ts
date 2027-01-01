import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Mesh, NormalBlending, Points, ShaderMaterial, Vector3,
  type IUniform,
} from 'three';
import { NOISE } from './glsl';
import { WIND } from './flags';

/**
 * Rising particles: chimney smoke, hot-spring steam, sparks over a fire.
 * Each particle loops forever on its own clock, so there is no CPU work per frame.
 */
export function makeRisers(origins: Vector3[], o: { per: number; rise: number; speed: number; spread: number; size: number; color: string; opacity: number; additive?: boolean; wind?: number }, time: IUniform<number>) {
  const n = origins.length * o.per;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  origins.forEach((p, k) => {
    for (let i = 0; i < o.per; i++) { const j = k * o.per + i; pos.set([p.x, p.y, p.z], j * 3); seed[j] = r(); }
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: o.additive ? AdditiveBlending : NormalBlending,
    uniforms: {
      uTime: time, uRise: { value: o.rise }, uSpeed: { value: o.speed }, uSpread: { value: o.spread }, uSize: { value: o.size },
      uPx: { value: 600 }, uColor: { value: new Color(o.color) }, uOpacity: { value: o.opacity }, uWind: { value: WIND.clone().multiplyScalar(o.wind ?? 0.6) }, uBright: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uRise, uSpeed, uSpread, uSize, uPx, uOpacity;
      uniform vec3 uWind;
      attribute float aSeed;
      varying float vA;
      void main() {
        float sc = length(modelMatrix[0].xyz);
        float life = fract(uTime * uSpeed / uRise + aSeed);
        vec3 p = position;
        p.y += life * uRise;
        p += uWind * life * life * uRise;
        p.x += sin(aSeed * 91.0 + uTime * 0.7) * uSpread * life;
        p.z += cos(aSeed * 57.0 + uTime * 0.6) * uSpread * life;
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * sc * (0.35 + life * 1.65) * uPx / -mv.z;
        vA = sin(life * 3.14159) * uOpacity * smoothstep(0.0, 0.08, life);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uBright;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(uColor * uBright, smoothstep(0.5, 0.0, d) * vA);
      }`,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms: mat.uniforms };
}

/** Flames: camera-facing quads with a noise-licked teardrop, drawn additive so they glow through the tone mapping. */
export function makeFlames(spots: { pos: Vector3; size: number }[], time: IUniform<number>) {
  const n = spots.length;
  const center = new Float32Array(n * 12), corner = new Float32Array(n * 8), size = new Float32Array(n * 4), seed = new Float32Array(n * 4);
  const idx: number[] = [];
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  spots.forEach((s, k) => {
    for (let v = 0; v < 4; v++) {
      const j = k * 4 + v;
      center.set([s.pos.x, s.pos.y, s.pos.z], j * 3);
      corner.set(C[v], j * 2);
      size[j] = s.size;
      seed[j] = k * 0.37;
    }
    idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(center, 3));
  geo.setAttribute('aCorner', new BufferAttribute(corner, 2));
  geo.setAttribute('aSize', new BufferAttribute(size, 1));
  geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
  geo.setIndex(idx);
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: time, uBright: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec2 aCorner;
      attribute float aSize, aSeed;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        float sc = length(modelMatrix[0].xyz);
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        mv.xy += vec2(aCorner.x * 0.5, aCorner.y * 0.8 + 0.7) * aSize * sc;
        gl_Position = projectionMatrix * mv;
        vUv = aCorner * 0.5 + 0.5;
        vSeed = aSeed;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uBright;
      varying vec2 vUv;
      varying float vSeed;
      ${NOISE}
      void main() {
        float n = ln_fbm3(vec2(vUv.x * 3.0 + vSeed * 7.0, vUv.y * 2.4 - uTime * 2.8 - vSeed));
        float w = (1.0 - vUv.y) * 0.42 + 0.04;
        float d = abs(vUv.x - 0.5 + (n - 0.5) * 0.25 * vUv.y) / w;
        float body = smoothstep(1.0, 0.35, d + (n - 0.5) * 0.7) * smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.35, vUv.y + (n - 0.5) * 0.5);
        vec3 col = mix(vec3(0.9, 0.18, 0.03), vec3(1.0, 0.62, 0.22), smoothstep(0.15, 0.75, body));
        col = mix(col, vec3(1.0, 0.93, 0.75), smoothstep(0.7, 1.0, body));
        gl_FragColor = vec4(col * body * 2.6 * uBright, body);
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, uniforms: mat.uniforms };
}
