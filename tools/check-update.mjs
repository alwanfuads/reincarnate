// Plays a phone owner on an emulator: install the old build, take the offered patch, start again.
// node tools/check-update.mjs <apk with web debugging on> <folder of the newer patch> <folder for screenshots>
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const [apk, patch, shots] = process.argv.slice(2);
const APP = 'io.github.alwanfuads.reincarnate';
const adbPath = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...args) => execFileSync(adbPath, args, { encoding: 'utf8', maxBuffer: 1e8 });
mkdirSync(shots, { recursive: true });
const shoot = (name) => writeFileSync(join(shots, `${name}.png`), execFileSync(adbPath, ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));

const fetched = [];
createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const file = join(patch, path);
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  if (path.includes('..') || path === '/' || !existsSync(file)) return void res.writeHead(404).end();
  fetched.push(path);
  createReadStream(file).pipe(res);
}).listen(8099);

/** Runs code in the page of the app. */
const inPage = async (code) => {
  const pid = adb('shell', 'pidof', APP).trim();
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const [page] = await (await fetch('http://localhost:9333/json')).json();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const answer = new Promise((done) => { socket.onmessage = (e) => done(JSON.parse(e.data)); });
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }));
  const { result } = await Promise.race([answer, wait(15_000).then(() => ({ result: {} }))]);
  socket.close();
  return result?.result?.value;
};
const gone = () => { try { return !adb('shell', 'pidof', APP).trim(); } catch { return true; } };
const until = async (what, code, seconds = 150) => {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    // A closed app will not come back by itself.
    if (gone() && (await wait(3000), gone())) break;
    last = await inPage(code).catch((e) => String(e));
    if (last === true) return console.log(`ok   ${what}`);
    await wait(1500);
  }
  shoot('failed');
  console.log(await inPage("document.getElementById('patch').innerText + ' | ' + document.getElementById('patch-state').textContent").catch(String));
  console.log(adb('logcat', '-d', '-b', 'crash'));
  console.log(adb('logcat', '-d').split('\n').filter((l) => /reincarnate|Capacitor|chromium|WebView|lowmemorykiller/i.test(l)).slice(-120).join('\n'));
  throw new Error(`Never happened: ${what} (${JSON.stringify(last)})`);
};
const start = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);
const BUILD = "fetch('resources.json').then((r) => r.json()).then((r) => r.build)";

adb('reverse', 'tcp:8099', 'tcp:8099');
adb('install', '-r', apk);
start();
await until('the old build offers the patch', `(async () => !document.getElementById('patch').hidden && await ${BUILD} === 1)()`);
console.log(`     ${await inPage("document.getElementById('patch-facts').textContent")}`);
shoot('offer');
await inPage("document.getElementById('patch-go').click()");
await until('the new build runs after the download', `${BUILD}.then((b) => b === 2)`);
const files = fetched.filter((f) => f.startsWith('/files/')).length;
console.log(`     ${files} changed files were downloaded`);
await until('its files are complete', "/lengkap|complete/.test(document.getElementById('patch-state').textContent)");
shoot('updated');
// Past the time in which a version has to report that it starts.
await wait(5000);
adb('shell', 'am', 'force-stop', APP);
start();
await until('it is still there after a restart', `(async () => await ${BUILD} === 2 && /lengkap|complete/.test(document.getElementById('patch-state').textContent))()`);
adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `'${APP}://login?error=access_denied'`);
await until('the way back from the browser reaches the game', "document.getElementById('account-note').textContent.length > 0", 30);
if (files === 0 || files > 20) throw new Error(`Unexpected number of downloaded files: ${files}`);
process.exit(0);
