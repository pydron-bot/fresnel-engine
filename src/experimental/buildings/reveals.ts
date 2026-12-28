import { paneWidth } from './metric';
import type { Face, Parcel } from './parcel';
import type { Point } from './layout';

// Split only the nearest facade, retaining the exact UV rectangle carried by
// every wall piece (including the lintel and the sections beside a doorway).
export function recess(face: Face, site: Parcel): Face[] {
  if (face.tile === undefined) return [face];
  const wall = site.facades[face.tile],
    r = site.recipe;
  if (!wall || wall.party || (r.spacing && (r.kind === 'tower' || r.kind === 'stone') && face.tile >= 4))
    return [face];
  const [u0, v0, u1, v1] = face.uv ?? [0, 0, 1, 1];
  const [orig, right] = face.p;
  const a = u0 * wall.width,
    b = v0 * wall.height,
    c = u1 * wall.width,
    d = v1 * wall.height;
  const tx = (right[0] - orig[0]) / (c - a),
    tz = (right[2] - orig[2]) / (c - a);
  const at = (x: number, y: number, z = 0): Point => [
    orig[0] + (x - a) * tx - z * tz,
    y,
    orig[2] + (x - a) * tz + z * tx,
  ];
  const list: Face[] = [];
  function patch(l: number, lo: number, h: number, hi: number, depth = 0) {
    if (h - l < 1e-5 || hi - lo < 1e-5) return;
    const bottomLeft = at(l, lo, depth),
      bottomRight = at(h, lo, depth),
      topRight = at(h, hi, depth),
      topLeft = at(l, hi, depth);
    const p = [bottomLeft, bottomRight, topRight, topLeft];
    const part: Face = { ...face, p, uv: [l / wall.width, lo / wall.height, h / wall.width, hi / wall.height] };
    if (depth) {
      part.pane = [h - l, hi - lo];
      const front = [at(l, lo), at(h, lo), at(h, hi), at(l, hi)];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        list.push({ color: [0xbfb49e, 0x685e59, 0x383739, 0x877564][i], p: [front[i], front[j], p[j], p[i]] });
      }
    }
    list.push(part);
  }
  const mill = wall.finish === 'works' || wall.finish === 'shed',
    tower = r.kind === 'tower' || r.kind === 'stone';
  const pitch = wall.width / wall.bays;
  let start = b;
  // Taller forms spend the geometric detail on the street-facing floors.
  for (let i = 0; i < (mill ? 1 : Math.min(r.floors, tower ? r.base : 6)); i++) {
    const shop = r.kind === 'shop' && i === 0;
    let lo = i * r.storey + (shop ? 0.36 : 0.84),
      hi = lo + (shop ? 1.84 : 1.52),
      width = shop ? pitch - 0.24 : pitch * 0.49;
    if (mill) {
      lo = wall.height - 2.38;
      hi = wall.height - 0.66;
      width = pitch - 0.92;
    } else if (wall.finish) {
      lo = i * r.storey + 0.84;
      hi = lo + r.storey - 1.36;
      width = pitch * (wall.finish === 'brick' ? 0.495 : 0.78);
    } else if (tower) {
      lo = i * r.storey + 0.17;
      hi = i * r.storey + r.glass * r.storey - 0.1;
      width = r.kind === 'stone' ? pitch * 0.54 : pitch - 0.34;
    }
    if (r.spacing) width = paneWidth(r, !i, wall.finish === 'shed');
    if (lo < b - 1e-5 || hi > d + 1e-5 || width < 0.22) continue;
    patch(a, start, c, lo);
    let left = a;
    for (let j = 0; j < wall.bays; j++) {
      const mid = pitch * (j + 0.5),
        l = mid - width / 2,
        h = mid + width / 2;
      if (l < a - 1e-6 || h > c + 1e-6) continue;
      patch(left, lo, l, hi);
      patch(l, lo, h, hi, -0.15);
      left = h;
    }
    patch(left, lo, c, hi);
    start = hi;
  }
  patch(a, start, c, d);
  return list;
}
