import { ACESFilmicToneMapping, FogExp2, MathUtils, PCFShadowMap, PerspectiveCamera, PointLight, SRGBColorSpace, Scene, Vector3, WebGLRenderer, type IUniform } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { HS, WORLD, landUniforms, loadLand, makeTerrain, type Land } from './land';
import { makeSea } from './water';
import { makeForest } from './trees';
import { makeSkyRig } from './sky';
import { makeSnow } from './snow';
import { makeCastles, type Site } from './castles';
import { makeCloth } from './flags';
import { makeFlames, makeRisers } from './fx';
import { makeHall } from './hall';
import { HOUSES, houseById, sigilSVG } from './houses';
import { along, divePath, makeDissolve, reveal } from './dive';
import { houseView, pickViews, type View } from './views';

const canvas = document.getElementById('land') as HTMLCanvasElement;
const status = document.getElementById('status')!;
const stats = document.getElementById('stats')!;
const timeInput = document.getElementById('time') as HTMLInputElement;
const timeName = document.getElementById('time-name')!;
const snowBtn = document.getElementById('snow') as HTMLButtonElement;
const houseRow = document.getElementById('house-row')!;
const labelLayer = document.getElementById('labels')!;
const diveBtn = document.getElementById('dive') as HTMLButtonElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(max-width: 48rem), (pointer: coarse)').matches;

function webgl2() { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }

if (!webgl2()) status.textContent = 'This look test needs WebGL 2, which this browser does not offer.';
else start().catch((e) => { status.textContent = 'The land could not load. ' + (e as Error).message; console.error(e); });


