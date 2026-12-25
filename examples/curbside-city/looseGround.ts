/**
 * Curbside loose ground (`examples/curbside-city/looseGround.ts`) — v6.2.0: what each car's tyres are on, wired the
 * way Original Curbside does it (`main.ts` `groundAt` / `vehicleSurface` / `rideGrip`) on the engine's 1:1 port
 * (`src/world/looseGround.ts`).
 *
 * At load a map with country ground (Northridge; the City, Low Key and the test lake have none: no sampler, they
 * drive as before) bakes its ground field as the original's `buildIslandWorld` does: the map's shapes in order at
 * `RURAL_CELL` over the island's bounds (`lowKey.ts` `finishIsland`: the land outlines bar the mountains, the
 * junctions, a linked road cut where it runs on out of sight, 60 m round), then the lawns round its lots and the
 * verges along its roads. Each step a car's surface comes from the sampler (cached until it has moved 0.25 m, as
 * the original's `vehicleSurface`), and its grip from what it runs on (`rideOf`: a snowmobile's skis, a quad's
 * knobblies, everyone else's tyres) at the weather's wetness and snow cover.
 *
 * Fresnel adaptation (not in the original): the roads the lookup reads are the ones Fresnel draws, straight from
 * junction to junction (`RoadGraph.fromNetwork`), not the original's curved `via` centrelines (Phase 1b fitted its
 * ramps to the drawn roads the same way), so a car on a drawn gravel road is on gravel. `curved: true` reads the
 * original's centrelines instead (the 1:1 tests use it to pin the port against the original's own output).
 */
import { allAtOnce, type Steps } from '../../src/index';
import {
  bakeRuralField,
  isLandKind,
  rideGrip,
  RURAL_CELL,
  stampCountryGround,
  surfaceSampler,
  SurfaceRoads,
  type GroundGrip,
  type GroundRide,
  type Surface,
  type SurfaceSampler,
} from '../../src/kits/urban/index';
import {
  type VehicleState,
} from '../../src/kits/vehicles/index';
import { Centrelines, type RampMapSource } from './ramps';

/** What the ground lookup reads of a Curbside map file (`maps/*.json`, the original's format). */
export interface GroundMapSource extends RampMapSource {
  surfaces: readonly { kind: string; poly: readonly (readonly [number, number])[] }[];
  lots: readonly { x: number; z: number; rot: number; w: number; d: number; style?: string }[];
  roads: { nodes: readonly { id: string; x: number; z: number; link?: string }[]; edges: RampMapSource['roads']['edges'] };
}

/** A linked road runs on this far past its cut at most, and the mist starts this far in (`game/crossing.ts`), m. */
const LINK_RUN_ON = 250;
const MIST_FROM = 140;
const runOnFor = (length: number) => Math.max(0, Math.min(LINK_RUN_ON, length - MIST_FROM - 20));

/** A map's loose ground: the sampler and what it was built from. */
export interface CurbsideGround {
  readonly sampler: SurfaceSampler;
  readonly roads: SurfaceRoads;
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
}

/**
 * The loose ground of a Curbside map, or null for a map with no country ground. `liveLink`: does a node's `link`
 * lead to a map in this build (the original's `mapIsland.ts` `liveLink`). `curved`: read the original's curved
 * centrelines (see the module docs; the game uses the drawn roads).
 */
export const curbsideGroundFor = (map: GroundMapSource, liveLink: (id: string) => boolean, curved = false): CurbsideGround | null => allAtOnce(curbsideGroundSteps(map, liveLink, curved));

/** {@link curbsideGroundFor} in small steps. */
export function* curbsideGroundSteps(map: GroundMapSource, liveLink: (id: string) => boolean, curved = false): Steps<CurbsideGround | null> {
  const shapes = map.surfaces.map((s) => ({ kind: s.kind, poly: s.poly.flat() }));
  const source: RampMapSource = curved ? map : { ...map, roads: { ...map.roads, edges: map.roads.edges.map(({ via: _via, ...e }) => e) } };
  const lines = new Centrelines(source);
  const roads = new SurfaceRoads(
    map.roads.nodes,
    lines.edges.map((e) => ({ a: e.a, b: e.b, kind: e.kind, width: e.width, xs: e.xs, zs: e.zs, deck: e.deck })),
  );
  yield 'loose ground: the roads';
  // The island's bounds (original `finishIsland`).
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const add = (x: number, z: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  for (const s of shapes) if (isLandKind(s.kind) && s.kind !== 'mountain') for (let i = 0; i < s.poly.length; i += 2) add(s.poly[i], s.poly[i + 1]);
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  map.roads.nodes.forEach((n, i) => {
    const linked = !!n.link && liveLink(n.link);
    const own = roads.nodes[i].edges;
    if (!linked || own.length !== 1) return add(n.x, n.z);
    // A linked road's run-on past its crossing stays off the map: the bounds stop at the cut.
    const E = lines.edges[own[0]];
    const runOn = runOnFor(E.length);
    lines.centre(own[0], E.b === i ? E.length - runOn : runOn, P);
    add(P.x, P.z);
  });
  const bounds = { minX: minX - 60, minZ: minZ - 60, maxX: maxX + 60, maxZ: maxZ + 60 };
  const field = bakeRuralField(shapes, bounds, RURAL_CELL);
  if (!field) return null;
  yield 'loose ground: the land';
  // A city building keeps to a quarter turn (original `mapIsland.ts`).
  const lots = map.lots.map((l) => (l.style ? { ...l, rot: Math.round(l.rot / (Math.PI / 2)) * (Math.PI / 2) } : l));
  stampCountryGround(field, lots, roads.edges);
  yield 'loose ground: lawns, verges';
  const sampler = surfaceSampler(roads, field);
  return sampler ? { sampler, roads, bounds } : null;
}

/** What a vehicle runs on (original `main.ts`): a snowmobile's skis and track, a quad's knobblies, else tyres. */
export function rideOf(archetype: string): GroundRide {
  return archetype === 'snowmobile' ? 'sled' : archetype === 'atv' ? 'quad' : 'tyres';
}

/** The original's per-car surface cache (`main.ts` `vehicleSurface`): looked up again once it has moved 0.25 m. */
interface Cached {
  surface: Surface;
  x: number;
  z: number;
  y: number;
}

/** Each car's surface, cached per car (the original's `vehicleSurface`: avoids the road lookup for a parked or barely-moved car). */
export class VehicleSurfaces {
  private readonly cache = new WeakMap<object, Cached>();

  constructor(private readonly sampler: SurfaceSampler) {}

  /** The surface under `s` (at floor `y`, 0 on the ground). */
  surfaceOf(s: Pick<VehicleState, 'x' | 'z'>, y = 0): Surface {
    const c = this.cache.get(s);
    if (c && c.y === y) {
      const dx = s.x - c.x;
      const dz = s.z - c.z;
      if (dx * dx + dz * dz < 0.0625) return c.surface;
    }
    const surface = this.sampler(s.x, s.z, y);
    if (c) {
      c.surface = surface;
      c.x = s.x;
      c.z = s.z;
      c.y = y;
    } else this.cache.set(s, { surface, x: s.x, z: s.z, y });
    return surface;
  }

  /** The grip `archetype` gets under `s` at this wetness and snow cover (`stepVehicle`'s `ground`). */
  gripOf(s: Pick<VehicleState, 'x' | 'z'>, archetype: string, wetness: number, snow: number): GroundGrip {
    return rideGrip(rideOf(archetype), this.surfaceOf(s), wetness, snow);
  }
}
