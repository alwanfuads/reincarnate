import { NoColorSpace, RepeatWrapping, SRGBColorSpace, type CompressedTexture, type WebGLRenderer } from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/** Textures that stay compressed in graphics memory, in whichever format the device supports. */
export const ktx2 = new KTX2Loader().setWorkerLimit(2);
export const prepareTextures = (renderer: WebGLRenderer): void => void ktx2.detectSupport(renderer);

export async function loadTexture(name: string, { color = false, repeat = false, anisotropy = 4 } = {}): Promise<CompressedTexture> {
  const tex = await ktx2.loadAsync(`${import.meta.env.BASE_URL}tex/${name}.ktx2`);
  tex.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}
