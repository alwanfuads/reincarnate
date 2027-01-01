import { Color, DirectionalLight, HemisphereLight, Mesh, MeshLambertMaterial, OrthographicCamera, Scene, Sphere, Vector3, WebGLRenderTarget, type BufferGeometry, type WebGLRenderer } from 'three';
import { G, patchMaterial } from '../world/uniforms';

const SIZE = 128;
const made = new Map<string, string>();

/** A small picture of a model for a button, drawn by the game itself. Each is made once. */
export function picture(renderer: WebGLRenderer, key: string, build: () => BufferGeometry): string {
  const have = made.get(key);
  if (have) return have;
  const geo = build();
  const mesh = new Mesh(geo, patchMaterial(new MeshLambertMaterial({ vertexColors: true }), { key: 'character' }));
  const scene = new Scene();
  const sun = new DirectionalLight('#fff1d8', 2.6);
  sun.position.set(-2, 4, 3);
  scene.add(mesh, sun, new HemisphereLight('#dfeaf0', '#6b6455', 2));
  geo.computeBoundingSphere();
  const { center, radius } = geo.boundingSphere ?? new Sphere(new Vector3(), 1);
  const cam = new OrthographicCamera(-radius, radius, radius, -radius, 0.01, radius * 8);
  cam.position.copy(center).addScaledVector(new Vector3(0.55, 0.5, 1).normalize(), radius * 4);
  cam.lookAt(center);

  const target = new WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
  const light = G.uBakedAt.value.z;
  const fog = G.uFogP.value.x;
  const clear = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  const before = renderer.getRenderTarget();
  G.uBakedAt.value.z = G.uFogP.value.x = 0;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 0);
  renderer.clear();
  renderer.render(scene, cam);
  const px = new Uint8Array(SIZE * SIZE * 4);
  renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, px);
  renderer.setRenderTarget(before);
  renderer.setClearColor(clear, alpha);
  G.uBakedAt.value.z = light;
  G.uFogP.value.x = fog;
  target.dispose();
  geo.dispose();
  mesh.material.dispose();

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const [from, to] = [((SIZE - 1 - y) * SIZE + x) * 4, (y * SIZE + x) * 4];
    for (let c = 0; c < 3; c++) image.data[to + c] = 255 * Math.min(1, px[from + c]! / 255) ** (1 / 2.2);
    image.data[to + 3] = px[from + 3]!;
  }
  ctx.putImageData(image, 0, 0);
  const url = canvas.toDataURL();
  made.set(key, url);
  return url;
}
