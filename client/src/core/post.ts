import {
  DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NoBlending, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2,
  UnsignedIntType, Vector3, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { WATER_Y } from '@reincarnate/shared';
import { G } from '../world/uniforms';

const VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const LEVELS = 4;
/** Distance and position of a pixel, in view space with z pointing away. `lens`: half extents at distance one, near, far. */
const DEPTH_GLSL = /* glsl */ `
  uniform highp sampler2D depth; uniform vec2 texel; uniform vec4 lens; varying vec2 vUv;
  float viewZ(vec2 uv) { float d = texture2D(depth, uv).r; return lens.z * lens.w / (lens.w - d * (lens.w - lens.z)); }
  vec3 at(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * lens.xy * z, -z); }
  // Position of the texel that was really read; half-size passes look exactly between texels.
  vec3 at(vec2 uv) { vec2 s = vec2(textureSize(depth, 0)); uv = (floor(uv * s + 0.01) + 0.5) / s; return at(uv, viewZ(uv)); }`;

/** Bloom, light shafts, colour grading and vignette in a few small passes. */
export class Post {
  /** Multisampling of the main image; 0 bypasses this class entirely. */
  samples = 4;
  /** Ambient occlusion from the depth of the image. */
  occlusion = false;
  private readonly shade: WebGLRenderTarget[] = [];
  private scenery: WebGLRenderTarget | null = null;
  private readonly chain: WebGLRenderTarget[] = [];
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly stage = new Scene();
  private readonly lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new Vector2();
  private readonly sun = new Vector3();
  private readonly down = pass(/* glsl */ `
    uniform sampler2D map; uniform vec2 texel; uniform float first; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(map, vUv + texel).rgb + texture2D(map, vUv - texel).rgb
        + texture2D(map, vUv + vec2(texel.x, -texel.y)).rgb + texture2D(map, vUv - vec2(texel.x, -texel.y)).rgb;
      c = min(c * 0.25, vec3(24.0));
      if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.75, 1.9, l); }
      gl_FragColor = vec4(c, 1.0);
    }`, { map: { value: null }, texel: { value: new Vector2() }, first: { value: 0 } });
  private readonly up = pass(/* glsl */ `
    uniform sampler2D map, base; uniform vec2 texel; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(map, vUv).rgb * 2.0;
      c += texture2D(map, vUv + texel).rgb + texture2D(map, vUv - texel).rgb + texture2D(map, vUv + vec2(texel.x, -texel.y)).rgb + texture2D(map, vUv - vec2(texel.x, -texel.y)).rgb;
      gl_FragColor = vec4(c / 6.0 * 0.8 + texture2D(base, vUv).rgb, 1.0);
    }`, { map: { value: null }, base: { value: null }, texel: { value: new Vector2() } });
  private readonly crease = pass(/* glsl */ `
    ${DEPTH_GLSL}
    void main() {
      float z = viewZ(vUv);
      if (z > 75.0) { gl_FragColor = vec4(1.0); return; }
      vec3 p = at(vUv);
      // The smaller step on each axis stays on the same surface.
      vec3 r = at(vUv + vec2(texel.x, 0.0)) - p, l = p - at(vUv - vec2(texel.x, 0.0));
      vec3 u = at(vUv + vec2(0.0, texel.y)) - p, d = p - at(vUv - vec2(0.0, texel.y));
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
      float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283;
      const float REACH = 0.65;
      // Flat ground seen at a low angle must not shade itself.
      float slack = 0.012 + z * 0.0016 / max(0.12, abs(dot(normalize(p), n)));
      float size = min(REACH / (z * lens.y * 2.0), 0.16);
      float sum = 0.0;
      for (int i = 0; i < 11; i++) {
        float k = (float(i) + 0.5) / 11.0;
        float a = turn + float(i) * 2.39996;
        vec2 uv = vUv + vec2(cos(a) * lens.y / lens.x, sin(a)) * size * sqrt(k) * k;
        vec3 v = at(uv) - p;
        float dd = dot(v, v);
        sum += max(0.0, dot(v, n) - slack) / (dd + 0.02) * max(0.0, 1.0 - dd / (REACH * REACH));
      }
      float ao = pow(clamp(1.0 - sum * 0.3, 0.0, 1.0), 1.3);
      gl_FragColor = vec4(mix(ao, 1.0, smoothstep(30.0, 75.0, z)));
    }`, { depth: { value: null }, texel: { value: new Vector2() }, lens: { value: new Vector4() } });
  private readonly soften = pass(/* glsl */ `
    ${DEPTH_GLSL}
    uniform sampler2D map;
    void main() {
      float z = viewZ(vUv), sum = 0.0, all = 0.0;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
        vec2 uv = vUv + (vec2(x, y) + 0.5) * texel;
        float w = max(0.001, 1.0 - abs(viewZ(uv) - z) / (0.05 * z + 0.1));
        sum += texture2D(map, uv).r * w;
        all += w;
      }
      gl_FragColor = vec4(sum / all);
    }`, { depth: { value: null }, map: { value: null }, texel: { value: new Vector2() }, lens: { value: new Vector4() } });
  private readonly finish = pass(/* glsl */ `
    uniform sampler2D map, glow, crease; uniform vec3 sun; uniform float aspect, time, creased; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(map, vUv).rgb;
      if (creased > 0.5) {
        // Sunlit surfaces get most of their light straight from the sun, which creases do not block.
        float open = texture2D(crease, vUv).r;
        c *= mix(open, 1.0, smoothstep(0.25, 1.1, max(c.r, c.g)) * 0.75);
      }
      c += texture2D(glow, vUv).rgb * 0.16;
      // Shafts: the glow smeared away from the sun, only while it is in or near the frame.
      if (sun.z > 0.0) {
        vec2 dir = (sun.xy - vUv) * 0.085;
        vec2 at = vUv; vec3 s = vec3(0.0); float w = 1.0;
        for (int i = 0; i < 9; i++) { at += dir; s += texture2D(glow, clamp(at, 0.0, 1.0)).rgb * w; w *= 0.88; }
        c += s * 0.022 * sun.z;
      }
      // Split toning before the film curve: teal shade, amber light.
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c *= mix(vec3(0.86, 1.0, 1.1), vec3(1.07, 1.0, 0.91), smoothstep(0.02, 0.75, l));
      c = max(vec3(0.0), mix(vec3(l), c, 1.2));
      gl_FragColor = vec4(c * 1.24, 1.0);
      #include <tonemapping_fragment>
      vec3 t = gl_FragColor.rgb;
      t = mix(t, t * t * (3.0 - 2.0 * t), 0.38);
      vec2 q = (vUv - 0.5) * vec2(mix(1.0, aspect, 0.35), 1.0);
      t *= 1.0 - smoothstep(0.35, 1.05, length(q)) * 0.55;
      gl_FragColor.rgb = t;
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
    }`, { map: { value: null }, glow: { value: null }, crease: { value: null }, creased: { value: 0 }, sun: { value: new Vector3() }, aspect: { value: 1 }, time: { value: 0 } });

  constructor(private readonly renderer: WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    if (this.samples === 0) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    const main = this.targets();
    r.setRenderTarget(main);
    r.render(scene, camera);
    const auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    if (this.occlusion) this.occlude(main, camera);
    let from: Texture = main.texture;
    let w = main.width;
    let h = main.height;
    this.chain.forEach((t, i) => {
      const u = this.down.uniforms;
      u.map!.value = from;
      u.texel!.value.set((i ? 1 : 2) / w, (i ? 1 : 2) / h);
      u.first!.value = i ? 0 : 1;
      this.blit(this.down, t);
      from = t.texture;
      w = t.width;
      h = t.height;
    });
    // Upwards, each level is added into the next larger one's spare buffer.
    for (let i = LEVELS - 2; i >= 0; i--) {
      const u = this.up.uniforms;
      const small = i === LEVELS - 2 ? this.chain[i + 1]! : this.spare[i + 1]!;
      u.map!.value = small.texture;
      u.base!.value = this.chain[i]!.texture;
      u.texel!.value.set(1 / small.width, 1 / small.height);
      this.blit(this.up, this.spare[i]!);
    }
    const u = this.finish.uniforms;
    u.map!.value = main.texture;
    u.glow!.value = this.spare[0]!.texture;
    u.creased!.value = this.occlusion ? 1 : 0;
    u.crease!.value = this.shade[1]?.texture ?? null;
    u.aspect!.value = this.size.x / this.size.y;
    u.time!.value = (performance.now() / 50) % 97;
    const s = this.sun.copy(camera.position).addScaledVector(G.uSunDir.value, 500).project(camera);
    const off = Math.max(Math.abs(s.x), Math.abs(s.y));
    const strength = s.z < 1 && G.uSunDir.value.y > 0 ? Math.max(0, 1 - Math.max(0, off - 0.9) / 0.7) : 0;
    u.sun!.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, strength);
    this.blit(this.finish, null);
    r.shadowMap.autoUpdate = auto;
  }

  private occlude(main: WebGLRenderTarget, camera: PerspectiveCamera): void {
    const [raw, smooth] = this.shade as [WebGLRenderTarget, WebGLRenderTarget];
    const tan = camera.projectionMatrixInverse.elements;
    for (const m of [this.crease, this.soften]) {
      m.uniforms.depth!.value = main.depthTexture;
      m.uniforms.texel!.value.set(1 / raw.width, 1 / raw.height);
      // Half extents of the view at distance one, then the clip planes.
      m.uniforms.lens!.value.set(tan[0], tan[5], camera.near, camera.far);
    }
    this.blit(this.crease, raw);
    this.soften.uniforms.map!.value = raw.texture;
    this.blit(this.soften, smooth);
  }

  private readonly spare: WebGLRenderTarget[] = [];

  private blit(mat: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.lens);
  }

  private targets(): WebGLRenderTarget {
    const { x: w, y: h } = this.size;
    const old = this.scenery;
    if (old && old.width === w && old.height === h && old.samples === this.samples && (old.depthTexture !== null) === this.occlusion) return old;
    old?.depthTexture?.dispose();
    old?.dispose();
    for (const t of [...this.chain, ...this.spare, ...this.shade]) t.dispose();
    this.chain.length = this.spare.length = this.shade.length = 0;
    this.scenery = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: this.samples });
    if (this.occlusion) {
      this.scenery.depthTexture = new DepthTexture(w, h, UnsignedIntType);
      for (let i = 0; i < 2; i++) this.shade.push(new WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false }));
    }
    for (let i = 0; i < LEVELS; i++) {
      const make = () => new WebGLRenderTarget(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2)), {
        type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter,
      });
      this.chain.push(make());
      this.spare.push(make());
    }
    return this.scenery;
  }
}

