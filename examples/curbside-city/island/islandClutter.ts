/**
 * 1:1 port of Original Curbside's `world/islandClutter.ts`:
 * Lived-in touches scattered at map load from a deterministic PRNG stream (`seed ^ 0x11fe5`, plus
 * `seed ^ 0x7a5e1` for yard junk):
 * - Junction signs (`stop_sign`, `street_sign`);
 * - House & trailer yards (`mailbox_post`, `shrub`, `shrub_flower`, `palmetto`, `potted_plant`,
 *   `bicycle`, `lawn_flamingo`, `agave`, `garden_gnome`, `bird_bath`, `wishing_well`, `yard_sign`,
 *   `lawn_chairs`, `trash_bags`, waterside `kayak` & `surfboards`);
 * - Shop/motel fronts & backs (`potted_plant`, `palmetto`, `cardboard_boxes`, `pallets`, `trash_bags`);
 * - Marina boathouses (`lobster_traps`, `pallets`, `cooler`);
 * - Beach (`cooler`, `kayak`, `surfboards`);
 * - Roadside verges (`agave`, `palmetto`, `shrub`);
 * - Yard junk & litter (`tyres`, `old_sofa`, `old_fridge`, `mattress`, `milk_crates`, `loose_litter`).
 *
 * Pure data: feed the returned `ClutterProp[]` into `PropInstancer` (`addStatic`), optionally
 * filtered for `phone` tier via `filterClutterForTier` to stay well inside the 165-draw / 310k-tri budget.
 */
import type { QualityTier } from '../../../src/index';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile, MapLotDef, MapPadDef, MapPierDef, MapPropDef } from '../../../src/kits/urban/index';
import { coastDistance, type IslandField } from './islandField';
import { createMapWetCheck, isUrbanCell, lotObstacleRects, type PowerSolidRect } from './powerLines';
import type { Pose, RoadGraph } from './roadGraph';
import { GraphSignals } from './signalGlows';

export type ClutterKind =
  | 'shrub' | 'shrub_flower' | 'hedge' | 'palmetto' | 'agave' | 'potted_plant'
  | 'trash_bags' | 'cardboard_boxes' | 'pallets' | 'lawn_flamingo' | 'cooler'
  | 'surfboards' | 'kayak' | 'lawn_chairs' | 'lobster_traps' | 'bicycle'
  | 'stop_sign' | 'street_sign' | 'mailbox_post' | 'yard_sign' | 'garden_gnome'
  | 'bird_bath' | 'wishing_well' | 'tyres' | 'mattress' | 'milk_crates'
  | 'old_sofa' | 'loose_litter' | 'old_fridge';

export const CLUTTER_KINDS: ReadonlySet<string> = new Set<ClutterKind>([
  'shrub', 'shrub_flower', 'hedge', 'palmetto', 'agave', 'potted_plant',
  'trash_bags', 'cardboard_boxes', 'pallets', 'lawn_flamingo', 'cooler',
  'surfboards', 'kayak', 'lawn_chairs', 'lobster_traps', 'bicycle',
  'stop_sign', 'street_sign', 'mailbox_post', 'yard_sign', 'garden_gnome',
  'bird_bath', 'wishing_well', 'tyres', 'mattress', 'milk_crates',
  'old_sofa', 'loose_litter', 'old_fridge',
]);

/** High-visibility clutter kinds kept at `phone` tier (low draw/tri cost, high visual impact). */
export const PHONE_PRIORITY_CLUTTER: ReadonlySet<string> = new Set<ClutterKind>([
  'stop_sign', 'street_sign', 'mailbox_post', 'shrub', 'shrub_flower', 'palmetto', 'agave',
  'lawn_flamingo', 'cooler', 'kayak', 'surfboards', 'trash_bags',
]);

export interface ClutterTaken {
  x: number;
  z: number;
  r: number;
}

export interface ClutterGround {
  wet(x: number, z: number): boolean;
  shore(x: number, z: number): number;
  urban?(x: number, z: number): boolean;
}

