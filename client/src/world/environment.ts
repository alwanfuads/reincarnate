import { Streams } from './streams';
import { CELL as SQUARE, CHUNK, GATE, WALL, out as homeToWorld, propKey, underFloor, type Home, ISLES, PAGODA, TEAHOUSE, WATER_Y, heightAt, indoors } from '@reincarnate/shared';
import {
  Box3, BufferAttribute, DataTexture, DoubleSide, Fog, LinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, RedFormat, Scene, ShaderMaterial, Sphere, Vector3,
  type Object3D, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../core/quality';
import { Generator } from './generator';
import { buildMist, buildDriftwood } from './glen';
import { Grass } from './grass';
import { Realms } from './realms';
import { Sanctuary } from './sanctuary';
import { Scatter } from './scatter';
import { buildGate, buildPagoda, buildTeahouse } from './shapes';
import { Sky } from './sky';
import { MIN_TILE, Terrain } from './terrain';
import { createFoliageAtlas, createNoiseTexture, plainSurface } from './textures';
import { createPavilion } from './pavilion';
import { buildStonework, createLanterns, createPaving } from './walk';
import { loadTexture } from '../core/ktx2';
import { PETAL_MAP } from './petal-map';
import { BakedLight } from './baked-light';
import { createCrags, createFalls } from './falls';
import { PondLife, createBridges } from './pond-life';
import { RiverLife } from './river-life';
import { VillageGarden } from './village-garden';
import { ReefLife } from './reef-life';
import { Undergrowth } from './undergrowth';
import { FOG_GLSL, G, SURFACE_GLSL, crafted, setRich, surface } from './uniforms';

/** Everything visible except characters. */
const SURFACES = { paving: G.uPaving, moss: G.uMoss, cliff: G.uCliff, pebbles: G.uPebbles };

export class Environment {
  readonly scene = new Scene();
  readonly sky = new Sky();
  readonly gen = new Generator();
  private readonly terrain = new Terrain(this.gen);
  private readonly streams = new Streams();
  private readonly scatter: Scatter;
  private readonly grass = new Grass(this.terrain);
  private readonly undergrowth: Undergrowth;
  private readonly reef = new ReefLife();
  private readonly mist = buildMist();
  readonly sanctuary = new Sanctuary();
  private readonly pond = new PondLife();
  private readonly river = new RiverLife();
  private readonly garden = new VillageGarden();
  private readonly baked = new BakedLight(this.gen);
  private fine = 40;
  private matte = true;
  private readonly realms = new Realms((o) => setRich(o, !this.matte));

  constructor(private readonly renderer: WebGLRenderer) {
    G.uNoise.value = createNoiseTexture();
    for (const u of Object.values(SURFACES)) u.value = plainSurface();
    // Switches fog on in built-in materials; the real maths lives in FOG_GLSL.
    this.scene.fog = new Fog(0xffffff);
    const atlas = createFoliageAtlas();
    this.scatter = new Scatter(this.gen, renderer, atlas);
    this.undergrowth = new Undergrowth(this.terrain, atlas);
    this.scene.add(this.terrain.group, this.streams.group, this.scatter.group, this.grass.group, this.undergrowth.group, this.reef.group, this.sky.group, this.sanctuary.group, this.sanctuary.drift, this.pond.group, this.river.group, this.garden.group, this.realms.group);

    const mat = crafted();
    for (const [geo, at] of [[buildGate(), GATE], [buildPagoda(), PAGODA], [buildTeahouse(), TEAHOUSE]] as const) {
      const m = new Mesh(geo, mat);
      m.position.set(at.x, heightAt(at.x, at.z), at.z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
    const stone = masonry();
    const steps = new Mesh(mergeGeometries([buildStonework(), buildDriftwood()]), stone);
    steps.receiveShadow = true;
    const built = [createPaving(), ...createLanterns(stone), createPavilion(mat), steps, ...createCrags(), ...createBridges(), ...createFalls()];
    this.scene.add(...built, createWaterfall(), this.mist);
    for (const mesh of built) {
      // Each is drawn until it would be a few pixels tall, or the hills have long hidden it.
      const ball = new Box3().setFromObject(mesh).getBoundingSphere(new Sphere());
      this.local.push({ mesh, at: ball.center, reach: ball.radius + Math.min(420, 110 + ball.radius * 6) });
    }
    this.outdoors.push(...this.scene.children.filter((o) => o !== this.sky.group));
  }

  /** Inside a building nothing of the world outside is drawn. */
  private shelter(on: boolean): void {
    if (on === this.sky.indoors) return;
    this.sky.indoors = on;
    if (on) for (const o of this.outdoors) {
      this.seen.set(o, o.visible);
      o.visible = false;
    } else for (const [o, was] of this.seen) o.visible = was;
  }
  private readonly outdoors: Object3D[] = [];
  private readonly seen = new Map<Object3D, boolean>();

  /** Surface detail of the ground, most visible first. Until it is there, everything looks smooth. */
  async loadSurfaces(): Promise<void> {
    await Promise.all(Object.entries(SURFACES).map(async ([name, u]) => {
      u.value = await loadTexture(name, { repeat: true, anisotropy: 8 });
    }));
  }

  /** The cherry sanctuary, which the valley can do without for a while. */
  loadFar(): Promise<void> {
    this.gen.petals((p) => {
      const map = new DataTexture(p, PETAL_MAP, PETAL_MAP, RedFormat);
      map.minFilter = map.magFilter = LinearFilter;
      map.needsUpdate = true;
      G.uPetals.value = map;
    });
    return this.sanctuary.load();
  }

  applyQuality(q: QualityPreset): void {
    this.terrain.setDetail(q.terrainSplit, q.terrainSlack);
    this.scatter.applyQuality(q);
    this.grass.applyQuality(q);
    this.undergrowth.applyQuality(q);
    this.reef.applyQuality(q);
    this.sky.applyQuality(q);
    this.sanctuary.applyQuality(q);
    this.realms.applyQuality(q);
    this.matte = q.materials === 'matte';
    setRich(this.scene, q.materials !== 'matte');
    for (const g of [this.terrain.group, this.scatter.group]) setRich(g, q.materials === 'physical');
    this.terrain.rich = q.materials === 'physical';
    this.sky.lightFrom(q.materials === 'matte' ? null : this.renderer);
    this.fine = 62 * q.lodScale;
  }

  /** Objects that a water reflection leaves out. */
  unreflected(lite: boolean): readonly { visible: boolean }[] {
    const always = [this.terrain.waters, this.streams.group, this.grass.group, this.undergrowth.group, this.reef.group, this.mist, ...this.sanctuary.unreflected, ...this.pond.unreflected, ...this.river.unreflected];
    return lite ? [...always, ...this.terrain.lowTiles] : always;
  }

  get nearWater(): boolean {
    return !this.sky.indoors && this.sky.sunk <= 0 && this.terrain.nearWater;
  }


  /** What players felled and built. Only the surroundings of `places` are looked at again. */
  change(gone: ReadonlySet<string>, homes: readonly Home[], places: readonly (readonly [x: number, z: number, reach: number, ground: boolean])[]): void {
    const bare = homes.length ? (x: number, z: number) => underFloor(homes, x, z, 0.15) : null;
    this.grass.bare = this.undergrowth.bare = bare;
    this.scatter.missing = gone.size ? (p, k) => gone.has(propKey(p[k]!, p[k + 2]!)) : null;
    this.gen.change({
      gone: [...gone], roofs: homes.flatMap((h) => h.pieces.filter((p) => p.k === 'roof').map((p) => [...homeToWorld(h, p.i * SQUARE, p.j * SQUARE), h.y + WALL - 0.3] as [number, number, number])),
    });
    for (const [x, z, reach, ground] of places) {
      this.scatter.renew(x, z, reach);
      this.baked.renew(x, z);
      if (!ground) continue;
      this.grass.renew(x, z, reach);
      this.undergrowth.renew(x, z, reach);
    }
  }

  /** True once the ground and plants right around a point exist. */
  /** Things that belong to one place and are not worth drawing from the next. */
  private readonly local: { mesh: Object3D; at: Vector3; reach: number }[] = [];

  readyAt(x: number, z: number): boolean {
    return this.terrain.tileAt(Math.floor(x / MIN_TILE), Math.floor(z / MIN_TILE)) !== undefined
      && this.scatter.hasChunk(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
  }

  update(dt: number, player: Vector3, cam: PerspectiveCamera): void {
    cam.updateMatrixWorld();
    this.gen.update();
    this.shelter(indoors(player.y));
    this.sky.sunk = WATER_Y - cam.position.y;
    this.sky.update(dt, player, cam.position);
    if (this.sky.indoors) return;
    this.terrain.update(cam.position);
    this.streams.update(cam.position);
    this.baked.update(this.renderer, dt, player.x, player.z);
    this.scatter.update(cam);
    this.grass.update(cam.position);
    this.undergrowth.update(cam.position);
    this.reef.update(cam.position);
    this.sanctuary.update(player, cam);
    this.pond.update(cam.position, this.fine);
    this.river.update(cam.position, this.fine);
    this.garden.update(cam.position, this.fine);
    this.realms.update(cam.position, this.fine);
    for (const l of this.local) l.mesh.visible = l.at.distanceTo(cam.position) < l.reach;
  }
}

/** Hewn stone lit with the cliff texture. */
function masonry(): MeshLambertMaterial {
  return surface({ vertexColors: true, side: DoubleSide }, {
    key: 'masonry',
    fragmentPars: SURFACE_GLSL,
    bumpy: true,
    color: /* glsl */ `
      vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
      diffuseColor.rgb *= mix(1.0, triTex(uCliff, vWorld.zyx * 0.13, wn, 1.0, 0.25), 0.2) * mix(1.0, triTex(uPebbles, vWorld * 0.07, wn, 0.4, 0.5), 0.5);
      gRough = 0.78;`,
  });
}

/** Water pouring from the island above the spirit lake. */
function createWaterfall(): Mesh {
  const isle = ISLES[0]!;
  const h = isle.y - WATER_Y;
  const geo = new PlaneGeometry(1, 1, 6, 16);
  const p = geo.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2;
    const t = 0.5 - p.getY(i);
    // Leaves the ledge sideways, then bends into a fall that widens as it drops.
    p.setXYZ(i, u * (3 + t * 3.5), -t * h + 0.3, -Math.sqrt(t) * 7 + u * u * 1.2);
  }
  geo.computeBoundingSphere();
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      varying vec2 vQ;
      varying vec3 vWorld;
      void main() {
        vQ = uv;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay;
      varying vec2 vQ;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        float drop = 1.0 - vQ.y;
        float n = texture2D(uNoise, vec2(vQ.x * 0.7, vQ.y * 0.9 + uTime * 0.16)).r;
        float m = texture2D(uNoise, vec2(vQ.x * 1.9, vQ.y * 0.5 + uTime * 0.11)).g;
        float side = smoothstep(0.0, 0.22, vQ.x) * smoothstep(1.0, 0.78, vQ.x);
        float a = side * smoothstep(0.22 + drop * 0.2, 0.75, n * 0.6 + m * 0.5) * 0.95;
        vec3 c = mix(vec3(0.5, 0.68, 0.72), vec3(0.95), n) * (0.06 + uDay);
        vec4 air = atmosphere(vWorld);
        gl_FragColor = vec4(mix(c, air.rgb, air.a), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.position.set(isle.x, isle.y, isle.z - isle.radius * 0.88);
  m.renderOrder = 3;
  return m;
}
