// Bakes the realm's land once, offline: noise -> hydraulic erosion -> lakes -> rivers.
// Writes public/terrain/{height.u16.deflate, masks.u8.deflate, meta.json}.
// Run: node scripts/bake-terrain.mjs [--preview <file.png>] [--size 1024] [--drops 350000]
import { deflateRawSync, deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const N = Number(args.size || 1024);
const DROPS = Number(args.drops || 350000);
const SEED = Number(args.seed || 11);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const t0 = Date.now();
const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${m}`);

/* ---------- seeded random and gradient noise ---------- */
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = mulberry32(SEED);
const perm = new Uint8Array(512);
{ const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const GX = new Float32Array(256), GY = new Float32Array(256);
for (let i = 0; i < 256; i++) { const a = rand() * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
  const g = (h, dx, dy) => GX[h] * dx + GY[h] * dy;
  const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1], ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
  const u = fade(xf), v = fade(yf);
  const x1 = g(aa, xf, yf) + u * (g(ba, xf - 1, yf) - g(aa, xf, yf));
  const x2 = g(ab, xf, yf - 1) + u * (g(bb, xf - 1, yf - 1) - g(ab, xf, yf - 1));
  return (x1 + v * (x2 - x1)) * 1.4; // roughly -1..1
}
const fbm = (x, y, o) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * noise(x * f, y * f); f *= 2.02; a *= 0.5; } return s; };
const ridged = (x, y, o) => {
  let s = 0, a = 0.5, f = 1, w = 1;
  for (let i = 0; i < o; i++) { let n = 1 - Math.abs(noise(x * f + 13.1 * i, y * f - 7.7 * i)); n *= n * w; w = Math.min(1, n * 2); s += a * n; f *= 2.05; a *= 0.5; }
  return s;
};
const smooth = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

/* ---------- 1. base land ---------- */
const H = new Float32Array(N * N);
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const px = (x / (N - 1)) * 2 - 1, pz = (y / (N - 1)) * 2 - 1; // pz = -1 is north
    const qx = px + 0.32 * fbm(px * 1.4 + 5.2, pz * 1.4 + 1.3, 4);
    const qz = pz + 0.32 * fbm(px * 1.4 - 3.1, pz * 1.4 + 7.7, 4);
    // one long continent with a ragged coast, bays and a few islands
    const spine = 0.16 * Math.sin(qz * 2.2 + 0.8);
    const dx = (qx - spine) / 0.72, dz = qz / 0.95;
    const d = Math.sqrt(dx * dx + dz * dz) + 0.3 * fbm(qx * 2.6 + 9, qz * 2.6 - 4, 6) + 0.12 * fbm(qx * 7 - 3, qz * 7 + 8, 4);
    let c = 0.75 - d; // signed: > 0 is land, 0 is the coast
    const isles = fbm(qx * 4.5 + 31, qz * 4.5 - 17, 5) - 0.32;
    if (c < 0.05) c = Math.max(c, isles * 0.6 - Math.max(0, -c - 0.25) * 0.5);
    const inland = smooth(0.0, 0.45, c); // 0 at the shore, 1 deep inland
    const dome = smooth(0.0, 0.6, c) * 0.12;
    const mountainZone = smooth(0.02, 0.38, fbm(qx * 1.35 + 20, qz * 1.35 + 3, 4)) * smooth(0.04, 0.3, c);
    const hills = fbm(qx * 3.2 + 2, qz * 3.2 - 6, 6) * 0.5 + 0.5;
    const peaks = ridged(qx * 2.4 + 4, qz * 2.4 - 2, 7);
    H[y * N + x] = c * 0.22 + inland * (dome + 0.1 * hills + 0.9 * mountainZone * peaks * peaks);
  }
}
log('base land');

/* ---------- 2. hydraulic erosion (droplets carve valleys, drop silt in the low ground) ---------- */
{
  const SCALE = 6; // erode in steeper units so slopes matter at 1024 cells
  for (let i = 0; i < H.length; i++) H[i] *= SCALE;
  const R = 3, brushI = [], brushW = [];
  let wsum = 0;
  for (let oy = -R; oy <= R; oy++) for (let ox = -R; ox <= R; ox++) { const d = Math.hypot(ox, oy); if (d < R) { brushI.push([ox, oy]); brushW.push(1 - d / R); wsum += 1 - d / R; } }
  for (let i = 0; i < brushW.length; i++) brushW[i] /= wsum;
  const inertia = 0.05, capacityK = 4, minCap = 0.01, erodeK = 0.3, depositK = 0.3, evap = 0.012, gravity = 4, life = 40;
  const hg = (x, y) => {
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * N + ix;
    const a = H[i], b = H[i + 1], c = H[i + N], d = H[i + N + 1];
    return [a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy, (b - a) * (1 - fy) + (d - c) * fy, (c - a) * (1 - fx) + (d - b) * fx];
  };
  let done = 0;
  for (let n = 0; n < DROPS; n++) {
    let x = 0, y = 0, tries = 0;
    do { x = 2 + rand() * (N - 5); y = 2 + rand() * (N - 5); tries++; } while (H[(y | 0) * N + (x | 0)] < 0.05 * SCALE && tries < 20);
    if (tries >= 20) continue;
    let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
    for (let l = 0; l < life; l++) {
      const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * N + ix;
      const [h, gx, gy] = hg(x, y);
      dx = dx * inertia - gx * (1 - inertia); dy = dy * inertia - gy * (1 - inertia);
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) break;
      dx /= len; dy /= len; x += dx; y += dy;
      if (x < 1 || x >= N - 2 || y < 1 || y >= N - 2) break;
      const dH = hg(x, y)[0] - h;
      const cap = Math.max(-dH * speed * water * capacityK, minCap);
      if (sed > cap || dH > 0) {
        const amt = dH > 0 ? Math.min(dH, sed) : (sed - cap) * depositK;
        sed -= amt;
        H[i] += amt * (1 - fx) * (1 - fy); H[i + 1] += amt * fx * (1 - fy); H[i + N] += amt * (1 - fx) * fy; H[i + N + 1] += amt * fx * fy;
      } else {
        const amt = Math.min((cap - sed) * erodeK, -dH);
        for (let k = 0; k < brushI.length; k++) {
          const bx = ix + brushI[k][0], by = iy + brushI[k][1];
          if (bx < 0 || by < 0 || bx >= N || by >= N) continue;
          const d = amt * brushW[k];
          H[by * N + bx] -= d; sed += d;
        }
      }
      speed = Math.sqrt(Math.max(0, speed * speed - dH * gravity));
      water *= 1 - evap;
    }
    if (++done % 100000 === 0) log(`erosion ${done} droplets`);
  }
  for (let i = 0; i < H.length; i++) H[i] /= SCALE;
  log('erosion done');
}

// thermal erosion: rock steeper than about 45 degrees slides down as scree, so peaks stop looking like needles
{
  const talus = 0.0055, T = new Float32Array(N * N);
  for (let it = 0; it < 40; it++) {
    T.fill(0);
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x, h = H[i];
      if (h <= 0.02) continue;
      let low = i, drop = 0;
      for (const j of [i - 1, i + 1, i - N, i + N]) { const d = h - H[j]; if (d > drop) { drop = d; low = j; } }
      if (drop > talus) { const m = (drop - talus) * 0.45; T[i] -= m; T[low] += m; }
    }
    for (let i = 0; i < N * N; i++) H[i] += T[i];
  }
  log('thermal erosion');
}

// glacial basins: a few scooped valleys inland that will hold lakes after the fill
{
  let made = 0;
  for (let t = 0; t < 400 && made < 5; t++) {
    const cx = (0.2 + rand() * 0.6) * N, cy = (0.15 + rand() * 0.7) * N, i = (cy | 0) * N + (cx | 0);
    if (H[i] < 0.06 || H[i] > 0.22) continue;
    const r = N * (0.03 + rand() * 0.03), depth = 0.015 + rand() * 0.02, ax = 0.6 + rand() * 0.9, rot = rand() * Math.PI;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    // a soft, noisy scoop; the pit fill later floods it up to its real spill point, so the shore follows the land
    for (let y = Math.max(0, cy - r * 3) | 0; y < Math.min(N, cy + r * 3); y++) for (let x = Math.max(0, cx - r * 3) | 0; x < Math.min(N, cx + r * 3); x++) {
      const ox = x - cx, oy = y - cy, u = (ox * cr + oy * sr) / (r * ax), v = (-ox * sr + oy * cr) / r;
      const q = (u * u + v * v) * (1 + 0.55 * fbm(x * 0.025 + t, y * 0.025 - t, 4));
      if (q < 3.5) H[y * N + x] -= (0.07 + depth) * Math.exp(-q * 0.9);
    }
    made++;
    log(`basin at ${cx | 0},${cy | 0}`);
  }
}

/* ---------- 3. fill pits so water can reach the sea (priority flood), lakes are the deep fills ---------- */
const heap = { k: new Float32Array(N * N), v: new Int32Array(N * N), n: 0 };
const push = (key, val) => { let i = heap.n++; heap.k[i] = key; heap.v[i] = val; while (i > 0) { const p = (i - 1) >> 1; if (heap.k[p] <= heap.k[i]) break; [heap.k[p], heap.k[i]] = [heap.k[i], heap.k[p]]; [heap.v[p], heap.v[i]] = [heap.v[i], heap.v[p]]; i = p; } };
const pop = () => {
  const top = heap.v[0]; heap.n--; heap.k[0] = heap.k[heap.n]; heap.v[0] = heap.v[heap.n];
  let i = 0;
  for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.n && heap.k[l] < heap.k[m]) m = l; if (r < heap.n && heap.k[r] < heap.k[m]) m = r; if (m === i) break; [heap.k[m], heap.k[i]] = [heap.k[i], heap.k[m]]; [heap.v[m], heap.v[i]] = [heap.v[i], heap.v[m]]; i = m; }
  return top;
};
const F = new Float32Array(H);
const seen = new Uint8Array(N * N);
for (let i = 0; i < N * N; i++) {
  const x = i % N, y = (i / N) | 0;
  if (H[i] <= 0 || x === 0 || y === 0 || x === N - 1 || y === N - 1) { seen[i] = 1; push(F[i], i); }
}
const NB = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
while (heap.n) {
  const c = pop(), cx = c % N;
  for (const o of NB) {
    const j = c + o, jx = j % N;
    if (j < 0 || j >= N * N || Math.abs(jx - cx) > 1 || seen[j]) continue;
    seen[j] = 1; F[j] = Math.max(H[j], F[c] + 1e-6); push(F[j], j);
  }
}
log('pits filled');

// lakes: deep enough fills in a basin big enough to read as a lake
const lake = new Uint8Array(N * N);
{
  const cand = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) if (H[i] > 0 && F[i] - H[i] > 0.0035) cand[i] = 1;
  const comp = new Int32Array(N * N).fill(-1), stack = [];
  for (let i = 0; i < N * N; i++) {
    if (!cand[i] || comp[i] >= 0) continue;
    const cells = []; stack.push(i); comp[i] = i;
    while (stack.length) { const c = stack.pop(); cells.push(c); for (const o of NB.slice(0, 4)) { const j = c + o; if (j >= 0 && j < N * N && cand[j] && comp[j] < 0 && Math.abs((j % N) - (c % N)) <= 1) { comp[j] = i; stack.push(j); } } }
    if (cells.length >= 90) for (const c of cells) lake[c] = 255;
  }
  // lakes become flat ice; tiny pits are simply filled
  for (let i = 0; i < N * N; i++) if (lake[i] || (H[i] > 0 && F[i] - H[i] > 0)) H[i] = lake[i] ? F[i] : Math.max(H[i], F[i] - 0.0015);
}
log(`lakes: ${lake.reduce((n, v) => n + (v ? 1 : 0), 0)} cells`);

/* ---------- 4. rivers: how much water passes each cell, downhill over the filled land ---------- */
const acc = new Float32Array(N * N);
{
  const order = new Int32Array(N * N); for (let i = 0; i < N * N; i++) order[i] = i;
  order.sort((a, b) => F[b] - F[a]);
  for (let i = 0; i < N * N; i++) acc[i] = H[i] > 0 ? 1 + Math.max(0, H[i]) * 2 : 0;
  for (let k = 0; k < N * N; k++) {
    const c = order[k]; if (H[c] <= 0) continue;
    const cx = c % N; let best = -1, bh = F[c];
    for (const o of NB) { const j = c + o; if (j < 0 || j >= N * N || Math.abs((j % N) - cx) > 1) continue; if (F[j] < bh) { bh = F[j]; best = j; } }
    if (best >= 0) acc[best] += acc[c];
  }
}
const river = new Float32Array(N * N);
for (let i = 0; i < N * N; i++) river[i] = H[i] > 0 && !lake[i] ? smooth(Math.log(900), Math.log(30000), Math.log(acc[i] + 1)) : 0;
// widen: big rivers get wider banks
const riverW = new Float32Array(N * N);
for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) {
  let m = 0; const i = y * N + x;
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) { const r = river[i + oy * N + ox]; const reach = 0.6 + r * 2.2; if (Math.hypot(ox, oy) <= reach) m = Math.max(m, r * (1 - Math.hypot(ox, oy) / (reach + 1))); }
  riverW[i] = m;
}
for (let i = 0; i < N * N; i++) if (riverW[i] > 0) H[i] -= riverW[i] * 0.006; // carve the bed a little
log('rivers');

/* ---------- 4b. castle sites: each House gets the kind of place its story needs, then a flat pad ---------- */
const sites = [];
{
  // distance in cells to the nearest source cell (two-pass chamfer)
  const distField = (isSrc) => {
    const D = new Float32Array(N * N).fill(1e9);
    for (let i = 0; i < N * N; i++) if (isSrc(i)) D[i] = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; let d = D[i];
      if (x > 0) d = Math.min(d, D[i - 1] + 1);
      if (y > 0) { d = Math.min(d, D[i - N] + 1); if (x > 0) d = Math.min(d, D[i - N - 1] + 1.414); if (x < N - 1) d = Math.min(d, D[i - N + 1] + 1.414); }
      D[i] = d;
    }
    for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
      const i = y * N + x; let d = D[i];
      if (x < N - 1) d = Math.min(d, D[i + 1] + 1);
      if (y < N - 1) { d = Math.min(d, D[i + N] + 1); if (x < N - 1) d = Math.min(d, D[i + N + 1] + 1.414); if (x > 0) d = Math.min(d, D[i + N - 1] + 1.414); }
      D[i] = d;
    }
    return D;
  };
  const seaD = distField((i) => H[i] <= 0);
  const rivD = distField((i) => riverW[i] > 0.3);
  const lakeD = distField((i) => lake[i] > 0);
  const at = (x, y) => H[Math.min(N - 1, Math.max(0, Math.round(y))) * N + Math.min(N - 1, Math.max(0, Math.round(x)))];
  const relief = (x, y, r) => { let lo = Infinity, hi = -Infinity; for (let oy = -r; oy <= r; oy += 3) for (let ox = -r; ox <= r; ox += 3) { if (ox * ox + oy * oy > r * r) continue; const h = at(x + ox, y + oy); if (h < lo) lo = h; if (h > hi) hi = h; } return hi - lo; };
  const ring = (x, y, r) => { let s = 0; for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; s += at(x + Math.cos(a) * r, y + Math.sin(a) * r); } return s / 16; };
  const NO = -1e9;
  // journey order runs north to south; lat is the preferred latitude (1 = north edge)
  const specs = [
    { id: 'arrival', lat: 0.8, core: 24, score: (c) => c.h < 0.05 || c.h > 0.22 || c.sea < 30 || c.lake < c.core + 4 || c.riv < c.core + 2 ? NO : -c.relief() * 50 + (c.h - c.ring()) * 30 + (c.lake < 80 ? 0.6 : 0) },
    { id: 'govresolve', lat: 0.68, core: 16, score: (c) => c.h < 0.03 || c.h > 0.14 || c.sea < 30 || c.riv < c.core + 3 || c.lake < c.core + 3 ? NO : -c.relief() * 60 + (c.ring() - c.h) * 30 },
    { id: 'provenance', lat: 0.6, core: 9, score: (c) => c.sea < 2 || c.sea > 12 || c.h < 0.02 ? NO : c.h * 30 - c.sea * 0.05 - c.relief() * 4 },
    { id: 'pharmsignals', lat: 0.52, core: 12, score: (c) => c.riv < c.core + 2 || c.riv > c.core + 7 || c.h < 0.01 || c.h > 0.16 || c.lake < c.core + 3 || c.sea < 10 ? NO : -c.relief() * 60 },
    { id: 'sovereign', lat: 0.45, core: 18, score: (c) => c.h < 0.2 || c.lake < c.core + 3 ? NO : c.h * 12 - c.relief() * 12 },
    { id: 'intervue', lat: 0.36, core: 18, score: (c) => c.h < 0.015 || c.h > 0.12 || c.sea < 15 || c.riv < c.core + 3 || c.lake < c.core + 3 ? NO : -c.relief() * 120 },
    { id: 'erp', lat: 0.28, core: 16, score: (c) => c.sea < c.core * 0.6 || c.sea > c.core + 2 || c.h < 0.005 || c.h > 0.06 || c.riv < c.core ? NO : -c.relief() * 60, seaside: true },
  ];
  const MIN_GAP = 110;
  for (const sp of specs) {
    let best = null, bestS = NO;
    const edge = sp.core * 2 + 10;
    for (let y = edge; y < N - edge; y += 4) for (let x = edge; x < N - edge; x += 4) {
      const i = y * N + x;
      if (H[i] <= 0 || lake[i]) continue;
      if (sites.some((o) => Math.hypot(o.x - x, o.y - y) < MIN_GAP)) continue;
      const c = { h: H[i], sea: seaD[i], riv: rivD[i], lake: lakeD[i], core: sp.core, relief: () => relief(x, y, sp.core), ring: () => ring(x, y, sp.core * 2.2) };
      let sc = sp.score(c);
      if (sc <= NO) continue;
      const lat = 1 - y / N;
      sc -= (lat - sp.lat) ** 2 * 40;
      if (sc > bestS) { bestS = sc; best = { x, y }; }
    }
    if (!best) { log(`no site for ${sp.id}`); continue; }
    const { x, y } = best, core = sp.core;
    // the gate faces the lowest ground around, which is also where a visitor comes up from
    let fx = 0, fz = 1, lo = Infinity;
    for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; const h = at(x + Math.cos(a) * core * 2, y + Math.sin(a) * core * 2); if (h < lo) { lo = h; fx = Math.cos(a); fz = Math.sin(a); } }
    let sum = 0, n = 0;
    for (let oy = -core; oy <= core; oy++) for (let ox = -core; ox <= core; ox++) if (ox * ox + oy * oy <= core * core) { const h = at(x + ox, y + oy); if (!sp.seaside || h > 0) { sum += h; n++; } }
    let target = sum / Math.max(1, n);
    if (sp.seaside) target = Math.max(target, 0.012);
    const outer = core * 1.8;
    for (let oy = -Math.ceil(outer); oy <= outer; oy++) for (let ox = -Math.ceil(outer); ox <= outer; ox++) {
      const d = Math.hypot(ox, oy); if (d > outer) continue;
      const j = (y + oy) * N + (x + ox);
      if (sp.seaside && H[j] <= -0.004) continue;
      const w = d <= core ? 1 : 1 - smooth(core, outer, d);
      H[j] += (target - H[j]) * w;
      if (d <= core + 2) riverW[j] = 0;
    }
    sites.push({ id: sp.id, x, y, h: target, core, fx, fz });
    log(`site ${sp.id} at ${x},${y} h ${target.toFixed(3)}`);
  }
}

/* ---------- 5. write files ---------- */
let min = Infinity, max = -Infinity;
for (const v of H) { if (v < min) min = v; if (v > max) max = v; }
const u16 = new Uint16Array(N * N);
for (let i = 0; i < N * N; i++) u16[i] = Math.round(((H[i] - min) / (max - min)) * 65535);
const masks = new Uint8Array(N * N * 3);
for (let i = 0; i < N * N; i++) {
  masks[i * 3] = Math.round(Math.min(1, riverW[i] * 1.4) * 255);
  masks[i * 3 + 1] = lake[i];
  masks[i * 3 + 2] = Math.round(smooth(Math.log(2), Math.log(4000), Math.log(acc[i] + 1)) * 255); // wetness
}
const out = resolve(root, 'public/terrain');
mkdirSync(out, { recursive: true });
const hb = deflateRawSync(Buffer.from(u16.buffer), { level: 9 });
const mb = deflateRawSync(Buffer.from(masks.buffer), { level: 9 });
writeFileSync(resolve(out, 'height.u16.deflate'), hb);
writeFileSync(resolve(out, 'masks.u8.deflate'), mb);
writeFileSync(resolve(out, 'meta.json'), JSON.stringify({
  size: N, min, max, seed: SEED, drops: DROPS, channels: ['river', 'lake', 'wetness'],
  // castle sites in map units: u, v run 0 to 1 across the map (v = 0 is north), h is raw height, core is the flat pad radius
  sites: sites.map((q) => ({ id: q.id, u: +(q.x / (N - 1)).toFixed(5), v: +(q.y / (N - 1)).toFixed(5), h: +q.h.toFixed(5), core: +(q.core / (N - 1)).toFixed(5), fx: +q.fx.toFixed(4), fz: +q.fz.toFixed(4) })),
}, null, 2));
log(`wrote height ${(hb.length / 1024).toFixed(0)} KB, masks ${(mb.length / 1024).toFixed(0)} KB, range ${min.toFixed(3)} to ${max.toFixed(3)}`);

/* ---------- optional preview: a shaded relief image to check the bake by eye ---------- */
if (args.preview) {
  const rgb = Buffer.alloc(N * N * 3);
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x, h = H[i];
    const nx = (H[i - 1] - H[i + 1]) * N * 0.6, nz = (H[i - N] - H[i + N]) * N * 0.6;
    const shade = Math.max(0.15, Math.min(1, 0.7 + (nx * 0.6 + nz * 0.6) / Math.hypot(nx, nz, 1) * 0.6));
    let c;
    if (h <= 0) c = [30, 52, 66];
    else if (lake[i]) c = [150, 190, 205];
    else if (riverW[i] > 0.25) c = [60, 95, 120];
    else if (h > 0.34 - (1 - y / N) * 0.15) c = [235, 240, 248];
    else c = [90, 100, 80];
    const s = h <= 0 ? 1 : shade;
    rgb[i * 3] = c[0] * s; rgb[i * 3 + 1] = c[1] * s; rgb[i * 3 + 2] = c[2] * s;
  }
  for (const q of sites) for (let oy = -6; oy <= 6; oy++) for (let ox = -6; ox <= 6; ox++) { if (ox * ox + oy * oy > 36) continue; const i = (q.y + oy) * N + q.x + ox; rgb[i * 3] = 220; rgb[i * 3 + 1] = 40; rgb[i * 3 + 2] = 30; }
  writeFileSync(args.preview, png(N, N, rgb));
  log(`preview ${args.preview}`);
}

function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
