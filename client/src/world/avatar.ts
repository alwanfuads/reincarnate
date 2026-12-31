import { PLAYER, damp, lerp } from '@reincarnate/shared';
import { patchMaterial } from './uniforms';
import {
  BoxGeometry, BufferAttribute, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry,
  Mesh, MeshStandardMaterial, SphereGeometry, Vector2, type BufferGeometry, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Procedural stand-in cultivator. Phase 3 replaces it with an animated GLB. */
export class Avatar {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly arms: Group[] = [];
  private readonly legs: Group[] = [];
  private readonly tail = new Group();
  private phase = 0;
  private stride = 0;

  constructor() {
    const material = patchMaterial(
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: DoubleSide }), { key: 'avatar' });
    const robe = '#e9e6dc';
    const teal = '#2f6f6a';
    const skin = '#e6b894';
    const hair = '#1c1a1d';
    const gold = '#c9a253';
    const boot = '#33302e';

    const add = (parent: Group, geo: BufferGeometry, color: string, x: number, y: number, z: number) => {
      const c = new Color(color);
      const colors = new Float32Array(geo.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
      geo.setAttribute('color', new BufferAttribute(colors, 3));
      const m = new Mesh(geo, material);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };

    const profile = [[0.36, 0.28], [0.3, 0.55], [0.22, 0.85], [0.18, 1.02], [0.23, 1.22], [0.2, 1.4], [0.07, 1.48]];
    add(this.body, new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 14), robe, 0, 0, 0);
    add(this.body, new CylinderGeometry(0.2, 0.205, 0.1, 14), teal, 0, 1.0, 0);
    add(this.body, new BoxGeometry(0.1, 0.5, 0.03), teal, 0, 0.74, 0.25).rotation.x = -0.22;
    add(this.body, new CylinderGeometry(0.055, 0.065, 0.12, 8), skin, 0, 1.5, 0);
    add(this.body, new SphereGeometry(0.125, 16, 12), skin, 0, 1.65, 0).scale.set(0.92, 1.12, 0.98);
    add(this.body, new SphereGeometry(0.14, 16, 12), hair, 0, 1.68, -0.03);
    add(this.body, new SphereGeometry(0.06, 10, 8), hair, 0, 1.85, -0.03);
    add(this.body, new CylinderGeometry(0.045, 0.045, 0.04, 10), gold, 0, 1.81, -0.03);
    const tailGeo = new ConeGeometry(0.075, 0.6, 8);
    tailGeo.rotateX(Math.PI);
    tailGeo.translate(0, -0.3, 0);
    add(this.tail, tailGeo, hair, 0, 0, 0);
    this.tail.position.set(0, 1.68, -0.14);

    const sword = new Group();
    add(sword, new BoxGeometry(0.055, 0.85, 0.03), teal, 0, 0, 0);
    add(sword, new BoxGeometry(0.16, 0.03, 0.045), gold, 0, 0.44, 0);
    add(sword, new CylinderGeometry(0.017, 0.017, 0.2, 8), boot, 0, 0.55, 0);
    sword.position.set(0.02, 1.2, -0.25);
    sword.rotation.z = -0.6;
    this.body.add(sword);

    for (const side of [-1, 1]) {
      const arm = new Group();
      arm.position.set(side * 0.22, 1.36, 0);
      arm.rotation.z = side * 0.17;
      add(arm, new CylinderGeometry(0.06, 0.115, 0.52, 10), robe, 0, -0.25, 0);
      add(arm, new SphereGeometry(0.045, 8, 6), skin, 0, -0.55, 0);
      this.arms.push(arm);
      const leg = new Group();
      leg.position.set(side * 0.095, 0.62, 0);
      add(leg, new CapsuleGeometry(0.065, 0.42, 4, 8), boot, 0, -0.29, 0);
      add(leg, new BoxGeometry(0.095, 0.07, 0.22), boot, 0, -0.585, 0.05);
      this.legs.push(leg);
    }
    // One mesh per moving part keeps the character at a few draw calls.
    for (const part of [this.body, this.tail, ...this.arms, ...this.legs]) fuse(part, material);
    this.body.add(this.tail, ...this.arms, ...this.legs);
    this.root.add(this.body);
  }

  update(speed: number, grounded: boolean, time: number, dt: number): void {
    this.phase += speed * dt * 2.1;
    const run = speed / PLAYER.sprintSpeed;
    this.stride = lerp(this.stride, grounded ? Math.min(1, run * 1.5) : 0.35, damp(10, dt));
    const swing = Math.sin(this.phase) * this.stride;
    this.legs[0]!.rotation.x = swing * 0.8;
    this.legs[1]!.rotation.x = -swing * 0.8;
    this.arms[0]!.rotation.x = -swing * 0.65;
    this.arms[1]!.rotation.x = swing * 0.65;
    this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * this.stride + Math.sin(time * 1.8) * 0.006;
    this.body.rotation.x = lerp(this.body.rotation.x, run * 0.16, damp(8, dt));
    this.tail.rotation.x = lerp(this.tail.rotation.x, 0.12 + run * 0.75, damp(6, dt)) + Math.sin(time * 5) * 0.004;
  }
}

/** Replaces a group's children with a single merged mesh. */
function fuse(group: Group, material: MeshStandardMaterial): void {
  const parts: BufferGeometry[] = [];
  group.traverse((o: Object3D) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry as BufferGeometry;
    for (let n: Object3D = o; n !== group; n = n.parent!) {
      n.updateMatrix();
      g.applyMatrix4(n.matrix);
    }
    parts.push(g);
  });
  group.clear();
  const mesh = new Mesh(mergeGeometries(parts), material);
  mesh.castShadow = true;
  group.add(mesh);
}
