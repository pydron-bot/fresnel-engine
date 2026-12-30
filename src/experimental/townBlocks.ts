import { SeededRandom } from '../core/random';
import { along, segment, type Junction, type Street, type Ground } from './townPlan';
import { design, type Design, type Kind } from './buildings/parcel';

export type Address = Junction & {
  street: Street;
  access: Junction;
  turn: number;
  recipe: Design;
  halfX: number;
  halfZ: number;
};
const signs = ['PROVISIONS', 'RECORDS', 'CAFE', 'BAKERY', 'HARDWARE', 'BOOKS', 'FLORIST', 'MARKET'];

/** A highway stop that grows up the hill. Local coordinates in metres, +z into town. */
export function townBlocks(site: Pick<Ground, 'height' | 'entry'>, seed: number) {
  const rng = new SeededRandom(seed);
  const g = { ...site, project: (x: number, z: number): [number, number] => [x, z] };
  const streets: Street[] = [],
    spine: Street[] = [],
    lots: Address[] = [];
  const junction = (x: number, z: number) => ({ x, z, y: site.height(x, z) });
  function connect(a: Junction, b: Junction, main = false) {
    const s = segment(g, a, b, main);
    if (s.cut > 1.25 || s.grade > 0.075) return;
    return s;
  }
  // Compare several crossing positions on the slope. Reserve the first block for a forecourt.
  let last = site.entry;
  for (const depth of [111, 190, 268, 354, 442]) {
    const target = depth + rng.range(-6, 6);
    let best: Street | undefined,
      score = Infinity;
    for (let i = -5; i <= 5; i++) {
      const s = connect(last, junction(0, target + i), true);
      if (!s) continue;
      const cost = s.cut * 2 + s.grade * 60 + Math.abs(i) * 0.04;
      if (cost < score) {
        best = s;
        score = cost;
      }
    }
    if (!best) throw new Error('No climbable main street');
    streets.push(best);
    spine.push(best);
    last = best.b;
  }
  function front(s: Street, t: number, side: number, kind: Kind, setback: number, span: number, depth: number) {
    const p = along(s.a, s.b, t),
      vertical = s.a.x === s.b.x;
    const access = { ...p, y: s.a.y + (s.b.y - s.a.y) * t };
    const x = p.x + (vertical ? side * setback : 0),
      z = p.z + (vertical ? 0 : side * setback);
    const y = site.height(x, z);
    const halfX = vertical ? depth / 2 : span / 2,
      halfZ = vertical ? span / 2 : depth / 2;
    const turn = vertical ? (-side * Math.PI) / 2 : side === 1 ? 0 : Math.PI;
    // Leave sloping or overlapping land open. The access always lies on the parent street.
    if (lots.some((l) => Math.abs(x - l.x) < halfX + l.halfX && Math.abs(z - l.z) < halfZ + l.halfZ)) return;
    for (const dx of [-halfX, halfX])
      for (const dz of [-halfZ, halfZ]) if (Math.abs(site.height(x + dx, z + dz) - y) > 1.25) return;
    const recipe = design({
      kind,
      seed: rng.int(0xffffffff),
      palette: rng.int(6),
      wear: rng.range(0.03, 0.45),
      ...(kind === 'shop' ? { sign: signs[lots.length % signs.length], width: 12, floors: 2 + rng.int(2) } : {}),
      ...(kind === 'cabin' ? { floors: 1 + rng.int(2) } : {}),
      ...(kind === 'brick' ? { floors: 3 } : {}),
    });
    lots.push({ x, y, z, street: s, access, turn, halfX, halfZ, recipe });
  }
  const home = (): Kind => (rng.next() < 0.55 ? 'cabin' : 'keys');
  front(spine[0], 0.51, 1, 'fuel', 27, 36, 36);
  front(spine[0], 0.51, -1, 'motel', 23, 42, 32);
  for (const [i, s] of spine.entries()) {
    if (!i) continue;
    for (const side of [-1, 1]) {
      const n = i < 3 ? 3 : 2;
      for (let j = 0; j < n; j++) {
        const kind = i === 1 && !j ? (side === 1 ? 'diner' : 'brick') : i < 3 ? 'shop' : home();
        const length = s.b.z - s.a.z;
        const t = (16 + ((length - 29) * j) / (n - 1)) / length;
        front(
          s,
          t,
          side,
          kind,
          kind === 'diner' ? 17 : i < 3 ? 13 : rng.range(16, 19),
          kind === 'diner' ? 21 : 16,
          i < 3 ? 16 : 20,
        );
      }
    }
  }
  // Streets on each side can loop back or end independently if the hillside is steep.
  for (const side of [-1, 1]) {
    const x = side * rng.range(109, 134);
    let prev: Junction | undefined;
    for (const [i, s] of spine.entries()) {
      const cross = connect(s.b, junction(x, s.b.z));
      if (!cross) {
        prev = undefined;
        continue;
      }
      streets.push(cross);
      const loop = prev && rng.next() > 0.22 && connect(prev, cross.b);
      if (loop) streets.push(loop);
      prev = cross.b;
      const facing = i === spine.length - 1 ? -1 : 1;
      const count = i === 2 || rng.next() > 0.3 ? 3 : 2;
      for (let k = 0; k < count; k++) {
        const kind = i === 2 && side < 0 && k === 1 ? 'church' : home();
        front(
          cross,
          (44 + (k * 44) / (count - 1)) / Math.abs(x),
          facing,
          kind,
          kind === 'church' ? 21 : rng.range(14, 18),
          19,
          kind === 'church' ? 26 : 18,
        );
      }
    }
  }
  return { seed, streets, spine, lots };
}
