import { planTown, type RoadFront } from '../../src/experimental/town';
import { beside } from '../../src/experimental/townTraffic';
import type { RoadProject } from './roadProject';
import { corners } from './townGestures';

/** The preview uses the same placement and exclusion pass as Apply. */
export function previewFront(canvas: HTMLCanvasElement, project: RoadProject, front: RoadFront) {
  const doc = structuredClone(project.document);
  const i = doc.town.fronts.findIndex((a) => a.road === front.road);
  doc.town.fronts[i < 0 ? doc.town.fronts.length : i] = front;
  const { houses, layout } = planTown(project.source, doc);
  const road = layout.roads.find((r) => r.id === front.road)!;
  const mid = road.line[Math.floor(road.line.length / 2)];
  const ctx = canvas.getContext('2d')!;
  canvas.width = 720;
  canvas.height = 286;
  ctx.fillStyle = '#0b1827';
  ctx.fillRect(0, 0, 720, 286);
  type P = { x: number; z: number };
  const first = road.line[0],
    end = road.line.at(-1)!;
  const angle = Math.atan2(end.z - first.z, end.x - first.x);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const point = (p: P) => [p.x * c + p.z * s, p.z * c - p.x * s];
  const xs = road.line.map((p) => point(p)[0]),
    ys = road.line.map((p) => point(p)[1]);
  const scale = Math.min(
    685 / (Math.max(...xs) - Math.min(...xs) + 18),
    265 / (Math.max(...ys) - Math.min(...ys) + 43 + front.setback * 2),
  );
  ctx.translate(360, 143);
  ctx.scale(scale, scale);
  ctx.translate(-(Math.min(...xs) + Math.max(...xs)) / 2, -(Math.min(...ys) + Math.max(...ys)) / 2);
  ctx.rotate(-angle);
  function line(path: P[], col: string, width: number, fill?: string) {
    ctx.beginPath();
    for (const { x, z } of path) ctx.lineTo(x, z);
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  for (const r of layout.roads) line(r.line, '#405366', r.style.width);
  for (const sign of [-1, 1])
    if (!front.side || sign === front.side)
      line(
        road.line.map((p) => beside(p, sign * (road.style.width * 0.5 + road.style.sidewalk))),
        '#73f7d8',
        0.85,
      );
  const along = (d: number) => ({ x: mid.x + mid.dx * d, z: mid.z + mid.dz * d });
  line([along(-5), along(5)], '#ffbc5b', 0.7);
  line(
    [beside({ ...mid, ...along(2) }, -1.8), along(5), beside({ ...mid, ...along(2) }, 1.8)],
    '#ffbc5b',
    0.6,
    '#ffbc5b',
  );
  let n = 0;
  for (const h of houses) {
    const fixed = doc.town.pinned.some((a) => a.id === h.id);
    const own = h.id.startsWith(road.id + '/');
    if (own) n++;
    line(corners(h), fixed ? '#ffbd59' : own ? '#86ffe2' : '#6a8199', 0.46, own ? '#235359' : '#293b4d');
  }
  return n;
}
