import {
  BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Matrix4, Mesh, MeshStandardMaterial,
  Shape, Vector3, type BufferGeometry, type IUniform,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE } from './glsl';
import { cssToRGB, houseById, houseColor, type Kind } from './houses';

/** what a surface is made of: stone gets blocks and snow, plain gets snow only, glow is a lit window, water is a hot spring */
export const MAT = { stone: 0, plain: 1, glow: 2, water: 3 } as const;
export type RGB = [number, number, number];
export const C: Record<string, RGB> = {
  stone: [0.5, 0.5, 0.5], dark: [0.38, 0.38, 0.4], slate: [0.24, 0.25, 0.28], wood: [0.42, 0.31, 0.22],
  darkWood: [0.24, 0.18, 0.13], iron: [0.16, 0.16, 0.17], window: [0.2, 0.18, 0.16], spring: [0.2, 0.45, 0.47],
};

export type Site = { id: string; x: number; y: number; z: number; core: number; face: number };
export type FlagSpot = { pos: Vector3; size: number; house: string };
export type Fire = { pos: Vector3; size: number };

function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const BURY = -1.4; // every base goes this far below the pad so edges on a slope never float

export class Builder {
  parts: BufferGeometry[] = [];
  flags: FlagSpot[] = [];
  chimneys: Vector3[] = [];
  fires: Fire[] = [];
  steam: Vector3[] = [];
  top = 0;
  rand: () => number;
  private world = new Matrix4();
  constructor(public house: string, site: Pick<Site, 'x' | 'y' | 'z' | 'face'>, seed: number) {
    this.world.makeRotationY(site.face).setPosition(site.x, site.y, site.z);
    this.rand = mulberry32(seed);
  }
  at(x: number, y: number, z: number) { return new Vector3(x, y, z).applyMatrix4(this.world); }
  private put(g: BufferGeometry, color: RGB, mat: number, topY: number) {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    geo.applyMatrix4(this.world);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    geo.clearGroups();
    // colours are written as sRGB (as a designer picks them); the shader works in linear light
    const n = geo.attributes.position.count, j = 1 + (this.rand() - 0.5) * 0.14;
    const lin = color.map((c) => Math.pow(Math.min(1, c * j), 2.2));
    const col = new Float32Array(n * 3), m = new Float32Array(n).fill(mat);
    for (let i = 0; i < n; i++) { col[i * 3] = lin[0]; col[i * 3 + 1] = lin[1]; col[i * 3 + 2] = lin[2]; }
    geo.setAttribute('color', new BufferAttribute(col, 3));
    geo.setAttribute('aMat', new BufferAttribute(m, 1));
    this.parts.push(geo);
    this.top = Math.max(this.top, topY);
  }
  box(x: number, y0: number, z: number, w: number, h: number, d: number, color = C.stone, mat: number = MAT.stone, rot = 0) {
    const g = new BoxGeometry(w, h, d); g.rotateY(rot); g.translate(x, y0 + h / 2, z); this.put(g, color, mat, y0 + h);
  }
  cyl(x: number, y0: number, z: number, r: number, h: number, seg = 16, color = C.stone, mat: number = MAT.stone, rTop = r) {
    const g = new CylinderGeometry(rTop, r, h, seg); g.translate(x, y0 + h / 2, z); this.put(g, color, mat, y0 + h);
  }
  cone(x: number, y0: number, z: number, r: number, h: number, seg = 16, color = C.slate, rot = 0) {
    const g = new ConeGeometry(r, h, seg); g.rotateY(rot); g.translate(x, y0 + h / 2, z); this.put(g, color, MAT.plain, y0 + h);
    return y0 + h;
  }
  pyramid(x: number, y0: number, z: number, s: number, h: number, color = C.slate) { return this.cone(x, y0, z, s * 0.78, h, 4, color, Math.PI / 4); }
  /** a pitched roof: ridge along local x (length w), spanning d, rising h */
  gable(x: number, y0: number, z: number, w: number, d: number, h: number, color = C.slate, rot = 0) {
    const sh = new Shape();
    sh.moveTo(-d / 2 - 0.1, 0); sh.lineTo(d / 2 + 0.1, 0); sh.lineTo(0, h); sh.closePath();
    const g = new ExtrudeGeometry(sh, { depth: w + 0.2, bevelEnabled: false });
    g.translate(0, 0, -(w + 0.2) / 2); g.rotateY(Math.PI / 2 + rot); g.translate(x, y0, z);
    this.put(g, color, MAT.plain, y0 + h);
  }
  /** a straight run of wall from (x1, z1) to (x2, z2), with merlons along the top */
  wall(x1: number, z1: number, x2: number, z2: number, h: number, t: number, merlons = true, color = C.stone) {
    const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz), a = Math.atan2(dx, dz);
    this.box((x1 + x2) / 2, BURY, (z1 + z2) / 2, t, h - BURY, L, color, MAT.stone, a);
    if (!merlons) return;
    const n = Math.max(1, Math.floor(L / 0.44));
    for (let i = 0; i < n; i++) { const f = (i + 0.5) / n; this.box(x1 + dx * f, h, z1 + dz * f, t * 1.04, 0.26, 0.22, color, MAT.stone, a); }
  }
  /** a thin beam between two points at one height (rails, fences) */
  beam(x1: number, z1: number, x2: number, z2: number, y: number, t: number, color = C.wood) {
    const dx = x2 - x1, dz = z2 - z1;
    this.box((x1 + x2) / 2, y, (z1 + z2) / 2, t, t, Math.hypot(dx, dz), color, MAT.plain, Math.atan2(dx, dz));
  }
  windows(x: number, z: number, w: number, d: number, h: number, from = 0.9, step = 0.95) {
    for (let y = from; y < h - 0.5; y += step) {
      const faces: [number, number, number][] = [[0, d / 2, 0], [0, -d / 2, 0], [w / 2, 0, Math.PI / 2], [-w / 2, 0, Math.PI / 2]];
      for (const [ox, oz, r] of faces) if (this.rand() > 0.3) this.box(x + ox, y, z + oz, 0.15, 0.32, 0.06, C.window, MAT.glow, r);
    }
  }
  towerSq(x: number, z: number, s: number, h: number, roof: 'pyramid' | 'crenel' = 'crenel', roofH = s * 1.3) {
    this.box(x, BURY, z, s, h - BURY, s);
    let apex = h + 0.3;
    if (roof === 'pyramid') { this.box(x, h, z, s * 1.1, 0.12, s * 1.1, C.dark); apex = this.pyramid(x, h + 0.1, z, s * 1.18, roofH); }
    else {
      const k = 3, m = s / (k * 2 - 1);
      for (let i = 0; i < k; i++) {
        const u = -s / 2 + m / 2 + i * 2 * m;
        this.box(x + u, h, z + s / 2 - 0.08, m, 0.3, 0.16); this.box(x + u, h, z - s / 2 + 0.08, m, 0.3, 0.16);
        this.box(x + s / 2 - 0.08, h, z + u, 0.16, 0.3, m); this.box(x - s / 2 + 0.08, h, z + u, 0.16, 0.3, m);
      }
    }
    this.windows(x, z, s + 0.02, s + 0.02, h);
    return apex;
  }
  towerRound(x: number, z: number, r: number, h: number, roof: 'cone' | 'crenel' = 'cone', roofH = r * 2.4) {
    this.cyl(x, BURY, z, r, h - BURY, 18);
    let apex = h + 0.3;
    if (roof === 'cone') { this.cyl(x, h, z, r * 1.1, 0.12, 18, C.dark); apex = this.cone(x, h + 0.1, z, r * 1.22, roofH, 18); }
    else {
      const n = Math.max(6, Math.round((Math.PI * 2 * r) / 0.44));
      for (let i = 0; i < n; i += 1) if (i % 2 === 0) { const a = (i / n) * Math.PI * 2; this.box(x + Math.sin(a) * (r - 0.08), h, z + Math.cos(a) * (r - 0.08), 0.26, 0.3, 0.16, C.stone, MAT.stone, a); }
    }
    for (let y = 0.9; y < h - 0.5; y += 1.0) {
      const a = this.rand() * Math.PI * 2;
      for (let k = 0; k < 3; k++) { const b = a + (k * Math.PI * 2) / 3; if (this.rand() > 0.35) this.box(x + Math.sin(b) * (r + 0.005), y, z + Math.cos(b) * (r + 0.005), 0.15, 0.32, 0.06, C.window, MAT.glow, b); }
    }
    return apex;
  }
  flag(x: number, y: number, z: number, size: number) {
    this.cyl(x, y - 0.1, z, 0.035, size * 1.35 + 0.1, 6, C.iron, MAT.plain);
    this.flags.push({ pos: this.at(x, y + size * 1.35, z), size, house: this.house });
  }
  chimney(x: number, y0: number, z: number, h: number, s = 0.28) {
    this.box(x, y0, z, s, h, s, C.dark);
    this.chimneys.push(this.at(x, y0 + h + 0.1, z));
  }
  hall(x: number, z: number, w: number, d: number, h: number, roofH: number, rot = 0, roof = C.slate) {
    this.box(x, BURY, z, w, h - BURY, d, C.stone, MAT.stone, rot);
    this.gable(x, h, z, w, d, roofH, roof, rot);
    const cs = Math.cos(rot), sn = Math.sin(rot);
    for (let i = 0; i < Math.floor(w / 0.6); i++) {
      const u = -w / 2 + 0.3 + i * 0.6;
      for (const side of [1, -1]) {
        if (this.rand() < 0.3) continue;
        // a point on the long side, rotated with the building
        const lx = u, lz = (side * d) / 2;
        this.box(x + lx * cs + lz * sn, h * 0.35, z - lx * sn + lz * cs, 0.15, 0.3, 0.06, C.window, MAT.glow, rot);
      }
    }
  }
}

