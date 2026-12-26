/**
 * A map's own land in relief (its file's `terrain`): what `WorldLift` raises the world by. The file has the land
 * roughly, every 20 m or so. This cuts the roads into it (each as wide as its paving, level across, no steeper than a
 * loaded truck climbs, and all at one height where they meet), levels the lots, pads and buildings, flattens the
 * lakes, and carries roads over gorges and through hills on its `spans`. Move a road or a lot in Studio and the land
 * follows. By the sea (`terrain.sea`) the water lies at 0, and piers stand at the height they leave the shore at.
 * Pure: no three.js.
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile, LiftGrid, MapTerrain, MapTerrainSpan } from '../../../src/kits/urban/index';
import { forwardSpeed } from '../../../src/physics/arcadeVehicle';
import type { VehicleState } from '../../../src/kits/vehicles/index';
import { coastDistance, type IslandField } from './islandField';
import type { RoadGraph } from './roadGraph';

/** The baked grid's cells, m. By the sea finer: a quay's edge is a step. */
export const TERRAIN_CELL = 4;
export const COAST_CELL = 2;
/** By the water with land higher than this at its edge: a quay, m. How far behind its wall the ground stays under the paving, m. */
export const QUAY_HIGH = 0.6;
export const QUAY_WALK = 6;
/** The steepest a road goes, metres a metre. */
export const ROAD_GRADE = 0.105;
/** Level past the paving's edge, and how far the cutting or bank beside it reaches, m. */
const SHOULDER = 2.5;
const BANK = 11;
/** Level round a building or a yard, and its bank. */
const YARD = 3;
const YARD_BANK = 9;
/** Land steeper than this is a cliff: nobody walks or drives up it. */
export const CLIFF = 0.95;

const ease = (t: number): number => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};
const cubic = (a: number, b: number, c: number, d: number, t: number): number =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** The file's land at (x, z), m: smooth through its samples. */
export function roughHeight(t: MapTerrain, x: number, z: number): number {
  const fx = Math.min(t.cols - 1, Math.max(0, (x - t.minX) / t.cell)), fz = Math.min(t.rows - 1, Math.max(0, (z - t.minZ) / t.cell));
  const c = Math.min(t.cols - 2, Math.floor(fx)), r = Math.min(t.rows - 2, Math.floor(fz));
  const tx = fx - c, tz = fz - r;
  const at = (i: number, j: number) => t.heights[Math.min(t.rows - 1, Math.max(0, r + j)) * t.cols + Math.min(t.cols - 1, Math.max(0, c + i))];
  const row = (j: number) => cubic(at(-1, j), at(0, j), at(1, j), at(2, j), tx);
  return cubic(row(-1), row(0), row(1), row(2), tz) / 10;
}

/** How far (x, z) lies along a span (0..1 between its ends) and to its side, m. */
export function alongSpan(s: MapTerrainSpan, x: number, z: number): { t: number; side: number; length: number } {
  const dx = s.to[0] - s.from[0], dz = s.to[1] - s.from[1], length = Math.hypot(dx, dz) || 1;
  const px = x - s.from[0], pz = z - s.from[1];
  return { t: (px * dx + pz * dz) / (length * length), side: (px * dz - pz * dx) / length, length };
}

/** How high a span's deck is at `t` along it (0..1), m, its ends at `a` and `b`: straight, or humped. */
const deckAt = (s: MapTerrainSpan, t: number, a: number, b: number): number => a + (b - a) * t + (s.rise ?? 0) * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 2;

/** Each road's height along it, at its centreline's samples, m. */
export type RoadProfiles = readonly Float32Array[];

/**
 * The roads' heights: the land under them, eased along the road until it is smooth and no steeper than
 * {@link ROAD_GRADE}. Roads that meet share their meeting's height, level across its disc. On a span, straight
 * between its ends.
 */
export function roadProfiles(t: MapTerrain, graph: RoadGraph): RoadProfiles {
  return allAtOnce(roadProfileSteps(t, graph));
}

