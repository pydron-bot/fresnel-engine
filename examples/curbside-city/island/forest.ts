/**
 * The country's trees, undergrowth and rocks (the original's `world/forest.ts` `scatterForest`), ported 1:1: scattered
 * at load from the map's seed over its grounds (the field's rural kinds): stands of firs in the deep forest, single
 * trees in the open woods, aspens in the meadows, one in some yards, and on the mountains' lower slopes; ferns, salal,
 * logs, stumps and boulders. Each 64 m cell draws from its own keyed stream. Kept clear of roads, lots, pads and props.
 *
 * And the mountains' foot (`world/mountainFoot.ts` `dressMountainFoot`): forest.glb's cliff faces along every
 * mountain edge facing the valley, a talus fan at every third, a crag now and then.
 *
 * Drawn from forest.glb's own models (`forestModels.ts`'s `ForestRenderer`), near the player only.
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile } from '../../../src/kits/urban/index';
import { RURAL, ruralAt, type IslandField } from './islandField';
import { reliefEdges, reliefHeight, reliefInside, type Relief } from './relief';
import type { RoadGraph } from './roadGraph';

export const FOREST_KINDS = ['fir', 'spruce', 'pine', 'fir_young', 'fir_stand', 'aspen', 'cedar', 'fir_tall', 'snag', 'pine_stand', 'spruce_stand'] as const;
export type ForestKind = (typeof FOREST_KINDS)[number];
export const UNDER_KINDS = ['fern', 'salal', 'tall_grass', 'wildflowers', 'log_fallen', 'log_short', 'stump', 'boulder_s', 'boulder_m', 'stump_cut', 'boulder_l', 'rock_cluster', 'rock_slab'] as const;
export type UnderKind = (typeof UNDER_KINDS)[number];

const CELL = 64;
const TREE_STEP = 10;
const UNDER_STEP = 12;
const ROAD_GAP = 6;
const HIGHWAY_GAP = 8;
const UNDER_ROAD_GAP = 2.2;
const LOT_CLEAR = 6;
const PAD_CLEAR = 2;
const STAND_R = 6.5;
const TALL_HEIGHT = 0.85;
const TALL_FROM_ROAD = 26;
const SLOPE_FROM = 8;
const SLOPE_TO = 28;
const GRID = 2;

/** `world/countryProps.ts` COUNTRY_SOLIDS: what of a forest.glb piece stops a car (centre x, z, half sizes). */
type Box = readonly [number, number, number, number];
const posts = (xs: readonly number[], zs: readonly number[], h: number): Box[] => xs.flatMap((x) => zs.map((z) => [x, z, h, h] as const));
const COUNTRY_SOLIDS: Readonly<Record<string, readonly Box[]>> = {
  car_stack: [[0, 0, 1.0, 2.25]], car_wreck: [[0, 0, 0.9, 2.25]], car_crusher: [[0, 0, 4, 1.5]], scrap_pile: [[0, 0, 2.4, 2.0]],
  chainlink_fence: [[0, 0, 2, 0.12]], guard_rail: [[0, 0, 2, 0.15]], outhouse: [[0, 0, 0.6, 0.6]], log_pile: [[0, 0, 1.2, 0.4]],
  hay_bale: [[0, 0, 0.8, 0.75]], gas_pump: [[0, 0, 0.4, 0.25]], lumber_stack: [[0, 0, 3, 1.2]], gas_canopy: posts([-4.5, 4.5], [-2, 2], 0.25),
  church_steeple: [[0, 0, 2, 2]], water_tower: posts([-3.1, 3.1], [-3.1, 3.1], 0.35), welcome_sign: posts([-2.7, 2.7], [0], 0.35),
  sawmill: [...posts([-14.5, -7.25, 0, 7.25, 14.5], [-6.8, 6.8], 0.25), [0, 0, 12, 0.9]], wigwam_burner: [[0, 0, 3.4, 3.4]],
  log_deck: [[0, 0, 6, 2.8]], barn: [[0, 0, 6, 9]], silo: [[0, 0, 1.8, 1.8]], boulder_l: [[0, 0, 1.4, 1.4]], rock_cluster: [[0, 0, 1.7, 1.7]],
  crag: [[0, 0, 2.6, 2.6]], lookout_tower: posts([-2.6, 2.6], [-2.6, 2.6], 0.3), tunnel_portal: [[-7.4, -1, 3.5, 3], [7.4, -1, 3.5, 3]],
  mine_entrance: [[-2.9, -1.4, 1.3, 1.2], [2.9, -1.4, 1.2, 1.2], [0, -2.2, 1.6, 0.4]], drive_in_screen: posts([-9.2, -3, 3, 9.2], [-0.9], 0.3),
  ski_lodge: [[0, 0, 7, 9]], chairlift_tower: [[0, 0, 0.5, 0.5]], covered_bridge: [[-3.4, 0, 0.25, 12], [3.4, 0, 0.25, 12]],
  quarry_crusher: [[-3.5, 0, 2.2, 2.4], [6, 0, 3, 2.6]], carving_shop_sign: posts([-1.1, 1.1], [0], 0.15),
};
function countryFootprint(kind: string): readonly [number, number] {
  const boxes = COUNTRY_SOLIDS[kind];
  if (!boxes) return [1.5, 1.5];
  let hx = 1.5, hz = 1.5;
  for (const [x, z, bx, bz] of boxes) {
    hx = Math.max(hx, Math.abs(x) + bx);
    hz = Math.max(hz, Math.abs(z) + bz);
  }
  return [hx, hz];
}

