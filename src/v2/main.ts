import Lenis from 'lenis';
import {
  ACESFilmicToneMapping, CatmullRomCurve3, Color, FogExp2, MathUtils, PCFShadowMap, PerspectiveCamera, PointLight, SRGBColorSpace, Scene,
  Vector3, WebGLRenderer, type IUniform,
} from 'three';
import { WORLD, landUniforms, loadLand, makeTerrain } from '../look/land';
import { makeSea } from '../look/water';
import { makeForest } from '../look/trees';
import { makeSkyRig } from '../look/sky';
import { makeSnow } from '../look/snow';
import { makeCastles } from '../look/castles';
import { makeCloth } from '../look/flags';
import { makeFlames, makeRisers } from '../look/fx';
import { houseById, sigilSVG } from '../look/houses';
import { journeyPlaces, type View } from '../look/views';
import { makeJourneyFx } from '../site/journey-fx';
import { makeEngraver } from './engrave';

/*
 * v2, the Atlas of the North. Stop 0 is the whole island seen from high above, drifting slowly;
 * the first scroll brings the camera down to the first House, then it rides from castle to castle
 * on one scroll value, as in v1. After the journey comes the board: every project pinned on paper.
 */

const STOPS = ['island', 'govresolve', 'provenance', 'pharmsignals', 'sovereign', 'intervue', 'erp', 'trials', 'raven'] as const;
type StopId = (typeof STOPS)[number];
const LAST = STOPS.length - 1;
const DWELL = 0.3;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

const params = new URLSearchParams(location.search);
const engraveId = params.get('engrave') as StopId | null;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || (import.meta.env.DEV && params.has('reduce'));
const phone = matchMedia('(max-width: 48rem), (pointer: coarse)').matches;
const root = document.documentElement;
const canvas = document.getElementById('realm') as HTMLCanvasElement;
const labelLayer = document.getElementById('labels')!;
const hud = document.getElementById('hud')!;
const topBar = document.querySelector<HTMLElement>('.top')!;
const routeList = document.getElementById('route')!;
const nextLink = document.getElementById('next') as HTMLAnchorElement;
const journey = document.getElementById('journey')!;
const sections = STOPS.map((id) => document.getElementById(id)!);
const titleOf = (i: number) => {
  const h = sections[i].querySelector('h1, h2')!.textContent!.trim();
  return i >= 1 && i <= 6 ? `House ${h}` : i === 0 ? 'The island' : h;
};

// sigils on the folios, the same shapes as the banners on the map
for (const f of document.querySelectorAll<HTMLElement>('.folio[data-house]')) {
  f.querySelector('.folio-text')?.insertAdjacentHTML('afterbegin', sigilSVG(houseById(f.dataset.house!), 'sigil folio-sigil'));
}

