import { describe, expect, it } from 'vitest';
import { megabytes, readRelease, verdict } from '../src/app/release';

const file = { name: 'index.html', hash: 'a'.repeat(64), size: 10 };
const good = { build: 5, version: '0.5.0', date: '2027-01-01', minApk: 1, minIos: 1, minDesktop: 1, notes: { id: ['Baru'], en: ['New'] }, files: [file] };

describe('release', () => {
  it('reads what the release script writes', () => expect(readRelease(JSON.parse(JSON.stringify(good)))).toEqual(good));
  it('refuses anything odd', () => {
    const odd: unknown[] = [null, 'x', {}, { ...good, build: '5' }, { ...good, files: [] }, { ...good, files: [null] }, { ...good, files: [{ ...file, hash: 'zz' }] },
      ...['../index.html', '/etc/hosts', 'a/../../b', 'https://x/y', 'a//b', '.env'].map((name) => ({ ...good, files: [file, { ...file, name }] }))];
    for (const v of odd) expect(readRelease(v)).toBeNull();
  });
  it('keeps notes to plain lines', () => expect(readRelease({ ...good, notes: { id: ['a', 3, null] } })?.notes).toEqual({ id: ['a'], en: [] }));
  it('offers the right thing', () => {
    expect(verdict(good, 4, 1, 0)).toBe('patch');
    expect(verdict({ ...good, minApk: 2 }, 4, 1, 0)).toBe('apk');
    expect(verdict({ ...good, minApk: 2 }, 4, 1, 0, 'desktop')).toBe('patch');
    expect(verdict({ ...good, minDesktop: 2 }, 4, 1, 0, 'desktop')).toBe('apk');
    expect(verdict(good, 5, 1, 0)).toBe('full');
    expect(verdict(good, 5, 1, 2)).toBe('repair');
    // An older site, or none at all, must never offer a way back.
    expect(verdict(good, 6, 1, 0)).toBe('full');
    expect(verdict(good, 6, 1, 1)).toBe('broken');
    expect(verdict(null, 5, 1, 0)).toBe('full');
  });
  it('writes sizes the way the language does', () => expect([megabytes(1_250_000, 'id'), megabytes(1_250_000, 'en')]).toEqual(['1,3 MB', '1.3 MB']));
});