export function* roadProfileSteps(t: MapTerrain, graph: RoadGraph): Steps<RoadProfiles> {
  const spans = t.spans ?? [];
  // Pulled to the land a little, to its neighbours along the road a lot.
  const HOLD = 0.03;
  const spanAt = (x: number, z: number, half: number): MapTerrainSpan | undefined => spans.find((s) => {
    const a = alongSpan(s, x, z);
    return a.t >= 0 && a.t <= 1 && Math.abs(a.side) < Math.max(half, s.width / 2);
  });
  const nodeH = Float64Array.from(graph.nodes, (n) => roughHeight(t, n.x, n.z));
  const land = graph.edges.map((E) => Float64Array.from(E.xs, (x, i) => {
    const s = spanAt(x, E.zs[i], 2);
    if (!s) return roughHeight(t, x, E.zs[i]);
    const k = alongSpan(s, x, E.zs[i]).t, [from, to] = s.y ?? [roughHeight(t, s.from[0], s.from[1]), roughHeight(t, s.to[0], s.to[1])];
    return deckAt(s, k, from, to);
  }));
  // Held to a span all along it; not at all to the hillside or the rim just before one.
  const hold = graph.edges.map((E) => Float64Array.from(E.xs, (x, i) => {
    const z = E.zs[i];
    if (spanAt(x, z, 2)) return 0.5;
    return spans.some((s) => Math.min(Math.hypot(x - s.from[0], z - s.from[1]), Math.hypot(x - s.to[0], z - s.to[1])) < 40) ? 0.002 : HOLD;
  }));
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const h = land.map((a) => a.slice());
  for (let pass = 0; pass < 240; pass++) {
    const sum = new Float64Array(nodeH.length), count = new Float64Array(nodeH.length);
    graph.edges.forEach((E, e) => {
      const a = h[e], n = a.length, L = land[e];
      a[0] = nodeH[E.a];
      a[n - 1] = nodeH[E.b];
      const ra = graph.nodes[E.a].radius, rb = graph.nodes[E.b].radius;
      for (let k = 1; k < n - 1; k++) {
        const i = pass & 1 ? n - 1 - k : k;
        if (E.cum[i] < ra) { a[i] = a[0]; continue; }
        if (E.length - E.cum[i] < rb) { a[i] = a[n - 1]; continue; }
        const before = E.cum[i] - E.cum[i - 1] || 1e-3, after = E.cum[i + 1] - E.cum[i] || 1e-3;
        const mean = (a[i - 1] * after + a[i + 1] * before) / (before + after);
        a[i] = mean + (L[i] - mean) * hold[e][i];
      }
      // What a junction hears from each road: its height just out of the disc.
      const first = E.cum.findIndex((s) => s >= ra && s > 0), last = E.cum.findIndex((s) => E.length - s < rb || s >= E.length) - 1;
      if (first > 0) { sum[E.a] += a[Math.min(first, n - 1)]; count[E.a]++; }
      if (last > 0) { sum[E.b] += a[last]; count[E.b]++; }
    });
    graph.nodes.forEach((n, i) => {
      if (count[i]) nodeH[i] += (sum[i] / count[i] + (roughHeight(t, n.x, n.z) - sum[i] / count[i]) * HOLD - nodeH[i]) * 0.8;
    });
    if ((pass + 1) % 30 === 0 || now() - since >= 4) { yield 'hills: roads'; since = now(); }
  }
  // No steeper than a truck climbs: halfway between the lowest roads that clear every hump at that grade and the
  // highest that dip into every hollow. Both keep to it everywhere, so their middle does.
  const most = (E: RoadGraph['edges'][number], i: number) =>
    E.cum[i + 1] <= graph.nodes[E.a].radius || E.length - E.cum[i] <= graph.nodes[E.b].radius ? 0 : ROAD_GRADE * (E.cum[i + 1] - E.cum[i]);
  const envelope = function* (sign: 1 | -1): Steps<{ roads: Float64Array[]; nodes: Float64Array }> {
    const out = h.map((a) => a.map((v) => v * sign)), nodes = nodeH.map((v) => v * sign);
    for (let pass = 0, moved = true; moved && pass < 60; pass++) {
      moved = false;
      graph.edges.forEach((E, e) => {
        const a = out[e], n = a.length;
        a[0] = Math.max(a[0], nodes[E.a]);
        a[n - 1] = Math.max(a[n - 1], nodes[E.b]);
        for (let i = 1; i < n; i++) a[i] = Math.max(a[i], a[i - 1] - most(E, i - 1));
        for (let i = n - 2; i >= 0; i--) a[i] = Math.max(a[i], a[i + 1] - most(E, i));
        if (a[0] > nodes[E.a] + 1e-3 || a[n - 1] > nodes[E.b] + 1e-3) moved = true;
        nodes[E.a] = Math.max(nodes[E.a], a[0]);
        nodes[E.b] = Math.max(nodes[E.b], a[n - 1]);
      });
      if (pass % 8 === 7) yield 'hills: road grades';
    }
    return { roads: out.map((a) => a.map((v) => v * sign)), nodes: nodes.map((v) => v * sign) };
  };
  const high = yield* envelope(1);
  yield 'hills: road grades';
  const low = yield* envelope(-1);
  yield 'hills: road grades';
  nodeH.forEach((_, i) => { nodeH[i] = (high.nodes[i] + low.nodes[i]) / 2; });
  h.forEach((a, e) => a.forEach((_, i) => { a[i] = (high.roads[e][i] + low.roads[e][i]) / 2; }));
  return h.map((a, e) => {
    a[0] = nodeH[graph.edges[e].a];
    a[a.length - 1] = nodeH[graph.edges[e].b];
    return Float32Array.from(a);
  });
}

