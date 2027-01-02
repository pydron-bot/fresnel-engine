/**
 * What Curbside puts over the engine's `MapCityBuilder` on every map: its own paving, ground, sea, forest and island
 * buildings (`island/`), the arches into its districts, pitched roofs, rooftop kit, awnings, overhead signals and
 * pigeons. How a map differs is in its place (`places/`), and what only it has is its kit's.
 */
import { CURBSIDE_VERSION, curbsideAssetUrl } from './curbsideRelease';
import * as THREE from 'three/webgpu';
import { clamp, float, Fn, positionLocal, positionWorld, sin, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type CollisionWorld,
  type QualityTier,
} from '../../src/index';
import {
  drawPixelFontText,
  getMapLotHeight,
  type CityMapFile,
  mountainReliefSteps,
  type MapCityBuilder,
  type MountainReliefMesh,
  liftOf,
} from '../../src/kits/urban/index';
import type { Rest, Steps } from '../../src/core/steps';
import { ISLAND_ROOF_PALETTE } from './mapStyle';
import { buildDistrictLandmarks } from './districtLandmarks';
import { islandLookSteps, type IslandLook } from './island/islandLook';
import { pyramidRoof } from './island/islandBuildings';
import type { ReactingGround } from '../../src/webgpu/terrain/reactingGround';
import type { ViewFollower } from '../../src/webgpu/core/instanceCuller';
import type { Relief } from './island/relief';
import { coastDistance, sandDistance } from './island/islandField';
import { spanDecks, waterAt as islandWaterAt } from './island/islandBuoys';
import { usesStormSea } from './curbsideSea';
import type { BarrierSolid } from './island/islandModels';
import type { ForestSolid } from './island/forest';
import { placeFor, type CurbsideMapId, type CurbsidePlace } from './places/index';
import type { PlaceKit } from './places/types';
import { textureContext } from '../../src/core/paper';

const SHOP_WORDS = ['CAFE', 'PIZZA', 'BAR', 'DINER', 'CLUB', 'PAWN', 'DELI', 'BOOKS', 'MUSIC', 'HOTEL'];

