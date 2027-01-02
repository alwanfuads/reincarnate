import { createRng, damp, lerp, type HeroId } from '@reincarnate/shared';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Group, Mesh, MeshLambertMaterial, Points, SRGBColorSpace, ShaderMaterial,
} from 'three';
import { G, patchMaterial } from './uniforms';

type Pen = CanvasRenderingContext2D;
interface Design { night: string; heart: string; rim: string; gold: string; spark: string; paint: (c: Pen, rng: () => number) => void }

const SIZE = 768;
const H = SIZE / 2;
const TAU = Math.PI * 2;
const GOLD = '#d9b15c';

/** Runs `draw` n times around the crown, each time facing outwards along +x. */
function around(c: Pen, n: number, draw: (k: number) => void, turn = 0): void {
  for (let k = 0; k < n; k++) {
    c.save();
    c.rotate(turn + (k / n) * TAU);
    draw(k);
    c.restore();
  }
}
/** A petal or flame from (a, 0) to (b, 0), `w` wide, its tip bent by `bend`. */
function petal(c: Pen, a: number, b: number, w: number, bend = 0): void {
  c.beginPath();
  c.moveTo(a, 0);
  c.bezierCurveTo(lerp(a, b, 0.3), -w, lerp(a, b, 0.75), -w * 0.8 + bend * 0.6, b, bend);
  c.bezierCurveTo(lerp(a, b, 0.7), w * 0.7 + bend * 0.5, lerp(a, b, 0.25), w, a, 0);
  c.fill();
}
function star(c: Pen, x: number, y: number, r: number): void {
  c.beginPath();
  for (let k = 0; k < 8; k++) c.lineTo(x + Math.cos((k * TAU) / 8) * (k % 2 ? r * 0.28 : r), y + Math.sin((k * TAU) / 8) * (k % 2 ? r * 0.28 : r));
  c.fill();
}
function blossom(c: Pen, x: number, y: number, r: number, fill: string): void {
  c.save();
  c.translate(x, y);
  c.fillStyle = fill;
  around(c, 5, () => petal(c, r * 0.1, r, r * 0.42));
  c.fillStyle = GOLD;
  around(c, 5, () => { c.beginPath(); c.arc(r * 0.34, 0, r * 0.06, 0, TAU); c.fill(); }, 0.63);
  c.restore();
}
/** A curled cloud of the old paintings. */
function cloud(c: Pen, x: number, y: number, r: number): void {
  c.beginPath();
  for (const [dx, k] of [[0, 1], [1.5, 0.72], [-1.45, 0.66]] as const) {
    c.moveTo(x + dx * r + r * k, y);
    c.arc(x + dx * r, y, r * k, 0, -Math.PI * 1.25, true);
    c.arc(x + dx * r, y, r * k * 0.5, Math.PI * 0.75, -Math.PI * 0.6, true);
  }
  c.moveTo(x - r * 2.6, y + r * 0.1);
  c.quadraticCurveTo(x, y + r * 0.5, x + r * 2.8, y + r * 0.05);
  c.stroke();
}

