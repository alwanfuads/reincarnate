import { defineConfig, type Plugin } from 'vite';
import { strictTextureDecoders } from '../tools/strict-decoders';

/**
 * The physics engine ships its WebAssembly as text inside the script. As a file of its own it is a
 * quarter smaller, and the browser compiles it while it is still downloading.
 */
const physicsAsFile = (): Plugin => ({
  name: 'physics-as-file',
  apply: 'build',
  transform(code, id) {
    if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs/.test(id)) return null;
    const inline = /\{module_or_path:\w+\.toByteArray\("[A-Za-z0-9+/=]+"\)\.buffer\}/;
    if (!inline.test(code)) this.error('The physics package has changed; its WebAssembly was not found.');
    return { code: `import physicsWasm from './rapier_wasm3d_bg.wasm?url';\n${code.replace(inline, '{module_or_path:new URL(physicsWasm, document.baseURI)}')}`, map: null };
  },
});

export default defineConfig({
  // Relative paths let the build run from any subfolder of a static host.
  base: './',
  plugins: [physicsAsFile(), strictTextureDecoders()],
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
});
