/**
 * Authentic Curbside Per-Map & Per-District Visual Parity Builder (`examples/curbside-city/curbsideWorld.ts`):
 * Brings Fresnel Engine's Curbside port to true visual parity with Original Curbside across all 4 maps:
 *  - THE CITY: RAINBOW Neon Mile zebra crosswalks, crisp double-yellow road lines,
 *    dense 9-bar zebra crosswalks + white stop bars + painted lane arrows, suspended overhead wire signals,
 *    pitched terracotta hipped roofs (Old Town & Maple Flats), rooftop HVAC/vents/dishes/murals,
 *    and pixel-font striped shopfront awnings (`CAFE`, `PIZZA`, `BAR`, `DINER`, `CLUB`, `PAWN`)!
 *  - LOW KEY ISLAND: Replaces concrete slab with lush tropical combed grass + flowers + sandy beach +
 *    pastel gable/hipped Keys roofs!
 *  - NORTHRIDGE VALLEY: Replaces concrete slab with dark pine forest floor + green town lawns +
 *    3D snow-capped Mountain Relief perimeter ridges + 3,000+ instanced valley conifers + pitched timber roofs!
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
  buildMountainReliefMesh,
  buildPixelWordQuads,
  drawPixelFontText,
  getMapLotHeight,
  type CityMapFile,
  type MapCityBuilder,
} from '../../src/kits/urban/index';
import { ISLAND_ROOF_PALETTE } from './mapStyle';
import { buildIslandShore } from './islandShore';
import { buildDistrictLandmarks } from './districtLandmarks';
import { buildLowKeyFidelity } from './lowKeyBuilder';
import { buildMapLakeWater } from './mapWater';
import { buildHarbor } from './sterling';
import { buildIslandLook } from './island/islandLook';
import type { ViewFollower } from '../../src/webgpu/core/instanceCuller';
import type { Relief } from './island/relief';
import { coastDistance, sandDistance } from './island/islandField';
import { waterAt as islandWaterAt } from './island/islandBuoys';
import type { BarrierSolid } from './island/islandModels';
import type { ForestSolid } from './island/forest';
import type { CurbsideMapId } from './livingCity';

const SHOP_WORDS = ['CAFE', 'PIZZA', 'BAR', 'DINER', 'CLUB', 'PAWN', 'DELI', 'BOOKS', 'MUSIC', 'HOTEL'];
const RAINBOW_HEX = [0xff4d88, 0xff9233, 0xffdf33, 0x3ee07b, 0x33d6ff, 0xa855f7];

function hash1(n: number): number {
  let h = Math.imul(n | 0, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Procedural tropical / valley grass CanvasTexture matching Curbside's combed grass + flowers! */
