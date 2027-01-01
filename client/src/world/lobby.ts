import { createPlayerState, damp, lerp } from '@reincarnate/shared';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshLambertMaterial, NoColorSpace,
  PerspectiveCamera, PlaneGeometry, Points, Scene, ShaderMaterial, TextureLoader, Vector2, type WebGLRenderer,
} from 'three';
import type { Character } from './character';
import { buildRock } from './shapes';
import { G, SURFACE_GLSL, patchMaterial } from './uniforms';

const STILL = createPlayerState(0, 0, { heightAt: () => 0, waterLevel: -100 });
const IMAGE_ASPECT = 1344 / 750;

/** Character selection: a living painting of the valley with the hero standing in front. */
export class Lobby {
  /** Pointer position in -1..1, drives the parallax. */
  readonly pointer = new Vector2();
  /** Extra turn applied by dragging, in radians. */
  spin = 0;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 40);
  private readonly look = new Vector2();
  private readonly backdrop: ShaderMaterial;
  private hero: Character | null = null;
  private yaw = 0;
  private aspect = 1;
  private time = 0;

  constructor() {
    const image = new TextureLoader().load(`${import.meta.env.BASE_URL}lobby/valley.webp`);
    image.colorSpace = NoColorSpace;
    this.backdrop = backdrop(image);
    const back = new Mesh(new PlaneGeometry(2, 2), this.backdrop);
    back.frustumCulled = false;
    back.renderOrder = -10;

    this.scene.fog = new Fog(0xffffff);
    // Matches the painting: warm sun from the upper left, blue valley light, a bright rim from behind.
    const key = new DirectionalLight('#ffdfb4', 3.1);
    key.position.set(-3.2, 4.2, 3.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 2.4, bottom: -1, near: 1, far: 12 });
    const rim = new DirectionalLight('#cfe6ff', 2.6);
    rim.position.set(2.6, 2.6, -3.4);
    const rock = new Mesh(buildRock(3), stone());
    rock.scale.set(1.45, 0.42, 1.25);
    rock.position.y = -0.37;
    rock.rotation.y = 0.9;
    rock.receiveShadow = true;
    this.scene.add(back, key, rim, new HemisphereLight('#b9d4e6', '#4b5a38', 1.75), rock, motes());
  }

  show(hero: Character): void {
    if (this.hero) this.scene.remove(this.hero.root);
    this.hero = hero;
    this.scene.add(hero.root);
    // The newcomer turns to face the viewer.
    this.yaw = -1.5;
    this.spin = 0;
  }

  /** Lets go of the hero, so the world can take over. */
  release(): void {
    if (this.hero) this.scene.remove(this.hero.root);
    this.hero = null;
  }

  resize(width: number, height: number): void {
    this.aspect = width / height;
    this.camera.aspect = this.aspect;
    const u = this.backdrop.uniforms.uCover!.value as Vector2;
    // Same as CSS background-size: cover, with a small margin for parallax.
    if (this.aspect > IMAGE_ASPECT) u.set(1, IMAGE_ASPECT / this.aspect);
    else u.set(this.aspect / IMAGE_ASPECT, 1);
    u.multiplyScalar(0.955);
    // Portrait screens keep the lower part free for the panel.
    if (this.aspect < 1) this.camera.setViewOffset(width, height, 0, height * 0.13, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** The camera that looks at the hero, for finding out where they are touched. */
  get view(): PerspectiveCamera { return this.camera; }
  get stage(): Scene { return this.scene; }

  /** Poses the hero; `own` is their time, which stands still for a moment in some moves. */
  pose(dt: number, own: number): void {
    this.time += dt;
    this.look.lerp(this.pointer, damp(3, dt));
    this.yaw = lerp(this.yaw, 0, damp(3.2, dt));
    this.backdrop.uniforms.uTime!.value = this.time;
    (this.backdrop.uniforms.uLook!.value as Vector2).copy(this.look);
    this.hero?.update(STILL, 0, 0, 0, this.yaw + this.spin + 0.12, own, false);
    const far = this.aspect < 1 ? 6.7 : 5.1;
    this.camera.position.set(this.look.x * 0.22, 1.02 + this.look.y * 0.1, far);
    this.camera.lookAt(0, 0.86, 0);
    this.camera.updateMatrixWorld();
  }

  render(renderer: WebGLRenderer): void {
    renderer.render(this.scene, this.camera);
  }
}

function backdrop(image: unknown): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { map: { value: image }, uNoise: G.uNoise, uTime: { value: 0 }, uLook: { value: new Vector2() }, uCover: { value: new Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map, uNoise;
      uniform float uTime;
      uniform vec2 uLook, uCover;
      varying vec2 vUv;
      // Rough distance map of the painting: 0 far cliffs, 1 the rocks at the viewer's feet. y runs down.
      float depth(vec2 p) {
        float ground = smoothstep(0.5, 1.02, p.y);
        float left = smoothstep(0.3, 0.02, p.x) * smoothstep(0.02, 0.5, p.y + 0.35);
        float right = smoothstep(0.74, 1.0, p.x) * smoothstep(0.1, 0.7, p.y);
        return clamp(max(ground, max(left * 0.75, right * 0.6)), 0.0, 1.0);
      }
      float blob(vec2 p, vec2 c, vec2 r) { return smoothstep(1.0, 0.45, length((p - c) / r)); }
      void main() {
        vec2 p = (vUv - 0.5) * uCover + 0.5;
        p.y = 1.0 - p.y;
        vec2 drift = uLook * vec2(1.0, -0.6) + vec2(sin(uTime * 0.11), cos(uTime * 0.09)) * 0.25;
        p += drift * (depth(p) - 0.25) * 0.018;

        // Pond: slow ripples.
        float pond = max(blob(p, vec2(0.56, 0.76), vec2(0.27, 0.13)), blob(p, vec2(0.62, 0.92), vec2(0.2, 0.12)));
        vec2 r = texture2D(uNoise, vec2(p.x * 1.7, p.y * 5.0) + uTime * vec2(0.008, 0.02)).ba - 0.502;
        vec2 q = p + r * vec2(0.006, 0.009) * pond;
        // Trees breathe a little in the wind.
        float crown = max(blob(p, vec2(0.08, 0.17), vec2(0.17, 0.2)), blob(p, vec2(0.95, 0.4), vec2(0.13, 0.2)));
        q.x += sin(uTime * 0.9 + p.y * 14.0 + p.x * 9.0) * 0.0012 * crown;
        vec3 c = texture2D(map, vec2(q.x, 1.0 - q.y)).rgb;

        // Falling water: only the pale strands move.
        float falls = max(max(blob(p, vec2(0.075, 0.56), vec2(0.075, 0.2)), blob(p, vec2(0.155, 0.55), vec2(0.035, 0.12))), blob(p, vec2(0.2, 0.71), vec2(0.06, 0.13)));
        float pale = smoothstep(0.3, 0.75, min(c.r, c.b));
        float run = texture2D(uNoise, vec2(p.x * 7.0, p.y * 1.1 - uTime * 0.19)).r;
        c += (run - 0.48) * 0.75 * pale * falls;
        c += r.x * pond * 0.35 * smoothstep(0.25, 0.8, c.b);

        // Mist rolling along the foot of the cliffs.
        vec2 m = vec2(p.x * 0.55 - uTime * 0.0045, p.y * 1.5);
        float fog = texture2D(uNoise, m).r * 0.6 + texture2D(uNoise, m * 2.1 + uTime * vec2(-0.004, 0.0)).g * 0.4;
        float band = smoothstep(0.24, 0.4, p.y) * smoothstep(0.64, 0.46, p.y);
        c = mix(c, vec3(0.83, 0.87, 0.88), smoothstep(0.42, 0.78, fog) * band * 0.62);

        // Sunlight fanning in from the upper left.
        vec2 s = p - vec2(0.12, -0.12);
        float ray = texture2D(uNoise, vec2(atan(s.y, s.x) * 0.75, uTime * 0.004)).r;
        c += vec3(1.0, 0.84, 0.6) * smoothstep(0.45, 0.75, ray) * smoothstep(1.05, 0.1, length(s)) * 0.17;

        vec2 v = vUv - 0.5;
        c *= 1.0 - smoothstep(0.3, 0.85, length(v * vec2(1.0, 1.1))) * 0.6;
        gl_FragColor = vec4(c * 0.94, 1.0);
      }`,
  });
}

function stone(): MeshLambertMaterial {
  return patchMaterial(new MeshLambertMaterial(), {
    key: 'lobby-stone',
    fragmentPars: SURFACE_GLSL,
    bumpy: true,
    color: /* glsl */ `
      vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
      float tone = triTex(uCliff, vWorld * 0.55, wn, 1.0, 1.0) * mix(1.0, triTex(uPebbles, vWorld * 1.3, wn, 0.3, 0.5), 0.3);
      vec3 rock = vec3(0.24, 0.225, 0.2) * tone;
      float moss = smoothstep(0.55, 0.95, length(vWorld.xz) * 0.85 + (tone - 1.0) * 0.3) * smoothstep(0.1, 0.5, wn.y);
      gBump *= 1.0 - moss * 0.7;
      float soft = triTex(uMoss, vWorld * 0.9, wn, moss, 0.9);
      diffuseColor.rgb = mix(rock, vec3(0.06, 0.1, 0.018) * (0.35 + soft * 0.75), moss);`,
  });
}

/** Drifting motes of light. */
function motes(): Points {
  const n = 46;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) pos.set([(Math.random() - 0.5) * 5, Math.random() * 3 - 0.3, Math.random() * 3 - 1.2], i);
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(pos, 3));
  const m = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uTime: G.uTime, uTint: { value: new Color('#ffdf9e') } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * 0.05 * (0.5 + fract(p.x * 7.3)) + 0.3, 3.0) - 0.3;
        p.x += sin(uTime * 0.3 + position.z * 9.0) * 0.16;
        vA = (0.4 + 0.6 * sin(uTime * 0.8 + position.x * 20.0)) * smoothstep(-0.3, 0.2, p.y) * smoothstep(2.7, 2.0, p.y);
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        gl_PointSize = 26.0 / -v.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying float vA;
      void main() { gl_FragColor = vec4(uTint, pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 2.4) * max(vA, 0.0) * 0.6); }`,
  }));
  m.frustumCulled = false;
  return m;
}
