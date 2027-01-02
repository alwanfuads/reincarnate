// Builds the game for the apps and the patch that installed apps download.
// node tools/release.mjs <build number> [folder for the patch]
// Version and release notes come from app/release.json. Raise `apk` there only when the Android project
// itself has changed: it is the version code of the APK, and players with a lower one are asked to fetch the new APK.
// `ios` and `desktop` do the same for the iPhone app and the Windows program (SHELL in desktop/main.cjs).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const build = Number(process.argv[2]);
if (!Number.isSafeInteger(build) || build < 1) throw new Error('Give a build number, 1 or higher.');
const patch = process.argv[3] ?? join(root, 'site/dist/patch');
const out = join(root, 'client/dist-app');
const { version, apk: minApk, ios: minIos = 1, desktop: minDesktop = 1, notes } = JSON.parse(readFileSync(join(root, 'app/release.json'), 'utf8'));

// Started by its file, because Windows cannot run npx like this.
execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir'], {
  cwd: join(root, 'client'), stdio: 'inherit', env: { ...process.env, VITE_TARGET: 'app', VITE_SERVER_URL: process.env.VITE_SERVER_URL || 'off' },
});

const list = () => readdirSync(out, { recursive: true }).map(String).filter((f) => statSync(join(out, f)).isFile()).sort().map((f) => {
  const data = readFileSync(join(out, f));
  return { name: relative(out, join(out, f)).split(sep).join('/'), hash: createHash('sha256').update(data).digest('hex'), size: data.length };
});
const info = { build, version, minApk, minIos, minDesktop, date: new Date().toISOString().slice(0, 10), notes };
// Inside the build: what the phone compares its own files with.
writeFileSync(join(out, 'resources.json'), JSON.stringify({ ...info, files: list() }));

// On the website: every file under its fingerprint, so an unchanged file keeps its address and nothing there opens as a page.
const files = list();
rmSync(patch, { recursive: true, force: true });
mkdirSync(join(patch, 'files'), { recursive: true });
for (const f of files) copyFileSync(join(out, f.name), join(patch, 'files', f.hash));
writeFileSync(join(patch, 'latest.json'), JSON.stringify({ ...info, files }));
console.log(`Build ${build}, version ${version}: ${files.length} files, ${(files.reduce((s, f) => s + f.size, 0) / 1e6).toFixed(1)} MB`);
