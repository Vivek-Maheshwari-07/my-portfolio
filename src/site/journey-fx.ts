import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, MathUtils, Mesh, MeshStandardMaterial,
  PointLight, Points, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, type IUniform, type Scene,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE } from '../look/glsl';
import { makeFlames } from '../look/fx';
import type { Land } from '../look/land';

/*
 * The things that follow the journey on the land, all driven by the same progress value (0 at the hall,
 * 1 at the first House, 8 at the Rookery), so scrolling back undoes every one of them:
 * the raven that leads the way, the ink route that draws itself, the clouds over the land not yet visited,
 * and a brazier at each House that lights when you arrive.
 */

/** a stop on the land: where it stands, how high its top is, and which way the camera sees it from */
export type Spot = { at: Vector3; top: number; eye: Vector3 };

/* ---------- the raven: a handful of triangles, the wings beat in the vertex shader ---------- */
function ravenGeometry() {
  // local space: the beak points to +z, wings along x, about 2.2 units from tip to tip
  const v = [
    // body, two halves
    0, 0.02, 0.62, -0.13, 0, 0.05, 0, 0.09, -0.05,
    0, 0.02, 0.62, 0, 0.09, -0.05, 0.13, 0, 0.05,
    -0.13, 0, 0.05, 0, -0.05, -0.55, 0, 0.09, -0.05,
    0, 0.09, -0.05, 0, -0.05, -0.55, 0.13, 0, 0.05,
    // tail fan
    0, -0.04, -0.45, -0.2, -0.05, -0.92, 0.2, -0.05, -0.92,
    // left wing, inner and outer
    -0.1, 0.02, 0.2, -0.58, 0.02, 0.12, -0.1, 0.02, -0.22,
    -0.58, 0.02, 0.12, -0.62, 0.02, -0.28, -0.1, 0.02, -0.22,
    -0.58, 0.02, 0.12, -1.12, 0.02, -0.18, -0.62, 0.02, -0.28,
    // right wing
    0.1, 0.02, 0.2, 0.1, 0.02, -0.22, 0.58, 0.02, 0.12,
    0.58, 0.02, 0.12, 0.1, 0.02, -0.22, 0.62, 0.02, -0.28,
    0.58, 0.02, 0.12, 0.62, 0.02, -0.28, 1.12, 0.02, -0.18,
  ];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
  return g;
}