export interface ClutterProp {
  kind: ClutterKind;
  x: number;
  z: number;
  heading: number;
  scale: number;
  phase: number;
  eastWest: boolean;
  tint?: string;
}

export interface ClutterObstacle extends PowerSolidRect {
  obb?: { cx: number; cz: number; hx: number; hz: number; rot: number };
}

export interface ClutterIslandInput {
  seed: number;
  graph: RoadGraph;
  /** The roads whose junctions get signs (default: `graph`). */
  signGraph?: RoadGraph;
  lots: readonly MapLotDef[];
  pads: readonly MapPadDef[];
  piers: readonly MapPierDef[];
  props: readonly Pick<MapPropDef, 'kind' | 'x' | 'z'>[];
  obstacles: readonly ClutterObstacle[];
  beach: ArrayLike<number>;
}

const SIDEWALK_W = 3;
const WATERSIDE = 45;

const ROOM: Partial<Record<ClutterKind, number>> = {
  shrub: 0.7, shrub_flower: 0.7, palmetto: 0.8, agave: 0.6, potted_plant: 0.35,
  lawn_flamingo: 0.4, lawn_chairs: 1.0, bicycle: 0.4, trash_bags: 0.55,
  cardboard_boxes: 0.5, pallets: 0.75, kayak: 1.7, surfboards: 0.6, cooler: 0.35,
  lobster_traps: 0.9, mailbox_post: 0.3, yard_sign: 0.4, garden_gnome: 0.3,
  bird_bath: 0.4, wishing_well: 0.95, tyres: 0.7, mattress: 1.0, milk_crates: 0.45,
  old_sofa: 1.0, loose_litter: 0.6, old_fridge: 0.9,
};

const COOLERS = ['#d0342c', '#2f6fc0', '#2fb5a8', '#f2f2f2'];
const KAYAKS = ['#f2c21b', '#f07a1e', '#d0342c', '#2fb5a8', '#8bd03c'];
const BOARDS = ['#f2f2f2', '#2fb5a8', '#f4a3c0', '#f2c21b', '#3f7fd8'];
const MAILBOXES = ['#22252a', '#22252a', '#f2f2f2', '#9aa3ab', '#9aa3ab', '#2fb5a8', '#d0342c'];
const BIKES = ['#2fb5a8', '#f07a5a', '#9ad0b5', '#f2c21b', '#d0342c', '#7a5fd0'];
const CRATES = ['#2f5fb8', '#c8342b', '#3d8f4a', '#2a2c30', '#e8b923'];
const SOFAS = ['#7a5a3c', '#5d6b4a', '#8a3c34', '#4a5470', '#9a8a6a', '#6a4a6a'];

const TREES = new Set(['palm', 'flame_tree', 'pine_tall', 'pine_short', 'birch', 'oak', 'maple', 'spruce', 'dead_tree']);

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