export interface Terrain extends LiftGrid {
  ground: Float32Array;
  /** The roads' heights along them. */
  roads: RoadProfiles;
}

/** The land of a map with `terrain`, cut for its roads and buildings; null on a flat map. `field`: where the sea is, by the sea. */
export function bakeTerrain(map: Pick<CityMapFile, 'terrain' | 'lots' | 'pads' | 'piers'>, graph: RoadGraph, field?: IslandField): Terrain | null {
  return allAtOnce(terrainSteps(map, graph, field));
}

/** Sliced version of {@link bakeTerrain} so large coastal or mountain grids yield between frames. */
export function* terrainSteps(map: Pick<CityMapFile, 'terrain' | 'lots' | 'pads' | 'piers'>, graph: RoadGraph, field?: IslandField): Steps<Terrain | null> {
  const t = map.terrain;
  if (!t) return null;
  const sea = t.sea && field ? field : null;
  const cell = sea ? COAST_CELL : TERRAIN_CELL, minX = t.minX, minZ = t.minZ;
  const cols = Math.floor(((t.cols - 1) * t.cell) / cell) + 1, rows = Math.floor(((t.rows - 1) * t.cell) / cell) + 1;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const base = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) base[r * cols + c] = roughHeight(t, minX + c * cell, minZ + r * cell);
    if ((r + 1) % 48 === 0 || now() - since >= 4) { yield 'hills: base'; since = now(); }
  }
  yield 'hills: base';
  /** Cells of the box round (x, z), `reach` m each way. */
  const box = (x: number, z: number, reach: number): [number, number, number, number] => [
    Math.max(0, Math.ceil((x - reach - minX) / cell)), Math.min(cols - 1, Math.floor((x + reach - minX) / cell)),
    Math.max(0, Math.ceil((z - reach - minZ) / cell)), Math.min(rows - 1, Math.floor((z + reach - minZ) / cell)),
  ];

  // Lots and yards: at the middle of the land under them, together where they touch.
  const flat = new Float32Array(cols * rows), hold = new Float32Array(cols * rows);
  const pads = [...map.lots, ...(map.pads ?? []), ...(t.yards ?? [])];
  since = now();
  for (let li = 0; li < pads.length; li++) {
    const l = pads[li];
    const s = Math.sin(l.rot), k = Math.cos(l.rot);
    let h = 0;
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) h += roughHeight(t, l.x + (u * k * l.w + v * s * l.d) / 2, l.z + (-u * s * l.w + v * k * l.d) / 2) / 5;
    const [c0, c1, r0, r1] = box(l.x, l.z, Math.hypot(l.w, l.d) / 2 + YARD + YARD_BANK);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = minX + c * cell - l.x, dz = minZ + r * cell - l.z;
        const u = Math.max(0, Math.abs(dx * k - dz * s) - l.w / 2), v = Math.max(0, Math.abs(dx * s + dz * k) - l.d / 2);
        const w = 1 - ease((Math.hypot(u, v) - YARD) / YARD_BANK);
        if (w <= 0) continue;
        // Sharp: a building's own cells hear its neighbours hardly at all.
        const strong = w * w * w, i = r * cols + c;
        flat[i] += h * strong;
        hold[i] += strong;
      }
    }
    if ((li + 1) % 12 === 0 || now() - since >= 4) { yield 'hills: yards'; since = now(); }
  }
  const eased = new Float32Array(cols * rows);
  for (let i = 0; i < base.length; i++) {
    const w = Math.min(1, Math.cbrt(hold[i]));
    eased[i] = w > 0 ? base[i] + (flat[i] / hold[i] - base[i]) * w : base[i];
    if ((i & 16383) === 16383 && now() - since >= 4) { yield 'hills: yards'; since = now(); }
  }
  yield 'hills: yards';

  // Roads: level across, and a bank down (or up) to the land.
  const roads = yield* roadProfileSteps(t, graph);
  const near = new Float32Array(cols * rows).fill(Infinity), roadSum = new Float32Array(cols * rows), roadW = new Float32Array(cols * rows);
  since = now();
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    const half = E.width / 2, reach = half + SHOULDER + BANK, H = roads[e];
    for (let i = 0; i < E.xs.length - 1; i++) {
      const ax = E.xs[i], az = E.zs[i], bx = E.xs[i + 1], bz = E.zs[i + 1], l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1e-6;
      const [c0, c1, r0, r1] = box((ax + bx) / 2, (az + bz) / 2, reach + Math.sqrt(l2) / 2);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = minX + c * cell, z = minZ + r * cell;
          const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
          const off = Math.max(0, Math.hypot(x - ax - (bx - ax) * k, z - az - (bz - az) * k) - half - SHOULDER);
          if (off > BANK) continue;
          const j = r * cols + c, w = 1 / (0.35 + off) ** 4;
          near[j] = Math.min(near[j], off);
          roadSum[j] += (H[i] + (H[i + 1] - H[i]) * k) * w;
          roadW[j] += w;
        }
      }
      if ((i & 7) === 7 && now() - since >= 4) { yield 'hills: cuttings'; since = now(); }
    }
    if ((e + 1) % 3 === 0 || now() - since >= 4) { yield 'hills: cuttings'; since = now(); }
  }
  const heights = new Float32Array(cols * rows);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = near[i] < BANK ? roadSum[i] / roadW[i] + (eased[i] - roadSum[i] / roadW[i]) * ease(near[i] / BANK) : eased[i];
    if ((i & 16383) === 16383 && now() - since >= 4) { yield 'hills: cuttings'; since = now(); }
  }
  yield 'hills: cuttings';

  // Spans: what crosses stands on the road's line; the ground keeps the gorge below, or the hill above.
  const ground = heights.slice();
  if (sea) yield* meetSeaSteps(map, t, sea, { cell, cols, rows, base, near, heights, ground });
  for (const s of t.spans ?? []) {
    const a0 = roadLine(graph, roads, s.from, s.y?.[0] ?? roughHeight(t, s.from[0], s.from[1])), b0 = roadLine(graph, roads, s.to, s.y?.[1] ?? roughHeight(t, s.to[0], s.to[1]));
    const length = Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]), half = s.width / 2;
    const [c0, c1, r0, r1] = box((s.from[0] + s.to[0]) / 2, (s.from[1] + s.to[1]) / 2, length / 2 + half + BANK + SHOULDER + 8);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = minX + c * cell, z = minZ + r * cell, { t: k, side } = alongSpan(s, x, z), i = r * cols + c;
        const out = Math.max(0, -k * length, (k - 1) * length), off = Math.max(0, Math.abs(side) - half);
        if (out > 0 || off > BANK) continue;
        // Under the span the land as the file has it, eased up to the banks at its ends.
        const ends = ease(Math.min(k, 1 - k) * length / 7);
        const under = heights[i] + (Math.min(heights[i], eased[i]) - heights[i]) * ends;
        ground[i] = sea ? Math.min(ground[i], under) : under;
        const line = deckAt(s, k, a0, b0);
        heights[i] = off <= 0.01 ? line : line + (ground[i] - line) * ease(off / 3);
      }
    }
    yield 'hills: spans';
  }
  return { minX, minZ, cell, cols, rows, heights, ground, roads };
}

