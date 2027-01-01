import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, FogExp2, Group, HemisphereLight, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, SRGBColorSpace, Scene, Vector3, type IUniform,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Builder, C, MAT, castleMaterial } from './castles';
import { makeCloth } from './flags';
import { makeFlames, makeRisers } from './fx';
import { NOISE } from './glsl';
import { HOUSES } from './houses';
import { WORLD, type Land, type LandUniforms } from './land';

const MAP = 4.4; // the carved map on the table, in hall units
const TABLE_Y = 1.0;

/**
 * Vivek's great hall: stone, timber, a hearth fire, the House banners on the walls,
 * and the war table with the realm carved and painted on it. Same land data as the real land,
 * so the camera can later dive from this model into the land itself.
 */
export function makeHall(land: Land, U: LandUniforms, castle: Mesh, flags: Mesh, time: IUniform<number>) {
  const scene = new Scene();
  scene.background = new Color(0x050404);
  scene.fog = new FogExp2(0x0b0907, 0.03);

  /* ---- the room ---- */
  const b = new Builder('arrival', { x: 0, y: 0, z: 0, face: 0 }, 5);
  b.box(0, -0.3, -1, 12.8, 0.3, 23.6, C.dark);
  b.box(-6.4, 0, -1, 0.8, 7.2, 23.6); b.box(6.4, 0, -1, 0.8, 7.2, 23.6);
  b.box(0, 0, -12.4, 13.6, 7.2, 0.8); b.box(0, 0, 10.4, 13.6, 7.2, 0.8);
  b.box(0, 7.2, -1, 13.6, 0.4, 23.6, C.darkWood, MAT.plain);
  for (let z = -11; z <= 9.5; z += 2.6) b.box(0, 6.6, z, 12.8, 0.45, 0.4, C.wood, MAT.plain);
  for (const x of [-3.8, 3.8]) {
    b.box(x, 6.15, -1, 0.42, 0.45, 23.6, C.wood, MAT.plain);
    for (const z of [-8.5, -4.5, -0.5, 3.5, 7.5]) { b.cyl(x, 0, z, 0.36, 6.2, 16); b.box(x, 5.9, z, 0.9, 0.3, 0.9); b.box(x, 0, z, 0.85, 0.3, 0.85); }
  }
  // the hearth
  b.box(-2.05, 0, -11.65, 0.7, 3.3, 0.9); b.box(2.05, 0, -11.65, 0.7, 3.3, 0.9);
  b.box(0, 3.3, -11.65, 4.8, 0.8, 1.0); b.box(0, 4.1, -11.75, 3.9, 3.1, 0.8);
  b.box(0, 0, -11.95, 3.4, 3.3, 0.3, C.iron, MAT.plain);
  b.box(0, 0, -10.95, 4.8, 0.12, 1.6, C.dark);
  b.box(0, 0.12, -11.5, 1.7, 0.24, 0.24, C.darkWood, MAT.plain, 0.35);
  b.box(0, 0.3, -11.45, 1.5, 0.22, 0.22, C.darkWood, MAT.plain, -0.4);
  // the war table, benches along its sides
  const rim = TABLE_Y + 0.08;
  b.box(0, TABLE_Y - 0.16, 0, 5.2, 0.16, 6.2, C.wood, MAT.plain);
  for (const [x, z] of [[-2.25, -2.75], [2.25, -2.75], [-2.25, 2.75], [2.25, 2.75]]) b.box(x, 0, z, 0.4, TABLE_Y - 0.16, 0.4, C.darkWood, MAT.plain);
  b.box(0, 0.25, -2.75, 4.1, 0.16, 0.16, C.darkWood, MAT.plain); b.box(0, 0.25, 2.75, 4.1, 0.16, 0.16, C.darkWood, MAT.plain);
  b.box(0, TABLE_Y, MAP / 2 + 0.08, MAP + 0.32, 0.16, 0.16, C.darkWood, MAT.plain); b.box(0, TABLE_Y, -MAP / 2 - 0.08, MAP + 0.32, 0.16, 0.16, C.darkWood, MAT.plain);
  b.box(MAP / 2 + 0.08, TABLE_Y, 0, 0.16, 0.16, MAP, C.darkWood, MAT.plain); b.box(-MAP / 2 - 0.08, TABLE_Y, 0, 0.16, 0.16, MAP, C.darkWood, MAT.plain);
  for (const x of [-3.3, 3.3]) { b.box(x, 0, 0, 0.6, 0.48, 5.6, C.darkWood, MAT.plain); }
  // candles on the table corners
  const candles = [[-2.3, -2.85], [2.3, -2.85], [-2.3, 2.85], [2.3, 2.85]].map(([x, z]) => {
    b.cyl(x, TABLE_Y, z, 0.11, 0.05, 10, C.iron, MAT.plain);
    b.cyl(x, TABLE_Y + 0.05, z, 0.065, 0.34, 10, [0.82, 0.76, 0.64], MAT.plain);
    return new Vector3(x, TABLE_Y + 0.4, z);
  });

  // an iron ring of candles hanging over the table, on a chain from the beams
  const ringY = 4.4, ringR = 1.3;
  const ringCandles: Vector3[] = [];
  for (let k = 0; k < 16; k++) {
    const a0 = (k / 16) * Math.PI * 2, a1 = ((k + 1) / 16) * Math.PI * 2;
    b.beam(Math.sin(a0) * ringR, Math.cos(a0) * ringR, Math.sin(a1) * ringR, Math.cos(a1) * ringR, ringY, 0.07, C.iron);
    if (k % 2 === 0) {
      const x = Math.sin(a0) * ringR, z = Math.cos(a0) * ringR;
      b.cyl(x, ringY + 0.07, z, 0.05, 0.22, 8, [0.82, 0.76, 0.64], MAT.plain);
      ringCandles.push(new Vector3(x, ringY + 0.32, z));
    }
  }
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + Math.PI / 4; b.beam(Math.sin(a) * ringR, Math.cos(a) * ringR, 0, 0, ringY + 0.6, 0.04, C.iron); }
  b.box(0, ringY + 0.6, 0, 0.05, 6.6 - ringY - 0.6, 0.05, C.iron, MAT.plain);

  const roomU = { uNight: { value: 0 }, uSnow: { value: 0 }, uBlock: { value: 2.6 } }; // hall stones are big, dressed blocks
  const room = new Mesh(mergeGeometries(b.parts)!, castleMaterial(roomU));
  b.parts.forEach((g) => g.dispose());
  room.castShadow = true;
  room.receiveShadow = true;
  scene.add(room);

  /* ---- tall windows, the cold day outside ---- */
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const cx = cv.getContext('2d')!;
  const sky = cx.createLinearGradient(0, 0, 0, 256); sky.addColorStop(0, '#dfe8f4'); sky.addColorStop(1, '#9fb0c6');
  cx.fillStyle = sky; cx.fillRect(0, 0, 64, 256);
  cx.fillStyle = '#101214';
  cx.fillRect(0, 0, 64, 6); cx.fillRect(0, 250, 64, 6); cx.fillRect(0, 0, 5, 256); cx.fillRect(59, 0, 5, 256); cx.fillRect(29, 0, 6, 256);
  for (let y = 40; y < 250; y += 42) cx.fillRect(0, y, 64, 4);
  const winTex = new CanvasTexture(cv); winTex.colorSpace = SRGBColorSpace;
  const panes: BufferGeometry[] = [];
  for (const z of [-10, -6, -2, 2, 6]) for (const side of [-1, 1]) {
    const g = new PlaneGeometry(0.9, 2.8); g.rotateY(side < 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(side * 5.98, 4.3, z); panes.push(g);
  }
  const winMat = new MeshBasicMaterial({ map: winTex, color: 0xffffff });
  const windows = new Mesh(mergeGeometries(panes)!, winMat);
  scene.add(windows);

  /* ---- the banners of the Houses ---- */
  const spots = HOUSES.filter((h) => h.id !== 'arrival').map((h, i) => {
    const left = i < 3, z = -8 + (i % 3) * 4;
    return { pos: new Vector3(left ? -5.9 : 5.9, 5.7, z), size: 3.0, house: h.id, facing: left ? Math.PI / 2 : -Math.PI / 2 };
  });
  spots.push({ pos: new Vector3(0, 7.0, -11.3), size: 3.2, house: 'arrival', facing: 0 });
  scene.add(makeCloth(spots, 'banner', time));

  /* ---- fire and candle light ---- */
  const fire = makeFlames([
    { pos: new Vector3(0, 0.25, -11.5), size: 1.5 }, { pos: new Vector3(-0.55, 0.2, -11.45), size: 1.0 }, { pos: new Vector3(0.6, 0.2, -11.5), size: 1.1 },
    ...candles.map((p) => ({ pos: p, size: 0.13 })),
    ...ringCandles.map((p) => ({ pos: p, size: 0.1 })),
  ], time);
  scene.add(fire.mesh);
  const sparks = makeRisers([new Vector3(0, 0.6, -11.45)], { per: 70, rise: 3.2, speed: 1.1, spread: 0.5, size: 0.05, color: '#ffab5c', opacity: 1, additive: true, wind: 0 }, time);
  scene.add(sparks.points);

  const hearth = new PointLight(0xff8a3c, 150, 0, 2);
  hearth.position.set(0, 1.1, -10.7);
  hearth.castShadow = true;
  hearth.shadow.mapSize.set(1024, 1024);
  hearth.shadow.bias = -0.003;
  hearth.shadow.camera.near = 0.3;
  hearth.shadow.camera.far = 30;
  scene.add(hearth);
  const candleLights = [new Vector3(0, 1.75, 2.85), new Vector3(0, 1.75, -2.85)].map((p) => {
    const l = new PointLight(0xffb46b, 4.5, 0, 2); l.position.copy(p); scene.add(l); return l;
  });
  const chandelier = new PointLight(0xffb066, 14, 0, 2);
  chandelier.position.set(0, ringY + 0.2, 0);
  scene.add(chandelier);
  const day = new DirectionalLight(0xa9bde8, 0.6);
  day.position.set(12, 10, 3);
  scene.add(day);
  const hemi = new HemisphereLight(0x3a4660, 0x1a120c, 0.4);
  scene.add(hemi);

  /* ---- the realm, carved and painted, on the table ---- */
  const realm = new Group();
  realm.position.set(0, rim - 0.05, 0);
  realm.scale.setScalar(MAP / WORLD);
  const alive = { value: 1 };
  realm.add(makeRelief(land, U, alive));
  realm.add(new Mesh(castle.geometry, castle.material));
  realm.add(new Mesh(flags.geometry, flags.material));
  scene.add(realm);

  const cold = new Color(), warmNight = new Color(0x2a3550);
  return {
    scene,
    realm,
    /** 0: a flat ink chart on the table; 1: the painted relief with snow on the peaks */
    alive,
    risers: [sparks.uniforms],
    view: { eye: new Vector3(3.1, 3.3, 5.6), look: new Vector3(0, 1.1, -0.5) },
    bounds: { min: new Vector3(-5.4, 0.6, -10.6), max: new Vector3(5.4, 6.4, 9.6) },
    /** the same journey light outside: bright morning, then blue hour through the windows */
    setTime(t: number) {
      const k = MathUtils.smoothstep(t, 0.55, 1.0);
      cold.set(0xffffff).lerp(warmNight, k);
      winMat.color.copy(cold);
      day.intensity = 0.6 * (1 - k) + 0.12;
      hemi.intensity = 0.4 - k * 0.2;
    },
    update(clock: number) {
      const f = 0.82 + 0.1 * Math.sin(clock * 11.0) + 0.06 * Math.sin(clock * 23.7 + 1.3) + 0.04 * Math.sin(clock * 5.1);
      hearth.intensity = 150 * f;
      fire.uniforms.uBright.value = 0.9 + f * 0.15;
      candleLights.forEach((l, i) => { l.intensity = 4.5 * (0.92 + 0.08 * Math.sin(clock * 9.0 + i * 2.0)); });
      chandelier.intensity = 14 * (0.94 + 0.06 * Math.sin(clock * 7.0 + 0.5));
    },
  };
}

