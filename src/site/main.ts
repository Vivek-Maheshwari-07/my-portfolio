import Lenis from 'lenis';
import {
  ACESFilmicToneMapping, CatmullRomCurve3, Color, CylinderGeometry, FogExp2, Group, MathUtils, Mesh, MeshStandardMaterial, PCFShadowMap,
  PerspectiveCamera, Plane, PointLight, Raycaster, SRGBColorSpace, Scene, Vector2, Vector3, WebGLRenderer, type IUniform,
} from 'three';
import { WORLD, landUniforms, loadLand, makeTerrain } from '../look/land';
import { makeSea } from '../look/water';
import { makeForest } from '../look/trees';
import { makeSkyRig } from '../look/sky';
import { makeSnow } from '../look/snow';
import { makeCastles } from '../look/castles';
import { makeCloth } from '../look/flags';
import { makeFlames, makeRisers } from '../look/fx';
import { makeHall } from '../look/hall';
import { houseById, sigilSVG } from '../look/houses';
import { along, divePath, makeDissolve, reveal } from '../look/dive';
import { journeyPlaces, type View } from '../look/views';
import { makeJourneyFx } from './journey-fx';

/*
 * The journey: one scroll value drives one camera. Stop 0 is the great hall; the first scroll dives into the
 * map on the war table; then the camera rides one curve past the six Houses, the Trials and the Rookery.
 * Each stop is a real section with an id, so every stop has a link of its own.
 */

const STOPS = ['arrival', 'govresolve', 'provenance', 'pharmsignals', 'sovereign', 'intervue', 'erp', 'trials', 'raven'] as const;
type StopId = (typeof STOPS)[number];
const LAST = STOPS.length - 1;
/** share of each stop's scroll during which the camera rests, before it sets off for the next one */
const DWELL = 0.3;

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || (import.meta.env.DEV && new URLSearchParams(location.search).has('reduce'));
const root = document.documentElement;
const phone = matchMedia('(max-width: 48rem), (pointer: coarse)').matches;
const canvas = document.getElementById('realm') as HTMLCanvasElement;
const labelLayer = document.getElementById('labels')!;
const hud = document.getElementById('hud')!;
const routeName = document.getElementById('route-name')!;
const routeMap = document.getElementById('route-map')!;
const nextLink = document.getElementById('next') as HTMLAnchorElement;
const journey = document.getElementById('journey')!;
const sections = STOPS.map((id) => document.getElementById(id)!);
const titleOf = (i: number) => sections[i].querySelector('h1, h2')!.textContent!.trim();

// every House panel carries its sigil, the same shapes as its banner on the map
for (const panel of document.querySelectorAll<HTMLElement>('[data-house]')) {
  panel.insertAdjacentHTML('afterbegin', sigilSVG(houseById(panel.dataset.house!), 'sigil panel-sigil'));
}

/* ---- the Archive: its cards come up in a short stagger as the board scrolls in (at once with reduced motion) ---- */
const cards = [...document.querySelectorAll<HTMLElement>('.board .card')];
if (!reduced && 'IntersectionObserver' in window) {
  cards.forEach((c) => c.classList.add('is-waiting'));
  const io = new IntersectionObserver((entries) => {
    let n = 0;
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const c = en.target as HTMLElement;
      io.unobserve(c);
      c.style.transitionDelay = `${n++ * 70}ms`;
      c.classList.remove('is-waiting');
      setTimeout(() => { c.style.transitionDelay = ''; }, 900 + n * 70);
    }
  }, { rootMargin: '0px 0px -10% 0px' });
  cards.forEach((c) => io.observe(c));
}

