import { CELL, ROOM_Y, homeBricks, homeSeats, type Brick, type Home, type Piece, type PieceKind } from './homes';
import { LOTS } from './river-valley';
import { BOREAL, HOUSES, INFERNO, PALACE, outOfSite } from './realms';
import { HALLS, toWorld } from './sanctuary';
import { PAGODA, SEATS, TEAHOUSE, heightAt, type Seat } from './terrain';

/**
 * The insides of the old buildings. Each room is furnished like a player's house, but lies far above its building;
 * the door leads from one to the other. So the same rules carry both, and only one of them has to be drawn.
 */
export type RoomStyle = 'palace' | 'house' | 'hut';
export interface Portal { x: number; y: number; z: number; yaw: number }
export interface Room {
  /** Its name for the translations. */
  id: 'throne' | 'chamber' | 'forge' | 'tower' | 'manor' | 'cottage' | 'hut' | 'teahouse';
  style: RoomStyle;
  /** Size in squares; the door is in the middle of the far side (+z). */
  w: number;
  d: number;
  tall: number;
  /** Square (0, 0) is the corner at -x, -z. */
  home: Home;
  /** Where one stands in front of the building, and behind its door. */
  outside: Portal;
  inside: Portal;
  /** Where one arrives: a few steps into the room, so that there is space to look around. */
  entry: Portal;
}

type Row = readonly [k: PieceKind, i: number, j: number, r?: number];
interface Layout { id: Room['id']; style: RoomStyle; w: number; d: number; tall: number; rows: readonly Row[] }
const along = (k: PieceKind, i: number, from: number, to: number, r = 0): Row[] => Array.from({ length: to - from + 1 }, (_, n) => [k, i, from + n, r]);
const across = (k: PieceKind, j: number, from: number, to: number, r = 0): Row[] => Array.from({ length: to - from + 1 }, (_, n) => [k, from + n, j, r]);

const LAYOUT = {
  // A throne at the end of a long hall, with a bedchamber on one side and the kitchen on the other.
  throne: {
    id: 'throne', style: 'palace', w: 9, d: 9, tall: 5.4, rows: [
      ['throne', 4, 1], ...along('rug', 4, 2, 7), ['lamp', 3, 1, 1], ['lamp', 5, 1, 0],
      ...along('wall', 3, 0, 1), ['door', 3, 2], ...across('wall', 3, 0, 2, 1), ['bed', 0, 1], ['shelf', 1, 0], ['lamp', 0, 0, 3], ['rug', 1, 1], ['chair', 2, 0], ['table', 0, 2, 1],
      ...along('wall', 6, 0, 1), ['door', 6, 2], ...across('wall', 3, 6, 8, 1), ['range', 6, 0], ['kitchen', 7, 0], ['shelf', 8, 0], ['table', 8, 2, 1], ['lamp', 8, 1, 0],
      ['table', 1, 5, 1], ['table', 1, 7, 1], ['table', 7, 5, 1], ['table', 7, 7, 1], ['chair', 0, 4, 3], ['chair', 0, 6, 3], ['chair', 8, 4, 1], ['chair', 8, 6, 1],
      ['lamp', 0, 8, 1], ['lamp', 8, 8, 0], ['lamp', 2, 4, 2], ['lamp', 6, 4, 3],
    ],
  },
  chamber: {
    id: 'chamber', style: 'palace', w: 7, d: 5, tall: 3.8, rows: [
      ['bed', 0, 1], ['bed', 6, 1, 2], ['lamp', 0, 0, 3], ['lamp', 6, 0, 2], ['shelf', 1, 0], ['shelf', 5, 0], ['throne', 3, 0], ['rug', 3, 1], ['rug', 3, 2], ['rug', 3, 3],
      ['table', 1, 3, 1], ['table', 5, 3, 1], ['chair', 0, 3, 3], ['chair', 6, 3, 1], ['lamp', 0, 4, 1], ['lamp', 6, 4, 0],
    ],
  },
  forge: {
    id: 'forge', style: 'palace', w: 7, d: 5, tall: 3.8, rows: [
      ['kiln', 0, 0], ['anvil', 1, 1], ['workbench', 2, 0], ['generator', 6, 0], ['lamp', 5, 0, 2], ['kitchen', 4, 0], ['shelf', 3, 0], ['range', 0, 3, 3], ['table', 5, 3, 1], ['chair', 6, 2, 1], ['bed', 1, 4],
      ['lamp', 0, 2, 1], ['lamp', 6, 4, 0], ['lamp', 2, 4, 1],
    ],
  },
  tower: {
    id: 'tower', style: 'palace', w: 5, d: 5, tall: 3.6, rows: [
      ...across('shelf', 0, 0, 4), ['rug', 2, 1], ['rug', 2, 2], ['rug', 2, 3], ['table', 0, 2, 1], ['table', 4, 2, 1], ['chair', 0, 1, 3], ['chair', 4, 1, 1], ['lamp', 0, 4, 1], ['lamp', 4, 4, 0], ['lamp', 0, 0, 1], ['lamp', 4, 0, 0],
    ],
  },
  manor: {
    id: 'manor', style: 'house', w: 7, d: 4, tall: 3, rows: [
      ...along('wall', 2, 0, 0), ['door', 2, 1], ...along('wall', 2, 2, 3), ['bed', 0, 0], ['bed', 0, 3], ['shelf', 1, 0], ['rug', 1, 2], ['lamp', 0, 1, 1],
      ['kitchen', 6, 0], ['range', 5, 0], ['table', 5, 2, 1], ['chair', 2, 0, 0], ['chair', 3, 0, 0], ['workbench', 6, 3, 1], ['lamp', 2, 3, 1], ['lamp', 6, 1, 0],
    ],
  },
  cottage: {
    id: 'cottage', style: 'house', w: 5, d: 3, tall: 2.8, rows: [
      ['bed', 0, 0], ['shelf', 1, 0], ['range', 4, 0], ['kitchen', 3, 0], ['table', 4, 2, 1], ['chair', 0, 2, 3], ['rug', 2, 1], ['lamp', 0, 1, 1], ['lamp', 4, 1, 0],
    ],
  },
  hut: { id: 'hut', style: 'hut', w: 3, d: 3, tall: 2.7, rows: [['bed', 0, 0], ['range', 2, 0], ['table', 2, 2, 1], ['chair', 0, 2, 3], ['lamp', 1, 0, 2]] },
  smithy: { id: 'hut', style: 'hut', w: 3, d: 3, tall: 2.7, rows: [['kiln', 0, 0], ['anvil', 0, 1], ['workbench', 2, 0], ['chair', 2, 2, 1], ['bed', 0, 2], ['lamp', 1, 0, 2]] },
  teahouse: {
    id: 'teahouse', style: 'house', w: 5, d: 4, tall: 3, rows: [
      ['kitchen', 2, 0], ['range', 1, 0], ['shelf', 3, 0], ['table', 0, 1, 1], ['table', 0, 3, 1], ['table', 4, 1, 1], ['table', 4, 3, 1], ['rug', 2, 1], ['rug', 2, 2], ['lamp', 0, 0, 3], ['lamp', 4, 0, 2],
    ],
  },
} as const satisfies Record<string, Layout>;

