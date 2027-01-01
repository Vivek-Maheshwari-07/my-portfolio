import { Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { NOISE } from './glsl';
import type { LandUniforms } from './land';

/** The cold sea: dark water, moving waves, foam at the shore, ice floes in the far north. */
export function makeSea(U: LandUniforms, opts: { floes?: boolean; deep?: [number, number, number]; shallow?: [number, number, number]; map?: boolean } = {}) {
  const floes = opts.floes !== false;
  const v3 = (c: [number, number, number]) => `vec3(${c.map((x) => x.toFixed(4)).join(', ')})`;
  const deep = v3(opts.deep ?? [0.01, 0.021, 0.028]), shallow = v3(opts.shallow ?? [0.035, 0.07, 0.075]);
  // the old-map face of the sea: parchment, ink ripples along the coast, rhumb lines from two roses; uMap blends it in
  const map = !!opts.map;
  const mapU = { uMap: { value: 0 }, uMapExp: { value: 1 } };
  const geo = new PlaneGeometry(3000, 3000, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0, envMapIntensity: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, mapU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uNormalTex;
        uniform float uWorld, uHS, uHMin, uHMax, uTime, uMap, uMapExp;
        vec3 mapCol = vec3(0.0);
        varying vec3 vW;
        ${NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 tuv = vW.xz / uWorld + 0.5;
        bool inMap = tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0;
        float th = inMap ? texture2D(uNormalTex, tuv).a * (uHMax - uHMin) + uHMin : uHMin;
        float lat = clamp(1.0 - tuv.y, 0.0, 1.3);
        float camD = distance(cameraPosition, vW);

        vec3 deep = ${deep}, shallow = ${shallow};
        vec3 col = mix(deep, shallow, smoothstep(-0.05, 0.0, th));
        float surf = ln_fbm3(vW.xz * 0.9 + vec2(uTime * 0.18, -uTime * 0.11));
        float foam = smoothstep(-0.014, 0.0, th) * smoothstep(0.4, 0.7, surf);
        ${floes ? 'float floes = smoothstep(0.66, 0.68, ln_fbm3(vW.xz * 0.3 + 7.0)) * smoothstep(0.84, 1.0, lat) * (1.0 - smoothstep(1.1, 1.2, lat)) * smoothstep(-0.03, -0.08, th);' : 'float floes = 0.0;'}
        float white = max(foam * 0.85, floes);
        col = mix(col, vec3(0.72, 0.79, 0.85), white);
        float tRough = mix(0.05, 0.65, white);
        diffuseColor.rgb = col;
        ${map ? /* glsl */ `{
          vec2 P = vW.xz;
          vec2 eg = min(tuv, 1.0 - tuv);
          float edge = inMap ? smoothstep(0.0, 0.12, min(eg.x, eg.y)) : 0.0;
          float d = mix(9.0, max(0.0, -th) * uHS, edge); // th is in height units; uHS makes it world depth
          float stain = ln_fbm3(P * 0.012 + 3.0), fib = ln_fbm3(P * 0.3 + 11.0);
          vec3 parch = vec3(0.80, 0.70, 0.52) * (0.86 + 0.16 * stain + 0.05 * fib);
          vec3 ink = vec3(0.09, 0.07, 0.05), rust = vec3(0.50, 0.09, 0.05);
          // the shallows tinted, and ripple lines drawn out from the coast, closer together near the shore
          parch = mix(parch, parch * vec3(0.88, 0.91, 0.9), smoothstep(0.9, 0.0, d));
          float r = sqrt(d) * 4.2;
          float fr = abs(fract(r) - 0.5), fw = fwidth(r);
          float rip = smoothstep(0.5 - fw * 1.6 - 0.025, 0.5 - fw * 0.3, fr) * smoothstep(3.2, 0.6, d) * step(0.03, d);
          float coast = smoothstep(0.32, 0.05, d);
          // rhumb lines: sixteen rays from each of two roses out in the sea
          float rh = 0.0;
          for (int k = 0; k < 2; k++) {
            vec2 c = k == 0 ? vec2(-170.0, 120.0) : vec2(175.0, -135.0);
            vec2 q = P - c;
            float L = length(q);
            float a = atan(q.y, q.x) * 16.0 / 6.2831853;
            float ray = (0.5 - abs(fract(a) - 0.5)) * 6.2831853 / 16.0 * L;
            rh = max(rh, (1.0 - smoothstep(0.0, 0.25 + camD * 0.0011, ray)) * smoothstep(620.0, 80.0, L) * smoothstep(4.0, 12.0, L));
          }
          mapCol = parch;
          mapCol = mix(mapCol, ink, rip * 0.72);
          mapCol = mix(mapCol, rust, rh * 0.4 * (1.0 - coast));
          mapCol = mix(mapCol, ink, coast * 0.8);
        }` : ''}`)
      .replace('#include <opaque_fragment>', map ? 'outgoingLight = mix(outgoingLight, mapCol * uMapExp, uMap);\n#include <opaque_fragment>' : '#include <opaque_fragment>')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        vec2 wp = vW.xz * 0.45;
        float t = uTime;
        float e = 0.06;
        float w0 = ln_fbm3(wp + vec2(t * 0.06, t * 0.04)) + 0.5 * ln_fbm3(wp * 2.3 - vec2(t * 0.1, -t * 0.07));
        float wx = ln_fbm3(wp + vec2(e, 0.0) + vec2(t * 0.06, t * 0.04)) + 0.5 * ln_fbm3((wp + vec2(e, 0.0)) * 2.3 - vec2(t * 0.1, -t * 0.07));
        float wz = ln_fbm3(wp + vec2(0.0, e) + vec2(t * 0.06, t * 0.04)) + 0.5 * ln_fbm3((wp + vec2(0.0, e)) * 2.3 - vec2(t * 0.1, -t * 0.07));
        float amp = 0.22 / (1.0 + camD * 0.012) * (1.0 - floes);
        vec3 nSea = normalize(vec3(-(wx - w0) / e * amp, 1.0, -(wz - w0) / e * amp));
        normal = normalize((viewMatrix * vec4(nSea, 0.0)).xyz);`);
  };
  mat.customProgramCacheKey = () => `north-sea-v3-${floes}-${deep}-${shallow}-${map}`;
  const sea = new Mesh(geo, mat);
  sea.receiveShadow = true;
  sea.position.y = 0.02;
  sea.userData.map = mapU;
  return sea;
}