/**
 * The sea at 0 up to the shore. A quay's top holds to its wall and a hand past it, with the bare ground falling away
 * behind it, under the paving. A pier stands level from where it leaves the shore, a road over water on its own height.
 */
function* meetSeaSteps(map: Pick<CityMapFile, 'piers'>, t: MapTerrain, field: IslandField, g: { cell: number; cols: number; rows: number; base: Float32Array; near: Float32Array; heights: Float32Array; ground: Float32Array }): Steps<void> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const decks = (map.piers ?? []).map((p) => ({ x: p.x, z: p.z, s: Math.sin(p.rot), c: Math.cos(p.rot), half: p.width / 2 + 1, length: p.length + 1, h: roughHeight(t, p.x, p.z) }));
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const i = r * g.cols + c, x = t.minX + c * g.cell, z = t.minZ + r * g.cell, d = coastDistance(field, x, z);
      if (d > QUAY_WALK + g.cell) continue;
      const quay = g.base[i] > QUAY_HIGH, top = g.heights[i];
      g.ground[i] = d < 1 ? 0 : quay ? top * ease((d - 1) / (QUAY_WALK - 2)) : top;
      if (d >= 0) continue;
      const deck = decks.find((p) => { const a = (x - p.x) * p.s + (z - p.z) * p.c; return a > -2 && a < p.length && Math.abs((x - p.x) * p.c - (z - p.z) * p.s) < p.half; });
      const rest = deck ? deck.h : quay && d > -g.cell * 1.3 ? top : 0;
      g.heights[i] = g.near[i] < 4 ? top + (rest - top) * ease(g.near[i] / 4) : rest;
    }
    if ((r + 1) % 48 === 0 || now() - since >= 4) { yield 'hills: coast'; since = now(); }
  }
  yield 'hills: coast';
}

