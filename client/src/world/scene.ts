import { WORLD_RADIUS, WORLD_SEED, createRng, type MovementWorld } from '@reincarnate/shared';
import {
  BackSide, BufferAttribute, BufferGeometry, Color, ConeGeometry, DirectionalLight, DoubleSide,
  Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  PlaneGeometry, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { QualityPreset } from '../core/quality';

const HORIZON = new Color('#d9dfd8');
const ZENITH = new Color('#5f93b8');
const SUN_DIR = new Vector3(0.55, 0.5, -0.67).normalize();
const SHADOW_EXTENT = 26;

/** Pushes vertices around by position hash, so shared corners stay welded. */
function roughen(geo: BufferGeometry, amount: number, seed: number): void {
  const p = geo.getAttribute('position') as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const h = Math.sin(Math.round(v.x * 97) * 12.9 + Math.round(v.y * 97) * 78.2 + Math.round(v.z * 97) * 37.7 + seed) * 43758.5;
    const f = 1 + (h - Math.floor(h) - 0.5) * amount;
    p.setXYZ(i, v.x * f, v.y * (1 + (f - 1) * 0.4), v.z * f);
  }
  geo.computeVertexNormals();
}

/** Phase 1 test valley: ground, rocks, karst silhouettes, sky and sun. */
export class ValleyScene {
  readonly scene = new Scene();
  private readonly sun = new DirectionalLight('#ffe3b8', 3.1);
  private readonly sky: Mesh;
  private readonly fog = new Fog(HORIZON, 60, 600);
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly center = new Vector3();
  private texel = 0.05;

  constructor(private readonly world: MovementWorld) {
    this.scene.fog = this.fog;
    this.sky = this.createSky();
    this.scene.add(this.sky, this.createGround(), this.createRocks(), this.createKarst());
    this.scene.add(new HemisphereLight('#cfe2ec', '#8a8a6a', 2.3));

    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -SHADOW_EXTENT;
    cam.right = cam.top = SHADOW_EXTENT;
    cam.near = 1;
    cam.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    // Fixed light axes, used to snap the shadow map to whole texels.
    this.right.crossVectors(new Vector3(0, 1, 0), SUN_DIR).normalize();
    this.up.crossVectors(SUN_DIR, this.right);
  }

  applyQuality(q: QualityPreset): void {
    const s = this.sun.shadow;
    this.sun.castShadow = q.shadowSize > 0;
    if (q.shadowSize > 0 && s.mapSize.x !== q.shadowSize) {
      s.mapSize.set(q.shadowSize, q.shadowSize);
      s.map?.dispose();
      s.map = null;
    }
    this.texel = (SHADOW_EXTENT * 2) / (q.shadowSize || 1024);
    this.fog.near = q.viewDistance * 0.08;
    this.fog.far = q.viewDistance * 0.95;
    this.sky.scale.setScalar(q.viewDistance * 0.9);
  }

  /** Keeps sky and shadows centred on the player. */
  follow(x: number, y: number, z: number, cam: Vector3): void {
    this.sky.position.copy(cam);
    const c = this.center.set(x, y, z);
    // Whole-texel movement stops shadow edges from crawling.
    const a = c.dot(this.right);
    const b = c.dot(this.up);
    c.addScaledVector(this.right, Math.round(a / this.texel) * this.texel - a);
    c.addScaledVector(this.up, Math.round(b / this.texel) * this.texel - b);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(SUN_DIR, 80);
  }

