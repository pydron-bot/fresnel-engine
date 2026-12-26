/**
 * The original's channel buoys (`world/islandDressing.ts`, its pier and causeway loops), ported 1:1: one off the end
 * of every long pier, and down both sides of every causeway (the City's bridge to Low Key, Low Key's two) every
 * BUOY_EVERY m, alternating sides, BUOY_OUT m out from the road's edge, where it's open water (`world/islandWater.ts`
 * `wet`: past the shore's grace, off the piers' decks and the roads over the water). island.glb's `buoy`, drawn with
 * the other dressing models (`islandModels.ts`). Pure: no three.js.
 */
import { coastDistance, type IslandField } from './islandField';
import type { LandmarkPlacement } from './islandModels';
import type { RoadGraph } from './roadGraph';
import type { MapTerrainSpan } from '../../../src/kits/urban/index';

/** Buoys down the causeways: this far apart, and out from the road's edge, m. */
const BUOY_EVERY = 48;
const BUOY_OUT = 8;
/** `islandWater.ts` SHORE_GRACE: the water starts this far out from the coast, m. */
const SHORE_GRACE = 0.8;

/** The walls of a humped bridge stand this far in from its span's edge, to their inner face, m (`resort/shore.ts`). */
export const BRIDGE_WALL = 0.6;

/** The humped bridges as piers are given: they are dry from wall to wall, the pavements beside the road as well. */
export const spanDecks = (spans: readonly MapTerrainSpan[] = []): Pier[] => spans.filter((s) => s.rise).map(({ from: [x, z], to: [u, v], width }) => (
  { x, z, rot: Math.atan2(u - x, v - z), length: Math.hypot(u - x, v - z), width: width - 2 * BRIDGE_WALL }));

interface Pier { x: number; z: number; rot: number; length: number; width: number }

/**
 * `islandWater(...).wet`: open water (not the shore's lip, a pier's deck or a road over the sea), for something on
 * floor `y`. A raised deck shelters traffic on top and leaves water below. Set `flatDecks` for the
 * street-level bridges that islandPaving renders in the driving game.
 */
export function waterAt(graph: RoadGraph, field: IslandField, piers: readonly Pier[], flatDecks = false): (x: number, z: number, y?: number) => boolean {
  const overWater = graph.edges.map((E) => {
    for (let i = 0; i < E.xs.length; i++) if (coastDistance(field, E.xs[i], E.zs[i]) < 0) return true;
    return false;
  });
  const anyOver = overWater.some(Boolean);
  const decks = piers.map((p) => {
    const mid = (p.length - 1) / 2;
    return { cx: p.x + Math.sin(p.rot) * mid, cz: p.z + Math.cos(p.rot) * mid, hx: p.width / 2 + 0.3, hz: (p.length + 1) / 2, s: Math.sin(p.rot), c: Math.cos(p.rot) };
  });
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const onDeck = (x: number, z: number) => decks.some((d) => {
    const dx = x - d.cx, dz = z - d.cz;
    return Math.abs(dx * d.c - dz * d.s) <= d.hx && Math.abs(dx * d.s + dz * d.c) <= d.hz;
  });
  const onCauseway = (x: number, z: number, y: number) => {
    // islandPaving draws bridges at street level. A height-filtered lookup at y=0
    // misses the raised middle of a deck, including the two lanes across Test Lake.
    if (flatDecks && y === 0 && graph.underDeck(x, z, 0.6, 0)) return true;
    if (!anyOver) return false;
    const h = graph.nearest(x, z, 20, hit, y);
    if (!h) return false;
    if (h.node >= 0) return true;
    return overWater[h.edge] && h.dist <= graph.edges[h.edge].width / 2 + 0.6;
  };
  return (x, z, y = 0) => coastDistance(field, x, z) < -SHORE_GRACE && !onDeck(x, z) && !onCauseway(x, z, y);
}

/** Where the original floats its buoys on this map (headings from a hash: a buoy is round). */
export function planIslandBuoys(graph: RoadGraph, field: IslandField, piers: readonly Pier[] = []): LandmarkPlacement[] {
  const wet = waterAt(graph, field, piers);
  const out: LandmarkPlacement[] = [];
  const add = (x: number, z: number) => out.push({ kind: 'buoy', x, z, y: 0, heading: spin(x, z), scale: 1 });
  for (const p of piers) {
    if (p.length < 25) continue;
    const x = p.x + Math.sin(p.rot) * (p.length + 7), z = p.z + Math.cos(p.rot) * (p.length + 7);
    if (wet(x, z)) add(x, z);
  }
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.kind !== 'causeway') continue;
    let k = 0;
    for (let s = BUOY_EVERY / 2; s < E.length; s += BUOY_EVERY, k++) {
      graph.centre(e, s, P);
      const side = k % 2 === 0 ? 1 : -1;
      const off = E.width / 2 + BUOY_OUT;
      const x = P.x - P.tz * off * side, z = P.z + P.tx * off * side;
      if (wet(x, z) && coastDistance(field, x, z) < -6) add(x, z);
    }
  }
  return out;
}

function spin(x: number, z: number): number {
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return (h - Math.floor(h)) * Math.PI * 2;
}
