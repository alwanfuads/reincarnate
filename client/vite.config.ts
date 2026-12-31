import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths let the build run from any subfolder of a static host.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
});
