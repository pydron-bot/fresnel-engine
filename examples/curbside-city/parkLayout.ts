/**
 * Where Northpass's own buildings stand (`park.ts` draws them, `scripts/blender/curbside_park.py` models them): each
 * at its place in metres, what of it is solid, what steams, and the hill the pass tunnel goes under. Pure: no three.js.
 */
import type { CityMapFile, LiftGrid, MapTerrain, MapTerrainSpan } from '../../src/kits/urban/index';
import { alongSpan, roughHeight } from './island/terrain';
import type { RoadGraph } from './island/roadGraph';

/** A model of `park.glb` at (x, z), turned `rot` (its front faces +z at 0), `y` m up. `far`: how far off it is drawn, m. */
export interface ParkPiece { model: string; x: number; z: number; rot: number; y?: number }
/** Pieces drawn as one: in sight together, or not at all past `reach` m from the player. */
export interface ParkScene { id: string; reach: number; pieces: ParkPiece[] }
/** Something nobody walks or drives through: a block, turned. */
export interface ParkSolid { x: number; z: number; w: number; d: number; rot: number; h: number }

const LAKE_LODGE = [-326, 293] as const;
/** Off the lip of the falls: the lip, the way the water goes, and how far out the cliff's edge stands, m. */
export const FALLS = { x: 470, z: -622, dx: -0.468, dz: 0.8837, edge: 24, top: 109.3, foot: 57.6, wide: 13 } as const;
/** The hot springs' steam rises from here, m: x, z, size. */
export const SPRINGS = { x: -918, z: -102 } as const;
export const SPRING_POOLS: readonly (readonly [number, number, number])[] = [[0, 0, 6.2], [7.4, 3.2, 4], [5, 9, 4.4], [-3.6, 9.2, 4.2], [0.8, 14, 4], [11.4, 8.8, 3.2]];

/** The campground's pitches: x, z, the way each looks. The map's tents and fires are on them too. */
const PITCHES: readonly (readonly [number, number, number])[] = [[-346, -198, 0.4], [-368, -204, 0], [-392, -198, -0.5], [-404, -180, -1.4], [-392, -160, -2.4], [-366, -148, 3.1], [-340, -156, 2.4]];
/** The logging line, from the trestle's end to the mill; and what is left of it across the outlet. */
const LINE: readonly (readonly [number, number])[] = [[-764, 372], [-722, 408], [-670, 438], [-612, 462], [-562, 476]];
const LOST_LINE: readonly (readonly [number, number])[] = [[-836, 288], [-866, 246], [-886, 200]];
/** The way the trains went: down the west shore, over the trestle and in to the mill. */
export const LOGGING_LINE: readonly (readonly [number, number])[] = [...[...LOST_LINE].reverse(), ...LINE];

/** Points every `step` m along a line, each with the way it goes. */
export function* along(line: readonly (readonly [number, number])[], step: number): Generator<{ x: number; z: number; rot: number }> {
  let left = step / 2;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], l = Math.hypot(bx - ax, bz - az);
    for (; left < l; left += step) yield { x: ax + ((bx - ax) * left) / l, z: az + ((bz - az) * left) / l, rot: Math.atan2(bx - ax, bz - az) };
    left -= l;
  }
}

const spanOf = (t: MapTerrain | undefined, id: string): MapTerrainSpan | undefined => t?.spans?.find((s) => s.id === id);
const middle = (s: MapTerrainSpan) => ({ x: (s.from[0] + s.to[0]) / 2, z: (s.from[1] + s.to[1]) / 2, rot: Math.atan2(s.to[0] - s.from[0], s.to[1] - s.from[1]) });

