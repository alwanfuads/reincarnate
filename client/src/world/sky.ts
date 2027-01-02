import { clamp, damp, hourAt, lerp, smoothstep, weatherAt } from '@reincarnate/shared';
import {
  BackSide, BufferAttribute, Color, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, ShaderMaterial, SphereGeometry, Vector3, AdditiveBlending, DoubleSide,
} from 'three';
import { PMREMGenerator, Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import type { QualityPreset } from '../core/quality';
import { G, setSkyLight } from './uniforms';

export type TimeMode = 'auto' | 'morning' | 'noon' | 'dusk' | 'night';
export type WeatherMode = 'auto' | 'clear' | 'cloudy' | 'rain';
const FIXED_TIME: Record<Exclude<TimeMode, 'auto'>, number> = { morning: 0.3, noon: 0.46, dusk: 0.735, night: 0.95 };

/** Colour keys by sun height (sine of elevation). */
const KEYS = [
  { h: -0.22, zenith: '#070d1c', fog: '#17243a', glow: '#000000', sky: 1.75 },
  { h: -0.04, zenith: '#25315a', fog: '#7a5b66', glow: '#b04a1c', sky: 1 },
  { h: 0.09, zenith: '#4a6f9f', fog: '#cf9d8c', glow: '#ff8a38', sky: 1.35 },
  { h: 0.3, zenith: '#2a66a8', fog: '#9dbccb', glow: '#ffb766', sky: 1.9 },
  { h: 0.7, zenith: '#215fae', fog: '#9fc3dc', glow: '#6a5a40', sky: 1.8 },
].map((k) => ({ h: k.h, zenith: new Color(k.zenith), fog: new Color(k.fog), glow: new Color(k.glow), sky: k.sky }));

/** Sun, moon, colours, clouds, rain and light shafts, all driven by one clock. */
/** Share of sunlight left in full shade: stands for light bounced off ground and haze. */
const SHADE = 0.34;
const LAMPLIGHT = new Color('#ffdcb0').multiplyScalar(0.85);
const FALLOFF = 0.018;
const EMBER = new Color('#c8452f');
const SMOKE = new Color('#641d38');
const FROST = new Color('#1d5a70');

export class Sky {
  readonly group = new Group();
  time = hourAt(Date.now() / 1000);
  /** Anything but 'auto' is for tests: in the game nobody chooses hour or weather. */
  timeMode: TimeMode = 'auto';
  weatherMode: WeatherMode = 'auto';
  private cloud = 0.3;
  private rain = 0;
  /** Seconds the server's clock is ahead of this device's. */
  private ahead = 0;
  private get clock(): number { return Date.now() / 1000 + this.ahead; }
  private readonly sun = new DirectionalLight();
  indoors = false;
  private readonly hemi = new HemisphereLight('#ffffff', '#5a5a3c');
  private readonly dome: Mesh;
  private readonly rainMesh: Mesh<InstancedBufferGeometry>;
  private readonly shafts: Mesh<InstancedBufferGeometry>;
  private readonly rainAmount = { value: 0 };
  private readonly shaftAmount = { value: 0 };
  private readonly lightDir = new Vector3(0, 1, 0);
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly center = new Vector3();
  private readonly grey = new Color();
  private extent = 40;
  private texel = 0.05;
  private density = 0.0011;
  private rainDrops = 0;
  private shaftsOn = false;

  constructor() {
    G.uShade.value = SHADE;
    this.dome = createDome();
    this.rainMesh = createRain(this.rainAmount);
    this.shafts = createShafts(this.shaftAmount);
    this.group.add(this.dome, this.rainMesh, this.shafts, this.sun, this.sun.target, this.hemi);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.intensity = 1 - SHADE;
    this.sun.shadow.normalBias = 0.05;
  }

  applyQuality(q: QualityPreset): void {
    const s = this.sun.shadow;
    this.sun.castShadow = q.shadowSize > 0;
    if (q.shadowSize > 0 && s.mapSize.x !== q.shadowSize) {
      s.mapSize.set(q.shadowSize, q.shadowSize);
      s.map?.dispose();
      s.map = null;
    }
    s.radius = q.shadowSoftness;
    this.extent = q.shadowExtent;
    G.uBakedAt.value.w = q.shadowSize > 0 ? q.shadowExtent : 0.01;
    const c = s.camera;
    c.left = c.bottom = -this.extent;
    c.right = c.top = this.extent;
    c.near = 1;
    c.far = 240;
    c.updateProjectionMatrix();
    this.texel = (this.extent * 2) / (q.shadowSize || 1024);
    // Shorter view distances need thicker air to hide the edge of the world.
    this.density = 1.9 / q.viewDistance;
    this.dome.scale.setScalar(q.viewDistance * 0.92);
    this.rainDrops = q.rainDrops;
    this.shaftsOn = q.lightShafts;
  }

  private pmrem: PMREMGenerator | null = null;
  private baked: WebGLRenderTarget | null = null;
  private readonly bakedAt = { h: 9, cloud: 9 };
  private readonly probe = new Scene();

  /** Lets physically based materials mirror this sky, or stops it when null. */
  lightFrom(renderer: WebGLRenderer | null): void {
    if ((renderer !== null) === (this.pmrem !== null)) return;
    this.pmrem?.dispose();
    this.baked?.dispose();
    this.pmrem = this.baked = null;
    this.bakedAt.h = 9;
    if (renderer) {
      this.pmrem = new PMREMGenerator(renderer);
      if (this.probe.children.length === 0) this.probe.add(new Mesh(this.dome.geometry, this.dome.material), createGroundGlow());
    } else setSkyLight(null);
  }

  /** Renders the sky into a prefiltered HDR map, only when hour or weather have visibly moved on. */
  private bake(): void {
    if (!this.pmrem) return;
    const h = G.uSunDir.value.y;
    if (Math.abs(h - this.bakedAt.h) < 0.035 && Math.abs(this.cloud - this.bakedAt.cloud) < 0.12) return;
    this.bakedAt.h = h;
    this.bakedAt.cloud = this.cloud;
    // The sun is a light of its own; inside the map it would only cause sparkles.
    const sun = G.uSunColor.value.clone();
    G.uSunColor.value.multiplyScalar(0.25);
    const next = this.pmrem.fromScene(this.probe, 0.02, 0.1, 10, { size: 128 });
    G.uSunColor.value.copy(sun);
    setSkyLight(next.texture);
    this.baked?.dispose();
    this.baked = next;
  }

  /** Follows the server's clock: large differences at once, small ones unnoticed. */
  sync(clock: number): void {
    const diff = clock - this.clock;
    if (Math.abs(diff) > 5) {
      this.ahead += diff;
      this.settle();
    } else this.ahead += diff * 0.1;
  }

  /** Clear, clouded or wet, for the sign beside the hour. */
  get weather(): 'clear' | 'cloudy' | 'rain' { return this.rain > 0.3 ? 'rain' : this.cloud > 0.5 ? 'cloudy' : 'clear'; }

  /** Skips weather blending, for menu choices and teleports. */
  settle(): void {
    this.cloud = this.targetCloud();
    this.rain = this.targetRain();
  }

  /** 0..1: how deep in the demon land the player is; smoke hangs over it, lit from below. */
  gloom = 0;
  /** 0..1: how deep in the land of ice. Aurora stands over it at night, and it snows there instead of raining. */
  frost = 0;
  private readonly ember = new Color();
  /** Metres the eye is under water, or less than 0 above it. */
  sunk = -1;
  /** 1 at the border of the world, which ends in mist. */
  edge = 0;

  update(dt: number, player: Vector3, cam: Vector3): void {
    if (this.timeMode === 'auto') this.time = hourAt(this.clock);
    else {
      // Glide the short way round to the chosen hour.
      const diff = ((FIXED_TIME[this.timeMode] - this.time + 1.5) % 1) - 0.5;
      this.time = (this.time + diff * damp(2.5, dt) + 1) % 1;
    }
    // Smoke and cloud never leave the land of demons, and cold keeps the sky of the ice fairly clear.
    const cover = Math.max(this.targetCloud(), this.gloom * 0.5) * (1 - this.frost * 0.3);
    this.cloud = lerp(this.cloud, cover, damp(0.35, dt));
    this.rain = lerp(this.rain, this.targetRain(), damp(0.3, dt));

    const a = (this.time - 0.25) * Math.PI * 2;
    const sunDir = G.uSunDir.value.set(-Math.cos(a), Math.sin(a), -0.34).normalize();
    const h = sunDir.y;
    let i = 0;
    while (i < KEYS.length - 2 && h > KEYS[i + 1]!.h) i++;
    const k0 = KEYS[i]!;
    const k1 = KEYS[i + 1]!;
    const t = clamp((h - k0.h) / (k1.h - k0.h), 0, 1);
    const over = smoothstep(0.45, 1, this.cloud);
    G.uZenith.value.lerpColors(k0.zenith, k1.zenith, t);
    G.uFogColor.value.lerpColors(k0.fog, k1.fog, t);
    G.uGlow.value.lerpColors(k0.glow, k1.glow, t).multiplyScalar((1 - over) * 1.05);
    const day = smoothstep(-0.12, 0.3, h);
    this.grey.setRGB(0.42, 0.46, 0.5).multiplyScalar(0.04 + day * 0.8);
    G.uZenith.value.lerp(this.grey, over * 0.8);
    G.uFogColor.value.lerp(this.grey, over * 0.65);
    if (this.gloom > 0) {
      G.uFogColor.value.lerp(this.ember.copy(EMBER).multiplyScalar(0.3 + day * 0.7), this.gloom * 0.78);
      G.uZenith.value.lerp(this.ember.copy(SMOKE).multiplyScalar(0.25 + day * 0.75), this.gloom * 0.9);
    }
    // Polar nights glow green and blue.
    const dark = (1 - smoothstep(0.02, 0.45, day)) * (1 - over * 0.75);
    G.uRealm.value.set(this.gloom, this.frost * dark);
    if (this.frost > 0) {
      G.uFogColor.value.lerp(this.ember.copy(FROST).multiplyScalar(0.6), this.frost * dark * 0.55);
      G.uZenith.value.lerp(this.ember.copy(FROST).multiplyScalar(0.3), this.frost * dark * 0.5);
    }
    G.uDay.value = day * (1 - over * 0.45);
    G.uTime.value += dt;
    G.uCloud.value = this.cloud;
    G.uWet.value = this.rain;
    G.uWind.value = 0.75 + this.cloud * 0.5 + this.rain * 0.8;
    G.uFogP.value.y = this.sunk > 0 ? 0 : FALLOFF;
    G.uFogP.value.x = this.density * (1 + this.edge * 7 + over * 0.5 + this.rain * 1.1 + smoothstep(0.35, 0.02, Math.abs(h)) * 0.35);
    G.uPlayer.value.copy(player);
    G.uFoot.value.copy(player);

    // Sun and moon share one light and trade places while both are dark.
    const isSun = h > -0.03;
    const strength = isSun
      ? smoothstep(-0.03, 0.22, h) * 4.3 * (1 - over * 0.82)
      : smoothstep(-0.03, -0.2, h) * 0.95 * (1 - over * 0.7);
    this.lightDir.copy(sunDir).multiplyScalar(isSun ? 1 : -1);
    // Grazing light would stretch shadows to infinity.
    this.lightDir.y = Math.max(this.lightDir.y, 0.2);
    this.lightDir.normalize();
    G.uLightDir.value.copy(this.lightDir);
    if (isSun) this.sun.color.setRGB(1, lerp(0.5, 0.93, smoothstep(0, 0.4, h)), lerp(0.24, 0.82, smoothstep(0, 0.45, h)));
    else this.sun.color.setRGB(0.55, 0.68, 1);
    this.sun.intensity = strength;
    G.uSunColor.value.copy(this.sun.color).multiplyScalar(isSun ? strength : 0);
    this.hemi.intensity = lerp(k0.sky, k1.sky, t) * 1.18 * (1 - over * 0.15);
    this.hemi.color.copy(G.uZenith.value).lerp(G.uFogColor.value, 0.8);
    // Keep hue from the sky but normalise brightness, so intensity stays predictable.
    this.hemi.color.multiplyScalar(0.85 / Math.max(this.hemi.color.r, this.hemi.color.g, this.hemi.color.b, 0.01));
    if (this.indoors) {
      // Lamps and bright walls: softer and warmer than outside, and never dark.
      this.hemi.intensity = Math.max(1.5, this.hemi.intensity * 1.15);
      this.hemi.color.lerp(LAMPLIGHT, 0.55);
      this.hemi.groundColor.set('#a08c72');
    } else this.hemi.groundColor.set('#5a5a3c');

    if (this.sunk > 0) {
      // Water swallows the light with depth, red first, and hides all that is far.
      const left = Math.exp(-this.sunk * 0.045);
      G.uFogColor.value.setRGB(0.008 + 0.022 * left, 0.06 + 0.17 * left, 0.14 + 0.24 * left).multiplyScalar(0.06 + day * 0.94);
      G.uZenith.value.copy(G.uFogColor.value).multiplyScalar(1.5);
      G.uGlow.value.setRGB(0.05, 0.14, 0.13).multiplyScalar(left * day);
      G.uFogP.value.x = 0.024;
      this.sun.color.setRGB(0.34 + 0.4 * left, 0.86, 0.92);
      this.sun.intensity = strength * (0.25 + 0.6 * left);
      this.hemi.color.setRGB(0.42, 0.78, 0.95);
      this.hemi.groundColor.set('#3c5a58');
    }

    this.bake();
    this.placeShadow(player);
    this.dome.position.copy(cam);

    this.rainAmount.value = this.rain;
    uSnow.value = this.frost > 0.5 ? 1 : 0;
    this.rainMesh.geometry.instanceCount = Math.round(this.rainDrops * this.rain);
    this.rainMesh.visible = this.rain > 0.03 && this.sunk <= 0;
    const low = smoothstep(0.03, 0.15, h) * smoothstep(0.62, 0.3, h) * (1 - smoothstep(0.35, 0.7, this.cloud));
    this.shaftAmount.value = low;
    this.shafts.visible = this.shaftsOn && low > 0.02 && this.sunk <= 0;
  }

  private targetCloud(): number {
    if (this.weatherMode === 'clear') return 0.22;
    if (this.weatherMode === 'cloudy') return 0.75;
    if (this.weatherMode === 'rain') return 1;
    return weatherAt(this.clock).cloud;
  }

  private targetRain(): number {
    if (this.weatherMode === 'auto') return weatherAt(this.clock).rain;
    return this.weatherMode === 'rain' ? 1 : 0;
  }

  private placeShadow(player: Vector3): void {
    this.right.set(0, 1, 0).cross(this.lightDir).normalize();
    this.up.crossVectors(this.lightDir, this.right);
    const c = this.center.copy(player);
    // Whole-texel movement stops shadow edges from crawling as the player walks.
    const a = c.dot(this.right);
    const b = c.dot(this.up);
    c.addScaledVector(this.right, Math.round(a / this.texel) * this.texel - a);
    c.addScaledVector(this.up, Math.round(b / this.texel) * this.texel - b);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(this.lightDir, 120);
  }
}

/** Dim ground that fills the lower half of the baked sky. */
function createGroundGlow(): Mesh {
  const m = new Mesh(new SphereGeometry(0.9, 24, 8, 0, Math.PI * 2, Math.PI * 0.53, Math.PI * 0.47), new ShaderMaterial({
    side: BackSide, uniforms: { uDay: G.uDay, uFogColor: G.uFogColor },
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uFogColor; uniform float uDay; void main() { gl_FragColor = vec4(vec3(0.07, 0.075, 0.04) * uDay + uFogColor * 0.06, 1.0); }',
  }));
  m.renderOrder = 2;
  return m;
}

function createDome(): Mesh {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor, uZenith, uGlow, uSunDir, uSunColor;
      uniform vec2 uFogP;
      uniform sampler2D uNoise;
      uniform float uTime, uCloud, uDay;
      uniform vec2 uRealm;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float s = max(dot(d, uSunDir), 0.0);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uFogColor, uZenith, pow(up, 0.55));
        col += uGlow * pow(s, 6.0);

        float night = 1.0 - smoothstep(0.0, 0.35, uDay);
        if (night > 0.0 && d.y > 0.0) {
          vec2 q = d.xz / (d.y + 0.35) * 90.0;
          vec2 id = floor(q);
          float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5);
          float dotSize = length(fract(q) - 0.5);
          col += night * step(0.965, h) * smoothstep(0.22 * h, 0.0, dotSize) * (0.5 + 0.5 * sin(uTime * 2.0 + h * 900.0)) * up * 1.6;
          float moon = max(dot(d, -uSunDir), 0.0);
          col += night * vec3(0.75, 0.82, 1.0) * (smoothstep(0.99935, 0.9995, moon) * 1.4 + pow(moon, 260.0) * 0.22);
        }
        col += uSunColor * (smoothstep(0.99965, 0.9998, s) * 9.0 + pow(s, 700.0) * 0.5 + pow(s, 24.0) * 0.05);

        // Curtains of light: each ray is the same ribbon seen at six heights.
        if (uRealm.y > 0.01 && d.y > 0.04) {
          vec3 veil = vec3(0.0);
          for (int i = 0; i < 7; i++) {
            float f = float(i) / 6.0;
            vec2 p = d.xz * (1.0 + f * 0.62) / (d.y + 0.16);
            float n = texture2D(uNoise, p * 0.03 + vec2(uTime * 0.0006, 1.7)).r;
            float ray = texture2D(uNoise, p * 0.31 + vec2(uTime * 0.002, 0.0)).g;
            float band = smoothstep(0.055, 0.0, abs(n - 0.5)) * (0.35 + 1.3 * ray * ray);
            veil += band * (1.0 - f * 0.8) * mix(vec3(0.06, 0.95, 0.62), vec3(0.2, 0.35, 0.95), f * f);
          }
          col += veil * uRealm.y * 0.24 * smoothstep(0.04, 0.24, d.y);
        }

        // Two cloud decks at different heights slide past each other.
        if (d.y > 0.015) {
          vec2 uv = d.xz / (d.y + 0.14);
          float n = texture2D(uNoise, uv * 0.085 + uTime * 0.0011).r * 0.62 + texture2D(uNoise, uv * 0.23 + uTime * 0.0019).g * 0.38;
          float hi = texture2D(uNoise, uv * vec2(0.05, 0.13) + uTime * 0.0005).g;
          float cover = mix(0.66, 0.2, uCloud);
          float a = smoothstep(cover, cover + 0.24, n);
          float thin = smoothstep(0.5, 0.85, hi) * 0.35;
          float lit = smoothstep(cover + 0.42, cover, n);
          vec3 base = uFogColor * 0.62 + uZenith * 0.1;
          vec3 bright = uFogColor * 0.75 + uSunColor * (0.16 + pow(s, 5.0) * 0.3) + 0.12 * uDay;
          vec3 cloud = mix(base, bright, lit * (1.0 - uCloud * 0.55));
          // Over the land of demons they burn from below.
          float fire = smoothstep(0.0, 1.0, lit) * (0.35 + 0.65 * smoothstep(0.75, 0.05, d.y));
          vec3 burnt = mix(vec3(0.16, 0.045, 0.085), vec3(1.1, 0.4, 0.15), fire) * (0.16 + 0.9 * uDay) + uSunColor * pow(s, 5.0) * 0.2;
          cloud = mix(cloud, burnt, uRealm.x * 0.82);
          col = mix(col, cloud, max(a, thin) * smoothstep(0.015, 0.2, d.y) * 0.92);
        }
        // Storms without rain walk along the horizon of that land: soft sheets of light, and now and then a thin bolt.
        if (uRealm.x > 0.4 && d.y > 0.0 && d.y < 0.5) {
          for (int i = 0; i < 2; i++) {
            float turn = uTime / (7.0 + float(i) * 4.0) + float(i) * 0.37;
            float n = floor(turn);
            float t = fract(turn) * (7.0 + float(i) * 4.0);
            float h = fract(sin(n * 12.9898 + float(i) * 7.3) * 43758.5);
            float light = smoothstep(0.0, 0.08, t) * exp(-t * 3.2);
            if (light < 0.01) continue;
            vec2 to = vec2(cos(h * 6.283), sin(h * 6.283));
            vec2 flat_ = normalize(d.xz);
            float off = atan(flat_.x * to.y - flat_.y * to.x, dot(flat_, to));
            col += vec3(0.55, 0.2, 0.5) * exp(-off * off * 14.0) * smoothstep(0.5, 0.05, d.y) * light * 0.7;
            float path = (texture2D(uNoise, vec2(h * 7.0, d.y * 0.9)).r - 0.5) * 0.22 + (texture2D(uNoise, vec2(h * 3.0, d.y * 4.0)).g - 0.5) * 0.06;
            float bolt = smoothstep(0.0045, 0.0005, abs(off - path)) + smoothstep(0.03, 0.0, abs(off - path)) * 0.2;
            col += vec3(1.0, 0.62, 0.85) * bolt * light * smoothstep(0.34, 0.24, d.y) * smoothstep(0.0, 0.04, d.y) * uRealm.x;
          }
        }
        // The same blue as the far water, for an eye under the surface.
        if (uFogP.y <= 0.0) col = uFogColor * mix(0.45, 1.5, smoothstep(-0.55, 0.75, d.y)) + uGlow * pow(s, 6.0);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new Mesh(new SphereGeometry(1, 32, 20), mat);
  dome.frustumCulled = false;
  // Drawn after opaque geometry: hidden sky pixels are never shaded.
  dome.renderOrder = 1;
  mat.transparent = true;
  return dome;
}