function hash1(n: number): number {
  let h = Math.imul(n | 0, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Procedural tropical / valley grass CanvasTexture matching Curbside's combed grass + flowers! */
function* makeBiomeGroundTexture(mode: 'meadow' | 'forest'): Steps<THREE.CanvasTexture> {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = textureContext(c)!;

  if (mode === 'meadow') {
    ctx.fillStyle = '#5f9c42';
    ctx.fillRect(0, 0, s, s);
    // Warm sunlit grass patches
    for (let i = 0; i < 65; i++) {
      const x = hash1(i * 13 + 1) * s;
      const y = hash1(i * 17 + 2) * s;
      const r = 28 + hash1(i * 19 + 3) * 65;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, i % 3 === 0 ? 'rgba(162, 186, 86, 0.36)' : 'rgba(64, 134, 62, 0.32)');
      g.addColorStop(1, 'rgba(95, 156, 66, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    yield 'the land under it';
    // Combed grass blade streaks
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 900; i++) {
      const x = hash1(i * 7 + 11) * s;
      const y = hash1(i * 11 + 23) * s;
      const ang = (hash1(i * 5 + 31) - 0.5) * 0.5 + 0.6;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(182, 212, 108, 0.28)' : 'rgba(42, 98, 40, 0.25)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * 14, y + Math.sin(ang) * 14);
      ctx.stroke();
    }
    // Tiny wildflowers (white, yellow, lavender)
    const flCols = ['#f8fafc', '#fde047', '#d8b4fe', '#fbcfe8'];
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = flCols[i % flCols.length];
      ctx.fillRect(hash1(i * 29 + 5) * s, hash1(i * 31 + 9) * s, 2.5, 2.5);
    }
  } else {
    // Northridge dark pine-needle & mossy meadow floor
    ctx.fillStyle = '#3f5a35';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 80; i++) {
      const x = hash1(i * 23 + 3) * s;
      const y = hash1(i * 29 + 7) * s;
      const r = 24 + hash1(i * 31 + 11) * 58;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, i % 3 === 0 ? 'rgba(98, 128, 64, 0.35)' : i % 3 === 1 ? 'rgba(58, 48, 32, 0.32)' : 'rgba(40, 74, 42, 0.34)');
      g.addColorStop(1, 'rgba(63, 90, 53, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Lupine & paintbrush wildflower flecks
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#a855f7' : i % 3 === 1 ? '#f87171' : '#bef264';
      ctx.fillRect(hash1(i * 37 + 1) * s, hash1(i * 41 + 2) * s, 2.2, 2.2);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.anisotropy = 8;
  return tex;
}

/** Procedural pixel-font shopfront awning CanvasTexture (`CAFE`, `PIZZA`, `BAR`, etc.). */
function makeAwningAtlasTexture(): THREE.CanvasTexture {
  const w = 256, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = textureContext(c)!;
  const stripes = ['#d9463e', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#22c55e', '#ea580c', '#8b5cf6'];
  const rowH = h / 4;
  for (let r = 0; r < 4; r++) {
    const col = stripes[r % stripes.length];
    ctx.fillStyle = col;
    ctx.fillRect(0, r * rowH, w, rowH);
    // Crisp white awning stripes
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let x = 0; x < w; x += 24) ctx.fillRect(x, r * rowH, 10, rowH);
    // Crisp 5×7 pixel-font trade lettering (`CAFE`, `PIZZA`, `BAR`, `DINER`)
    drawPixelFontText(ctx, SHOP_WORDS[r], w * 0.5, r * rowH + rowH * 0.52, 6, 6, '#fffbeb');
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Dress a built map as Curbside (see the module comment). */
/** In steps (`src/core/steps.ts`), for `inSteps`: the next map builds a few at a time while this one is played. */
export function* enhanceCurbsideVisualParity(
  scene: THREE.Scene,
  city: MapCityBuilder,
  data: CityMapFile,
  mapId: CurbsideMapId,
  collision?: CollisionWorld,
  /**
   * 6.8.0: the roof type of each city lot as the original plans it (by lot index; `cityPlan.ts`). Its lots get a
   * pitched roof only where that is terracotta, in the original's terracotta, and no awnings here (`cityNeon.ts`
   * draws the original's shopfronts).
   */
  cityRoofs: ReadonlyMap<number, { roof: string; colour: number }> | null = null,
  tier: QualityTier = 'high',
  backend?: 'webgpu' | 'webgl',
  authoredMap = true,
  /** The place's own builder, loaded (`CurbsidePlace.kit`). */
  kit: Awaited<ReturnType<NonNullable<CurbsidePlace['kit']>>> | null = null,
  /** The map's roads and ground field, already baked. */
  made?: Pick<IslandLook, 'graph' | 'field'> & { /** Decks over the water besides its piers (a bridge's lay-bys). */ decks?: Parameters<typeof islandWaterAt>[2] },
  /** For what it loads, called between the pieces of taking that in (`inSteps`). */
  rest?: Rest,
  /** Per-town reacting ground map sampled directly inside terrain & snow-covered road shaders. */
  reactGround: ReactingGround | null = null,
  /** The wet asphalt says how it mirrors (`PavingOptions.wetSsr`). */
  wetSsr = false,
): Steps<{
  /** Resolves once the map's models are in (await before the first frame). */
  ready: Promise<void>;
  update: (
    dt: number,
    simTime: number,
    px: number,
    pz: number,
    env?: { sunDir: THREE.Vector3; lightDir?: THREE.Vector3; night: number; skyZenith?: THREE.Color; rain?: number; wetness?: number; snow?: number; still?: boolean },
  ) => void;
  /** The kerb stones, for `pipeline.instanceCuller.follow`. */
  kerbs: ViewFollower;
  /** Phase 6: is (x, z) on the island's sea or a lake (null: a map whose ground has none of its own)? */
  waterAt: ((x: number, z: number, y?: number) => boolean) | null;
  /** Signed distance to the coast (+ on land, - at sea; null if map has no field). */
  shoreAt: ((x: number, z: number) => number) | null;
  /** How far into a beach's sand (x, z) is, m; null without an island. */
  sandAt: ((x: number, z: number) => number) | null;
  /** What the place's own builder stands on and lays over (`PlaceKit`). */
  own: Pick<PlaceKit, 'stands' | 'paved' | 'over' | 'neon' | 'views'> | null;
  /** Solid collision boxes for closed-road jersey barriers (e.g. Northridge's closed north road). */
  barrierSolids: readonly BarrierSolid[];
  /** A country map's trees, rocks and country props (`island/forest.ts` `forestSolids`). */
  forestSolids: readonly ForestSolid[];
  /** A country map's mountains and gorges (`island/relief.ts`). */
  relief: Relief | null;
  /** Its roads, ground field and woods. */
  island: Pick<IslandLook, 'graph' | 'laid' | 'field' | 'forest' | 'canopy' | 'floaters' | 'setTier'>;
  dispose: () => void;
}> {
  const group = new THREE.Group();
  group.name = 'curbside-visual-parity';
  scene.add(group);
  const disposables: { dispose: () => void }[] = [];

  const place = placeFor(mapId);
  // The builder's own centre lines follow bends; on a grid the paving's double yellow replaces them.
  if (!place.ground.bends) {
    const legacyYellow = city.group.getObjectByName('city-yellow-lines');
    if (legacyYellow) legacyYellow.visible = false;
  }
  const legacyCross = city.group.getObjectByName('city-crosswalks');
  if (legacyCross) legacyCross.visible = false;

  // 0. The original's map look, ported 1:1 (`island/`): its paving on every map.
  const islandLook = yield* islandLookSteps(data, {
    districtAt: (x, z) => city.areaMap.lookup(x, z).style,
    tier,
    assetBase: typeof window === 'undefined' ? undefined : curbsideAssetUrl('curbside/'),
    assetQuery: `?v=${CURBSIDE_VERSION}`,
    backend,
    made,
    rest,
    lift: liftOf(scene),
    hasStormSea: usesStormSea(mapId, data),
    reactGround,
    wetSsr,
  });
  yield 'the woods: what stands in them';
  group.add(islandLook.group);
  disposables.push(islandLook);
  const landmarks = authoredMap && typeof window !== 'undefined' ? buildDistrictLandmarks(group, mapId, tier, collision) : null;
  if (landmarks) disposables.push(landmarks);
  yield 'district landmarks';
  // What only this place has (its cottages, its cranes).
  const builtKit = kit?.({ parent: group, map: data, tier, collision, authored: authoredMap, rest, lift: liftOf(scene), canopy: islandLook.canopy, graph: islandLook.graph, field: islandLook.field }) ?? null;
  const own = builtKit && typeof (builtKit as Steps<PlaceKit | null>).next === 'function'
    ? yield* (builtKit as Steps<PlaceKit | null>)
    : (builtKit as PlaceKit | null);
  if (own) disposables.push(own);
  yield "the place's own buildings";
  // 6.10.1: the City's ground is the original's too (its yards, then the shore and the sea out to the fog): not the
  // builder's paved plane over the whole map and its bay ring.
  // On hills the ground is one mesh that follows the land: the builder's sea would cut through it.
  for (const name of ['city-sidewalk-base', 'city-bay-ring', ...(liftOf(scene) ? ['island-sea-plane'] : [])]) {
    const o = city.group.getObjectByName(name) as THREE.Mesh | undefined;
    o?.removeFromParent();
    o?.geometry.dispose();
  }

  // 1. The land under the island's ground: combed grass and wildflowers, or a forest floor.
  let mtnRelief: MountainReliefMesh | null = null;
  const { biome, relief: mountains } = place.ground;
  if (biome) {
    const biomeTex = yield* makeBiomeGroundTexture(biome);
    biomeTex.repeat.set(1, 1); // biome-land-surface already has world-meter UVs (1 tile = 24m)
    disposables.push(biomeTex);
    const biomeMat = new THREE.MeshStandardNodeMaterial({
      map: biomeTex,
      roughness: 0.92,
      metalness: 0.0,
    });
    disposables.push(biomeMat);

    const landMesh = city.group.getObjectByName('biome-land-surface') as THREE.Mesh | undefined;
    if (landMesh && landMesh.isMesh) {
      landMesh.material = biomeMat;
    }
    // The original's ground draws the land, the beach, the sea and the lakes now (`island/islandGround.ts`).
    city.group.getObjectByName('island-sea-plane')?.removeFromParent();

    // Task 17 Northridge 1:1 3D Mountain Relief from the 29 `mountain` polygons (1 draw, tier-scaled!)
    if (mountains) {
      mtnRelief = yield* mountainReliefSteps(data.surfaces, tier);
      if (mtnRelief) {
        group.add(mtnRelief.mesh);
        disposables.push(mtnRelief);
      }
    }
  }

  yield 'the land under it';
  // 3. The overhead cable signals. (The original's paving, `island/islandPaving.ts`, paints every map's markings.)
  const cableGeos: THREE.BufferGeometry[] = [];
  const signalBoxPositions: [number, number][] = [];
  for (const n of city.graph.nodes) {
    if (!n.hasSignal || n.shape) continue;
    // Overhead suspended wire cable + yellow center signal box (signature Curbside intersection detail!)
    const wire = new THREE.BoxGeometry(18, 0.04, 0.04);
    wire.translate(n.x, 6.4, n.z);
    cableGeos.push(wire);
    signalBoxPositions.push([n.x, n.z]);
  }

  if (cableGeos.length > 0) {
    const cGeo = mergeGeometries(cableGeos, false)!;
    const cMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
    group.add(new THREE.Mesh(cGeo, cMat));
    cableGeos.forEach((g) => g.dispose());
    disposables.push(cGeo, cMat);
  }
  if (signalBoxPositions.length > 0) {
    const sbGeo = new THREE.BoxGeometry(0.48, 1.15, 0.48);
    const sbMat = new THREE.MeshStandardNodeMaterial({ color: 0x2a2f3a, roughness: 0.5 });
    const sbInst = new THREE.InstancedMesh(sbGeo, sbMat, signalBoxPositions.length);
    const dm = new THREE.Object3D();
    for (let i = 0; i < signalBoxPositions.length; i++) {
      dm.position.set(signalBoxPositions[i][0], 5.95, signalBoxPositions[i][1]);
      dm.rotation.set(0, 0, 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      sbInst.setMatrixAt(i, dm.matrix);
    }
    sbInst.instanceMatrix.needsUpdate = true;
    group.add(sbInst);
    disposables.push(sbGeo, sbMat);
  }

  yield 'overhead signals';
  // 4. Authentic Pitched Terracotta/Timber Hipped Roofs (flush on exact `getMapLotHeight`!),
  //    Rooftop HVAC Kits & Pixel-Font Shopfront Awnings!
  const roofMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.74, metalness: 0.12 });
  const hvacMat = new THREE.MeshStandardNodeMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.2 });
  const roofUnitGeo = new THREE.ConeGeometry(0.71, 1.0, 4);
  roofUnitGeo.rotateY(Math.PI / 4);
  roofUnitGeo.translate(0, 0.5, 0);
  const hvacUnitGeo = new THREE.BoxGeometry(1.8, 1.1, 1.6);
  const awnTex = makeAwningAtlasTexture();
  const awnGeo = new THREE.PlaneGeometry(4.8, 1.45);
  awnGeo.rotateX(-Math.PI / 2 + 0.28);
  const awnMat = new THREE.MeshStandardNodeMaterial({ map: awnTex, roughness: 0.72, side: THREE.DoubleSide });
  // Inexpensive cloth awning flutter (0 extra draws): gentle vertex sway driven by world-space phase & time.
  const uAwnTime = uniform(0);
  awnMat.positionNode = Fn(() => {
    const p = positionLocal;
    const edge = clamp(float(0.5).sub(uv().y), float(0), float(1));
    const wave = sin(uAwnTime.mul(2.1).add(positionWorld.x.mul(0.35)).add(positionWorld.z.mul(0.27))).mul(0.055);
    return vec3(p.x, p.y.add(wave.mul(edge)), p.z);
  })();
  disposables.push(roofUnitGeo, hvacUnitGeo, awnTex, awnGeo, awnMat, roofMat, hvacMat);

  const pitchedRoofs: { mat: THREE.Matrix4; hex: number }[] = [];
  const hvacMats: THREE.Matrix4[] = [];
  const awningMats: THREE.Matrix4[] = [];
  const dm = new THREE.Object3D();

  const { pitched, awnings, kit: drawn } = place.buildings;
  for (let i = 0; i < (drawn ? 0 : data.lots.length); i++) {
    const lot = data.lots[i];
    if (lot.w < 4 || lot.d < 4 || lot.kind === 'lighthouse') continue;
    const style = lot.style ?? city.areaMap.lookup(lot.x, lot.z).style;
    const h = getMapLotHeight(lot);
    const heading = lot.rot || 0;

    // Pitched hipped terracotta/tin/cedar roofs on Old Town, Maple Flats, and all of Northridge's.
    const planned = cityRoofs?.get(i);
    const wantsPitched =
      pitched !== 'none' &&
      lot.kind !== 'trailer' &&
      (planned !== undefined
        ? planned.roof === 'terracotta'
        : pitched === 'all' || lot.style === 'oldtown' || lot.style === 'residential');
    if (wantsPitched) {
      const { rise, eaves } = pyramidRoof(lot.w, lot.d);
      dm.position.set(lot.x, h + eaves, lot.z);
      dm.rotation.set(0, heading, 0);
      dm.scale.set(lot.w * 1.05, rise, lot.d * 1.05);
      dm.updateMatrix();
      const roofHex =
        planned !== undefined
          ? planned.colour
          : lot.roof !== undefined
          ? ISLAND_ROOF_PALETTE[Math.abs(lot.roof) % ISLAND_ROOF_PALETTE.length]
          : lot.style === 'oldtown'
            ? (i % 3 === 0 ? 0xb85838 : i % 3 === 1 ? 0xc46744 : 0x9c4b32)
            : (i % 3 === 0 ? 0x7c5a44 : i % 3 === 1 ? 0x627380 : 0xa65c42);
      pitchedRoofs.push({ mat: dm.matrix.clone(), hex: roofHex });
    } else if (h >= 6 && planned === undefined) {
      // Flat roof HVAC & vent clusters on Downtown, Neon Mile & Industrial roofs!
      dm.position.set(lot.x + (hash1(i * 7) - 0.5) * lot.w * 0.4, h + 0.58, lot.z + (hash1(i * 11) - 0.5) * lot.d * 0.4);
      dm.rotation.set(0, heading, 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      hvacMats.push(dm.matrix.clone());
    }

    // Pixel-font striped shopfront awnings (`CAFE`, `PIZZA`, `BAR`, `DINER`) on street-facing ground floors!
    if (awnings && planned === undefined && (style === 'oldtown' || style === 'arts' || lot.kind === 'shop' || lot.kind === 'motel') && i % 2 === 0) {
      const fx = Math.sin(heading), fz = Math.cos(heading);
      dm.position.set(lot.x + fx * (lot.d * 0.5 + 0.72), Math.min(2.9, h * 0.76), lot.z + fz * (lot.d * 0.5 + 0.72));
      dm.rotation.set(0, heading, 0);
      dm.scale.set(Math.min(1.5, lot.w * 0.14), 1, 1);
      dm.updateMatrix();
      awningMats.push(dm.matrix.clone());
    }
  }

  if (pitchedRoofs.length > 0) {
    const inst = new THREE.InstancedMesh(roofUnitGeo, roofMat, pitchedRoofs.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const rc = new THREE.Color();
    for (let i = 0; i < pitchedRoofs.length; i++) {
      inst.setMatrixAt(i, pitchedRoofs[i].mat);
      inst.setColorAt(i, rc.setHex(pitchedRoofs[i].hex));
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }
  const addInstanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], castShadow = false) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    for (let i = 0; i < list.length; i++) inst.setMatrixAt(i, list[i]);
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };
  addInstanced(hvacUnitGeo, hvacMat, hvacMats, false);
  addInstanced(awnGeo, awnMat, awningMats, false);

  // 5. Parked Kerbside & Carpark Vehicles are now 100% live, stealable, smashable GLB vehicles managed by TrafficSystem (v4.7.0)!

  yield 'roofs, awnings';
  // 6. Living Street Pigeon Flocks (56 birds in 8 street/plaza clusters that peck on sidewalks & scatter into flight when approached!)
  interface PigeonState {
    homeX: number;
    homeZ: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    flying: number;
    phase: number;
  }
  const pigeons: PigeonState[] = [];
  const flockCount = 8;
  const realNodes = city.graph.realNodes();
  for (let f = 0; f < flockCount; f++) {
    const node = realNodes[(f * 19 + 3) % Math.max(1, realNodes.length)];
    const hx = (node ? node.x : 0) + (f % 2 === 0 ? 11.5 : -11.5);
    const hz = (node ? node.z : 0) + (f % 3 === 0 ? 11.5 : -11.5);
    for (let b = 0; b < 7; b++) {
      const ang = (b / 7) * Math.PI * 2;
      const r = 0.7 + hash1(f * 13 + b) * 1.8;
      const px = hx + Math.cos(ang) * r;
      const pz = hz + Math.sin(ang) * r;
      pigeons.push({ homeX: px, homeZ: pz, x: px, y: 0.12, z: pz, vx: 0, vy: 0, vz: 0, flying: 0, phase: f * 2.1 + b * 0.9 });
    }
  }
  const pigGeo = new THREE.ConeGeometry(0.14, 0.36, 5);
  pigGeo.rotateX(Math.PI * 0.5);
  const pigMat = new THREE.MeshStandardNodeMaterial({ color: 0x94a3b8, roughness: 0.75 });
  const pigMesh = new THREE.InstancedMesh(pigGeo, pigMat, pigeons.length);
  pigMesh.frustumCulled = false;
  group.add(pigMesh);
  disposables.push(pigGeo, pigMat);

  const update = (
    dt: number,
    simTime: number,
    px: number,
    pz: number,
    env?: { sunDir: THREE.Vector3; lightDir?: THREE.Vector3; night: number; skyZenith?: THREE.Color; rain?: number; wetness?: number; snow?: number; still?: boolean },
  ) => {
    if (env) {
      islandLook.update({ sunDir: env.sunDir, lightDir: env.lightDir, rain: env.rain, wetness: env.wetness, snow: env.snow, x: px, z: pz, time: simTime });
      own?.update?.(env.still ? 0 : simTime, env.night, px, pz);
      landmarks?.update(px, pz, env.night);
      if (env.snow !== undefined) mtnRelief?.setSnow(env.snow);
    }
    uAwnTime.value = simTime;
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    // Re-home distant pigeon flocks around the player's current neighborhood so every block has street life!
    for (let i = 0; i < pigeons.length; i++) {
      const p = pigeons[i];
      if (p.flying <= 0 && Math.hypot(p.homeX - px, p.homeZ - pz) > 95) {
        const ang = ((i * 1.7 + simTime * 0.2) % (Math.PI * 2));
        const dist = 24 + (i % 7) * 8;
        p.homeX = px + Math.cos(ang) * dist + ((i % 5) - 2) * 0.8;
        p.homeZ = pz + Math.sin(ang) * dist + ((i % 3) - 1) * 0.8;
        p.x = p.homeX;
        p.z = p.homeZ;
        p.y = 0.12;
      }
      const dx = p.x - px;
      const dz = p.z - pz;
      if (p.flying <= 0 && dx * dx + dz * dz < 8.5 * 8.5) {
        // Scatter into flight away from the approaching car/player!
        const d = Math.max(0.4, Math.hypot(dx, dz));
        p.flying = 7.5 + (i % 4) * 1.1;
        p.vx = (dx / d) * (6.5 + (i % 3) * 1.4) + (hash1(i + Math.floor(simTime * 10)) - 0.5) * 3;
        p.vz = (dz / d) * (6.5 + (i % 3) * 1.4) + (hash1(i * 3 + Math.floor(simTime * 10)) - 0.5) * 3;
        p.vy = 4.2 + (i % 4) * 0.8;
      }
      if (p.flying > 0) {
        p.flying -= safeDt;
        p.x += p.vx * safeDt;
        p.z += p.vz * safeDt;
        p.y += p.vy * safeDt;
        if (p.flying > 2.8) {
          p.vy = Math.max(0.6, p.vy - 1.2 * safeDt);
        } else {
          // Glide back down toward home sidewalk
          p.vx += (p.homeX - p.x) * 1.4 * safeDt;
          p.vz += (p.homeZ - p.z) * 1.4 * safeDt;
          p.y = Math.max(0.12, p.y - 3.6 * safeDt);
        }
        dm.position.set(p.x, p.y, p.z);
        dm.rotation.set(-0.22 * Math.sign(p.vy), Math.atan2(p.vx, p.vz), Math.sin(simTime * 24 + p.phase) * 0.45);
        dm.scale.set(1.25, 0.85, 1.15);
      } else {
        // Gentle sidewalk pecking & hopping
        const hop = Math.max(0, Math.sin(simTime * 5.5 + p.phase)) * 0.06;
        p.x = p.homeX + Math.sin(simTime * 0.9 + p.phase) * 0.35;
        p.z = p.homeZ + Math.cos(simTime * 0.8 + p.phase) * 0.35;
        p.y = 0.12 + hop;
        dm.position.set(p.x, p.y, p.z);
        dm.rotation.set(Math.sin(simTime * 9 + p.phase) * 0.25, p.phase + Math.sin(simTime * 0.7 + p.phase), 0);
        dm.scale.set(1, 1, 1);
      }
      dm.updateMatrix();
      pigMesh.setMatrixAt(i, dm.matrix);
    }
    pigMesh.instanceMatrix.needsUpdate = true;
  };

  // Phase 6: where the island's sea and lakes are, for the bodies' rings and wakes (and the tyres' marks): the
  // original's `islandWater(...).wet` (past the shore's grace, but not on a causeway or a pier's deck: a car driving
  // a bridge over the sea is on the road, not in the water).
  const field = islandLook.field;
  const waterAt = field ? islandWaterAt(islandLook.graph, field, [...((data.piers ?? []) as unknown as Parameters<typeof islandWaterAt>[2]), ...(made?.decks ?? []), ...spanDecks(data.terrain?.spans)], true) : null;
  const shoreAt = field ? (x: number, z: number) => coastDistance(field, x, z) : null;

  return {
    ready: Promise.all([islandLook.ready, landmarks?.ready, own?.ready]).then(() => undefined),
    update,
    waterAt,
    shoreAt,
    sandAt: field ? (x: number, z: number) => sandDistance(field, x, z) : null,
    own: own ?? null,
    barrierSolids: islandLook.barrierSolids,
    forestSolids: islandLook.forestSolids,
    relief: islandLook.relief,
    island: islandLook,
    kerbs: islandLook.kerbs,
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