/* ---------- the seven designs; +z is the front, where the gate faces ---------- */

function stronghold(b: Builder) {
  const ox = 4.6, oz = 3.9, ix = 2.5, iz = 2.2;
  b.wall(-ox, -oz, ox, -oz, 1.6, 0.45); b.wall(ox, -oz, ox, oz, 1.6, 0.45); b.wall(-ox, oz, -ox, -oz, 1.6, 0.45);
  b.wall(-ox, oz, -0.75, oz, 1.6, 0.45); b.wall(0.75, oz, ox, oz, 1.6, 0.45);
  for (const [x, z] of [[-ox, -oz], [ox, -oz], [-ox, oz], [ox, oz]]) b.towerSq(x, z, 1.15, 2.7);
  b.towerSq(ox, 0, 1.0, 2.4, 'pyramid'); b.towerSq(-ox, 0, 1.0, 2.4, 'pyramid'); b.towerSq(0, -oz, 1.0, 2.4);
  const g1 = b.towerSq(-1.2, oz, 1.0, 3.0, 'pyramid'), g2 = b.towerSq(1.2, oz, 1.0, 3.0, 'pyramid');
  b.box(0, 1.2, oz, 1.5, 0.75, 0.6); b.box(0, -0.2, oz - 0.08, 1.3, 1.4, 0.18, C.darkWood, MAT.plain);
  b.flag(-1.2, g1 - 0.15, oz, 0.75); b.flag(1.2, g2 - 0.15, oz, 0.75);

  b.wall(-ix, -iz, ix, -iz, 2.3, 0.5); b.wall(ix, -iz, ix, iz, 2.3, 0.5); b.wall(-ix, iz, -ix, -iz, 2.3, 0.5);
  b.wall(-ix, iz, -0.6, iz, 2.3, 0.5); b.wall(0.6, iz, ix, iz, 2.3, 0.5);
  b.box(0, 1.55, iz, 1.25, 0.75, 0.65); b.box(0, -0.2, iz - 0.1, 1.1, 1.75, 0.18, C.darkWood, MAT.plain);
  for (const [x, z] of [[-ix, -iz], [ix, -iz], [-ix, iz], [ix, iz]]) b.towerSq(x, z, 0.95, 3.3, 'pyramid');

  // the great hall, with the war table inside
  b.hall(-0.55, -0.6, 3.0, 1.6, 1.8, 1.1);
  b.chimney(-1.5, 1.8, -0.6, 1.3); b.chimney(0.4, 1.8, -0.6, 1.3);
  const keep = b.towerSq(1.55, -1.2, 1.25, 5.2, 'pyramid', 1.9);
  b.flag(1.55, keep - 0.2, -1.2, 1.0);

  // hot springs steaming in the outer ward
  b.cyl(-3.5, -0.3, 0.3, 0.62, 0.34, 20, C.spring, MAT.water);
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; b.box(-3.5 + Math.sin(a) * 0.72, -0.2, 0.3 + Math.cos(a) * 0.72, 0.26, 0.32, 0.18, C.dark, MAT.stone, a); }
  b.steam.push(b.at(-3.5, 0.1, 0.3));
  b.hall(3.5, -1.7, 1.5, 0.9, 0.8, 0.55, Math.PI / 2, C.darkWood);
}