/** Every traveller carries an umbrella of their own story. */
const DESIGNS: Record<HeroId, Design> = {
  // The star map of the lost sect: a moon, the Dipper, and clouds below.
  swordswoman: {
    night: '#0d1538', heart: '#1b2a66', rim: '#3a4f9e', gold: '#e3c176', spark: '#a9c4ff',
    paint(c, rng) {
      for (let k = 0; k < 210; k++) {
        const [a, r] = [rng() * TAU, H * (0.2 + rng() * 0.66)];
        c.fillStyle = rng() < 0.25 ? '#f3dc9c' : '#cfdcff';
        star(c, Math.cos(a) * r, Math.sin(a) * r, 1.6 + rng() ** 4 * 9);
      }
      c.strokeStyle = c.fillStyle = '#f0d592';
      c.lineWidth = 2;
      around(c, 3, () => {
        const way = [[0.3, -0.18], [0.42, -0.1], [0.5, 0.02], [0.6, 0.06], [0.64, 0.2], [0.78, 0.18], [0.76, 0.02], [0.6, 0.06]].map(([x, y]) => [x! * H, y! * H] as const);
        c.beginPath();
        for (const [x, y] of way) c.lineTo(x, y);
        c.stroke();
        for (const [x, y] of way) star(c, x, y, 11);
      });
      around(c, 3, () => {
        c.fillStyle = '#f5e3b0';
        c.beginPath();
        c.arc(H * 0.56, 0, H * 0.13, 0.908, TAU - 0.908);
        c.arc(H * 0.6, 0, H * 0.11, TAU - 1.199, 1.199, true);
        c.fill();
      }, TAU / 6);
      c.strokeStyle = '#8ea6e6';
      c.lineWidth = 2.6;
      around(c, 12, () => { c.rotate(Math.PI / 2); cloud(c, 0, -H * 0.82, 15); });
    },
  },
  // The eclipse that turned his hair white: a dark sun in a ring of fire, and lilies of the dead.
  swordsman: {
    night: '#0c0a0d', heart: '#1c1418', rim: '#2a1a1e', gold: '#c23a2f', spark: '#ff5a3c',
    paint(c, rng) {
      const glow = c.createRadialGradient(0, 0, H * 0.24, 0, 0, H * 0.62);
      glow.addColorStop(0, '#e8452b');
      glow.addColorStop(0.25, '#9c1c1a');
      glow.addColorStop(1, 'rgba(60,8,12,0)');
      c.fillStyle = glow;
      c.beginPath();
      c.arc(0, 0, H * 0.62, 0, TAU);
      c.fill();
      // Flames torn off by the wind, all one way.
      for (let k = 0; k < 46; k++) {
        c.save();
        c.rotate(rng() * TAU);
        c.fillStyle = ['#d8341f', '#8d1517', '#f0683a', '#5a0d12'][k & 3]!;
        petal(c, H * 0.25, H * (0.38 + rng() * 0.24), 5 + rng() * 9, 20 + rng() * 34);
        c.restore();
      }
      c.fillStyle = '#070507';
      c.beginPath();
      c.arc(0, 0, H * 0.27, 0, TAU);
      c.fill();
      around(c, 6, (k) => {
        c.translate(H * 0.74, 0);
        c.lineCap = 'round';
        c.strokeStyle = '#d32c26';
        for (let p = 0; p < 11; p++) {
          const a = (p / 11) * TAU;
          const r = H * (k % 2 ? 0.1 : 0.13);
          c.lineWidth = 3.4;
          c.beginPath();
          c.moveTo(0, 0);
          c.quadraticCurveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, Math.cos(a + 0.55) * r, Math.sin(a + 0.55) * r);
          c.stroke();
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(0, 0);
          c.quadraticCurveTo(Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2, Math.cos(a - 0.3) * r * 1.35, Math.sin(a - 0.3) * r * 1.35);
          c.stroke();
        }
      });
    },
  },
  // The nine tails of the fox that guards the shrine, and its cherry blossoms.
  archer: {
    night: '#7c1518', heart: '#a8231f', rim: '#c9382b', gold: '#f0c869', spark: '#ffc4cf',
    paint(c, rng) {
      around(c, 9, () => {
        for (const [w, tone, to] of [[56, '#f3dfc0', 0.8], [38, '#fff7ea', 0.77], [12, '#e8b85a', 0.66]] as const) {
          c.fillStyle = tone;
          petal(c, H * 0.17, H * to, w, 118);
        }
        c.fillStyle = '#d9482f';
        c.save();
        c.translate(H * 0.8, 118);
        c.rotate(0.85);
        petal(c, -H * 0.13, H * 0.005, 12, 7);
        c.restore();
      });
      c.fillStyle = '#f0c869';
      c.beginPath();
      c.arc(0, 0, H * 0.16, 0, TAU);
      c.fill();
      c.fillStyle = '#a8231f';
      around(c, 9, () => petal(c, H * 0.03, H * 0.145, 9, 9));
      for (let k = 0; k < 22; k++) {
        const [a, r] = [rng() * TAU, H * (0.5 + rng() * 0.36)];
        blossom(c, Math.cos(a) * r, Math.sin(a) * r, 10 + rng() * 15, rng() < 0.5 ? '#ffd3da' : '#f8a9b8');
      }
    },
  },
  // Fern fronds unrolling out of the crown, with the flowers of her meadow between them.
  wanderer: {
    night: '#16351f', heart: '#2b5a30', rim: '#6d9a48', gold: '#e8d58c', spark: '#d6ff9a',
    paint(c, rng) {
      around(c, 9, (k) => {
        c.strokeStyle = c.fillStyle = k % 3 ? '#a9cf6c' : '#dbe9a0';
        c.lineWidth = 3;
        const at = (t: number) => [H * lerp(0.13, 0.84, t), Math.sin(t * 2.6) * 34] as const;
        c.beginPath();
        for (let t = 0; t <= 1; t += 0.05) c.lineTo(...at(t));
        c.stroke();
        for (let t = 0.08; t < 1; t += 0.058) {
          const [x, y] = at(t);
          for (const s of [-1, 1]) {
            c.save();
            c.translate(x, y);
            c.rotate(s * 1.05 + Math.cos(t * 2.6) * 0.2);
            petal(c, 0, 44 * Math.sin(Math.PI * (0.16 + t * 0.8)) + 5, 5.4, s * 5);
            c.restore();
          }
        }
      });
      around(c, 9, (k) => {
        blossom(c, H * 0.7, 0, 22, k % 2 ? '#fff6e2' : '#f6d3e0');
        blossom(c, H * 0.52, 12, 11, '#fff6e2');
        for (let i = 0; i < 5; i++) { c.fillStyle = '#f4e6a4'; c.beginPath(); c.arc(H * (0.36 + rng() * 0.5), (rng() - 0.5) * 50, 2.4, 0, TAU); c.fill(); }
      }, TAU / 18 + 0.05);
    },
  },
  // A lotus in full bloom, and the moon waxing and waning around it.
  priestess: {
    night: '#1d1a4c', heart: '#3a3384', rim: '#8d86d8', gold: '#e6d8a8', spark: '#d8ccff',
    paint(c) {
      for (const [n, a, b, w, tone, edge, turn] of [
        [12, 0.2, 0.64, 44, '#6a62c0', '#cfc9ff', 0], [12, 0.15, 0.52, 38, '#9a92e4', '#efeaff', TAU / 24], [8, 0.1, 0.38, 34, '#cbc4ff', '#ffffff', 0], [8, 0.05, 0.24, 20, '#f7efd2', '#e6c877', TAU / 16],
      ] as const) around(c, n, () => {
        c.fillStyle = tone;
        petal(c, H * a, H * b, w);
        c.strokeStyle = edge;
        c.lineWidth = 2;
        c.stroke();
        c.beginPath();
        c.moveTo(H * (a + 0.05), 0);
        c.lineTo(H * (b - 0.06), 0);
        c.stroke();
      }, turn);
      around(c, 12, (k) => {
        const [x, r] = [H * 0.76, H * 0.055];
        c.fillStyle = '#4b439c';
        c.beginPath();
        c.arc(x, 0, r, 0, TAU);
        c.fill();
        c.fillStyle = '#fbf3d6';
        const full = Math.cos((k / 12) * TAU);
        c.beginPath();
        c.arc(x, 0, r, -Math.PI / 2, Math.PI / 2, k > 6);
        c.ellipse(x, 0, r * Math.abs(full), r, 0, Math.PI / 2, -Math.PI / 2, (full < 0) === k > 6);
        c.fill();
        c.fillStyle = '#e6d8a8';
        c.rotate(TAU / 24);
        star(c, x, 0, 8);
      });
    },
  },
};