/** A collider for the collision grid: a circle (`r`) or an oriented box (`hx`, `hz`, `heading`), `h` m tall. */
export type ForestSolid =
  | { shape: 'circle'; x: number; z: number; r: number; h: number }
  | { shape: 'box'; x: number; z: number; hx: number; hz: number; heading: number; h: number };

/**
 * What of each forest.glb tree or rock stops a car, in the model's own frame (x, z, radius): the trunks (a stand's
 * every tree, measured from forest.glb's trunk bases) and the rocks, logs and stumps. Ferns, salal, grass and
 * flowers are driven through.
 */
export const TREE_TRUNKS: Readonly<Partial<Record<ForestKind | UnderKind, ReadonlyArray<readonly [number, number, number]>>>> = {
  fir: [[0, 0, 0.35]], spruce: [[0, 0, 0.3]], pine: [[0, 0, 0.35]], fir_young: [[0, 0, 0.25]], aspen: [[0, 0, 0.25]],
  cedar: [[0, 0, 0.55]], fir_tall: [[0, 0, 0.4]], snag: [[0, 0, 0.35]],
  fir_stand: [[0, 0, 0.38], [3.6, -1.8, 0.32], [-3.4, -2.4, 0.31], [-2.6, 3, 0.36], [2.8, 3.2, 0.3], [4.8, 0.4, 0.3]],
  pine_stand: [[0, 0, 0.3], [4.2, -1.6, 0.3], [-4, -1.2, 0.3], [-1, 3.6, 0.3], [3, 3.19, 0.45], [-5.59, 2, 0.45], [1.6, -4, 0.45]],
  spruce_stand: [[0, 0, 0.3], [2.8, -1.6, 0.3], [-2.7, -1.4, 0.3], [1.4, 2.8, 0.3], [-2, 2.6, 0.3]],
  stump: [[0, 0, 0.42]], stump_cut: [[0, 0, 0.48]], boulder_s: [[0, 0, 0.4]], boulder_m: [[0, 0, 0.8]],
  boulder_l: [[0, 0, 1.55]], rock_cluster: [[0, 0, 1.7]],
};
/** Logs and slabs as boxes (half x, half z, height). */
const UNDER_BOXES: Readonly<Partial<Record<UnderKind, readonly [number, number, number]>>> = {
  log_fallen: [0.55, 3.9, 1.2], log_short: [0.25, 2, 0.45], rock_slab: [2.5, 1.6, 0.75],
};

/**
 * The colliders of a country map: its forest's trunks and rocks (`scatterForest`) and its props' COUNTRY_SOLIDS
 * (the barn, silo, fences, guard rails, car stacks …), each turned by its heading and scaled as drawn.
 */
export const forestSolids = (forest: Forest | null, props: Parameters<typeof forestSolidSteps>[1]): ForestSolid[] => allAtOnce(forestSolidSteps(forest, props));