/** A building whose front looks along `yaw`, with its door at x, z. */
function room(l: Layout, x: number, z: number, outside: Portal): Room {
  const home: Home = {
    x: x - ((l.w - 1) * CELL) / 2, y: ROOM_Y, z: z - ((l.d - 1) * CELL) / 2, yaw: 0,
    pieces: l.rows.map(([k, i, j, r = 0]): Piece => ({ k, i, j, r })),
  };
  const door = Math.floor(l.w / 2);
  const inside: Portal = { x: home.x + door * CELL, y: ROOM_Y + 0.02, z: home.z + (l.d - 1) * CELL + 0.2, yaw: Math.PI };
  return { id: l.id, style: l.style, w: l.w, d: l.d, tall: l.tall, home, outside, inside, entry: { ...inside, z: inside.z - (l.d > 3 ? 2.6 : 2) } };
}
/** Buildings of the sanctuary and its valley all look along their own +z, which is -z in the world. */
const facingSouth = (l: Layout, x: number, z: number, front: number, y?: number): Room => {
  const [wx, wz] = toWorld(x, z);
  const [ox, oz] = toWorld(x, z + front);
  return room(l, wx, wz, { x: ox, y: y ?? heightAt(ox, oz), z: oz, yaw: Math.PI });
};
const village = (model: string, layouts: readonly Layout[]): Room[] =>
  LOTS.filter((l) => l.model === model).map((l, n) => facingSouth(layouts[n % layouts.length]!, l.x, l.z, l.hz + 0.75));