/** The road nearest (x, z) and the way it goes there: the Tunnel Tree and the gateway stand over theirs. */
function onRoad(graph: RoadGraph, x: number, z: number): { x: number; z: number; rot: number } {
  let best = Infinity, out = { x, z, rot: 0 };
  for (const E of graph.edges) {
    for (let i = 0; i + 1 < E.xs.length; i++) {
      const dx = E.xs[i + 1] - E.xs[i], dz = E.zs[i + 1] - E.zs[i], l2 = dx * dx + dz * dz || 1e-6;
      const t = Math.min(1, Math.max(0, ((x - E.xs[i]) * dx + (z - E.zs[i]) * dz) / l2)), px = E.xs[i] + dx * t, pz = E.zs[i] + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; out = { x: px, z: pz, rot: Math.atan2(dx, dz) }; }
    }
  }
  return out;
}

/** Everything the park's kit draws. The bridges and the tunnel follow the map's spans; the rest keeps its place. */
export function parkScenes(map: Pick<CityMapFile, 'terrain'>, graph: RoadGraph): ParkScene[] {
  const scenes: ParkScene[] = [];
  const scene = (id: string, reach: number, pieces: ParkPiece[]) => { if (pieces.length) scenes.push({ id, reach, pieces }); };
  const at = (model: string, x: number, z: number, rot = 0, y?: number): ParkPiece => ({ model, x, z, rot, ...(y === undefined ? {} : { y }) });

  const [lx, lz] = LAKE_LODGE;
  scene('lodge', 1300, [at('Lodge', lx, lz)]);
  scene('lakeside', 330, [
    at('Jetty', lx, 254), at('Canoe0', lx + 2.5, 246), at('Canoe1', lx - 2.6, 243, 0.05), at('Canoe2', lx + 2.6, 240.2, -0.06),
    at('Rack', lx + 19, 263, 1.35), at('Canoe1', lx + 19, 263, 1.35, 0.53), at('Canoe0', lx + 19, 263, 1.35, 1.13), at('Canoe2', lx + 11, 259.6, 0.9),
    at('Cabin0', -388, 294, 0.3), at('Cabin1', -406, 304, 0.55), at('Cabin0', -248, 304, -0.35), at('Cabin1', -231, 318, -0.6),
    at('LogSeat', -292, 270.4, 0.1), at('LogSeat', -289.6, 268, 1.6), at('LogSeat', -270, 278.4, 0.2), at('LogSeat', -272.4, 276, 1.4),
    at('Kiosk', -300, 322, -0.5),
  ]);
  scene('west-jetty', 260, [at('Jetty', -470, 261), at('Canoe2', -467.4, 252, 0.04), at('LogSeat', -462, 266, 2.9)]);
  scene('east-jetty', 260, [at('Jetty', -151, 151, Math.PI / 2), at('Canoe0', -160, 148.4, Math.PI / 2 + 0.05), at('LogSeat', -144, 156, 1.6)]);
  scene('camp-jetty', 260, [at('Jetty', -372, -86, Math.PI), at('Canoe1', -374.6, -77, Math.PI - 0.05), at('Canoe0', -369.4, -75, Math.PI + 0.06), at('Rack', -360, -94, 0.3), at('Canoe2', -360, -94, 0.3, 0.53)]);

  scene('camp', 280, [
    at('Camper', -381, -213, 0.2), at('Camper', -415, -168, 1.5), at('Camper', -352, -138, 2.8), at('Camper', -332, -178, -1.7),
    at('Locker', -357, -193, 0.4), at('Locker', -383, -178, -1.2), at('Locker', -353, -166, 2.6), at('Kiosk', -330, -224, 0.7),
    ...PITCHES.flatMap(([x, z, h]) => {
      const fx = x + Math.sin(h) * 5.2, fz = z + Math.cos(h) * 5.2;
      return [at('LogSeat', fx + Math.sin(h) * 2.1, fz + Math.cos(h) * 2.1, h), at('LogSeat', fx + Math.cos(h) * 2.2, fz - Math.sin(h) * 2.2, h + Math.PI / 2)];
    }),
  ]);

  const line = (pts: readonly (readonly [number, number])[]) => [...along(pts, 12)].map((p) => at('Track', p.x, p.z, p.rot));
  const engine = [...along(LINE, 9.6)].slice(-9);
  scene('mill', 700, [at('Mill', -520, 492)]);
  scene('line', 300, [...line(LINE), ...line(LOST_LINE), ...engine.slice(0, 3).map((p, i) => at(i === 2 ? 'Engine' : 'LogCar', p.x, p.z, p.rot, 0.12))]);
  scene('lookout', 1700, [at('Lookout', 752, 14)]);
  scene('ridge', 360, [at('Kiosk', 741, 36, -0.4), at('Crag0', 772, -10, 0.4), at('Crag2', 738, -20, 2), at('LogSeat', 760, 4, 1.2)]);
  scene('hermit', 260, [at('Cabin1', -770, -392, 0.5), at('FireRing', -764, -383), at('LogSeat', -762, -381, 0.8)]);
  scene('springs', 420, [at('Springs', SPRINGS.x, SPRINGS.z), at('Crag1', -934, -104, 0.6), at('Crag2', -930, -84, 2.2), at('Kiosk', -874, -46, 0.6), at('LogSeat', -896, -90, 1.8), at('LogSeat', -906, -78, 0.4)]);

  const tree = onRoad(graph, -565, -388);
  scene('tunnel-tree', 520, [at('TunnelTree', tree.x, tree.z, tree.rot)]);
  scene('grove', 240, [at('Kiosk', -626, -284, 0.8), at('LogSeat', -548, -376, 1), at('LogSeat', -500, -430, 0.2)]);
  const gate = onRoad(graph, 246, 594);
  scene('gate', 420, [at('Gateway', gate.x, gate.z, gate.rot + Math.PI)]);
  scene('motel', 420, [at('MotelSign', 202.2, 545)]);
  scene('trails', 260, [at('Kiosk', -196, -418, 2.6), at('Kiosk', 640, -284, -0.8), at('LogSeat', -150, -394, 0.3), at('Kiosk', -782, 306, 1.9)]);
  scene('falls', 900, [at('Crag0', 482, -574, 0.3), at('Crag1', 426, -606, 2.1), at('Crag2', 434, -570, 1), at('Crag1', 470, -556, 4)]);
  scene('falls-view', 260, [at('Kiosk', 545, -513, 0.9), at('LogSeat', 546, -528, -1.2), at('LogSeat', 543, -523, -1.2)]);

  for (const [id, span, model, reach] of [['arch', 'arch-bridge', 'Arch', 1400], ['covered', 'covered-bridge', 'Covered', 900], ['trestle', 'trestle', 'Trestle', 1000]] as const) {
    const s = spanOf(map.terrain, span);
    if (s) { const m = middle(s); scene(id, reach, [at(model, m.x, m.z, m.rot)]); }
  }
  const bore = spanOf(map.terrain, 'pass-tunnel');
  if (bore) {
    const { rot } = middle(bore), length = Math.hypot(bore.to[0] - bore.from[0], bore.to[1] - bore.from[1]), n = Math.ceil(length / 8);
    scene('pass', 420, [
      at('Portal', bore.from[0], bore.from[1], rot + Math.PI), at('Portal', bore.to[0], bore.to[1], rot),
      ...Array.from({ length: n }, (_, i) => at('Bore', bore.from[0] + ((bore.to[0] - bore.from[0]) * (i + 0.5)) / n, bore.from[1] + ((bore.to[1] - bore.from[1]) * (i + 0.5)) / n, rot)),
    ]);
  }
  return scenes;
}