function insidePoly(poly: ArrayLike<number>, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], zi = poly[i + 1];
    const xj = poly[j], zj = poly[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** 1:1 port of Original Curbside `clutterIsland(island, ground, taken, solids)` (`world/islandClutter.ts:112-529`). */
export const clutterIsland = (island: ClutterIslandInput, ground: ClutterGround, taken: readonly ClutterTaken[], solids: readonly ClutterObstacle[]): ClutterProp[] =>
  allAtOnce(clutterIslandSteps(island, ground, taken, solids));

/** The same in steps, with a rest between. */
export function* clutterIslandSteps(
  island: ClutterIslandInput,
  ground: ClutterGround,
  taken: readonly ClutterTaken[],
  solids: readonly ClutterObstacle[],
): Steps<ClutterProp[]> {
  const rand = mulberry32((island.seed ^ 0x11fe5) >>> 0);
  const g = island.graph;
  const out: ClutterProp[] = [];

  const PCELL = 8;
  const placed = new Map<number, ClutterTaken[]>();
  const pkey = (x: number, z: number) => (Math.floor(x / PCELL) + 4096) * 8192 + Math.floor(z / PCELL) + 4096;
  const take = (t: ClutterTaken) => {
    const k = pkey(t.x, t.z);
    const list = placed.get(k);
    if (list) list.push(t);
    else placed.set(k, [t]);
  };
  const free = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const q of placed.get(pkey(x + i * PCELL, z + j * PCELL)) ?? []) {
          if (Math.hypot(q.x - x, q.z - z) <= q.r + r) return false;
        }
      }
    }
    return true;
  };
  for (const t of taken) take(t);

  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];

  // Bucket road segments by 32 m cells
  const CELL = 32;
  const segs: number[] = [];
  const cells = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 1000) * 4096 + cz + 1000;
  for (const e of g.edges) {
    const reach = e.width / 2 + SIDEWALK_W + 3;
    for (let i = 0; i + 1 < e.xs.length; i++) {
      const at = segs.length;
      segs.push(e.xs[i], e.zs[i], e.xs[i + 1], e.zs[i + 1], e.width / 2 + SIDEWALK_W);
      const x0 = Math.floor((Math.min(e.xs[i], e.xs[i + 1]) - reach) / CELL);
      const x1 = Math.floor((Math.max(e.xs[i], e.xs[i + 1]) + reach) / CELL);
      const z0 = Math.floor((Math.min(e.zs[i], e.zs[i + 1]) - reach) / CELL);
      const z1 = Math.floor((Math.max(e.zs[i], e.zs[i + 1]) + reach) / CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const list = cells.get(key(cx, cz));
          if (list) list.push(at);
          else cells.set(key(cx, cz), [at]);
        }
      }
    }
  }
  const offStreet = (x: number, z: number, r: number, pavement = SIDEWALK_W) => {
    for (const o of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const ax = segs[o], az = segs[o + 1];
      const dx = segs[o + 2] - ax, dz = segs[o + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < segs[o + 4] - SIDEWALK_W + pavement + r) return false;
    }
    return true;
  };

  const pads = island.pads.map((p) => ({
    x: p.x, z: p.z, s: Math.sin(p.rot), c: Math.cos(p.rot), hw: p.w / 2, hd: p.d / 2, reach: Math.hypot(p.w, p.d) / 2,
  }));
  const onPad = (x: number, z: number, r: number) =>
    pads.some((p) => {
      const dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx) > p.reach + r || Math.abs(dz) > p.reach + r) return false;
      return Math.abs(dx * p.c - dz * p.s) < p.hw + r && Math.abs(dx * p.s + dz * p.c) < p.hd + r;
    });

  // Spatial bucket for obstacles + solids (same OBB/AABB test as StaticGrid)
  const WCELL = 32;
  const allWalls = [...island.obstacles, ...solids];
  const wallBuckets = new Map<number, ClutterObstacle[]>();
  const wkey = (cx: number, cz: number) => (cx + 1000) * 4096 + cz + 1000;
  for (const o of allWalls) {
    const x0 = Math.floor(o.minX / WCELL), x1 = Math.floor(o.maxX / WCELL);
    const z0 = Math.floor(o.minZ / WCELL), z1 = Math.floor(o.maxZ / WCELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = wkey(cx, cz);
        const list = wallBuckets.get(k);
        if (list) list.push(o);
        else wallBuckets.set(k, [o]);
      }
    }
  }
  const inside = (x: number, z: number, r: number) => {
    const x0 = Math.floor((x - r) / WCELL), x1 = Math.floor((x + r) / WCELL);
    const z0 = Math.floor((z - r) / WCELL), z1 = Math.floor((z + r) / WCELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        for (const o of wallBuckets.get(wkey(cx, cz)) ?? []) {
          if (x <= o.minX - r || x >= o.maxX + r || z <= o.minZ - r || z >= o.maxZ + r) continue;
          const b = o.obb;
          if (!b) return true;
          const s = Math.sin(b.rot), c = Math.cos(b.rot);
          const dx = x - b.cx, dz = z - b.cz;
          if (Math.abs(dx * c - dz * s) < b.hx + r && Math.abs(dx * s + dz * c) < b.hz + r) return true;
        }
      }
    }
    return false;
  };

  const onPier = (x: number, z: number, r: number) =>
    island.piers.some((p) => {
      const s = Math.sin(p.rot), c = Math.cos(p.rot);
      const dx = x - p.x, dz = z - p.z;
      const along = dx * s + dz * c;
      return along > -1 - r && along < p.length + r && Math.abs(dx * c - dz * s) < p.width / 2 + r;
    });

  const clear = (x: number, z: number, r: number) =>
    free(x, z, r) && !onPad(x, z, r) && !onPier(x, z, r) && !inside(x, z, r) && offStreet(x, z, r) && !ground.wet(x, z) && ground.shore(x, z) > 1 + r;

  const put = (kind: ClutterKind, x: number, z: number, heading: number, scale = 1, tint?: string) => {
    const r = (ROOM[kind] ?? 0.5) * scale;
    if (!clear(x, z, r)) return false;
    out.push(
      tint
        ? { kind, x, z, heading, scale, phase: rand() * 10, eastWest: false, tint }
        : { kind, x, z, heading, scale, phase: rand() * 10, eastWest: false },
    );
    take({ x, z, r });
    return true;
  };

  const at = (l: MapLotDef, u: number, v: number) => {
    const s = Math.sin(l.rot), c = Math.cos(l.rot);
    return { x: l.x + u * c + v * s, z: l.z - u * s + v * c };
  };
  const plant = (): ClutterKind => {
    const r = rand();
    return r < 0.35 ? 'shrub' : r < 0.7 ? 'shrub_flower' : 'palmetto';
  };

  yield 'yards: where nothing may stand';
  junctionSigns();
  yield 'signs at the junctions';
  for (let i = 0; i < island.lots.length; i++) {
    const l = island.lots[i];
    if (i % 24 === 23) yield 'yards';
    if (l.kind === 'house' || l.kind === 'trailer') yard(l);
    else if (l.kind === 'shop' || l.kind === 'motel') shop(l);
    else if (l.kind === 'boathouse') marina(l);
  }
  yield 'yards';
  beach();
  yield 'the beach';
  verges();
  yield 'verges';
  junk();
  yield 'litter';
  return out;

  function junctionSigns(): void {
    const g = island.signGraph ?? island.graph;
    const signals = new GraphSignals(g);
    const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
    const named = new Set<number>();
    const sign = (kind: ClutterKind, x: number, z: number, heading: number) => {
      if (!offStreet(x, z, 0.2, 0) || !free(x, z, 0.35) || inside(x, z, 0.2) || onPad(x, z, 0.2) || onPier(x, z, 0.3) || ground.wet(x, z)) return;
      out.push({ kind, x, z, heading, scale: 1, phase: 0, eastWest: false });
      take({ x, z, r: 0.35 });
    };
    for (let lane = 0; lane < g.edges.length * 2; lane++) {
      const node = g.laneTo(lane);
      if (g.nodes[node].edges.length < 3 || !g.drivable(lane)) continue;
      const width = g.edges[lane >> 1].width;
      if (signals.signalled(lane)) {
        if (named.has(node)) continue;
        named.add(node);
        g.lanePose(lane, g.laneEnd(lane) - 1, -(width / 2 + 0.6), P);
        sign('street_sign', P.x, P.z, 0);
        continue;
      }
      g.lanePose(lane, g.laneEnd(lane) - 1, width / 2 + 0.6, P);
      sign('stop_sign', P.x, P.z, Math.atan2(-P.tx, -P.tz));
    }
  }

  function driveway(l: MapLotDef): { u: number; v: number; hw: number } | null {
    const s = Math.sin(l.rot), c = Math.cos(l.rot);
    for (const p of island.pads) {
      if (p.bays || Math.abs(p.rot - l.rot) > 1e-6) continue;
      const dx = p.x - l.x, dz = p.z - l.z;
      const u = dx * c - dz * s;
      const v = dx * s + dz * c;
      if (Math.abs(u) > l.w / 2 + p.w + 1 || Math.abs(v) > l.d / 2 + p.d) continue;
      return { u, v: v + p.d / 2, hw: p.w / 2 };
    }
    return null;
  }

  function yard(l: MapLotDef): void {
    const trailer = l.kind === 'trailer';
    const front = l.d / 2;
    if (rand() < (trailer ? 0.7 : 0.9)) {
      const d = driveway(l);
      const h = d ? null : g.nearest(l.x, l.z, 40, hit);
      const setback = h ? h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2 : 0;
      const p = d ? at(l, d.u - Math.sign(d.u) * (d.hw + 0.5), d.v - 0.45) : at(l, 1.1, front + setback - 0.45);
      if (d || h) put('mailbox_post', p.x, p.z, l.rot + (rand() - 0.5) * 0.1, 1, pick(MAILBOXES));
    }
    if (rand() < (trailer ? 0.45 : 0.7)) {
      for (let u = -l.w / 2 + 0.7; u <= l.w / 2 - 0.7; u += 1.7) {
        if (Math.abs(u) < 1.3 || rand() > 0.75) continue;
        const p = at(l, u, front + 0.9);
        put(plant(), p.x, p.z, rand() * 6.28, 0.7 + rand() * 0.25);
      }
    }
    for (const side of [-1, 1]) {
      if (rand() > 0.3) continue;
      for (let v = -l.d / 2 + 1; v <= l.d / 2 - 1; v += 2.2) {
        const p = at(l, side * (l.w / 2 + 0.9), v);
        put(rand() < 0.5 ? 'shrub' : 'palmetto', p.x, p.z, rand() * 6.28, 0.7 + rand() * 0.25);
      }
    }
    if (rand() < 0.35) {
      for (const u of [-1, 1]) {
        const p = at(l, u, front + 0.45);
        put('potted_plant', p.x, p.z, rand() * 6.28, 0.8 + rand() * 0.2);
      }
    }
    if (rand() < 0.2) {
      const p = at(l, (rand() < 0.5 ? -1 : 1) * 2.2, front + 0.55);
      put('bicycle', p.x, p.z, l.rot + Math.PI / 2, 1, pick(BIKES));
    }
    const yardAt = () => at(l, (rand() - 0.5) * l.w, front + 2.5 + rand() * 3);
    if (rand() < 0.22) {
      const p = yardAt();
      const h = l.rot + (rand() - 0.5) * 1.2;
      put('lawn_flamingo', p.x, p.z, h, 1.4);
      put('lawn_flamingo', p.x + Math.cos(l.rot) * 0.7, p.z - Math.sin(l.rot) * 0.7, h + 0.5, 1.3);
    }
    for (let k = rand() < 0.3 ? 1 + Math.floor(rand() * 2) : 0; k > 0; k--) {
      const p = yardAt();
      put('agave', p.x, p.z, rand() * 6.28, 0.8 + rand() * 0.4);
    }
    for (let k = rand() < 0.18 ? 1 + Math.floor(rand() * 3) : 0; k > 0; k--) {
      const p = yardAt();
      put('garden_gnome', p.x, p.z, l.rot + (rand() - 0.5) * 1.2, 1.5 + rand() * 0.2);
    }
    if (rand() < 0.14) {
      const p = yardAt();
      put('bird_bath', p.x, p.z, rand() * 6.28, 1.1);
    }
    if (!trailer && rand() < 0.05) {
      const p = yardAt();
      put('wishing_well', p.x, p.z, l.rot + (rand() - 0.5) * 0.6);
    }
    if (rand() < 0.07) {
      const h = g.nearest(l.x, l.z, 40, hit);
      if (h) {
        const setback = h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2;
        const p = at(l, (rand() < 0.5 ? -1 : 1) * (1.6 + rand() * Math.max(0, l.w / 2 - 2)), front + setback - 1.3);
        put('yard_sign', p.x, p.z, l.rot + (rand() - 0.5) * 0.2, 1.2);
      }
    }
    if (rand() < (trailer ? 0.3 : 0.18)) {
      const p = yardAt();
      put('lawn_chairs', p.x, p.z, l.rot + (rand() - 0.5) * 0.8);
    }
    if (rand() < 0.12) {
      const h = g.nearest(l.x, l.z, 40, hit);
      if (h) {
        const setback = h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2;
        const p = at(l, (rand() - 0.5) * l.w, front + setback - 0.7);
        put('trash_bags', p.x, p.z, l.rot + (rand() - 0.5));
      }
    }
    if (ground.shore(l.x, l.z) < WATERSIDE) {
      const side = rand() < 0.5 ? -1 : 1;
      if (rand() < 0.4) {
        const p = at(l, side * (l.w / 2 + 2), (rand() - 0.5) * l.d * 0.6);
        put('kayak', p.x, p.z, l.rot + (rand() - 0.5) * 0.3, 1, pick(KAYAKS));
      }
      if (rand() < 0.3) {
        const p = at(l, -side * (l.w / 2 + 0.6), (rand() - 0.5) * l.d * 0.5);
        put('surfboards', p.x, p.z, l.rot - (side * Math.PI) / 2, 1, pick(BOARDS));
      }
    }
  }

  function shop(l: MapLotDef): void {
    if (rand() < 0.5) {
      const kind: ClutterKind = rand() < 0.5 ? 'potted_plant' : 'palmetto';
      for (const side of [-1, 1]) {
        const p = at(l, side * (l.w / 2 + 0.8), l.d / 2 - 1);
        put(kind, p.x, p.z, rand() * 6.28, kind === 'potted_plant' ? 1.2 : 0.85);
      }
    }
    if (rand() < 0.6) {
      for (let k = 1 + Math.floor(rand() * 3); k > 0; k--) {
        const p = at(l, (rand() - 0.5) * (l.w - 2), -l.d / 2 - 1.1);
        put(pick(['cardboard_boxes', 'pallets', 'trash_bags'] as const), p.x, p.z, l.rot + (rand() - 0.5) * 0.6);
      }
    }
  }

  function marina(l: MapLotDef): void {
    const kinds: ClutterKind[] = ['lobster_traps', 'lobster_traps', 'pallets', 'cooler', 'lobster_traps'];
    for (const kind of kinds) {
      for (let tries = 0; tries < 12; tries++) {
        const side = Math.floor(rand() * 4);
        const off = 1.2 + rand() * 2.5;
        const u = side === 0 ? -l.w / 2 - off : side === 1 ? l.w / 2 + off : (rand() - 0.5) * l.w;
        const v = side === 2 ? -l.d / 2 - off : side === 3 ? l.d / 2 + off : (rand() - 0.5) * l.d;
        const p = at(l, u, v);
        if (put(kind, p.x, p.z, l.rot + (rand() - 0.5) * 0.5, 1, kind === 'cooler' ? pick(COOLERS) : undefined)) break;
      }
    }
  }

  function beach(): void {
    for (const p of island.props) {
      if (p.kind !== 'beach_umbrella' || rand() > 0.35) continue;
      const tint = pick(COOLERS);
      for (let k = 0, a = rand() * 6.28; k < 6; k++, a += 1.05) {
        if (put('cooler', p.x + Math.sin(a) * 1.5, p.z + Math.cos(a) * 1.5, rand() * 6.28, 1, tint)) break;
      }
    }
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (let i = 0; i < island.beach.length; i += 2) {
      bx0 = Math.min(bx0, island.beach[i]);
      bx1 = Math.max(bx1, island.beach[i]);
      bz0 = Math.min(bz0, island.beach[i + 1]);
      bz1 = Math.max(bz1, island.beach[i + 1]);
    }
    const seaward = (x: number, z: number) =>
      Math.atan2(ground.shore(x - 1, z) - ground.shore(x + 1, z), ground.shore(x, z - 1) - ground.shore(x, z + 1));
    const sand = (want: number, kind: ClutterKind, up: readonly [number, number], paints: readonly string[]) => {
      for (let tries = 0, n = 0; tries < want * 40 && n < want; tries++) {
        const x = bx0 + rand() * (bx1 - bx0);
        const z = bz0 + rand() * (bz1 - bz0);
        const sh = ground.shore(x, z);
        if (!insidePoly(island.beach, x, z) || sh < up[0] || sh > up[1]) continue;
        const sea = seaward(x, z);
        if (put(kind, x, z, kind === 'kayak' ? sea + Math.PI / 2 + (rand() - 0.5) * 0.5 : sea + Math.PI, 1, pick(paints))) n++;
      }
    };
    sand(5, 'kayak', [3.5, 7], KAYAKS);
    sand(5, 'surfboards', [6, 18], BOARDS);
  }

  function verges(): void {
    const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
    for (let e = 0; e < g.edges.length; e++) {
      const E = g.edges[e];
      if (E.kind !== 'street' && E.kind !== 'boulevard') continue;
      for (let s = 6 + rand() * 10; s < E.length - 6; s += 12 + rand() * 14) {
        for (const side of [-1, 1]) {
          if (rand() > 0.35) continue;
          g.centre(e, s, P);
          const off = E.width / 2 + SIDEWALK_W + 1.2 + rand() * 1.6;
          const x = P.x - P.tz * off * side;
          const z = P.z + P.tx * off * side;
          const r = rand();
          const kind: ClutterKind = r < 0.45 ? 'agave' : r < 0.8 ? 'palmetto' : 'shrub';
          if (ground.urban?.(x, z)) continue;
          if (!put(kind, x, z, rand() * 6.28, 0.75 + rand() * 0.35)) continue;
          if (rand() < 0.5) put(kind === 'agave' ? 'agave' : 'shrub', x + P.tx * 1.5, z + P.tz * 1.5, rand() * 6.28, 0.6 + rand() * 0.3);
        }
      }
    }
  }

  function junk(): void {
    const jr = mulberry32((island.seed ^ 0x7a5e1) >>> 0);
    const one = <T>(list: readonly T[]) => list[Math.floor(jr() * list.length)];
    const tries = (n: number, spot: () => { x: number; z: number } | null, kind: ClutterKind, heading: () => number, tint?: () => string) => {
      for (let k = 0; k < n; k++) {
        const p = spot();
        if (p && put(kind, p.x, p.z, heading(), 1, tint?.())) return;
      }
    };
    for (const l of island.lots) {
      const yardAt = () => at(l, (jr() < 0.5 ? -1 : 1) * (l.w / 2 + 1 + jr() * 2.5), (jr() - 0.5) * l.d * 0.8);
      const backAt = () => at(l, (jr() - 0.5) * (l.w - 2), -l.d / 2 - 1.2 - jr() * 1.2);
      const kerbAt = () => {
        const h = g.nearest(l.x, l.z, 40, hit);
        if (!h) return null;
        const setback = h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2;
        return at(l, (jr() - 0.5) * l.w, l.d / 2 + setback - 1);
      };
      const turned = () => l.rot + (jr() - 0.5) * 1.2;
      if (l.kind === 'trailer' || l.kind === 'house') {
        const trailer = l.kind === 'trailer';
        if (jr() < (trailer ? 0.3 : 0.05)) tries(4, yardAt, 'tyres', () => jr() * 6.28);
        if (jr() < (trailer ? 0.16 : 0.02)) tries(4, yardAt, 'old_sofa', turned, () => one(SOFAS));
        if (jr() < (trailer ? 0.08 : 0.015)) tries(4, yardAt, 'old_fridge', turned);
        if (jr() < (trailer ? 0.05 : 0.02)) tries(2, kerbAt, jr() < 0.6 ? 'mattress' : 'old_fridge', () => l.rot + Math.PI / 2 + (jr() - 0.5) * 0.4);
      } else if (l.kind === 'shop' || l.kind === 'motel') {
        if (jr() < 0.45) tries(4, backAt, 'milk_crates', turned, () => one(CRATES));
        if (jr() < 0.35) tries(4, backAt, 'loose_litter', () => jr() * 6.28);
        if (jr() < 0.08) tries(4, backAt, 'tyres', () => jr() * 6.28);
      } else if (l.kind === 'boathouse') {
        if (jr() < 0.6) tries(8, () => at(l, (jr() - 0.5) * (l.w + 4), (jr() < 0.5 ? -1 : 1) * (l.d / 2 + 1.5 + jr() * 2)), 'milk_crates', turned, () => one(CRATES));
      }
    }
    for (const p of island.props) {
      if (p.kind !== 'beach_umbrella' || jr() > 0.15) continue;
      for (let k = 0, a = jr() * 6.28; k < 6; k++, a += 1.05) {
        if (put('loose_litter', p.x + Math.sin(a) * 2.2, p.z + Math.cos(a) * 2.2, jr() * 6.28)) break;
      }
    }
  }
}