async function start() {
  const t0 = performance.now();
  status.textContent = 'Loading the land';
  const land = await loadLand();

  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // nothing that casts a shadow moves; shadows redraw only when the light does

  const scene = new Scene();
  const camera = new PerspectiveCamera(phone ? 50 : 38, 1, 0.1, 3000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;

  const U = landUniforms(land);
  scene.add(makeTerrain(land, U, phone ? 256 : 512));
  scene.add(makeSea(U));
  const forest = makeForest(land, phone ? 6000 : 26000);
  scene.add(forest);

  /* ---- the seven castles, their flags, smoke and fires ---- */
  const castles = makeCastles(land.sites);
  scene.add(castles.mesh);
  const flags = makeCloth(castles.flags, 'flag', U.uTime);
  scene.add(flags);
  const smoke = makeRisers(castles.chimneys, { per: phone ? 12 : 24, rise: 4.5, speed: 0.55, spread: 0.45, size: 0.85, color: '#c3c7ce', opacity: 0.32, wind: 0.9 }, U.uTime);
  const steam = makeRisers(castles.steam, { per: 40, rise: 2.6, speed: 0.35, spread: 0.6, size: 1.2, color: '#e9eef3', opacity: 0.28, wind: 0.5 }, U.uTime);
  const flames = makeFlames(castles.fires, U.uTime);
  scene.add(smoke.points, steam.points, flames.mesh);
  const fireLights = castles.fires.map((f) => { const l = new PointLight(0xff8a3c, 0, 16, 2); l.position.copy(f.pos).y += 0.5; scene.add(l); return l; });

  const rig = makeSkyRig(renderer, scene);
  const snow = makeSnow(phone ? 1500 : 5000);
  scene.add(snow.points);

  const hall = makeHall(land, U, castles.mesh, flags, U.uTime);
  const fogBase = (scene.fog as FogExp2).density;
  // the hall is drawn with its own camera during the dive: the same move, scaled down onto the table
  const hallCam = new PerspectiveCamera(camera.fov, 1, 0.01, 80);
  const dissolve = makeDissolve(renderer);
  const sc = hall.realm.scale.x, origin = hall.realm.position;
  const toLand = (p: Vector3) => p.clone().sub(origin).divideScalar(sc);
  const toHall = (p: Vector3, out: Vector3) => out.copy(p).multiplyScalar(sc).add(origin);

  // shadows are drawn once per scene and again only when their light moves
  const dirty = { land: true, hall: true };
  const shade = (w: 'land' | 'hall') => { renderer.shadowMap.needsUpdate = dirty[w]; dirty[w] = false; };


  /* ---- views: land views from the bake, one per House, and the great hall ---- */
  const views: Record<string, View> = { ...pickViews(land), hall: { ...hall.view, world: 'hall' } };
  for (const s of land.sites) views[s.id] = houseView(land, s, castles.tops[s.id]);

  // one icon button per House in the panel, one label per castle on the land
  const shortName = (id: string) => (id === 'arrival' ? 'Stronghold' : houseById(id).name.replace(/^House /, ''));
  for (const h of HOUSES) {
    if (!views[h.id]) continue;
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.view = h.id; b.className = 'house-btn';
    b.setAttribute('aria-label', h.name); b.title = h.name;
    b.innerHTML = sigilSVG(h);
    houseRow.append(b);
  }
  const labels = land.sites.map((s) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'house-label'; b.dataset.view = s.id;
    b.innerHTML = `${sigilSVG(houseById(s.id))}<span>${shortName(s.id)}</span>`;
    b.setAttribute('aria-label', `Go to ${houseById(s.id).name}`);
    labelLayer.append(b);
    return { el: b, at: new Vector3(s.x, castles.tops[s.id] + 0.9, s.z), shown: false };
  });

  let world: 'land' | 'hall' = 'land';
  let goalEye: Vector3 | null = null, goalLook: Vector3 | null = null;
  function enter(w: 'land' | 'hall') {
    world = w;
    controls.minDistance = w === 'hall' ? 1.2 : 3;
    controls.maxDistance = w === 'hall' ? 12 : 420;
    snow.points.visible = w === 'land' && snowing;
    labelLayer.hidden = w === 'hall';
    diveBtn.textContent = w === 'hall' ? 'Dive into the map' : 'Back to the hall';
  }
  function fly(name: string, instant = false) {
    const v = views[name];
    if (!v) return;
    document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
    if (dive) endDive();
    if (v.world !== world && !instant) { startDive(v); return; }
    const cut = instant || reduced || v.world !== world;
    if (v.world !== world) enter(v.world);
    if (cut) { camera.position.copy(v.eye); controls.target.copy(v.look); goalEye = goalLook = null; }
    else { goalEye = v.eye.clone(); goalLook = v.look.clone(); }
  }
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-view]');
    if (b) fly(b.dataset.view!);
  });
  controls.addEventListener('start', () => { goalEye = goalLook = null; });

  /* ---- the dive, hall to land and back ---- */
  type Dive = { path: ReturnType<typeof divePath>; dir: 1 | -1; t0: number; dur: number; end: View; H: Vector3; HL: Vector3; E: Vector3; EL: Vector3; hold?: number };
  let dive: Dive | null = null;
  function startDive(v: View) {
    const inward = world === 'hall';
    const H = inward ? toLand(camera.position) : toLand(views.hall.eye), HL = inward ? toLand(controls.target) : toLand(views.hall.look);
    const E = inward ? v.eye.clone() : camera.position.clone(), EL = inward ? v.look.clone() : controls.target.clone();
    dive = { path: divePath(land, H, HL, E, EL), dir: inward ? 1 : -1, t0: performance.now(), dur: reduced ? 900 : 6000, end: v, H, HL, E, EL };
    goalEye = goalLook = null;
    controls.enabled = false;
    labelLayer.hidden = true;
    snow.points.visible = snowing;
    diveBtn.textContent = 'Skip';
  }
  function endDive() {
    if (!dive) return;
    const v = dive.end;
    dive = null;
    dissolve.release();
    controls.enabled = true;
    enter(v.world);
    camera.position.copy(v.eye);
    controls.target.copy(v.look);
    controls.update();
  }
  // a click, a key or the wheel during the dive skips to its end
  for (const ev of ['pointerdown', 'wheel'] as const) canvas.addEventListener(ev, () => { if (dive) endDive(); }, { passive: true });
  addEventListener('keydown', (e) => { if (dive && e.key === 'Escape') endDive(); });
  diveBtn.addEventListener('click', () => { if (dive) endDive(); else fly(world === 'hall' ? 'arrival' : 'hall'); });

  const eyeL = new Vector3(), lookL = new Vector3(), hv = new Vector3();
  function diveFrame(now: number) {
    const d = dive!;
    const s = d.hold ?? MathUtils.clamp((now - d.t0) / d.dur, 0, 1);
    const x = d.dir > 0 ? s : 1 - s;
    let k: number;
    if (reduced) {
      // no flight: the hall simply gives way to the land where the camera is going
      k = x;
      camera.position.copy(d.E); camera.lookAt(d.EL);
      hallCam.position.copy(toHall(d.H, hv)); hallCam.lookAt(toHall(d.HL, hv));
    } else {
      // even speed along the path; the look curve shares its knots, so it is read at the same curve time
      const t = d.path.eye.getUtoTmapping(along(x, d.path.uG), 0);
      d.path.eye.getPoint(t, eyeL);
      d.path.look.getPoint(t, lookL);
      if (x < 0.45) eyeL.y = Math.max(eyeL.y, (1.35 - origin.y) / sc); // clear of the candles on the table
      eyeL.y = Math.max(eyeL.y, land.heightAt(eyeL.x, eyeL.z) + 1.2);
      k = reveal(x);
      camera.position.copy(eyeL); camera.lookAt(lookL);
      hallCam.position.copy(toHall(eyeL, hv)); hallCam.lookAt(toHall(lookL, hv));
    }
    if (k <= 0) drawHall(hallCam);
    else if (k >= 1) drawLand();
    else {
      hall.update(clock);
      shade('hall');
      dissolve.drawHall(hall.scene, hallCam);
      drawLand();
      dissolve.compose(k);
    }
    if (s >= 1) endDive();
  }

  /* ---- time of day, morning to blue hour ---- */
  const names: [number, string][] = [[0.3, 'Morning'], [0.75, 'Golden hour'], [1.01, 'Blue hour']];
  let landExposure = 1, night = 0;
  function setTime() {
    const t = Number(timeInput.value) / 1000;
    rig.setTime(t);
    dirty.land = true;
    landExposure = renderer.toneMappingExposure;
    timeName.textContent = names.find(([e]) => t < e)![1];
    snow.uniforms.uBright.value = 1 - t * 0.55;
    night = MathUtils.smoothstep(t, 0.45, 0.95);
    castles.uniforms.uNight.value = night;
    flames.uniforms.uBright.value = 0.35 + night * 0.9;
    smoke.uniforms.uBright.value = steam.uniforms.uBright.value = 1 - t * 0.6;
    hall.setTime(t);
  }
  timeInput.addEventListener('input', setTime);
  setTime();

  let snowing = !reduced;
  function setSnow(on: boolean) { snowing = on; snow.points.visible = on && world === 'land'; snowBtn.setAttribute('aria-pressed', String(on)); }
  snowBtn.addEventListener('click', () => setSnow(!snowing));
  setSnow(snowing);
  enter('land');
  fly('above', true);
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__look = { scene, hall: hall.scene, renderer, camera, fly, get diving() { return !!dive; }, hold: (t: number) => { if (dive) dive.hold = t; } };

  // pixel ratio starts at the screen's and steps down when a weak GPU cannot hold the frame rate
  let pr = Math.min(devicePixelRatio, phone ? 1.5 : 1.75);
  const prFloor = phone ? 0.75 : 0.85;
  let adapt = true, tried: { fps: number; pr: number } | null = null;
  const pointSized: Record<string, IUniform>[] = [snow.uniforms, smoke.uniforms, steam.uniforms, ...hall.risers];
  let W = 1, H = 1;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    camera.aspect = hallCam.aspect = W / H;
    camera.updateProjectionMatrix();
    hallCam.updateProjectionMatrix();
    const px = (H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const u of pointSized) u.uPx.value = px;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* ---- labels follow their castles, and hide behind hills ---- */
  const v3 = new Vector3(), step = new Vector3();
  function placeLabels() {
    for (const l of labels) {
      v3.copy(l.at).project(camera);
      let show = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05;
      if (show) {
        step.copy(camera.position).sub(l.at).divideScalar(20);
        const p = l.at.clone();
        for (let k = 1; k < 20 && show; k++) { p.add(step); if (land.heightAt(p.x, p.z) > p.y) show = false; }
      }
      if (show !== l.shown) { l.el.classList.toggle('is-hidden', !show); l.el.tabIndex = show ? 0 : -1; l.shown = show; }
      if (show) l.el.style.transform = `translate(${((v3.x + 1) / 2) * W}px, ${((1 - v3.y) / 2) * H}px)`;
    }
  }

  function drawLand() {
    const flick = 0.85 + 0.15 * Math.sin(clock * 13) * Math.sin(clock * 7.3);
    fireLights.forEach((l) => { l.intensity = night * 30 * flick; });
    // thin the haze as the camera climbs, so the whole realm stays readable from above
    const fog = scene.fog as FogExp2;
    fog.density = fogBase * MathUtils.clamp(70 / Math.max(1, camera.position.y), 0.2, 1);
    renderer.toneMappingExposure = landExposure;
    shade('land');
    renderer.render(scene, camera);
  }
  function drawHall(cam: PerspectiveCamera) {
    hall.update(clock);
    renderer.toneMappingExposure = 1.0;
    shade('hall');
    renderer.render(hall.scene, cam);
  }

  /* ---- loop ---- */
  let last = performance.now(), clock = 0, frames = 0, acc = 0, firstFrame = 0;
  // draw the land once and the hall off screen once before the first frame, so every program is compiled
  // and both shadow maps exist before the first dive
  renderer.compile(scene, camera); // every object, also the ones the first view leaves out of frame
  drawLand();
  renderer.compile(hall.scene, hallCam);
  hallCam.position.copy(views.hall.eye); hallCam.lookAt(views.hall.look);
  shade('hall');
  dissolve.warm(hall.scene, hallCam);
  fly('hall', true);

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    if (!reduced) clock += dt;
    U.uTime.value = clock;
    snow.uniforms.uTime.value = clock;
    snow.uniforms.uCam.value.copy(camera.position);

    if (dive) diveFrame(now);
    else {
      if (goalEye && goalLook) {
        const k = 1 - Math.exp(-dt * 2.2);
        camera.position.lerp(goalEye, k);
        controls.target.lerp(goalLook, k);
        if (camera.position.distanceTo(goalEye) < 0.05) goalEye = goalLook = null;
      }
      controls.update(dt);
      if (world === 'land') {
        // never let the camera sink into a hill
        const ground = land.heightAt(camera.position.x, camera.position.z) + 1.2;
        if (camera.position.y < ground) camera.position.y = ground;
        drawLand();
        placeLabels();
      } else {
        camera.position.clamp(hall.bounds.min, hall.bounds.max);
        drawHall(camera);
      }
    }

    if (!firstFrame) {
      firstFrame = performance.now() - t0;
      status.textContent = '';
      document.documentElement.classList.add('is-ready');
    }
    frames++; acc += dt;
    if (acc > 0.5) {
      const fps = frames / acc;
      // a step down that does not buy frames means the limit is elsewhere (a capped display, the CPU): undo it and stop
      if (dive) tried = null; // two scenes a frame during the dive say nothing about the normal frame rate
      else if (tried) {
        if (fps < tried.fps * 1.12) { pr = tried.pr; resize(); adapt = false; }
        tried = null;
      } else if (adapt && fps < 42 && pr > prFloor && now - t0 > 4000) {
        tried = { fps, pr };
        pr = Math.max(prFloor, pr - 0.15);
        resize();
      }
      const i = renderer.info.render;
      stats.textContent = `${Math.round(fps)} fps at ${pr.toFixed(2)}x, ${(i.triangles / 1e6).toFixed(2)} M triangles, ${i.calls} draw calls, ${forest.count.toLocaleString()} trees, first view in ${(firstFrame / 1000).toFixed(1)} s, ${(land.bytes / 1024 / 1024).toFixed(1)} MB of land data`;
      frames = 0; acc = 0;
    }
  });
}