/** What of a model is solid, m: middle (x, z), across, along, how tall. */
const SOLID: Readonly<Record<string, readonly (readonly [number, number, number, number, number])[]>> = {
  Lodge: [[0, 0, 17, 18.6, 12], [-15.8, 1, 17, 13, 9], [15.8, 1, 17, 13, 9], [-5.2, 13.4, 1.4, 1.4, 5], [5.2, 13.4, 1.4, 1.4, 5]],
  Cabin0: [[0, 0, 7.4, 6.2, 5]], Cabin1: [[0, 0, 6.6, 5.6, 5]],
  Mill: [[0, -7.6, 38, 0.8, 6], [-13, 7.6, 12, 0.8, 6], [11, 7.6, 16, 0.8, 6], [-19, 0, 0.8, 15, 6], [19, 0, 0.8, 15, 6], [-3, 0, 24, 2.6, 2], [15.5, -4.4, 5.8, 3, 8]],
  Engine: [[0, 0, 2.3, 9.4, 4]], LogCar: [[0, 0, 2.6, 9.2, 3]],
  Lookout: [[-3.2, -3.2, 1.2, 1.2, 9], [3.2, -3.2, 1.2, 1.2, 9], [-3.2, 3.2, 1.2, 1.2, 9], [3.2, 3.2, 1.2, 1.2, 9], [4.6, 0, 1.4, 7, 6]],
  TunnelTree: [[-6.6, 0, 3, 12, 20], [6.6, 0, 3, 12, 20]],
  Gateway: [[-6.6, 0, 1.6, 1.6, 7], [6.6, 0, 1.6, 1.6, 7]],
  Kiosk: [[0, 0, 2.8, 0.5, 2.7]], Locker: [[0, 0, 1.6, 1, 1.2]], LogSeat: [[0, 0, 2.2, 0.5, 0.6]], FireRing: [[0, 0, 1.2, 1.2, 0.4]],
  Camper: [[0, 0, 2, 4.8, 2.9]], Rack: [[0, 0, 1.5, 5, 1.8]],
  MotelSign: [[0, 0, 5.4, 1.4, 9]],
  Crag0: [[0, 0, 6, 5, 6]], Crag1: [[0, 0, 6, 5, 6]], Crag2: [[0, 0, 6, 5, 6]],
  Springs: [[0, 0, 11, 11, 2], [7.4, 3.2, 6.6, 6.6, 1.4], [5, 9, 7.4, 7.4, 1], [-3.6, 9.2, 7, 7, 1]],
  // The parapets, the boards and the bore's walls: 140, 52 and 8 m of each.
  Arch: [[-6.1, 0, 0.6, 140, 1.2], [6.1, 0, 0.6, 140, 1.2]], Covered: [[-4.45, 0, 0.6, 52, 5], [4.45, 0, 0.6, 52, 5]],
  Bore: [[-6.9, 0, 0.8, 8, 9], [6.9, 0, 0.8, 8, 9]], Portal: [[-14, -0.4, 15, 1.8, 9], [14, -0.4, 15, 1.8, 9]],
};

