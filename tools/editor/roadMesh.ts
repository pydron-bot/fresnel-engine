import * as T from 'three/webgpu';
import {
  roadBarriers,
  roadStation,
  roadGround,
  type RoadStation,
  type RoadPoint,
} from '../../src/experimental/worldRoads';
import type { RoadProject } from './roadProject';

function at(p: RoadStation, lateral: number, height = 0, along = 0) {
  return new T.Vector3(p.x - p.dz * lateral + p.dx * along, p.y + height, p.z + p.dx * lateral + p.dz * along);
}
// Bake all hard surfaces and furniture into one flat-shaded draw.
export class Batch {
  positions: number[] = [];
  colors: number[] = [];
  quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, color: number) {
    const rgb = new T.Color(color);
    for (const v of a === d ? [a, b, c] : [a, b, c, a, c, d]) {
      this.positions.push(v.x, v.y, v.z);
      this.colors.push(rgb.r, rgb.g, rgb.b);
    }
  }
  strip(a: RoadStation, b: RoadStation, l: number, r: number, h: number, color: number, depth = 0) {
    const top = [at(a, l, h), at(a, r, h), at(b, r, h), at(b, l, h)] as const;
    this.quad(...top, color);
    if (depth) {
      const base = [at(a, l, h - depth), at(a, r, h - depth), at(b, r, h - depth), at(b, l, h - depth)] as const;
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        this.quad(top[i], top[j], base[j], base[i], color);
      }
      this.quad(...base, color);
    }
  }
  box(
    p: RoadStation,
    d: number,
    y: number,
    width: number,
    length: number,
    height: number,
    col: number,
    along = 0,
  ) {
    const shift = (s: number) => ({ ...p, ...xyz(at(p, 0, 0, s + along)) });
    this.strip(shift(-length / 2), shift(length / 2), d - width / 2, d + width / 2, y + height, col, height);
  }
  solid(g: T.BufferGeometry, color: number) {
    const points = g.getAttribute('position');
    const point = (i: number) => new T.Vector3().fromBufferAttribute(points, g.index?.getX(i) ?? i);
    for (let i = 0; i < (g.index?.count ?? points.count); i += 3) {
      const a = point(i);
      this.quad(a, point(i + 1), point(i + 2), a, color);
    }
    g.dispose();
  }
  mesh() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    g.computeVertexNormals();
    return new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.94 }));
  }
}
function xyz(v: T.Vector3): RoadPoint {
  return { x: v.x, y: v.y, z: v.z };
}
const asphalt = 0x414958,
  stone = 0xc6c3bb,
  steel = 0x6a7b88,
  white = 0xfff5d5,
  gold = 0xffc452;

