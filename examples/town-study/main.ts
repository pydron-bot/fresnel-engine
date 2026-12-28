import { along, townPlan, type Corner } from '../../src/experimental/townPlan';
import { loadI44Route, type RouteUrls } from '../night-drive/route/routeData';
import manifest from '../night-drive/route/data/route.json';
import binUrl from '../night-drive/route/data/route.bin.gz?url';
import rawExits from '../night-drive/route/data/exits.json';
import { exitLand } from './land';

const host = document.querySelector('#plans')!;
const f = (n: number) => n.toFixed(2);
async function openStudy() {
  const { service } = await loadI44Route({ binUrl, manifest, rawExits } as RouteUrls);
  const { ground: g, road, rampOffset, turn } = exitLand(service);
  const { forward, right } = road(145);
  const centre = g.project(145, 35);
  function xy({ x, z }: Corner) {
    const [a, b] = g.project(x, z);
    const u = a - centre[0],
      v = b - centre[1];
    return f(u * right[0] + v * right[2]) + ',' + f(-u * forward[0] - v * forward[2]);
  }
  function path(points: Corner[]) {
    return 'M' + points.map(xy).join('L');
  }
  function line(d: string, colour: string, width: number, dash = '') {
    return `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" ${dash ? 'stroke-dasharray="' + dash + '"' : ''}/>`;
  }
  function trace(lo: number, hi: number, z: (x: number) => number) {
    const n = Math.ceil((hi - lo) / 4);
    return path(
      Array.from({ length: n + 1 }, (_, i) => {
        const x = lo + ((hi - lo) * i) / n;
        return { x, z: z(x) };
      }),
    );
  }
  // Intersect the measured height field with horizontal planes. Split each cell into two
  // triangles so saddle points have an unambiguous connection, even at the road cuts.
  function contours() {
    const paths = ['', ''];
    function sample(x: number, z: number) {
      return { x, z, h: g.height(x, z) };
    }
    type Vertex = ReturnType<typeof sample>;
    function triangle(a: Vertex, b: Vertex, c: Vertex) {
      const [l, m, h] = [a, b, c].sort((p, q) => p.h - q.h);
      for (let i = Math.floor(l.h * 2) + 1; i <= h.h * 2; i++) {
        const v = i / 2;
        const cross = (p: Vertex, q: Vertex) => along(p, q, (v - p.h) / (q.h - p.h));
        paths[i % 2] += path([cross(l, h), v <= m.h ? cross(l, m) : cross(m, h)]);
      }
    }
    for (let x = -60; x < 360; x += 4)
      for (let z = -80; z < 80; z += 4) {
        const a = sample(x, z),
          b = sample(x + 4, z),
          c = sample(x + 4, z + 4),
          d = sample(x, z + 4);
        triangle(a, b, c);
        triangle(a, c, d);
      }
    return line(paths[0], '#aabf9d', 0.42) + line(paths[1], '#b5cbaa', 0.25);
  }
  const edge = trace(-60, 360, () => 80);
  const roadLine = trace(-60, 360, () => 0);
  const ramp = trace(-60, 0, (x) => rampOffset(x)!) + trace(turn, 360, (x) => rampOffset(x)!);
  const heights = [15, 105, 195, 285]
    .map((x) => {
      return `<text transform="translate(${xy({ x, z: 80 })})" x="2.5" font-size="5.8" fill="#487162">${g.height(x, 80).toFixed(1)} m</text>`;
    })
    .join('');
  const terrain = `<rect x="-190" y="-200" width="380" height="400" fill="#edf0e6"/>
    <path d="${edge}L-200,-220L-200,220Z" fill="#dce6d0"/>${contours()}${heights}
    ${line(edge, '#648474', 0.45, '2 2')}
    ${line(ramp, '#52676b', 5)}${line(ramp, '#adbab4', 3.8)}
    ${line(roadLine, '#41565a', 11)}${line(roadLine, '#d5e2d9', 0.48, '4 5')}
    <text transform="translate(${xy({ x: 37, z: 0 })}) rotate(-90)" text-anchor="middle" font-size="6.5" fill="white" stroke="#41565a" stroke-width="2.5" paint-order="stroke">I-44  ↑</text>`;
  function plan(seed: number) {
    const { lots, streets } = townPlan(g, seed);
    const parcels = lots
      .map((lot) => {
        const [a, b, c, d] = lot.corners;
        const farther = Math.abs(lot.access.z - a.z) > Math.abs(lot.access.z - d.z);
        const front = farther ? along(d, c, 0.5) : along(a, b, 0.5);
        const tick = along(front, farther ? along(a, b, 0.5) : along(d, c, 0.5), 0.18);
        return `<path d="${path(lot.corners)}Z" stroke="#477e72" stroke-width=".42" fill="${lot.relief > 0.8 ? '#90b7a4' : '#b1d3c0'}"/>
      ${line(path([tick, front]), '#194d46', 0.9)}<circle transform="translate(${xy(tick)})" r="1.05" fill="#194d46"/>`;
      })
      .join('');
    const ink = [false, true].map((main) =>
      streets
        .filter((s) => s.main === main)
        .map((s) => traceSegment(s))
        .join(''),
    );
    function traceSegment({ a, b }: (typeof streets)[number]) {
      return path(Array.from({ length: 13 }, (_, i) => along(a, b, i / 12)));
    }
    const grade = Math.max(...streets.map((s) => s.grade)) * 100;
    return `<figure><figcaption><strong>Seed ${seed}</strong><span>${lots.length} lots · ${grade.toFixed(1)}%</span></figcaption>
    <svg viewBox="-82 -185 164 370" role="img" aria-label="Exit 195, seed ${seed}, ${lots.length} lots">
      ${terrain}${parcels}
      ${line(ink[0], '#4d685a', 6.6)}${line(ink[1], '#725338', 8.6)}
      ${line(ink[0], '#fffdf5', 6)}${line(ink[1], '#f5b15c', 8)}
      ${line(ink[1], '#935e2d', 0.55, '2.8 3')}
      <g transform="translate(${xy(g.entry)})"><circle r="4.1" fill="#12483e" stroke="#fff" stroke-width="1.1"/>
      <text x="7" y="2.6" font-size="6.4" font-weight="650" fill="#173b36">Exit 195</text></g>
      <g transform="translate(27 174)" fill="#133831"><path d="M0 0v-3h12.5V0h12.5v-3H12.5" stroke="#133831" stroke-width=".7"/>
      <text font-size="6" y="-6">25 m</text></g>
    </svg></figure>`;
  }
  let batch = 0;
  function show(n: number) {
    batch = n;
    host.innerHTML = [4, 17, 39].map((seed) => plan(seed + n * 40)).join('');
  }
  document.querySelector<HTMLButtonElement>('#reset')!.onclick = () => show(0);
  document.querySelector<HTMLButtonElement>('#next')!.onclick = () => show(batch + 1);
  show(0);
}
openStudy().catch((e) => {
  host.textContent = 'Could not open the route. ' + e.message;
  console.error(e);
});