/** The blocks to walk into and round. */
export function parkSolids(scenes: readonly ParkScene[]): ParkSolid[] {
  return scenes.flatMap((s) => s.pieces.flatMap((p) => (p.y ?? 0) > 0.5 ? [] : (SOLID[p.model] ?? []).map(([x, z, w, d, h]) => {
    const c = Math.cos(p.rot), n = Math.sin(p.rot);
    return { x: p.x + x * c + z * n, z: p.z - x * n + z * c, w, d, rot: p.rot, h };
  })));
}

/** The lake's jetties as piers: along their planks from the shore out (`Jetty` in `curbside_park.py`). */
export const parkPiers = (scenes: readonly ParkScene[]): { x: number; z: number; rot: number; length: number; width: number; top: number }[] =>
  scenes.flatMap((s) => s.pieces.filter((p) => p.model === 'Jetty').map((p) => ({ x: p.x, z: p.z, rot: p.rot + Math.PI, length: 18.6, width: 3.2, top: 0.39 })));
/** The canoes that lie on the water: nothing to steer, but not to sail through. */
export const parkCanoes = (scenes: readonly ParkScene[]): ParkSolid[] =>
  scenes.filter((s) => s.pieces.some((p) => p.model === 'Jetty')).flatMap((s) => s.pieces.filter((p) => p.model.startsWith('Canoe') && p.y === undefined).map((p) => ({ x: p.x, z: p.z, w: 0.9, d: 5.2, rot: p.rot, h: 0.6 })));

