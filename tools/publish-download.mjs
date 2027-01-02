// Puts a finished app on the website: node tools/publish-download.mjs <file .apk, .ipa or .exe> <build number>
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [from, build] = process.argv.slice(2);
const kind = extname(from ?? '').slice(1);
if (!['apk', 'ipa', 'exe'].includes(kind) || !build) throw new Error('Give the .apk, .ipa or .exe and the build number.');
const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'app/release.json'), 'utf8'));
const dir = join(root, 'site/dist/download');
const data = readFileSync(from);
const file = `reincarnate-${version}-${build}.${kind}`;
mkdirSync(dir, { recursive: true });
copyFileSync(from, join(dir, file));
writeFileSync(join(dir, `${kind}.json`), JSON.stringify({ file, version, size: data.length, sha256: createHash('sha256').update(data).digest('hex') }));
console.log(`${file}: ${(data.length / 1e6).toFixed(1)} MB`);