/* ---- the board: notes come up in a short stagger as it scrolls in ---- */
const notes = [...document.querySelectorAll<HTMLElement>('.board .note')];
if (!reduced && 'IntersectionObserver' in window) {
  notes.forEach((c) => c.classList.add('is-waiting'));
  const io = new IntersectionObserver((entries) => {
    let n = 0;
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const c = en.target as HTMLElement;
      io.unobserve(c);
      c.style.transitionDelay = `${n++ * 70}ms`;
      c.classList.remove('is-waiting');
      setTimeout(() => { c.style.transitionDelay = ''; }, 1000 + n * 70);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  notes.forEach((c) => io.observe(c));
}

/* ---- the loader: real progress, never more than 6 s ---- */
const pctEl = document.getElementById('load-pct');
const shares = { fonts: 0, height: 0, masks: 0, build: 0, warm: 0 };
const weights = { fonts: 0.08, height: 0.5, masks: 0.1, build: 0.14, warm: 0.18 };
function report(k: keyof typeof shares, v: number) {
  shares[k] = Math.max(shares[k], v);
  const sum = (Object.keys(shares) as (keyof typeof shares)[]).reduce((a, key) => a + shares[key] * weights[key], 0);
  if (pctEl) pctEl.textContent = String(Math.min(99, Math.round(sum * 100))).padStart(3, '0');
}
let repeat = false;
try { repeat = sessionStorage.getItem('atlas-seen') === '1'; } catch { /* blocked storage */ }
document.fonts.ready.then(() => report('fonts', 1));
function loaded() {
  if (root.classList.contains('is-loaded')) return;
  if (pctEl) pctEl.textContent = '100';
  root.classList.add('is-loaded');
  performance.mark('atlas-loaded');
  try { sessionStorage.setItem('atlas-seen', '1'); } catch { /* fine */ }
}
setTimeout(loaded, 6000);

/* ---- scroll: one value, 0 at the island, 8 at the Rookery ---- */
const lenis = reduced || engraveId ? null : new Lenis({ autoRaf: false, anchors: false });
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
const topOf = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0);

function go(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  measure();
  const y = topOf(el);
  const far = Math.abs(progressAt(y) - pTarget) > 1.5;
  if (lenis && !far) lenis.scrollTo(y, { duration: 2.6, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2) });
  else { if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y); snapNext = true; }
  history.replaceState(null, '', '#' + id);
  const head = el.querySelector<HTMLElement>('h1, h2');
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
addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
  if (scrollNow() >= journeyEnd - innerHeight * 0.5) return;
  const here = Math.round(pTarget);
  if (e.key === 'PageDown' || e.key === 'ArrowDown') { e.preventDefault(); go(here >= LAST ? 'board' : STOPS[Math.min(LAST, Math.floor(pTarget + 0.01) + 1)]); }
  else if (e.key === 'PageUp' || e.key === 'ArrowUp') { if (here === 0 && pTarget < 0.01) return; e.preventDefault(); go(STOPS[Math.max(0, Math.ceil(pTarget - 0.01) - 1)]); }
});
addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && document.getElementById(id)) go(id); });
const hashId = decodeURIComponent(location.hash.slice(1));
if (hashId && document.getElementById(hashId)) {
  history.scrollRestoration = 'manual';
  requestAnimationFrame(() => {
    measure();
    const y = topOf(document.getElementById(hashId)!);
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y);
    pTarget = pCam = progressAt(y); snapNext = true;
  });
}

/* ---- the route legend: every stop, where you are, where you have been ---- */
routeList.innerHTML = STOPS.map((id, i) => `<li><a href="#${id}" title="${titleOf(i)}"><span class="route-num">${i ? ROMAN[i] : '0'}</span><span class="route-name">${titleOf(i).replace(/^House /, '')}</span></a></li>`).join('');
const routeLinks = [...routeList.querySelectorAll('a')];
let shown = -1;
function setStop(i: number) {
  if (i === shown) return;
  shown = i;
  routeLinks.forEach((a, k) => {
    a.classList.toggle('is-here', k === i);
    hud.classList.toggle('is-start', i === 0);
    a.classList.toggle('is-past', k < i);
    if (k === i) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
  });
  if (i < LAST) { nextLink.href = '#' + STOPS[i + 1]; nextLink.textContent = `Next: ${titleOf(i + 1)}`; }
  else { nextLink.href = '#board'; nextLink.textContent = 'Next: the board'; }
  if (scrollNow() < journeyEnd - innerHeight) history.replaceState(null, '', i === 0 ? location.pathname + location.search : '#' + STOPS[i]);
}

function webgl2() { if (import.meta.env.DEV && params.has('nogl')) return false; try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }
if (!webgl2()) { root.classList.add('no-webgl'); loaded(); plainLoop(); }
else start().catch((e) => { console.error(e); root.classList.add('no-webgl'); loaded(); plainLoop(); });

