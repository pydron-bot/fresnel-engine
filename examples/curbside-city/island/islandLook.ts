/**
 * The original's map look (`world/islandWorld.ts` + `render/island/*`), ported 1:1 and put together for one map:
 * the paving (roads, junctions, sidewalks, car parks, driveways, decks), and what `islandLook*` modules add. Each a
 * single draw (or instanced). `update` feeds them the world's sun, rain and snow each frame.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type QualityTier } from '../../../src/index';
import { allAtOnce, inSteps, type Rest, type Steps } from '../../../src/core/steps';
import { addWorldLight, pixelGlyphRows, type CityMapFile, type WorldLift } from '../../../src/kits/urban/index';
import { FOREST_KINDS, UNDER_KINDS, forestIsland, forestSolids, forestSolidSteps, forestSteps, mountainFootSteps, type Forest, type ForestSolid } from './forest';
import { highwayDressingSteps, highwayPlanSteps, highwaySolids, liftForestSteps } from './highwayDressing';
import type { ViewFollower } from '../../../src/webgpu/core/instanceCuller';
import { reliefSteps, type Relief } from './relief';
import { graphFromMap } from './islandMap';
import { kerbSteps } from '../../../src/kits/urban/index';
import { applyPavingDepthFunc, buildDecks, markHighwayJunctions, pavingKerbSteps, pavingMaterials, pavingSteps, type PavingZones } from './islandPaving';
import { ruralRoad, type RoadGraph } from './roadGraph';
import { buildCityZones } from './cityGround';
import { parkFlowers } from './parkFlowers';
import { SKY_ORDER } from './sky';
import { planIslandBuoys } from './islandBuoys';
import { islandBuildingSteps } from './islandBuildings';
import { islandBounds, islandGroundSteps } from './islandGround';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import type { Canopy } from './mountainLand';
import type { IslandField } from './islandField';
import {
  NearModels,
  loadIslandModels,
  planClosedRoadBarriers,
  planIslandLandmarks,
  updateBuoyInstances,
  type BarrierSolid,
  type LandmarkPlacement,
  type ScaledPlacement,
  floatersOf,
} from './islandModels';
import { forestMaterial, settleCliffs, shapeForestModel } from './mountainRock';
import { setIslandEnv } from './ubTsl';
import { placeFor } from '../places/index';
import { standsIn } from '../foliage/plan';
import { LaidGround } from '../people/ground';

/** The original's DISTRICTS order (and its PAVINGS: one per district, in the same order). */
const DISTRICTS = ['downtown', 'oldtown', 'arts', 'industrial', 'residential'] as const;

export interface IslandLookOptions {
  /** The map's district at (x, z) (the port's `AreaMap`), for a city map's sidewalks and crossings. */
  districtAt?: (x: number, z: number) => string;
  tier?: QualityTier;
  /** Where the Curbside GLBs are (`…/assets/curbside/`) and the query to fetch them with (`?v=…`). */
  assetBase?: string;
  assetQuery?: string;
  /** Active renderer backend (`'webgpu' | 'webgl'`) for native paving shader helpers. */
  backend?: 'webgpu' | 'webgl';
  /** The map's roads and ground field, where someone has read and baked them already. */
  made?: { graph: RoadGraph; field: IslandField };
  /** The rest between the pieces of what is done once a file has arrived (see `core/steps`). */
  rest?: Rest;
  /** The hills, on a map that has them (`terrain.ts`). */
  lift?: WorldLift | null;
  /** True when `StormSea` renders the map's sea/lake surface (suppresses flat painted sea + discards submerged seabed). */
  hasStormSea?: boolean;
  /** Per-town reacting ground map sampled inside `islandGround` and snow-covered `islandPaving`. */
  reactGround?: ReactingGround | null;
  /** The wet asphalt says how it mirrors (`PavingOptions.wetSsr`). */
  wetSsr?: boolean;
}

