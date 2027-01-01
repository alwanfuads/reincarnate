import { WATER_Y, type PlayerState } from '@reincarnate/shared';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Points, ShaderMaterial, Vector2 } from 'three';
import { FOG_GLSL, G } from './uniforms';

const RINGS = 28;
const DROPS = 160;

interface Ring { x: number; z: number; age: number; life: number; size: number; power: number; stretch: number; turn: number }
interface Drop { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number }

/** What moving water shows: rings that widen, foam behind a swimmer, and drops that fly and fall back. Two draw calls. */
export class Wake {
  readonly group = new Group();
  private readonly rings: Ring[] = [];
  private readonly drops: Drop[] = [];
  private readonly place = new InstancedBufferAttribute(new Float32Array(RINGS * 4), 4).setUsage(DynamicDrawUsage);
  private readonly look = new InstancedBufferAttribute(new Float32Array(RINGS * 4), 4).setUsage(DynamicDrawUsage);
  private readonly spots = new BufferAttribute(new Float32Array(DROPS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly looks = new BufferAttribute(new Float32Array(DROPS * 2), 2).setUsage(DynamicDrawUsage);
  private readonly ringMesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly dropMesh: Points<BufferGeometry, ShaderMaterial>;
  private since = 0;
  private wet = 0;
  /** Water runs off somebody who has just climbed out. */
  private dripping = 0;
  /** Fewer drops on weak devices. */
  plenty = 1;

  constructor() {
    const quad = new InstancedBufferGeometry();
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3));
    quad.setIndex([0, 2, 1, 0, 3, 2]);
    quad.setAttribute('aPlace', this.place);
    quad.setAttribute('aLook', this.look);
    quad.instanceCount = 0;
    const shared = { uNoise: G.uNoise, uDay: G.uDay, uSunColor: G.uSunColor, uFogColor: G.uFogColor, uGlow: G.uGlow, uSunDir: G.uSunDir, uFogP: G.uFogP, uTime: G.uTime };
    this.ringMesh = new Mesh(quad, new ShaderMaterial({
      uniforms: shared, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace; attribute vec4 aLook;
        varying vec2 vAt; varying vec3 vSee; varying vec2 vState; varying float vLong;
        void main() {
          vAt = position.xz;
          vState = aLook.xy;
          vLong = aLook.z;
          float c = cos(aLook.w), s = sin(aLook.w);
          vec2 p = vec2(position.x, position.z * aLook.z) * aPlace.w;
          vSee = vec3(aPlace.x + c * p.x + s * p.y, aPlace.y, aPlace.z - s * p.x + c * p.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(vSee, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt; varying vec3 vSee; varying vec2 vState; varying float vLong;
        uniform sampler2D uNoise; uniform float uDay, uTime; uniform vec3 uSunColor;
        ${FOG_GLSL}
        void main() {
          float d = length(vAt);
          if (d > 1.0) discard;
          float k = vState.x;
          float grain = texture2D(uNoise, vSee.xz * 0.55 + uTime * 0.01).g;
          float fine = texture2D(uNoise, vSee.xz * 1.9 - uTime * 0.02).r;
          d += (grain - 0.5) * 0.16;
          // A crest with a fainter one inside it, broken up like real foam as it gets old.
          float front = mix(0.5, 0.9, k);
          float crest = smoothstep(0.075, 0.0, abs(d - front)) + 0.4 * smoothstep(0.05, 0.0, abs(d - front * 0.66));
          // A swimmer leaves churned water, not circles.
          crest *= step(vLong, 1.01) * smoothstep(0.25 + k * 0.3, 0.7, grain * 0.5 + fine * 0.6);
          float froth = smoothstep(0.95, 0.1, d) * smoothstep(0.46 + k * 0.3, 0.82, grain * 0.5 + fine * 0.62) * step(1.01, vLong + vState.y * 0.6);
          float a = (crest * 0.42 + froth * 0.62) * vState.y * (1.0 - k) * (1.0 - k * 0.4);
          vec3 c = (vec3(0.5, 0.56, 0.57) + uSunColor * 0.11) * (0.1 + uDay * 0.9);
          vec4 air = atmosphere(vSee);
          gl_FragColor = vec4(mix(c, air.rgb, air.a), clamp(a, 0.0, 0.85));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.ringMesh.frustumCulled = false;
    this.ringMesh.renderOrder = 3;
    const points = new BufferGeometry();
    points.setAttribute('position', this.spots);
    points.setAttribute('aLook', this.looks);
    points.setDrawRange(0, 0);
    this.dropMesh = new Points(points, new ShaderMaterial({
      uniforms: { ...shared, uScreen: { value: new Vector2() } }, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec2 aLook; varying float vFade; uniform vec2 uScreen;
        void main() {
          vFade = aLook.y;
          vec4 v = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(aLook.x * projectionMatrix[1][1] * uScreen.y * 0.5 / -v.z, 1.5, 26.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vFade; uniform float uDay; uniform vec3 uSunColor;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float d = length(p);
          if (d > 1.0) discard;
          // A bead: bright at the upper left, clear in the middle.
          float gleam = smoothstep(0.5, 0.0, length(p + vec2(0.3, 0.35)));
          vec3 c = (vec3(0.45, 0.53, 0.56) + gleam * (0.35 + uSunColor * 0.16)) * (0.1 + uDay * 0.9);
          gl_FragColor = vec4(c, (0.28 + 0.4 * d * d + gleam * 0.5) * smoothstep(1.0, 0.75, d) * vFade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.dropMesh.frustumCulled = false;
    this.dropMesh.renderOrder = 4;
    this.group.add(this.ringMesh, this.dropMesh);
  }

  private ring(x: number, z: number, size: number, life: number, power: number, stretch = 1, turn = 0): void {
    if (this.rings.length >= RINGS) this.rings.shift();
    this.rings.push({ x, z, age: 0, life, size, power, stretch, turn });
  }

  private spray(x: number, z: number, n: number, up: number, out: number, spread = 0.25, vx = 0, vz = 0): void {
    for (let i = 0; i < n * this.plenty && this.drops.length < DROPS; i++) {
      const a = Math.random() * 6.283;
      const o = out * (0.3 + Math.random() * 0.9);
      this.drops.push({
        x: x + Math.cos(a) * spread, y: WATER_Y + 0.03, z: z + Math.sin(a) * spread, vx: Math.cos(a) * o + vx, vy: up * (0.35 + Math.random() * 0.8), vz: Math.sin(a) * o + vz,
        age: 0, life: 1.8, size: 0.014 + Math.random() ** 3 * 0.06,
      });
    }
  }

  /** Somebody breaks the surface at this speed. */
  plunge(x: number, z: number, speed: number): void {
    const k = Math.min(1, speed / 16);
    this.ring(x, z, 1.1 + k * 2.4, 1.4 + k, 0.75 + k * 0.25);
    this.ring(x, z, 0.6 + k * 1.3, 1 + k * 0.6, 1);
    // A crown that flies outwards, then the column that shoots up in the middle.
    this.spray(x, z, 26 + k * 50, 2.4 + k * 4.2, 1.1 + k * 1.7, 0.3);
    if (k > 0.35) this.spray(x, z, 30 * k, 4 + k * 5, 0.5, 0.08);
  }

  /** A foot or an arm goes through the water. */
  stroke(x: number, z: number, yaw: number, side: number, speed: number, deep: boolean): void {
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const reach = deep ? 0.42 : 0.14;
    const [px, pz] = [x + fx * (deep ? 0.45 : 0.1) + fz * side * reach, z + fz * (deep ? 0.45 : 0.1) - fx * side * reach];
    this.ring(px, pz, 0.45 + speed * 0.1, 1.1, 0.6);
    this.spray(px, pz, 4 + speed * 2, 0.9 + speed * 0.22, 0.35 + speed * 0.1, 0.1, fx * speed * 0.25, fz * speed * 0.25);
  }

  /** Drops that fall from wet clothes. */
  emerge(): void { this.dripping = 5; }

  update(dt: number, p: PlayerState, x: number, y: number, z: number, height: number): void {
    const speed = Math.hypot(p.vx, p.vz);
    const swims = p.mode === 'swim';
    const wades = p.mode === 'ground' && y < WATER_Y - 0.06;
    this.since += dt;
    if (swims && speed > 0.5 && this.since > 0.16) {
      // Foam trails behind and spreads to the sides.
      this.since = 0;
      const sway = (Math.random() - 0.5) * 0.35;
      this.ring(x - Math.sin(p.yaw) * 0.75 + Math.cos(p.yaw) * sway, z - Math.cos(p.yaw) * 0.75 - Math.sin(p.yaw) * sway, 0.42 + speed * 0.07, 1.3, 0.62, 1.5, p.yaw);
    } else if ((swims || wades) && this.since > (swims ? 1.1 : 0.9)) {
      // Breathing is enough to send out a faint ring.
      this.since = 0;
      this.ring(x, z, swims ? 0.9 : 0.5, 2, 0.28);
    }
    if (swims) this.dripping = 5;
    else if (this.dripping > 0) {
      this.dripping -= dt;
      this.wet += dt * this.dripping * 4 * this.plenty;
      for (; this.wet > 1; this.wet--) {
        if (this.drops.length >= DROPS) continue;
        const a = Math.random() * 6.283;
        this.drops.push({ x: x + Math.cos(a) * 0.2, y: y + height * (0.25 + Math.random() * 0.55), z: z + Math.sin(a) * 0.2, vx: 0, vy: 0, vz: 0, age: 0, life: 0.5, size: 0.014 + Math.random() * 0.012 });
      }
    }

    let n = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) if ((this.rings[i]!.age += dt) >= this.rings[i]!.life) this.rings.splice(i, 1);
    for (const r of this.rings) {
      const k = r.age / r.life;
      this.place.setXYZW(n, r.x, WATER_Y + 0.025 + n * 0.0006, r.z, r.size * (0.35 + 0.65 * (1 - (1 - k) ** 2)));
      this.look.setXYZW(n++, k, r.power, r.stretch, r.turn);
    }
    this.ringMesh.geometry.instanceCount = n;
    this.ringMesh.visible = n > 0;
    if (n) this.place.needsUpdate = this.look.needsUpdate = true;

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      d.age += dt;
      d.vy -= 9.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const home = d.vy < 0 && d.y < WATER_Y;
      // Big drops leave a mark where they fall back.
      if (home && d.size > 0.045 && this.rings.length < RINGS - 6) this.ring(d.x, d.z, 0.22, 0.7, 0.4);
      if (home || d.age > d.life) this.drops.splice(i, 1);
    }
    this.drops.forEach((d, i) => {
      this.spots.setXYZ(i, d.x, d.y, d.z);
      this.looks.setXY(i, d.size, Math.min(1, (d.life - d.age) * 4));
    });
    this.dropMesh.geometry.setDrawRange(0, this.drops.length);
    this.dropMesh.visible = this.drops.length > 0;
    if (this.drops.length) this.spots.needsUpdate = this.looks.needsUpdate = true;
  }

  resize(w: number, h: number): void { (this.dropMesh.material.uniforms.uScreen!.value as Vector2).set(w, h); }
}
