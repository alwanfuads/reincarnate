import { ARCHES, OLD_CHANNEL, SAKURA, WATER_Y, createRng, heightAt, noise, riverBank } from '@reincarnate/shared';
import { Group, Matrix4, Mesh, Vector3, type InstancedMesh, type Object3D } from 'three';
import { createFauna, createReeds, duck, plain, type Resting } from './pond-life';
import { lotusField, pose, type Crowd } from './sanctuary';
import { G } from './uniforms';

const REACH = 130;
/** World position of a place on the valley's map. */
const world = (x: number, z: number): [number, number] => [SAKURA.x - x, SAKURA.z - z];

/**
 * What lives along the river. Reeds stand where the water is slack: inside the bends and in the old
 * channel beside the village, where lotus has taken over. Waders fish from the sand bars.
 */
export class RiverLife {
  readonly group = new Group();
  readonly unreflected: { visible: boolean }[];
  private readonly parts: { at: Vector3; radius: number; mesh: Object3D }[] = [];
  private readonly lotus: Crowd;
  private readonly ducks: Mesh[];

  constructor() {
    const rng = createRng(131);
    // Three stretches of reeds, so that most of them are out of sight at any time.
    for (const [x0, x1, z0, z1, n] of [[70, 132, 352, 446, 28], [-110, 60, 420, 540, 28], [-290, -110, 300, 430, 28]] as const) {
      const reeds: Matrix4[] = [];
      for (let tries = 0; tries < 9000 && reeds.length < n; tries++) {
        const [x, z] = [x0 + rng() * (x1 - x0), z0 + rng() * (z1 - z0)];
        const [bank, build] = riverBank(x, z);
        if (Math.abs(bank) > 2.2 || (build < 0.15 && !OLD_CHANNEL(x, z)) || noise(x / 9, z / 9, 921) < 0.1) continue;
        if (ARCHES.some((b) => [b.a, b.b].some((e) => Math.hypot(x - e[0], z - e[1]) < 7)) || Math.hypot(x + 44, z - 462) < 14) continue;
        const [wx, wz] = world(x, z);
        const y = heightAt(wx, wz);
        if (y > WATER_Y - 0.6 && y < WATER_Y + 0.25) reeds.push(pose(wx, y, wz, rng() * 6, 0.8 + rng() * 0.6));
      }
      if (reeds.length) this.add(createReeds(reeds));
    }

    const beds: Matrix4[] = [];
    const p = new Vector3();
    for (let tries = 0; tries < 6000 && beds.length < 22; tries++) {
      const [x, z] = [74 + rng() * 54, 360 + rng() * 76];
      const [bank] = riverBank(x, z);
      if (bank > -1.4 || bank < -6 || noise(x / 9, z / 9, 923) < 0.05) continue;
      const [wx, wz] = world(x, z);
      if (beds.some((m) => p.setFromMatrixPosition(m).distanceTo(new Vector3(wx, WATER_Y, wz)) < 2)) continue;
      beds.push(pose(wx, WATER_Y, wz, rng() * 6, 0.5 + rng() * 0.3));
    }
    const lotus = lotusField(beds, new Matrix4(), '#b3a593');
    this.lotus = lotus.crowd;
    lotus.meshes.forEach((m) => this.add(m));

    const wade = (kind: 'egret' | 'fishing', near: number, z: number, turn: number, size = 1): Resting => {
      // Walk towards the water until it is ankle deep.
      let [x, y] = [near, 0];
      for (let i = 0; i < 40; i++) {
        y = heightAt(...world(x, z));
        if (Math.abs(y - WATER_Y + 0.1) < 0.12) break;
        x += Math.sign(y - WATER_Y + 0.1) * (riverBank(x + 0.5, z)[0] < riverBank(x - 0.5, z)[0] ? 0.4 : -0.4);
      }
      const [wx, wz] = world(x, z);
      return [kind, wx, Math.max(y, WATER_Y - 0.3) + 0.28, wz, turn, size];
    };
    const fauna = createFauna([
      wade('fishing', -218, 401, 2.4), wade('egret', -226, 396, 0.6, 1.05), wade('egret', -90, 462, -1.2), wade('fishing', 92, 424, 1.1), wade('egret', 264, 387, 2),
    ]);
    this.add(fauna);

    const mat = plain();
    this.ducks = [duck(true), duck(false), duck(false), duck(false)].map((g) => new Mesh(g, mat));
    this.group.add(...this.ducks);
    this.unreflected = [...lotus.meshes, fauna, ...this.ducks];
  }

  private add(mesh: Mesh | InstancedMesh): void {
    const ball = 'computeBoundingSphere' in mesh && 'boundingSphere' in mesh && mesh.boundingSphere ? mesh.boundingSphere : (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!);
    this.parts.push({ at: ball.center.clone(), radius: ball.radius, mesh });
    this.group.add(mesh);
  }

  update(cam: Vector3, fine: number): void {
    const [cx, cz] = world(0, 400);
    this.group.visible = Math.hypot(cam.x - cx, cam.z - cz) < 620;
    if (!this.group.visible) return;
    this.lotus.update(cam, fine);
    for (const p of this.parts) p.mesh.visible = p.at.distanceTo(cam) - p.radius < REACH;
    const t = G.uTime.value;
    // A family keeps to the still water of the old channel.
    const on = (s: number): [number, number] => {
      const a = s * 0.045;
      return world(101 + Math.cos(a) * 6 + Math.sin(a * 2) * 2, 398 + Math.sin(a) * 19);
    };
    this.ducks.forEach((d, i) => {
      const s = t - i * 2.1;
      const [x, z] = on(s);
      const [nx, nz] = on(s + 0.5);
      d.visible = Math.hypot(cam.x - x, cam.z - z) < REACH * 0.5;
      d.position.set(x + Math.sin(i * 4) * 0.4, WATER_Y + 0.015 * Math.sin(t * 2 + i * 2), z);
      d.rotation.set(0.03 * Math.sin(t * 2.3 + i), Math.atan2(nx - x, nz - z), 0);
      d.scale.setScalar(i ? 0.95 : 1.1);
    });
  }
}
