import {
  Color, DepthTexture, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget,
  type PerspectiveCamera, type WebGLRenderer,
} from 'three';

/**
 * The atlas plates: the live scene redrawn as an ink engraving on paper.
 * Tone becomes crossed hatching (lighter ground, fewer strokes), shapes get an ink outline from the depth
 * and tone edges, and the sky stays bare paper with a few horizon strokes.
 * Used once per stop by scripts/bake-plates.mjs, so the pictures are of Vivek's own castles.
 */
export function makeEngraver(renderer: WebGLRenderer) {
  const size = renderer.getDrawingBufferSize(new Vector2());
  const depth = new DepthTexture(size.x, size.y);
  const rt = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, depthTexture: depth });
  const mat = new ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      tColor: { value: rt.texture }, tDepth: { value: depth }, uRes: { value: size.clone() },
      uNear: { value: 0.1 }, uFar: { value: 3000 },
      uPaper: { value: new Color(0.925, 0.878, 0.776) }, uInk: { value: new Color(0.17, 0.13, 0.1) }, uRed: { value: new Color(0.55, 0.16, 0.12) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      #include <packing>
      uniform sampler2D tColor, tDepth;
      uniform vec2 uRes;
      uniform float uNear, uFar;
      uniform vec3 uPaper, uInk, uRed;
      varying vec2 vUv;
      float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      vec3 col(vec2 uv) { return texture2D(tColor, uv).rgb; }
      float lum(vec2 uv) { vec3 c = pow(max(col(uv), 0.0) * 1.5, vec3(1.0 / 2.2)); return dot(c, vec3(0.3, 0.59, 0.11)); }
      float vz(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
      // one family of parallel strokes, a little wavy like a hand on a burin
      float strokes(vec2 p, vec2 dir, float period, float w) {
        vec2 d = normalize(dir);
        float t = dot(p, d) / period + sin(dot(p, vec2(-d.y, d.x)) * 0.045) * 0.25;
        return 1.0 - smoothstep(w, w + 0.14, abs(fract(t) - 0.5));
      }
      void main() {
        vec2 px = 1.0 / uRes, p = vUv * uRes;
        float raw = texture2D(tDepth, vUv).x;
        bool sky = raw >= 0.99999;
        float l = lum(vUv);
        float d = vz(vUv);
        float de = (abs(vz(vUv + vec2(px.x, 0.0)) - vz(vUv - vec2(px.x, 0.0))) + abs(vz(vUv + vec2(0.0, px.y)) - vz(vUv - vec2(0.0, px.y)))) / max(d, 1.0);
        float le = abs(lum(vUv + vec2(px.x, 0.0)) - lum(vUv - vec2(px.x, 0.0))) + abs(lum(vUv + vec2(0.0, px.y)) - lum(vUv - vec2(0.0, px.y)));
        float edge = max(smoothstep(0.03, 0.09, de), smoothstep(0.16, 0.34, le));
        float n = hash(floor(p / 3.0));
        float ink = 0.0;
        // the sea is engraved as long level strokes, the way old charts draw water
        vec3 c0 = col(vUv);
        float sea = smoothstep(0.05, 0.12, c0.b - c0.r) * smoothstep(0.62, 0.45, l);
        float tone = l + n * 0.03;
        ink = max(ink, smoothstep(0.86, 0.76, tone) * strokes(p, vec2(1.0, 0.55), 7.0, 0.12));
        ink = max(ink, smoothstep(0.56, 0.48, tone) * strokes(p, vec2(-0.6, 1.0), 6.0, 0.14));
        ink = max(ink, smoothstep(0.34, 0.27, tone) * strokes(p, vec2(1.0, -0.15), 5.0, 0.16));
        ink = max(ink, smoothstep(0.14, 0.07, l) * 0.85);
        ink = mix(ink, strokes(p, vec2(0.05, 1.0), 8.0, 0.1) * (0.35 + 0.5 * smoothstep(0.6, 0.2, l)), sea * 0.85);
        if (sky) {
          // bare paper, with a few long strokes low in the sky
          float band = smoothstep(0.35, 0.0, abs(vUv.y - 0.62)) * 0.6;
          ink = strokes(p, vec2(0.0, 1.0), 9.0, 0.07) * band * step(0.35, hash(vec2(floor(p.y / 9.0), 3.0)));
          edge = 0.0;
        }
        ink = max(ink, edge * 0.95);
        // a warm touch where the scene itself is warm: banners and fire keep a trace of red ink
        vec3 c = col(vUv);
        float warm = smoothstep(0.08, 0.3, c.r - max(c.g, c.b)) * (sky ? 0.0 : 1.0);
        vec3 paper = uPaper * (0.95 + 0.05 * hash(floor(p / 2.0))) * (1.0 - 0.18 * smoothstep(0.35, 0.75, length(vUv - 0.5)));
        vec3 inkC = mix(uInk, uRed, warm * 0.8);
        gl_FragColor = vec4(mix(paper, inkC, clamp(ink, 0.0, 1.0) * 0.92), 1.0);
      }`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const post = new Scene();
  post.add(quad);
  const ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    render(scene: Scene, camera: PerspectiveCamera) {
      mat.uniforms.uNear.value = camera.near;
      mat.uniforms.uFar.value = camera.far;
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(post, ortho);
    },
  };
}