/** {@link forestSolids} in small steps. */
export function* forestSolidSteps(forest: Forest | null, props: ReadonlyArray<{ kind: string; x: number; z: number; heading?: number; scale?: number }>): Steps<ForestSolid[]> {
  const out: ForestSolid[] = [];
  const place = function* (s: Scatter, names: readonly string[]): Steps<void> {
    for (let i = 0; i < s.count; i++) {
      if (i % 512 === 0) yield 'the woods: trunks';
      const kind = names[s.kind[i]];
      const sc = s.scale[i], h = names === FOREST_KINDS ? 8 : 1.2 * s.height[i];
      const c = Math.cos(s.heading[i]), sn = Math.sin(s.heading[i]);
      for (const [lx, lz, r] of TREE_TRUNKS[kind as ForestKind] ?? []) {
        // three.js Y rotation: (x, z) → (x cos + z sin, −x sin + z cos).
        out.push({ shape: 'circle', x: s.x[i] + (lx * c + lz * sn) * sc, z: s.z[i] + (-lx * sn + lz * c) * sc, r: r * sc, h });
      }
      const box = UNDER_BOXES[kind as UnderKind];
      if (box) out.push({ shape: 'box', x: s.x[i], z: s.z[i], hx: box[0] * sc, hz: box[1] * sc, heading: s.heading[i], h: box[2] * sc });
    }
  };
  if (forest) {
    yield* place(forest.trees, FOREST_KINDS);
    yield* place(forest.under, UNDER_KINDS);
  }
  for (const p of props) {
    const boxes = COUNTRY_SOLIDS[p.kind];
    if (!boxes) continue;
    const sc = p.scale ?? 1, yaw = p.heading ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [lx, lz, hx, hz] of boxes) {
      out.push({ shape: 'box', x: p.x + (lx * c + lz * sn) * sc, z: p.z + (-lx * sn + lz * c) * sc, hx: hx * sc, hz: hz * sc, heading: yaw, h: 3 });
    }
  }
  return out;
}

/** The original's `keyedStream` (world/random.ts). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function keyedStream(seed: number, salt: number, a: number, b: number): () => number {
  let h = Math.imul(seed ^ 0x2545f491, 0x9e3779b1) ^ salt;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) ^ (a | 0);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ (b | 0);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return mulberry32((h ^ (h >>> 15)) >>> 0);
}

export interface Scatter {
  count: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  heading: Float32Array;
  scale: Float32Array;
  height: Float32Array;
  kind: Uint8Array;
}
export interface Forest { trees: Scatter; under: Scatter }

/** A map's island in the forest's terms (the original's `LowKeyIsland` pieces it reads). */
export interface ForestIsland {
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  lots: ReadonlyArray<{ x: number; z: number; w: number; d: number; rot: number }>;
  pads: ReadonlyArray<{ x: number; z: number; w: number; d: number; rot: number }>;
  props: ReadonlyArray<{ kind: string; x: number; z: number; heading: number; scale: number }>;
  obstacles: ReadonlyArray<{ minX: number; minZ: number; maxX: number; maxZ: number }>;
  parked: ReadonlyArray<{ x: number; z: number; heading: number }>;
  graph: RoadGraph;
}

/** The island a map file makes for the forest (its lots, pads, props, the trees' and lamps' boxes, parking). */
export function forestIsland(map: CityMapFile, graph: RoadGraph, bounds: ForestIsland['bounds']): ForestIsland {
  const props = (map.props ?? []).map((p) => ({ kind: p.kind, x: p.x, z: p.z, heading: p.heading ?? 0, scale: p.scale ?? 1 }));
  const obstacles: Array<{ minX: number; minZ: number; maxX: number; maxZ: number }> = [];
  for (const l of map.lots) {
    const s = Math.abs(Math.sin(l.rot)), c = Math.abs(Math.cos(l.rot));
    const ex = (l.w / 2) * c + (l.d / 2) * s, ez = (l.w / 2) * s + (l.d / 2) * c;
    obstacles.push({ minX: l.x - ex, minZ: l.z - ez, maxX: l.x + ex, maxZ: l.z + ez });
  }
  for (const p of props) {
    const h = p.kind === 'streetlamp' ? 0.3 : ['palm', 'tree_round', 'tree_tall'].includes(p.kind) ? 0.4 : 0;
    if (h > 0) obstacles.push({ minX: p.x - h, minZ: p.z - h, maxX: p.x + h, maxZ: p.z + h });
  }
  const parking = ((map as unknown as { parking?: Array<{ x: number; z: number; heading: number }> }).parking ?? []);
  return { bounds, lots: map.lots, pads: map.pads ?? [], props, obstacles, parked: parking, graph };
}

