import {
  CatmullRomCurve3, HalfFloatType, MathUtils, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3,
  WebGLRenderTarget, type Object3D, type WebGLRenderer,
} from 'three';
import { NOISE } from './glsl';
import { WORLD, type Land } from './land';

/**
 * The dive: one camera move from the great hall, down onto the carved map, into the real land.
 * The map on the table is the land itself at a smaller scale, so the path is one curve in land units;
 * the hall is drawn from the same curve scaled down onto the table. Near the gate, low over the map,
 * the hall dissolves from the middle of the screen outward and the real land is left behind it.
 */

/** share of the move's time spent reaching the gate, where the map turns real */
export const GATE_AT = 0.45;

/**
 * time (0..1) to distance along the path (0..1), with the gate at distance uG: eases out of the hall,
 * keeps some speed through the gate, eases into the land. The speed is the same on both sides of the gate.
 */
export function along(x: number, uG: number) {
  const herm = (t: number, a: number, b: number) => { const t2 = t * t, t3 = t2 * t; return (t3 - 2 * t2 + t) * a + (-2 * t3 + 3 * t2) + (t3 - t2) * b; };
  const g = 0.6, g2 = (g * uG * (1 - GATE_AT)) / ((1 - uG) * GATE_AT);
  return x < GATE_AT ? uG * herm(x / GATE_AT, 0, g) : uG + (1 - uG) * herm((x - GATE_AT) / (1 - GATE_AT), g2, 0);
}

/** how much of the real land shows, by the same time: none until the camera nears the gate, all just after it */
export const reveal = (x: number) => MathUtils.smoothstep(x, GATE_AT - 0.14, GATE_AT + 0.05);

/**
 * The path from the hall eye H (looking at HL) to the land eye E (looking at EL), all in land units.
 * The gate sits where the line toward the destination first crosses into the realm, a little inside it,
 * low enough that the map fills the frame, looking down ahead at about 34 degrees.
 */
export function divePath(land: Land, H: Vector3, HL: Vector3, E: Vector3, EL: Vector3) {
  const d = new Vector3(EL.x - H.x, 0, EL.z - H.z);
  const len = d.length() || 1;
  d.divideScalar(len);
  const half = WORLD / 2;
  let t = 0;
  while (t < len && (Math.abs(H.x + d.x * t) > half || Math.abs(H.z + d.z * t) > half)) t += 1;
  t = Math.min(len * 0.8, t + 50);
  const G = new Vector3(H.x + d.x * t, 0, H.z + d.z * t);
  // the last view's heading, reversed: the move comes in along its line, from a little behind and above it,
  // so it settles instead of swinging round
  const back = new Vector3(E.x - EL.x, 0, E.z - EL.z).normalize();
  const ground = Math.max(0, land.heightAt(G.x, G.z));
  G.y = Math.max(ground + 38, 52);
  // at the gate the camera faces part of the way from its way in toward the last view, so the turn is spread over the
  // whole move; of those headings it takes the one with the most land ahead, so the map turns into land, not open sea
  const ahead = (G.y - ground) / Math.tan(MathUtils.degToRad(34));
  const h = new Vector3(), best = d.clone(), fdir = back.clone().negate();
  let bestScore = -Infinity;
  for (let f = 0; f <= 1.0001; f += 0.1) {
    h.copy(d).lerp(fdir, f);
    if (h.lengthSq() < 1e-4) continue;
    h.normalize();
    let landy = 0;
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2, r = k ? ahead * 0.45 : 0;
      if (land.heightAt(G.x + h.x * ahead + Math.sin(a) * r, G.z + h.z * ahead + Math.cos(a) * r) > 0.3) landy++;
    }
    const score = landy / 9 - 0.5 * Math.abs(f - 0.5);
    if (score > bestScore) { bestScore = score; best.copy(h); }
  }
  const GL = new Vector3(G.x + best.x * ahead, 0, G.z + best.z * ahead);
  GL.y = Math.max(0, land.heightAt(GL.x, GL.z));
  const A = E.clone().addScaledVector(back, 55);
  A.y = Math.max(E.y + 14, land.heightAt(A.x, A.z) + 8);
  const eye = new CatmullRomCurve3([H.clone(), G, A, E.clone()], false, 'centripetal');
  const look = new CatmullRomCurve3([HL.clone(), GL, EL.clone(), EL.clone()], false, 'centripetal');
  // the gate's share of the path's length: the curve passes it at t = 1/3
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (eye.getUtoTmapping(m, 0) < 1 / 3) lo = m; else hi = m; }
  return { eye, look, uG: lo };
}

/** The hall drawn off screen and laid over the land with a dissolving edge. */
export function makeDissolve(renderer: WebGLRenderer) {
  const mat = new ShaderMaterial({
    uniforms: { uHall: { value: null }, uK: { value: 0 }, uAspect: { value: 1 }, uCenter: { value: new Vector2(0.5, 0.5) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uHall;
      uniform float uK, uAspect;
      uniform vec2 uCenter;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 p = (vUv - uCenter) * vec2(uAspect, 1.0);
        float r = length(p) / length(vec2(uAspect, 1.0) * 0.5);
        float edge = r * 0.72 + ln_fbm3(vUv * vec2(uAspect, 1.0) * 3.2 + 4.0) * 0.38;
        float w = 0.16, m = smoothstep(uK * (1.1 + w) - w, uK * (1.1 + w), edge);
        vec3 col = texture2D(uHall, vUv).rgb;
        col += vec3(0.85, 0.92, 1.0) * m * (1.0 - m) * 0.6; // a thin rim of frost where the map turns real
        gl_FragColor = vec4(col, m);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const cam = new OrthographicCamera();
  const size = new Vector2();
  let rt: WebGLRenderTarget | null = null;

  return {
    /** compile the programs the dissolve needs, so the first dive does not stall */
    warm(hallScene: Object3D, hallCam: Parameters<WebGLRenderer['render']>[1]) {
      const w = new WebGLRenderTarget(4, 4, { type: HalfFloatType });
      renderer.setRenderTarget(w);
      renderer.compile(hallScene, hallCam);
      renderer.render(hallScene, hallCam);
      renderer.setRenderTarget(null);
      w.dispose();
      renderer.compile(scene, cam);
    },
    /** draw the hall off screen; the land is already on screen */
    drawHall(hallScene: Object3D, hallCam: Parameters<WebGLRenderer['render']>[1]) {
      renderer.getDrawingBufferSize(size);
      if (!rt) rt = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 2 });
      else if (rt.width !== size.x || rt.height !== size.y) rt.setSize(size.x, size.y);
      renderer.setRenderTarget(rt);
      renderer.render(hallScene, hallCam);
      renderer.setRenderTarget(null);
    },
    /** lay the hall over the land; k is how much of the land shows */
    compose(k: number, cx = 0.5, cy = 0.5) {
      mat.uniforms.uCenter.value.set(cx, cy);
      mat.uniforms.uHall.value = rt!.texture;
      mat.uniforms.uK.value = k;
      mat.uniforms.uAspect.value = size.x / size.y;
      const auto = renderer.autoClear, exposure = renderer.toneMappingExposure;
      renderer.autoClear = false;
      renderer.toneMappingExposure = 1;
      renderer.render(scene, cam);
      renderer.autoClear = auto;
      renderer.toneMappingExposure = exposure;
    },
    release() { rt?.dispose(); rt = null; },
  };
}
