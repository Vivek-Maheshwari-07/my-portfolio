import {
  BufferAttribute, CanvasTexture, DoubleSide, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
  type BufferGeometry, type IUniform,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HOUSES, houseColor, paintSigil, type House } from './houses';

/** the wind every flag and all the smoke lean with */
export const WIND = new Vector3(0.9, 0, 0.45).normalize();

type Shape = 'flag' | 'banner';

function drawTile(ctx: CanvasRenderingContext2D, house: House, x: number, y: number, w: number, h: number, shape: Shape) {
  ctx.save();
  ctx.beginPath();
  if (shape === 'flag') ctx.rect(x, y, w, h);
  else { ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h * 0.84); ctx.lineTo(x + w / 2, y + h); ctx.lineTo(x, y + h * 0.84); ctx.closePath(); }
  ctx.fillStyle = houseColor(house.id, 'field');
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = houseColor(house.id, 'charge');
  ctx.lineWidth = w * 0.045;
  ctx.stroke();
  // a faint weave so the cloth is not a flat colour up close
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#000';
  for (let k = 0; k < h; k += 4) ctx.fillRect(x, y + k, w, 1);
  ctx.globalAlpha = 1;
  if (shape === 'flag') { const s = Math.min(w, h) * 0.74; paintSigil(ctx, house, x + (w - s) / 2, y + (h - s) / 2, s); }
  else { const s = w * 0.76; paintSigil(ctx, house, x + (w - s) / 2, y + h * 0.36 - s / 2, s); }
  ctx.restore();
}

/** one texture holding every House, side by side */
export function makeAtlas(shape: Shape) {
  const tw = shape === 'flag' ? 384 : 256, th = shape === 'flag' ? 256 : 512;
  const cv = document.createElement('canvas');
  cv.width = tw * HOUSES.length; cv.height = th;
  const ctx = cv.getContext('2d')!;
  HOUSES.forEach((h, i) => drawTile(ctx, h, i * tw, 0, tw, th, shape));
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, index: (id: string) => HOUSES.findIndex((h) => h.id === id), count: HOUSES.length };
}

export type Cloth = { pos: Vector3; size: number; house: string; facing?: number };

/**
 * Flags stream from the top of a pole along the wind; banners hang down a wall and only sway.
 * All of one kind share one mesh, one draw call; the wave runs in the vertex shader.
 */
export function makeCloth(spots: Cloth[], shape: Shape, time: IUniform<number>) {
  const atlas = makeAtlas(shape);
  const parts: BufferGeometry[] = [];
  spots.forEach((s, k) => {
    const w = shape === 'flag' ? s.size * 1.5 : s.size * 0.5, h = shape === 'flag' ? s.size : s.size;
    const g = new PlaneGeometry(w, h, shape === 'flag' ? 12 : 4, shape === 'flag' ? 3 : 10);
    g.translate(w / 2, -h / 2, 0);
    const pos = g.attributes.position as BufferAttribute, uv = g.attributes.uv as BufferAttribute;
    const along = new Float32Array(pos.count), phase = new Float32Array(pos.count).fill(k * 1.7), size = new Float32Array(pos.count).fill(shape === 'flag' ? s.size : s.size * 0.12);
    const tile = atlas.index(s.house);
    for (let i = 0; i < pos.count; i++) {
      along[i] = shape === 'flag' ? pos.getX(i) / w : -pos.getY(i) / h;
      uv.setX(i, (tile + uv.getX(i)) / atlas.count);
    }
    if (shape === 'banner') g.translate(-w / 2, 0, 0);
    g.setAttribute('aAlong', new BufferAttribute(along, 1));
    g.setAttribute('aPhase', new BufferAttribute(phase, 1));
    g.setAttribute('aSize', new BufferAttribute(size, 1));
    g.rotateY(shape === 'flag' ? Math.atan2(-WIND.z, WIND.x) : (s.facing ?? 0));
    g.translate(s.pos.x, s.pos.y, s.pos.z);
    parts.push(g);
  });
  const geo = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  const mat = new MeshStandardMaterial({ map: atlas.tex, side: DoubleSide, roughness: 0.9, alphaTest: 0.5, envMapIntensity: 0.5 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAlong;\nattribute float aPhase;\nattribute float aSize;\nuniform float uTime;')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        float wv = sin(uTime * 3.1 - aAlong * 6.5 + aPhase) * 0.12 + sin(uTime * 5.3 - aAlong * 12.0 + aPhase * 1.7) * 0.045;
        transformed += normal * wv * aAlong * aSize;
        transformed.y -= aAlong * aAlong * aSize * 0.07;`);
  };
  mat.customProgramCacheKey = () => 'north-cloth-' + shape;
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
