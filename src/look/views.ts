import { Vector3 } from 'three';
import { HS, WORLD, type Land } from './land';
import type { Site } from './castles';
import { houseById } from './houses';

export type View = { eye: Vector3; look: Vector3; world: 'land' | 'hall' };

/** stand in front of the gate, a little above it, and look at the castle */
export function houseView(land: Land, s: Site, top: number): View {
  const kind = houseById(s.id).kind;
  const dist = kind === 'stronghold' ? 20 : kind === 'watchtower' ? 17 : kind === 'fortress' ? 18 : 15;
  const dir = new Vector3(Math.sin(s.face), 0, Math.cos(s.face));
  const side = new Vector3(dir.z, 0, -dir.x);
  const eye = new Vector3(s.x, s.y, s.z).addScaledVector(dir, dist).addScaledVector(side, dist * 0.35);
  eye.y = Math.max(s.y + dist * 0.42, land.heightAt(eye.x, eye.z) + 3);
  return { eye, look: new Vector3(s.x, s.y + (top - s.y) * (kind === 'watchtower' ? 0.5 : 0.35), s.z), world: 'land' };
}

/** Finds a lake, a stretch of coast and the high peaks in the bake, and frames a view of each. */
export function pickViews(land: Land): Record<string, View> {
  const n = land.n, cell = WORLD / (n - 1);
  const toX = (i: number) => (i % n) * cell - WORLD / 2, toZ = (i: number) => Math.floor(i / n) * cell - WORLD / 2;
  let peak = 0;
  for (let i = 0; i < n * n; i++) if (land.height[i] > land.height[peak]) peak = i;
  const P = new Vector3(toX(peak), land.height[peak], toZ(peak));

  // the biggest lake: mean of its cells
  const seen = new Uint8Array(n * n);
  let best: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (seen[i] || land.masks[i * 3 + 1] < 128) continue;
    const cells: number[] = [], stack = [i]; seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!; cells.push(c);
      for (const j of [c - 1, c + 1, c - n, c + n]) if (j >= 0 && j < n * n && !seen[j] && land.masks[j * 3 + 1] >= 128) { seen[j] = 1; stack.push(j); }
    }
    if (cells.length > best.length) best = cells;
  }
  const L = new Vector3();
  if (best.length) { for (const c of best) L.add(new Vector3(toX(c), 0, toZ(c))); L.divideScalar(best.length); }
  else L.set(P.x * 0.5, 0, P.z * 0.5 + 30);
  L.y = land.heightAt(L.x, L.z);

  // valley: stand beyond the lake, look across it toward the mountains
  const away = new Vector3(L.x - P.x, 0, L.z - P.z).normalize();
  const vEye = L.clone().addScaledVector(away, 16);
  vEye.y = Math.max(land.heightAt(vEye.x, vEye.z), L.y) + 4.5;
  const vLook = L.clone().lerp(P, 0.55); vLook.y = L.y + (P.y - L.y) * 0.45;

  // coast: the first land met coming in from the west, a little north of the middle
  const z0 = -WORLD * 0.18;
  let cx = -WORLD / 2;
  while (cx < WORLD / 2 && land.heightAt(cx, z0) < 0.05 * HS * 0.2) cx += 0.5;
  const cEye = new Vector3(cx - 14, 5.5, z0 + 10);
  const cLook = new Vector3(cx + 14, land.heightAt(cx + 14, z0 - 4) * 0.6, z0 - 4);

  return {
    valley: { eye: vEye, look: vLook, world: 'land' },
    coast: { eye: cEye, look: cLook, world: 'land' },
    above: { eye: new Vector3(0, 235, 175), look: new Vector3(0, 0, 8), world: 'land' },
  };
}

/**
 * The two stops past the Houses: the Trials, a flat field in the south where the banners will stand,
 * and the Rookery, the highest ground at the south end of the realm. Found in the bake, away from every castle.
 */
export function journeyPlaces(land: Land) {
  const n = land.n, cell = WORLD / (n - 1);
  const at = (i: number) => new Vector3((i % n) * cell - WORLD / 2, land.height[i], Math.floor(i / n) * cell - WORLD / 2);
  const dry = (i: number) => land.masks[i * 3] < 60 && land.masks[i * 3 + 1] < 60;
  const clear = (p: Vector3, r: number) => land.sites.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > s.core + r);
  let field = -1, fieldScore = -Infinity, rook = -1, rookH = -Infinity;
  for (let j = 8; j < n - 8; j += 4) for (let i = 8; i < n - 8; i += 4) {
    const k = j * n + i, v = j / (n - 1), p = at(k);
    if (p.y < HS * 0.02 || !dry(k)) continue;
    if (v > 0.62 && v < 0.86 && p.y < HS * 0.12 && clear(p, 30)) {
      // flat ground: the least height change over a ring around it
      let relief = 0;
      for (let a = 0; a < 8; a++) relief += Math.abs(land.heightAt(p.x + Math.sin(a) * 6, p.z + Math.cos(a) * 6) - p.y);
      const score = -relief - Math.abs(v - 0.74) * 20;
      if (score > fieldScore) { fieldScore = score; field = k; }
    }
    if (v > 0.84 && clear(p, 24) && p.y > rookH) { rookH = p.y; rook = k; }
  }
  const F = field >= 0 ? at(field) : new Vector3(0, 0, WORLD * 0.25);
  const R = rook >= 0 ? at(rook) : new Vector3(0, 0, WORLD * 0.4);
  // the Trials: from the north, over the field; the Rookery: from inland, looking out past it to the southern sea
  // the Trials: from the south and above, the field in front and the mountains behind it
  const fEye = F.clone().add(new Vector3(6, 0, 30)); fEye.y = Math.max(land.heightAt(fEye.x, fEye.z), F.y) + 16;
  // the Rookery: from just behind and above the high ground, out over it to the southern sea and the sky
  const rEye = R.clone().add(new Vector3(-6, 0, -26)); rEye.y = Math.max(land.heightAt(rEye.x, rEye.z), R.y) + 12;
  return {
    trials: { eye: fEye, look: F.clone().add(new Vector3(0, 3, -6)), world: 'land' } as View,
    raven: { eye: rEye, look: R.clone().add(new Vector3(2, -2, 40)), world: 'land' } as View,
    field: F,
    rook: R,
  };
}
