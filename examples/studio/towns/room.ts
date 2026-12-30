import {
  floorPlan,
  overlaps,
  approach,
  walkerWidth,
  type FloorPlan,
  type Interior,
  type Item,
  type Point,
} from '../../../src/experimental/buildings/rooms';
import { FURNISHING_LAYOUT_SPECS } from '../../../src/experimental/furnishings/types';

export const styles = ['Sea glass', 'Cherry', 'Indigo', 'Fifties'] as const;
export const furniture = [
  'booth',
  'counter',
  'stool',
  'bed',
  'night_table',
  'television',
  'bath',
  'sink',
  'toilet',
  'stove',
] as const;
export const dimensions = {
  diner: [
    [17, 8],
    [18, 8.5],
    [20, 10],
  ],
  motel: [
    [28 / 6, 8.5],
    [5, 9],
    [5.8, 10],
  ],
} as const;
export type Placement = Point & Pick<Item, 'kind'>;
export type RoomDesign = {
  kind: Interior;
  style: (typeof styles)[number];
  size: number;
  seed: number;
  edits: Record<string, Placement>;
};
export const freshRoom = (kind: Interior, seed: number): RoomDesign => ({
  kind,
  seed,
  style: styles[0],
  size: 1,
  edits: {},
});
export function fitRoom(r: RoomDesign, kind: string) {
  if (
    !r ||
    !['motel', 'diner'].includes(r.kind) ||
    !styles.includes(r.style) ||
    (r.style === 'Fifties' && r.kind !== 'diner') ||
    ![0, 1, 2].includes(r.size) ||
    !Number.isInteger(r.seed) ||
    r.seed < 0 ||
    r.seed > 0xffffffff
  )
    throw Error('Choose a room and size.');
  const [width, depth] = dimensions[r.kind][r.size];
  const shell = r.kind === 'diner' ? 'diner' : kind === 'motel' ? 'motel' : 'cabin';
  const bays = shell === 'motel' ? 6 : 1;
  const span = shell === 'cabin' ? 9 : width * bays;
  const left = -span / 2 + (shell === 'motel' ? 3 * width : (span - width) / 2);
  return { shell, width, depth, span, left } as const;
}
function part(base: Item, move: Placement): Item {
  if (!move || !furniture.includes(move.kind) || !Number.isFinite(move.x) || !Number.isFinite(move.z))
    throw Error('Invalid furniture placement.');
  const { x, z, kind } = move;
  const [w, d, h] = FURNISHING_LAYOUT_SPECS[kind].footprint;
  const facing =
    kind === base.kind
      ? base.facing
      : kind === 'booth'
        ? 'x'
        : kind === 'bed' && !base.facing.endsWith('x')
          ? 'x'
          : base.facing;
  const side = facing.endsWith('x');
  return {
    x,
    z,
    kind,
    h,
    facing,
    w: side ? d : w,
    d: side ? w : d,
    access: kind === 'booth' ? 'z' : kind === base.kind ? base.access : facing,
  };
}

// Flood the remaining 10 cm grid after expanding obstacles by the walker's half-width.
// Starting at the outside threshold catches a blocked aisle even with clear door centres.
function connected(p: FloorPlan) {
  const cols = Math.ceil(p.width * 10) + 1,
    rows = Math.ceil((p.depth + 1.2) * 10);
  const open = new Uint8Array(cols * rows);
  const cell = (a: Point) => Math.round(a.x * 10) + cols * Math.round((a.z + 1.2) * 10);
  for (const r of [...p.items, ...p.walls]) {
    const w = (r.w + walkerWidth) / 2,
      d = (r.d + walkerWidth) / 2;
    const x = Math.max(0, Math.floor((r.x - w) * 10 + 1e-6) + 1),
      end = Math.min(cols, Math.ceil((r.x + w) * 10 - 1e-6));
    for (
      let z = Math.max(0, Math.floor((1.2 + r.z - d) * 10 + 1e-6) + 1);
      z < rows && z < (1.2 + r.z + d) * 10 - 1e-6;
      z++
    )
      open.fill(1, z * cols + x, z * cols + end);
  }
  const queue = [cell(p.entry)];
  open[queue[0]] = 2;
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i];
    for (const next of [k - cols, k + cols, k % cols ? k - 1 : -1, k % cols < cols - 1 ? k + 1 : -1]) {
      if (open[next] === 0) {
        open[next] = 2;
        queue.push(next);
      }
    }
  }
  return [...p.doors, ...p.items.map(approach)].every((a) => open[cell(a)] === 2);
}

export function roomPlan(r: RoomDesign) {
  const { width, depth } = fitRoom(r, '');
  const p = floorPlan(r.kind, r.seed, { width, depth });
  if (!r.edits || typeof r.edits !== 'object' || Array.isArray(r.edits)) throw Error('Invalid room edits.');
  for (const [key, value] of Object.entries(r.edits)) {
    if (!/^([0-9]|[1-9][0-9])$/.test(key) || !p.items[+key]) throw Error('Unknown furniture.');
    p.items[+key] = part(p.items[+key], value);
  }

  for (const a of p.items) {
    if (a.x < a.w / 2 || a.x > width - a.w / 2 || a.z < a.d / 2 || a.z > depth - a.d / 2)
      throw Error('Keep furniture inside the room.');
    for (const b of [...p.walls, ...p.items])
      if (a !== b && (overlaps(a, b) || overlaps(approach(a), b)))
        throw Error('Leave clear space in front of each piece.');
  }
  if (!connected(p)) throw Error('Keep an 80 cm route from the door.');
  return p;
}
export function place(r: RoomDesign, index: number, { x, z, kind }: Placement) {
  const snap = (n: number) => Math.round(n * 10) / 10;
  const original = roomPlan(r).items[index];
  if (!original) throw Error('Unknown furniture.');
  const update = { x: original.x === x ? x : snap(x), z: original.z === z ? z : snap(z), kind };
  const next: RoomDesign = { ...r, edits: { ...r.edits, [index]: update } };
  roomPlan(next);
  return next;
}
