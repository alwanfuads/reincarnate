import { LOTS, WATER_Y, bankDistance, createRng, heightAt, roadDistance, toWorld } from '@reincarnate/shared';
import { DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, type BufferGeometry, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadTexture } from '../core/ktx2';
import { Crowd, pose } from './sanctuary';
import { WIND_GLSL, patchMaterial } from './uniforms';

/** Banana and monstera that the villagers of the river valley keep beside their houses, out of the wind and close to water. */
export class VillageGarden {
  readonly group = new Group();
  private crowds: Crowd[] = [];
  private loading = false;
  private readonly center = toWorld(95, 420);

  update(eye: { x: number; z: number } & Parameters<Crowd['update']>[0], reach: number): void {
    const near = Math.hypot(eye.x - this.center[0], eye.z - this.center[1]) < 260;
    this.group.visible = near;
    if (!near) return;
    if (!this.loading) {
      this.loading = true;
      this.build().catch((e: unknown) => console.warn('Garden plants failed', e));
    }
    for (const c of this.crowds) c.update(eye, reach);
  }

  private async build(): Promise<void> {
    const [model, map] = await Promise.all([new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/plants.glb`), loadTexture('plants', { color: true })]);
    model.scene.updateMatrixWorld(true);
    const shape = (n: string): BufferGeometry => {
      let mesh: Object3D | undefined = model.scene.getObjectByName(n);
      if (!(mesh instanceof Mesh)) mesh = mesh?.children[0];
      return (mesh as Mesh<BufferGeometry>).geometry.clone().applyMatrix4(mesh!.matrixWorld);
    };
    const mat = patchMaterial(new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide }), {
      key: 'garden', vertexPars: WIND_GLSL, leafy: true,
      position: 'float bend = max(position.y - 0.4, 0.0); transformed.xz += windAt(instanceMatrix[3].xz + position.xz * 1.5) * bend * 0.045;',
    });
    for (const [kind, at] of Object.entries(places())) {
      const [near, far] = [kind, `${kind}_far`].map((n) => {
        const m = new InstancedMesh(shape(n), mat, at.length);
        m.castShadow = m.receiveShadow = true;
        this.group.add(m);
        return m;
      });
      this.crowds.push(new Crowd(near!, far!, at, new Matrix4(), 0.3));
    }
  }
}

/** Behind the corners of houses: a banana, with a monstera in its shade. */
function places(): Record<'banana' | 'monstera', Matrix4[]> {
  const rng = createRng(417);
  const out = { banana: [] as Matrix4[], monstera: [] as Matrix4[] };
  const free = (x: number, z: number, gap: number) => roadDistance(x, z) > 1.4 && bankDistance(x, z) > 1.5
    && LOTS.every((l) => Math.max(Math.abs(x - l.x) - l.hx, Math.abs(z - l.z) - l.hz) > gap);
  const put = (list: Matrix4[], x: number, z: number, size: number) => {
    const [wx, wz] = toWorld(x, z);
    const y = heightAt(wx, wz);
    if (y > WATER_Y + 0.15) list.push(pose(wx, y - 0.05, wz, rng() * 6.28, size));
  };
  for (const l of LOTS) {
    if (!/hut|cottage|manor/.test(l.model)) continue;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].sort(() => rng() - 0.5);
    let left = l.model === 'manor' ? 2 : 1;
    for (const [a, b] of corners) {
      const [x, z] = [l.x + a! * (l.hx + 1.1), l.z + b! * (l.hz + 1.1)];
      if (left === 0 || !free(x, z, 0.8)) continue;
      left--;
      put(out.banana, x, z, 0.85 + rng() * 0.3);
      if (rng() < 0.6) put(out.banana, x + a! * 1.1, z - b! * 0.8, 0.6 + rng() * 0.2);
      const [mx, mz] = [x - a! * 1.9, z + b! * 0.25];
      if (free(mx, mz, 0.7)) put(out.monstera, mx, mz, 0.65 + rng() * 0.25);
    }
  }
  return out;
}