function makeRaven() {
  const mat = new ShaderMaterial({
    side: DoubleSide,
    fog: true,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { uFlap: { value: 0 }, uTint: { value: new Color('#17140f') } }]),
    vertexShader: /* glsl */ `
      uniform float uFlap;
      varying float vShade;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        float w = max(0.0, abs(p.x) - 0.1);
        float beat = sin(uFlap);
        p.y += beat * w * 0.62 - w * w * 0.12;
        p.x *= 1.0 - 0.1 * max(0.0, -beat);
        vShade = 0.75 + 0.25 * clamp(p.y * 2.0 + 0.5, 0.0, 1.0);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying float vShade;
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(uTint * vShade, 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new Mesh(ravenGeometry(), mat);
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.55);
  return { mesh, uniforms: mat.uniforms };
}

/* ---------- the ink route: a dashed ribbon laid on the ground, drawn up to the current progress ---------- */
function makeRoute(land: Land, knots: Vector3[]) {
  const curve = new CatmullRomCurve3(knots.map((k) => k.clone().setY(0)), false, 'centripetal');
  const N = 1400, half = 0.38;
  const pos = new Float32Array(N * 2 * 3), stop = new Float32Array(N * 2), dist = new Float32Array(N * 2), edge = new Float32Array(N * 2);
  const pts = curve.getPoints(N - 1);
  let run = 0;
  const side = new Vector3(), tan = new Vector3();
  for (let i = 0; i < N; i++) {
    const p = pts[i];
    tan.copy(pts[Math.min(N - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).setY(0).normalize();
    side.set(tan.z, 0, -tan.x);
    if (i > 0) run += p.distanceTo(pts[i - 1]);
    for (let s = 0; s < 2; s++) {
      const j = i * 2 + s, o = s ? half : -half;
      const x = p.x + side.x * o, z = p.z + side.z * o;
      pos.set([x, Math.max(land.heightAt(x, z), 0.02) + 0.45, z], j * 3);
      stop[j] = (i / (N - 1)) * (knots.length - 1);
      dist[j] = run;
      edge[j] = s ? 1 : -1;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aStop', new BufferAttribute(stop, 1));
  g.setAttribute('aDist', new BufferAttribute(dist, 1));
  g.setAttribute('aEdge', new BufferAttribute(edge, 1));
  g.setIndex(idx);
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { uProg: { value: 0 }, uInk: { value: new Color('#e0a44a') }, uBright: { value: 1 } }]),
    vertexShader: /* glsl */ `
      attribute float aStop, aDist, aEdge;
      varying float vStop, vDist, vEdge;
      #include <fog_pars_vertex>
      void main() {
        vStop = aStop; vDist = aDist; vEdge = aEdge;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uProg, uBright;
      uniform vec3 uInk;
      varying float vStop, vDist, vEdge;
      #include <fog_pars_fragment>
      void main() {
        float dash = fract(vDist / 2.2);
        if (dash > 0.62) discard;
        float a = smoothstep(1.0, 0.55, abs(vEdge));
        // the road ridden is inked in gold; the road ahead is only pencilled in
        float done = step(vStop, uProg);
        float head = smoothstep(uProg - 0.12, uProg, vStop) * done;
        vec3 col = mix(vec3(0.16, 0.13, 0.1), uInk * uBright * (1.0 + head * 1.4), done);
        gl_FragColor = vec4(col, a * mix(0.35, 0.92, done));
        #include <fog_fragment>
      }`,
  });
  const mesh = new Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, uniforms: mat.uniforms };
}

/* ---------- the fog of war: soft clouds over every stop not reached yet ---------- */
function makeClouds(land: Land, home: Vector3, spots: Spot[], lite: boolean) {
  // clouds lie over the whole land not reached yet: each belongs to the stop nearest to it and clears on the way there
  const want = lite ? 90 : 170;
  const P: number[] = [], S: number[] = [], Z: number[] = [], E: number[] = [];
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let tries = 0; tries < want * 20 && S.length < want; tries++) {
    const x = (r() - 0.5) * 220, z = (r() - 0.5) * 220;
    const ground = land.heightAt(x, z);
    if (ground < 0.5) continue;
    let best = 0, bd = Math.hypot(x - home.x, z - home.z);
    spots.forEach((sp, k) => { const d = Math.hypot(x - sp.at.x, z - sp.at.z); if (d < bd) { bd = d; best = k + 1; } });
    if (best === 0 || bd > 70) continue; // the land round the stronghold is home: no fog there
    P.push(x, ground + 7 + r() * 10, z); S.push(best); Z.push(26 + r() * 22); E.push(r());
  }
  const pos = new Float32Array(P), stop = new Float32Array(S), size = new Float32Array(Z), seed = new Float32Array(E);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aStop', new BufferAttribute(stop, 1));
  g.setAttribute('aSize', new BufferAttribute(size, 1));
  g.setAttribute('aSeed', new BufferAttribute(seed, 1));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uProg: { value: 0 }, uPx: { value: 600 }, uColor: { value: new Color('#e8edf3') }, uTime: { value: 0 }, uMax: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uProg, uPx, uTime;
      attribute float aStop, aSize, aSeed;
      varying float vA, vSeed;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.05 + aSeed * 40.0) * 2.0;
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // thick while the stop is ahead, thinning through the flight there, gone on arrival
        float ahead = clamp((aStop - uProg - 0.2) / 0.6, 0.0, 1.0);
        vA = ahead * smoothstep(5.0, 18.0, -mv.z);
        vSeed = aSeed;
        gl_PointSize = vA > 0.001 ? min(1000.0, aSize * uPx / -mv.z) : 0.0;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uMax;
      varying float vA, vSeed;
      ${NOISE}
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        if (d > 0.5) discard;
        float n = ln_fbm3(q * 3.0 + vSeed * 17.0);
        float a = smoothstep(0.5, 0.08, d + (n - 0.5) * 0.4) * vA * 0.95 * uMax;
        // lit on top, a little grey beneath, so a cloud reads against the snow under it
        float lit = clamp(0.5 - q.y + (n - 0.5) * 0.6, 0.0, 1.0);
        gl_FragColor = vec4(uColor * mix(0.72, 1.04, lit), a);
      }`,
  });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return { points, uniforms: mat.uniforms };
}

/* ---------- braziers: an iron bowl on a post by each House, lit once you have reached it ---------- */
function makeBraziers(land: Land, spots: Vector3[], time: IUniform<number>) {
  const iron = new MeshStandardMaterial({ color: '#2a2622', roughness: 0.7, metalness: 0.4 });
  const parts: BufferGeometry[] = [];
  const places = spots.map((at) => {
    const p = at.clone();
    p.y = land.heightAt(p.x, p.z);
    parts.push(new CylinderGeometry(0.09, 0.14, 1.5, 8).translate(p.x, p.y + 0.75, p.z));
    parts.push(new CylinderGeometry(0.42, 0.2, 0.3, 10, 1, true).translate(p.x, p.y + 1.6, p.z));
    return p.clone().setY(p.y + 1.62);
  });
  const stands = new Mesh(mergeGeometries(parts), iron);
  stands.castShadow = true;
  const flames = places.map((p) => makeFlames([{ pos: p, size: 0.75 }], time));
  // one light travels with the brazier you are at, so the land's shaders never gain a light mid-journey
  const light = new PointLight(0xff9240, 0, 18, 2);
  return { stands, flames, light, places };
}