/** The height of the road by `p`; `without`: with none near. */
function roadLine(graph: RoadGraph, roads: RoadProfiles, p: readonly [number, number], without: number): number {
  let best = 8 * 8, h = without;
  graph.edges.forEach((E, e) => {
    for (let i = 0; i < E.xs.length; i++) {
      const d = (E.xs[i] - p[0]) ** 2 + (E.zs[i] - p[1]) ** 2;
      if (d < best) { best = d; h = roads[e][i]; }
    }
  });
  return h;
}

/** A wall along a cliff, x to x and z to z, m. */
export interface CliffWall { minX: number; minZ: number; maxX: number; maxZ: number }

/**
 * The cliffs, as boxes for the collision grid: cells of the land steeper than {@link CLIFF}, joined along their rows.
 * Never on a road or its shoulder, nor under a span.
 */
export const cliffWalls = (t: Terrain, graph: RoadGraph, spans: readonly MapTerrainSpan[] = []): CliffWall[] => allAtOnce(cliffWallSteps(t, graph, spans));

export function* cliffWallSteps(t: Terrain, graph: RoadGraph, spans: readonly MapTerrainSpan[] = []): Steps<CliffWall[]> {
  const { cols, rows, cell, minX, minZ, heights } = t;
  const steep = new Uint8Array(cols * rows);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c, a = heights[i], b = heights[i + 1], d = heights[i + cols], e = heights[i + cols + 1];
      if (Math.hypot((b + e - a - d) / 2, (d + e - a - b) / 2) / cell > CLIFF) steep[i] = 1;
    }
    if (r % 64 === 63) yield 'cliff walls';
  }
  const clear = (x: number, z: number, reach: number) => {
    for (let r = Math.max(0, Math.floor((z - reach - minZ) / cell)); r <= Math.min(rows - 1, Math.floor((z + reach - minZ) / cell)); r++)
      for (let c = Math.max(0, Math.floor((x - reach - minX) / cell)); c <= Math.min(cols - 1, Math.floor((x + reach - minX) / cell)); c++) steep[r * cols + c] = 0;
  };
  for (const E of graph.edges) for (let i = 0; i < E.xs.length; i++) clear(E.xs[i], E.zs[i], E.width / 2 + 1);
  for (const s of spans) for (let k = 0; k <= 1; k += 0.02) clear(s.from[0] + (s.to[0] - s.from[0]) * k, s.from[1] + (s.to[1] - s.from[1]) * k, s.width / 2);
  yield 'cliff walls';
  const out: CliffWall[] = [];
  const open = new Map<string, CliffWall>();
  for (let r = 0; r < rows; r++) {
    const next = new Map<string, CliffWall>();
    for (let c = 0; c < cols; c++) {
      if (!steep[r * cols + c]) continue;
      const from = c;
      while (c + 1 < cols && steep[r * cols + c + 1]) c++;
      const key = `${from}:${c}`, above = open.get(key);
      const z = minZ + r * cell;
      const wall = above ?? { minX: minX + from * cell, minZ: z, maxX: minX + (c + 1) * cell, maxZ: z };
      wall.maxZ = z + cell;
      if (!above) out.push(wall);
      next.set(key, wall);
    }
    open.clear();
    next.forEach((v, k) => open.set(k, v));
    if (r % 64 === 63) yield 'cliff walls';
  }
  return out;
}

/** How much of a hill's pull a car feels: all of it makes an arcade car crawl up what a real one climbs in second. */
const PULL = 0.55;
/** Slower than this a car holds itself on its brakes, m/s, while nobody drives it. */
const HELD = 0.6;

/** Gravity along the hill on a car at its wheels: slower up, faster down, and it rolls if it is let. */
export function hillPull(car: VehicleState, land: { slope(x: number, z: number, dx: number, dz: number): number }, dt: number, handbrake: boolean): void {
  if (car.airborne) return;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading), v = forwardSpeed(car);
  if (handbrake || Math.abs(v) < HELD) return;
  const push = -9.81 * PULL * land.slope(car.x, car.z, fx, fz) * dt;
  car.vx += fx * push;
  car.vz += fz * push;
}