export interface IslandLook {
  readonly group: THREE.Group;
  readonly graph: RoadGraph;
  /** The map's ground: land, sand, the sea (or a lake) out to the fog; on the City its yards (6.10.1). */
  readonly ground: THREE.Mesh;
  /** The ground field (its coast distance: where the sea and lakes are). */
  readonly field: IslandField;
  /** How high its streets, pavements and kerbs are drawn, for whoever stands on them. */
  readonly laid: LaidGround;
  /** Solid collision boxes for closed-road jersey barriers (e.g. Northridge's north road). */
  readonly barrierSolids: readonly BarrierSolid[];
  /** A country map's trees' trunks, rocks and logs, its farm / mill / junkyard props, and its highways' barriers and cuts, solid to cars and people. */
  readonly forestSolids: readonly ForestSolid[];
  /** The woods as they look from afar, on a map in relief (`mountainLand.ts`). */
  readonly canopy: Canopy | null;
  /** A country map's woods. Its plants that the place's `foliage` names are drawn by `CurbsideFoliage`, not here. */
  readonly forest: Forest | null;
  /** The mountains and gorges, on a map that has them. */
  readonly relief: Relief | null;
  /** The boats at their moorings and the buoys, for the foam that laps round them. */
  readonly floaters: ReturnType<typeof floatersOf>;
  /** The town's kerb stones, one draw, for the pipeline's culler to follow. */
  readonly kerbs: ViewFollower;
  /** Resolves once the dressing models are in (await before the first frame: no compiles mid-game). */
  readonly ready: Promise<void>;
  /** Update tier-dependent paving `depthFunc` before `prewarmCurbside()` on a quality swap. */
  setTier(tier: QualityTier): void;
  update(env: { sunDir: THREE.Vector3; lightDir?: THREE.Vector3; rain?: number; wetness?: number; snow?: number; x?: number; z?: number; time?: number }): void;
  dispose(): void;
}

/** Contact shadows' texel (`islandGround.ts` AO_CELL), m. */
const AO_CELL = 1.1;

export const buildIslandLook = (map: CityMapFile, opts?: IslandLookOptions): IslandLook => allAtOnce(islandLookSteps(map, opts));