function plainLoop() {
  const tick = (now: number) => {
    lenis?.raf(now);
    pTarget = progressAt(scrollNow());
    setStop(Math.min(LAST, Math.floor(pTarget + 0.5)));
    hud.classList.toggle('is-away', scrollNow() > journeyEnd - innerHeight * 0.6);
    topBar.classList.toggle('is-solid', scrollNow() > journeyEnd - innerHeight * 0.05);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function start() {
  const land = await loadLand('/terrain/', (f, k) => report(f ? 'masks' : 'height', k));
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!engraveId });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const camera = new PerspectiveCamera(phone ? 50 : 38, 1, engraveId ? 1 : 0.1, engraveId ? 700 : 3000);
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
  snow.points.visible = !reduced && !engraveId;
  scene.add(snow.points);
  const fogBase = (scene.fog as FogExp2).density;
  let shadowDirty = true;
  report('build', 0.6);

  /* ---- the stops as views ---- */
  const places = journeyPlaces(land);
  const views = {} as Record<StopId, View>;
  const centre = new Vector3(8, 0, 12);
  const islandEye = centre.clone().add(new Vector3(-44, phone ? 380 : 400, 280));
  // the gaze aims left of the island's heart, so the island itself sits in the clear half beside the folio
  const islandLook = centre.clone().add(new Vector3(phone ? 0 : -58, 0, phone ? 40 : 10));
  views.island = { eye: islandEye.clone(), look: islandLook.clone(), world: 'land' };
  const spots = STOPS.slice(1).map((id) => {
    if (id === 'trials') return { at: places.field, top: places.field.y + 2, dist: 34, lookUp: 0.5 };
    if (id === 'raven') return { at: places.rook, top: places.rook.y + 2, dist: 34, lookUp: 0.5 };
    const s = land.sites.find((x) => x.id === id)!, kind = houseById(id).kind;
    const dist = kind === 'fortress' ? 32 : kind === 'watchtower' ? 28 : 27;
    return { at: new Vector3(s.x, s.y, s.z), top: castles.tops[id], dist, lookUp: kind === 'watchtower' ? 0.5 : 0.35 };
  });
  const flat = (a: Vector3, b: Vector3) => new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
  const home = land.sites.find((x) => x.id === 'arrival')!;
  const homeV = new Vector3(home.x, home.y, home.z);
  spots.forEach((sp, j) => {
    const from = j === 0 ? homeV : spots[j - 1].at;
    const dir = flat(from, sp.at);
    if (j < spots.length - 1) dir.add(flat(sp.at, spots[j + 1].at).multiplyScalar(0.6)).normalize();
    const side = new Vector3(dir.z, 0, -dir.x);
    const eye = sp.at.clone().addScaledVector(dir, -sp.dist).addScaledVector(side, sp.dist * 0.3);
    eye.y = Math.max(sp.at.y + sp.dist * 0.42, land.heightAt(eye.x, eye.z) + 3);
    const look = sp.at.clone().setY(sp.at.y + (sp.top - sp.at.y) * sp.lookUp);
    const q = new Vector3();
    for (let tries = 0; tries < 30; tries++) {
      let blocked = false;
      for (let k = 1; k < 24 && !blocked; k++) { q.lerpVectors(eye, look, k / 24); blocked = land.heightAt(q.x, q.z) + 0.8 > q.y; }
      if (!blocked) break;
      eye.y += 2;
    }
    views[STOPS[j + 1]] = { eye, look, world: 'land' };
  });
  const all = STOPS.map((id) => views[id]);
  const eyes = new CatmullRomCurve3(all.map((v) => v.eye.clone()), false, 'centripetal');
  const probe = new Vector3();
  const lifts = all.slice(0, -1).map((v, i) => {
    if (i === 0) return 0; // the descent from the island view is already from high above
    let lift = MathUtils.clamp(v.eye.distanceTo(all[i + 1].eye) * 0.22, 6, 40);
    for (let k = 1; k < 80; k++) {
      const f = k / 80;
      eyes.getPoint((i + f) / LAST, probe);
      const need = land.heightAt(probe.x, probe.z) + 6 - probe.y;
      if (need > 0) lift = Math.max(lift, need / Math.max(0.15, Math.sin(Math.PI * f)));
    }
    return lift;
  });
  const gaze = all.map((v) => v.look.clone().sub(v.eye).normalize());

  // braziers where each House's view shows them, left of the castle and low, clear of ridges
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
      if (c.y < 0.6 || Math.abs(c.y - 1.6 - sp.at.y) > 3) continue;
      let clear = true;
      for (let k = 1; k < 16 && clear; k++) { q.lerpVectors(v.eye, c, k / 16); clear = land.heightAt(q.x, q.z) + 0.3 < q.y; }
      if (!clear || v.eye.distanceTo(c) - v.eye.distanceTo(sp.at) > 1.5) continue;
      const n = c.clone().project(probeCam);
      const d = Math.hypot(n.x + 0.22, n.y + 0.28) + Math.max(0, 14 - v.eye.distanceTo(c)) * 0.05;
      if (d < score) { score = d; best = c.clone().setY(c.y - 1.6); }
    }
    return best;
  });
  const fx = makeJourneyFx(scene, land, homeV, spots.map((sp, j) => ({ at: sp.at, top: sp.top, eye: views[STOPS[j + 1]].eye })), brazierAt, U.uTime, phone);
  fx.raven.visible = !reduced && !engraveId;

  // labels above the castles; from the island view they make the whole map a legend
  const labels = land.sites.filter((s) => s.id !== 'arrival').map((s) => {
    const b = document.createElement('a');
    b.className = 'house-label'; b.href = '#' + s.id; b.tabIndex = -1;
    b.innerHTML = `${sigilSVG(houseById(s.id))}<span>${houseById(s.id).name.replace(/^House /, '')}</span>`;
    labelLayer.append(b);
    return { el: b, at: new Vector3(s.x, castles.tops[s.id] + 0.9, s.z), shown: false };
  });

  /* ---- light follows the journey: bright day over the island, blue hour at the Rookery ---- */
  let landExposure = 1, night = 0, lastT = -1;
  const tint = new Color(), tintTo = new Color('#76839f');
  function setTime(p: number) {
    // over the island a low morning sun, so the ridges throw long shadows and read as relief
    const t = Math.round((MathUtils.lerp(0.2, 0.06, MathUtils.clamp(p, 0, 1)) + 0.94 * MathUtils.clamp((p - 1) / (LAST - 1), 0, 1) ** 1.5) * 120) / 120;
    if (t === lastT) return;
    lastT = t;
    rig.setTime(t);
    shadowDirty = true;
    landExposure = renderer.toneMappingExposure;
    snow.uniforms.uBright.value = 1 - t * 0.55;
    night = MathUtils.smoothstep(t, 0.45, 0.95);
    castles.uniforms.uNight.value = night;
    flames.uniforms.uBright.value = 0.35 + night * 0.9;
    smoke.uniforms.uBright.value = steam.uniforms.uBright.value = 1 - t * 0.6;
    fx.setTint(tint.set('#eef2f6').lerp(tintTo, t));
  }
  setTime(pCam);

  /* ---- size; the map kept clear of the folio: right of it when wide, above it when narrow ---- */
  let pr = Math.min(devicePixelRatio, phone ? 1.5 : 1.75);
  if (engraveId) pr = 1;
  const prFloor = phone ? 0.75 : 0.85;
  let adapt = true, tried: { fps: number; pr: number } | null = null;
  const pointSized: Record<string, IUniform>[] = [snow.uniforms, smoke.uniforms, steam.uniforms];
  let W = 1, H = 1;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    const wide = W >= 900;
    const dx = engraveId ? 0 : wide ? W * 0.2 : 0, dy = engraveId || wide ? 0 : H * 0.17;
    camera.aspect = W / H;
    if (dx || dy) camera.setViewOffset(W, H, -dx, dy, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const px = (H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const u of pointSized) u.uPx.value = px;
    fx.setPx(px);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* ---- place the camera for a progress value ---- */
  const eyeL = new Vector3(), lookL = new Vector3(), gz = new Vector3();
  let clock = 0, intro = reduced || repeat || engraveId || pTarget > 0.05 ? 1 : 0;
  function place(p: number) {
    const i = Math.min(LAST - 1, Math.floor(p)), s = p - i;
    const e = MathUtils.clamp((s - DWELL) / (1 - DWELL), 0, 1);
    const f = e * e * e * (e * (e * 6 - 15) + 10);
    eyes.getPoint((i + f) / LAST, eyeL);
    eyeL.y += Math.sin(Math.PI * f) * lifts[i];
    const dA = gaze[i], dB = gaze[i + 1], ang = Math.acos(MathUtils.clamp(dA.dot(dB), -1, 1));
    if (ang < 1e-3) gz.copy(dA);
    else gz.copy(dA).multiplyScalar(Math.sin((1 - f) * ang)).addScaledVector(dB, Math.sin(f * ang)).divideScalar(Math.sin(ang));
    if (i === 0) {
      // the island drifts: a slow sway round its centre while you rest above it, fading as you descend;
      // on the very first visit the camera also sinks down out of the high cloud
      const sway = (reduced ? 0 : Math.sin(clock * 0.11) * 0.1) * (1 - f);
      const rel = eyeL.clone().sub(centre);
      rel.applyAxisAngle(new Vector3(0, 1, 0), sway);
      const k = 1 - (1 - intro) ** 3;
      rel.multiplyScalar(1 + (1 - k) * 0.55 * (1 - f));
      eyeL.copy(centre).add(rel);
      gz.applyAxisAngle(new Vector3(0, 1, 0), sway * (1 - f));
      // near the top of the descent the gaze stays on the island's heart
      const toC = islandLook.clone().sub(eyeL).normalize();
      gz.lerp(toC, (1 - f) * (1 - f)).normalize();
    }
    lookL.copy(eyeL).addScaledVector(gz, 20);
    eyeL.y = Math.max(eyeL.y, land.heightAt(eyeL.x, eyeL.z) + 3);
    camera.position.copy(eyeL); camera.lookAt(lookL);
  }

  function draw() {
    const flick = 0.85 + 0.15 * Math.sin(clock * 13) * Math.sin(clock * 7.3);
    fireLights.forEach((l) => { l.intensity = night * 30 * flick; });
    const fog = scene.fog as FogExp2;
    fog.density = fogBase * MathUtils.clamp(70 / Math.max(1, camera.position.y), 0.12, 1);
    renderer.toneMappingExposure = landExposure;
    renderer.shadowMap.needsUpdate = shadowDirty;
    shadowDirty = false;
    renderer.render(scene, camera);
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
      if (show) l.el.style.transform = `translate(${MathUtils.clamp(((v3.x + 1) / 2) * W, 80, W - 80)}px, ${((1 - v3.y) / 2) * H}px)`;
    }
  }

  /* ---- plates: one still of a stop, engraved, for the bake script ---- */
  if (engraveId) {
    const idx = STOPS.indexOf(engraveId);
    fx.route.visible = false;
    fx.clouds.visible = false;
    fx.braziers.forEach((o) => { o.visible = false; });
    setTime(1.4); // a clear morning light reads best as ink
    place(Math.max(1, idx));
    const v = views[engraveId];
    camera.position.copy(v.eye);
    // a touch further back and higher than the stop itself, so the whole castle sits in the plate
    // how close each plate stands: the lone watchtower wants a nearer look than a whole town
    const near: Partial<Record<StopId, number>> = { provenance: 0.5, govresolve: 0.9, erp: 0.85, intervue: 0.85 };
    camera.position.sub(v.look).multiplyScalar(near[engraveId] ?? 0.78).add(v.look);
    camera.position.y = Math.max(camera.position.y, land.heightAt(camera.position.x, camera.position.z) + 3);
    camera.lookAt(v.look);
    fx.update(Math.max(1, idx), 1, 0, 0);
    const engraver = makeEngraver(renderer);
    renderer.shadowMap.needsUpdate = true;
    engraver.render(scene, camera);
    engraver.render(scene, camera);
    (window as unknown as Record<string, unknown>).__plateReady = true;
    loaded();
    return;
  }

  place(pCam);
  renderer.compile(scene, camera);
  draw();
  report('build', 1);
  report('warm', 1);
  loaded();
  let introFrom = 0;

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
    topBar.classList.toggle('is-solid', y > journeyEnd - innerHeight * 0.05);
    if (reduced) pCam = Math.min(LAST, Math.floor(pTarget + 0.35));
    else if (snapNext) pCam = pTarget;
    else pCam += (pTarget - pCam) * (1 - Math.exp(-dt * 4));
    snapNext = false;
    setStop(Math.min(LAST, Math.floor(pCam + 0.5)));
    if (y >= journeyEnd) return;
    if (!reduced) clock += dt;
    U.uTime.value = clock;
    snow.uniforms.uTime.value = clock;
    if (intro < 1) {
      if (!introFrom) introFrom = now + 250;
      intro = Math.min(1, Math.max(0, (now - introFrom) / 3200));
      if (pTarget > 0.05) intro = 1;
    }
    setTime(pCam);
    place(pCam);
    // over the island the clouds are thin enough to see it all; they thicken as you come down into the land
    fx.update(pCam, reduced ? 1 : dt, clock, night, MathUtils.clamp(pCam * 1.4, 0, 1));
    snow.uniforms.uCam.value.copy(camera.position);
    // snow falls round the camera; from the island's height it would be a few huge flakes, so it waits for the descent
    snow.points.visible = !reduced && camera.position.y < 140;
    draw();
    placeLabels(pCam < DWELL || pCam > 1 - DWELL * 0.5);

    frames++; acc += dt;
    if (acc > 0.5) {
      const fps = frames / acc;
      if (tried) { if (fps < tried.fps * 1.12) { pr = tried.pr; resize(); adapt = false; } tried = null; }
      else if (adapt && fps < 42 && pr > prFloor && now > 5000) { tried = { fps, pr }; pr = Math.max(prFloor, pr - 0.15); resize(); }
      frames = 0; acc = 0;
    }
  };
  requestAnimationFrame(loop);
  root.classList.add('is-ready');
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__atlas = { renderer, camera, scene, go, views, get p() { return pCam; }, replayIntro() { intro = 0; introFrom = 0; } };
  void WORLD;
}
