import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';

type Land = { heightAt(x: number, z: number): number };

/**
 * The journey's road, inked on the land: a flat ribbon draped over the terrain through every stop in order.
 * uReveal draws it in from the start; uDone is how far you have ridden (solid), the rest stays dashed.
 */
export function makeRoute(land: Land, stops: Vector3[], width = 1.1) {
  const curve = new CatmullRomCurve3(stops.map((p) => new Vector3(p.x, 0, p.z)), false, 'centripetal', 0.5);
  const N = 900;
  const pts = curve.getSpacedPoints(N);
  const lift = (x: number, z: number) => Math.max(0.35, land.heightAt(x, z) + 0.45);
  const pos = new Float32Array((N + 1) * 2 * 3), s = new Float32Array((N + 1) * 2), side = new Float32Array((N + 1) * 2);
  let len = 0;
  const lens = [0];
  for (let i = 1; i <= N; i++) { len += pts[i].distanceTo(pts[i - 1]); lens.push(len); }
  const t = new Vector3(), n = new Vector3(), up = new Vector3(0, 1, 0);
  for (let i = 0; i <= N; i++) {
    t.subVectors(pts[Math.min(N, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    n.crossVectors(up, t).normalize().multiplyScalar(width / 2);
    for (let k = 0; k < 2; k++) {
      const sg = k ? -1 : 1, j = i * 2 + k;
      const x = pts[i].x + n.x * sg, z = pts[i].z + n.z * sg;
      pos.set([x, lift(x, z), z], j * 3);
      s[j] = lens[i] / len; side[j] = sg;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aS', new BufferAttribute(s, 1));
  geo.setAttribute('aSide', new BufferAttribute(side, 1));
  geo.setIndex(idx);

  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uReveal: { value: 0 }, uDone: { value: 0 }, uLen: { value: len }, uOpacity: { value: 1 }, uColor: { value: new Color('#9e1810') }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aS, aSide;
      varying float vS, vSide;
      void main() { vS = aS; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uReveal, uDone, uLen, uOpacity, uTime;
      uniform vec3 uColor;
      varying float vS, vSide;
      void main() {
        if (vS > uReveal) discard;
        float d = vS * uLen;
        // the ridden part is a solid line; ahead of you it is dashed, and the dashes creep forward a little
        float dash = step(0.45, fract(d / 3.2 - uTime * 0.15));
        float solid = step(vS, uDone);
        float a = max(solid, dash);
        float edge = smoothstep(1.0, 0.55, abs(vSide));
        // the tip of the line as it is being drawn is a little darker, like wet ink
        float wet = smoothstep(uReveal - 0.01, uReveal, vS) * step(uReveal, 0.999);
        vec3 col = mix(uColor, uColor * 0.55, wet);
        if (a * edge < 0.02) discard;
        gl_FragColor = vec4(col, a * edge * uOpacity);
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;

  // where along the road each stop sits, for progress and for the minimap
  const stopS = stops.map((p) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i <= N; i++) { const dd = (pts[i].x - p.x) ** 2 + (pts[i].z - p.z) ** 2; if (dd < bd) { bd = dd; best = i; } }
    return lens[best] / len;
  });
  return { mesh, uniforms: mat.uniforms, stopS, path: pts.map((p) => [p.x, p.z] as [number, number]) };
}

/** Three small ships circling the island on the map's sea: a hull, a mast, a white sail with a red band. */
export function makeShips(centre: Vector3) {
  const wood = new MeshStandardMaterial({ color: '#3b2a1e', roughness: 0.8 });
  const sailM = new ShaderMaterial({
    side: DoubleSide,
    uniforms: {},
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; vec3 p = position; p.z += sin(uv.y * 3.14159) * 0.35 * uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; void main() { vec3 c = mix(vec3(0.93, 0.9, 0.82), vec3(0.62, 0.1, 0.07), step(0.42, vUv.y) * step(vUv.y, 0.58)); gl_FragColor = vec4(c, 1.0); }`,
  });
  const ships = [
    { r: 150, a: 0.4, speed: 0.018, scale: 2.6 },
    { r: 175, a: 2.6, speed: -0.014, scale: 2.2 },
    { r: 160, a: 4.4, speed: 0.012, scale: 2.4 },
  ].map((o) => {
    const g = new Group();
    const hull = new Mesh(new BoxGeometry(1, 0.5, 3.2), wood); hull.position.y = 0.25;
    const bow = new Mesh(new CylinderGeometry(0, 0.5, 1.2, 4), wood); bow.rotation.x = Math.PI / 2; bow.position.set(0, 0.25, 2.1);
    const mast = new Mesh(new CylinderGeometry(0.06, 0.08, 3.6), wood); mast.position.y = 2.1;
    const sail = new Mesh(new PlaneGeometry(2.2, 2.4, 6, 6), sailM); sail.rotation.y = Math.PI / 2; sail.position.set(0, 2.3, 0.15);
    g.add(hull, bow, mast, sail);
    g.scale.setScalar(o.scale);
    return { g, ...o };
  });
  const group = new Group();
  ships.forEach((s) => group.add(s.g));
  function update(clock: number) {
    for (const s of ships) {
      const a = s.a + clock * s.speed;
      const x = centre.x + Math.cos(a) * s.r, z = centre.z + Math.sin(a) * s.r * 0.85;
      s.g.position.set(x, 0.05, z);
      // face along the circle
      const sg = Math.sign(s.speed);
      s.g.rotation.y = Math.atan2(-Math.sin(a) * sg, 0.85 * Math.cos(a) * sg);
      s.g.rotation.z = Math.sin(clock * 0.9 + s.a) * 0.06;
      s.g.rotation.x = Math.sin(clock * 0.7 + s.a * 2) * 0.04;
    }
  }
  return { group, update };
}