const MAX_DROPS = 3500;
/** 1 where flakes fall instead of drops. */
const uSnow = { value: 0 };

/** Streaks wrapped around the camera entirely in the vertex shader. */
function createRain(amount: { value: number }): Mesh<InstancedBufferGeometry> {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(MAX_DROPS * 3).map(() => Math.random());
  g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 3));
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { uTime: G.uTime, uDay: G.uDay, uAmount: amount, uSnow },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime, uSnow;
      varying float vA;
      void main() {
        vec3 box = vec3(34.0, 20.0, 34.0);
        vec3 p = aSeed * box;
        p.y -= uTime * (17.0 + aSeed.x * 6.0) * mix(1.0, 0.075, uSnow);
        p.x += uTime * mix(2.2, 0.7, uSnow) + uSnow * sin(uTime * 0.9 + aSeed.y * 40.0) * 0.7;
        p = mod(p - cameraPosition, box) - box * 0.5 + cameraPosition;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), p - cameraPosition));
        p += mix(side * position.x * 0.007 + vec3(0.06, -0.55, 0.0) * position.y, side * position.x * 0.022 + vec3(0.0, 0.044, 0.0) * position.y, uSnow);
        vA = mix(0.32, 0.9, uSnow) * smoothstep(17.0, 6.0, distance(p.xz, cameraPosition.xz));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDay, uAmount;
      varying float vA;
      void main() { gl_FragColor = vec4(vec3(0.75, 0.82, 0.88) * (0.15 + uDay), vA * uAmount); }`,
  });
  const m = new Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 4;
  return m;
}

/** Faked god rays: soft additive ribbons along the sun direction. */
function createShafts(amount: { value: number }): Mesh<InstancedBufferGeometry> {
  const n = 12;
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(n * 3).map((_, i) => ((i * 0.61803 + (i % 3) * 0.27) % 1));
  g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 3).setUsage(DynamicDrawUsage));
  g.instanceCount = n;
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { uSunDir: G.uSunDir, uSunColor: G.uSunColor, uTime: G.uTime, uPlayer: G.uPlayer, uAmount: amount },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform vec3 uSunDir, uPlayer;
      uniform float uTime;
      varying vec2 vQ;
      varying float vA;
      void main() {
        vec2 box = vec2(76.0);
        vec2 at = mod(aSeed.xy * box - cameraPosition.xz, box) - box * 0.5 + cameraPosition.xz;
        vec3 mid = vec3(at.x, uPlayer.y + 7.0, at.y);
        vec3 side = normalize(cross(uSunDir, mid - cameraPosition));
        vec3 p = mid + side * position.x * (1.0 + aSeed.z * 1.8) + uSunDir * position.y * 20.0;
        vec3 v = mid - cameraPosition;
        float d = length(v.xz);
        // Only visible when looking roughly into the light, fading in and out at the box edge.
        vA = smoothstep(8.0, 18.0, d) * smoothstep(38.0, 28.0, d) * pow(max(dot(normalize(v), uSunDir), 0.0), 2.0);
        vA *= 0.55 + 0.45 * sin(uTime * 0.25 + aSeed.x * 40.0);
        vQ = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunColor;
      uniform float uAmount;
      varying vec2 vQ;
      varying float vA;
      void main() {
        float edge = pow(1.0 - vQ.x * vQ.x, 2.0) * smoothstep(1.0, 0.2, abs(vQ.y));
        gl_FragColor = vec4(uSunColor * 0.035, edge * vA * uAmount);
      }`,
  });
  const m = new Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 3;
  return m;
}