const papers = new Map<HeroId, CanvasTexture>();
/** The painted paper, seen from above. Painted once for every kind. */
function paper(id: HeroId): CanvasTexture {
  const have = papers.get(id);
  if (have) return have;
  const d = DESIGNS[id];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  // Painted by the processor: this many strokes on the graphics chip brought the Android emulator down.
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  const rng = createRng(7);
  c.translate(H, H);
  const wash = c.createRadialGradient(0, 0, 0, 0, 0, H);
  wash.addColorStop(0, d.night);
  wash.addColorStop(0.45, d.heart);
  wash.addColorStop(0.86, d.rim);
  wash.addColorStop(1, d.night);
  c.fillStyle = wash;
  c.fillRect(-H, -H, SIZE, SIZE);
  // Long fibres in the paper, blotted by oil.
  for (let k = 0; k < 900; k++) {
    const [x, y, a] = [(rng() - 0.5) * SIZE, (rng() - 0.5) * SIZE, rng() * TAU];
    c.strokeStyle = k & 1 ? 'rgba(255,246,220,0.05)' : 'rgba(0,0,0,0.07)';
    c.lineWidth = 0.6 + rng() * 1.6;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20, x + Math.cos(a + 0.5) * 38, y + Math.sin(a + 0.5) * 38);
    c.stroke();
  }
  c.save();
  d.paint(c, rng);
  c.restore();
  // The border: a dark band of waves between two threads of gold.
  c.strokeStyle = d.night;
  c.lineWidth = H * 0.085;
  c.beginPath();
  c.arc(0, 0, H * 0.935, 0, TAU);
  c.stroke();
  c.strokeStyle = d.gold;
  for (const [r, w] of [[0.89, 3], [0.985, 9], [0.125, 3]] as const) {
    c.lineWidth = w;
    c.beginPath();
    c.arc(0, 0, H * r, 0, TAU);
    c.stroke();
  }
  c.lineWidth = 2;
  around(c, 48, () => { for (const r of [13, 8]) { c.beginPath(); c.arc(H * 0.962, 0, r, Math.PI * 0.5, Math.PI * 1.5); c.stroke(); } });
  // The ribs show through.
  around(c, RIBS, () => { c.fillStyle = 'rgba(20,10,6,0.34)'; c.fillRect(H * 0.05, -1.5, H, 3); });
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  papers.set(id, t);
  return t;
}