export function makeJourneyFx(scene: Scene, land: Land, home: Vector3, spots: Spot[], brazierAt: Vector3[], time: IUniform<number>, lite: boolean) {
  const houses = brazierAt.length;
  const raven = makeRaven();
  const route = makeRoute(land, [home, ...spots.map((s) => s.at)]);
  const clouds = makeClouds(land, home, spots, lite);
  const braziers = makeBraziers(land, brazierAt, time);
  scene.add(raven.mesh, route.mesh, clouds.points, braziers.stands, braziers.light, ...braziers.flames.map((f) => f.mesh));

  // where the raven circles at each stop: over the keep, a little toward the camera so it is seen
  const circles = [home, ...spots.map((s) => s.at)].map((at, k) => {
    if (k === 0) return { at, y: at.y + 12, r: 5.5 };
    const sp = spots[k - 1];
    const c = at.clone().lerp(sp.eye, 0.26);
    return { at: c, y: MathUtils.lerp(at.y, sp.top, 0.75), r: 2.6 };
  });
  const lit = new Float32Array(houses);
  const rp = new Vector3(), goal = new Vector3(), prev = new Vector3(), vel = new Vector3(), ca = new Vector3(), cb = new Vector3();
  let yaw = 0, bank = 0, started = false, flap = 0;

  function circlePoint(k: number, clock: number, out: Vector3) {
    const c = circles[Math.max(0, Math.min(circles.length - 1, k))];
    const a = clock * 0.55 + k * 1.7;
    return out.set(c.at.x + Math.cos(a) * c.r, c.y + Math.sin(clock * 0.9 + k) * 0.5, c.at.z + Math.sin(a) * c.r);
  }

  return {
    /** p: the camera's progress, 0..8. dt in seconds. */
    update(p: number, dt: number, clock: number, night: number, cloudMax = 1) {
      clouds.uniforms.uMax.value = cloudMax;
      route.uniforms.uProg.value = Math.max(0, p);
      route.uniforms.uBright.value = 0.85 + night * 0.6;
      clouds.uniforms.uProg.value = p;
      clouds.uniforms.uTime.value = clock;

      // braziers: lit from the moment the camera arrives, out again if you scroll back above it
      let near = -1, nearD = 1e9;
      for (let h = 0; h < houses; h++) {
        const want = p >= h + 1 - 0.12 ? 1 : 0;
        lit[h] += (want - lit[h]) * (1 - Math.exp(-dt * 3));
        const f = braziers.flames[h];
        f.uniforms.uBright.value = lit[h] * (0.75 + night * 0.5);
        f.mesh.visible = lit[h] > 0.01;
        const d = Math.abs(p - (h + 1));
        if (lit[h] > 0.01 && d < nearD) { nearD = d; near = h; }
      }
      if (near >= 0) {
        braziers.light.position.copy(braziers.places[near]).y += 0.4;
        const flick = 0.85 + 0.15 * Math.sin(clock * 12.0 + near) * Math.sin(clock * 7.7);
        braziers.light.intensity = lit[near] * (8 + night * 26) * flick * MathUtils.clamp(1.4 - nearD, 0, 1);
      } else braziers.light.intensity = 0;

      // the raven circles the stop you are at, and sets off for the next one a little before the camera does
      const i = Math.min(circles.length - 2, Math.floor(p)), s = p - i;
      const g = MathUtils.smootherstep(s, 0.18, 0.78);
      circlePoint(i, clock, ca);
      circlePoint(i + 1, clock, cb);
      goal.lerpVectors(ca, cb, g);
      goal.y += Math.sin(Math.PI * g) * 10;
      if (!started) { rp.copy(goal); prev.copy(goal); started = true; }
      prev.copy(rp);
      rp.lerp(goal, 1 - Math.exp(-dt * 3.5));
      vel.copy(rp).sub(prev);
      const sp = vel.length() / Math.max(dt, 1e-3);
      if (vel.lengthSq() > 1e-8) {
        const want = Math.atan2(vel.x, vel.z);
        let dy = want - yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        yaw += dy * (1 - Math.exp(-dt * 5));
        bank += (MathUtils.clamp(-dy * 2.5, -0.7, 0.7) - bank) * (1 - Math.exp(-dt * 4));
      }
      raven.mesh.position.copy(rp);
      raven.mesh.rotation.set(MathUtils.clamp(-vel.y / Math.max(dt, 1e-3) * 0.04, -0.5, 0.5), yaw, bank, 'YXZ');
      // beats harder while climbing or flying fast, glides when circling
      flap += dt * (7 + MathUtils.clamp(sp * 0.35, 0, 7));
      raven.uniforms.uFlap.value = flap;
      raven.mesh.visible = p > 0.6;
    },
    setPx(px: number) { clouds.uniforms.uPx.value = px; },
    setTint(day: Color) { clouds.uniforms.uColor.value.copy(day); },
    raven: raven.mesh,
    route: route.mesh,
    braziers: [braziers.stands, braziers.light, ...braziers.flames.map((f) => f.mesh)],
    clouds: clouds.points,
  };
}
