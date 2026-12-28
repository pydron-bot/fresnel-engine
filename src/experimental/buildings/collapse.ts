import { SupportGraph, type SupportPart } from '../supportGraph';
import { garagePost } from './garage';
import type { Design } from './parcel';
import type { Point } from './layout';

export interface Member {
  id: string;
  kind: 'post' | 'bay';
  floor: number;
  column: number;
  center: Point;
  size: Point;
}

/** Each span needs all but one of its corner piers. The drive entrance
 * omits a pier. A surviving deck can carry either adjoining upper pier,
 * but cannot bridge a missing span. No floating walls or roof. */
export function collapseFrame(r: Design) {
  if (r.kind !== 'brick' && r.kind !== 'garage') throw RangeError('Choose the walk-up or garage');
  if (r.spacing) throw RangeError('Use the fixed bay layout');
  const parking = r.kind === 'garage',
    stories = r.floors - Number(parking);
  const { bays, storey: h, width: w, depth: d } = r;
  const pitch = w / bays;
  const members = new Map<string, Member>(),
    nodes: SupportPart[] = [];
  const bay = (i: number, j: number) => `bay:${i}:${j}`;
  const post = (i: number, j: number, s: number) => `post:${i}:${j}:${s}`;
  for (let i = 0; i < stories; i++) {
    for (let j = 0; j <= bays; j++)
      for (const sign of [1, -1]) {
        const point: Point | undefined = parking
          ? garagePost(r, j, sign)
          : [(j / bays - 0.5) * (w - 0.27), 0, sign * (d / 2 + 0.04)];
        if (!point) continue;
        const id = post(i, j, sign);
        point[1] = (i + 0.5) * h;
        members.set(id, {
          id,
          kind: 'post',
          floor: i,
          column: j,
          center: point,
          size: parking ? [0.54, h, 0.64] : [0.27, h, 0.31],
        });
        const supports = i ? [j - 1, j].filter((k) => k >= 0 && k < bays).map((k) => bay(i - 1, k)) : [];
        nodes.push({ id, strength: 1, anchor: !i, supports });
      }
    for (let j = 0; j < bays; j++) {
      const id = bay(i, j);
      members.set(id, {
        id,
        kind: 'bay',
        floor: i,
        column: j,
        center: [(j + 0.5) * pitch - w / 2, (i + 0.5) * h, 0],
        size: [pitch, h, d],
      });
      const corners = [j, j + 1]
        .flatMap((k) => [1, -1].map((s) => post(i, k, s)))
        .filter((key) => members.has(key));
      // A span must also have a floor below it. Make that a required
      // dependency through a second node, not another optional corner.
      const lintel = id + ':lintel';
      nodes.push({ id: lintel, strength: 1, supports: corners, minSupports: Math.max(1, corners.length - 1) });
      const supports = i ? [lintel, bay(i - 1, j)] : [lintel];
      nodes.push({ id, strength: 1, supports, minSupports: supports.length });
    }
  }
  const graph = new SupportGraph(nodes);
  const posts = [...members.values()].filter((p) => p.kind === 'post' && !p.floor);
  return {
    members,
    posts,
    standing: (id: string) => !graph.isDown(id),
    cut(id: string) {
      if (!posts.some((p) => p.id === id)) throw RangeError('Select a foundation post');
      return graph
        .hit(id, 1)
        .filter((key) => members.has(key))
        .map((key) => members.get(key)!);
    },
    reset: () => graph.reset(),
  };
}
