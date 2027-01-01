import Lenis from 'lenis';
import {
  ACESFilmicToneMapping, CatmullRomCurve3, Color, FogExp2, MathUtils, PCFShadowMap, PerspectiveCamera, PointLight, SRGBColorSpace, Scene,
  Vector2, Vector3, WebGLRenderer, type IUniform,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { WORLD, landUniforms, loadLand, makeTerrain } from '../look/land';
import { makeSea } from '../look/water';
import { makeForest } from '../look/trees';
import { makeSkyRig, type SkyKey } from '../look/sky';
import { makeSnow } from '../look/snow';
import { makeCastles } from '../look/castles';
import { makeCloth } from '../look/flags';
import { makeFlames, makeRisers } from '../look/fx';
import { houseById, sigilSVG } from '../look/houses';
import { journeyPlaces, type View } from '../look/views';
import { makeJourneyFx } from '../site/journey-fx';
import { makeRoute, makeShips } from './route';
import { makeMinimap } from './minimap';

/*
 * v3, the Atlas in motion (after v2, the Atlas of the North). Stop 0 is the whole island seen from high above, drifting slowly;
 * the first scroll brings the camera down to the first House, then it rides from castle to castle
 * on one scroll value, as in v1. After the journey comes the board: every project pinned on paper.
 */

const STOPS = ['island', 'govresolve', 'provenance', 'pharmsignals', 'sovereign', 'intervue', 'erp', 'trials', 'raven', 'ascent'] as const;
type StopId = (typeof STOPS)[number];
const LAST = STOPS.length - 1;
const DWELL = 0.3;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const RAVEN = 8; // the last stop the journey effects know; the ascent after it is a climb back up

// v3's light: a lower, warmer sun, a crimson dusk, a deep blue hour
const SKY: SkyKey[] = [
  { t: 0.0, elev: 12, azim: 145, sun: '#ffe4c2', sunI: 2.9, hemiSky: '#b7c6db', hemiI: 0.32, fog: '#b3c2d2', turb: 4.5, ray: 1.2, exp: 0.44, mie: 0.006, cloud: 0.45 },
  { t: 0.6, elev: 3.5, azim: 205, sun: '#ff9858', sunI: 2.5, hemiSky: '#c49c90', hemiI: 0.3, fog: '#c0a69a', turb: 7.5, ray: 2.1, exp: 0.54, mie: 0.007, cloud: 0.42 },
  { t: 1.0, elev: -2, azim: 228, sun: '#7e92c8', sunI: 0.0, hemiSky: '#4b5f92', hemiI: 1.45, fog: '#29355a', turb: 1.2, ray: 1.3, exp: 1.2, mie: 0.0015, cloud: 0.2 },
];

/* the film over the land: cool shadows, warm light, a soft vignette and a little grain */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new Vector2(1, 1) }, uVig: { value: 0.18 }, uGrain: { value: 0.03 }, uWarm: { value: 1 }, uMap: { value: 0 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uVig, uGrain, uWarm, uMap; uniform vec2 uRes; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, vec3(l) * vec3(1.06, 0.97, 0.8) + vec3(0.03, 0.02, 0.0), uMap * 0.42);
      c = mix(c, c * vec3(0.9, 0.97, 1.1), (1.0 - l) * 0.4);
      c = mix(c, c * vec3(1.07, 1.0, 0.92), l * 0.3 * uWarm);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.12);
      c += vec3(0.01, 0.016, 0.026) * (1.0 - l);
      vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      c *= mix(1.0 - uVig, 1.0, smoothstep(1.05, 0.25, length(q)));
      float n = fract(sin(dot(floor(vUv * uRes) + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

const params = new URLSearchParams(location.search);
const engraveId = null as StopId | null;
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
  const h = sections[i].querySelector('h1, h2, .ascent-title')!.textContent!.trim();
  return i >= 1 && i <= 6 ? `House ${h}` : i === 0 ? 'The island' : i === LAST ? 'The ascent' : h;
};

// sigils on the folios, the same shapes as the banners on the map
for (const f of document.querySelectorAll<HTMLElement>('.folio[data-house]')) {
  f.querySelector('.folio-text')?.insertAdjacentHTML('afterbegin', sigilSVG(houseById(f.dataset.house!), 'sigil folio-sigil'));
  f.querySelector('.seal')?.insertAdjacentHTML('afterbegin', sigilSVG(houseById(f.dataset.house!), 'sigil'));
}
// each folio carries its numeral, set large and outlined in crimson behind the page
for (const f of document.querySelectorAll<HTMLElement>('.folio')) {
  const n = f.querySelector('.folio-head > span')?.textContent?.replace('Folio', '').trim();
  if (n) f.dataset.num = n;
}

// the folios lean a little toward the pointer, as a page does when you reach for it
const lean = document.documentElement.style;
if (!reduced && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  addEventListener('pointermove', (e) => {
    lean.setProperty('--lean-x', `${(((e.clientY / innerHeight) - 0.5) * -3).toFixed(2)}deg`);
    lean.setProperty('--lean-y', `${(((e.clientX / innerWidth) - 0.5) * 4).toFixed(2)}deg`);
  }, { passive: true });
}
const bar = document.querySelector<HTMLElement>('.progress');

/* ---- the board ---- */
const board = document.querySelector<HTMLElement>('.board')!;
const notes = [...board.querySelectorAll<HTMLElement>('.note')];
const labelFor = new Map<string, HTMLElement>(); // filled by start(): the castle label each House's note flies out of
const flown = new Set<HTMLElement>();
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// masonry in reading order: a grid of short rows, each note spanning as many as it is tall
const ROW = 4;
function masonry() {
  const gap = parseFloat(getComputedStyle(board).getPropertyValue('--note-gap')) || 40;
  for (const n of notes) if (!n.hidden) n.style.gridRowEnd = `span ${Math.ceil((n.offsetHeight + gap) / ROW)}`;
}
board.classList.add('is-masonry');
masonry();
const mo = new ResizeObserver(() => masonry());
notes.forEach((n) => mo.observe(n));
notes.forEach((n, i) => { n.style.viewTransitionName = `note-${i}`; });

// notes come up in a short stagger as they scroll in, unless they flew in from the map
let io: IntersectionObserver | null = null;
if (!reduced && 'IntersectionObserver' in window) {
  notes.forEach((c) => c.classList.add('is-waiting'));
  io = new IntersectionObserver((entries) => {
    let n = 0;
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const c = en.target as HTMLElement;
      io!.unobserve(c);
      if (flown.has(c)) continue;
      c.style.transitionDelay = `${n++ * 70}ms`;
      c.classList.remove('is-waiting');
      setTimeout(() => { c.style.transitionDelay = ''; }, 1000 + n * 70);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  notes.forEach((c) => io!.observe(c));
}

/*
 * The signature: as the board rises over the island, each House's note leaves its castle's label and flies
 * to its place on the board. Driven per frame against the note's live slot, so it lands true while you scroll.
 */
let flightDone = false;
function fly() {
  if (flightDone || reduced) return;
  flightDone = true;
  const bandTop = board.closest('section')!.getBoundingClientRect().top;
  const land = document.querySelector<HTMLElement>('.filters')!.getBoundingClientRect().top + scrollNow() - (topBar.offsetHeight + 12);
  const shift = lenis ? land - scrollNow() : 0;
  const jobs: { el: HTMLElement; from: DOMRect; label: HTMLElement; delay: number; tilt: string }[] = [];
  let k = 0;
  for (const el of notes) {
    const id = el.dataset.from;
    const label = id ? labelFor.get(id) : undefined;
    if (!label || label.classList.contains('is-hidden') || label.closest('[hidden]')) continue;
    const from = label.getBoundingClientRect();
    if (from.bottom > bandTop || from.bottom < 0) continue; // the label must be in sight, above the rising board
    if (el.getBoundingClientRect().top - shift > innerHeight * 0.92) continue; // and its slot in sight once the board is up
    flown.add(el);
    el.classList.remove('is-waiting');
    el.classList.add('is-flying');
    jobs.push({ el, from, label, delay: k++ * 110, tilt: getComputedStyle(el).getPropertyValue('--tilt') || '0deg' });
  }
  if (!jobs.length) return;
  // bring the board up under them, so they are seen landing
  lenis?.scrollTo(land, { duration: 1.5, lock: true, easing: (t) => 1 - (1 - t) ** 3 });
  const t0 = performance.now();
  const frame = (now: number) => {
    let live = 0;
    for (const j of jobs) {
      const t = Math.min(1, Math.max(0, (now - t0 - j.delay) / 1500));
      if (t > 0) j.label.classList.add('is-flown');
      if (t >= 1) { if (j.el.classList.contains('is-flying')) { j.el.classList.remove('is-flying'); j.el.style.transform = ''; } continue; }
      live++;
      // the slot as laid out now, without the flight's own transform
      const r = j.el.getBoundingClientRect();
      const w = j.el.offsetWidth;
      const slotX = r.left + r.width / 2, slotY = r.top + r.height / 2;
      const e = ease(t);
      const sx = j.from.left + j.from.width / 2, sy = j.from.top + j.from.height / 2;
      // a short arc: up first, then down into the board
      const x = sx + (slotX - sx) * e, y = sy + (slotY - sy) * e - Math.sin(Math.PI * e) * 90;
      const sc = (j.from.width / w) * (1 - e) + e;
      const spin = (1 - e) * -14;
      j.el.style.transform = `translate(${x - slotX}px, ${y - slotY}px) scale(${sc.toFixed(4)}) rotate(calc(${j.tilt} + ${spin.toFixed(2)}deg))`;
    }
    if (live) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
function unfly() {
  // back up into the journey: the labels return to their castles, and the flight can play again
  if (!flightDone) return;
  flightDone = false;
  for (const el of flown) { el.classList.remove('is-flying'); el.style.transform = ''; }
  flown.clear();
  labelFor.forEach((l) => l.classList.remove('is-flown'));
}

// filters regroup the board; a view transition carries each note to its new place
const chips = [...document.querySelectorAll<HTMLButtonElement>('.chip')];
for (const chip of chips) chip.addEventListener('click', () => {
  const f = chip.dataset.filter!;
  const apply = () => {
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    for (const n of notes) {
      const tags = (n.dataset.tags || '').split(' ');
      n.hidden = !(f === 'all' || tags.includes('all') || tags.includes(f));
      if (!n.hidden) { n.classList.remove('is-waiting'); io?.unobserve(n); }
    }
    masonry();
  };
  type VT = { ready: Promise<void>; finished: Promise<void> };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => VT };
  if (doc.startViewTransition && !reduced) { const vt = doc.startViewTransition(apply); vt.ready.catch(() => {}); vt.finished.catch(() => {}); }
  else apply();
});

// the codex sections come up as they scroll in
const reveals = [...document.querySelectorAll<HTMLElement>('[data-reveal]')];
if (reduced || !('IntersectionObserver' in window)) reveals.forEach((r) => r.classList.add('is-in'));
else {
  const ro = new IntersectionObserver((entries) => {
    let n = 0;
    for (const en of entries) if (en.isIntersecting) {
      const el = en.target as HTMLElement;
      el.style.transitionDelay = `${n++ * 90}ms`;
      el.classList.add('is-in');
      ro.unobserve(el);
    }
  }, { rootMargin: '0px 0px -10% 0px' });
  reveals.forEach((r) => ro.observe(r));
}

// each motto pin carries its House's sigil over the words
for (const m of document.querySelectorAll<HTMLElement>('.pin-motto[data-house]')) m.insertAdjacentHTML('afterbegin', sigilSVG(houseById(m.dataset.house!), 'sigil'));

/* the closeup: a pin opens over the board, with its House's folio beside the picture */
const closeup = document.getElementById('closeup') as HTMLDialogElement;
const cuImg = closeup.querySelector('img')!, cuTitle = closeup.querySelector('.closeup-title')!, cuMore = closeup.querySelector('.closeup-more')!;
const cuRide = closeup.querySelector<HTMLAnchorElement>('.closeup-ride')!;
let cuFrom: HTMLElement | null = null;
function openPin(pin: HTMLElement) {
  const img = pin.querySelector('img')!;
  const house = pin.dataset.from || pin.dataset.house || '';
  const folio = house ? document.querySelector<HTMLElement>(`.folio[data-house="${house}"]`) : null;
  cuImg.src = img.currentSrc || img.src; cuImg.alt = img.alt;
  cuImg.width = img.width; cuImg.height = img.height;
  cuTitle.textContent = folio?.querySelector('.name')?.textContent || pin.querySelector('.pin-title')!.textContent;
  cuMore.replaceChildren(...(folio
    ? [...folio.querySelectorAll('.folio-sub, .line, .facts, .stack, .actions')].map((n) => n.cloneNode(true))
    : [...pin.querySelectorAll('.pin-line')].map((n) => n.cloneNode(true))));
  cuMore.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  cuRide.hidden = !house;
  cuRide.href = '#' + house;
  cuFrom = pin;
  lenis?.stop();
  closeup.showModal();
}
board.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.pin-media');
  if (b) openPin(b.closest<HTMLElement>('.note')!);
});
closeup.addEventListener('click', (e) => { if (e.target === closeup) closeup.close(); });
closeup.querySelector('.closeup-x')!.addEventListener('click', () => closeup.close());
cuRide.addEventListener('click', () => { cuFrom = null; closeup.close(); });
closeup.addEventListener('close', () => {
  lenis?.start();
  cuFrom?.querySelector<HTMLElement>('.pin-media')?.focus({ preventScroll: true });
  cuFrom = null;
});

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
try { repeat = sessionStorage.getItem('atlas3-seen') === '1'; } catch { /* blocked storage */ }
document.fonts.ready.then(() => report('fonts', 1));
function loaded() {
  if (root.classList.contains('is-loaded')) return;
  if (pctEl) pctEl.textContent = '100';
  root.classList.add('is-loaded');
  performance.mark('atlas-loaded');
  try { sessionStorage.setItem('atlas3-seen', '1'); } catch { /* fine */ }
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

/* ---- each folio turns in like a page as you arrive, and turns away as you leave; the seal is stamped on arrival ---- */
const leaves = sections.map((sec) => sec.querySelector<HTMLElement>('.folio, .ascent-card')!);
const turnState = leaves.map(() => ({ a: NaN, o: NaN, arrived: false }));
const swing = phone ? 30 : 62;
function turnFolios(p: number) {
  for (let i = 0; i <= LAST; i++) {
    const t = p - i, st = turnState[i], el = leaves[i];
    const arrived = t > -0.15 && t < 0.7;
    if (arrived !== st.arrived) { st.arrived = arrived; sections[i].classList.toggle('is-arrived', arrived); }
    if (reduced) continue;
    if (t < -1.2 || t > 1.2) { if (st.o !== 0) { st.o = 0; el.classList.add('is-turned'); } continue; }
    const inn = i === 0 ? 1 : MathUtils.smoothstep(t, -0.55, -0.08);
    const out = i === LAST ? 0 : i === 0 ? MathUtils.smoothstep(t, 0.22, 0.6) : MathUtils.smoothstep(t, 0.5, 0.86);
    const a = Math.round(((1 - inn) * swing - out * swing) * 10) / 10;
    const o = Math.round(Math.max(0, Math.min(inn, 1 - out)) * 100) / 100;
    if (a !== st.a) { st.a = a; el.style.setProperty('--turn', `${a}deg`); }
    if (o !== st.o) { st.o = o; el.style.setProperty('--fade', String(o)); el.classList.toggle('is-turned', o < 0.03); }
  }
}

function webgl2() { if (import.meta.env.DEV && params.has('nogl')) return false; try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }
if (!webgl2()) { root.classList.add('no-webgl'); loaded(); plainLoop(); }
else start().catch((e) => { console.error(e); root.classList.add('no-webgl'); loaded(); plainLoop(); });

function plainLoop() {
  const tick = (now: number) => {
    lenis?.raf(now);
    pTarget = progressAt(scrollNow());
    setStop(Math.min(LAST, Math.floor(pTarget + 0.5)));
    turnFolios(pTarget);
    bar?.style.setProperty('--p', String(Math.min(1, pTarget / LAST)));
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
  const terrain = makeTerrain(land, U, phone ? 256 : 512);
  scene.add(terrain);
  const sea = makeSea(U, { floes: false, deep: [0.012, 0.04, 0.062], shallow: [0.06, 0.16, 0.17], map: true });
  scene.add(sea);
  const seaMap = sea.userData.map as { uMap: IUniform<number>; uMapExp: IUniform<number> };
  const forest = makeForest(land, phone ? 6000 : 26000);
  scene.add(forest);
  const castles = makeCastles(land.sites);
  scene.add(castles.mesh);
  const flags = makeCloth(castles.flags, 'flag', U.uTime);
  scene.add(flags);
  const smoke = makeRisers(castles.chimneys, { per: phone ? 12 : 24, rise: 4.5, speed: 0.55, spread: 0.45, size: 0.85, color: '#c3c7ce', opacity: 0.32, wind: 0.9 }, U.uTime);
  const steam = makeRisers(castles.steam, { per: 40, rise: 2.6, speed: 0.35, spread: 0.6, size: 1.2, color: '#e9eef3', opacity: 0.28, wind: 0.5 }, U.uTime);
  const flames = makeFlames(castles.fires, U.uTime);
  // embers: sparks lifting off every fire, brightest after dark
  const embers = makeRisers(castles.fires.map((f) => f.pos.clone().setY(f.pos.y + 0.3)), { per: phone ? 10 : 22, rise: 3.2, speed: 1.1, spread: 0.55, size: 0.16, color: '#ff7a36', opacity: 0.95, additive: true, wind: 0.7 }, U.uTime);
  scene.add(smoke.points, steam.points, flames.mesh, embers.points);
  const fireLights = castles.fires.map((f) => { const l = new PointLight(0xff8a3c, 0, 16, 2); l.position.copy(f.pos).y += 0.5; scene.add(l); return l; });
  const keyLight = new PointLight(0xffc896, 0, 60, 1.6);
  scene.add(keyLight);
  const rig = makeSkyRig(renderer, scene, SKY);
  // the film: bloom on the fires and the sun, then the grade; phones draw straight, to keep their frame rate
  const film = !phone && !engraveId;
  const composer = film ? new EffectComposer(renderer) : null;
  const bloom = new UnrealBloomPass(new Vector2(256, 256), 0.5, 0.55, 2);
  const grade = new ShaderPass(GRADE);
  if (composer) {
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    composer.addPass(grade);
  }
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
  const islandEye = centre.clone().add(new Vector3(-40, phone ? 330 : 270, 270));
  // the gaze aims left of the island's heart, so the island itself sits in the clear half beside the folio
  const islandLook = centre.clone().add(new Vector3(phone ? 0 : -48, 0, phone ? 40 : 14));
  views.island = { eye: islandEye.clone(), look: islandLook.clone(), world: 'land' };
  const spots = STOPS.slice(1, RAVEN + 1).map((id) => {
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
  // the ascent: back up over the whole island, centred now that no folio stands beside it
  const ascentLook = centre.clone().add(new Vector3(0, 0, phone ? 30 : 14));
  views.ascent = { eye: ascentLook.clone().add(new Vector3(-40, phone ? 420 : 330, 300)), look: ascentLook, world: 'land' };
  const all = STOPS.map((id) => views[id]);
  const eyes = new CatmullRomCurve3(all.map((v) => v.eye.clone()), false, 'centripetal');
  const probe = new Vector3();
  const lifts = all.slice(0, -1).map((v, i) => {
    if (i === 0 || i === LAST - 1) return 0; // the descent from the island view, and the climb back, are already high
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

  /* ---- the red ink route, ships on the map's sea, and the field map ---- */
  const route = makeRoute(land, spots.map((sp) => sp.at));
  scene.add(route.mesh);
  const ships = makeShips(centre);
  scene.add(ships.group);
  let reveal = reduced || pTarget > 0.05 ? 1 : 0, revealFrom = 0;
  route.uniforms.uReveal.value = reveal;
  const fieldEl = document.querySelector<HTMLElement>('.fieldmap');
  const fieldCanvas = fieldEl?.querySelector('canvas') ?? null;
  const field = fieldCanvas ? makeMinimap(fieldCanvas, land, route.path, spots.map((sp, j) => ({ x: sp.at.x, z: sp.at.z, label: ROMAN[j + 1] }))) : null;
  fieldCanvas?.addEventListener('click', (e) => { const k = field!.pick(e.clientX, e.clientY); if (k >= 0) go(STOPS[k + 1]); });
  const camDir = new Vector3();
  // how far along the road the journey has come, eased the same way as the camera
  function ridden(p: number) {
    if (p <= 1) return 0;
    if (p >= RAVEN) return 1;
    const i = Math.floor(p), e = MathUtils.clamp((p - i - DWELL) / (1 - DWELL), 0, 1);
    const f = e * e * e * (e * (e * 6 - 15) + 10);
    return MathUtils.lerp(route.stopS[i - 1], route.stopS[i], f);
  }

  // labels above the castles; from the island view they make the whole map a legend
  let hoverId = '';
  const labels = land.sites.filter((s) => s.id !== 'arrival').map((s) => {
    const b = document.createElement('a');
    b.className = 'house-label'; b.href = '#' + s.id; b.tabIndex = -1;
    const motto = document.querySelector(`.folio[data-house="${s.id}"] .folio-sub .words`)?.textContent?.trim() ?? '';
    b.innerHTML = `${sigilSVG(houseById(s.id))}<span>${houseById(s.id).name.replace(/^House /, '')}</span>${motto ? `<em class="tip">${motto}</em>` : ''}`;
    b.addEventListener('pointerenter', () => { hoverId = s.id; });
    b.addEventListener('pointerleave', () => { if (hoverId === s.id) hoverId = ''; });
    labelLayer.append(b);
    labelFor.set(s.id, b);
    return { el: b, at: new Vector3(s.x, castles.tops[s.id] + 0.9, s.z), shown: false };
  });

  /* ---- light follows the journey: bright day over the island, blue hour at the Rookery ---- */
  let landExposure = 1, night = 0, lastT = -1, lastMap = -1;
  const fogDay = new Color(), parchFog = new Color('#cdbb98');
  const tint = new Color(), tintTo = new Color('#76839f');
  function setTime(p: number) {
    // over the island a low morning sun, so the ridges throw long shadows and read as relief
    // and on the climb back up, the island at dusk with every castle lit
    const day = MathUtils.lerp(0.2, 0.06, MathUtils.clamp(p, 0, 1)) + 0.94 * MathUtils.clamp((p - 1) / (RAVEN - 1), 0, 1) ** 1.5;
    const t = Math.round(MathUtils.lerp(day, 0.3, MathUtils.smoothstep(p, RAVEN, LAST)) * 120) / 120;
    if (t === lastT) return;
    lastT = t;
    rig.setTime(t);
    shadowDirty = true;
    landExposure = renderer.toneMappingExposure;
    fogDay.copy((scene.fog as FogExp2).color);
    snow.uniforms.uBright.value = 1 - t * 0.55;
    night = MathUtils.smoothstep(t, 0.45, 0.95);
    castles.uniforms.uNight.value = night;
    flames.uniforms.uBright.value = 0.35 + night * 0.9;
    embers.uniforms.uBright.value = 0.45 + night * 1.6;
    grade.uniforms.uWarm.value = 1 - night * 0.7;
    smoke.uniforms.uBright.value = steam.uniforms.uBright.value = 1 - t * 0.6;
    fx.setTint(tint.set('#eef2f6').lerp(tintTo, t));
  }
  setTime(pCam);

  /* ---- size; the map kept clear of the folio: right of it when wide, above it when narrow ---- */
  let pr = Math.min(devicePixelRatio, phone ? 1.5 : 1.75);
  if (engraveId) pr = 1;
  const prFloor = phone ? 0.75 : 0.85;
  let adapt = true, tried: { fps: number; pr: number } | null = null;
  const pointSized: Record<string, IUniform>[] = [snow.uniforms, smoke.uniforms, steam.uniforms, embers.uniforms];
  let W = 1, H = 1, centred = 0, lastShift = -1;
  // the map kept clear of the folio: right of it when wide, above it when narrow; the ascent eases it back to centre
  function shiftView(c: number) {
    const k = Math.round((1 - c) * 100) / 100;
    if (k === lastShift) return;
    lastShift = k;
    const wide = W >= 900;
    const dx = wide ? W * 0.2 * k : 0, dy = wide ? 0 : H * 0.17 * k;
    if (dx || dy) camera.setViewOffset(W, H, -dx, dy, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    if (composer) { composer.setPixelRatio(pr); composer.setSize(W, H); }
    grade.uniforms.uRes.value.set(W * pr, H * pr);
    camera.aspect = W / H;
    lastShift = -1;
    shiftView(centred);
    const px = (H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const u of pointSized) u.uPx.value = px;
    fx.setPx(px);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* ---- place the camera for a progress value ---- */
  const eyeL = new Vector3(), lookL = new Vector3(), gz = new Vector3();
  const baseFov = camera.fov;
  // the pointer, eased: the camera leans toward it a little, so the land reads as a solid thing
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  if (!reduced && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    addEventListener('pointermove', (e) => { ptr.tx = e.clientX / innerWidth - 0.5; ptr.ty = e.clientY / innerHeight - 0.5; }, { passive: true });
  }
  // the island rises out of the map: land, forest, castles and banners grow up from the sea on load
  let rise = reduced || engraveId || pTarget > 0.05 ? 1 : 0, riseFrom = 0;
  const risers = [terrain, forest, castles.mesh, flags];
  function setRise(k: number) {
    const e = k >= 1 ? 1 : 1 - (1 - k) ** 3;
    const y = Math.max(0.001, e);
    for (const o of risers) o.scale.y = y;
    castles.mesh.visible = flags.visible = e > 0.35;
    shadowDirty = true;
  }
  if (rise < 1) setRise(0);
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
      const sway = (reduced ? 0 : Math.sin(clock * 0.07) * 0.2 + ptr.x * 0.16 + (1 - rise) * 0.5) * (1 - f);
      const rel = eyeL.clone().sub(centre);
      rel.applyAxisAngle(new Vector3(0, 1, 0), sway);
      const k = 1 - (1 - intro) ** 3;
      rel.multiplyScalar(1 + (1 - k) * 0.55 * (1 - f) + ptr.y * 0.06 * (1 - f));
      eyeL.copy(centre).add(rel);
      gz.applyAxisAngle(new Vector3(0, 1, 0), sway * (1 - f));
      // near the top of the descent the gaze stays on the island's heart
      const toC = islandLook.clone().sub(eyeL).normalize();
      gz.lerp(toC, (1 - f) * (1 - f)).normalize();
    }
    if (i === LAST - 1) {
      // over the island again it turns slowly, as if the map were being turned on the table
      const a = (reduced ? 0 : Math.sin(clock * 0.09) * 0.14) * f;
      const rel = eyeL.clone().sub(ascentLook).applyAxisAngle(new Vector3(0, 1, 0), a);
      eyeL.copy(ascentLook).add(rel);
      gz.applyAxisAngle(new Vector3(0, 1, 0), a);
      gz.lerp(ascentLook.clone().sub(eyeL).normalize(), f * f).normalize();
    }
    centred = MathUtils.smoothstep(p, LAST - 1 + DWELL, LAST);
    shiftView(centred);
    lookL.copy(eyeL).addScaledVector(gz, 20);
    if (!reduced && i > 0) {
      const still = 1 - Math.sin(Math.PI * f);
      if (i < LAST - 1) {
        const orbit = (Math.sin(clock * 0.09) * 0.16 + ptr.x * 0.14) * still;
        const rel = eyeL.clone().sub(lookL).applyAxisAngle(new Vector3(0, 1, 0), orbit);
        eyeL.copy(lookL).add(rel);
        eyeL.y += ptr.y * -2.2 * still;
      }
      lookL.x += Math.sin(clock * 0.37) * 0.22 * still;
      lookL.y += Math.sin(clock * 0.29 + 1.3) * 0.14 * still;
      eyeL.y += Math.sin(clock * 0.23) * 0.18 * still;
    }
    eyeL.y = Math.max(eyeL.y, land.heightAt(eyeL.x, eyeL.z) + 3);
    camera.position.copy(eyeL); camera.lookAt(lookL);
    // between castles the camera banks into its turn and the lens opens a little with the speed
    const flight = i > 0 && i < LAST - 1 && !reduced ? Math.sin(Math.PI * f) : 0;
    if (flight) {
      const turn = Math.atan2(dA.x * dB.z - dA.z * dB.x, dA.x * dB.x + dA.z * dB.z);
      camera.rotateZ(MathUtils.clamp(-turn * 0.32, -0.2, 0.2) * flight * (phone ? 0 : 1));
    }
    const fov = baseFov + flight * 5;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  function draw() {
    const flick = 0.85 + 0.15 * Math.sin(clock * 13) * Math.sin(clock * 7.3);
    fireLights.forEach((l) => { l.intensity = night * 30 * flick; });
    const fog = scene.fog as FogExp2;
    // high over the island the world is a map on parchment; coming down, it turns into the real land
    const mapK = MathUtils.smoothstep(camera.position.y, 150, 250);
    seaMap.uMap.value = mapK;
    seaMap.uMapExp.value = 2.2 / Math.max(0.3, landExposure);
    grade.uniforms.uMap.value = mapK;
    fog.color.copy(fogDay).lerp(parchFog, mapK);
    if (Math.abs(mapK - lastMap) > 0.004) { lastMap = mapK; root.style.setProperty('--map', mapK.toFixed(3)); }
    fog.density = fogBase * MathUtils.clamp(70 / Math.max(1, camera.position.y), 0.2, 1); // a little haze even from high up, so the sea reads as distance, not a void
    renderer.toneMappingExposure = landExposure;
    renderer.shadowMap.needsUpdate = shadowDirty;
    shadowDirty = false;
    if (composer) {
      // the threshold follows the exposure, so only what is truly bright glows: fires, the sun, lit windows, never the snow
      bloom.threshold = 2.2 / Math.max(0.3, landExposure);
      bloom.strength = 0.35 + night * 0.5;
      grade.uniforms.uTime.value = clock;
      composer.render();
    } else renderer.render(scene, camera);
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
    turnFolios(pCam);
    bar?.style.setProperty('--p', String(Math.min(1, pCam / LAST).toFixed(4)));
    // the board rising over the island sends each House's note out of its castle
    if (journeyEnd - y < innerHeight * 0.85 && pCam > LAST - 0.25) fly();
    else if (journeyEnd - y > innerHeight * 0.98) unfly();
    if (y >= journeyEnd) return;
    if (!reduced) clock += dt;
    U.uTime.value = clock;
    snow.uniforms.uTime.value = clock;
    if (intro < 1) {
      if (!introFrom) introFrom = now + 250;
      intro = Math.min(1, Math.max(0, (now - introFrom) / 3200));
      if (pTarget > 0.05) intro = 1;
    }
    ptr.x += (ptr.tx - ptr.x) * (1 - Math.exp(-dt * 3));
    ptr.y += (ptr.ty - ptr.y) * (1 - Math.exp(-dt * 3));
    if (rise < 1) {
      if (!riseFrom && root.classList.contains('is-loaded')) riseFrom = now + (repeat ? 200 : 900);
      if (riseFrom) rise = Math.min(1, Math.max(0, (now - riseFrom) / 3800));
      if (pTarget > 0.05) rise = 1;
      setRise(rise);
    }
    setTime(pCam);
    place(pCam);
    if (reveal < 1 && rise >= 1) {
      if (!revealFrom) revealFrom = now + 200;
      reveal = Math.min(1, Math.max(0, (now - revealFrom) / 2600));
      route.uniforms.uReveal.value = 1 - (1 - reveal) ** 2;
    }
    if (pTarget > 0.05 && reveal < 1) { reveal = 1; route.uniforms.uReveal.value = 1; }
    route.uniforms.uDone.value = ridden(pCam);
    route.uniforms.uTime.value = clock;
    route.uniforms.uOpacity.value = MathUtils.lerp(0.85, 1, MathUtils.smoothstep(camera.position.y, 60, 200)) * (rise >= 1 ? 1 : 0);
    ships.update(clock);
    const fieldOn = pCam > 0.55 && pCam < LAST - 0.45;
    fieldEl?.classList.toggle('is-on', fieldOn);
    if (fieldOn && field) { camera.getWorldDirection(camDir); field.update(camera.position.x, camera.position.z, camDir.x, camDir.z, Math.min(RAVEN, Math.floor(pCam + 0.5))); }
    const cueK = 1 - MathUtils.smoothstep(pCam, 0.02, 0.12);
    root.style.setProperty('--cue', String(rise >= 1 ? Math.round(cueK * 100) / 100 : 0));
    {
      // the House you are at is lit warm from the camera's side, the light fading in as you arrive
      const k = Math.round(pCam);
      const sp = k >= 1 && k <= 6 ? spots[k - 1] : null;
      const near = sp ? 1 - MathUtils.clamp(Math.abs(pCam - k) * 2.4, 0, 1) : 0;
      if (sp) {
        const v = views[STOPS[k]];
        keyLight.position.copy(sp.at).lerp(v.eye, 0.22).setY(sp.top + 6);
      }
      keyLight.intensity = near * near * (70 + night * 90);
      if (hoverId && pCam < DWELL) {
        const s = land.sites.find((x) => x.id === hoverId)!;
        keyLight.position.set(s.x, castles.tops[s.id] + 9, s.z);
        keyLight.intensity = 260 + Math.sin(clock * 4) * 40;
      }
    }
    // over the island the clouds are thin enough to see it all; they thicken as you come down into the land
    fx.update(Math.min(pCam, RAVEN), reduced ? 1 : dt, clock, night, MathUtils.clamp(pCam * 1.4, 0, 1) * (1 - MathUtils.smoothstep(pCam, RAVEN, RAVEN + 0.6)));
    fx.raven.visible = !reduced && pCam < RAVEN + 0.5;
    snow.uniforms.uCam.value.copy(camera.position);
    // snow falls round the camera; from the island's height it would be a few huge flakes, so it waits for the descent
    snow.points.visible = !reduced && camera.position.y < 140;
    draw();
    placeLabels((pCam < DWELL && rise >= 1) || pCam > 1 - DWELL * 0.5);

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
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__atlas = { renderer, camera, scene, go, views, lenis, get p() { return pCam; }, replayIntro() { intro = 0; introFrom = 0; rise = 0; riseFrom = 0; } };
  void WORLD;
}