/** the realm as a painted relief: ink coastline, painted sea with chart rings, contour lines on the land */
function makeRelief(land: Land, U: LandUniforms, alive: IUniform<number>) {
  const seg = 256, verts = (seg + 1) * (seg + 1);
  const pos = new Float32Array(verts * 3);
  for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
    const x = (i / seg - 0.5) * WORLD, z = (j / seg - 0.5) * WORLD, h = land.heightAt(x, z);
    pos.set([x, h > 0 ? h : h * 0.12, z], (j * (seg + 1) + i) * 3);
  }
  const idx = new Uint32Array(seg * seg * 6);
  let p = 0;
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b2 = a + 1, c = a + seg + 1, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b2; idx[p++] = b2; idx[p++] = c; idx[p++] = d;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNormalTex: U.uNormalTex, uMaskTex: U.uMaskTex, uWorld: U.uWorld, uHMin: U.uHMin, uHMax: U.uHMax, uAlive: alive });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uNormalTex, uMaskTex;
        uniform float uWorld, uHMin, uHMax, uAlive;
        varying vec3 vP;
        ${NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 tuv = vP.xz / uWorld + 0.5;
        vec4 nt = texture2D(uNormalTex, tuv);
        vec3 nW = normalize(nt.xyz * 2.0 - 1.0);
        float hN = nt.a * (uHMax - uHMin) + uHMin;
        vec3 mk = texture2D(uMaskTex, tuv).rgb;
        float slope = 1.0 - nW.y, lat = 1.0 - tuv.y;
        vec3 col;
        if (hN <= 0.0) {
          col = mix(vec3(0.06, 0.095, 0.12), vec3(0.15, 0.22, 0.25), smoothstep(-0.07, 0.0, hN));
          float rings = 1.0 - smoothstep(0.0, 0.18, abs(fract(hN * 90.0) - 0.5) * 2.0 - 0.8);
          col += rings * 0.035 * smoothstep(-0.09, -0.004, hN);
          nW = vec3(0.0, 1.0, 0.0);
        } else {
          col = mix(vec3(0.34, 0.34, 0.27), vec3(0.43, 0.41, 0.33), ln_noise(vP.xz * 0.25));
          col = mix(col, vec3(0.13, 0.19, 0.12), smoothstep(0.45, 0.8, mk.b + (ln_fbm3(vP.xz * 0.15) - 0.5) * 0.6) * (1.0 - smoothstep(0.16, 0.24, hN)));
          col = mix(col, vec3(0.44, 0.43, 0.42), smoothstep(0.25, 0.45, slope));
          float snowLine = mix(0.24, 0.1, lat);
          col = mix(col, vec3(0.9, 0.9, 0.87), smoothstep(snowLine, snowLine + 0.04, hN) * smoothstep(0.55, 1.0, uAlive)); // snow settles last
          col = mix(col, vec3(0.2, 0.33, 0.41), max(smoothstep(0.2, 0.5, mk.r), step(0.5, mk.g)));
          float q = hN / 0.03, fw = fwidth(q);
          float line = 1.0 - smoothstep(0.0, fw * 1.3, min(fract(q), 1.0 - fract(q)));
          col *= 1.0 - line * 0.32;
          col = mix(col, vec3(0.09, 0.07, 0.05), 1.0 - smoothstep(0.0, 0.0045, hN));
        }
        // before the map comes alive it is a flat chart: parchment, contour lines and the coast in ink
        float qq = max(hN, 0.0) / 0.03, fq = fwidth(qq);
        float inkLine = hN > 0.0 ? 1.0 - smoothstep(0.0, fq * 1.3, min(fract(qq), 1.0 - fract(qq))) : 0.0;
        float coast = 1.0 - smoothstep(0.0, 0.006, abs(hN));
        vec3 inkCol = vec3(0.56, 0.49, 0.37) * (1.0 - inkLine * 0.45 - coast * 0.8) * (hN > 0.0 ? 1.0 : 0.82);
        float a1 = smoothstep(0.0, 0.8, uAlive);
        col = mix(inkCol, col, a1);
        nW = normalize(mix(vec3(0.0, 1.0, 0.0), nW, a1));
        diffuseColor.rgb = col;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => 'north-relief-v2';
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