const RIBS = 16;
const COLS = RIBS * 2;
const RINGS = 7;
const LENGTH = 1.2;
/** How far the ribs swing out from the shaft, shut and open. */
const [SHUT, WIDE] = [0.075, 1.24];
const TASSELS = 8;

/** An oiled-paper umbrella whose ribs, struts and pleats really fold. The origin is where the hand holds the shaft. */
export class Umbrella {
  readonly group = new Group();
  private readonly cloth = new BufferGeometry();
  private readonly frame = new BufferGeometry();
  private readonly sparks: Points;
  private readonly age = { value: 9 };
  private readonly still: number;
  /** Heights along the shaft, measured from the crown. */
  private readonly lathe: readonly number[];
  private open = 0;
  private rate = 0;
  private spin = 0;
  private whirl = 0;
  private held = false;
  private time = 0;

  constructor(id: HeroId) {
    const d = DESIGNS[id];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= COLS; i++) for (let k = 0; k <= RINGS; k++) {
      const a = (i / COLS) * TAU;
      uv.push(0.5 + (Math.cos(a) * k) / RINGS / 2, 0.5 + (Math.sin(a) * k) / RINGS / 2);
      if (i === COLS || k === RINGS) continue;
      const v = i * (RINGS + 1) + k;
      idx.push(v, v + 1, v + RINGS + 2, v, v + RINGS + 2, v + RINGS + 1);
    }
    this.cloth.setAttribute('position', new BufferAttribute(new Float32Array((uv.length / 2) * 3), 3));
    this.cloth.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    this.cloth.setIndex(idx);
    const map = paper(id);
    // Daylight falls through oiled paper.
    const sheet = new Mesh(this.cloth, patchMaterial(new MeshLambertMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, side: DoubleSide }), { key: 'character' }));
    sheet.castShadow = true;

    // Shaft and finial, turned on a lathe, then the struts and tassels that move.
    const [pos, col, at]: [number[], number[], number[]] = [[], [], []];
    const [wood, gold, silk] = [new Color('#4a2c1c'), new Color(d.gold), new Color(d.spark).lerp(new Color(d.gold), 0.35)];
    const PROFILE: readonly (readonly [number, number, Color])[] = [[0, -1.27, gold], [0.022, -1.25, gold], [0.02, -1.19, gold], [0.013, -1.18, wood], [0.013, 0, wood], [0.045, 0, gold], [0.03, 0.035, gold], [0.014, 0.05, gold], [0.026, 0.085, gold], [0, 0.14, gold]];
    for (const [r, y, tone] of PROFILE) for (let k = 0; k < 7; k++) {
      pos.push(Math.cos((k / 7) * TAU) * r, y, Math.sin((k / 7) * TAU) * r);
      col.push(tone.r, tone.g, tone.b);
    }
    for (let j = 0; j < PROFILE.length - 1; j++) for (let k = 0; k < 7; k++) {
      const [a, b, n, m] = [j * 7 + k, j * 7 + ((k + 1) % 7), (j + 1) * 7 + k, (j + 1) * 7 + ((k + 1) % 7)];
      at.push(a, n, b, b, n, m);
    }
    this.still = pos.length / 3;
    this.lathe = pos.filter((_, i) => i % 3 === 1);
    for (let k = 0; k < RIBS + TASSELS; k++) {
      const v = pos.length / 3;
      for (let i = 0; i < 4; i++) { pos.push(0, 0, 0); (k < RIBS ? wood : silk).toArray(col, col.length); }
      at.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    this.frame.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    this.frame.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    this.frame.setIndex(at);
    const sticks = new Mesh(this.frame, patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { key: 'character' }));

    const seeds = new BufferGeometry();
    const rng = createRng(3);
    seeds.setAttribute('position', new BufferAttribute(Float32Array.from({ length: 34 * 3 }, () => rng()), 3));
    this.sparks = new Points(seeds, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uAge: this.age, uTint: { value: new Color(d.spark) }, uScreen: G.uScreen },
      vertexShader: /* glsl */ `
        uniform float uAge; uniform vec2 uScreen; varying float vGlow;
        void main() {
          float t = clamp(uAge * (0.75 + position.y * 0.5), 0.0, 1.0);
          float out1 = 1.0 - (1.0 - t) * (1.0 - t);
          float a = position.x * 6.2832 + out1 * (1.6 + position.z);
          float r = mix(0.35, 1.25 + position.z * 0.55, out1);
          vec4 p = modelViewMatrix * vec4(cos(a) * r, 0.55 + (position.y - 0.4) * 0.5 - t * t * 0.55, sin(a) * r, 1.0);
          vGlow = (1.0 - t) * smoothstep(0.0, 0.12, t);
          gl_PointSize = uScreen.y * (0.018 + position.z * 0.03) / -p.z;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint; varying float vGlow;
        void main() {
          vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
          float s = max(0.0, 1.0 - length(q)) * 0.5 + max(0.0, 1.0 - (q.x * q.y * 26.0 + max(q.x, q.y)));
          gl_FragColor = vec4(uTint * s * vGlow, 1.0);
        }`,
    }));
    for (const o of [sheet, sticks, this.sparks]) { o.frustumCulled = false; this.group.add(o); }
    this.group.visible = false;
  }

  /** `want`: whether it should be open. It springs open with a whirl, and folds down with a twist. */
  update(want: boolean, dt: number): void {
    if (want !== this.held) {
      this.held = want;
      this.whirl = want ? 15 : -11;
      if (want) this.age.value = 0;
    }
    if (!want && this.open < 0.03) {
      this.open = this.rate = 0;
      this.group.visible = false;
      return;
    }
    const step = Math.min(dt, 0.04);
    for (let k = 0; k < 2; k++) {
      this.rate += ((want ? 1 : -0.04) - this.open) * (want ? 190 : 150) * (step / 2) - this.rate * (want ? 13 : 21) * (step / 2);
      this.open = Math.max(0, this.open + this.rate * (step / 2));
    }
    this.time += step;
    this.age.value += step * 1.15;
    this.whirl = lerp(this.whirl, want ? 0.35 : 0, damp(want ? 3.4 : 5, step));
    this.spin += this.whirl * step;
    this.group.visible = true;
    this.sparks.visible = this.age.value < 1.4;
    this.shape();
  }

  private shape(): void {
    const o = Math.min(this.open, 1.13);
    const fold = Math.min(o, 1);
    // It is drawn upwards out of the fist, then settles overhead.
    const crown = lerp(1.24, 0.9, fold);
    const grown = Math.min(1, this.open * 7 + 0.1);
    const angle = lerp(SHUT, WIDE, o);
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const p = this.cloth.getAttribute('position') as BufferAttribute;
    for (let i = 0; i <= COLS; i++) {
      const pleat = i % 2;
      const a = ((i % COLS) / COLS) * TAU + this.spin;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      for (let k = 0; k <= RINGS; k++) {
        const s = k / RINGS;
        const reach = s * LENGTH * grown;
        // Paper sags between the ribs; shut, it tucks in between them.
        const r = reach * (sin + 0.02) * (pleat ? lerp(0.32, 0.965, fold) : 1);
        const flutter = Math.sin(this.time * 8 + i * 1.7) * 0.009 * s ** 3 * fold;
        const y = crown - reach * cos + Math.sin(s * Math.PI) * 0.055 * fold + s ** 5 * 0.05 * fold - (pleat ? 0.022 * s * fold : 0) + flutter;
        p.setXYZ(i * (RINGS + 1) + k, ca * r, y, sa * r);
      }
    }
    p.needsUpdate = true;
    this.cloth.computeVertexNormals();

    const f = this.frame.getAttribute('position') as BufferAttribute;
    for (let v = 0; v < this.still; v++) f.setY(v, this.lathe[v]! + crown);
    const runner = crown - lerp(0.68, 0.34, fold) * grown;
    for (let k = 0; k < RIBS; k++) {
      const a = (k / RIBS) * TAU + this.spin;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      const mid = LENGTH * 0.5 * grown;
      const v = this.still + k * 4;
      for (const [n, r, y] of [[0, 0.018, runner], [2, mid * sin, crown - mid * cos + 0.045 * fold]] as const) for (const w of [-1, 1]) {
        f.setXYZ(v + n + (w > 0 ? 1 : 0), ca * r - sa * w * 0.007, y, sa * r + ca * w * 0.007);
      }
    }
    for (let k = 0; k < TASSELS; k++) {
      const a = (k / TASSELS) * TAU + this.spin;
      const [r, y] = [LENGTH * (sin + 0.02) * grown, crown - LENGTH * cos * grown + 0.05 * fold];
      // They trail behind the turn.
      const lag = a - this.whirl * 0.035 + Math.sin(this.time * 3 + k) * 0.03;
      const v = this.still + (RIBS + k) * 4;
      for (const [n, b, rr, yy, w] of [[0, a, r, y, 0.006], [2, lag, r * 1.01, y - 0.17 * grown, 0.019]] as const) for (const q of [-1, 1]) {
        f.setXYZ(v + n + (q > 0 ? 1 : 0), Math.cos(b) * rr - Math.sin(b) * q * w, yy, Math.sin(b) * rr + Math.cos(b) * q * w);
      }
    }
    f.needsUpdate = true;
    this.frame.computeVertexNormals();
  }

  dispose(): void {
    for (const o of this.group.children as Mesh[]) {
      o.geometry.dispose();
      (o.material as MeshLambertMaterial).dispose();
    }
  }
}