/**
 * Convenience entry matching `islandWorld.ts:187-194`: plans yard clutter directly from a `CityMapFile`,
 * its `RoadGraph`, its baked `IslandField`, and any power poles / extra props already placed. `signGraph`: the roads whose
 * junctions get the signs, where a road was laid after the map was made (`travel/links.ts`).
 */
export const planMapClutter = (...of: Parameters<typeof mapClutterSteps>): ClutterProp[] => allAtOnce(mapClutterSteps(...of));

/** {@link planMapClutter} in steps, with a rest between. */
export function* mapClutterSteps(
  map: CityMapFile,
  graph: RoadGraph,
  field: IslandField,
  extraProps: readonly Pick<MapPropDef, 'kind' | 'x' | 'z'>[] = [],
  extraSolids: readonly ClutterObstacle[] = [],
  signGraph?: RoadGraph,
): Steps<ClutterProp[]> {
  const lotObbs: ClutterObstacle[] = map.lots.map((l) => {
    const s = Math.abs(Math.sin(l.rot));
    const c = Math.abs(Math.cos(l.rot));
    const hx = (l.w * c + l.d * s) / 2;
    const hz = (l.w * s + l.d * c) / 2;
    return {
      minX: l.x - hx, maxX: l.x + hx, minZ: l.z - hz, maxZ: l.z + hz,
      obb: { cx: l.x, cz: l.z, hx: l.w / 2, hz: l.d / 2, rot: l.rot },
    };
  });
  const extraObst = lotObstacleRects(map, graph).slice(map.lots.length);
  const obstacles: ClutterObstacle[] = [...lotObbs, ...extraObst];
  const sandSurface = map.surfaces.find((s) => s.kind === 'sand');
  const beachPoly = sandSurface ? new Float32Array(sandSurface.poly.flat()) : new Float32Array(0);
  const mapProps = map.props ?? [];
  const baseProps = extraProps.length > 0 ? [...mapProps, ...extraProps] : mapProps;
  const taken: ClutterTaken[] = baseProps.map((p) => ({ x: p.x, z: p.z, r: TREES.has(p.kind) ? 1.2 : 0.8 }));

  const wet = createMapWetCheck(map, graph, field);
  yield 'where it is wet';

  return yield* clutterIslandSteps(
    {
      seed: map.seed,
      graph,
      signGraph,
      lots: map.lots,
      pads: map.pads ?? [],
      piers: map.piers ?? [],
      props: mapProps,
      obstacles,
      beach: beachPoly,
    },
    {
      wet,
      shore: (x, z) => coastDistance(field, x, z),
      urban: (x, z) => isUrbanCell(field, x, z),
    },
    taken,
    extraSolids,
  );
}

/**
 * Filter clutter props for the `phone` tier so adding yard clutter adds at most `<= 12` draws
 * (only high-visibility signs, mailboxes, shrubs, kayaks/coolers) and stays well below 165 draws / 310k tris.
 */
export function filterClutterForTier(items: readonly ClutterProp[], tier: QualityTier): ClutterProp[] {
  if (tier !== 'phone') return [...items];
  return items.filter((p) => PHONE_PRIORITY_CLUTTER.has(p.kind));
}
