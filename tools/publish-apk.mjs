// Puts a built APK on the website: node tools/publish-apk.mjs <apk> <build number>
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [apk, build] = process.argv.slice(2);
if (!apk || !build) throw new Error('Give the APK and the build number.');
const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'app/release.json'), 'utf8'));
const dir = join(root, 'site/dist/download');
const data = readFileSync(apk);
const file = `reincarnate-${version}-${build}.apk`;
mkdirSync(dir, { recursive: true });
copyFileSync(apk, join(dir, file));
writeFileSync(join(dir, 'apk.json'), JSON.stringify({ file, version, size: data.length, sha256: createHash('sha256').update(data).digest('hex') }));
