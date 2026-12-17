/**
 * Compiled documentation snippets — 6.9.0 / 6.10.0 Systems (`docs/GUIDE.md` §13.6, §13.11, §13.13, §13.14).
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import * as THREE from 'three/webgpu';
import {
  EffectsSystem,
  type QualityTier,
} from 'fresnel-engine';
import {
  MapCityBuilder,
  PropInstancer,
  type CityMapFile,
  type MapPropDef,
} from 'fresnel-engine/urban';
import {
  ActiveRagdollController,
  RagdollBudgetPool,
} from 'fresnel-engine/characters';
import { CurbsideFx } from '../../examples/curbside-city/curbsideFx';
import { graphFromMap } from '../../examples/curbside-city/island/islandMap';
import { buildPavingGeometry, buildDecks } from '../../examples/curbside-city/island/islandPaving';
import { createIslandBuildings } from '../../examples/curbside-city/island/islandBuildings';
import { bakeMapField, createIslandGround, islandBounds } from '../../examples/curbside-city/island/islandGround';
import { forestIsland, scatterForest } from '../../examples/curbside-city/island/forest';
import { bakeRelief } from '../../examples/curbside-city/island/relief';

/** §13.6 — Active ragdolls and `RagdollBudgetPool` (`kit:characters`). */
export function snippetActiveRagdollBudget(tier: QualityTier = 'phone') {
  const pool = new RagdollBudgetPool(tier);
  const playerOwner = { id: 'player' };
  const pedOwner = { id: 'ped-1' };
  const playerCtrl = new ActiveRagdollController();
  const pedCtrl = new ActiveRagdollController();

  // Player claims priority 100; pedestrians share remaining active slots
  const playerActive = pool.acquire(playerOwner, playerCtrl, 100);
  const pedActive = pool.acquire(pedOwner, pedCtrl, 1);

  return {
    maxActive: pool.maxActive,
    playerActive,
    pedActive,
    activeCount: pool.activeCount,
  };
}

/** §13.11 — `EffectsSystem` (late layer) and `CurbsideFx` (KTX2 flipbooks + procedural smoke). */
export function snippetCurbsideFxAndFlipbooks(tier: QualityTier = 'high') {
  const fx = new CurbsideFx(tier);
  // Load the pre-baked KTX2 SFX Lab flipbook atlases (flashover, inferno, airburst, spiral-flare, catalyst-flare)
  const ready = fx.loadAtlases('../assets/curbside/sfx/');
  fx.carExplosion(12, 0.5, -8, 0xd0342c, 0);
  fx.muzzle('smg', 0, 1.5, 0, 0, 0, -1);

  // Generic engine-level EffectsSystem (attached to pipeline.lateScene)
  const generic = new EffectsSystem({ tier, flipbooks: true });
  return { fx, ready, generic };
}

/** §13.13 — 1:1 Island builders (`islandPaving`, `islandBuildings`, `islandGround`, `forest`, `relief`). */
export function snippetIslandBuilders(scene: THREE.Scene, map: CityMapFile, tier: QualityTier = 'high') {
  const graph = graphFromMap(map);
  const bounds = islandBounds(map, graph);
  const field = bakeMapField(map, graph);
  const ground = createIslandGround(map, graph, tier);
  const paving = buildPavingGeometry(graph, map.pads ?? [], graph.cityStreets);
  buildDecks(paving, graph);
  const buildings = createIslandBuildings(map, !!field.rural);
  const shapes = map.surfaces.map((s) => ({ kind: s.kind, poly: new Float32Array(s.poly.flat()) }));
  const relief = bakeRelief(shapes);
  const fIsland = forestIsland(map, graph, bounds);
  const forest = scatterForest(fIsland, field, relief, map.seed);

  scene.add(ground.mesh, buildings);
  return { graph, field, ground, paving, buildings, relief, forest };
}

/** §13.14 — `MapCityBuilder` skip options and `PropInstancer` `modelPaints` (`kit:urban`). */
export function snippetMapCitySkipAndModelPaints(
  scene: THREE.Scene,
  map: CityMapFile,
  props: readonly MapPropDef[],
) {
  const city = new MapCityBuilder(scene, map, undefined, {
    skipPaving: true,
    skipLotBuildings: true,
    skipGround: true,
    skipWaterfront: true,
    skipCityZones: true,
    skipFlatMountains: true,
    propModelPaints: true,
  });
  const propInstancer = new PropInstancer(scene, props, undefined, () => 0, {
    modelPaints: true,
  });
  return { city, propInstancer };
}
