import { SeededRandom } from '../../core/random';

/** Width along the back, depth, height, wall contact and clear approach, in metres.
 * +Z faces forward in a local model. The booth includes its table and both benches.
 * Bath fixtures without a matching item are reserved volumes only. */
export const footprints = {
  booth: [1.32, 1.88, 1.08, 'side', 0.95],
  counter: [2.4, 0.74, 1.08, 'free', 0.95],
  stool: [0.46, 0.46, 1.06, 'free', 0.9],
  bed: [1.56, 2.04, 1.16, 'back', 1.05],
  night_table: [0.52, 0.42, 0.62, 'back', 0.9],
  television: [0.92, 0.42, 0.58, 'back', 1],
  bath: [1.62, 0.76, 0.6, 'back', 0.95],
  sink: [0.58, 0.48, 0.84, 'back', 0.9],
  toilet: [0.46, 0.72, 0.8, 'back', 0.9],
  stove: [0.82, 0.68, 0.92, 'back', 0.9],
} as const;
export type Interior = 'diner' | 'motel';
export type Point = { x: number; z: number };
export type Rectangle = Point & { w: number; d: number };
type Facing = 'x' | '-x' | 'z' | '-z';
export type Item = Rectangle & { kind: keyof typeof footprints; h: number; facing: Facing; access: Facing };
/** A clear standing point inside the room and its full footprint. */
export type Room = Point & { name: string; bounds: Rectangle };
export type Opening = { x: number; z: number; width: number; into: string };
export interface FloorPlan {
  kind: Interior;
  seed: number;
  width: number;
  depth: number;
  height: number;
  rooms: Room[];
  walls: Rectangle[];
  windows: Opening[];
  doors: Opening[];
  items: Item[];
  entry: Point;
}
export const wallThickness = 0.12;
const gap = 1.25;

