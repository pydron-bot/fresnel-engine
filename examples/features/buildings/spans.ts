import * as T from 'three/webgpu';
import type { Design } from '../../../src/experimental/buildings/parcel';

// Cut the near mesh at column and deck lines. Splitting by triangle centre
// would strand entire walls on one bay. Interpolate the atlas and room
// attributes too, so adjacent pieces still meet before the first failure.
type Vertex = number[];
function split(poly: Vertex[], axis: number, value: number) {
  const low: Vertex[] = [],
    high: Vertex[] = [];
  let a = poly[poly.length - 1];
  for (const b of poly) {
    const l = a[axis] - value,
      r = b[axis] - value;
    if (l * r < 0) {
      const seam = a.map((x, k) => x + ((b[k] - x) * l) / (l - r));
      low.push(seam);
      high.push(seam);
    }
    if (r <= 0) low.push(b);
    if (r >= 0) high.push(b);
    a = b;
  }
  return [low, low.length === poly.length && poly.every((p) => p[axis] === value) ? [] : high];
}
export function splitSpans(source: T.BufferGeometry, r: Design) {
  const attrs = Object.entries(source.attributes).sort(
    ([a], [b]) => Number(b === 'position') - Number(a === 'position'),
  );
  const index = source.getIndex()!;
  const read = (i: number) => {
    const id = index.getX(i);
    return attrs.flatMap(([, a]) => Array.from({ length: a.itemSize }, (_, k) => a.array[id * a.itemSize + k]));
  };
  const buckets = new Map<string, Vertex[]>();
  const n = r.floors - Number(r.kind === 'garage');
  function store(poly: Vertex[], j: number, i: number) {
    if (poly.length < 3) return;
    const key = `bay:${i}:${j}`;
    const list = buckets.get(key) ?? [];
    for (let k = 2; k < poly.length; k++) list.push(poly[0], poly[k - 1], poly[k]);
    buckets.set(key, list);
  }
  for (let t = 0; t < source.drawRange.count; t += 3) {
    let rest = [read(t), read(t + 1), read(t + 2)];
    for (let j = 0; j < r.bays && rest.length >= 3; j++) {
      let strip: Vertex[];
      [strip, rest] = j === r.bays - 1 ? [rest, []] : split(rest, 0, ((j + 1) / r.bays - 0.5) * r.width);
      for (let i = 0; i < n && strip.length >= 3; i++) {
        const [part, above] = i === n - 1 ? [strip, []] : split(strip, 1, (i + 1) * r.storey - 0.261);
        store(part, j, i);
        strip = above;
      }
    }
  }
  const result = new Map<string, T.BufferGeometry>();
  for (const [key, list] of buckets) {
    const g = new T.BufferGeometry();
    let offset = 0;
    for (const [name, a] of attrs) {
      const data = new Float32Array(list.length * a.itemSize);
      list.forEach((p, i) => {
        for (let k = 0; k < a.itemSize; k++) data[i * a.itemSize + k] = p[offset + k];
      });
      g.setAttribute(name, new T.BufferAttribute(data, a.itemSize));
      offset += a.itemSize;
    }
    result.set(key, g);
  }
  return result;
}
