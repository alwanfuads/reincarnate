import { Browser } from '@capacitor/browser';
import type { Release, ResourceFile } from './release';

/** What desktop/preload.cjs offers in the Windows version; absent everywhere else. */
export interface DesktopShell {
  shell(): Promise<number>;
  alive(): Promise<void>;
  missing(files: readonly ResourceFile[]): Promise<string[]>;
  /** Fetches what changed and starts the new version. */
  install(release: Pick<Release, 'build' | 'files'>): Promise<void>;
  open(url: string): Promise<void>;
  /** The address the program was started with, once. */
  link(): Promise<string | null>;
  onProgress(f: (percent: number) => void): void;
  onLink(f: (url: string) => void): void;
}
export const desktop = (globalThis as { reincarnateDesktop?: DesktopShell }).reincarnateDesktop;

/** Shows a page in the browser of the device. */
export const openPage = (url: string): Promise<void> => (desktop ? desktop.open(url) : Browser.open({ url }));
