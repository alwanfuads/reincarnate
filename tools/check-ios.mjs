// Plays an iPhone owner in the simulator: install the old build, take the offered patch, start again.
// node tools/check-ios.mjs prepare <folder of the newer patch>   before the app is built: lets the test talk to the game
// node tools/check-ios.mjs <App.app> <folder of the newer patch> <folder for screenshots>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const APP = 'io.github.alwanfuads.reincarnate';
const sha = (data) => createHash('sha256').update(data).digest('hex');
// The simulator offers no way into the page, so the page asks this test what to do next. Only test builds have it.
const PROBE = `<script>(async () => { let said = ''; for (;;) {
  try { const code = await (await fetch('http://localhost:8099/probe', { method: 'POST', body: said })).text(); said = ''; if (code) said = JSON.stringify({ value: await (0, eval)(code) }); }
  catch (e) { said = JSON.stringify({ value: String(e) }); }
  await new Promise((done) => setTimeout(done, 300)); } })();</script></head>`;

if (process.argv[2] === 'prepare') {
  const patch = process.argv[3];
  const game = fileURLToPath(new URL('../client/dist-app/', import.meta.url));
  const put = (html) => html.replace('</head>', PROBE);
  const swap = (list, name, data) => { const f = list.files.find((x) => x.name === name); f.hash = sha(data); f.size = data.length; return f.hash; };
  const index = Buffer.from(put(readFileSync(join(game, 'index.html'), 'utf8')));
  writeFileSync(join(game, 'index.html'), index);
  const own = JSON.parse(readFileSync(join(game, 'resources.json'), 'utf8'));
  swap(own, 'index.html', index);
  writeFileSync(join(game, 'resources.json'), JSON.stringify(own));

  const latest = JSON.parse(readFileSync(join(patch, 'latest.json'), 'utf8'));
  const hashOf = (name) => latest.files.find((f) => f.name === name).hash;
  const inner = JSON.parse(readFileSync(join(patch, 'files', hashOf('resources.json')), 'utf8'));
  const index2 = Buffer.from(put(readFileSync(join(patch, 'files', hashOf('index.html')), 'utf8')));
  writeFileSync(join(patch, 'files', swap(latest, 'index.html', index2)), index2);
  swap(inner, 'index.html', index2);
  const resources = Buffer.from(JSON.stringify(inner));
  writeFileSync(join(patch, 'files', swap(latest, 'resources.json', resources)), resources);
  writeFileSync(join(patch, 'latest.json'), JSON.stringify(latest));
  process.exit(0);
}

const [app, patch, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const sim = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', maxBuffer: 1e8 });
const shoot = (name) => {
  const file = join(shots, `${name}.png`);
  sim('io', 'booted', 'screenshot', file);
  // Small enough to read from the log as well.
  const small = join(shots, `${name}.jpg`);
  execFileSync('sips', ['-Z', '900', '-s', 'format', 'jpeg', '-s', 'formatOptions', '55', file, '--out', small], { stdio: 'ignore' });
  console.log(`shot ${name} ${readFileSync(small).toString('base64')}`);
};

const fetched = [];
let question = null;
let answered = null;
createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  if (path === '/probe') {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      if (body && answered) { answered(JSON.parse(body).value); answered = null; }
      res.end(question ?? '');
      question = null;
    });
    return;
  }
  const file = join(patch, path);
  if (path.includes('..') || path === '/' || !existsSync(file)) return void res.writeHead(404).end();
  fetched.push(path);
  res.end(readFileSync(file));
}).listen(8099);
const inPage = (code) => Promise.race([new Promise((done) => { answered = done; question = code; }), wait(12_000).then(() => 'no answer')]);
const until = async (what, code, seconds = 150) => {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    last = await inPage(code);
    if (last === true) return console.log(`ok   ${what}`);
    await wait(1000);
  }
  shoot('failed');
  console.log(await inPage('document.body.innerText'));
  console.log(sim('spawn', 'booted', 'log', 'show', '--last', '4m', '--style', 'compact', '--predicate', 'process == "App"').split('\n').slice(-80).join('\n'));
  throw new Error(`Never happened: ${what} (${JSON.stringify(last)})`);
};
const BUILD = "fetch('resources.json').then((r) => r.json()).then((r) => r.build)";
const WHOLE = "/lengkap|complete/.test(document.getElementById('patch-state').textContent)";

sim('install', 'booted', app);
sim('launch', 'booted', APP);
await until('the old build offers the patch', `(async () => !document.getElementById('patch').hidden && await ${BUILD} === 1)()`, 240);
console.log(`     ${await inPage("document.getElementById('patch-facts').textContent")}`);
shoot('offer');
await inPage("document.getElementById('patch-go').click()");
await until('the new build runs, and its files are complete', `(async () => await ${BUILD} === 2 && ${WHOLE})()`);
const files = new Set(fetched.filter((f) => f.startsWith('/files/'))).size;
console.log(`     ${files} changed files were downloaded`);
console.log(`     ${await inPage("innerWidth + ' x ' + innerHeight + ', WebGL ' + (document.createElement('canvas').getContext('webgl2') ? 2 : 'missing')")}`);
await wait(6000);
shoot('updated');
sim('terminate', 'booted', APP);
sim('launch', 'booted', APP);
await until('it is still there after a restart', `(async () => await ${BUILD} === 2 && ${WHOLE})()`);
if (files === 0 || files > 20) throw new Error(`Unexpected number of downloaded files: ${files}`);
process.exit(0);
