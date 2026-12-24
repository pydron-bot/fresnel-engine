/**
 * 1:1 port of Original Curbside's `world/islandPower.ts` + `render/island/powerLines.ts`:
 * - Wooden power poles (`power_pole`, every 4th `power_pole_transformer`) down the opposite side of each
 *   street from its street lamps, spaced every 32 m (`KERB = 0.6 m`).
 * - Three sagging catenary wires (`WIRES`, `SAG = 0.75 m`, `SEGMENTS = 8`, `WIDTH = 0.09 m`) as crossed
 *   flat + upright ribbons: **1 static `THREE.Mesh`, 1 draw call** for the whole island (`0` draws on maps
 *   without power lines, e.g. `city`).
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, max, positionLocal, vec3 } from 'three/tsl';
import { stopLineBack } from './crosswalks';
import { coastDistance, type IslandField } from './islandField';
import type { CityMapFile, MapPropDef } from '../../../src/kits/urban/index';
import type { RoadGraph } from './roadGraph';

/** Pole spacing along a street, m. */
export const POWER_SPACING = 32;
/** Out from the road's edge (the kerb line, as the lamps), m. */
export const POWER_KERB = 0.6;
/** Wires hang from the insulators (`props.glb`'s `wire_l`, `wire_c`, `wire_r`): across the pole (local x) and up, m. */
export const POWER_WIRES: ReadonlyArray<readonly [x: number, y: number]> = [
  [-1.05, 8.68],
  [0, 9.24],
  [1.05, 8.68],
];
/** Poles further apart than this (a gap where one was left out) aren't wired, m. */
export const POWER_MAX_SPAN = POWER_SPACING * 1.6;
/** How far a span sags at its middle, m. */
export const POWER_SAG = 0.75;
export const POWER_SEGMENTS = 8;
/** Ribbon width: thicker than a wire so it doesn't break up at a distance, m. */
export const POWER_WIRE_WIDTH = 0.09;

export interface PowerPoleProp {
  kind: 'power_pole' | 'power_pole_transformer';
  x: number;
  z: number;
  heading: number;
  scale: number;
  phase: number;
  eastWest: boolean;
}

export interface PowerSolidRect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface PowerLines {
  poles: PowerPoleProp[];
  solids: PowerSolidRect[];
  /** Wired pairs, as indices into `poles`. */
  spans: Array<[number, number]>;
}

/** 1:1 port of Original Curbside `placePowerLines(island, free)` (`world/islandPower.ts:33-68`). */
export function placePowerLines(graph: RoadGraph, free: (x: number, z: number) => boolean): PowerLines {
  const poles: PowerPoleProp[] = [];
  const solids: PowerSolidRect[] = [];
  const spans: Array<[number, number]> = [];
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.kind !== 'street' || E.deck) continue;
    const side = e % 2 === 0 ? -1 : 1;
    const ra = graph.nodes[E.a].radius;
    const rb = graph.nodes[E.b].radius;
    let last = -1;
    for (let s = ra + 6; s < E.length - rb - 4; s += POWER_SPACING) {
      graph.centre(e, s, P);
      const nx = -P.tz * side;
      const nz = P.tx * side;
      const off = E.width / 2 + POWER_KERB;
      const x = P.x + nx * off;
      const z = P.z + nz * off;
      if (!free(x, z)) {
        last = -1;
        continue;
      }
      const i = poles.length;
      poles.push({
        kind: i % 4 === 2 ? 'power_pole_transformer' : 'power_pole',
        x,
        z,
        heading: Math.atan2(P.tx, P.tz),
        scale: 1,
        phase: 0,
        eastWest: false,
      });
      solids.push({ minX: x - 0.25, minZ: z - 0.25, maxX: x + 0.25, maxZ: z + 0.25 });
      if (last >= 0 && Math.hypot(poles[last].x - x, poles[last].z - z) < POWER_MAX_SPAN) spans.push([last, i]);
      last = i;
    }
  }
  return { poles, solids, spans };
}

/** Helper matching `islandField.ts` urban mask lookup (`islandWorld.ts:132-138`). */
export function isUrbanCell(field: IslandField, x: number, z: number): boolean {
  const u = field.urban;
  if (!u) return false;
  const c = Math.floor((x - field.minX) / field.cell);
  const r = Math.floor((z - field.minZ) / field.cell);
  return c >= 0 && r >= 0 && c < field.cols && r < field.rows && u[r * field.cols + c] > 0;
}

const ROAD_END_BACK = 1;
const ROAD_END_OVER = 2;
const ROAD_SHUT_OUT = 1.6;

/**
 * Compute lot + road-barrier obstacle AABBs matching Original Curbside's `finishIsland` (`world/lowKey.ts:839-889`).
 */
