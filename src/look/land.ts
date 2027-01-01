import {
  BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh,
  MeshStandardMaterial, RGBAFormat, ClampToEdgeWrapping, Vector3, Vector4, type IUniform, type Texture,
} from 'three';
import { NOISE } from './glsl';
import type { Site } from './castles';

/** World size in scene units, and how tall 1.0 of baked height is. */
export const WORLD = 240;
export const HS = 42;

export type Land = {
  n: number;
  /** world-space height per baked cell */
  height: Float32Array;
  /** river, lake, wetness per cell (0..255) */
  masks: Uint8Array;
  hMin: number;
  hMax: number;
  normalTex: DataTexture;
  maskTex: DataTexture;
  bytes: number;
  sites: Site[];
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: Vector3): Vector3;
  maskAt(x: number, z: number, ch: 0 | 1 | 2): number;
};

/** progress of the land download, 0..1 for each file, for the loader */
export type LoadProgress = (file: number, share: number) => void;

async function inflate(url: string, onShare?: (share: number) => void, guess = 2e6): Promise<{ data: Uint8Array; bytes: number }> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Could not load ${url}`);
  const bytes = Number(res.headers.get('content-length')) || 0;
  // count the bytes as they arrive; a server that compresses on the fly sends no length, so a guess stands in
  let got = 0;
  const total = bytes || guess;
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) { got += chunk.byteLength; onShare?.(Math.min(0.99, got / total)); ctl.enqueue(chunk); },
    flush() { onShare?.(1); },
  });
  const stream = res.body.pipeThrough(count).pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return { data: new Uint8Array(await new Response(stream).arrayBuffer()), bytes };
}

export async function loadLand(base = '/terrain/', onProgress?: LoadProgress): Promise<Land> {
  type RawSite = { id: string; u: number; v: number; h: number; core: number; fx: number; fz: number };
  const meta = (await (await fetch(base + 'meta.json')).json()) as { size: number; min: number; max: number; sites?: RawSite[] };
  const [h, m] = await Promise.all([inflate(base + 'height.u16.deflate', (k) => onProgress?.(0, k), 2e6), inflate(base + 'masks.u8.deflate', (k) => onProgress?.(1, k), 3.4e5)]);
  const n = meta.size;
  const u16 = new Uint16Array(h.data.buffer, h.data.byteOffset, n * n);
  const height = new Float32Array(n * n);
  const span = meta.max - meta.min;
  for (let i = 0; i < n * n; i++) height[i] = ((u16[i] / 65535) * span + meta.min) * HS;

  // normals from the full-resolution heights; alpha keeps the baked height for the sea (foam and shallows)
  const cell = WORLD / (n - 1);
  const nrm = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = (height[y * n + Math.min(n - 1, x + 1)] - height[y * n + Math.max(0, x - 1)]) / (2 * cell);
      const dz = (height[Math.min(n - 1, y + 1) * n + x] - height[Math.max(0, y - 1) * n + x]) / (2 * cell);
      const l = Math.hypot(dx, 1, dz);
      nrm[i * 4] = ((-dx / l) * 0.5 + 0.5) * 255;
      nrm[i * 4 + 1] = ((1 / l) * 0.5 + 0.5) * 255;
      nrm[i * 4 + 2] = ((-dz / l) * 0.5 + 0.5) * 255;
      nrm[i * 4 + 3] = (u16[i] / 65535) * 255;
    }
  }
  const rgba = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { rgba[i * 4] = m.data[i * 3]; rgba[i * 4 + 1] = m.data[i * 3 + 1]; rgba[i * 4 + 2] = m.data[i * 3 + 2]; rgba[i * 4 + 3] = 255; }

  const normalTex = dataTex(nrm, n);
  const maskTex = dataTex(rgba, n);

  const sampleF = (arr: Float32Array | Uint8Array, stride: number, ch: number, x: number, z: number) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x / WORLD + 0.5) * (n - 1)));
    const fz = Math.min(n - 1.001, Math.max(0, (z / WORLD + 0.5) * (n - 1)));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const at = (a: number, b: number) => arr[(b * n + a) * stride + ch];
    return (at(ix, iz) * (1 - tx) + at(ix + 1, iz) * tx) * (1 - tz) + (at(ix, iz + 1) * (1 - tx) + at(ix + 1, iz + 1) * tx) * tz;
  };

  // castle sites: map units to the world; face turns local +z (the gate) toward the low ground
  const sites: Site[] = (meta.sites ?? []).map((q) => ({
    id: q.id, x: (q.u - 0.5) * WORLD, z: (q.v - 0.5) * WORLD, y: q.h * HS, core: q.core * WORLD, face: Math.atan2(q.fx, q.fz),
  }));

  return {
    n, height, masks: m.data, hMin: meta.min, hMax: meta.max, normalTex, maskTex, bytes: h.bytes + m.bytes, sites,
    heightAt: (x, z) => sampleF(height, 1, 0, x, z),
    normalAt: (x, z, out) => out.set(sampleF(nrm, 4, 0, x, z) / 127.5 - 1, sampleF(nrm, 4, 1, x, z) / 127.5 - 1, sampleF(nrm, 4, 2, x, z) / 127.5 - 1).normalize(),
    maskAt: (x, z, ch) => sampleF(m.data, 3, ch, x, z) / 255,
  };
}

function dataTex(data: Uint8Array, n: number) {
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export type LandUniforms = {
  uNormalTex: IUniform<Texture>;
  uMaskTex: IUniform<Texture>;
  uWorld: IUniform<number>;
  uHS: IUniform<number>;
  uHMin: IUniform<number>;
  uHMax: IUniform<number>;
  uTime: IUniform<number>;
  uCloud: IUniform<number>;
  uMist: IUniform<number>;
  /** castle grounds: x, z, pad radius, 0 */
  uSites: IUniform<Vector4[]>;
};

export function landUniforms(land: Land): LandUniforms {
  return {
    uNormalTex: { value: land.normalTex },
    uMaskTex: { value: land.maskTex },
    uWorld: { value: WORLD },
    uHS: { value: HS },
    uHMin: { value: land.hMin },
    uHMax: { value: land.hMax },
    uTime: { value: 0 },
    uCloud: { value: 1 },
    uMist: { value: 1 },
    uSites: { value: Array.from({ length: 8 }, (_, i) => { const q = land.sites[i]; return q ? new Vector4(q.x, q.z, q.core, 0) : new Vector4(0, 0, -1, 0); }) },
  };
}

const HEAD = /* glsl */ `
uniform sampler2D uNormalTex;
uniform sampler2D uMaskTex;
uniform float uWorld, uHS, uHMin, uHMax, uTime, uCloud, uMist;
uniform vec4 uSites[8];
varying vec3 vW;
${NOISE}
`;

/** The land: one mesh, a shader that lays snow, rock, forest floor, shingle, ice and rivers by height, slope and facing. */
export function makeTerrain(land: Land, U: LandUniforms, seg: number) {
  const verts = (seg + 1) * (seg + 1);
  const pos = new Float32Array(verts * 3);
  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      const x = (i / seg - 0.5) * WORLD, z = (j / seg - 0.5) * WORLD;
      const k = (j * (seg + 1) + i) * 3;
      pos[k] = x; pos[k + 1] = land.heightAt(x, z); pos[k + 2] = z;
    }
  }
  const idx = new Uint32Array(seg * seg * 6);
  let p = 0;
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, envMapIntensity: 0.55 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 tuv = vW.xz / uWorld + 0.5;
        vec3 nMacro = normalize(texture2D(uNormalTex, tuv).xyz * 2.0 - 1.0);
        vec3 mk = texture2D(uMaskTex, tuv).rgb;
        float hN = vW.y / uHS;
        float lat = 1.0 - tuv.y;
        float camD = distance(cameraPosition, vW);

        // fine relief the height map cannot hold: fades with distance so it never shimmers
        float near = 1.0 / (1.0 + camD * 0.03);
        vec3 nW = nMacro;
        if (camD < 90.0) {
          vec2 dp = vW.xz * 1.6;
          float e = 0.05;
          float d0 = ln_fbm3(dp), d1 = ln_fbm3(dp + vec2(e, 0.0)), d2 = ln_fbm3(dp + vec2(0.0, e));
          nW = normalize(nMacro + vec3(-(d1 - d0) / e, 0.0, -(d2 - d0) / e) * 0.09 * near * smoothstep(90.0, 60.0, camD));
        }
        float slope = 1.0 - nW.y;
        float n1 = ln_fbm3(vW.xz * 0.3);
        float n2 = ln_noise(vW.xz * 2.7);

        vec3 cTundra = mix(vec3(0.11, 0.095, 0.07), vec3(0.17, 0.15, 0.11), n2);
        vec3 cForest = vec3(0.035, 0.045, 0.032);
        vec3 cRock = mix(vec3(0.075, 0.073, 0.072), vec3(0.15, 0.145, 0.14), n1);
        vec3 cCliff = vec3(0.045, 0.047, 0.052);
        vec3 cShingle = mix(vec3(0.14, 0.135, 0.125), vec3(0.22, 0.21, 0.19), n2);
        vec3 cSnow = vec3(0.8, 0.84, 0.9);
        vec3 cIce = vec3(0.36, 0.5, 0.58);

        vec3 col = mix(cTundra, cForest, smoothstep(0.3, 0.75, mk.b + (n1 - 0.5) * 0.5));
        col = mix(col, cRock, smoothstep(0.2, 0.34, slope + (n2 - 0.5) * 0.08));
        col = mix(col, cCliff, smoothstep(0.45, 0.65, slope));
        float shore = 1.0 - smoothstep(0.004, 0.022, hN + (n2 - 0.5) * 0.01);
        col = mix(col, cShingle, shore);

        // winter: snow lies on everything gentle enough to hold it; more in the north, high up and on north faces
        float snowLine = mix(0.2, 0.04, lat);
        float high = smoothstep(snowLine, snowLine + 0.1, hN + (n1 - 0.5) * 0.06);
        float cover = mix(0.45, 0.85, lat) + high * 0.6 + (n1 - 0.5) * 0.55 - nW.z * 0.2;
        float hold = 1.0 - smoothstep(0.3, 0.56, slope + (n2 - 0.5) * 0.14);
        float snow = smoothstep(0.42, 0.62, cover * hold) * smoothstep(0.004, 0.03, hN);
        // wind-carved ridges in the snow (sastrugi), stretched along the wind, only up close
        if (snow > 0.01 && camD < 45.0) {
          vec2 wd = vec2(vW.x * 0.9 + vW.z * 0.45, -vW.x * 0.45 + vW.z * 0.9);
          vec2 sp = vec2(wd.x * 0.6, wd.y * 3.2);
          float e2 = 0.04;
          float s0 = ln_noise(sp), s1 = ln_noise(sp + vec2(e2, 0.0)), s2 = ln_noise(sp + vec2(0.0, e2));
          vec3 ripple = vec3(-(s1 - s0) / e2 * 0.6, 0.0, -(s2 - s0) / e2 * 3.2) * 0.012 * near * snow * smoothstep(45.0, 30.0, camD);
          nW = normalize(nW + vec3(ripple.x * 0.9 - ripple.z * 0.45, 0.0, ripple.x * 0.45 + ripple.z * 0.9));
        }
        col = mix(col, cSnow * (0.9 + 0.1 * n2), snow);
        float tRough = mix(0.93, 0.6, snow);

        // frozen lakes: pale ice, drifted snow, faint cracks
        if (mk.g > 0.5) {
          float crack = 1.0 - smoothstep(0.0, 0.025, abs(ln_noise(vW.xz * 0.8) - 0.5));
          col = mix(cIce, cSnow, smoothstep(0.5, 0.85, ln_fbm3(vW.xz * 0.5)) * 0.8);
          col *= 1.0 - crack * 0.3;
          tRough = 0.16;
          nW = normalize(mix(vec3(0.0, 1.0, 0.0), nW, 0.15));
        }
        // rivers: dark open water where it runs fast, ice where it slows
        float rv = smoothstep(0.12, 0.5, mk.r);
        if (rv > 0.0) {
          float iced = smoothstep(0.45, 0.6, ln_fbm3(vW.xz * 0.45 + 3.0));
          vec3 water = mix(vec3(0.015, 0.028, 0.035), cIce * 0.9, iced);
          col = mix(col, water, rv);
          tRough = mix(tRough, mix(0.08, 0.2, iced), rv);
          nW = normalize(mix(nW, vec3(0.0, 1.0, 0.0), rv * 0.8));
        }
        // castle grounds: cleared, trodden snow with a little bare earth, never a raw pad
        float grounds = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 st = uSites[i];
          if (st.z > 0.0) grounds = max(grounds, 1.0 - smoothstep(st.z * 1.05, st.z * 1.6, distance(vW.xz, st.xy) + (n2 - 0.5) * st.z * 0.3));
        }
        if (grounds > 0.0 && mk.g < 0.5) {
          vec3 trod = mix(vec3(0.62, 0.64, 0.68), vec3(0.3, 0.27, 0.23), smoothstep(0.55, 0.85, ln_noise(vW.xz * 1.7)) * 0.6);
          col = mix(col, trod, grounds * (1.0 - rv));
          tRough = mix(tRough, 0.75, grounds);
        }
        if (hN < 0.0) col = vec3(0.05, 0.06, 0.062);

        // cloud shadows drifting over the land
        float cl = smoothstep(0.52, 0.8, ln_fbm3(vW.xz * 0.009 + vec2(uTime * 0.004, uTime * 0.0016)));
        col *= 1.0 - 0.3 * cl * uCloud;
        diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);')
      .replace('#include <fog_fragment>', /* glsl */ `#include <fog_fragment>
        #ifdef USE_FOG
          // mist pooling in the valleys, seen from afar
          float mist = exp(-max(hN, 0.0) * 28.0) * smoothstep(8.0, 90.0, camD) * 0.55 * uMist;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, mist);
        #endif`);
  };
  mat.customProgramCacheKey = () => 'north-land-v4';

  const mesh = new Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