  private createSky(): Mesh {
    const mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        horizon: { value: HORIZON },
        zenith: { value: ZENITH },
        sunDir: { value: SUN_DIR },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 horizon;
        uniform vec3 zenith;
        uniform vec3 sunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.6));
          float s = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.78, 0.5) * (pow(s, 8.0) * 0.22 + pow(s, 900.0) * 3.0);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new Mesh(new SphereGeometry(1, 24, 16), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    return sky;
  }

  private createGround(): Mesh {
    const size = WORLD_RADIUS * 2.7;
    const geo = new PlaneGeometry(size, size, 160, 160);
    geo.rotateX(-Math.PI / 2);
    const p = geo.getAttribute('position') as BufferAttribute;
    const colors = new Float32Array(p.count * 3);
    const grass = new Color('#6f8a45');
    const dry = new Color('#a39a5c');
    const rock = new Color('#7d7f78');
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      p.setY(i, this.world.heightAt(x, z));
      const patch = 0.5 + 0.5 * Math.sin(x * 0.09 + Math.sin(z * 0.06) * 2.1) * Math.cos(z * 0.11);
      const rim = Math.min(1, Math.max(0, (Math.hypot(x, z) - WORLD_RADIUS * 0.88) / 30));
      c.copy(grass).lerp(dry, patch * 0.65).lerp(rock, rim);
      c.toArray(colors, i * 3);
    }
    geo.setAttribute('color', new BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private createRocks(): InstancedMesh {
    const geo = new IcosahedronGeometry(1, 2);
    roughen(geo, 0.22, 1);
    const mat = new MeshStandardMaterial({ color: '#a3a59c', roughness: 0.92, flatShading: true });
    const list = this.world.obstacles;
    const mesh = new InstancedMesh(geo, mat, list.length);
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const pos = new Vector3();
    const scale = new Vector3();
    list.forEach((o, i) => {
      // The centre sits at ground level, so half of each rock is buried.
      pos.set(o.x, this.world.heightAt(o.x, o.z), o.z);
      q.setFromAxisAngle(up, i * 1.7);
      mesh.setMatrixAt(i, m.compose(pos, q, scale.set(o.radius, o.height, o.radius)));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  /** Distant limestone towers with green caps: pure scenery outside the playable area. */
  private createKarst(): Group {
    const rng = createRng(WORLD_SEED + 1);
    const body = new ConeGeometry(1, 1, 11, 9);
    body.translate(0, 0.5, 0);
    const p = body.getAttribute('position') as BufferAttribute;
    const colors = new Float32Array(p.count * 3);
    const stone = new Color('#8d938c');
    const moss = new Color('#56713f');
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      // Bulge the cone into a rounded tower.
      const r = Math.hypot(p.getX(i), p.getZ(i));
      const want = Math.sqrt(Math.max(0, 1 - y ** 3.2)) * (0.72 + 0.28 * (1 - y));
      const f = r > 1e-5 ? want / r : 0;
      p.setX(i, p.getX(i) * f);
      p.setZ(i, p.getZ(i) * f);
      const green = Math.min(1, Math.max(0, (y - 0.62) * 3 + Math.sin(i * 7.3) * 0.35));
      c.copy(stone).lerp(moss, green).toArray(colors, i * 3);
    }
    body.setAttribute('color', new BufferAttribute(colors, 3));
    roughen(body, 0.3, 5);
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
    const count = 64;
    const mesh = new InstancedMesh(body, mat, count);
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const pos = new Vector3();
    const scale = new Vector3();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rng() * 0.25;
      const d = WORLD_RADIUS * (1.3 + rng() * 0.95);
      const w = 13 + rng() * 21;
      pos.set(Math.cos(a) * d, -8, Math.sin(a) * d);
      q.setFromAxisAngle(up, rng() * 6.28);
      mesh.setMatrixAt(i, m.compose(pos, q, scale.set(w, 60 + rng() * rng() * 130, w)));
    }
    mesh.computeBoundingSphere();
    const g = new Group();
    g.add(mesh, this.createMist());
    return g;
  }

  /** Ring of soft mist around the towers' feet. */
  private createMist(): Mesh {
    const seg = 64;
    const geo = new BufferGeometry();
    const pos: number[] = [];
    const alpha: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      for (const [r, y, o] of [[1.22, 0, 0.75], [1.3, 30, 0]] as const) {
        pos.push(Math.cos(a) * WORLD_RADIUS * r, y, Math.sin(a) * WORLD_RADIUS * r);
        alpha.push(o);
      }
      if (i < seg) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('alpha', new BufferAttribute(new Float32Array(alpha), 1));
    geo.setIndex(idx);
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { color: { value: HORIZON } },
      vertexShader: /* glsl */ `
        attribute float alpha;
        varying float vA;
        void main() {
          vA = alpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        varying float vA;
        void main() {
          gl_FragColor = vec4(color, vA * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return new Mesh(geo, mat);
  }
}