export function lotObstacleRects(map: CityMapFile, graph?: RoadGraph): PowerSolidRect[] {
  const out: PowerSolidRect[] = map.lots.map((l) => {
    const s = Math.abs(Math.sin(l.rot));
    const c = Math.abs(Math.cos(l.rot));
    const hx = (l.w * c + l.d * s) / 2;
    const hz = (l.w * s + l.d * c) / 2;
    return { minX: l.x - hx, maxX: l.x + hx, minZ: l.z - hz, maxZ: l.z + hz };
  });
  if (!graph) return out;
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  const addBar = (e: number, s: number, ab: boolean, over: number) => {
    const E = graph.edges[e];
    graph.centre(e, s, P);
    const heading = ab ? Math.atan2(P.tx, P.tz) : Math.atan2(-P.tx, -P.tz);
    const sinH = Math.abs(Math.sin(heading));
    const cosH = Math.abs(Math.cos(heading));
    const bw = E.width / 2 + over;
    const bh = 0.5;
    const hx = bw * cosH + bh * sinH;
    const hz = bw * sinH + bh * cosH;
    out.push({ minX: P.x - hx, maxX: P.x + hx, minZ: P.z - hz, maxZ: P.z + hz });
  };
  for (let n = 0; n < graph.nodes.length; n++) {
    const N = graph.nodes[n];
    if (!N.barrier || N.linked || N.edges.length !== 1) continue;
    const e = N.edges[0];
    const E = graph.edges[e];
    if (E.a === E.b) continue;
    addBar(e, E.b === n ? E.length - ROAD_END_BACK : ROAD_END_BACK, E.b === n, ROAD_END_OVER);
  }
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.access === 'open') continue;
    const sa = graph.nodes[E.a].edges.length > 1 ? graph.nodes[E.a].radius + stopLineBack(graph, e * 2 + 1) + ROAD_SHUT_OUT : -1;
    const sb = graph.nodes[E.b].edges.length > 1 ? E.length - graph.nodes[E.b].radius - stopLineBack(graph, e * 2) - ROAD_SHUT_OUT : Infinity;
    if (sa >= sb) addBar(e, E.length / 2, true, 0);
    else {
      if (sa >= 0) addBar(e, sa, true, 0);
      if (sb < Infinity) addBar(e, sb, false, 0);
    }
  }
  // Raised deck parapets solid at ground level (`world/decks.ts` planDecks)
  const Q = { x: 0, z: 0, tx: 0, tz: 1 };
  for (const e of graph.raised) {
    const E = graph.edges[e];
    const s0 = graph.nodes[E.a].radius;
    const s1 = E.length - graph.nodes[E.b].radius;
    const n = Math.max(1, Math.round((s1 - s0) / 4));
    const off = E.width / 2 + 0.25;
    for (let i = 0; i < n; i++) {
      const a = s0 + ((s1 - s0) * i) / n;
      const b = s0 + ((s1 - s0) * (i + 1)) / n;
      if (Math.min(graph.heightAt(e, a), graph.heightAt(e, b)) >= 4.2) continue;
      graph.centre(e, a, P);
      graph.centre(e, b, Q);
      const mx = (P.x + Q.x) / 2, mz = (P.z + Q.z) / 2;
      const tx = Q.x - P.x, tz = Q.z - P.z;
      const len = Math.hypot(tx, tz) || 1;
      const rot = Math.atan2(tx, tz);
      const rx = -tz / len, rz = tx / len;
      const sH = Math.abs(Math.sin(rot)), cH = Math.abs(Math.cos(rot));
      const ex = 0.25 * cH + (len / 2 + 0.3) * sH;
      const ez = 0.25 * sH + (len / 2 + 0.3) * cH;
      for (const side of [-1, 1]) {
        const cx = mx + rx * off * side;
        const cz = mz + rz * off * side;
        out.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez });
      }
    }
    const span = s1 - s0;
    const count = Math.floor(span / 24);
    const sides = E.width > 14 ? [-(E.width / 2 - 3), E.width / 2 - 3] : [0];
    const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    for (let k = 1; k <= count; k++) {
      const s = s0 + (span * k) / (count + 1);
      if (graph.heightAt(e, s) < 4.2) continue;
      graph.centre(e, s, P);
      const rot = Math.atan2(P.tx, P.tz);
      const sH = Math.abs(Math.sin(rot)), cH = Math.abs(Math.cos(rot));
      const ex = 0.8 * (cH + sH);
      for (const across of sides) {
        const cx = P.x - P.tz * across, cz = P.z + P.tx * across;
        const under = graph.nearest(cx, cz, 30, hit, 0);
        if (under && (under.node >= 0 || under.dist < graph.edges[under.edge].width / 2 + 2.0)) continue;
        out.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ex, maxZ: cz + ex });
      }
    }
  }
  return out;
}

