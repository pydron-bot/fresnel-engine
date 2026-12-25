/**
 * A map's ground as numbers (`IslandField`) and how far it reaches: worked out from the map file alone, without
 * three.js, so that a worker can do it (`town/plain.ts`).
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile } from '../../../src/kits/urban/index';
import { islandFieldSteps, isRuralKind, landKind, RURAL, RURAL_CELL, type IslandField } from './islandField';
import type { RoadGraph } from './roadGraph';

/** How far a linked road's run-on reaches past its crossing (`game/crossing.ts` LINK_RUN_ON, MIST_FROM). */
const LINK_RUN_ON = 250;
const MIST_FROM = 140;

/** The map's extent as the original's `finishIsland` takes it (its land, not the mountains; the roads' ends). */
export function islandBounds(map: CityMapFile, graph: RoadGraph): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const add = (x: number, z: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  };
  for (const s of map.surfaces) if (landKind(s.kind) && s.kind !== 'mountain') for (const [x, z] of s.poly) add(x, z);
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  graph.nodes.forEach((n, i) => {
    if (!n.linked || n.edges.length !== 1) return add(n.x, n.z);
    const E = graph.edges[n.edges[0]];
    const runOn = Math.max(0, Math.min(LINK_RUN_ON, E.length - MIST_FROM - 20));
    graph.centre(n.edges[0], E.b === i ? E.length - runOn : runOn, P);
    add(P.x, P.z);
  });
  return { minX: minX - 60, minZ: minZ - 60, maxX: maxX + 60, maxZ: maxZ + 60 };
}

/** `stampCountryGround`: a lawn round every lot, a grassy verge along every road (over forest floor and open woods). */
export function* stampCountryGround(field: IslandField, lots: CityMapFile['lots'], graph: RoadGraph): Steps<void> {
  const u = field.rural;
  if (!u) return;
  const LAWN_SIDE = 7, LAWN_FRONT = 12, VERGE = 4.5;
  const { cols, rows, cell, minX, minZ } = field;
  const set = (c: number, r: number, code: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (u[i] === RURAL.forest || u[i] === RURAL.woods || (code === RURAL.lawn && u[i] === RURAL.meadow)) u[i] = code;
  };
  for (const l of lots) {
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const tx = fz, tz = -fx;
    const hw = l.w / 2 + LAWN_SIDE;
    const back = -l.d / 2 - LAWN_SIDE, front = l.d / 2 + LAWN_FRONT;
    const reach = Math.hypot(hw, Math.max(-back, front));
    const c0 = Math.floor((l.x - reach - minX) / cell), c1 = Math.floor((l.x + reach - minX) / cell);
    const r0 = Math.floor((l.z - reach - minZ) / cell), r1 = Math.floor((l.z + reach - minZ) / cell);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = minX + (c + 0.5) * cell - l.x, dz = minZ + (r + 0.5) * cell - l.z;
        const a = dx * tx + dz * tz, b = dx * fx + dz * fz;
        if (Math.abs(a) <= hw && b >= back && b <= front) set(c, r, RURAL.lawn);
      }
    }
  }
  for (const [e, E] of graph.edges.entries()) {
    if (e % 8 === 0) yield 'the ground field: lawns, verges';
    const reach = E.width / 2 + VERGE;
    const span = Math.ceil(reach / cell);
    for (let i = 0; i < E.xs.length; i++) {
      const pc = Math.floor((E.xs[i] - minX) / cell), pr = Math.floor((E.zs[i] - minZ) / cell);
      for (let r = pr - span; r <= pr + span; r++) {
        for (let c = pc - span; c <= pc + span; c++) {
          const dx = minX + (c + 0.5) * cell - E.xs[i], dz = minZ + (r + 0.5) * cell - E.zs[i];
          if (dx * dx + dz * dz <= reach * reach) set(c, r, RURAL.meadow);
        }
      }
    }
  }
}

/** The map's field (`buildIslandWorld`'s): 4 m on a country map, else 2 m; the country's grounds stamped. */
export const bakeMapField = (map: CityMapFile, graph: RoadGraph): IslandField => allAtOnce(mapFieldSteps(map, graph));

/** {@link bakeMapField} in small steps. */
export function* mapFieldSteps(map: CityMapFile, graph: RoadGraph): Steps<IslandField> {
  const shapes = map.surfaces.map((s) => {
    const poly = new Float32Array(s.poly.length * 2);
    s.poly.forEach(([x, z], i) => { poly[i * 2] = x; poly[i * 2 + 1] = z; });
    return { kind: s.kind, poly };
  });
  const field = yield* islandFieldSteps(shapes, islandBounds(map, graph), shapes.some((s) => isRuralKind(s.kind)) ? RURAL_CELL : 2);
  yield* stampCountryGround(field, map.lots, graph);
  yield 'the ground field: lawns, verges';
  return field;
}