function makeBiomeGroundTexture(mode: 'lowkey' | 'northridge'): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = c.getContext('2d')!;

  if (mode === 'lowkey') {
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
  const ctx = c.getContext('2d')!;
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

/**
 * Apply authentic Curbside visual parity onto a `MapCityBuilder` scene:
 *  - Replaces concrete ground slab on Low Key / Northridge with true tropical grass or forest/meadow ground
 *  - Upgrades road markings (double-yellow centerlines, dense 9-bar zebra + rainbow Neon Mile crossings, stop bars, lane arrows)
 *  - Adds suspended cable traffic lights, pitched hipped terracotta/timber roofs, rooftop HVAC/mural kits,
 *    pixel-font shop awnings, and Northridge's 3D snow-capped mountain relief + dense valley pine forest!
 */
export function enhanceCurbsideVisualParity(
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
): {
  /** Resolves once the map's models are in (await before the first frame). */
  ready: Promise<void>;
  update: (
    dt: number,
    simTime: number,
    px: number,
    pz: number,
    env?: { sunDir: THREE.Vector3; night: number; skyZenith?: THREE.Color; rain?: number; wetness?: number; snow?: number; still?: boolean },
  ) => void;
  /** The kerb stones, for `pipeline.instanceCuller.follow`. */
  kerbs: ViewFollower;
  /** Phase 6: is (x, z) on the island's sea or a lake (null: a map whose ground has none of its own)? */
  waterAt: ((x: number, z: number, y?: number) => boolean) | null;
  /** Signed distance to the coast (+ on land, - at sea; null if map has no field). */
  shoreAt: ((x: number, z: number) => number) | null;
  /** How far into a beach's sand (x, z) is, m; null without an island. */
  sandAt: ((x: number, z: number) => number) | null;
  /** Solid collision boxes for closed-road jersey barriers (e.g. Northridge's closed north road). */
  barrierSolids: readonly BarrierSolid[];
  /** A country map's trees, rocks and country props (`island/forest.ts` `forestSolids`). */
  forestSolids: readonly ForestSolid[];
  /** A country map's mountains and gorges (`island/relief.ts`). */
  relief: Relief | null;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'curbside-visual-parity';
  scene.add(group);
  const disposables: { dispose: () => void }[] = [];

  // Keep curved yellow centerlines from `MapCityBuilder` on Low Key & Northridge (which have `edge.via` curves);
  // only replace with straight double-yellow on grid maps (City / Test Lake).
  const hasCurvedRoads = mapId === 'lowkey' || mapId === 'northridge' || mapId === 'sterling';
  if (!hasCurvedRoads) {
    const legacyYellow = city.group.getObjectByName('city-yellow-lines');
    if (legacyYellow) legacyYellow.visible = false;
  }
  const legacyCross = city.group.getObjectByName('city-crosswalks');
  if (legacyCross) legacyCross.visible = false;

  // 0. The original's map look, ported 1:1 (`island/`): its paving on every map.
  const islandLook = buildIslandLook(data, {
    districtAt: (x, z) => city.areaMap.lookup(x, z).style,
    tier,
    assetBase: typeof window === 'undefined' ? undefined : curbsideAssetUrl('curbside/'),
    assetQuery: `?v=${CURBSIDE_VERSION}`,
    backend,
  });
  group.add(islandLook.group);
  disposables.push(islandLook);
  const landmarks = authoredMap && typeof window !== 'undefined' ? buildDistrictLandmarks(group, mapId, tier, collision) : null;
  if (landmarks) disposables.push(landmarks);
  const harbor = authoredMap && mapId === 'sterling' && typeof window !== 'undefined' ? buildHarbor(group, data.lots, collision) : null;
  if (harbor) disposables.push(harbor);
  // 6.10.1: the City's ground is the original's too (its yards, then the shore and the sea out to the fog): not the
  // builder's paved plane over the whole map and its bay ring.
  for (const name of ['city-sidewalk-base', 'city-bay-ring']) {
    const o = city.group.getObjectByName(name) as THREE.Mesh | undefined;
    o?.removeFromParent();
    o?.geometry.dispose();
  }

  // 1. Apply lush authentic combed grass + wildflowers / pine-needle forest texture to Low Key / Northridge land polygon!
  let shore: ReturnType<typeof buildIslandShore> = null;
  let lakeWater: ReturnType<typeof buildMapLakeWater> = null;
  let lowKeyFid: ReturnType<typeof buildLowKeyFidelity> | null = null;
  let mtnRelief: ReturnType<typeof buildMountainReliefMesh> = null;

  if (mapId === 'lowkey' || mapId === 'northridge' || mapId === 'testlake' || mapId === 'sterling') {
    const biomeTex = makeBiomeGroundTexture(mapId === 'northridge' ? 'northridge' : 'lowkey');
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
    const ownGround = islandLook.ground !== null;
    if (ownGround) city.group.getObjectByName('island-sea-plane')?.removeFromParent();

    // 6.8.0 + Task 17 water addendum: Low Key beach + animated sea (waves, swash, foam, sun glints, shallows caustics)
    shore = mapId === 'lowkey' && !ownGround ? buildIslandShore(data.surfaces as unknown as Parameters<typeof buildIslandShore>[0], tier) : null;
    if (shore) {
      const builderSand = city.group.getObjectByName('biome-sand-surface');
      builderSand?.removeFromParent();
      group.add(shore.sand);
      const sea = city.group.getObjectByName('island-sea-plane') as THREE.Mesh | undefined;
      if (sea?.isMesh) sea.material = shore.seaMaterial;
      disposables.push(shore);
    }

    // Task 17 Low Key fidelity: white sidewalks & kerbs, 200 Key West cottages (walls + roofs), 23 neon signs, bunting
    if (mapId === 'lowkey') {
      lowKeyFid = buildLowKeyFidelity(data);
      group.add(lowKeyFid.group);
      disposables.push(lowKeyFid);
    }

    // Task 17 water addendum: Engine lake water for any map `water` polygon (Test Lake central lake, harbours, etc.)
    lakeWater = ownGround ? null : buildMapLakeWater(data.surfaces, tier);
    if (lakeWater) {
      group.add(lakeWater.group);
      disposables.push(lakeWater);
    }

    // Task 17 Northridge 1:1 3D Mountain Relief from the 29 `mountain` polygons (1 draw, tier-scaled!)
    if (mapId === 'northridge') {
      mtnRelief = buildMountainReliefMesh(data.surfaces, tier);
      if (mtnRelief) {
        group.add(mtnRelief.mesh);
        disposables.push(mtnRelief);
      }

      // 2,400 Instanced Alpine Conifers (1 trunk + 1 crown draw call!) avoiding roads & buildings!
      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 5);
      trunkGeo.translate(0, 1.6, 0);
      const crownGeo = new THREE.ConeGeometry(2.2, 8.8, 6);
      crownGeo.translate(0, 6.4, 0);
      const trunkMat = new THREE.MeshStandardNodeMaterial({ color: 0x4a3525, roughness: 0.95 });
      const crownMat = new THREE.MeshStandardNodeMaterial({ color: 0x264b2c, roughness: 0.88 });
      const treeSpots: [number, number, number][] = [];
      // The original's forest (`island/forest.ts`) grows the valley's trees now: none of these.
      for (let i = 0; i < (islandLook.ground ? 0 : 4200) && treeSpots.length < 2400; i++) {
        const tx = (hash1(i * 19 + 7) - 0.5) * 1400;
        const tz = (hash1(i * 23 + 13) - 0.5) * 1400;
        if (Math.abs(tx) < 130 && Math.abs(tz - 60) < 130) continue;
        const nn = city.graph.nearestNode(tx, tz);
        if (nn && Math.hypot(tx - nn.x, tz - nn.z) < 26) continue;
        const sc = 0.72 + hash1(i * 31 + 5) * 0.75;
        treeSpots.push([tx, tz, sc]);
      }
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeSpots.length);
      const dm = new THREE.Object3D();
      const tc = new THREE.Color();
      for (let i = 0; i < treeSpots.length; i++) {
        const [tx, tz, sc] = treeSpots[i];
        dm.position.set(tx, 0, tz);
        dm.rotation.set(0, hash1(i * 41) * Math.PI * 2, 0);
        dm.scale.setScalar(sc);
        dm.updateMatrix();
        trunks.setMatrixAt(i, dm.matrix);
        crowns.setMatrixAt(i, dm.matrix);
        tc.setHex(i % 4 === 0 ? 0x204226 : i % 4 === 1 ? 0x2d5832 : i % 4 === 2 ? 0x366439 : 0x456b38);
        crowns.setColorAt(i, tc);
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      if (treeSpots.length > 0) group.add(trunks, crowns);
      disposables.push(trunkGeo, crownGeo, trunkMat, crownMat);
    }
  }

  // 3. Authentic Curbside Road Markings: Double-Yellow Centerlines, Dense 9-Bar Crosswalks (+ Rainbow in Neon Mile!),
  //    Stop Bars, Lane Arrows & Suspended Overhead Cable Traffic Signals!
  const doubleYellowGeos: THREE.BufferGeometry[] = [];
  const markWhiteGeos: THREE.BufferGeometry[] = [];
  const rainbowBars: { x: number; z: number; horiz: boolean; hex: number }[] = [];
  const cableGeos: THREE.BufferGeometry[] = [];
  const signalBoxPositions: [number, number][] = [];

  const ROAD_WORDS = ['STOP', 'SLOW', 'BUS', 'ONLY', 'XING'] as const;
  let edgeIdx = 0;
  // The original's paving (`island/islandPaving.ts`) paints every map's markings now: none of these.
  for (const e of islandLook ? [] : city.graph.edges) {
    if (e.from > e.to) continue;
    edgeIdx++;
    if (hasCurvedRoads) continue; // curved road markings handled along `edge.via` by `MapCityBuilder`
    const a = city.graph.nodes[e.from];
    const b = city.graph.nodes[e.to];
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const ang = Math.atan2(e.dx, e.dz);
    const len = Math.max(2, e.length - e.roadWidth - 2.5);
    // Double-yellow parallel centerlines
    for (const off of [-0.18, 0.18]) {
      const g = new THREE.PlaneGeometry(0.13, len);
      g.rotateX(-Math.PI / 2);
      g.translate(off, 0, 0);
      g.rotateY(ang);
      g.translate(mx, 0.062, mz);
      doubleYellowGeos.push(g);
    }
    // Painted white lane turn arrow + 5×7 pixel-font road legend (`BUS`, `STOP`, `SLOW`, `ONLY`, `XING`)
    if (mapId === 'city' && len > 24) {
      const laneOff = e.roadWidth * 0.24;
      const h = hash1(edgeIdx * 13 + 5);
      // Turn arrow (72% share matching `ARROW_SHARE = 0.72` in `islandPaving.ts:209`)
      if (h < 0.72) {
        const shaft = new THREE.PlaneGeometry(0.30, 3.0);
        shaft.rotateX(-Math.PI / 2);
        shaft.translate(laneOff, 0, len * 0.30);
        shaft.rotateY(ang);
        shaft.translate(mx, 0.064, mz);
        markWhiteGeos.push(shaft);
        const head = new THREE.PlaneGeometry(1.15, 1.05);
        head.rotateX(-Math.PI / 2);
        head.translate(laneOff, 0, len * 0.30 + 1.85);
        head.rotateY(ang);
        head.translate(mx, 0.064, mz);
        markWhiteGeos.push(head);
        // Optional left/right turn arm
        if (h > 0.38) {
          const turnSide = h > 0.55 ? 1 : -1;
          const arm = new THREE.PlaneGeometry(1.05, 0.30);
          arm.rotateX(-Math.PI / 2);
          arm.translate(laneOff + turnSide * 0.55, 0, len * 0.30 + 0.45);
          arm.rotateY(ang);
          arm.translate(mx, 0.064, mz);
          markWhiteGeos.push(arm);
        }
      }
      // 5×7 pixel-font road word (`BUS`, `STOP`, `SLOW`, `ONLY`, `XING`) on 50% of city approaches
      const hw = hash1(edgeIdx * 29 + 7);
      if (hw < 0.50) {
        const word = ROAD_WORDS[Math.floor(hash1(edgeIdx * 43 + 11) * ROAD_WORDS.length)];
        const quads = buildPixelWordQuads(word, 0.17, 0.36);
        const zWord = len * 0.30 - 5.2;
        for (const q of quads) {
          const wg = new THREE.PlaneGeometry(q.w, q.h);
          wg.rotateX(-Math.PI / 2);
          wg.translate(laneOff + q.x, 0, zWord + q.z);
          wg.rotateY(ang);
          wg.translate(mx, 0.065, mz);
          markWhiteGeos.push(wg);
        }
      }
    }
  }

  for (const n of city.graph.nodes) {
    if (!n.hasSignal || n.shape) continue;
    const areaStyle = city.areaMap.lookup(n.x, n.z).style;
    const isRainbow = mapId === 'city' && areaStyle === 'arts';

    // Stop bars + dense 9-bar zebra crosswalks (rainbow bars in Neon Mile!)
    for (const s of islandLook ? [] : [-1, 1]) {
      const sb1 = new THREE.PlaneGeometry(0.42, 6.2);
      sb1.rotateX(-Math.PI / 2);
      sb1.translate(n.x + s * 11.4, 0.064, n.z + s * 2.5);
      markWhiteGeos.push(sb1);

      for (let bi = 0; bi < 8; bi++) {
        const bar = -4.9 + bi * 1.4;
        if (isRainbow) {
          rainbowBars.push({ x: n.x + s * 9.5, z: n.z + bar, horiz: true, hex: RAINBOW_HEX[bi % RAINBOW_HEX.length] });
          rainbowBars.push({ x: n.x + bar, z: n.z + s * 9.5, horiz: false, hex: RAINBOW_HEX[bi % RAINBOW_HEX.length] });
        } else {
          const g1 = new THREE.PlaneGeometry(2.4, 0.58);
          g1.rotateX(-Math.PI / 2);
          g1.translate(n.x + s * 9.5, 0.064, n.z + bar);
          markWhiteGeos.push(g1);
          const g2 = new THREE.PlaneGeometry(0.58, 2.4);
          g2.rotateX(-Math.PI / 2);
          g2.translate(n.x + bar, 0.064, n.z + s * 9.5);
          markWhiteGeos.push(g2);
        }
      }
    }

    // Overhead suspended wire cable + yellow center signal box (signature Curbside intersection detail!)
    const wire = new THREE.BoxGeometry(18, 0.04, 0.04);
    wire.translate(n.x, 6.4, n.z);
    cableGeos.push(wire);
    signalBoxPositions.push([n.x, n.z]);
  }

  if (doubleYellowGeos.length > 0) {
    const dyGeo = mergeGeometries(doubleYellowGeos, false)!;
    const dyMat = new THREE.MeshStandardNodeMaterial({ color: 0xefc028, roughness: 0.65 });
    const dyMesh = new THREE.Mesh(dyGeo, dyMat);
    dyMesh.receiveShadow = true;
    group.add(dyMesh);
    doubleYellowGeos.forEach((g) => g.dispose());
    disposables.push(dyGeo, dyMat);
  }
  if (markWhiteGeos.length > 0) {
    const mwGeo = mergeGeometries(markWhiteGeos, false)!;
    const mwMat = new THREE.MeshStandardNodeMaterial({ color: 0xe6ebf2, roughness: 0.68 });
    const mwMesh = new THREE.Mesh(mwGeo, mwMat);
    mwMesh.receiveShadow = true;
    group.add(mwMesh);
    markWhiteGeos.forEach((g) => g.dispose());
    disposables.push(mwGeo, mwMat);
  }
  if (rainbowBars.length > 0) {
    const rbGeo = new THREE.PlaneGeometry(2.4, 0.68);
    rbGeo.rotateX(-Math.PI / 2);
    const rbMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.6 });
    const rbMesh = new THREE.InstancedMesh(rbGeo, rbMat, rainbowBars.length);
    const dm = new THREE.Object3D();
    const rc = new THREE.Color();
    for (let i = 0; i < rainbowBars.length; i++) {
      const b = rainbowBars[i];
      dm.position.set(b.x, 0.066, b.z);
      dm.rotation.set(0, b.horiz ? 0 : Math.PI / 2, 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      rbMesh.setMatrixAt(i, dm.matrix);
      rbMesh.setColorAt(i, rc.setHex(b.hex));
    }
    rbMesh.instanceMatrix.needsUpdate = true;
    if (rbMesh.instanceColor) rbMesh.instanceColor.needsUpdate = true;
    group.add(rbMesh);
    disposables.push(rbGeo, rbMat);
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

  for (let i = 0; i < data.lots.length; i++) {
    const lot = data.lots[i];
    if (lot.w < 4 || lot.d < 4 || lot.kind === 'lighthouse') continue;
    const style = lot.style ?? city.areaMap.lookup(lot.x, lot.z).style;
    const h = getMapLotHeight(lot);
    const heading = lot.rot || 0;

    // Pitched hipped terracotta/tin/cedar roofs on Old Town, Maple Flats & Northridge (Low Key uses `lowKeyBuilder.ts`)!
    const planned = cityRoofs?.get(i);
    const wantsPitched =
      mapId !== 'lowkey' &&
      lot.kind !== 'trailer' &&
      (planned !== undefined
        ? planned.roof === 'terracotta'
        : mapId === 'northridge' || lot.style === 'oldtown' || lot.style === 'residential');
    if (wantsPitched) {
      dm.position.set(lot.x, h - 0.04, lot.z);
      dm.rotation.set(0, heading, 0);
      dm.scale.set(lot.w * 1.05, Math.min(3.6, Math.min(lot.w, lot.d) * 0.22), lot.d * 1.05);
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
    if (mapId !== 'lowkey' && planned === undefined && (style === 'oldtown' || style === 'arts' || lot.kind === 'shop' || lot.kind === 'motel') && i % 2 === 0) {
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
    env?: { sunDir: THREE.Vector3; night: number; skyZenith?: THREE.Color; rain?: number; wetness?: number; snow?: number; still?: boolean },
  ) => {
    if (env) {
      islandLook.update({ sunDir: env.sunDir, rain: env.rain, wetness: env.wetness, snow: env.snow, x: px, z: pz, time: simTime });
      shore?.update(simTime, env.sunDir, env.night, env.skyZenith, env.rain ?? 0);
      lakeWater?.update(simTime, env.sunDir, env.night, env.skyZenith, env.rain ?? 0);
      lowKeyFid?.update(simTime, env.night);
      landmarks?.update(px, pz, env.night);
      harbor?.update(env.still ? 0 : simTime, env.night, px, pz);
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
  const waterAt = field ? islandWaterAt(islandLook.graph, field, (data.piers ?? []) as unknown as Parameters<typeof islandWaterAt>[2], true) : null;
  const shoreAt = field ? (x: number, z: number) => coastDistance(field, x, z) : null;

  return {
    ready: Promise.all([islandLook.ready, landmarks?.ready, harbor?.ready]).then(() => undefined),
    update,
    waterAt,
    shoreAt,
    sandAt: field ? (x: number, z: number) => sandDistance(field, x, z) : null,
    barrierSolids: islandLook.barrierSolids,
    forestSolids: islandLook.forestSolids,
    relief: islandLook.relief,
    kerbs: islandLook.kerbs,
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
