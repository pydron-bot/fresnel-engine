/** How bloom's first level reads the frame where no copy of it is drawn. Inside the engine only. */

/** TSL nodes, or a test's plain numbers. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Reads the frame at a UV and each of the offsets from it (whole pixels), in their order. */
export type BloomTaps = (at: N, offsets: readonly (readonly [number, number])[]) => N[];

/**
 * {@link BloomTaps} of a full-size copy without drawing the copy: what its linear filter would give. `pixel` is what the
 * copy would hold at the middle of one of its pixels, `size` its size. Each pixel is worked out first and blended after
 * (a clamp in `pixel` then holds per pixel), and only once: whole-pixel offsets share their pixels and their weights.
 * Past an edge the edge's pixel counts (clamp to edge). Node methods only, so that a test can run it on plain numbers.
 */
export function readsOfCopy(pixel: (x: N, y: N) => N, size: N, at: N, offsets: readonly (readonly [number, number])[]): N[] {
  const p = at.mul(size).sub(0.5).toVar();
  const first = p.floor().toVar(), f = p.sub(first).toVar();
  const middles = (axis: 'x' | 'y', i: number) => {
    const of = new Map<number, N>();
    for (const o of offsets) for (const k of [o[i], o[i] + 1]) {
      if (!of.has(k)) of.set(k, first[axis].add(k).clamp(0, size[axis].sub(1)).add(0.5).div(size[axis]).toVar());
    }
    return of;
  };
  const xs = middles('x', 0), ys = middles('y', 1);
  const seen = new Map<string, N>();
  const at1 = (x: number, y: number): N => {
    const key = `${x},${y}`;
    if (!seen.has(key)) seen.set(key, pixel(xs.get(x), ys.get(y)).toVar());
    return seen.get(key);
  };
  const blend = (a: N, b: N, t: N): N => a.add(b.sub(a).mul(t));
  return offsets.map(([x, y]) => blend(blend(at1(x, y), at1(x + 1, y), f.x), blend(at1(x, y + 1), at1(x + 1, y + 1), f.x), f.y));
}