/** Solids as the flat world takes them, straight with its axes: a turned one is a run of small blocks along itself. */
export function* straight(s: ParkSolid): Generator<{ x: number; z: number; w: number; d: number; h: number }> {
  const c = Math.abs(Math.cos(s.rot)), n = Math.abs(Math.sin(s.rot));
  if (c < 0.05 || n < 0.05) { yield { x: s.x, z: s.z, w: c < 0.05 ? s.d : s.w, d: c < 0.05 ? s.w : s.d, h: s.h }; return; }
  const across = Math.min(s.w, s.d), long = Math.max(s.w, s.d), size = Math.max(0.5, across), count = Math.max(1, Math.round(long / size));
  const dir = s.d >= s.w ? s.rot : s.rot + Math.PI / 2, dx = Math.sin(dir), dz = Math.cos(dir);
  // As wide as covers the block's own width at this turn, no wider.
  const side = size * (0.72 + 0.28 * Math.abs(c - n));
  for (let i = 0; i < count; i++) {
    const k = ((i + 0.5) / count - 0.5) * long;
    yield { x: s.x + dx * k, z: s.z + dz * k, w: Math.max(side, (long / count) * Math.abs(dx)), d: Math.max(side, (long / count) * Math.abs(dz)), h: s.h };
  }
}

// --- The hill over the tunnel ----------------------------------------------------------------------------------------

/** How far each side of the bore the hill was cut open for its road, m. */
export const HILL_SIDE = 26;
/** The hill over a tunnel stands this high over the road at the portal's face. */
const BROW = 11.2;

export interface HillOver {
  /** How high the hill stands over what is drawn below it at (x, z), m; 0 away from it. */
  over(x: number, z: number): number;
  spans: readonly MapTerrainSpan[];
}

/** The land over the map's tunnels: spans the file's land stands well above. Null with none. */
export function hillOver(map: Pick<CityMapFile, 'terrain'>, land: LiftGrid | null): HillOver | null {
  const t = map.terrain;
  if (!t || !land) return null;
  const spans = (t.spans ?? []).filter((s) => s.y && roughHeight(t, (s.from[0] + s.to[0]) / 2, (s.from[1] + s.to[1]) / 2) > (s.y[0] + s.y[1]) / 2 + 10);
  if (!spans.length) return null;
  const { minX, minZ, cell, cols, rows, heights } = land;
  const cut = (x: number, z: number) => {
    const fx = Math.min(cols - 1.001, Math.max(0, (x - minX) / cell)), fz = Math.min(rows - 1.001, Math.max(0, (z - minZ) / cell)), c = Math.floor(fx), r = Math.floor(fz), u = fx - c, v = fz - r, i = r * cols + c;
    return (heights[i] * (1 - u) + heights[i + 1] * u) * (1 - v) + (heights[i + cols] * (1 - u) + heights[i + cols + 1] * u) * v;
  };
  return {
    spans,
    over(x, z) {
      let most = 0;
      for (const s of spans) {
        const { t: k, side, length } = alongSpan(s, x, z);
        if (k < 0 || k > 1 || Math.abs(side) > HILL_SIDE) continue;
        const road = s.y![0] + (s.y![1] - s.y![0]) * k, inward = Math.min(k, 1 - k) * length;
        const brow = road + BROW - Math.max(0, Math.abs(side) - 7.7) * 0.63 + inward * 1.15;
        most = Math.max(most, Math.min(brow, roughHeight(t, x, z)) - cut(x, z));
      }
      return most;
    },
  };
}