function records(b: Builder) {
  const ex = 3.0, ez = 3.3;
  b.wall(-ex, -ez, ex, -ez, 0.8, 0.3, false); b.wall(ex, -ez, ex, ez, 0.8, 0.3, false); b.wall(-ex, ez, -ex, -ez, 0.8, 0.3, false);
  b.wall(-ex, ez, -0.8, ez, 0.8, 0.3, false); b.wall(0.8, ez, ex, ez, 0.8, 0.3, false);
  b.box(0, BURY, -0.3, 2.2, 2.1 - BURY, 4.6);
  b.gable(0, 2.1, -0.3, 4.6, 2.2, 1.6, C.slate, Math.PI / 2);
  for (let z = -2.3; z <= 1.7; z += 0.95) for (const s of [1, -1]) {
    b.box(s * 1.2, BURY, z, 0.32, 1.6 - BURY, 0.32);
    if (z < 1.6) b.box(s * 1.112, 0.55, z + 0.47, 0.05, 1.0, 0.24, C.window, MAT.glow);
  }
  const t1 = b.towerSq(-1.25, 1.95, 0.85, 3.8, 'pyramid', 2.0), t2 = b.towerSq(1.25, 1.95, 0.85, 3.8, 'pyramid', 2.0);
  b.box(0, -0.1, 1.99, 0.8, 1.35, 0.1, C.darkWood, MAT.plain);
  b.box(0, 1.5, 2.0, 0.5, 0.5, 0.06, C.window, MAT.glow);
  const arch = b.towerRound(0, -3.0, 0.75, 4.4);
  b.flag(0, arch - 0.2, -3.0, 0.85);
  b.flag(-1.25, t1 - 0.2, 1.95, 0.55); b.flag(1.25, t2 - 0.2, 1.95, 0.55);
}