export const scatterForest = (island: ForestIsland, field: IslandField, relief: Relief | null, seed: number): Forest | null => allAtOnce(forestSteps(island, field, relief, seed));

/** {@link scatterForest} in small steps. */
export function* forestSteps(island: ForestIsland, field: IslandField, relief: Relief | null, seed: number): Steps<Forest | null> {
  if (!field.rural) return null;
  const b = island.bounds;
  const cols = Math.ceil((b.maxX - b.minX) / GRID);
  const rows = Math.ceil((b.maxZ - b.minZ) / GRID);
  const blocked = new Uint8Array(cols * rows);
  const clear = new Uint8Array(cols * rows).fill(255);
  const cellOf = (x: number, z: number) => {
    const c = Math.floor((x - b.minX) / GRID), r = Math.floor((z - b.minZ) / GRID);
    return c >= 0 && r >= 0 && c < cols && r < rows ? r * cols + c : -1;
  };
  const stampRect = (cx: number, cz: number, hx: number, hz: number, rot: number) => {
    const s = Math.sin(rot), c = Math.cos(rot);
    const reach = Math.hypot(hx, hz);
    const c0 = Math.floor((cx - reach - b.minX) / GRID), c1 = Math.floor((cx + reach - b.minX) / GRID);
    const r0 = Math.floor((cz - reach - b.minZ) / GRID), r1 = Math.floor((cz + reach - b.minZ) / GRID);
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
      for (let k = Math.max(0, c0); k <= Math.min(cols - 1, c1); k++) {
        const dx = b.minX + (k + 0.5) * GRID - cx, dz = b.minZ + (r + 0.5) * GRID - cz;
        if (Math.abs(dx * c - dz * s) <= hx && Math.abs(dx * s + dz * c) <= hz) blocked[r * cols + k] = 1;
      }
    }
  };
  for (const l of island.lots) stampRect(l.x, l.z, l.w / 2 + LOT_CLEAR, l.d / 2 + LOT_CLEAR, l.rot);
  for (const p of island.pads) stampRect(p.x, p.z, p.w / 2 + PAD_CLEAR, p.d / 2 + PAD_CLEAR, p.rot);
  yield 'the woods: clearings';
  for (const p of island.props) {
    const [hx, hz] = countryFootprint(p.kind);
    stampRect(p.x, p.z, hx * p.scale + 0.5, hz * p.scale + 0.5, p.heading);
  }
  for (const o of island.obstacles) stampRect((o.minX + o.maxX) / 2, (o.minZ + o.maxZ) / 2, (o.maxX - o.minX) / 2 + 1, (o.maxZ - o.minZ) / 2 + 1, 0);
  for (const s of island.parked) stampRect(s.x, s.z, 2, 3.5, s.heading);
  const g = island.graph;
  for (const E of g.edges) {
    yield 'the woods: clearings';
    const hw = E.width / 2;
    const reach = hw + 12;
    const span = Math.ceil(reach / GRID);
    const off = hw + (E.kind === 'highway' ? HIGHWAY_GAP - ROAD_GAP : 0) - 4;
    let lastX = Infinity, lastZ = Infinity;
    for (let i = 0; i < E.xs.length; i++) {
      if (i % 64 === 63) yield 'the woods: clearings';
      const ex = E.xs[i], ez = E.zs[i];
      if (i < E.xs.length - 1 && (ex - lastX) ** 2 + (ez - lastZ) ** 2 < 9) continue;
      lastX = ex;
      lastZ = ez;
      const pc = Math.floor((ex - b.minX) / GRID), pr = Math.floor((ez - b.minZ) / GRID);
      for (let r = Math.max(0, pr - span); r <= Math.min(rows - 1, pr + span); r++) {
        const dz = b.minZ + (r + 0.5) * GRID - ez;
        for (let c = Math.max(0, pc - span); c <= Math.min(cols - 1, pc + span); c++) {
          const dx = b.minX + (c + 0.5) * GRID - ex;
          const k = r * cols + c;
          const near = clear[k] * 0.25 + off;
          const d2 = dx * dx + dz * dz;
          if (near > 0 && d2 >= near * near) continue;
          const q = Math.max(0, Math.min(255, Math.round((Math.sqrt(d2) - off) * 4)));
          if (q < clear[k]) clear[k] = q;
        }
      }
    }
  }
  for (const n of g.nodes) {
    if (n.radius <= 0) continue;
    const i = cellOf(n.x, n.z);
    if (i >= 0) blocked[i] = 1;
  }
  const clearAt = (x: number, z: number) => {
    const i = cellOf(x, z);
    return i < 0 ? -4 : clear[i] / 4 - 4;
  };
  const ringX = [0, 1, 0.5, -0.5, -1, -0.5, 0.5], ringZ = [0, 0, 0.866, 0.866, 0, -0.866, -0.866];
  const free = (x: number, z: number, r: number, gap: number) => {
    for (let k = 0; k < 7; k++) {
      const i = cellOf(x + ringX[k] * r, z + ringZ[k] * r);
      if (i < 0 || blocked[i] || clear[i] / 4 - 4 < gap) return false;
    }
    return true;
  };

  const trees = scatter(24000);
  const under = scatter(16000);
  const tk = (k: ForestKind) => FOREST_KINDS.indexOf(k);
  const uk = (k: UnderKind) => UNDER_KINDS.indexOf(k);
  const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL);
  const z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (cx % 8 === 0) yield 'the woods';
      const rand = keyedStream(seed, 0xf0e5, cx, cz);
      for (let gz = 0; gz < CELL; gz += TREE_STEP) {
        for (let gx = 0; gx < CELL; gx += TREE_STEP) {
          const x = cx * CELL + gx + rand() * TREE_STEP, z = cz * CELL + gz + rand() * TREE_STEP;
          const roll = rand(), pick = rand(), size = rand(), turn = rand() * Math.PI * 2;
          const inMountain = relief ? reliefInside(relief, x, z) : -1e6;
          if (inMountain > -3) {
            if (!relief || inMountain < SLOPE_FROM || inMountain > SLOPE_TO) continue;
            const y = reliefHeight(relief, x, z);
            if (y < 0.5 || roll > 0.75 * (1 - inMountain / SLOPE_TO)) continue;
            add(trees, x, z, y - 0.3, turn, pick < 0.55 ? tk('spruce') : pick < 0.8 ? tk('fir_young') : tk('fir'), size * 0.6);
            continue;
          }
          const ground = ruralAt(field, x, z);
          if (ground === RURAL.forest) {
            if (roll < 0.45) {
              if (free(x, z, STAND_R * 0.75, ROAD_GAP + STAND_R * 0.6)) add(trees, x, z, 0, turn, standKind(x, z), size);
              else if (free(x, z, 1.5, ROAD_GAP)) addSingle(trees, x, z, turn, single(pick, x, z, ground, clearAt(x, z)), size);
            } else if (roll < 0.8 && free(x, z, 1.5, ROAD_GAP)) addSingle(trees, x, z, turn, single(pick, x, z, ground, clearAt(x, z)), size);
          } else if (ground === RURAL.woods) {
            if (roll < 0.78 && free(x, z, 1.5, ROAD_GAP)) addSingle(trees, x, z, turn, pick < 0.12 ? tk('fir_young') : single(pick, x, z, ground, clearAt(x, z)), size);
          } else if (ground === RURAL.meadow) {
            const clump = Math.sin(x * 0.021 + 1.3) * Math.sin(z * 0.017 - 0.7);
            const edge = meadowEdge(field, x, z);
            const p = clump > 0.55 ? 0.6 : edge && clump > -0.2 ? 0.5 : 0.08;
            if (roll < p && free(x, z, 1.5, ROAD_GAP)) add(trees, x, z, 0, turn, clump > 0.55 || edge || pick < 0.5 ? tk('aspen') : pick < 0.8 ? tk('fir_young') : tk('pine'), size);
          } else if (ground === RURAL.lawn) {
            if (roll < 0.05 && free(x, z, 1.5, ROAD_GAP)) add(trees, x, z, 0, turn, pick < 0.5 ? tk('aspen') : tk('fir'), size);
          }
        }
      }
      for (let gz = 0; gz < CELL; gz += UNDER_STEP) {
        for (let gx = 0; gx < CELL; gx += UNDER_STEP) {
          const x = cx * CELL + gx + rand() * UNDER_STEP, z = cz * CELL + gz + rand() * UNDER_STEP;
          const roll = rand(), pick = rand(), size = rand(), turn = rand() * Math.PI * 2;
          if (relief && reliefInside(relief, x, z) > -2) continue;
          const ground = ruralAt(field, x, z);
          if (ground < 0 || ground === RURAL.gravel || ground === RURAL.dirt || ground === RURAL.lawn) continue;
          const i = cellOf(x, z);
          if (i < 0 || blocked[i] || clearAt(x, z) < UNDER_ROAD_GAP) continue;
          let kind: UnderKind | null = null;
          if (ground === RURAL.meadow) {
            kind = roll < 0.3 ? 'tall_grass' : roll < 0.42 ? 'wildflowers' : roll < 0.45 ? 'boulder_s' : null;
          } else {
            kind = roll < 0.35 ? 'fern' : roll < 0.5 ? 'salal' : roll < 0.56 ? 'stump' : roll < 0.6 ? 'log_fallen' : roll < 0.63 ? 'log_short' : roll < 0.7 ? 'boulder_s' : roll < 0.73 ? 'boulder_m' : null;
            if (!kind && roll > 0.9) kind = pick < 0.25 ? 'boulder_l' : pick < 0.4 ? 'rock_cluster' : pick < 0.55 ? 'rock_slab' : ground === RURAL.woods && pick < 0.8 ? 'stump_cut' : null;
            const reach = kind === 'log_fallen' ? 4.5 : kind === 'boulder_m' ? 1.2 : kind === 'boulder_l' || kind === 'rock_cluster' ? 2.2 : kind === 'rock_slab' ? 3.2 : 0;
            if (kind && reach && !free(x, z, reach, UNDER_ROAD_GAP + 2)) kind = null;
          }
          if (kind) add(under, x, z, 0, turn, uk(kind), size + pick * 0.01);
        }
      }
    }
  }
  return { trees, under };
}

