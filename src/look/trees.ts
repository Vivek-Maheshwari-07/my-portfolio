import { BufferAttribute, Color, ConeGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HS, WORLD, type Land } from './land';

const TREE = 0.42; // a pine is about this tall in scene units, scaled per tree

/** One pine: three stacked open cones, snow gathered on the top of each tier. */
function pineGeometry(): BufferGeometry {
  const green = new Color(0.018, 0.04, 0.026), snow = new Color(0.78, 0.82, 0.88), c = new Color();
  const tiers: [number, number, number][] = [[0.5, 0.75, 0.55], [0.38, 0.65, 0.95], [0.24, 0.55, 1.3]];
  const parts = tiers.map(([r, h, y]) => {
    const g = new ConeGeometry(r * TREE, h * TREE, 7, 1, true);
    g.translate(0, y * TREE, 0);
    const pos = g.attributes.position as BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) - (y - h / 2) * TREE) / (h * TREE); // 0 at the tier's skirt, 1 at its tip
      c.copy(green).lerp(snow, Math.min(1, Math.max(0, (t - 0.3) / 0.6)) * 0.85);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    return g;
  });
  return mergeGeometries(parts)!;
}

// cheap seeded random and value noise for placing forests
function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
};
const forestNoise = (x: number, z: number) => vnoise(x * 0.06, z * 0.06) * 0.6 + vnoise(x * 0.2 + 7, z * 0.2 - 3) * 0.4;

export function makeForest(land: Land, count: number) {
  const rand = mulberry32(42);
  const mesh = new InstancedMesh(pineGeometry(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, envMapIntensity: 0.5 }), count);
  const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3(), n = new Vector3(), up = new Vector3(0, 1, 0), tint = new Color();
  let placed = 0;
  for (let tries = 0; tries < count * 14 && placed < count; tries++) {
    const x = (rand() - 0.5) * WORLD * 0.98, z = (rand() - 0.5) * WORLD * 0.98;
    const h = land.heightAt(x, z), hN = h / HS;
    if (hN < 0.012) continue;
    const lat = 1 - (z / WORLD + 0.5);
    if (hN > 0.24 - lat * 0.12) continue; // the tree line drops in the north
    land.normalAt(x, z, n);
    if (1 - n.y > 0.22) continue;
    if (land.maskAt(x, z, 1) > 0.2 || land.maskAt(x, z, 0) > 0.15) continue;
    if (land.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.core * 1.35 + 0.6)) continue; // keep the castle grounds clear
    const wet = land.maskAt(x, z, 2);
    const density = Math.min(1, Math.max(0, (forestNoise(x, z) - 0.42) * 3.2)) * (0.55 + wet * 0.7);
    if (rand() > density) continue;
    const k = 0.7 + rand() * 0.65;
    s.set(k, k * (0.85 + rand() * 0.4), k);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    p.set(x, h - 0.03, z);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed, m);
    const shade = 0.75 + rand() * 0.45;
    mesh.setColorAt(placed, tint.setRGB(shade, shade * (0.95 + rand() * 0.1), shade));
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}