/** {@link buildIslandLook} in small steps. */
export function* islandLookSteps(map: CityMapFile, opts: IslandLookOptions = {}): Steps<IslandLook> {
  const group = new THREE.Group();
  group.name = 'curbside-island-look';
  const disposables: Array<{ dispose(): void }> = [];
  const graph = opts.made?.graph ?? graphFromMap(map);
  yield 'roads of the island';
  const city = graph.cityStreets;
  const country = graph.edges.some((E) => ruralRoad(E.kind));

  const zones = city && opts.districtAt ? yield* cityZones(map, graph, opts.districtAt) : null;
  if (zones) {
    disposables.push(zones.tex);
    if (zones.ao) disposables.push(zones.ao);
  }
  const ao = zones?.ao ? { tex: zones.ao, info: zones.aoInfo } : null;

  // The ground (`islandGround.ts`) on every map: land (the City's: its yards), sand, the sea or a lake, the country's grounds.
  const ground = yield* islandGroundSteps(map, graph, opts.tier ?? 'high', ao, opts.made?.field, opts.lift, opts.hasStormSea === true, opts.reactGround ?? null);
  // After the opaque buildings, cars, kerbs and trees (0), so early-Z skips hidden ground pixels, and after the paving
  // (0.15), which writes depth; still before the highway verge (0.5).
  ground.mesh.renderOrder = 0.2;
  group.add(ground.mesh);
  disposables.push(ground);
  yield 'the ground';
  const b = yield* pavingSteps(graph, map.pads ?? [], city);
  buildDecks(b, graph);
  if (country) markHighwayJunctions(b, graph);
  yield 'the paving: decks';
  const painted = !!opts.lift || !!placeFor(map.id).ground.roadsOverlap;
  const flat = yield* b.steps(painted);
  b.splitGroups(flat, painted);
  const laid = new LaidGround();
  yield* laid.lay(flat);
  // On hills a straight is no longer one long quad: it would cut through the rises and hang over the dips.
  const geo = opts.lift ? yield* opts.lift.drapeSteps(flat) : flat;
  yield 'the paving: its mesh';
  const hasMedian = graph.edges.some((E) => E.median > 0.1);
  const mats = pavingMaterials({ city, country, quay: placeFor(map.id).ground.quay, zones, glyph: pixelGlyphRows, backend: opts.backend, hasMedian, painted, phone: opts.tier === 'phone' || opts.tier === 'low', reactGround: opts.reactGround ?? null, wetSsr: opts.wetSsr === true });
  const paving = new THREE.Mesh(geo, mats);
  paving.name = 'island-paving';
  paving.receiveShadow = true;
  if (opts.lift) {
    // On hills the paving is lit as the road lies.
    for (const m of mats) opts.lift.layOn(m);
    // The land's own cells grow with the distance and cut corners: it counts as a little farther than it is (1 cm at
    // 20 m, 25 cm at 100), under all that is laid on it.
    const land = ground.mesh.material as THREE.Material;
    land.polygonOffset = true;
    land.polygonOffsetUnits = 40;
    // Pushed back so, its last 1 to 2 % before the far plane lies at the far plane itself, and a sky drawn after it
    // would cover the rim of the mountains.
    ground.mesh.renderOrder = SKY_ORDER + 0.1;
  }
  // Top-down layers with depth writes (islandPaving.ts) after buildings/cars/trees (0) and before the ground (0.2),
  // so early-Z skips both paving layers underneath and the ground underneath roads and sidewalks. `painted`
  // writes no depth: over the ground and the verge.
  paving.renderOrder = painted ? 1 : 0.15;
  group.add(paving);
  disposables.push(geo, ...mats);
  yield 'the paving: its materials';
  // Kerb stones over the paving, painted red where a hydrant must stay clear (8 m grid: O(1) vs linear scan).
  const HCELL = 8;
  const hydrantGrid = new Map<number, { x: number; z: number }[]>();
  const hkey = (cx: number, cz: number) => (cx + 4096) * 8192 + cz + 4096;
  for (const h of (map.props ?? [])) {
    if (h.kind !== 'hydrant') continue;
    const k = hkey(Math.floor(h.x / HCELL), Math.floor(h.z / HCELL));
    let list = hydrantGrid.get(k);
    if (!list) hydrantGrid.set(k, (list = []));
    list.push(h);
  }
  const noParking = (x: number, z: number): boolean => {
    const cx = Math.floor(x / HCELL), cz = Math.floor(z / HCELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = hydrantGrid.get(hkey(cx + dx, cz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const h = list[i];
          if (Math.abs(h.x - x) < 4 && Math.abs(h.z - z) < 4) return true;
        }
      }
    }
    return false;
  };
  const kerbLines = yield* pavingKerbSteps(graph, map.pads ?? [], city, noParking, opts.lift?.grid.cell);
  yield* laid.layKerbs(kerbLines);
  const kerbs = yield* kerbSteps(kerbLines, {
    paint: (x, z) => (noParking(x, z) ? 0xc2382f : null),
  });
  group.add(kerbs.group);
  disposables.push(kerbs);

  // The island buildings (`islandBuildings.ts`): every unstyled lot's walls and roofs, the piers, the shop signs.
  yield 'kerb stones';
  // A place whose own kit draws them has none here (`CurbsidePlace.buildings.kit`).
  const buildings = placeFor(map.id).buildings.kit ? new THREE.Group() : yield* islandBuildingSteps(map, country || map.surfaces.some((s) => ['woods', 'meadow', 'gravel', 'dirt', 'mountain', 'gorge'].includes(s.kind)));
  if (buildings.children.length > 0) {
    group.add(buildings);
    buildings.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) disposables.push(m.geometry, m.material as THREE.Material);
    });
  }

  // The City's grounds (`cityLotGlsl.ts`): its parks, plazas and car parks over the ground's yards.
  yield 'houses';
  if (city) {
    const cityZonesMesh = buildCityZones(map, ao, 0.058, opts.reactGround ?? null);
    if (cityZonesMesh) {
      group.add(cityZonesMesh);
      yield* laid.lay(cityZonesMesh.geometry);
      const zm = cityZonesMesh.material;
      disposables.push(cityZonesMesh.geometry, ...(Array.isArray(zm) ? zm : [zm]));
    }
  }

  yield 'parks and plazas';
  const flowers = city ? parkFlowers(map, opts.tier === 'phone' || opts.tier === 'low') : null;
  if (flowers) {
    group.add(flowers.mesh);
    flowers.update(map.places.spawn.x, map.places.spawn.z);
    disposables.push(flowers);
  }

  yield 'park flowers';
  // The original's dressing models (boats, lighthouse, firehouse, police sign, the channel buoys, closed-road barriers).
  const piers = (map.piers ?? []) as unknown as Parameters<typeof planIslandBuoys>[2];
  const buoyPlacements: LandmarkPlacement[] = planIslandBuoys(graph, ground.field, piers);
  // Beside a raised bridge the drawn land is the deck's: they float on the water under it.
  if (opts.lift) for (const b of buoyPlacements) b.y = opts.lift.ground(b.x, b.z) - opts.lift.height(b.x, b.z);
  const barriers = planClosedRoadBarriers(graph);
  const barrierSolids: BarrierSolid[] = city ? [] : barriers.solids;
  // Boats are afloat now, where there is a sea for them (`curbsideBoats.ts`).
  const placements = [...planIslandLandmarks(map, city ? null : graph).filter((p) => !p.kind.startsWith('boat_')), ...barriers.placements.filter((p) => p.kind === 'road_barrier_long'), ...buoyPlacements];
  let buoyMesh: THREE.InstancedMesh | null = null;
  const q = opts.assetQuery ?? '';
  const loads: Promise<void>[] = [];
  if (placements.length > 0 && opts.assetBase) {
    loads.push(loadIslandModels([`${opts.assetBase}props.glb${q}`, `${opts.assetBase}island.glb${q}`], placements, opts.rest, true)
      .then((models) => {
        group.add(models);
        models.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            disposables.push(m.geometry);
            if (m.name === 'island-model-buoy' && (m as THREE.InstancedMesh).isInstancedMesh) {
              buoyMesh = m as THREE.InstancedMesh;
              buoyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            }
          }
        });
      })
      .catch((e) => console.warn('[Curbside] island models failed to load:', e)));
  }

  yield 'buoys and landmarks';
  // A country map's forest and the mountains' foot (`forest.ts`), from forest.glb, drawn near the player.
  let near: NearModels | null = null;
  // Elsewhere only what the map itself stands by the road (Palmera's rails and pumps).
  let solids: ForestSolid[] = ground.field.rural ? [] : forestSolids(null, map.props ?? []);
  let relief: Relief | null = null;
  let forest: Forest | null = null;
  const focus = { x: map.places.spawn.x, z: map.places.spawn.z };
  if (ground.field.rural && opts.assetBase) {
    const shapes = map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()), ...(s as { depth?: number }).depth !== undefined ? { depth: (s as { depth?: number }).depth } : {} }));
    const decks = graph.edges.filter((E) => E.deck && E.access === 'open');
    relief = yield* reliefSteps(shapes, (x, z) => decks.some((E) => {
      const reach = E.width / 2 + 0.5;
      for (let i = 0; i < E.xs.length; i++) if (Math.hypot(E.xs[i] - x, E.zs[i] - z) < reach) return true;
      return false;
    }));
    const bounds = islandBounds(map, graph);
    const cut = (map.props ?? []).filter((p) => p.kind === 'tunnel_portal' || p.kind === 'mine_entrance');
    const items: ScaledPlacement[] = relief ? settleCliffs(yield* mountainFootSteps(relief, bounds, cut), relief) : [];
    // In relief the place's own `foliage` plants the woods: these know no slopes.
    if (!opts.lift) forest = yield* forestSteps(forestIsland(map, graph, bounds), ground.field, relief, map.seed);
    const highway = yield* highwayPlanSteps(map, graph, relief);
    // Nor are there cuts to dress where the land itself is cut.
    if (opts.lift) highway.cuts = [];
    if (forest) yield* liftForestSteps(forest, highway, graph);
    yield 'highways: woods over the cuts';
    solids = [...(yield* forestSolidSteps(forest, map.props ?? [])), ...highwaySolids(highway, graph)];
    if (highway.roads.length) {
      const roadside = yield* highwayDressingSteps(graph, highway, opts.tier !== 'phone' && opts.tier !== 'low', map.terrain?.spans);
      group.add(roadside.group);
      yield* laid.lay((roadside.group.getObjectByName('highway-verge') as THREE.Mesh).geometry);
      disposables.push(roadside);
    }
    yield 'highways: cuts';
    if (forest) {
      const { foliage } = placeFor(map.id);
      for (const [t, names] of [[forest.trees, FOREST_KINDS], [forest.under, UNDER_KINDS]] as const) {
        for (let i = 0; i < t.count; i++) {
          const kind = names[t.kind[i]];
          if (!standsIn(foliage, kind)) items.push({ kind, x: t.x[i], z: t.z[i], y: t.y[i], heading: t.heading[i], sx: t.scale[i], sy: t.height[i], sz: t.scale[i] });
        }
      }
    }
    const phone = opts.tier === 'phone' || opts.tier === 'low';
    const mat = forestMaterial();
    disposables.push(mat);
    loads.push(new GLTFLoader().loadAsync(`${opts.assetBase}forest.glb${q}`)
      .then((gltf) => inSteps(NearModels.build([gltf], items, phone ? 110 : 190, mat, !phone, phone ? 1024 : 2048, shapeForestModel), opts.rest))
      .then((woods) => {
        near = woods;
        near.update(focus.x, focus.z);
        group.add(near.group);
        disposables.push(near);
      })
      .catch((e) => console.warn('[Curbside] forest.glb failed to load:', e)));
  }
  const ready = Promise.all(loads).then(() => undefined);

  return {
    group,
    graph,
    ready,
    ground: ground.mesh,
    field: ground.field,
    laid,
    barrierSolids: barriers.solids,
    forestSolids: solids,
    forest,
    relief,
    floaters: floatersOf(placements),
    canopy: ground.canopy,
    kerbs: kerbs.batch,
    setTier(tier) {
      applyPavingDepthFunc(mats, painted, tier === 'phone' || tier === 'low');
    },
    update(env) {
      setIslandEnv(env.sunDir, env.rain ?? 0, env.snow ?? 0, env.wetness, env.lightDir);
      if (env.x !== undefined && env.z !== undefined) {
        near?.update(env.x, env.z);
        flowers?.update(env.x, env.z);
      }
      if (buoyMesh && env.time !== undefined) updateBuoyInstances(buoyMesh, buoyPlacements, env.time);
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}

/** A city map's per-cell district (and its paving), 4 m cells, and its buildings' contact shadows. */
function* cityZones(map: CityMapFile, graph: RoadGraph, districtAt: (x: number, z: number) => string): Steps<PavingZones> {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const n of graph.nodes) {
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
    minZ = Math.min(minZ, n.z); maxZ = Math.max(maxZ, n.z);
  }
  minX -= 60; minZ -= 60; maxX += 60; maxZ += 60;
  const cell = 4;
  const cols = Math.ceil((maxX - minX) / cell);
  const rows = Math.ceil((maxZ - minZ) / cell);
  const data = new Uint8Array(cols * rows * 4);
  for (let r = 0; r < rows; r++) {
    if (r % 16 === 15) yield 'districts';
    for (let c = 0; c < cols; c++) {
      const d = Math.max(0, DISTRICTS.indexOf(districtAt(minX + (c + 0.5) * cell, minZ + (r + 0.5) * cell) as (typeof DISTRICTS)[number]));
      const i = (r * cols + c) * 4;
      data[i] = d;
      data[i + 1] = d;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  // The buildings' contact shadows (`islandGround.ts` contactShadows), over the field's square.
  const size = Math.max(cols, rows) * cell;
  const texels = Math.min(2048, Math.ceil(size / AO_CELL));
  const rects = map.lots.filter((l) => l.style).map((l) => {
    const s = Math.abs(Math.sin(l.rot)), co = Math.abs(Math.cos(l.rot));
    const ex = (l.w / 2) * co + (l.d / 2) * s, ez = (l.w / 2) * s + (l.d / 2) * co;
    return { minX: l.x - ex, minZ: l.z - ez, maxX: l.x + ex, maxZ: l.z + ez };
  });
  yield 'districts';
  const ao = yield* contactShadows(rects, minX, minZ, size, texels);
  return { tex, minX, minZ, cell, cols, rows, ao, aoInfo: [minX, minZ, size] };
}

/** `contactShadows` (the original's `islandGround.ts`): footprints rasterised and box-blurred three times. */
function* contactShadows(rects: ReadonlyArray<{ minX: number; minZ: number; maxX: number; maxZ: number }>, minX: number, minZ: number, size: number, n: number): Steps<THREE.DataTexture> {
  const scale = n / size;
  const MAX = 65280;
  const total = n * n;
  const a = new Uint16Array(total);
  // MAX === 0xff00: both 16-bit halves match, so filling as Uint32 is bit-exact and faster on large grids.
  if ((total & 1) === 0) new Uint32Array(a.buffer).fill(0xff00ff00);
  else a.fill(MAX);
  const rowX0 = new Int32Array(n).fill(n);
  const rowX1 = new Int32Array(n).fill(-1);
  for (const b of rects) {
    const x0 = Math.max(0, Math.round((b.minX - minX) * scale));
    const x1 = Math.min(n, Math.round((b.maxX - minX) * scale));
    if (x1 <= x0) continue;
    const z0 = Math.max(0, Math.round((b.minZ - minZ) * scale));
    const z1 = Math.min(n, Math.round((b.maxZ - minZ) * scale));
    const lastX = x1 - 1;
    for (let z = z0; z < z1; z++) {
      a.fill(0, z * n + x0, z * n + x1);
      if (x0 < rowX0[z]) rowX0[z] = x0;
      if (lastX > rowX1[z]) rowX1[z] = lastX;
    }
  }
  const NAME = 'shadows round the buildings';
  yield NAME;
  // Each pass across, then down, a row at a time: only rows/columns within the active footprint bounds can differ from MAX.
  let line = new Uint16Array(n), above = new Uint16Array(n);
  const last = n - 1;
  const nextX0 = new Int32Array(n);
  const nextX1 = new Int32Array(n);
  for (let pass = 0; pass < 3; pass++) {
    for (let z = 0; z < n; z++) {
      if (z % 256 === 255) yield NAME;
      const rx1 = rowX1[z];
      if (rx1 < 0) continue;
      const x0 = rowX0[z] > 0 ? rowX0[z] - 1 : 0;
      const x1 = rx1 < last ? rx1 + 1 : last;
      rowX0[z] = x0;
      rowX1[z] = x1;
      const at = z * n;
      let l = x0 > 0 ? a[at + x0 - 1] : a[at];
      let c = a[at + x0];
      for (let i = x0; i <= x1; i++) {
        const r = i < last ? a[at + i + 1] : c;
        if (l !== c || c !== r) a[at + i] = ((l + c + r + 1) / 3) | 0;
        l = c;
        c = r;
      }
    }
    let prevEmpty = rowX1[0] < 0;
    if (!prevEmpty) above.set(a.subarray(0, n));
    for (let z = 0; z < n; z++) {
      if (z % 256 === 255) yield NAME;
      const zp = z > 0 ? z - 1 : 0;
      const zn = z < last ? z + 1 : last;
      const x0 = Math.min(rowX0[zp], rowX0[z], rowX0[zn]);
      const x1 = Math.max(rowX1[zp], rowX1[z], rowX1[zn]);
      nextX0[z] = x0;
      nextX1[z] = x1;
      const currEmpty = rowX1[z] < 0;
      if (x1 < 0) {
        prevEmpty = currEmpty;
        continue;
      }
      const at = z * n, below = z < last ? at + n : at;
      if (!currEmpty) line.set(a.subarray(at, at + n));
      const belowEmpty = rowX1[zn] < 0;
      if (prevEmpty && currEmpty) {
        for (let i = x0; i <= x1; i++) {
          const bv = a[below + i];
          if (MAX !== bv) a[at + i] = ((MAX + MAX + bv + 1) / 3) | 0;
        }
      } else {
        for (let i = x0; i <= x1; i++) {
          const av = prevEmpty ? MAX : above[i];
          const lv = currEmpty ? MAX : line[i];
          const bv = belowEmpty ? MAX : a[below + i];
          if (av !== lv || lv !== bv) a[at + i] = ((av + lv + bv + 1) / 3) | 0;
        }
      }
      [above, line] = [line, above];
      prevEmpty = currEmpty;
    }
    rowX0.set(nextX0);
    rowX1.set(nextX1);
  }
  const data = new Uint8Array(total);
  data.fill(0xff);
  for (let z = 0; z < n; z++) {
    if (z % 128 === 127) yield NAME;
    const rx1 = rowX1[z];
    if (rx1 < 0) continue;
    const at = z * n;
    const x1 = rx1;
    for (let i = rowX0[z]; i <= x1; i++) {
      const v = a[at + i];
      if (v !== MAX) data[at + i] = (v + 128) >> 8;
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