/* ---- the loader: real progress (fonts, the land, building the scene, the first frame), and never more than 6 s ---- */
const pctEl = document.getElementById('load-pct');
const shares = { fonts: 0, height: 0, masks: 0, build: 0, warm: 0 };
const weights = { fonts: 0.08, height: 0.5, masks: 0.1, build: 0.14, warm: 0.18 };
function report(k: keyof typeof shares, v: number) {
  shares[k] = Math.max(shares[k], v);
  const sum = (Object.keys(shares) as (keyof typeof shares)[]).reduce((a, key) => a + shares[key] * weights[key], 0);
  if (pctEl) pctEl.textContent = String(Math.min(99, Math.round(sum * 100))).padStart(3, '0');
}
let repeat = false;
try { repeat = sessionStorage.getItem('realm-seen') === '1'; } catch { /* storage may be blocked */ }
document.fonts.ready.then(() => report('fonts', 1));
function loaded() {
  if (root.classList.contains('is-loaded')) return;
  if (pctEl) pctEl.textContent = '100';
  root.classList.add('is-loaded');
  performance.mark('realm-loaded');
  try { sessionStorage.setItem('realm-seen', '1'); } catch { /* fine */ }
}
const risen = () => { if (!root.classList.contains('is-risen')) { root.classList.add('is-risen'); performance.mark('realm-risen'); } };
setTimeout(() => { loaded(); risen(); }, 6000);

/* ---- scroll: Lenis turns the wheel into one smooth value; the stops' tops turn that into progress 0..8 ---- */
const lenis = reduced ? null : new Lenis({ autoRaf: false, anchors: false });
let tops: number[] = [], journeyEnd = 0;
function measure() {
  tops = sections.map((s) => s.getBoundingClientRect().top + scrollY);
  journeyEnd = journey.getBoundingClientRect().bottom + scrollY;
}
measure();
new ResizeObserver(() => { measure(); lenis?.resize(); }).observe(document.body);
const scrollNow = () => (lenis ? lenis.scroll : scrollY);
function progressAt(y: number) {
  if (y <= tops[0]) return 0;
  for (let i = 0; i < LAST; i++) if (y < tops[i + 1]) return i + (y - tops[i]) / (tops[i + 1] - tops[i]);
  return LAST;
}

let pTarget = progressAt(scrollNow()), pCam = pTarget, snapNext = true;

/** go to a section: the next or last stop flies there, anything further is a cut, so no one rides the whole realm by accident */
function go(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  measure();
  const y = el.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
  const far = Math.abs(progressAt(y) - pTarget) > 1.5;
  if (lenis && !far) lenis.scrollTo(y, { duration: 2.6, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2) });
  else { if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y); snapNext = true; }
  history.replaceState(null, '', '#' + id);
  const head = el.matches('h1, h2') ? el : el.querySelector<HTMLElement>('h1, h2');
  if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
}
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const id = a.getAttribute('href')!.slice(1);
  if (!document.getElementById(id)) return;
  e.preventDefault();
  go(id);
});
// PageDown, PageUp and the arrow keys move stop by stop while the journey is on screen
addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, [contenteditable]')) return;
  if (scrollNow() >= journeyEnd - innerHeight * 0.5) return;
  const here = Math.round(pTarget);
  if (e.key === 'PageDown' || e.key === 'ArrowDown') { e.preventDefault(); go(here >= LAST ? 'archive' : STOPS[Math.min(LAST, Math.floor(pTarget + 0.01) + 1)]); }
  else if (e.key === 'PageUp' || e.key === 'ArrowUp') { if (here === 0 && pTarget < 0.01) return; e.preventDefault(); go(STOPS[Math.max(0, Math.ceil(pTarget - 0.01) - 1)]); }
});
// a new hash typed into the address bar goes there the same way
addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && document.getElementById(id)) go(id); });
// a link straight to a stop lands on it, with the camera already there
const hashId = decodeURIComponent(location.hash.slice(1));
if (hashId && document.getElementById(hashId)) {
  history.scrollRestoration = 'manual';
  requestAnimationFrame(() => {
    measure();
    const el = document.getElementById(hashId)!;
    const y = el.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y);
    pTarget = pCam = progressAt(y); snapNext = true;
  });
}