function singleConifer(pick: number): number {
  return FOREST_KINDS.indexOf(pick < 0.5 ? 'fir' : pick < 0.75 ? 'spruce' : pick < 0.92 ? 'pine' : 'fir_young');
}
export function dampAt(x: number, z: number): number {
  return 0.5 + 0.35 * Math.sin(x * 0.0093 + 0.4) * Math.sin(z * 0.0071 - 1.2) + 0.25 * Math.sin((x - z) * 0.0047 + 2.1) - z * 0.00018;
}
const dryAt = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.0061 - 0.8) * Math.sin(z * 0.0083 + 0.5);
const coldAt = (x: number, z: number) => 0.5 + 0.4 * Math.sin(x * 0.0057 + 2.3) * Math.sin(z * 0.0049 - 0.3) - z * 0.0003;
function standKind(x: number, z: number): number {
  if (dampAt(x, z) < 0.62 && dryAt(x, z) > 0.72) return FOREST_KINDS.indexOf('pine_stand');
  if (coldAt(x, z) > 0.72) return FOREST_KINDS.indexOf('spruce_stand');
  return FOREST_KINDS.indexOf('fir_stand');
}
function single(pick: number, x: number, z: number, ground: number, clear: number): number {
  if (pick > 0.975) return FOREST_KINDS.indexOf('snag');
  if (dampAt(x, z) > 0.78 && pick < 0.6) return FOREST_KINDS.indexOf('cedar');
  if (ground === RURAL.forest && clear > TALL_FROM_ROAD && pick > 0.4 && pick < 0.5) return FOREST_KINDS.indexOf('fir_tall');
  return singleConifer(pick);
}
function meadowEdge(field: IslandField, x: number, z: number): boolean {
  for (let k = 0; k < 4; k++) {
    const g = ruralAt(field, x + EDGE_X[k], z + EDGE_Z[k]);
    if (g === RURAL.forest || g === RURAL.woods) return true;
  }
  return false;
}
const EDGE_X = [14, -14, 0, 0], EDGE_Z = [0, 0, 14, -14];
function addSingle(s: Scatter, x: number, z: number, heading: number, kind: number, size: number): void {
  add(s, x, z, 0, heading, kind, size);
  if (kind === FOREST_KINDS.indexOf('fir_tall')) s.height[s.count - 1] *= TALL_HEIGHT;
}
function scatter(cap: number): Scatter {
  return { count: 0, x: new Float32Array(cap), z: new Float32Array(cap), y: new Float32Array(cap), heading: new Float32Array(cap), scale: new Float32Array(cap), height: new Float32Array(cap), kind: new Uint8Array(cap) };
}
function add(s: Scatter, x: number, z: number, y: number, heading: number, kind: number, size: number): void {
  if (s.count >= s.x.length) return;
  const i = s.count++;
  s.x[i] = x;
  s.z[i] = z;
  s.y[i] = y;
  s.heading[i] = heading;
  s.scale[i] = 0.8 + size * 0.4;
  s.height[i] = s.scale[i] * (0.92 + ((size * 7.31) % 1) * 0.16);
  s.kind[i] = kind;
}