/** Local origin at the front left, +Z into the building. Exterior wall centre lines bound the plan. */
export function floorPlan(kind: Interior, seed: number, size?: { width: number; depth: number }): FloorPlan {
  const rng = new SeededRandom(seed);
  const diner = kind === 'diner';
  const { width: w, depth: d } = size ?? (diner ? { width: 18, depth: 8 } : { width: 28 / 6, depth: 9 });
  if (
    !Number.isSafeInteger(seed) ||
    !Number.isFinite(w + d) ||
    w < (diner ? 15 : 4.6) ||
    w > (diner ? 24 : 6) ||
    d < (diner ? 8 : 7.8) ||
    d > (diner ? 12 : 10)
  )
    throw Error('Unsupported room footprint or seed');
  const half = wallThickness / 2;
  const rooms: Room[] = [],
    walls: Rectangle[] = [],
    windows: Opening[] = [],
    doors: Opening[] = [],
    items: Item[] = [];
  function place(kind: Item['kind'], x: number, z: number, facing: Facing, access = facing) {
    const [width, depth, h] = footprints[kind],
      side = facing.endsWith('x');
    items.push({ kind, x, z, facing, access, h, w: side ? depth : width, d: side ? width : depth });
  }
  // A door removes the full-height wall. Window sills still block a walker.
  function cross(z: number, first: number, last: number, x: number, into: string) {
    doors.push({ x, z, width: gap, into });
    for (const [a, b] of [
      [first, x - gap / 2],
      [x + gap / 2, last],
    ])
      walls.push({ x: (a + b) / 2, z, w: b - a, d: wallThickness });
  }
  function along(x: number, a: number, b: number) {
    walls.push({ x, z: (a + b) / 2, w: wallThickness, d: b - a });
  }
  along(0, half, d - half);
  along(w, half, d - half);
  walls.push({ x: w / 2, z: d, w: w + wallThickness, d: wallThickness });
  const entry = { x: diner ? w * 0.29 : rng.range(1.12, 1.42), z: -0.9 };
  const front = diner ? 'Dining room' : 'Bedroom';
  cross(0, -half, w + half, entry.x, front);
  const back = diner ? d - rng.range(2.9, 3.35) : d - rng.range(2.65, 3);
  rooms.push({
    name: front,
    x: diner ? entry.x : w * 0.62,
    z: back / 2,
    bounds: { x: w / 2, z: back / 2, w, d: back },
  });
  const pane = (x: number, z: number, width: number) =>
    windows.push({ x, z, width, into: z === 0 ? front : 'Kitchen' });
  if (diner) {
    const restroom = rng.range(2.42, 2.72),
      kitchen = w - 2 * restroom;
    const divide = [0, kitchen, w - restroom, w];
    for (const [i, name] of ['Kitchen', 'Restroom A', 'Restroom B'].entries()) {
      const a = divide[i],
        b = divide[i + 1],
        x = (a + b) / 2;
      rooms.push({ name, x, z: (d + back) / 2, bounds: { x, z: (d + back) / 2, w: b - a, d: d - back } });
      if (i) along(a, back + half, d - half);
      cross(back, a, b, i ? x : kitchen * 0.41, name);
      if (i) {
        place('toilet', x + 0.34, d - half - 0.36, '-z');
        place('sink', x - 0.49, d - half - 0.24, '-z');
      }
    }
    for (const x of [w * 0.12, w * 0.44, w * 0.64, w * 0.86]) pane(x, 0, w * 0.14);
    pane(kitchen * 0.36, d, 1.45);
    place('stove', kitchen * 0.75, d - half - 0.34, '-z');
    place('sink', kitchen * 0.36, d - half - 0.24, '-z');
    place('counter', 1.65, d - half - 0.37, '-z');
    const pairs = Math.floor((back - 0.15) / 2.1);
    for (let i = 0; i < pairs; i++) {
      const z = ((i + 0.5) * back) / pairs;
      place('booth', half + 0.66, z, 'z', 'x');
      if (z + 0.94 < back - 1.1) place('booth', w - half - 0.66, z, 'z', '-x');
    }
    const sections = w >= 17 && rng.next() > 0.4 ? 3 : 2;
    const center = w * 0.56 + rng.range(-0.25, 0.25);
    for (let i = 0; i < sections; i++) {
      const x = center + (i - (sections - 1) * 0.5) * 2.4;
      place('counter', x, 2.46, 'z');
      for (const dx of [-0.76, 0, 0.76]) place('stool', x + dx, 1.36, 'z', '-z');
    }
  } else {
    rooms.push({
      name: 'Bathroom',
      x: w / 2,
      z: (d + back) / 2,
      bounds: { x: w / 2, z: (d + back) / 2, w, d: d - back },
    });
    cross(back, 0, w, w * 0.58, 'Bathroom');
    pane(w - 0.98, 0, 1.36);
    const bed = back / 2 + rng.range(-0.18, 0.18);
    place('bed', half + 1.02, bed, 'x');
    for (const dz of [-1.29, 1.29]) place('night_table', half + 0.21, bed + dz, 'x');
    place('television', w - half - 0.21, bed, '-x');
    place('bath', 1.04, d - half - 0.38, '-z');
    place('sink', w / 2 + 0.19, d - half - 0.24, '-z');
    place('toilet', w - 0.7, d - half - 0.36, '-z');
  }
  if (rng.next() < 0.5) {
    for (const a of [entry, ...rooms, ...rooms.map((r) => r.bounds), ...windows, ...doors, ...items, ...walls])
      a.x = w - a.x;
    const flip = (f: Facing) => (f === 'x' ? '-x' : f === '-x' ? 'x' : f);
    for (const a of items) {
      a.facing = flip(a.facing);
      a.access = flip(a.access);
    }
  }
  return {
    kind,
    seed,
    width: w,
    depth: d,
    height: diner ? 2.85 : 2.55,
    rooms,
    doors,
    walls,
    windows,
    items,
    entry,
  };
}

export function approach(a: Item): Rectangle {
  const distance = footprints[a.kind][4];
  const x = a.access.endsWith('x'),
    sign = a.access.startsWith('-') ? -1 : 1;
  return {
    x: a.x + (x ? (sign * (a.w + distance)) / 2 : 0),
    z: a.z + (!x ? (sign * (a.d + distance)) / 2 : 0),
    w: x ? distance : Math.min(a.w, 0.8),
    d: x ? Math.min(a.d, 0.8) : distance,
  };
}
export function overlaps(a: Rectangle, b: Rectangle) {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-7 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1e-7;
}
export const walkerWidth = 0.8;
export function walkable(p: FloorPlan, x: number, z: number) {
  if (x < 0 || x > p.width || z < -1.4 || z > p.depth) return false;
  const square = { x, z, w: walkerWidth, d: walkerWidth };
  return !p.walls.some((b) => overlaps(square, b)) && !p.items.some((b) => overlaps(square, b));
}