function watchtower(b: Builder) {
  b.towerRound(0, 0, 0.8, 6.2, 'crenel');
  b.cyl(0, 6.2, 0, 0.26, 0.32, 10, C.iron, MAT.plain, 0.38);
  b.fires.push({ pos: b.at(0, 6.55, 0), size: 0.75 });
  b.flag(0.5, 6.2, -0.3, 0.8);
  b.hall(-1.45, 0.95, 1.5, 1.0, 0.95, 0.6);
  b.chimney(-1.9, 0.95, 0.95, 0.9);
  const n = 14, R = 2.05;
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
    if (k === 0 || k === n - 1) continue; // the way in
    b.wall(Math.sin(a0) * R, Math.cos(a0) * R, Math.sin(a1) * R, Math.cos(a1) * R, 0.7, 0.28, false);
  }
}

function riverkeep(b: Builder) {
  b.towerRound(0, 0, 1.25, 3.0, 'cone', 2.6);
  const t = b.towerRound(1.4, -0.95, 0.5, 4.2, 'cone', 1.5);
  b.flag(1.4, t - 0.2, -0.95, 0.7);
  b.hall(-1.55, 1.35, 2.0, 1.0, 1.0, 0.6, 0.35);
  b.chimney(-2.1, 1.0, 1.15, 0.9); b.chimney(-1.0, 1.0, 1.55, 0.9);
  // a walled herb garden
  b.wall(0.6, 1.3, 2.6, 1.3, 0.45, 0.2, false); b.wall(2.6, 1.3, 2.6, 2.9, 0.45, 0.2, false); b.wall(2.6, 2.9, 0.6, 2.9, 0.45, 0.2, false);
  for (let k = 0; k < 4; k++) b.box(1.6, -0.2, 1.6 + k * 0.36, 1.6, 0.32, 0.16, [0.24, 0.32, 0.2], MAT.plain);
}

function fortress(b: Builder) {
  const R = 3.4, pts: [number, number][] = [];
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; pts.push([Math.sin(a) * R, Math.cos(a) * R]); }
  for (let k = 0; k < 6; k++) { const [x1, z1] = pts[k], [x2, z2] = pts[(k + 1) % 6]; b.wall(x1, z1, x2, z2, 2.4, 0.6); }
  for (const [x, z] of pts) b.towerRound(x, z, 0.62, 3.2, 'crenel');
  b.towerSq(0, 0, 2.0, 4.2);
  for (const [x, z] of [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]]) b.towerRound(x, z, 0.3, 5.0, 'cone', 0.9);
  b.flag(0, 4.2, 0, 1.1);
}

