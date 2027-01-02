import type { Lang } from '../ui/i18n';

export interface ResourceFile { name: string; hash: string; size: number }
/** What tools/release.mjs writes: `resources.json` inside every build, `latest.json` on the website. */
export interface Release {
  build: number;
  version: string;
  date: string;
  /** Oldest APK this patch runs on. */
  minApk: number;
  /** The same for the iPhone app and the Windows program. */
  minIos: number;
  minDesktop: number;
  notes: Record<Lang, string[]>;
  files: ResourceFile[];
}

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const lines = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(0, 20) : []);
/** Relative, without tricks that could leave the folder. */
const isName = (v: unknown): v is string => typeof v === 'string' && /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(v) && !v.includes('..');

/** Checks a release from the network. Null when anything about it is off. */
export function readRelease(v: unknown): Release | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (!isCount(r.build) || !isCount(r.minApk) || typeof r.version !== 'string' || typeof r.date !== 'string' || !Array.isArray(r.files)) return null;
  const files = r.files as Record<string, unknown>[];
  const sound = files.every((f) => typeof f === 'object' && f !== null && isName(f.name) && isCount(f.size) && typeof f.hash === 'string' && /^[0-9a-f]{64}$/.test(f.hash));
  if (!sound || !files.some((f) => f.name === 'index.html')) return null;
  const notes = (r.notes ?? {}) as Record<string, unknown>;
  return {
    build: r.build, version: r.version.slice(0, 20), date: r.date.slice(0, 10), minApk: r.minApk, minIos: isCount(r.minIos) ? r.minIos : 1, minDesktop: isCount(r.minDesktop) ? r.minDesktop : 1, notes: { id: lines(notes.id), en: lines(notes.en) },
    files: files.map(({ name, hash, size }) => ({ name, hash, size }) as ResourceFile),
  };
}

export type Place = 'android' | 'ios' | 'desktop';
const NEEDS = { android: 'minApk', ios: 'minIos', desktop: 'minDesktop' } as const;
/** What to offer. `app` is the number of the installed program itself. `damaged` counts local files that are missing or changed. */
export function verdict(latest: Release | null, build: number, app: number, damaged: number, place: Place = 'android'): 'apk' | 'patch' | 'repair' | 'full' | 'broken' {
  if (latest && latest.build > build) return latest[NEEDS[place]] > app ? 'apk' : 'patch';
  if (damaged === 0) return 'full';
  // Files can only be fetched for the build that is online now.
  return latest?.build === build ? 'repair' : 'broken';
}

export const megabytes = (bytes: number, lang: Lang): string =>
  `${(bytes / 1e6).toLocaleString(lang, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