/** A model placed with its own scales (the foot's cliffs, talus and crags). */
export interface FootPiece { kind: string; x: number; z: number; y: number; heading: number; sx: number; sy: number; sz: number }

/** `dressMountainFoot`: cliffs along the mountains' foot facing the valley, talus fans, the odd crag. */
export const dressMountainFoot = (relief: Relief, bounds: ForestIsland['bounds'], cut?: ReadonlyArray<{ x: number; z: number }>): FootPiece[] => allAtOnce(mountainFootSteps(relief, bounds, cut));

/** {@link dressMountainFoot} in small steps. */
export function* mountainFootSteps(relief: Relief, bounds: ForestIsland['bounds'], cut: ReadonlyArray<{ x: number; z: number }> = []): Steps<FootPiece[]> {
  const SPACING = 15, CRAG_SCALE = 0.62, CUT_CLEAR = 16;
  const segs = reliefEdges(relief);
  const props: FootPiece[] = [];
  const placed = new Map<number, Array<[number, number]>>();
  const key = (x: number, z: number) => Math.floor(x / SPACING) * 4096 + Math.floor(z / SPACING);
  const near = (x: number, z: number) => {
    const cx = Math.floor(x / SPACING), cz = Math.floor(z / SPACING);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const [px, pz] of placed.get((cx + dx) * 4096 + cz + dz) ?? []) if ((px - x) ** 2 + (pz - z) ** 2 < SPACING * SPACING) return true;
      }
    }
    return false;
  };
  const frac = (v: number) => v - Math.floor(v);
  const hash = (x: number, z: number) => frac(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
  let n = 0;
  for (let k = 0; k < segs.length; k += 6) {
    if (k % 6144 === 0) yield 'mountains: cliffs at their foot';
    const mx = (segs[k] + segs[k + 2]) / 2, mz = (segs[k + 1] + segs[k + 3]) / 2;
    const nx = segs[k + 4], nz = segs[k + 5];
    if (reliefHeight(relief, mx + nx * 8, mz + nz * 8) <= 0.5) continue;
    if (mx < bounds.minX - 20 || mx > bounds.maxX + 20 || mz < bounds.minZ - 20 || mz > bounds.maxZ + 20) continue;
    if (near(mx, mz) || cut.some((c) => (c.x - mx) ** 2 + (c.z - mz) ** 2 < CUT_CLEAR * CUT_CLEAR)) continue;
    const list = placed.get(key(mx, mz)) ?? [];
    list.push([mx, mz]);
    placed.set(key(mx, mz), list);
    const h = hash(mx, mz);
    const heading = Math.atan2(-nx, -nz);
    const across = 0.9 + 0.25 * frac(h * 7.1);
    props.push({ kind: frac(h * 3.3) < 0.65 ? 'cliff_face' : 'cliff_face_b', x: mx + nx * 3, z: mz + nz * 3, y: 0, heading: heading + (frac(h * 5.7) - 0.5) * 0.12, sx: across, sy: 0.85 + 0.25 * frac(h * 9.3), sz: 1 });
    if (n % 3 === 1) {
      const tx = mx - nx * 3.4, tz = mz - nz * 3.4;
      props.push({ kind: 'talus', x: tx, z: tz, y: 0, heading, sx: 0.9 + 0.2 * frac(h * 11.1), sy: 1, sz: 0.9 + 0.2 * frac(h * 13.7) });
    }
    if (n % 11 === 5) {
      const gx = mx + nx * 11, gz = mz + nz * 11;
      props.push({ kind: 'crag', x: gx, z: gz, y: reliefHeight(relief, gx, gz) - 0.6, heading: h * 6.283, sx: CRAG_SCALE, sy: CRAG_SCALE, sz: CRAG_SCALE });
    }
    n++;
  }
  return props;
}