function tourney(b: Builder, cloth: [RGB, RGB]) {
  const a = 3.6, c = 2.3, n = 30;
  let px = a, pz = 0;
  for (let k = 1; k <= n; k++) {
    const t = (k / n) * Math.PI * 2, x = Math.cos(t) * a, z = Math.sin(t) * c;
    b.box(x, -0.6, z, 0.08, 1.1, 0.08, C.wood, MAT.plain);
    b.beam(px, pz, x, z, 0.22, 0.06); b.beam(px, pz, x, z, 0.42, 0.06);
    px = x; pz = z;
  }
  b.box(0, -0.2, 0, 4.6, 0.72, 0.12, C.wood, MAT.plain);
  // the stand along the back, under a striped canopy
  for (let k = 0; k < 3; k++) b.box(0, BURY, -3.0 - k * 0.3, 3.2, 0.35 + k * 0.32 - BURY, 0.32, C.wood, MAT.plain);
  for (const x of [-1.6, 1.6]) for (const z of [-2.85, -3.75]) b.box(x, BURY, z, 0.08, 2.45 - BURY, 0.08, C.darkWood, MAT.plain);
  for (let k = 0; k < 6; k++) b.gable(-1.35 + k * 0.54, 2.4, -3.3, 0.54, 1.1, 0.45, cloth[k % 2]);
  b.flag(-1.6, 2.45, -2.85, 0.55); b.flag(1.6, 2.45, -2.85, 0.55);
  // pavilions at both ends
  for (const [x, z] of [[-4.6, -1.2], [-4.6, 1.2], [4.6, -1.2], [4.6, 1.2]]) {
    const k = x * z > 0 ? 0 : 1;
    b.cyl(x, -0.5, z, 0.55, 1.0, 12, cloth[k], MAT.plain);
    const top = b.cone(x, 0.5, z, 0.66, 0.9, 12, cloth[1 - k]);
    b.flag(x, top - 0.1, z, 0.42);
  }
  const jt = b.towerSq(-2.3, 3.0, 0.8, 2.2, 'pyramid');
  b.flag(-2.3, jt - 0.15, 3.0, 0.5);
}

function forgetown(b: Builder) {
  b.hall(0, -0.45, 1.9, 1.3, 1.0, 0.7, 0, C.darkWood);
  b.chimney(0.55, BURY, -0.45, 2.3 - BURY, 0.5);
  b.box(0, 0, 0.21, 0.7, 0.6, 0.06, C.window, MAT.glow);
  b.fires.push({ pos: b.at(0, 0.05, 0.42), size: 0.4 });
  b.flag(-0.75, 1.62, -0.45, 0.6);
  // the houses of the town, avoiding the way down to the pier
  for (let k = 0; k < 11; k++) {
    const ang = (k / 11) * Math.PI * 2 + b.rand() * 0.3;
    if (Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) < 0.5) continue; // angle 0 is +z, the way down to the pier
    const r = 1.9 + b.rand() * 1.0, x = Math.sin(ang) * r, z = Math.cos(ang) * r;
    const w = 0.8 + b.rand() * 0.45, d = 0.65 + b.rand() * 0.25, h = 0.55 + b.rand() * 0.25, rot = ang + Math.PI / 2;
    b.hall(x, z, w, d, h, 0.45 + b.rand() * 0.15, rot, b.rand() > 0.5 ? C.slate : C.darkWood);
    if (b.rand() > 0.35) b.chimney(x + Math.sin(rot) * 0.15, h, z + Math.cos(rot) * 0.15, 0.55, 0.18);
  }
  // pier out into the sea
  b.box(0, -0.42, 4.6, 0.75, 0.08, 4.2, C.wood, MAT.plain);
  for (let z = 2.8; z <= 6.6; z += 0.8) for (const s of [1, -1]) b.box(s * 0.34, -2.2, z, 0.1, 1.85, 0.1, C.darkWood, MAT.plain);
}

const BUILD: Record<Kind, (b: Builder, cloth: [RGB, RGB]) => void> = {
  stronghold, records, watchtower, riverkeep, fortress, tourney, forgetown,
};

export type CastleUniforms = { uNight: IUniform<number>; uSnow: IUniform<number>; uBlock: IUniform<number> };

