import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3 } from 'three';

/** Falling snow in a box that travels with the camera, so it is always around you and never costs more. */
export function makeSnow(count: number, box = 36) {
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) { pos[i * 3] = r() * box; pos[i * 3 + 1] = r() * box; pos[i * 3 + 2] = r() * box; rnd[i] = r(); }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aRand', new BufferAttribute(rnd, 1));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uCam: { value: new Vector3() }, uBox: { value: box }, uPx: { value: 600 }, uSize: { value: 0.05 }, uBright: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uBox, uPx, uSize;
      uniform vec3 uCam;
      attribute float aRand;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y -= uTime * (0.55 + aRand * 0.5);
        p.x += uTime * 0.35 + sin(uTime * 0.7 + aRand * 20.0) * 0.35;
        p.z += cos(uTime * 0.5 + aRand * 13.0) * 0.3;
        vec3 rel = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(uCam + rel, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.0, uSize * (0.5 + aRand) * uPx / -mv.z);
        vA = smoothstep(uBox * 0.5, uBox * 0.25, length(rel)) * smoothstep(0.3, 1.5, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uBright;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vec3(0.9, 0.93, 1.0) * uBright, (1.0 - d * 2.0) * 0.75 * vA);
      }`,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms: mat.uniforms };
}
