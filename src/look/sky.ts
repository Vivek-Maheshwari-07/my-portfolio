import { Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, PMREMGenerator, Scene, Vector3, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/** Keyframes for one journey, morning (0) to blue hour (1). */
export type SkyKey = { t: number; elev: number; azim: number; sun: string; sunI: number; hemiSky: string; hemiI: number; fog: string; turb: number; ray: number; exp: number; mie: number; cloud: number };
const DEFAULT_KEYS: SkyKey[] = [
  { t: 0.0, elev: 15, azim: 145, sun: '#fff0dc', sunI: 2.7, hemiSky: '#c6d3e4', hemiI: 0.35, fog: '#aebccb', turb: 4.5, ray: 1.0, exp: 0.42, mie: 0.005, cloud: 0.4 },
  { t: 0.6, elev: 5, azim: 205, sun: '#ffc489', sunI: 2.2, hemiSky: '#d3c1b3', hemiI: 0.3, fog: '#b6a79d', turb: 7, ray: 1.8, exp: 0.5, mie: 0.005, cloud: 0.35 },
  { t: 1.0, elev: -1.5, azim: 228, sun: '#7e92c8', sunI: 0.0, hemiSky: '#5a6f9e', hemiI: 1.5, fog: '#3a4868', turb: 1.2, ray: 1.2, exp: 1.25, mie: 0.0015, cloud: 0.18 },
];

export function makeSkyRig(renderer: WebGLRenderer, scene: Scene, KEYS: SkyKey[] = DEFAULT_KEYS) {
  const sky = new Sky();
  sky.scale.setScalar(4500);
  scene.add(sky);

  const envScene = new Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(4500);
  envScene.add(envSky);
  const pmrem = new PMREMGenerator(renderer);
  let envRT: WebGLRenderTarget | null = null;
  let lastElev = Infinity, lastAzim = Infinity;

  const sun = new DirectionalLight('#ffffff', 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -130; sc.right = 130; sc.top = 130; sc.bottom = -130; sc.near = 1; sc.far = 700;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);

  const hemi = new HemisphereLight('#c6d3e4', '#4d463f', 0.35);
  scene.add(hemi);

  // a cold moon takes over from the sun in the blue hour
  const moon = new DirectionalLight('#9fb4e6', 0);
  moon.position.set(-160, 180, -120);
  scene.add(moon);

  const fog = new FogExp2('#aebccb', 0.0042);
  scene.fog = fog;

  const dir = new Vector3(), c1 = new Color(), c2 = new Color();

  function setTime(t: number) {
    let a = KEYS[0], b = KEYS[1];
    if (t > KEYS[1].t) { a = KEYS[1]; b = KEYS[2]; }
    const k = MathUtils.smoothstep(t, a.t, b.t);
    const L = (x: number, y: number) => x + (y - x) * k;
    const elev = L(a.elev, b.elev), azim = L(a.azim, b.azim);

    dir.setFromSphericalCoords(1, MathUtils.degToRad(90 - elev), MathUtils.degToRad(azim));
    for (const s of [sky, envSky]) {
      const u = s.material.uniforms;
      u.sunPosition.value.copy(dir);
      u.rayleigh.value = L(a.ray, b.ray);
      u.mieCoefficient.value = (L(a.mie, b.mie) * L(a.turb, b.turb)) / 2; // r188: turbidity is folded into mie
      u.cloudCoverage.value = L(a.cloud, b.cloud);
      u.mieDirectionalG.value = 0.8;
    }
    sun.position.copy(dir).multiplyScalar(320);
    sun.color.copy(c1.set(a.sun).lerp(c2.set(b.sun), k));
    sun.intensity = L(a.sunI, b.sunI) * MathUtils.smoothstep(elev, -1.5, 3);
    // the sun keeps its shadow map even below the horizon: turning it off would recompile every lit material mid-journey
    moon.intensity = MathUtils.smoothstep(t, 0.7, 1.0) * 0.55;
    renderer.shadowMap.needsUpdate = true;
    hemi.color.copy(c1.set(a.hemiSky).lerp(c2.set(b.hemiSky), k));
    hemi.intensity = L(a.hemiI, b.hemiI);
    fog.color.copy(c1.set(a.fog).lerp(c2.set(b.fog), k));
    renderer.toneMappingExposure = L(a.exp, b.exp);

    // re-bake the sky light only when the sun has really moved
    if (Math.abs(elev - lastElev) > 0.6 || Math.abs(azim - lastAzim) > 2) {
      lastElev = elev; lastAzim = azim;
      envRT?.dispose();
      envRT = pmrem.fromScene(envScene, 0, 1, 5000);
      scene.environment = envRT.texture;
    }
    return { elev };
  }

  return {
    setTime,
    dispose() { envRT?.dispose(); pmrem.dispose(); sky.material.dispose(); envSky.material.dispose(); },
  };
}