export function makeCastles(sites: Site[]) {
  const U: CastleUniforms = { uNight: { value: 0 }, uSnow: { value: 1 }, uBlock: { value: 1 } };
  const all: BufferGeometry[] = [];
  const flags: FlagSpot[] = [], chimneys: Vector3[] = [], fires: Fire[] = [], steam: Vector3[] = [];
  const tops: Record<string, number> = {};
  sites.forEach((site, i) => {
    const house = houseById(site.id);
    const b = new Builder(site.id, site, 97 + i * 31);
    const cloth: [RGB, RGB] = [cssToRGB(houseColor(site.id, 'field')), cssToRGB(houseColor(site.id, 'charge'))];
    BUILD[house.kind](b, cloth);
    all.push(...b.parts); flags.push(...b.flags); chimneys.push(...b.chimneys); fires.push(...b.fires); steam.push(...b.steam);
    tops[site.id] = site.y + b.top;
  });
  const geo = mergeGeometries(all)!;
  all.forEach((g) => g.dispose());
  geo.computeBoundingSphere();
  const mesh = new Mesh(geo, castleMaterial(U));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, uniforms: U, flags, chimneys, fires, steam, tops };
}

/** stone, roofs, snow and lit windows for everything built from the Builder */
export function castleMaterial(U: CastleUniforms) {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, envMapIntensity: 0.6 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMat;\nvarying float vMat;\nvarying vec3 vW;\nvarying vec3 vWN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMat = aMat;\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight, uSnow, uBlock;
        varying float vMat;
        varying vec3 vW;
        varying vec3 vWN;
        ${NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 base = diffuseColor.rgb;
        float camD = distance(cameraPosition, vW);
        float tRough = 0.86;
        vec3 glow = vec3(0.0);
        if (vMat < 0.5) {
          // dressed stone: courses and blocks, each block a little different, mortar fading with distance
          vec2 tg = normalize(vec2(-vWN.z, vWN.x) + 1e-4);
          float along = dot(vW.xz, tg) / (0.24 * uBlock), course = vW.y / (0.11 * uBlock);
          float row = floor(course);
          float colm = floor(along + row * 0.5);
          base *= 0.78 + ln_hash(vec2(row, colm)) * 0.36;
          base *= 0.9 + ln_noise(vW.xz * 0.9 + vW.y * 0.7) * 0.2; // weathering across the wall
          vec2 f = vec2(fract(along + row * 0.5), fract(course));
          float mortar = max(1.0 - smoothstep(0.0, 0.07, min(f.x, 1.0 - f.x)), 1.0 - smoothstep(0.0, 0.1, min(f.y, 1.0 - f.y)));
          base *= 1.0 - mortar * 0.3 * smoothstep(28.0, 5.0, camD) * step(abs(vWN.y), 0.7);
          if (abs(vWN.y) > 0.7) {
            vec2 q = vW.xz / (0.75 * uBlock);
            vec2 qc = floor(q + vec2(0.0, floor(q.x) * 0.5));
            base *= 0.84 + ln_hash(qc) * 0.26;
            vec2 qf = fract(q + vec2(0.0, floor(q.x) * 0.5));
            float seam = max(1.0 - smoothstep(0.0, 0.04, min(qf.x, 1.0 - qf.x)), 1.0 - smoothstep(0.0, 0.04, min(qf.y, 1.0 - qf.y)));
            base *= 1.0 - seam * 0.4 * smoothstep(30.0, 4.0, camD);
          }
          // damp dark stone near the ground, lichen-free and cold
          base *= mix(0.78, 1.0, smoothstep(-0.4, 1.2, vW.y - ln_noise(vW.xz) * 0.5 - 0.0));
        }
        if (vMat < 1.5) {
          float up = vWN.y + (ln_noise(vW.xz * 3.1 + vW.y) - 0.5) * 0.35;
          float snow = smoothstep(0.42, 0.72, up) * uSnow;
          base = mix(base, vec3(0.8, 0.84, 0.9), snow);
          tRough = mix(tRough, 0.6, snow);
        } else if (vMat < 2.5) {
          base = vec3(0.05, 0.045, 0.04);
          glow = vec3(1.0, 0.58, 0.24) * (0.12 + uNight * 3.2) * (0.85 + 0.3 * ln_hash(floor(vW.xz * 4.0)));
          tRough = 0.3;
        } else {
          base = vec3(0.05, 0.2, 0.22);
          glow = vec3(0.02, 0.07, 0.07);
          tRough = 0.08;
        }
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;');
  };
  mat.customProgramCacheKey = () => 'north-castle-v2';
  return mat;
}