/* ---- the HUD: where you are, the route as dots, and the next stop ---- */
let shown = -1;
function setStop(i: number) {
  if (i === shown) return;
  shown = i;
  routeName.textContent = sections[i].dataset.name ?? titleOf(i);
  if (i < LAST) { nextLink.href = '#' + STOPS[i + 1]; nextLink.textContent = `Next: ${titleOf(i + 1)}`; }
  else { nextLink.href = '#archive'; nextLink.textContent = 'Next: every project'; }
  routeMap.querySelectorAll('a').forEach((a, k) => {
    a.classList.toggle('is-here', k === i);
    a.classList.toggle('is-past', k < i);
    if (k === i) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
  });
  if (scrollNow() < journeyEnd - innerHeight) history.replaceState(null, '', i === 0 ? location.pathname + location.search : '#' + STOPS[i]);
}
function drawRoute(points: { x: number; z: number }[]) {
  const P = points.map((p) => [8 + (p.x / WORLD + 0.5) * 84, 8 + (p.z / WORLD + 0.5) * 84]);
  const line = `<polyline class="route-line" points="${P.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" />`;
  const dots = P.map((p, i) => `<a href="#${STOPS[i]}" aria-label="${titleOf(i)}"><circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" /></a>`).join('');
  routeMap.innerHTML = line + dots;
  shown = -1;
}

function webgl2() { if (import.meta.env.DEV && new URLSearchParams(location.search).has('nogl')) return false; try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }

if (!webgl2()) {
  root.classList.add('no-webgl');
  loaded(); risen();
  plainLoop();
} else {
  start().catch((e) => { console.error(e); root.classList.add('no-webgl'); loaded(); risen(); plainLoop(); });
}

