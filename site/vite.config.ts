import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { strictTextureDecoders } from '../tools/strict-decoders';

const GAME = new URL('../client/public/', import.meta.url);
const HEROES = ['swordswoman', 'swordsman', 'archer', 'wanderer', 'priestess'];
/** What the 3D heroes need from the game. */
const FILES = [
  ...HEROES.flatMap((h) => [`models/${h}.glb`, `moves/${h}.glb`, `voice/${h}.mp3`, ...['color', 'normal', 'rough'].map((t) => `tex/${h}-${t}.ktx2`)]), 'voice/effects.mp3', 'voice/steps.mp3',
];

/** Takes the heroes straight from the game, so there is only one copy in the repository. */
const heroesFromGame = (): Plugin => ({
  name: 'heroes-from-game',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const file = FILES.find((f) => req.url?.split('?')[0] === `/${f}`);
      if (file && existsSync(new URL(file, GAME))) createReadStream(new URL(file, GAME)).pipe(res);
      else next();
    });
  },
  generateBundle() {
    for (const fileName of FILES) this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(fileName, GAME)) });
  },
});

export default defineConfig({
  base: './',
  plugins: [heroesFromGame(), strictTextureDecoders()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900, rollupOptions: { input: ['index.html', 'lisensi.html', 'privasi.html'].map((f) => new URL(f, import.meta.url).pathname) } },
});