export interface SignalLamp {
  start: number;
  end: number;
  junction: number;
  road: string;
  index: number;
}
export function roadMesh({ layout: { roads, crossings }, source }: RoadProject, lamps: SignalLamp[] = []) {
  const batch = new Batch();
  // Keep the sample's scatter outside the graded shoulders. The source nodes
  // remain untouched, so moving the alignment also restores displaced props.
  for (const tile of source)
    for (const n of tile.nodes) {
      const [x, y, z] = n.position,
        s = n.scale[0];
      if (
        roads.some((r) =>
          r.line.some((p) => Math.hypot(p.x - x, p.z - z) < r.style.width / 2 + r.style.sidewalk + 3),
        )
      )
        continue;
      if (n.prop === 'pine') {
        batch.solid(new T.CylinderGeometry(0.14, 0.2, 2 * s, 6).translate(x, y + s - 0.2, z), 0x66503c);
        batch.solid(new T.ConeGeometry(1.32 * s, 3.6 * s, 8).translate(x, y + 2.65 * s, z), 0x225d50);
        batch.solid(new T.ConeGeometry(0.94 * s, 2.9 * s, 8).translate(x, y + 3.52 * s, z), 0x378465);
      } else if (n.prop === 'rock')
        batch.solid(new T.DodecahedronGeometry(0.79 * s).scale(1, 0.65, 1).translate(x, y, z), 0x818889);
      else batch.solid(new T.BoxGeometry(...n.scale).translate(x, y, z), 0xf2a541);
    }
  for (const [index, r] of roads.entries()) {
    const { line, style } = r,
      w = style.width / 2,
      e = w + style.sidewalk;
    const inside = (p: RoadStation) =>
      crossings.some((c) => c.arms.some((h) => h.id === r.id && Math.abs(p.s - h.s) < h.reach));
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        bridge = a.section === 'bridge' || b.section === 'bridge';
      const cross = inside(a) || inside(b);
      batch.strip(a, b, -w, w, 0.002 * (index % 8), asphalt, bridge ? 0.38 : 0.14);
      if (cross) continue;
      for (const side of [-1, 1]) {
        if (style.sidewalk) batch.strip(a, b, side * w, side * e, 0.11, stone, 0.24);
        if (style.curb) batch.strip(a, b, side * (w - 0.1), side * (w + 0.1), 0.16, 0xe1ded5, 0.23);
        batch.strip(a, b, side * (w - 0.32), side * (w - 0.2), 0.043, white);
      }
      for (let lane = 1; lane < style.lanes; lane++) {
        const x = (style.width * lane) / style.lanes - w;
        if (Math.abs(x) < 0.01 || a.s % 5 < 2.5)
          batch.strip(a, b, x - 0.068, x + 0.068, 0.044, Math.abs(x) < 0.01 ? gold : white);
      }
      if (bridge && Math.floor(a.s / 9) !== Math.floor(b.s / 9)) {
        // Reserve the whole support footprint, including the sidewalk below.
        const radius = Math.hypot(e * 0.65, 0.5);
        if (
          roads.some(
            (other) =>
              other !== r &&
              other.line.some(
                (p) =>
                  Math.hypot(p.x - b.x, p.z - b.z) <= other.style.width / 2 + other.style.sidewalk + radius + 0.5,
              ),
          )
        )
          continue;
        const bottom = roadGround(source, b.x, b.z) - b.y - 1.4;
        batch.box(b, 0, bottom, e * 1.3, 1, bottom * -1 - 0.24, steel);
      }
    }
    for (const barrier of roadBarriers(r, crossings)) {
      const a = roadStation(r, barrier.from),
        b = roadStation(r, barrier.to),
        x = barrier.offset;
      if (barrier.kind === 'wall') {
        batch.strip(a, b, x - 0.18, x + 0.18, 3.6, steel, 3.8);
        if (x > 0) batch.strip(a, b, -x, x, 3.65, 0x75818a, 0.32);
        if (Math.floor(a.s / 5) !== Math.floor(b.s / 5))
          batch.box(a, x - Math.sign(x) * 0.22, 2.7, 0.12, 1, 0.18, gold);
      } else {
        batch.strip(a, b, x - 0.11, x + 0.11, 1.05, 0xd7e5ea, 0.26);
        if (Math.floor(a.s / 2) !== Math.floor(b.s / 2)) {
          batch.box(a, x, -0.1, 0.19, 0.22, 0.99, steel);
          batch.box(a, x, 0.97, 0.23, 0.2, 0.13, gold);
        }
      }
    }
  }
  for (const c of crossings) {
    // Pave the fillets between adjacent arms and round off each corner with a kerb.
    const arms = c.arms
      .flatMap((h) => {
        const r = roads.find((r) => r.id === h.id)!;
        return [-1, 1].flatMap((side) => {
          const s = h.s + side * h.reach;
          if (s < 0 || s > r.line.at(-1)!.s) return [];
          // Start exactly where the first uninterrupted sidewalk strip starts.
          const p = {
            ...(side > 0
              ? r.line.find((q) => q.s >= s)
              : r.line
                  .slice()
                  .reverse()
                  .find((q) => q.s <= s))!,
          };
          p.dx *= side;
          p.dz *= side;
          const w = r.style.width / 2;
          batch.box(p, -w / 2, 0.059, w - 0.3, 0.38, 0.022, white, 1.25);
          for (let i = -w + 0.42; i < w - 0.1; i += 0.76) batch.box(p, i, 0.06, 0.37, 1.35, 0.016, white, 0.1);
          const lateral = -w - 0.54;
          batch.box(p, lateral, 0, 0.15, 0.15, 3.55, steel);
          batch.box(p, lateral, 2.55, 0.53, 0.36, 1.17, 0x172437);
          for (let i = 0; i < 3; i++) {
            const start = batch.colors.length / 3;
            batch.box(
              p,
              lateral,
              3.35 - 0.34 * i,
              0.26,
              0.14,
              0.25,
              i === (r.id === c.arms[0].id ? 2 : 0) ? (i === 2 ? 0x45ffa1 : 0xff433b) : 0x364355,
              0.2,
            );
            lamps.push({
              start,
              end: batch.colors.length / 3,
              junction: crossings.indexOf(c),
              road: r.id,
              index: i,
            });
          }
          return [{ p, w, walk: r.style.sidewalk, angle: Math.atan2(p.dz, p.dx) }];
        });
      })
      .sort((a, b) => a.angle - b.angle);
    const center = new T.Vector3(c.x, c.y + 0.03, c.z);
    for (const [i, { p, w }] of arms.entries()) {
      const next = arms[(i + 1) % arms.length],
        a = at(p, w),
        b = at(next.p, -next.w);
      const ctrl = a.clone().lerp(b, 0.5).lerp(center, 0.32);
      const start = at(p, w + arms[i].walk, 0.11),
        finish = at(next.p, -next.w - next.walk, 0.11);
      const outside = ctrl
        .clone()
        .lerp(center, -0.34)
        .setY(c.y + 0.11);
      let prev = a,
        edge = start;
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        const q = a.clone().lerp(ctrl, t).lerp(ctrl.clone().lerp(b, t), t);
        const outer = start.clone().lerp(outside, t).lerp(outside.clone().lerp(finish, t), t);
        batch.quad(center, prev, q, center, asphalt);
        if ((next.angle - arms[i].angle + Math.PI * 2) % (Math.PI * 2) < Math.PI - 0.1) {
          const up = prev.clone().setY(c.y + 0.11),
            end = q.clone().setY(c.y + 0.11);
          batch.quad(prev, up, end, q, stone);
          if (arms[i].walk || next.walk) batch.quad(up, edge, outer, end, stone);
        }
        edge = outer;
        prev = q;
      }
    }
  }
  return batch.mesh();
}

