import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { desktop } from './desktop';
import { readRelease, verdict, type Release, type ResourceFile } from './release';

/** True in the apps for Android, iPhone and Windows; the same code without it is the version for development. */
export const IN_APP = import.meta.env.VITE_TARGET === 'app';
export const SITE = 'https://alwanfuads.github.io/reincarnate/';
const PATCHES = (import.meta.env.VITE_PATCH_URL as string | undefined) ?? `${SITE}patch/`;

export type PatchState =
  | { kind: 'checking'; done: number; total: number }
  /** Nothing to do. `online` is false when the website could not be asked. */
  | { kind: 'full'; total: number; online: boolean }
  | { kind: 'broken'; damaged: number; total: number }
  | { kind: 'apk'; release: Release }
  | { kind: 'patch' | 'repair'; release: Release; files: number; bytes: number }
  | { kind: 'loading'; percent: number }
  | { kind: 'failed'; release: Release };

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join('');

/** Checks the game files on the phone, looks for patches, and installs one when the player wants it. */
export class Updater {
  state: PatchState = { kind: 'checking', done: 0, total: 0 };
  version = '';
  onChange: () => void = () => {};

  private set(state: PatchState): void {
    this.state = state;
    this.onChange();
  }

  /** Tells the updater that this version starts. Without it, the next start returns to the one before. */
  async alive(): Promise<void> {
    if (desktop) await desktop.alive();
    else await CapacitorUpdater.notifyAppReady();
  }

  async check(): Promise<void> {
    this.set({ kind: 'checking', done: 0, total: 0 });
    const [here, latest] = await Promise.all([
      fetch('resources.json').then((r) => r.json()).then(readRelease).catch(() => null),
      fetch(`${PATCHES}latest.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(12_000) }).then((r) => r.json()).then(readRelease).catch(() => null),
    ]);
    this.version = here?.version ?? '';
    const shell = desktop ? await desktop.shell().catch(() => 0) : Number((await App.getInfo().catch(() => ({ build: '0' }))).build) || 0;
    const files = here?.files ?? [];
    const damaged = here ? await this.damaged(files) : 1;
    const what = verdict(latest, here?.build ?? 0, shell, damaged, desktop ? 'desktop' : Capacitor.getPlatform() === 'ios' ? 'ios' : 'android');
    if (what === 'full') this.set({ kind: 'full', total: files.length, online: latest !== null });
    else if (what === 'broken') this.set({ kind: 'broken', damaged, total: files.length });
    else if (what === 'apk') this.set({ kind: 'apk', release: latest! });
    else {
      const all = latest!.files.map((f) => f.name);
      const names = new Set(await (desktop ? desktop.missing(latest!.files)
        : CapacitorUpdater.getMissingBundleFiles({ manifest: entries(latest!) }).then((r) => r.missing.flatMap((m) => m.file_name ?? []))).catch(() => all));
      const bytes = latest!.files.reduce((sum, f) => sum + (names.has(f.name) ? f.size : 0), 0);
      this.set({ kind: what, release: latest!, files: names.size, bytes });
    }
  }

  /** Reads every file once and compares its fingerprint. One at a time, so the lobby stays smooth. */
  private async damaged(files: readonly ResourceFile[]): Promise<number> {
    let bad = 0;
    for (const [i, f] of files.entries()) {
      this.set({ kind: 'checking', done: i, total: files.length });
      const ok = await fetch(f.name).then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-256', b)).then((h) => hex(h) === f.hash).catch(() => false);
      if (!ok) bad++;
    }
    return bad;
  }

  /** Fetches the changed files only, then restarts into the new version. */
  async install(release: Release): Promise<void> {
    this.set({ kind: 'loading', percent: 0 });
    if (desktop) {
      desktop.onProgress((percent) => { if (this.state.kind === 'loading') this.set({ kind: 'loading', percent }); });
      await desktop.install({ build: release.build, files: release.files }).catch((e: unknown) => {
        console.warn('Patch failed', e);
        this.set({ kind: 'failed', release });
      });
      return;
    }
    const watch = await CapacitorUpdater.addListener('updaterEvent', (e) => {
      if (e.type === 'download') this.set({ kind: 'loading', percent: e.data.percent });
    });
    try {
      const bundle = await CapacitorUpdater.download({ url: `${PATCHES}latest.json`, version: `${release.version}-${release.build}`, manifest: entries(release) });
      await CapacitorUpdater.set({ id: bundle.id });
    } catch (e) {
      console.warn('Patch failed', e);
      this.set({ kind: 'failed', release });
    } finally {
      void watch.remove();
    }
  }
}

/** Addresses are built here from checked fingerprints, never taken from the network. */
const entries = (r: Release) => r.files.map((f) => ({ file_name: f.name, file_hash: f.hash, download_url: `${PATCHES}files/${f.hash}` }));
