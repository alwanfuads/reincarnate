// Reincarnate for Windows: shows the same game files as the phone app, and keeps them up to date the same way.
const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require('electron');
const { createHash } = require('node:crypto');
const { createReadStream, existsSync, readFileSync, writeFileSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');

/** Raise together with `desktop` in app/release.json when this file changes in a way the game files rely on. */
const SHELL = 1;
const SCHEME = 'io.github.alwanfuads.reincarnate';
const HOME = 'app://game/index.html';
// Only the update test on this very machine may ask another address than the website.
const asked = process.env.REINCARNATE_PATCH_URL ?? '';
const PATCHES = /^http:\/\/localhost:\d+\/$/.test(asked) ? asked : 'https://alwanfuads.github.io/reincarnate/patch/';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);

const bundled = app.isPackaged ? path.join(process.resourcesPath, 'game') : path.join(__dirname, '../client/dist-app');
const versions = path.join(app.getPath('userData'), 'versions');
const note = path.join(app.getPath('userData'), 'active.json');
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
const isName = (v) => typeof v === 'string' && /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(v) && !v.includes('..');
const isFile = (f) => f && isName(f.name) && typeof f.hash === 'string' && /^[0-9a-f]{64}$/.test(f.hash);

/** Folder whose files are shown. A new version has one start to prove itself; otherwise the one before returns. */
let folder = bundled;
let active = null;
function choose() {
  folder = bundled;
  active = readJson(note);
  const here = readJson(path.join(bundled, 'resources.json'))?.build ?? 0;
  const fine = active && Number.isSafeInteger(active.build) && active.build >= here && existsSync(path.join(versions, String(active.build), 'index.html'));
  if (!fine || (!active.proven && active.tried)) {
    active = fine && active.before ? { build: active.before, proven: true } : null;
    if (active && (active.build < here || !existsSync(path.join(versions, String(active.build), 'index.html')))) active = null;
  }
  if (active) {
    active.tried = true;
    folder = path.join(versions, String(active.build));
  }
  writeFileSync(note, JSON.stringify(active));
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };
function serve(request) {
  const url = new URL(request.url);
  const name = decodeURIComponent(url.pathname).slice(1);
  if (url.host !== 'game' || !isName(name)) return new Response(null, { status: 404 });
  const file = path.join(folder, name);
  if (!existsSync(file)) return new Response(null, { status: 404 });
  return new Response(Readable.toWeb(createReadStream(file)), { headers: { 'content-type': MIME[path.extname(name)] ?? 'application/octet-stream', 'cache-control': 'no-store' } });
}

const fingerprint = async (file) => createHash('sha256').update(await fs.readFile(file)).digest('hex');
/** Where a file with this fingerprint already lies, if it does. */
async function have(f) {
  const file = path.join(folder, f.name);
  return existsSync(file) && (await fingerprint(file)) === f.hash ? file : null;
}

async function install(release, tell) {
  const { build, files } = release ?? {};
  if (!Number.isSafeInteger(build) || build < 1 || !Array.isArray(files) || !files.every(isFile) || !files.some((f) => f.name === 'index.html')) throw new Error('Odd release');
  // Kept after a failure, so the next try goes on from there.
  const to = path.join(versions, `${build}.part`);
  let done = 0;
  const queue = [...files];
  const workers = await Promise.allSettled(Array.from({ length: 6 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) try {
      const target = path.join(to, f.name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      const old = await have(f);
      if (existsSync(target) && (await fingerprint(target)) === f.hash) { /* From the last try. */ }
      else if (old) await fs.copyFile(old, target);
      else {
        const answer = await net.fetch(`${PATCHES}files/${f.hash}`, { cache: 'no-store' });
        if (!answer.ok) throw new Error(`${f.name}: ${answer.status}`);
        const data = Buffer.from(await answer.arrayBuffer());
        // Nothing is taken over that is not exactly what the release lists.
        if (createHash('sha256').update(data).digest('hex') !== f.hash) throw new Error(`${f.name}: damaged`);
        await fs.writeFile(target, data);
      }
      tell((++done / files.length) * 100);
    } catch (e) {
      queue.length = 0;
      throw e;
    }
  }));
  // Only now is nobody writing any more: Windows does not let go of a file in use.
  const bad = workers.find((w) => w.status === 'rejected');
  if (bad) throw bad.reason;
  const last = path.join(versions, String(build));
  // Repairing the running version: its files are replaced, not its folder.
  if (folder === last) await fs.cp(to, last, { recursive: true, force: true });
  else {
    await fs.rm(last, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    // A virus scanner may still be reading the new files.
    for (let i = 0; ; i++) {
      try { await fs.rename(to, last); break; } catch (e) {
        if (i === 9) throw e;
        await new Promise((done) => setTimeout(done, 300));
      }
    }
  }
  await fs.rm(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await fs.writeFile(note, JSON.stringify({ build, proven: false, tried: false, before: active?.proven && active.build !== build ? active.build : 0 }));
  choose();
}

/** The running version works, so older ones can go. */
async function alive() {
  if (!active || active.proven) return;
  active = { build: active.build, proven: true };
  await fs.writeFile(note, JSON.stringify(active));
  for (const name of await fs.readdir(versions).catch(() => [])) if (name !== String(active.build)) await fs.rm(path.join(versions, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

let win = null;
const linkIn = (args) => args.find((a) => a.startsWith(`${SCHEME}://`)) ?? null;
let link = linkIn(process.argv);

function open() {
  win = new BrowserWindow({
    width: 1280, height: 720, minWidth: 800, minHeight: 450, show: false, backgroundColor: '#0b1514', autoHideMenuBar: true, title: 'Reincarnate', icon: path.join(__dirname, 'build/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, devTools: !app.isPackaged },
  });
  win.removeMenu();
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // The window shows the game and nothing else.
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://game/')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown' || (key.key !== 'F11' && !(key.alt && key.key === 'Enter'))) return;
    win.setFullScreen(!win.isFullScreen());
    e.preventDefault();
  });
  void win.loadURL(HOME);
}

app.on('second-instance', (_, args) => {
  const url = linkIn(args);
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  if (url) win.webContents.send('link', url);
});
app.on('window-all-closed', () => app.quit());

void app.whenReady().then(() => {
  choose();
  protocol.handle('app', serve);
  session.defaultSession.setPermissionRequestHandler((_, what, answer) => answer(['pointerLock', 'fullscreen'].includes(what)));
  const mine = (e) => { if (!e.senderFrame?.url.startsWith('app://game/')) throw new Error('Not the game'); };
  const handle = (name, f) => ipcMain.handle(name, (e, arg) => { mine(e); return f(arg); });
  handle('shell', () => SHELL);
  handle('alive', alive);
  handle('link', () => { const url = link; link = null; return url; });
  handle('missing', async (files) => {
    const out = [];
    for (const f of Array.isArray(files) ? files : []) if (!isFile(f) || !(await have(f))) out.push(String(f?.name));
    return out;
  });
  handle('install', async (release) => {
    let told = 0;
    await install(release, (percent) => {
      if (percent - told < 1 && percent < 100) return;
      told = percent;
      win?.webContents.send('progress', percent);
    });
    setTimeout(() => void win?.loadURL(HOME), 200);
  });
  handle('open', (url) => { if (typeof url === 'string' && url.startsWith('https://')) return shell.openExternal(url); });
  open();
});