export function trialCar(paint = 0xeb6535) {
  const b = new Batch(),
    p: RoadStation = { x: 0, y: 0, z: 0, dx: 0, dz: 1, section: 'cut', s: 0 };
  b.box(p, 0, 0.21, 1.8, 3.8, 0.66, paint);
  b.box(p, 0, 0.86, 1.55, 2, 0.59, 0x203143, -0.14);
  b.box(p, 0, 0.24, 1.83, 0.1, 0.17, 0x232934, -1.92);
  b.box(p, 0, 0.49, 0.47, 0.04, 0.21, white, -1.92);
  b.box(p, 0, 0.8, 1.84, 0.23, 0.1, 0x7f382f, -1.84);
  b.box(p, 0, 1.44, 1.58, 2, 0.09, paint, -0.14);
  for (const d of [-0.62, 0.62]) {
    b.box(p, d, 0.54, 0.42, 0.08, 0.19, white, 1.9);
    b.box(p, d, 0.54, 0.42, 0.08, 0.19, 0xff3030, -1.9);
    b.box(p, d * 1.55, 1, 0.22, 0.15, 0.16, paint, 0.68);
    for (const z of [-1.17, 1.17]) {
      b.solid(
        new T.CylinderGeometry(0.36, 0.36, 0.28, 12).rotateZ(Math.PI / 2).translate(d * 1.32, 0.36, z),
        0x152133,
      );
      b.solid(
        new T.CylinderGeometry(0.23, 0.23, 0.3, 12).rotateZ(Math.PI / 2).translate(d * 1.32, 0.36, z),
        0x9ba9ae,
      );
    }
  }
  return b.mesh();
}
