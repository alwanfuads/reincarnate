// Plays a PC owner: start the old build, take the offered patch, start again, and survive a patch that does not run.
// node tools/check-desktop.mjs <folder of the newer patch> <folder for screenshots> <program> [its arguments]
// Both builds have to be made with VITE_PATCH_URL=http://localhost:8099/.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const [patch, shots, program, ...rest] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const SCHEME = 'io.github.alwanfuads.reincarnate';
const data = mkdtempSync(join(tmpdir(), 'reincarnate-'));

const fetched = [];
/** Files that only the test has. */
const extra = new Map();
createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const file = join(patch, path);
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  const body = extra.get(path) ?? (path.includes('..') || path === '/' || !existsSync(file) ? null : readFileSync(file));
  if (body === null) return void res.writeHead(404).end();
  fetched.push(path);
  res.end(body);
}).listen(8099);

const args = [...rest, '--remote-debugging-port=9444', `--user-data-dir=${data}`];
const env = { ...process.env, REINCARNATE_PATCH_URL: 'http://localhost:8099/' };
let child = null;
const start = () => {
  child = spawn(program, args, { env, stdio: 'inherit' });
};
const stop = async () => {
  const over = new Promise((done) => child.once('exit', done));
  child.kill();
  await over;
  await wait(1500);
};
const ask = async (method, params) => {
  const page = (await (await fetch('http://127.0.0.1:9444/json')).json()).find((p) => p.type === 'page');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const answer = new Promise((done) => { socket.onmessage = (e) => done(JSON.parse(e.data)); });
  socket.send(JSON.stringify({ id: 1, method, params }));
  const { result } = await Promise.race([answer, wait(15_000).then(() => ({ result: {} }))]);
  socket.close();
  return result;
};
const inPage = async (expression) => (await ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
const shoot = async (name) => {
  const shot = await ask('Page.captureScreenshot', { format: 'png' }).catch(() => null);
  if (shot?.data) writeFileSync(join(shots, `${name}.png`), Buffer.from(shot.data, 'base64'));
};
const until = async (what, code, seconds = 200) => {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    last = await inPage(code).catch((e) => String(e));
    if (last === true) return console.log(`ok   ${what}`);
    await wait(700);
  }
  await shoot('failed');
  console.log(await inPage("document.getElementById('patch-state')?.textContent + ' | ' + document.getElementById('patch-facts')?.textContent + ' | ' + document.body.innerText").catch(String));
  console.log(`Asked for: ${fetched.slice(-5).join(' ')}`);
  child.kill();
  throw new Error(`Never happened: ${what} (${JSON.stringify(last)})`);
};
const BUILD = "fetch('resources.json').then((r) => r.json()).then((r) => r.build)";
const WHOLE = "/lengkap|complete/.test(document.getElementById('patch-state').textContent)";

start();
await until('the old build offers the patch', `(async () => !document.getElementById('patch').hidden && await ${BUILD} === 1)()`);
console.log(`     ${await inPage("document.getElementById('patch-facts').textContent")}`);
await shoot('offer');
await inPage("document.getElementById('patch-go').click()");
await until('the new build runs, and its files are complete', `(async () => await ${BUILD} === 2 && ${WHOLE})()`);
const files = fetched.filter((f) => f.startsWith('/files/')).length;
console.log(`     ${files} changed files were downloaded`);
if (files === 0 || files > 20) throw new Error(`Unexpected number of downloaded files: ${files}`);
await until('the game draws', "(() => { const c = document.querySelector('canvas'); return !!c && c.width > 300; })()");
await wait(6000);
await shoot('updated');

spawn(program, [...args, `${SCHEME}://login?error=access_denied`], { env, stdio: 'ignore' });
await until('the way back from the browser reaches the game', "document.getElementById('account-note').textContent.length > 0", 30);

await stop();
start();
await until('the new build is still there after a restart', `(async () => await ${BUILD} === 2 && ${WHOLE})()`);

// Two bad patches: one with a file that is not what it says, one that does not run.
const latest = JSON.parse(readFileSync(join(patch, 'latest.json'), 'utf8'));
const blank = Buffer.from('<!doctype html><title>Nothing</title>');
const hash = createHash('sha256').update(blank).digest('hex');
const files3 = latest.files.map((f) => (f.name === 'index.html' ? { ...f, hash, size: blank.length } : f));
extra.set('/latest.json', JSON.stringify({ ...latest, build: 3, files: files3 }));
extra.set(`/files/${hash}`, 'something else');
await stop();
start();
await until('a third build is offered', "!document.getElementById('patch').hidden && /patch/i.test(document.getElementById('patch-state').textContent)");
await inPage("document.getElementById('patch-go').click()");
await until('a false file is refused', `(async () => /gagal|failed/i.test(document.getElementById('patch-state').textContent) && await ${BUILD} === 2)()`);
extra.set(`/files/${hash}`, blank);
await inPage("document.getElementById('patch-go').click()");
await until('the build that does not run is shown', "document.title === 'Nothing'");
extra.delete('/latest.json');
await stop();
start();
await until('the next start returns to the build before', `(async () => await ${BUILD} === 2 && ${WHOLE})()`);
await stop();
process.exit(0);
