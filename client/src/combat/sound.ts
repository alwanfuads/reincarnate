import type { HeroId } from '@reincarnate/shared';
import cues from './cues.json';
import effects from './effects.json';
import steps from './steps.json';

/** Recorded footsteps, water and handiwork, each in a few takes. */
type Take = keyof typeof steps;
type Base<T> = T extends `${infer B}-${0 | 1 | 2 | 3}` ? B : T;
export type Step = Base<Take>;
export type Effect = Base<keyof typeof effects>;
export interface Cue { group: string; at: number; for: number; ja: string; id: string; en: string }
const LINES = cues as Record<HeroId, Cue[]>;
const takesOf = <T extends string>(cuts: object): Map<T, [number, number][]> => {
  const all = new Map<T, [number, number][]>();
  for (const [name, cut] of Object.entries(cuts)) {
    const base = name.replace(/-\d$/, '') as T;
    all.set(base, [...(all.get(base) ?? []), cut as [number, number]]);
  }
  return all;
};
const FILES = { steps: takesOf<Step>(steps), effects: takesOf<Effect>(effects) };
/** A line that could not start within this time has missed its moment. */
const PATIENCE = 2500;

/**
 * Plays voices and effects. Each file holds many sounds in a row, so a phone opens three files
 * instead of seventy. Browsers only allow sound after a touch or key press: call `wake` from one.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private readonly files = new Map<string, Promise<AudioBuffer | null>>();
  private readonly speaking = new Map<object, { node: AudioBufferSourceNode; gain: GainNode }>();
  private readonly last = new Map<string, number>();
  private volume = 1;

  /** `base` is the folder that holds `voice/`. */
  constructor(private readonly base: string) {}

  get on(): boolean { return this.volume > 0; }
  set on(v: boolean) {
    this.volume = v ? 1 : 0;
    if (this.ctx) this.out?.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  wake(hero?: HeroId): void {
    if (!this.ctx) {
      // Missing on a few old browsers; everything else works without it.
      if (typeof AudioContext === 'undefined') return;
      this.ctx = new AudioContext();
      const press = this.ctx.createDynamicsCompressor();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.volume;
      this.out.connect(press).connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    void this.file('effects');
    void this.file('steps');
    if (hero) void this.file(hero);
  }

  /** Silence while the page is out of sight. */
  sleep(): void { void this.ctx?.suspend().catch(() => {}); }

  private file(name: string): Promise<AudioBuffer | null> {
    const have = this.files.get(name);
    if (have) return have;
    const ctx = this.ctx!;
    const load = fetch(`${this.base}voice/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
      .then((d) => ctx.decodeAudioData(d))
      .catch((e: unknown) => {
        console.warn(`Could not load the sounds "${name}"`, e);
        this.files.delete(name);
        return null;
      });
    this.files.set(name, load);
    return load;
  }

  private start(buffer: AudioBuffer, at: number, seconds: number, gain: number, rate: number): { node: AudioBufferSourceNode; gain: GainNode } {
    const ctx = this.ctx!;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    node.connect(g).connect(this.out!);
    node.start(0, at, seconds);
    return { node, gain: g };
  }

  effect(name: Effect, gain = 1, rate = 1): void { this.take('effects', name, FILES.effects.get(name)!, gain, rate); }
  step(name: Step, gain = 1, rate = 1): void { this.take('steps', name, FILES.steps.get(name)!, gain, rate); }

  /** A recorded sound, never the same take twice in a row. */
  private take(file: keyof typeof FILES, name: string, takes: readonly [number, number][], gain: number, rate: number): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.on || gain < 0.02) return;
    const key = `${file} ${name}`;
    const before = this.last.get(key) ?? -1;
    const pick = takes.length < 2 ? 0 : (before + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
    this.last.set(key, pick);
    const asked = performance.now();
    void this.file(file).then((b) => {
      if (!b || performance.now() - asked > 250) return;
      const [at, seconds] = takes[pick]!;
      // No two alike: the ear notices repetition at once.
      this.start(b, at, seconds, gain * (0.85 + Math.random() * 0.3), rate * (0.94 + Math.random() * 0.12));
    });
  }

  /** Lets a hero say one of their lines of a kind, and returns it for the subtitles. `who` interrupts only themselves. */
  say(hero: HeroId, group: string, who: object = this, gain = 1): Cue | null {
    const all = LINES[hero].filter((c) => c.group === group);
    if (!all.length) return null;
    const key = `${hero} ${group}`;
    const before = this.last.get(key);
    // Steps to another line than last time.
    const pick = before === undefined ? Math.floor(Math.random() * all.length) : (before + 1 + Math.floor(Math.random() * Math.max(1, all.length - 1))) % all.length;
    this.last.set(key, pick);
    const cue = all[pick]!;
    if (!this.ctx || !this.on) return cue;
    const asked = performance.now();
    void this.file(hero).then((b) => {
      if (!b || this.ctx?.state !== 'running' || performance.now() - asked > PATIENCE) return;
      const old = this.speaking.get(who);
      if (old) {
        old.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
        old.node.stop(this.ctx.currentTime + 0.12);
      }
      const now = this.start(b, cue.at, cue.for, gain * 1.15, 1);
      this.speaking.set(who, now);
      now.node.onended = () => { if (this.speaking.get(who) === now) this.speaking.delete(who); };
    });
    return cue;
  }
}