export const ROOMS: readonly Room[] = [
  facingSouth(LAYOUT.throne, HALLS.keep.x, HALLS.keep.z, 27.7, 15.5),
  facingSouth(LAYOUT.chamber, HALLS.wing.x, HALLS.wing.z, 10.5, HALLS.wing.y),
  facingSouth(LAYOUT.forge, HALLS.wing2.x, HALLS.wing2.z, 10.5, HALLS.wing2.y),
  facingSouth(LAYOUT.teahouse, HALLS.teahouse.x, HALLS.teahouse.z, 4.1, HALLS.teahouse.y + 0.7),
  ...village('pagoda', [LAYOUT.tower]), ...village('manor', [LAYOUT.manor]), ...village('cottage', [LAYOUT.cottage]), ...village('hut', [LAYOUT.hut, LAYOUT.smithy]),
  // The seats of demons and ice, and the houses at their feet.
  ...([[INFERNO, PALACE.inferno], [BOREAL, PALACE.boreal]] as const).map(([s, p]) => {
    const [x, z] = outOfSite(s, 0, p.d + 1.1);
    return room(LAYOUT.throne, s.x, s.z, { x, y: s.y + p.base, z, yaw: s.yaw });
  }),
  ...HOUSES.map((h, n) => {
    const [mx, mz] = outOfSite(h.site, h.u, h.v);
    const yaw = h.site.yaw + h.turn;
    const [x, z] = [mx + Math.sin(yaw) * (h.d / 2 + 0.55), mz + Math.cos(yaw) * (h.d / 2 + 0.55)];
    return room(n % 2 ? LAYOUT.cottage : h.tall > 1 ? LAYOUT.manor : LAYOUT.smithy, mx, mz, { x, y: heightAt(mx, mz) + 0.45, z, yaw });
  }),
  room(LAYOUT.tower, PAGODA.x, PAGODA.z, { x: PAGODA.x, y: heightAt(PAGODA.x, PAGODA.z) + 0.7, z: PAGODA.z + 5.2, yaw: 0 }),
  room(LAYOUT.teahouse, TEAHOUSE.x, TEAHOUSE.z, { x: TEAHOUSE.x - 3.7, y: TEAHOUSE.y + 0.6, z: TEAHOUSE.z, yaw: -Math.PI / 2 }),
];

const KNOB = 1.5;
/** The other side of the door somebody stands at, and how far its handle is. */
export function doorNear(x: number, y: number, z: number): { to: Portal; gap: number } | undefined {
  for (const r of ROOMS) {
    if (Math.abs(r.home.x - x) > 60 || Math.abs(r.home.z - z) > 60) continue;
    for (const [here, there] of [[r.outside, r.entry], [r.inside, r.outside]] as const) {
      const gap = Math.hypot(here.x - x, here.z - z);
      if (gap < KNOB && Math.abs(here.y - y) < 1.5) return { to: there, gap };
    }
  }
  return undefined;
}
/** The room around a point, if it lies in one. */
export const roomAt = (x: number, y: number, z: number): Room | undefined =>
  y < ROOM_Y - 20 ? undefined : ROOMS.find((r) => Math.abs(x - r.home.x - ((r.w - 1) * CELL) / 2) < (r.w * CELL) / 2 + 0.5 && Math.abs(z - r.home.z - ((r.d - 1) * CELL) / 2) < (r.d * CELL) / 2 + 0.5);

const FIXED: readonly Seat[] = [...SEATS, ...ROOMS.flatMap((r) => homeSeats(r.home))];
/** The seat within reach of somebody standing here; `more` are those that players built. */
export function seatNear(x: number, y: number, z: number, more: readonly Seat[] = []): Seat | undefined {
  let best: Seat | undefined;
  let reach = Infinity;
  for (const list of [FIXED, more]) for (const s of list) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < reach && d < (s.back ? 1.15 : 1.4) && Math.abs(y - s.y) < 0.7) [best, reach] = [s, d];
  }
  return best;
}

/** What the use button does here: the nearer of a seat and a door. */
export function handyNear(x: number, y: number, z: number, more?: readonly Seat[]): { seat?: Seat; door?: Portal } {
  const seat = seatNear(x, y, z, more);
  const door = doorNear(x, y, z);
  if (!door || (seat && Math.hypot(seat.x - x, seat.z - z) < door.gap)) return { seat };
  return { door: door.to };
}

/** Red columns of a palace, in squares. They keep clear of the middle. */
export const pillars = (r: Room): [number, number][] =>
  r.style !== 'palace' || r.w < 9 ? [] : [3.5, 5.5, 7.5].flatMap((j) => [[2.5, j], [r.w - 3.5, j]] as [number, number][]);

/** Everything solid of a room, from its own corner square; heights are absolute. */
export function roomBricks(r: Room): Brick[] {
  const [w, d] = [r.w * CELL, r.d * CELL];
  const [x, z] = [w / 2 - CELL / 2, d / 2 - CELL / 2];
  const wall = (cx: number, cz: number, hx: number, hz: number): Brick => ({ x: cx, y: ROOM_Y + r.tall / 2, z: cz, hx, hy: r.tall / 2 + 0.5, hz });
  return [
    { x, y: ROOM_Y - 0.5, z, hx: w / 2 + 1, hy: 0.5, hz: d / 2 + 1 }, { x, y: ROOM_Y + r.tall + 0.5, z, hx: w / 2 + 1, hy: 0.5, hz: d / 2 + 1 },
    wall(-1.5, z, 0.5, d / 2 + 1), wall(w - 0.5, z, 0.5, d / 2 + 1), wall(x, -1.5, w / 2 + 1, 0.5), wall(x, d - 0.5, w / 2 + 1, 0.5),
    ...pillars(r).map(([i, j]) => ({ ...wall(i * CELL, j * CELL, 0.2, 0.2), thin: true })),
    ...homeBricks(r.home).bricks,
  ];
}
