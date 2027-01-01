import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'lisensi.html', 'privasi.html'].map((f) => new URL(f, import.meta.url).pathname) } },
});
