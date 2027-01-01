import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, BufferAttribute, CanvasTexture, Color,
  ConeGeometry, CylinderGeometry, DirectionalLight, FogExp2, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, Plane, PlaneGeometry, PointLight, Raycaster, Scene,
  SRGBColorSpace, Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer, AdditiveBlending,
} from 'three';
import { holds } from './data';

const canvas = document.getElementById('realm') as HTMLCanvasElement | null;
const labelsEl = document.querySelector<HTMLDivElement>('.labels');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 60rem)');

function webglOk() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}


/* ---------- noise: small seeded value-gradient noise, enough for a continent ---------- */
function makeNoise(seed: number) {
  const p = new Uint8Array(512);
  const base = [...Array(256).keys()];
  let s = seed;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [base[i], base[j]] = [base[j], base[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  const grad = (h: number, x: number, y: number) => {
    const a = (h & 7) * (Math.PI / 4);
    return Math.cos(a) * x + Math.sin(a) * y;
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = fade(xf), v = fade(yf);
    const aa = p[p[X] + Y], ab = p[p[X] + Y + 1], ba = p[p[X + 1] + Y], bb = p[p[X + 1] + Y + 1];
    const x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
    const x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
    return x1 + v * (x2 - x1);
  };
}

const n2 = makeNoise(7);
const fbm = (x: number, y: number, oct = 5) => {
  let a = 0.5, f = 1, sum = 0;
  for (let i = 0; i < oct; i++) { sum += a * n2(x * f, y * f); f *= 2.03; a *= 0.5; }
  return sum;
};
const ridged = (x: number, y: number) => {
  let a = 0.5, f = 1, sum = 0;
  for (let i = 0; i < 4; i++) { sum += a * (1 - Math.abs(n2(x * f + 31, y * f - 17))) ** 2; f *= 2.1; a *= 0.5; }
  return sum;
};

// A tall, ragged continent running north to south, the way old realm maps are drawn.
const MAP_W = 13, MAP_D = 17;
function height(x: number, z: number) {
  const nx = x / (MAP_W * 0.5), nz = z / (MAP_D * 0.5);
  const spine = Math.sin(nz * 2.4 + 0.6) * 0.18; // the coast bends like a long spine
  const dx = (nx - spine) / 0.62, dz = nz / 0.9;
  const d = Math.sqrt(dx * dx + dz * dz);
  const coast = fbm(x * 0.32, z * 0.32) * 0.55;
  const land = 1 - smooth(0.62, 1.02, d + coast);
  const hills = fbm(x * 0.6 + 4, z * 0.6 - 2) * 0.6;
  const mountains = ridged(x * 0.34 - 3, z * 0.34 + 5) * 2.4 * smooth(0.15, 0.7, land);
  const h = land * (0.35 + hills * 0.6 + mountains) - (1 - land) * 0.5;
  return h * 1.1;
}
function smooth(a: number, b: number, t: number) {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

function buildRealm(canvas: HTMLCanvasElement, labelsEl: HTMLDivElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new Scene();
  scene.background = new Color('#0b0907');
  scene.fog = new FogExp2('#0b0907', 0.028);

  const camera = new PerspectiveCamera(38, 1, 0.1, 200);

  /* ---- the table and the frame the map sits in ---- */
  const wood = woodTexture();
  const table = new Mesh(
    new PlaneGeometry(90, 90),
    new MeshStandardMaterial({ color: '#2a1b10', map: wood, roughness: 0.85, metalness: 0 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.62;
  scene.add(table);

  const rimMat = new MeshStandardMaterial({ color: '#6b4a22', roughness: 0.45, metalness: 0.75 });
  const rim = new Group();
  const t = 0.22, rh = 0.35;
  const W = MAP_W + 0.6, D = MAP_D + 0.6;
  for (const [w, d, x, z] of [[W + t, t, 0, -D / 2], [W + t, t, 0, D / 2], [t, D + t, -W / 2, 0], [t, D + t, W / 2, 0]] as const) {
    const m = new Mesh(new BoxGeometry(w, rh, d), rimMat);
    m.position.set(x, -0.45, z);
    rim.add(m);
  }
  scene.add(rim);

  /* ---- the terrain ---- */
  const seg = narrow.matches ? 150 : 260;
  const geo = new PlaneGeometry(MAP_W, MAP_D, seg, Math.round(seg * (MAP_D / MAP_W)));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const sea = new Color('#1d4a48'), shoal = new Color('#3c6b5d'), sand = new Color('#8a6d45');
  const rock = new Color('#6e5234'), peak = new Color('#e8c99a'), tmp = new Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let h = height(x, z);
    if (h < 0) h = Math.max(h, -0.5) * 0.35; // the sea lies flat-ish
    pos.setY(i, h);
    if (h < 0) tmp.copy(sea).lerp(shoal, smooth(-0.18, 0, h));
    else if (h < 0.12) tmp.copy(sand);
    else tmp.copy(rock).lerp(peak, smooth(0.9, 2.4, h));
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08, flatShading: false });
  terrainMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float k = vH < 0.0 ? 20.0 : 3.0;
        float f = fract(vH * k);
        float w = fwidth(vH * k) * 1.3;
        float l = (1.0 - smoothstep(0.0, w, min(f, 1.0 - f))) * (1.0 - smoothstep(0.25, 0.6, w));
        vec3 ink = vH < 0.0 ? vec3(0.78, 0.6, 0.32) : vec3(0.1, 0.07, 0.04);
        diffuseColor.rgb = mix(diffuseColor.rgb, ink, l * (vH < 0.0 ? 0.6 : 0.22));`,
      );
  };
  const terrain = new Mesh(geo, terrainMat);
  scene.add(terrain);

  /* ---- the holds: small keeps with a banner ---- */
  const stoneMat = new MeshStandardMaterial({ color: '#cdb58c', roughness: 0.6 });
  const roofMat = new MeshStandardMaterial({ color: '#7a2a1c', roughness: 0.5 });
  const holdPts = holds.map((h) => {
    const [x, z] = h.at;
    const y = Math.max(height(x, z), 0.05);
    const keep = new Group();
    const tower = new Mesh(new CylinderGeometry(0.12, 0.15, 0.5, 8), stoneMat);
    tower.position.y = 0.25;
    const roof = new Mesh(new ConeGeometry(0.17, 0.26, 8), roofMat);
    roof.position.y = 0.63;
    keep.add(tower, roof);
    keep.position.set(x, y, z);
    scene.add(keep);
    return { ...h, pos: new Vector3(x, y + 0.9, z), ground: new Vector3(x, y, z) };
  });

  /* ---- light: a candle the visitor carries, plus a faint moon ---- */
  scene.add(new AmbientLight('#4a4050', 0.55));
  const moon = new DirectionalLight('#9fb0cc', 0.6);
  moon.position.set(-8, 10, -6);
  scene.add(moon);

  const candle = new PointLight('#ffb35c', 24, 0, 1.35);
  candle.position.set(0, 2.2, 3);
  scene.add(candle);
  const glow = new Sprite(new SpriteMaterial({ map: glowTexture(), color: '#ffb35c', transparent: true, blending: AdditiveBlending, depthWrite: false }));
  glow.scale.setScalar(1.1);
  scene.add(glow);
  const flame = new Mesh(new ConeGeometry(0.035, 0.16, 8), new MeshBasicMaterial({ color: '#ffe2a8' }));
  scene.add(flame);

  /* ---- labels that float above each hold ---- */
  const labels = holdPts.map((h) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'map-label';
    b.textContent = h.label;
    b.addEventListener('click', () => document.getElementById(h.id)?.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' }));
    b.addEventListener('pointerenter', () => { candleTarget.copy(h.ground).setY(h.ground.y + 1.3); hoverLock = performance.now() + 1400; });
    labelsEl.appendChild(b);
    return b;
  });

  /* ---- views: the overview, then one per hold ---- */
  type View = { eye: Vector3; look: Vector3 };
  const views: Record<string, View> = {
    overview: { eye: new Vector3(0, 12.5, 15.5), look: new Vector3(0, 0, 0.4) },
  };
  for (const h of holdPts) {
    views[h.id] = {
      eye: new Vector3(h.ground.x + 2.6, h.ground.y + 4.2, h.ground.z + 5.2),
      look: h.ground.clone(),
    };
  }
  let active = 'overview';
  const eye = views.overview.eye.clone();
  const look = views.overview.look.clone();
  // how far the rendered image slides: the map sits right of the text on wide screens, above it on narrow ones
  const shift = new Vector2();
  const shiftTarget = new Vector2();

  const chapters = document.querySelectorAll<HTMLElement>('[data-view]');
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(e.target.getAttribute('data-view') || 'overview');
    },
    { rootMargin: '-45% 0px -45% 0px' },
  );
  chapters.forEach((c) => io.observe(c));

  function setActive(id: string) {
    active = id;
    labels.forEach((l, i) => l.classList.toggle('is-active', holdPts[i].id === id));
    const h = holdPts.find((p) => p.id === id);
    const v = new Vector3();
    if (h) { candleTarget.copy(h.ground).add(v.set(-0.6, 2.1, 0.8)); hoverLock = performance.now() + 2500; }
    if (reduced.matches) { eye.copy(views[id].eye); look.copy(views[id].look); }
  }

  /* ---- the cursor carries the candle across the table ---- */
  const ray = new Raycaster();
  const ndc = new Vector2();
  const plane = new Plane(new Vector3(0, 1, 0), -1.6);
  const candleTarget = new Vector3(0, 2.2, 3);
  let hoverLock = 0;
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || performance.now() < hoverLock) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = new Vector3();
    if (ray.ray.intersectPlane(plane, hit)) {
      hit.x = Math.max(-MAP_W / 2, Math.min(MAP_W / 2, hit.x));
      hit.z = Math.max(-MAP_D / 2, Math.min(MAP_D / 2, hit.z));
      candleTarget.copy(hit);
    }
  }, { passive: true });

  /* ---- size ---- */
  let w = 0, hgt = 0;
  function resize() {
    w = canvas.clientWidth; hgt = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, narrow.matches ? 1.5 : 1.75));
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* ---- only draw while the map is on screen ---- */
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) loop(); }).observe(document.querySelector('.voyage')!);

  const v = new Vector3();
  const eyeGoal = new Vector3();
  let last = performance.now();
  let raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    if (!visible) return;
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const still = reduced.matches;
    const ease = still ? 1 : 1 - Math.exp(-dt * 2.4);

    const view = views[active];
    // tall or narrow screens need the camera further back to keep the whole continent in frame
    const fit = active === 'overview' ? Math.min(1.7, Math.max(1, 1.55 / camera.aspect)) : 1;
    eyeGoal.copy(view.eye).sub(view.look).multiplyScalar(fit).add(view.look);
    eye.lerp(eyeGoal, ease);
    look.lerp(view.look, ease);
    const drift = still || active !== 'overview' ? 0 : Math.sin(now / 5200) * 0.9;
    camera.position.set(eye.x + drift, eye.y, eye.z);
    camera.lookAt(look);

    // slide the picture clear of the text column
    if (narrow.matches) shiftTarget.set(0, active === 'overview' ? 0.16 : 0.2);
    else shiftTarget.set(active === 'overview' ? -0.24 : -0.2, 0);
    shift.lerp(shiftTarget, ease);
    camera.setViewOffset(w, hgt, shift.x * w, shift.y * hgt, w, hgt);

    candle.position.lerp(candleTarget, still ? 1 : 1 - Math.exp(-dt * 5));
    const flick = still ? 1 : 0.9 + Math.sin(now / 70) * 0.04 + Math.sin(now / 23) * 0.03 + Math.random() * 0.05;
    candle.intensity = 24 * flick;
    glow.position.copy(candle.position);
    glow.scale.setScalar(1.1 * flick);
    flame.position.copy(candle.position).add(v.set(0, 0.02, 0));

    renderer.render(scene, camera);

    for (let i = 0; i < holdPts.length; i++) {
      v.copy(holdPts[i].pos).project(camera);
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * hgt;
      const show = v.z < 1 && x > -40 && x < w + 40 && y > 40 && y < hgt - 20;
      labels[i].style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      labels[i].style.opacity = show ? '1' : '0';
      labels[i].tabIndex = show ? 0 : -1;
    }
  }
  loop();
}

function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3b2616';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * 512;
    g.strokeStyle = `rgba(${Math.random() > 0.5 ? '20,12,6' : '70,45,25'},${0.08 + Math.random() * 0.14})`;
    g.lineWidth = 0.5 + Math.random() * 2.5;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 3);
    g.stroke();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = 1000; // RepeatWrapping
  tex.repeat.set(6, 6);
  return tex;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,220,160,1)');
  r.addColorStop(0.25, 'rgba(255,170,80,0.45)');
  r.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

if (canvas && labelsEl && webglOk()) {
  document.documentElement.classList.add('has-realm');
  buildRealm(canvas, labelsEl);
}