function pass(fragmentShader: string, uniforms: ShaderMaterial['uniforms']): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
}

/** Planar reflection of everything above the water level. */
export class Mirror {
  /** Resolution relative to the main image; 0 falls back to reflecting only the sky colour. */
  scale = 0.5;
  /** Refresh every n-th frame. */
  interval = 1;
  private target: WebGLRenderTarget | null = null;
  private readonly camera = new PerspectiveCamera();
  private readonly size = new Vector2();
  private readonly plane = new Vector4();
  private readonly q = new Vector4();
  private readonly inverse = new Matrix4();
  private tick = 0;

  /** `hide` lists objects that should not be reflected. */
  update(renderer: WebGLRenderer, scene: Scene, main: PerspectiveCamera, nearWater: boolean, hide: readonly { visible: boolean }[]): void {
    renderer.getDrawingBufferSize(this.size);
    G.uScreen.value.copy(this.size);
    const on = this.scale > 0 && nearWater && main.position.y > WATER_Y + 0.05;
    G.uMirrorOn.value = on ? 0.94 : 0;
    if (!on || this.tick++ % this.interval !== 0) return;
    const w = Math.max(2, Math.round(this.size.x * this.scale));
    const h = Math.max(2, Math.round(this.size.y * this.scale));
    if (!this.target) this.target = new WebGLRenderTarget(w, h, { type: HalfFloatType });
    this.target.setSize(w, h);
    G.uMirror.value = null;

    const c = this.camera;
    c.position.set(main.position.x, 2 * WATER_Y - main.position.y, main.position.z);
    // Mirrored across the water: same heading, opposite pitch.
    c.rotation.setFromQuaternion(main.quaternion, 'YXZ');
    c.rotation.x *= -1;
    c.rotation.z *= -1;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(main.projectionMatrix);
    // Skewed near plane cuts away the pond bed, which would otherwise block the view.
    this.plane.set(0, 1, 0, -(WATER_Y - 0.03)).applyMatrix4(this.inverse.copy(c.matrixWorld).transpose());
    const e = c.projectionMatrix.elements;
    const p = this.plane;
    const q = this.q.set((Math.sign(p.x) + e[8]!) / e[0]!, (Math.sign(p.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    p.multiplyScalar(2 / p.dot(q));
    e[2] = p.x;
    e[6] = p.y;
    e[10] = p.z + 1;
    e[14] = p.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const shown = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    hide.forEach((o, i) => { o.visible = shown[i]!; });
    G.uMirror.value = this.target.texture;
  }
}
