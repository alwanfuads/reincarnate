/** People of the world who stand and talk. Scans without a skeleton; see build-people.ts. */
import { Matrix4, Vector3 } from 'three';

export interface Person {
  id: string; file: string; triangles: number; place: Matrix4;
  /** Heights, in metres: top of the legs, base of the neck, chin. */
  hips: number; neck: number; chin: number;
  /** Middle of the head, seen from above. */
  head: readonly [number, number];
  /** How deep the bow is, in degrees. Nobody bows over something that stands on the ground. */
  bow: number;
  /** Something long and stiff: whatever lies along it does not wave like cloth. */
  rod?: readonly [Vector3, Vector3];
}

const stand = (height: number): Matrix4 => new Matrix4().makeTranslation(0, height / 2, 0)
  .multiply(new Matrix4().makeScale(height, height, height)).multiply(new Matrix4().makeRotationY(-Math.PI / 2));

export const PEOPLE: readonly Person[] = [
  { id: 'shinobi', file: 'shinobi.glb', triangles: 15000, place: stand(1.72), hips: 0.9, neck: 1.3, chin: 1.4, head: [0.09, 0.06], bow: 12 },
  { id: 'miko', file: 'ponytail.glb', triangles: 17000, place: stand(1.72), hips: 0.9, neck: 1.36, chin: 1.45, head: [-0.05, 0.03], bow: 12 },
  { id: 'mercenary', file: 'mercenary.glb', triangles: 16000, place: stand(1.76), hips: 0.92, neck: 1.4, chin: 1.49, head: [0.1, 0.07], bow: 0, rod: [new Vector3(-0.37, 1, 0.26), new Vector3(-0.22, 0, 0.19)] },
  { id: 'sorceress', file: 'sorceress.glb', triangles: 16000, place: stand(1.72), hips: 0.9, neck: 1.39, chin: 1.48, head: [0.04, 0.07], bow: 9 },
  { id: 'sun', file: 'sun.glb', triangles: 17000, place: stand(1.86), hips: 0.92, neck: 1.38, chin: 1.47, head: [0.03, 0.05], bow: 0, rod: [new Vector3(-0.38, 1.78, 0.32), new Vector3(-0.28, 0.2, 0.06)] },
];