/** 1:1 port of Original Curbside `islandWater.wet(x, z)` (`world/islandWater.ts:34-81`). */
export function createMapWetCheck(
  map: CityMapFile,
  graph: RoadGraph,
  field: IslandField,
): (x: number, z: number) => boolean {
  const overWater = new Uint8Array(graph.edges.length);
  let anyOver = false;
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    for (let i = 0; i < E.xs.length; i++) {
      if (coastDistance(field, E.xs[i], E.zs[i]) >= 0) continue;
      overWater[e] = 1;
      anyOver = true;
      break;
    }
  }
  const piers = (map.piers ?? []).map((p) => {
    const mid = (p.length - 1) / 2;
    return {
      cx: p.x + Math.sin(p.rot) * mid,
      cz: p.z + Math.cos(p.rot) * mid,
      hx: p.width / 2 + 0.3,
      hz: (p.length + 1) / 2,
      s: Math.sin(p.rot),
      c: Math.cos(p.rot),
    };
  });
  const onPier = (x: number, z: number) =>
    piers.some((d) => {
      const dx = x - d.cx;
      const dz = z - d.cz;
      return Math.abs(dx * d.c - dz * d.s) <= d.hx && Math.abs(dx * d.s + dz * d.c) <= d.hz;
    });
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const onCauseway = (x: number, z: number): boolean => {
    if (!anyOver) return false;
    const h = graph.nearest(x, z, 20, hit, 0);
    if (!h) return false;
    if (h.node >= 0) return true;
    return overWater[h.edge] === 1 && h.dist <= graph.edges[h.edge].width / 2 + 0.6;
  };
  return (x: number, z: number) => coastDistance(field, x, z) < -0.8 && !onPier(x, z) && !onCauseway(x, z);
}

/**
 * Convenience entry matching `islandWorld.ts:145-148`: plans power poles and spans directly from
 * a `CityMapFile`, its `RoadGraph`, and its baked `IslandField`.
 */
export function planMapPowerLines(
  map: CityMapFile,
  graph: RoadGraph,
  field: IslandField,
  extraProps: readonly Pick<MapPropDef, 'x' | 'z'>[] = [],
): PowerLines {
  const obstacles = lotObstacleRects(map, graph);
  const mapProps = map.props ?? [];
  const allProps = extraProps.length > 0 ? [...mapProps, ...extraProps] : mapProps;
  const wet = createMapWetCheck(map, graph, field);
  return placePowerLines(
    graph,
    (x, z) =>
      !wet(x, z) &&
      !isUrbanCell(field, x, z) &&
      !obstacles.some((o) => x >= o.minX - 0.6 && x <= o.maxX + 0.6 && z >= o.minZ - 0.6 && z <= o.maxZ + 0.6) &&
      allProps.every((p) => Math.hypot(p.x - x, p.z - z) > 2.5) &&
      !graph.underDeck(x, z, 18),
  );
}

/**
 * 1:1 port of Original Curbside `createPowerLines(power)` (`render/island/powerLines.ts:16-55`).
 * Builds a single static `THREE.Mesh` (`1` draw call for the whole map; `visible = false` when empty).
 */
export function createPowerLines(power: PowerLines): THREE.Mesh {
  const pos: number[] = [];
  const off: number[] = [];
  const quad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    ox: number, oy: number, oz: number,
  ) => {
    pos.push(ax, ay, az, bx, by, bz, bx, by, bz);
    off.push(-ox, -oy, -oz, -ox, -oy, -oz, ox, oy, oz);
    pos.push(ax, ay, az, bx, by, bz, ax, ay, az);
    off.push(-ox, -oy, -oz, ox, oy, oz, ox, oy, oz);
  };
  for (const [i, j] of power.spans) {
    const a = power.poles[i];
    const b = power.poles[j];
    for (const [lx, ly] of POWER_WIRES) {
      const ax = a.x + Math.cos(a.heading) * lx;
      const az = a.z - Math.sin(a.heading) * lx;
      const bx = b.x + Math.cos(b.heading) * lx;
      const bz = b.z - Math.sin(b.heading) * lx;
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const cx = (-(bz - az) / len) * (POWER_WIRE_WIDTH / 2);
      const cz = ((bx - ax) / len) * (POWER_WIRE_WIDTH / 2);
      for (let k = 0; k < POWER_SEGMENTS; k++) {
        const t0 = k / POWER_SEGMENTS;
        const t1 = (k + 1) / POWER_SEGMENTS;
        const y0 = ly - POWER_SAG * 4 * t0 * (1 - t0);
        const y1 = ly - POWER_SAG * 4 * t1 * (1 - t1);
        const x0 = ax + (bx - ax) * t0;
        const z0 = az + (bz - az) * t0;
        const x1 = ax + (bx - ax) * t1;
        const z1 = az + (bz - az) * t1;
        quad(x0, y0, z0, x1, y1, z1, cx, 0, cz);
        quad(x0, y0, z0, x1, y1, z1, 0, POWER_WIRE_WIDTH / 2, 0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWireOff', new THREE.Float32BufferAttribute(off, 3));
  g.computeBoundingSphere();
  const mat = new THREE.MeshBasicNodeMaterial({ color: '#1c1e22', side: THREE.DoubleSide });
  mat.name = 'island: power-lines';
  // Keep catenary ribbons at least ~1.1 px wide at distance so phone viewports don't break wires into floating dashes.
  // Use horizontal distance so lifted terrain height does not inflate wire thickness.
  const wireOff = attribute('aWireOff', 'vec3');
  const dist = cameraPosition.xz.sub(positionLocal.xz).length();
  const minHalf = dist.mul(0.0022);
  mat.positionNode = positionLocal.add(wireOff.normalize().mul(max(wireOff.length(), minHalf)));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'power lines';
  mesh.visible = pos.length > 0;
  return mesh;
}