/** without the map the page still scrolls smoothly and the HUD still follows */
function plainLoop() {
  const tick = (now: number) => {
    lenis?.raf(now);
    pTarget = progressAt(scrollNow());
    setStop(Math.min(LAST, Math.floor(pTarget + 0.5)));
    hud.classList.toggle('is-away', scrollNow() > journeyEnd - innerHeight * 0.6);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function start() {
  const land = await loadLand('/terrain/', (f, k) => report(f ? 'masks' : 'height', k));
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const camera = new PerspectiveCamera(phone ? 50 : 38, 1, 0.1, 3000);
  const hallCam = new PerspectiveCamera(camera.fov, 1, 0.01, 80);

  const U = landUniforms(land);
  scene.add(makeTerrain(land, U, phone ? 256 : 512));
  scene.add(makeSea(U));
  scene.add(makeForest(land, phone ? 6000 : 26000));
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
  snow.points.visible = !reduced;
  scene.add(snow.points);
  const hall = makeHall(land, U, castles.mesh, flags, U.uTime);
  const fogBase = (scene.fog as FogExp2).density;
  report('build', 0.6);
  const dissolve = makeDissolve(renderer);
  const sc = hall.realm.scale.x, origin = hall.realm.position;
  const toLand = (p: Vector3) => p.clone().sub(origin).divideScalar(sc);
  const toHall = (p: Vector3, out: Vector3) => out.copy(p).multiplyScalar(sc).add(origin);
  const dirty = { land: true, hall: true };
  const shade = (w: 'land' | 'hall') => { renderer.shadowMap.needsUpdate = dirty[w]; dirty[w] = false; };

  /* ---- the stops as camera views, and the route through them ---- */
  const places = journeyPlaces(land);
  const views = {} as Record<StopId, View>;
  views.arrival = { ...hall.view, world: 'hall' };
  // each stop is seen along the journey, looking the way between where the camera came from and where it goes next,
  // so the camera turns a little at each leg instead of swinging round to every castle's gate
  const spots = STOPS.slice(1).map((id) => {
    if (id === 'trials') return { at: places.field, top: places.field.y + 2, dist: 24, lookUp: 0.5 };
    if (id === 'raven') return { at: places.rook, top: places.rook.y + 2, dist: 24, lookUp: 0.5 };
    const s = land.sites.find((x) => x.id === id)!, kind = houseById(id).kind;
    const dist = kind === 'fortress' ? 18 : kind === 'watchtower' ? 17 : 15;
    return { at: new Vector3(s.x, s.y, s.z), top: castles.tops[id], dist, lookUp: kind === 'watchtower' ? 0.5 : 0.35 };
  });
  const flat = (a: Vector3, b: Vector3) => new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
  const home = land.sites.find((x) => x.id === 'arrival')!;
  spots.forEach((sp, j) => {
    const from = j === 0 ? new Vector3(home.x, 0, home.z) : spots[j - 1].at;
    const dir = flat(from, sp.at);
    if (j < spots.length - 1) dir.add(flat(sp.at, spots[j + 1].at).multiplyScalar(0.6)).normalize();
    const side = new Vector3(dir.z, 0, -dir.x);
    const eye = sp.at.clone().addScaledVector(dir, -sp.dist).addScaledVector(side, sp.dist * 0.3);
    eye.y = Math.max(sp.at.y + sp.dist * 0.42, land.heightAt(eye.x, eye.z) + 3);
    const look = sp.at.clone().setY(sp.at.y + (sp.top - sp.at.y) * sp.lookUp);
    // the castle must be in plain sight: raise the eye until no ridge stands between it and the keep
    const q = new Vector3();
    for (let tries = 0; tries < 30; tries++) {
      let blocked = false;
      for (let k = 1; k < 24 && !blocked; k++) { q.lerpVectors(eye, look, k / 24); blocked = land.heightAt(q.x, q.z) + 0.8 > q.y; }
      if (!blocked) break;
      eye.y += 2;
    }
    views[STOPS[j + 1]] = { eye, look, world: 'land' };
  });
  const landStops = STOPS.slice(1).map((id) => views[id]);
  const eyes = new CatmullRomCurve3(landStops.map((v) => v.eye.clone()), false, 'centripetal');
  // rise between stops, more for longer legs, so the camera flies over the land instead of through it
  // each leg rises by one smooth arch, tall enough to clear every ridge under it, worked out once here rather than
  // by clamping the camera frame by frame, which made it hop over cliffs
  const probe = new Vector3();
  const lifts = landStops.slice(0, -1).map((v, i) => {
    let lift = MathUtils.clamp(v.eye.distanceTo(landStops[i + 1].eye) * 0.22, 6, 40);
    for (let k = 1; k < 80; k++) {
      const f = k / 80;
      eyes.getPoint((i + f) / (LAST - 1), probe);
      const need = land.heightAt(probe.x, probe.z) + 6 - probe.y;
      if (need > 0) lift = Math.max(lift, need / Math.max(0.15, Math.sin(Math.PI * f)));
    }
    return lift;
  });
  const dive = divePath(land, toLand(hall.view.eye), toLand(hall.view.look), views.govresolve.eye, views.govresolve.look);
  const stronghold = land.sites.find((s) => s.id === 'arrival')!;
  drawRoute([stronghold, ...landStops.map((v) => v.look)]);

  // the raven, the ink route, the fog over the land ahead and the braziers, all on the same progress
  // each House's brazier stands where its stop's view shows it: beside the castle, toward the camera, clear of ridges
  const probeCam = new PerspectiveCamera(camera.fov, 1.6, 0.1, 3000);
  const brazierAt = spots.slice(0, 6).map((sp, j) => {
    const v = views[STOPS[j + 1]];
    probeCam.position.copy(v.eye); probeCam.lookAt(v.look); probeCam.updateMatrixWorld();
    let best = sp.at.clone(), score = Infinity;
    const c = new Vector3(), q = new Vector3();
    for (const r of [6, 7.5, 9]) for (let a = 0; a < 18; a++) {
      const ang = (a / 18) * Math.PI * 2;
      c.set(sp.at.x + Math.cos(ang) * r, 0, sp.at.z + Math.sin(ang) * r);
      c.y = land.heightAt(c.x, c.z) + 1.6;
      if (c.y < 0.6 || Math.abs(c.y - 1.6 - sp.at.y) > 3) continue; // dry ground, near the castle's own level
      let clear = true;
      for (let k = 1; k < 16 && clear; k++) { q.lerpVectors(v.eye, c, k / 16); clear = land.heightAt(q.x, q.z) + 0.3 < q.y; }
      if (!clear) continue;
      const toCam = v.eye.distanceTo(c) - v.eye.distanceTo(sp.at);
      if (toCam > 1.5) continue; // beside or in front of the castle, not hidden behind it
      const n = c.clone().project(probeCam);
      // the map sits right of the panel, so the castle is at the probe's centre: stand left of it, low, clear of the HUD
      const d = Math.hypot(n.x + 0.22, n.y + 0.28) + Math.max(0, 14 - v.eye.distanceTo(c)) * 0.05;
      if (d < score) { score = d; best = c.clone().setY(c.y - 1.6); }
    }
    return best;
  });
  const fx = makeJourneyFx(scene, land, new Vector3(stronghold.x, stronghold.y, stronghold.z),
    spots.map((sp, j) => ({ at: sp.at, top: sp.top, eye: views[STOPS[j + 1]].eye })), brazierAt, U.uTime, phone);
  fx.raven.visible = !reduced;

  // in the hall a candle follows the cursor across the war table; on touch screens it waits by the map's edge
  const candle = new Group();
  const wax = new Mesh(new CylinderGeometry(0.045, 0.05, 0.2, 10).translate(0, 0.1, 0), new MeshStandardMaterial({ color: '#d8cdb6', roughness: 0.8 }));
  const candleFlame = makeFlames([{ pos: new Vector3(0, 0.23, 0), size: 0.07 }], U.uTime);
  const candleLight = new PointLight(0xffa24a, 3, 3.2, 2);
  candleLight.position.y = 0.32;
  candle.add(wax, candleFlame.mesh, candleLight);
  const tableY = origin.y + 0.05;
  candle.position.set(1.7, tableY, 1.5);
  hall.scene.add(candle);
  const candleGoal = candle.position.clone();
  const ray = new Raycaster(), ndc = new Vector2(), table = new Plane(new Vector3(0, 1, 0), -tableY), hit = new Vector3();
  if (!phone) addEventListener('pointermove', (e) => {
    if (pCam > 0.2) return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, hallCam);
    if (ray.ray.intersectPlane(table, hit) && Math.abs(hit.x) < 2.1 && Math.abs(hit.z) < 2.1) candleGoal.set(hit.x, tableY, hit.z);
  });

  // the map on the table starts flat, only ink, and rises into mountains once the page is ready
  let rise = reduced || repeat ? 1 : 0, riseFrom = 0;
  const mapRise = (k: number) => { hall.realm.scale.y = sc * Math.max(0.02, 1 - (1 - k) ** 3); hall.alive.value = k; dirty.hall = true; };
  mapRise(rise);

  // labels ride above the castles; a click goes to that House's stop
  const labels = land.sites.filter((s) => s.id !== 'arrival').map((s) => {
    const b = document.createElement('a');
    b.className = 'house-label'; b.href = '#' + s.id; b.tabIndex = -1;
    b.innerHTML = `${sigilSVG(houseById(s.id))}<span>${houseById(s.id).name.replace(/^House /, '')}</span>`;
    labelLayer.append(b);
    return { el: b, at: new Vector3(s.x, castles.tops[s.id] + 0.9, s.z), shown: false };
  });

  /* ---- light follows the journey: morning at the first House, blue hour at the Rookery ---- */
  let landExposure = 1, night = 0, lastT = -1;
  const dusk = new Color(), duskTo = new Color('#76839f');
  function setTime(p: number) {
    const t = Math.round((0.08 + 0.92 * MathUtils.clamp((p - 1) / (LAST - 1), 0, 1) ** 1.5) * 120) / 120; // daylight lasts, the blue hour comes at the end
    if (t === lastT) return;
    lastT = t;
    rig.setTime(t);
    dirty.land = true;
    landExposure = renderer.toneMappingExposure;
    snow.uniforms.uBright.value = 1 - t * 0.55;
    night = MathUtils.smoothstep(t, 0.45, 0.95);
    castles.uniforms.uNight.value = night;
    flames.uniforms.uBright.value = 0.35 + night * 0.9;
    smoke.uniforms.uBright.value = steam.uniforms.uBright.value = 1 - t * 0.6;
    hall.setTime(t);
    fx.setTint(dusk.set('#eef2f6').lerp(duskTo, t));
  }
  setTime(pCam);

  /* ---- size, and the map kept beside the text: right of it on wide screens, above it on narrow ones ---- */
  let pr = Math.min(devicePixelRatio, phone ? 1.5 : 1.75);
  const prFloor = phone ? 0.75 : 0.85;
  let adapt = true, tried: { fps: number; pr: number } | null = null;
  const pointSized: Record<string, IUniform>[] = [snow.uniforms, smoke.uniforms, steam.uniforms, ...hall.risers];
  let W = 1, H = 1, cx = 0.5, cy = 0.5;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    const wide = W >= 900;
    const dx = wide ? W * 0.17 : 0, dy = wide ? 0 : H * 0.17;
    for (const c of [camera, hallCam]) { c.aspect = W / H; c.setViewOffset(W, H, -dx, dy, W, H); c.updateProjectionMatrix(); }
    cx = 0.5 + dx / W; cy = 0.5 + dy / H;
    const px = (H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const u of pointSized) u.uPx.value = px;
    fx.setPx(px);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* ---- place both cameras for a progress value; returns how much of the real land shows ---- */
  const eyeL = new Vector3(), lookL = new Vector3(), hv = new Vector3(), gz = new Vector3();
  const gaze = landStops.map((v) => v.look.clone().sub(v.eye).normalize());
  function place(p: number) {
    const i = Math.min(LAST - 1, Math.floor(p)), s = p - i;
    const e = MathUtils.clamp((s - DWELL) / (1 - DWELL), 0, 1);
    if (i === 0) {
      if (e <= 0) { hallCam.position.copy(hall.view.eye); hallCam.lookAt(hall.view.look); return 0; }
      const t = dive.eye.getUtoTmapping(along(e, dive.uG), 0);
      dive.eye.getPoint(t, eyeL);
      dive.look.getPoint(t, lookL);
      if (e < 0.45) eyeL.y = Math.max(eyeL.y, (1.35 - origin.y) / sc); // clear of the candles on the table
      eyeL.y = Math.max(eyeL.y, land.heightAt(eyeL.x, eyeL.z) + 1.2);
      hallCam.position.copy(toHall(eyeL, hv)); hallCam.lookAt(toHall(lookL, hv));
      camera.position.copy(eyeL); camera.lookAt(lookL);
      return reveal(e);
    }
    const f = e * e * e * (e * (e * 6 - 15) + 10); // rest, set off gently, arrive gently
    const t = (i - 1 + f) / (LAST - 1);
    eyes.getPoint(t, eyeL);
    eyeL.y += Math.sin(Math.PI * f) * lifts[i - 1];
    // the view turns straight from one stop's heading to the next one's, by the shortest way: following a look point
    // instead swung the camera round each castle as it flew past
    const dA = gaze[i - 1], dB = gaze[i], ang = Math.acos(MathUtils.clamp(dA.dot(dB), -1, 1));
    if (ang < 1e-3) gz.copy(dA);
    else gz.copy(dA).multiplyScalar(Math.sin((1 - f) * ang)).addScaledVector(dB, Math.sin(f * ang)).divideScalar(Math.sin(ang));
    lookL.copy(eyeL).addScaledVector(gz, 20);
    eyeL.y = Math.max(eyeL.y, land.heightAt(eyeL.x, eyeL.z) + 3);
    camera.position.copy(eyeL); camera.lookAt(lookL);
    return 1;
  }

  let clock = 0;
  function drawLand() {
    const flick = 0.85 + 0.15 * Math.sin(clock * 13) * Math.sin(clock * 7.3);
    fireLights.forEach((l) => { l.intensity = night * 30 * flick; });
    const fog = scene.fog as FogExp2;
    fog.density = fogBase * MathUtils.clamp(70 / Math.max(1, camera.position.y), 0.2, 1);
    renderer.toneMappingExposure = landExposure;
    shade('land');
    renderer.render(scene, camera);
  }
  function drawHall() {
    hall.update(clock);
    renderer.toneMappingExposure = 1.0;
    shade('hall');
    renderer.render(hall.scene, hallCam);
  }

  const v3 = new Vector3(), step = new Vector3();
  function placeLabels(on: boolean) {
    labelLayer.hidden = !on;
    if (!on) return;
    for (const l of labels) {
      v3.copy(l.at).project(camera);
      let show = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05;
      if (show) {
        step.copy(camera.position).sub(l.at).divideScalar(20);
        const p = l.at.clone();
        for (let k = 1; k < 20 && show; k++) { p.add(step); if (land.heightAt(p.x, p.z) > p.y) show = false; }
      }
      if (show !== l.shown) { l.el.classList.toggle('is-hidden', !show); l.shown = show; }
      if (show) l.el.style.transform = `translate(${((v3.x + 1) / 2) * W}px, ${((1 - v3.y) / 2) * H}px)`;
    }
  }

  // compile everything and draw both shadow maps before the first frame, so the first dive does not stall
  place(1.0);
  renderer.compile(scene, camera);
  drawLand();
  renderer.compile(hall.scene, hallCam);
  hallCam.position.copy(hall.view.eye); hallCam.lookAt(hall.view.look);
  shade('hall');
  dissolve.warm(hall.scene, hallCam);
  report('build', 1);
  report('warm', 1);
  // the land is already drawn once by the warm-up, so the page is ready even if it opens below the journey
  if (scrollNow() >= journeyEnd - innerHeight) loaded();

  let last = performance.now(), frames = 0, acc = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    lenis?.raf(now);
    if (document.hidden) return;
    const y = scrollNow();
    pTarget = progressAt(y);
    hud.classList.toggle('is-away', y > journeyEnd - innerHeight * 0.6);
    // the camera follows the scroll with a little lag, never set straight from it, except after a cut
    if (reduced) pCam = Math.min(LAST, Math.floor(pTarget + 0.35));
    else if (snapNext) pCam = pTarget;
    else pCam += (pTarget - pCam) * (1 - Math.exp(-dt * 4));
    snapNext = false;
    setStop(Math.min(LAST, Math.floor(pCam + 0.5)));
    if (y >= journeyEnd) return; // the sections below cover the map: draw nothing
    if (!reduced) clock += dt;
    U.uTime.value = clock;
    snow.uniforms.uTime.value = clock;

    setTime(pCam);
    if (rise < 1) {
      if (!riseFrom && root.classList.contains('is-loaded')) riseFrom = now + 350;
      if (riseFrom && now > riseFrom) rise = Math.min(1, (now - riseFrom) / 2200);
      if (pTarget > 0.02) rise = 1;
      mapRise(rise);
      if (rise > 0.7) risen();
    } else if (!root.classList.contains('is-risen') && root.classList.contains('is-loaded')) risen();
    candle.position.lerp(candleGoal, 1 - Math.exp(-dt * 8));
    candle.visible = pCam < 0.38;
    const k = place(pCam);
    if (k > 0) fx.update(pCam, reduced ? 1 : dt, clock, night);
    snow.uniforms.uCam.value.copy(camera.position);
    if (k <= 0) drawHall();
    else if (k >= 1) drawLand();
    else {
      hall.update(clock);
      shade('hall');
      dissolve.drawHall(hall.scene, hallCam);
      drawLand();
      dissolve.compose(k, cx, cy);
    }
    placeLabels(k >= 1 && pCam > 1 - DWELL * 0.5);
    loaded();

    frames++; acc += dt;
    if (acc > 0.5) {
      const fps = frames / acc;
      const diving = pCam > DWELL && pCam < 1;
      if (diving) tried = null;
      else if (tried) { if (fps < tried.fps * 1.12) { pr = tried.pr; resize(); adapt = false; } tried = null; }
      else if (adapt && fps < 42 && pr > prFloor && now > 5000) { tried = { fps, pr }; pr = Math.max(prFloor, pr - 0.15); resize(); }
      frames = 0; acc = 0;
    }
  };
  requestAnimationFrame(loop);
  root.classList.add('is-ready');
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__site = { renderer, camera, scene, hall: hall.scene, go, get p() { return pCam; }, get target() { return pTarget; }, views, replayRise(hold = 0) { rise = hold; riseFrom = hold ? 0 : performance.now(); mapRise(hold); }, fx, sample(p: number) { place(p); return { pos: camera.position.clone(), look: lookL.clone(), dir: camera.getWorldDirection(new Vector3()) }; } };
}
