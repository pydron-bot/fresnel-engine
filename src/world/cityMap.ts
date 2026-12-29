/**
 * Data-Driven 1:1 Open-City Map Loader & Builder (`AreaMap`, `MapCityBuilder`) for Fresnel Engine:
 *  - `AreaMap`: exact point-in-polygon + baked 8 m grid lookup for named urban districts
 *  - `MapCityBuilder`: ingests a full 1024m+ city JSON (290 road nodes, 545 roads, 42 parks/plazas,
 *    1,405 buildings + rooftop housings) and renders it in ~11 merged/instanced draw calls at 60 fps!
 *
 * WebGPU-native: node materials only (three `WebGPURenderer`, WebGL 2 backend as fallback). The wet-asphalt roads,
 * facade ground occlusion and instance-tinted neon are `shaderfx` features (`./cityShading`); fountain spray and
 * steam are instanced point sprites.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadGraph, type NetworkEdgeInput, type NetworkNodeInput } from '../ai/roadGraph';
import type { CollisionWorld } from '../physics/collision';
import type { DistrictId } from './city';
import type { PackedCityLots } from './cityPack.worker';
import type { MapPropDef, MapSlipDef, Pt2 } from './mapTypes';
export type { MapPropDef, MapSlipDef, Pt2 } from './mapTypes';
import { PropInstancer } from './propInstancer';
import { addLivingWindows, addMorningMist, addPowerCut, hasPower } from './worldLight';
import { fx } from '../webgpu/core/shaderfx';
import { footprintSpecularAaFeature } from '../webgpu/materials/surfaceFx';
import { addBreaches } from './breachScars';
import { allAtOnce, type Steps } from '../core/steps';
import { BREACH_DISTRICTS, type AwningSpan, type BreachBuilding, type BreachDistrict } from './breaches';
import {
  addColourTintedEmissive, addGroundAo, addWetAsphalt, createCityShadingUniforms, createPointSprites,
  markPointSpritesDirty, MAP_ROAD_WET,
} from './cityShading';
import { getSoftGlowTexture, getSoftSmokeTexture } from '../vfx/particles';
import { GLOW, type GlowSprites } from '../vfx/glowSprites';
import {
  createAsphaltPbrMaps,
  createAwningCanvasPbrMaps,
  createBrickFacadePbrMaps,
  facadePbrSteps,
  createGlassTowerFacadePbrMaps,
  createGrassPbrMaps,
  createOceanRipplePbrMaps,
  createRoadPaintPbrMaps,
  createRooftopPbrMaps,
  createSidewalkPbrMaps,
  type PbrTextureSet,
} from './urbanTextures';

// Pt2, MapPropDef, MapSlipDef re-exported from './mapTypes' above.

export interface MapAreaDef {
  name: string;
  style: DistrictId;
  poly: readonly Pt2[];
}

export interface MapSurfaceDef {
  id: string;
  kind: 'paved' | 'park' | 'plaza' | 'carpark' | string;
  seed?: number;
  poly: readonly Pt2[];
}

export interface MapLotDef {
  id: string;
  kind: 'building' | 'police' | 'hospital' | 'fire' | 'house' | 'trailer' | 'shop' | 'motel' | 'boathouse' | 'lighthouse' | string;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  style?: DistrictId;
  wall?: number;
  roof?: number;
  sign?: string;
  seed: number;
  /** Optional rooftop housing [ox, oz, rw, rd, rh] relative to lot origin or world box. */
  box?: readonly number[];
}

export interface MapPadDef {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  bays?: boolean;
}

export interface MapPierDef {
  id?: string;
  x: number;
  z: number;
  rot: number;
  length: number;
  width: number;
  lamp?: boolean;
}

export interface MapBoatDef {
  x: number;
  z: number;
  rot: number;
  length: number;
  paint?: number;
}

export interface MapPlaceBay {
  x: number;
  z: number;
  heading: number;
}

// MapPropDef re-exported from './mapTypes' above.

export interface MapContentPackage { x: number; z: number; where?: string; }
export interface MapContentPayphone { id: string; x: number; z: number; }
export interface MapContentRace { id: string; name: string; points: readonly Pt2[]; }

export interface CityMapContent {
  packages?: readonly MapContentPackage[];
  payphones?: readonly MapContentPayphone[];
  races?: readonly MapContentRace[];
}

/** A road carried straight from one point to another, over a gorge or through a hill: the land under (or over) it stays. */
export interface MapTerrainSpan {
  id: string;
  from: readonly [number, number];
  to: readonly [number, number];
  /** How wide it is carried, m. */
  width: number;
  /** How high its ends are, m. Default: the land there. */
  y?: readonly [number, number];
  /** How much higher than its ends a bridge humps in the middle, m. */
  rise?: number;
}

/** Land in relief: heights in decimetres every `cell` m, row by row from (minX, minZ). Roads and lots are cut into it at load. */
export interface MapTerrain {
  cell: number;
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  heights: readonly number[];
  /** Open water lies at 0. Where the land still stands over it at the water's edge the shore is a quay: a wall, not a slope. */
  sea?: boolean;
  spans?: readonly MapTerrainSpan[];
  /** Ground kept level for what a place's own kit stands there, m: as a pad, with nothing drawn. */
  yards?: readonly { x: number; z: number; rot: number; w: number; d: number }[];
}

export interface CityMapFile {
  id: string;
  name: string;
  seed: number;
  places: {
    spawn: MapPlaceBay;
    police?: MapPlaceBay & { bays?: MapPlaceBay[] };
    fire?: MapPlaceBay & { bays?: MapPlaceBay[]; frontX?: number; frontZ?: number };
    hospital?: MapPlaceBay & { bays?: MapPlaceBay[] };
    sprays?: MapPlaceBay[];
  };
  surfaces: readonly MapSurfaceDef[];
  areas: readonly MapAreaDef[];
  roads: {
    nodes: readonly NetworkNodeInput[];
    edges: readonly NetworkEdgeInput[];
  };
  lots: readonly MapLotDef[];
  pads?: readonly MapPadDef[];
  piers?: readonly MapPierDef[];
  boats?: readonly MapBoatDef[];
  slips?: readonly MapSlipDef[];
  props?: readonly MapPropDef[];
  fountains?: readonly { x: number; z: number }[];
  sprinklers?: readonly { x: number; z: number; heading?: number }[];
  /** Hills. Without it the map is flat. */
  terrain?: MapTerrain;
  content?: CityMapContent;
}

/** Exact rendered wall height for any `MapLotDef` (used by rooftop & visual-parity builders). */
export function getMapLotHeight(lot: MapLotDef): number {
  if (!lot.style) return lot.h; // unstyled lots (cottages, motels, lighthouses, cabins) use their authored height
  if (lot.style === 'downtown') return lot.h * 1.55;
  if (lot.style === 'arts') return lot.h * 1.15;
  return lot.h * 1.05;
}

/** Facade, awning & sign styling for one district style. */
export interface MapDistrictStyle {
  /** Wall colours (picked by lot seed). */
  readonly walls: readonly number[];
  /** Shopfront awning colours. */
  readonly awnings: readonly number[];
  /** District accent colour (map/HUD tint). */
  readonly accent: number;
  /** Probability (vs. lot seed) of a vertical blade sign / neon roofline trim. */
  readonly neonChance: number;
  /** Probability (vs. lot seed) of a street-facing shopfront awning. */
  readonly shopChance: number;
}

/** Optional styling for `MapCityBuilder` (all data; neutral defaults). */
export interface MapCityBuilderOptions {
  /** Per-district styling (missing styles fall back to `DEFAULT_MAP_DISTRICT_STYLES`). */
  districtStyles?: Partial<Record<DistrictId, MapDistrictStyle>>;
  /** Palette indexed by `MapLotDef.wall` (defaults to the residential wall palette). */
  lotWallPalette?: readonly number[];
  /**
   * v6.6.0: wall breaches (`addBreaches` on the facades: craters from `breachUniforms`; default on). The shader
   * feature is added at build, before the first compile.
   */
  breaches?: boolean;
  /** v6.6.0: prop kinds a car knocks flying (`PropInstancer`'s `knockable`: people-only colliders). */
  knockable?: (kind: string) => boolean;
  /**
   * 6.8.0: the builder's own dressing on district (styled) lots: roof parapets, shopfront awnings, blade signs and
   * neon roof trims (default on). Off when the game draws its own (Curbside: the original's per-building plan).
   */
  styledLotDressing?: boolean;
  /** Skip flat `mountain` polygons at y = 0.01 when a 3D `mountainRelief.ts` mesh is rendered instead. */
  skipFlatMountains?: boolean;
  /** Skip floating glowing rooftop civic beacon boxes (police, fire, hospital). */
  skipCivicBeacons?: boolean;
  /** No searchlight cones on the four tallest downtown towers: for a game that draws its own. */
  skipSearchlights?: boolean;
  /** Skip default building box meshes (still registers CollisionWorld OBBs & breachBuildings) when a custom cottage/building builder draws them. */
  skipLotBuildings?: boolean;
  /** Optional worker-packed lot colliders & breach AABBs (`src/world/cityPack.worker.ts`, Job 201). */
  prepackedLots?: PackedCityLots | null;
  /**
   * Skip the builder's own road surfaces, centrelines, junction pads and crossings, and the map's pads (car parks,
   * driveways), when the game paves the map itself (Curbside: the original's paving, ported 1:1).
   */
  skipPaving?: boolean;
  /** Skip the builder's piers, slips and boats when the game draws its own waterfront. */
  skipWaterfront?: boolean;
  /** Skip the builder's ground surfaces (land, sand, the country's grounds) when the game draws its own ground. */
  skipGround?: boolean;
  /** Skip the builder's city zones (park, plaza, carpark surfaces) when the game draws its own. */
  skipCityZones?: boolean;
  /** The props' GLB models in their own paints and at their map scale (`PropInstancerOptions.modelPaints`). */
  propModelPaints?: boolean;
  /** Prop kinds something else draws (`PropInstancerOptions.drawnElsewhere`). */
  propsDrawnElsewhere?: (kind: string) => boolean;
  /**
   * 6.8.0: brightness of the asphalt (roads and car parks) against the built-in texture's (a linear gain on its albedo;
   * default 1). Curbside's original draws its roads in a paler asphalt.
   */
  asphaltGain?: number;
  /** 6.8.0: a lot's wall colour (sRGB hex) instead of the palette pick (undefined: the palette's). */
  lotWallColour?: (lot: MapLotDef, index: number) => number | undefined;
}

/** Default styling of the five built-in district styles. */
export const DEFAULT_MAP_DISTRICT_STYLES: Readonly<Record<DistrictId, MapDistrictStyle>> = {
  downtown:    { walls: [0x5d7894, 0x4f8a96, 0x7f96ad, 0x9fd0d6, 0x4a6f9a, 0x8ba6d8, 0x8aa7b8, 0xc9bfe0], awnings: [0x1f3b57, 0x2b6f75, 0xc9a227, 0x7d2632], accent: 0x38e8ff, neonChance: 0.34, shopChance: 0.55 },
  oldtown:     { walls: [0xa2493a, 0xb5653f, 0x8c3f33, 0xc98a55, 0xd3b07a, 0x9a5a3c, 0xb8483a, 0xc7a07a], awnings: [0x2f6b3f, 0xa3262a, 0x1d3f6e, 0xd48a1e], accent: 0xffaa38, neonChance: 0.20, shopChance: 0.72 },
  arts:        { walls: [0xc2457a, 0xe07a3b, 0x3aa6a0, 0x7a4fc0, 0xe0b33a, 0x2f8fd0, 0xf2a6c8, 0x4bb06a], awnings: [0xe8327a, 0x18b3c0, 0xf2c32e, 0x7d3cd8], accent: 0xff4fd8, neonChance: 0.76, shopChance: 0.85 },
  industrial:  { walls: [0x7c8085, 0x8e6b52, 0x96999c, 0x5f6a63, 0xb39a5a, 0x6e7378, 0xa3793f, 0x59606b], awnings: [0xd4a81c, 0x3d4a52], accent: 0xf59e0b, neonChance: 0.06, shopChance: 0.12 },
  residential: { walls: [0xe7c6a5, 0xa9d3c0, 0xc8b8e0, 0xf0dd9a, 0xa8c7e6, 0xe8a99a, 0xd8d2c2, 0xb7d69a], awnings: [0x2f6fa8, 0xc8452f, 0x3f8a52], accent: 0x3ef0a0, neonChance: 0.10, shopChance: 0.18 },
};

const NEON_TRIM_COLORS = [0x38e8ff, 0xff4fd8, 0xffaa2b, 0x3ef0a0, 0x8b5cf6];

export function pointInPolygon(poly: readonly Pt2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = (zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** A hung traffic light's lenses, red, amber, green: heights (m) and light. */
const SIGNAL_LENS_Y = [6.28, 5.95, 5.62] as const;
const SIGNAL_LENS = [[2.6, 0.16, 0.12], [2.4, 1.3, 0.1], [0.12, 2.2, 0.8]] as const;

/** O(1) baked spatial polygon district lookup table (`AreaMap`). */
export class AreaMap {
  private readonly cols: number;
  private readonly rows: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly cell: number;
  private readonly grid: Uint8Array;

  constructor(
    readonly areas: readonly MapAreaDef[],
    bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
    cellSize = 8,
    private readonly districtStyles: Partial<Record<DistrictId, MapDistrictStyle>> = DEFAULT_MAP_DISTRICT_STYLES,
  ) {
    this.cell = cellSize;
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
    this.rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cellSize));
    this.grid = new Uint8Array(this.cols * this.rows);

    // Precompute area centroids for nearest fallback
    const centroids = areas.map((a) => {
      let cx = 0, cz = 0;
      for (const [px, pz] of a.poly) { cx += px; cz += pz; }
      return [cx / Math.max(1, a.poly.length), cz / Math.max(1, a.poly.length)];
    });

    // (Most areas are nowhere near a cell: their boxes say so.)
    const boxes = areas.map((a) => {
      const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      for (const [px, pz] of a.poly) {
        b.minX = Math.min(b.minX, px); b.maxX = Math.max(b.maxX, px);
        b.minZ = Math.min(b.minZ, pz); b.maxZ = Math.max(b.maxZ, pz);
      }
      return b;
    });
    for (let r = 0; r < this.rows; r++) {
      const wz = this.minZ + (r + 0.5) * cellSize;
      for (let c = 0; c < this.cols; c++) {
        const wx = this.minX + (c + 0.5) * cellSize;
        let idx = -1;
        for (let i = 0; i < areas.length; i++) {
          const b = boxes[i];
          if (wx < b.minX || wx > b.maxX || wz < b.minZ || wz > b.maxZ) continue;
          if (pointInPolygon(areas[i].poly, wx, wz)) { idx = i; break; }
        }
        if (idx < 0) {
          let best = 0, bestD = Infinity;
          for (let i = 0; i < centroids.length; i++) {
            const d = Math.hypot(wx - centroids[i][0], wz - centroids[i][1]);
            if (d < bestD) { bestD = d; best = i; }
          }
          idx = best;
        }
        this.grid[r * this.cols + c] = idx;
      }
    }
  }

  lookup(x: number, z: number): { name: string; style: DistrictId; accentHex: number } {
    if (this.areas.length === 0) return { name: 'CITY', style: 'downtown', accentHex: 0x38e8ff };
    const styles = this.districtStyles;
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cell) || 0));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cell) || 0));
    const a = this.areas[this.grid[r * this.cols + c]];
    return { name: a.name, style: a.style, accentHex: (styles[a.style] ?? DEFAULT_MAP_DISTRICT_STYLES[a.style])?.accent ?? 0x38e8ff };
  }
}

function prepColored(src: THREE.BufferGeometry, tintHex: number): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
  }
  const c = new THREE.Color(tintHex);
  const n = g.attributes.position.count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  src.dispose();
  return g;
}

function prepWorldUv(src: THREE.BufferGeometry, tileMeters: number, tintHex = 0xffffff): THREE.BufferGeometry {
  const g = prepColored(src, tintHex);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const inv = 1 / Math.max(0.5, tileMeters);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * inv, pos.getZ(i) * inv);
  }
  return g;
}

function buildPolygonGeo(poly: readonly Pt2[], y: number): THREE.BufferGeometry | null {
  if (poly.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(poly[0][0], -poly[0][1]);
  for (let i = 1; i < poly.length; i++) shape.lineTo(poly[i][0], -poly[i][1]);
  shape.closePath();
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI * 0.5);
  g.translate(0, y, 0);
  return g;
}

export class MapCityBuilder {
  /**
   * Facade window glow at full night (v6.5.0): the living windows' shader scales it by `worldLight.night` and turns
   * each window on and off (it was `0.12 + 0.95 · night` over the baked lit rooms).
   */
  static readonly WINDOW_GLOW = 1.07;
  readonly group = new THREE.Group();
  readonly graph!: RoadGraph;
  readonly areaMap!: AreaMap;
  readonly bounds!: { minX: number; minZ: number; maxX: number; maxZ: number };
  readonly buildingCount!: number;
  readonly civicVehicleCount!: number;
  readonly civicFleetFallbackMesh!: THREE.Mesh | null;
  readonly awningCount!: number;
  readonly fountainCount!: number;
  readonly sprinklerCount!: number;
  readonly steamVentCount!: number;
  readonly props: PropInstancer | null = null;
  /**
   * v6.6.0: the buildings as the wall breaches see them (`Breaches`): each box lot's axis-aligned box (a rotated
   * lot's bounding box, as the original's `obbRect`), height, district and wall colour; the lighthouse is left out.
   */
  readonly breachBuildings: BreachBuilding[] = [];
  /** Each `breachBuildings` entry's shopfront awnings (side, span along the face). */
  readonly breachAwnings: AwningSpan[][] = [];

  private readonly shading = createCityShadingUniforms(0.35, 0.6);
  private bldgMat!: THREE.MeshStandardNodeMaterial;
  private readonly bldgMats: THREE.MeshStandardNodeMaterial[] = [];
  private neonMat!: THREE.MeshStandardNodeMaterial;
  private windowTex!: THREE.DataTexture;
  private windowEmiTex!: THREE.DataTexture;
  private readonly extraTextures: THREE.DataTexture[] = [];
  private readonly signalHeads: { nodeId: number; dx: number; dz: number; x: number; z: number; light: number }[] = [];
  private readonly signalAt = new THREE.Matrix4();
  private signalMesh: THREE.InstancedMesh | null = null;
  private readonly sigCol = new THREE.Color();
  private readonly searchlights: THREE.Mesh[] = [];
  private searchMat!: THREE.MeshBasicNodeMaterial;
  private spraySprites: THREE.Sprite | null = null;
  private sprayPos: Float32Array | null = null;
  private fountains!: readonly { x: number; z: number }[];
  private sprinklers!: readonly { x: number; z: number; heading: number; phase: number }[];
  private readonly steamVents: { x: number; z: number }[] = [];
  private steamSprites: THREE.Sprite | null = null;
  private steamPos: Float32Array | null = null;
  private steamMat: THREE.PointsNodeMaterial | null = null;
  private lastSignalBucket = -1;

  constructor(scene: THREE.Scene, map: CityMapFile, collisionWorld?: CollisionWorld, opts?: MapCityBuilderOptions);
  constructor(scene: THREE.Scene, readonly map: CityMapFile, collisionWorld?: CollisionWorld, opts: MapCityBuilderOptions = {}, later = false) {
    if (!later) allAtOnce(this.raise(scene, collisionWorld, opts));
  }

  /** `new MapCityBuilder` in small steps: whole when the last one is done, and in `scene` by then. */
  static *build(scene: THREE.Scene, map: CityMapFile, collisionWorld?: CollisionWorld, opts: MapCityBuilderOptions = {}): Steps<MapCityBuilder> {
    const Later = MapCityBuilder as unknown as new (...a: unknown[]) => MapCityBuilder;
    const city = new Later(scene, map, collisionWorld, opts, true);
    yield* city.raise(scene, collisionWorld, opts);
    return city;
  }

  private *raise(scene: THREE.Scene, collisionWorld: CollisionWorld | undefined, opts: MapCityBuilderOptions): Steps<void> {
    const { map } = this;
    const made = this as { -readonly [K in keyof this]: this[K] };
    const styles: Record<DistrictId, MapDistrictStyle> = { ...DEFAULT_MAP_DISTRICT_STYLES, ...opts.districtStyles };
    const lotWallPalette = opts.lotWallPalette ?? styles.residential.walls;
    made.graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);

    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const n of this.graph.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    made.bounds = { minX: minX - 24, minZ: minZ - 24, maxX: maxX + 24, maxZ: maxZ + 24 };
    made.areaMap = new AreaMap(map.areas, this.bounds, 8, styles);

    // World outer perimeter colliders just outside outer ring road
    if (collisionWorld) {
      const p = 14;
      collisionWorld.addBox('world-w', this.bounds.minX - 6, this.bounds.minZ - p, this.bounds.minX + 2, this.bounds.maxZ + p, 'boundary', 16);
      collisionWorld.addBox('world-e', this.bounds.maxX - 2, this.bounds.minZ - p, this.bounds.maxX + 6, this.bounds.maxZ + p, 'boundary', 16);
      collisionWorld.addBox('world-n', this.bounds.minX - p, this.bounds.maxZ - 2, this.bounds.maxX + p, this.bounds.maxZ + 6, 'boundary', 16);
      collisionWorld.addBox('world-s', this.bounds.minX - p, this.bounds.minZ - 6, this.bounds.maxX + p, this.bounds.minZ + 2, 'boundary', 16);
    }

    // 1. Complete Photorealistic PBR Urban Texture Suite (zero extra passes, 60 fps mobile!)
    const sidewalkMaps = createSidewalkPbrMaps(256);
    yield 'the city: its textures';
    const asphaltMaps = createAsphaltPbrMaps(256);
    yield 'the city: its textures';
    const grassMaps = createGrassPbrMaps(256);
    yield 'the city: its textures';
    // v6.5.0: every pane carries its room's light; `addLivingWindows` decides per window which are on (1:1 original).
    const facadeMaps = yield* facadePbrSteps(map.seed || 1337, 512, true);
    yield 'the city: its textures';
    const glassFacadeMaps = createGlassTowerFacadePbrMaps((map.seed || 1337) + 17, 256, true);
    yield 'the city: its textures';
    const brickFacadeMaps = createBrickFacadePbrMaps((map.seed || 1337) + 31, 256, true);
    yield 'the city: its textures';
    const roofMaps = createRooftopPbrMaps(128);
    yield 'the city: its textures';
    const awningMaps = createAwningCanvasPbrMaps(128);
    yield 'the city: its textures';
    const roadPaintMaps = createRoadPaintPbrMaps(128);
    yield 'the city: its textures';
    const oceanMaps = createOceanRipplePbrMaps(128);
    yield 'the city: its textures';
    oceanMaps.map.repeat.set(28, 28);
    oceanMaps.roughnessMap.repeat.set(28, 28);
    oceanMaps.bumpMap.repeat.set(28, 28);
    const registerSet = (s: PbrTextureSet) => {
      this.extraTextures.push(s.map, s.roughnessMap, s.bumpMap);
      if (s.emissiveMap) this.extraTextures.push(s.emissiveMap);
    };
    registerSet(sidewalkMaps);
    registerSet(asphaltMaps);
    registerSet(grassMaps);
    registerSet(facadeMaps);
    registerSet(glassFacadeMaps);
    registerSet(brickFacadeMaps);
    registerSet(roofMaps);
    registerSet(awningMaps);
    registerSet(roadPaintMaps);
    registerSet(oceanMaps);

    const spanX = this.bounds.maxX - this.bounds.minX + 80;
    const spanZ = this.bounds.maxZ - this.bounds.minZ + 80;
    const cxWorld = (this.bounds.minX + this.bounds.maxX) * 0.5;
    const czWorld = (this.bounds.minZ + this.bounds.maxZ) * 0.5;
    const isUrbanCity = map.id === 'city' || map.surfaces.some((s) => s.kind === 'paved');
    const isCoastalMap = !isUrbanCity && map.surfaces.some((s) => s.kind === 'sand');

    if (isUrbanCity) {
      const swGeo = new THREE.PlaneGeometry(spanX, spanZ);
      swGeo.rotateX(-Math.PI * 0.5);
      swGeo.translate(cxWorld, 0.0, czWorld);
      const swPos = swGeo.attributes.position as THREE.BufferAttribute;
      const swUv = swGeo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < swPos.count; i++) swUv.setXY(i, swPos.getX(i) / 7.2, swPos.getZ(i) / 7.2);

      const sidewalkBase = new THREE.Mesh(
        swGeo,
        new THREE.MeshStandardNodeMaterial({
          color: 0xd6dce4,
          map: sidewalkMaps.map,
          roughnessMap: sidewalkMaps.roughnessMap,
          bumpMap: sidewalkMaps.bumpMap,
          bumpScale: 0.04,
          roughness: 1.0,
          metalness: 0.04,
        }),
      );
      sidewalkBase.name = 'city-sidewalk-base';
      sidewalkBase.receiveShadow = true;
      this.group.add(sidewalkBase);

      // Distant Coastal Bay Skirt (rippled ocean PBR!) & Lit 360° Horizon Skyline Ring
      const bayGeo = new THREE.RingGeometry(Math.max(spanX, spanZ) * 0.52, 1600, 48);
      bayGeo.rotateX(-Math.PI * 0.5);
      const bayMesh = new THREE.Mesh(
        bayGeo,
        new THREE.MeshStandardNodeMaterial({
          color: 0xffffff,
          map: oceanMaps.map,
          roughnessMap: oceanMaps.roughnessMap,
          bumpMap: oceanMaps.bumpMap,
          bumpScale: 0.14,
          roughness: 1.0,
          metalness: 0.55,
        }),
      );
      bayMesh.name = 'city-bay-ring';
      bayMesh.position.set(cxWorld, -0.35, czWorld);
      this.group.add(bayMesh);

      const skylineCount = 96;
      const skylineMat = new THREE.MeshStandardNodeMaterial({
        color: 0xffffff,
        map: glassFacadeMaps.map,
        roughnessMap: glassFacadeMaps.roughnessMap,
        emissive: 0xffffff,
        emissiveMap: glassFacadeMaps.emissiveMap,
        emissiveIntensity: MapCityBuilder.WINDOW_GLOW,
        roughness: 1.0,
        metalness: 0.28,
      });
      addLivingWindows(skylineMat);
      this.bldgMats.push(skylineMat);
      const skylineMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        skylineMat,
        skylineCount,
      );
      skylineMesh.name = 'city-skyline-ring';
      const skyDummy = new THREE.Object3D();
      const skyCol = new THREE.Color();
      const baseRad = Math.max(spanX, spanZ) * 0.56;
      for (let i = 0; i < skylineCount; i++) {
        const ang = (i / skylineCount) * Math.PI * 2;
        const hsh = Math.sin(i * 78.233 + 13.7) * 43758.5453;
        const f = hsh - Math.floor(hsh);
        const dist = baseRad + 45 + f * 180;
        const w = 18 + (i % 5) * 9;
        const d = 18 + ((i * 3) % 4) * 8;
        const h = 24 + f * 92;
        skyDummy.position.set(cxWorld + Math.cos(ang) * dist, h * 0.5 - 1, czWorld + Math.sin(ang) * dist);
        skyDummy.rotation.set(0, -ang + (f - 0.5) * 0.4, 0);
        skyDummy.scale.set(w, h, d);
        skyDummy.updateMatrix();
        skylineMesh.setMatrixAt(i, skyDummy.matrix);
        skyCol.setHex(i % 3 === 0 ? 0x334155 : i % 3 === 1 ? 0x475569 : 0x2a364a);
        skylineMesh.setColorAt(i, skyCol);
      }
      skylineMesh.instanceMatrix.needsUpdate = true;
      if (skylineMesh.instanceColor) skylineMesh.instanceColor.needsUpdate = true;
      this.group.add(skylineMesh);
    } else if (isCoastalMap) {
      // Sandy coastal map: wide turquoise tropical sea plane surrounding the exact `land` & `sand` polygons!
      const seaGeo = new THREE.PlaneGeometry(3600, 3600);
      seaGeo.rotateX(-Math.PI * 0.5);
      const seaMesh = new THREE.Mesh(
        seaGeo,
        new THREE.MeshStandardNodeMaterial({
          color: 0x32b8c6,
          map: oceanMaps.map,
          roughnessMap: oceanMaps.roughnessMap,
          bumpMap: oceanMaps.bumpMap,
          bumpScale: 0.16,
          roughness: 0.32,
          metalness: 0.25,
        }),
      );
      seaMesh.name = 'island-sea-plane';
      seaMesh.position.set(cxWorld, -0.32, czWorld);
      seaMesh.receiveShadow = true;
      this.group.add(seaMesh);
    }

    yield 'the city: the ground round it';
    // 2. Exact Map Surfaces (City: park/plaza/carpark; Coast: land/sand; Valley: land/woods/meadow/gravel/dirt/gorge/mountain)
    const parkGeos: THREE.BufferGeometry[] = [];
    const plazaGeos: THREE.BufferGeometry[] = [];
    const carparkGeos: THREE.BufferGeometry[] = [];
    const landGeos: THREE.BufferGeometry[] = [];
    const sandGeos: THREE.BufferGeometry[] = [];
    const biomeFlatGeos: THREE.BufferGeometry[] = [];
    for (const s of map.surfaces) {
      if (s.kind === 'paved') continue;
      if (opts.skipCityZones && (s.kind === 'park' || s.kind === 'plaza' || s.kind === 'carpark')) continue;
      if (opts.skipGround && s.kind !== 'park' && s.kind !== 'plaza' && s.kind !== 'carpark') continue;
      const y =
        s.kind === 'land' ? 0.0
          : s.kind === 'sand' ? 0.015
            : s.kind === 'woods' ? 0.012
              : s.kind === 'meadow' ? 0.018
                : s.kind === 'gravel' || s.kind === 'dirt' ? 0.024
                  : s.kind === 'gorge' ? -0.22
                    : s.kind === 'mountain' ? 0.01
                      : s.kind === 'park' ? 0.05 : 0.045;
      const g = buildPolygonGeo(s.poly, y);
      if (!g) continue;
      if (s.kind === 'park') parkGeos.push(prepWorldUv(g, 14.0, 0xffffff));
      else if (s.kind === 'plaza') plazaGeos.push(prepWorldUv(g, 6.5, 0xe2e8f0));
      else if (s.kind === 'carpark') carparkGeos.push(prepWorldUv(g, 11.0, 0xd4dae2));
      else if (s.kind === 'land') landGeos.push(prepWorldUv(g, 24.0, 0xffffff));
      else if (s.kind === 'sand') sandGeos.push(prepWorldUv(g, 14.0, 0xf2dba0));
      else if (s.kind === 'woods') biomeFlatGeos.push(prepWorldUv(g, 16.0, 0x355331));
      else if (s.kind === 'meadow') biomeFlatGeos.push(prepWorldUv(g, 16.0, 0x6b9349));
      else if (s.kind === 'gravel') biomeFlatGeos.push(prepWorldUv(g, 10.0, 0x99958c));
      else if (s.kind === 'dirt') biomeFlatGeos.push(prepWorldUv(g, 10.0, 0x7a654a));
      else if (s.kind === 'gorge') biomeFlatGeos.push(prepWorldUv(g, 14.0, 0x2d6d82));
      else if (s.kind === 'mountain') {
        if (opts.skipFlatMountains) g.dispose();
        else biomeFlatGeos.push(prepWorldUv(g, 18.0, 0x526158));
      }
      else g.dispose();
    }
    const addMergedPbrSurf = (geos: THREE.BufferGeometry[], maps: PbrTextureSet, bumpScale: number, name?: string, gain = 1) => {
      if (geos.length === 0) return;
      const m = new THREE.Mesh(
        mergeGeometries(geos, false)!,
        new THREE.MeshStandardNodeMaterial({
          color: new THREE.Color().setScalar(gain),
          vertexColors: true,
          map: maps.map,
          roughnessMap: maps.roughnessMap,
          bumpMap: maps.bumpMap,
          bumpScale,
          roughness: 1.0,
          metalness: 0.04,
        }),
      );
      if (name) m.name = name;
      m.receiveShadow = true;
      this.group.add(m);
      geos.forEach((g) => g.dispose());
    };
    addMergedPbrSurf(parkGeos, grassMaps, 0.08);
    addMergedPbrSurf(plazaGeos, sidewalkMaps, 0.045);
    addMergedPbrSurf(carparkGeos, asphaltMaps, 0.05, undefined, opts.asphaltGain ?? 1);
    addMergedPbrSurf(landGeos, grassMaps, 0.07, 'biome-land-surface');
    // 6.8.0: sand is sand (it was stamped with the sidewalk's concrete tiles): its tint, no paving texture.
    if (sandGeos.length > 0) {
      const sm = new THREE.Mesh(mergeGeometries(sandGeos, false)!, new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 1.0, metalness: 0 }));
      sm.name = 'biome-sand-surface';
      sm.receiveShadow = true;
      this.group.add(sm);
      sandGeos.forEach((g) => g.dispose());
    }
    addMergedPbrSurf(biomeFlatGeos, grassMaps, 0.06, 'biome-detail-surfaces');

    yield 'the city: parks, squares, beaches';
    // 2b. Map Pads (driveways & shop carparks on rural/coastal maps), Wooden Piers & Moored Boats!
    if (!opts.skipPaving && map.pads && map.pads.length > 0) {
      const padGeos: THREE.BufferGeometry[] = [];
      const driveGeos: THREE.BufferGeometry[] = [];
      const bayLineGeos: THREE.BufferGeometry[] = [];
      for (const pad of map.pads) {
        const pg = new THREE.PlaneGeometry(pad.w, pad.d);
        pg.rotateX(-Math.PI / 2);
        pg.rotateY(pad.rot || 0);
        // 6.8.0: just over the ground (they floated 3 cm over the grass), and as Curbside paves them: a car park with
        // bays is asphalt, a driveway pale concrete (`islandPaving.ts`: srgb(0.7, 0.69, 0.65)).
        pg.translate(pad.x, 0.024, pad.z);
        if (pad.bays) padGeos.push(prepWorldUv(pg, 10.0, 0xf2f2f2));
        else driveGeos.push(prepWorldUv(pg, 10.0, 0xb3b0a6));
        if (pad.bays && pad.w >= 6) {
          const count = Math.max(2, Math.floor(pad.w / 3.4));
          for (let b = 1; b < count; b++) {
            const ox = -pad.w * 0.5 + (b / count) * pad.w;
            const lg = new THREE.PlaneGeometry(0.14, Math.min(4.8, pad.d * 0.65));
            lg.rotateX(-Math.PI / 2);
            lg.translate(ox, 0, 0);
            lg.rotateY(pad.rot || 0);
            lg.translate(pad.x, 0.03, pad.z);
            bayLineGeos.push(prepColored(lg, 0xe2e8f0));
          }
        }
      }
      addMergedPbrSurf(padGeos, asphaltMaps, 0.04, 'map-pads', opts.asphaltGain ?? 1);
      if (driveGeos.length > 0) {
        const dm = new THREE.Mesh(mergeGeometries(driveGeos, false)!, new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 1.0, metalness: 0 }));
        dm.name = 'map-driveways';
        dm.receiveShadow = true;
        this.group.add(dm);
        driveGeos.forEach((g) => g.dispose());
      }
      if (bayLineGeos.length > 0) {
        const bm = new THREE.Mesh(
          mergeGeometries(bayLineGeos, false)!,
          new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.72 }),
        );
        bm.receiveShadow = true;
        this.group.add(bm);
        bayLineGeos.forEach((g) => g.dispose());
      }
    }

    if (!opts.skipWaterfront && ((map.piers && map.piers.length > 0) || (map.slips && map.slips.length > 0))) {
      const woodGeos: THREE.BufferGeometry[] = [];
      const lampGeos: THREE.BufferGeometry[] = [];
      for (const p of map.piers ?? []) {
        const sin = Math.sin(p.rot), cos = Math.cos(p.rot);
        const mx = p.x + sin * (p.length * 0.5);
        const mz = p.z + cos * (p.length * 0.5);
        const deck = new THREE.BoxGeometry(p.width, 0.3, p.length + 1);
        deck.rotateY(p.rot);
        deck.translate(mx, 0.45, mz);
        woodGeos.push(prepColored(deck, 0x9a7656));
        const steps = Math.max(2, Math.floor(p.length / 4.0));
        for (let s = 1; s <= steps; s++) {
          const dist = (s / steps) * p.length;
          for (const side of [-1, 1]) {
            const px = p.x + sin * dist + cos * side * (p.width * 0.5 - 0.1);
            const pz = p.z + cos * dist - sin * side * (p.width * 0.5 - 0.1);
            const post = new THREE.BoxGeometry(0.28, 1.7, 0.28);
            post.translate(px, 0.25, pz);
            woodGeos.push(prepColored(post, 0x6e5440));
          }
        }
        if (p.lamp) {
          const lx = p.x + sin * (p.length - 1.0);
          const lz = p.z + cos * (p.length - 1.0);
          const pole = new THREE.CylinderGeometry(0.06, 0.08, 2.8, 6);
          pole.translate(lx, 1.85, lz);
          woodGeos.push(prepColored(pole, 0x334155));
          const bulb = new THREE.SphereGeometry(0.24, 8, 6);
          bulb.translate(lx, 3.3, lz);
          lampGeos.push(prepColored(bulb, 0x5eead4));
        }
      }
      // 6 marina boat slips (`lowkey.json` `slips`): finger deck + corner pilings batched into the same wood mesh (0 extra draws!)
      for (const sl of map.slips ?? []) {
        const sin = Math.sin(sl.rot), cos = Math.cos(sl.rot);
        const slipW = sl.width || 4.0;
        const slipL = sl.length || 12.0;
        const fingerW = 1.1;
        // Sidewalk finger walk along one edge of the open boat slip + 4 mooring pilings
        for (const side of [-1, 1]) {
          const ox = cos * side * (slipW * 0.5 + fingerW * 0.45);
          const oz = -sin * side * (slipW * 0.5 + fingerW * 0.45);
          const pFront = new THREE.BoxGeometry(0.26, 1.65, 0.26);
          pFront.translate(sl.x + ox + sin * (slipL * 0.45), 0.28, sl.z + oz + cos * (slipL * 0.45));
          woodGeos.push(prepColored(pFront, 0x6e5440));
          const pBack = new THREE.BoxGeometry(0.26, 1.65, 0.26);
          pBack.translate(sl.x + ox - sin * (slipL * 0.45), 0.28, sl.z + oz - cos * (slipL * 0.45));
          woodGeos.push(prepColored(pBack, 0x6e5440));
        }
        const finger = new THREE.BoxGeometry(fingerW, 0.26, slipL);
        finger.rotateY(sl.rot);
        finger.translate(sl.x + cos * (slipW * 0.5 + fingerW * 0.5), 0.42, sl.z - sin * (slipW * 0.5 + fingerW * 0.5));
        woodGeos.push(prepColored(finger, 0x9a7656));
      }
      if (woodGeos.length > 0) {
        const pm = new THREE.Mesh(
          mergeGeometries(woodGeos, false)!,
          new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 }),
        );
        pm.castShadow = true;
        pm.receiveShadow = true;
        this.group.add(pm);
        woodGeos.forEach((g) => g.dispose());
      }
      if (lampGeos.length > 0) {
        const lm = new THREE.Mesh(
          mergeGeometries(lampGeos, false)!,
          new THREE.MeshBasicNodeMaterial({ color: 0x5eead4 }),
        );
        this.group.add(lm);
        lampGeos.forEach((g) => g.dispose());
      }
    }

    if (!opts.skipWaterfront && map.boats && map.boats.length > 0) {
      const boatGeos: THREE.BufferGeometry[] = [];
      const stripes = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x06b6d4, 0x8b5cf6];
      for (const b of map.boats) {
        const hull = new THREE.BoxGeometry(b.length * 0.34, 0.72, b.length);
        hull.rotateY(b.rot);
        hull.translate(b.x, 0.08, b.z);
        boatGeos.push(prepColored(hull, 0xf8fafc));
        const stripe = new THREE.BoxGeometry(b.length * 0.35, 0.22, b.length * 0.88);
        stripe.rotateY(b.rot);
        stripe.translate(b.x, 0.24, b.z);
        boatGeos.push(prepColored(stripe, stripes[(b.paint ?? 0) % stripes.length]));
        const cabin = new THREE.BoxGeometry(b.length * 0.26, 0.65, b.length * 0.36);
        cabin.rotateY(b.rot);
        cabin.translate(b.x, 0.68, b.z);
        boatGeos.push(prepColored(cabin, 0xe2e8f0));
      }
      const bm = new THREE.Mesh(
        mergeGeometries(boatGeos, false)!,
        new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.38, metalness: 0.15 }),
      );
      bm.castShadow = true;
      bm.receiveShadow = true;
      this.group.add(bm);
      boatGeos.forEach((g) => g.dispose());
    }

    yield 'the city: piers, boats';
    // 3. Exact Road Segments (curved Catmull-Rom when `edge.via` is present on Low Key / Northridge; 2-tri quads on City)
    const roadGeos: THREE.BufferGeometry[] = [];
    const yellowGeos: THREE.BufferGeometry[] = [];
    const whiteGeos: THREE.BufferGeometry[] = [];
    const rawEdgeVia = new Map<string, readonly Pt2[]>();
    for (const re of map.roads.edges as ReadonlyArray<NetworkEdgeInput & { via?: readonly Pt2[] }>) {
      if (re.via && re.via.length > 0) {
        rawEdgeVia.set(`${re.a}|${re.b}`, re.via);
        rawEdgeVia.set(`${re.b}|${re.a}`, [...re.via].reverse());
      }
    }
    const sampleRoadCurve = (pts: readonly { x: number; z: number }[], step = 6): number[] => {
      const ext = [
        { x: 2 * pts[0].x - pts[1].x, z: 2 * pts[0].z - pts[1].z },
        ...pts,
        { x: 2 * pts[pts.length - 1].x - pts[pts.length - 2].x, z: 2 * pts[pts.length - 1].z - pts[pts.length - 2].z },
      ];
      const out: number[] = [];
      const cr = (p0: { x: number; z: number }, p1: { x: number; z: number }, p2: { x: number; z: number }, p3: { x: number; z: number }, t: number) => {
        const d = (u: { x: number; z: number }, v: { x: number; z: number }) => Math.max(1e-4, Math.sqrt(Math.hypot(v.x - u.x, v.z - u.z)));
        const t0 = 0, t1 = d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
        const u = t1 + (t2 - t1) * t;
        const lp = (a: { x: number; z: number }, b: { x: number; z: number }, ta: number, tb: number) => {
          const w = (u - ta) / (tb - ta);
          return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
        };
        const a1 = lp(p0, p1, t0, t1), a2 = lp(p1, p2, t1, t2), a3 = lp(p2, p3, t2, t3);
        const b1 = lp(a1, a2, t0, t2), b2 = lp(a2, a3, t1, t3);
        return lp(b1, b2, t1, t2);
      };
      for (let i = 1; i < ext.length - 2; i++) {
        const len = Math.hypot(ext[i + 1].x - ext[i].x, ext[i + 1].z - ext[i].z);
        const segs = Math.max(2, Math.ceil(len / step));
        for (let s = 0; s < segs; s++) {
          const p = cr(ext[i - 1], ext[i], ext[i + 1], ext[i + 2], s / segs);
          out.push(p.x, p.z);
        }
      }
      out.push(pts[pts.length - 1].x, pts[pts.length - 1].z);
      return out;
    };
    const buildRibbon = (pts: number[], halfW: number, y: number): THREE.BufferGeometry => {
      const nPts = pts.length / 2;
      const pos = new Float32Array(nPts * 2 * 3);
      const nrm = new Float32Array(nPts * 2 * 3);
      const uvA = new Float32Array(nPts * 2 * 2);
      const idx: number[] = [];
      for (let i = 0; i < nPts; i++) {
        const x = pts[i * 2], z = pts[i * 2 + 1];
        const i0 = Math.max(0, i - 1), i1 = Math.min(nPts - 1, i + 1);
        let tx = pts[i1 * 2] - pts[i0 * 2], tz = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
        const inv = 1 / Math.max(1e-5, Math.hypot(tx, tz));
        tx *= inv; tz *= inv;
        const rx = -tz, rz = tx;
        const lx = x - rx * halfW, lz = z - rz * halfW;
        const gx = x + rx * halfW, gz = z + rz * halfW;
        const vi = i * 2;
        pos[vi * 3] = lx; pos[vi * 3 + 1] = y; pos[vi * 3 + 2] = lz;
        pos[(vi + 1) * 3] = gx; pos[(vi + 1) * 3 + 1] = y; pos[(vi + 1) * 3 + 2] = gz;
        nrm[vi * 3 + 1] = 1; nrm[(vi + 1) * 3 + 1] = 1;
        uvA[vi * 2] = lx / 11; uvA[vi * 2 + 1] = lz / 11;
        uvA[(vi + 1) * 2] = gx / 11; uvA[(vi + 1) * 2 + 1] = gz / 11;
      }
      for (let i = 0; i < nPts - 1; i++) {
        const k = i * 2;
        idx.push(k, k + 2, k + 3, k, k + 3, k + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uvA, 2));
      g.setIndex(idx);
      return g;
    };

    let laid = 0;
    for (const e of opts.skipPaving ? [] : [...this.graph.edges, ...this.graph.shut]) {
      if (++laid % 60 === 0) yield 'the city: roads';
      if (e.from > e.to) continue; // draw undirected segment once
      const a = this.graph.nodes[e.from];
      const b = this.graph.nodes[e.to];
      const via = rawEdgeVia.get(`${a.id}|${b.id}`);
      if (via && via.length > 0) {
        const curve = sampleRoadCurve([a, ...via.map(([x, z]) => ({ x, z })), b], 6);
        roadGeos.push(prepWorldUv(buildRibbon(curve, e.roadWidth * 0.5, 0.04), 11.0, 0xffffff));
        yellowGeos.push(prepWorldUv(buildRibbon(curve, 0.11, 0.054), 2.8, 0xd8a228));
        continue;
      }
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const ang = Math.atan2(e.dx, e.dz);

      // Flat 2-tri PlaneGeometry quads instead of 12-tri BoxGeometry (-44k triangles across city!)
      const rg = new THREE.PlaneGeometry(e.roadWidth, e.length);
      rg.rotateX(-Math.PI / 2);
      rg.rotateY(ang);
      rg.translate(mx, 0.04, mz);
      roadGeos.push(prepWorldUv(rg, 11.0, 0xffffff));

      // Realistic dashed yellow centerlines & edge lane dividers (world-UV weathered road paint!)
      const dashLen = Math.max(2, e.length - e.roadWidth - 3.0);
      const yg = new THREE.PlaneGeometry(0.22, dashLen);
      yg.rotateX(-Math.PI / 2);
      yg.rotateY(ang);
      yg.translate(mx, 0.054, mz);
      yellowGeos.push(prepWorldUv(yg, 2.8, 0xd8a228));
    }
    for (const n of opts.skipPaving ? [] : this.graph.nodes) {
      if (++laid % 60 === 0) yield 'the city: roads';
      // Not where the graph itself cut a road (its bends, and the spot before a barrier).
      if (n.shape || n.id >= map.roads.nodes.length) continue;
      const pad = new THREE.PlaneGeometry(16.4, 16.4);
      pad.rotateX(-Math.PI / 2);
      pad.translate(n.x, 0.042, n.z);
      roadGeos.push(prepWorldUv(pad, 11.0, 0xffffff));
      if (n.hasSignal) {
        for (const s of [-1, 1]) {
          for (let bar = -4.5; bar <= 4.5; bar += 2.2) {
            const g1 = new THREE.PlaneGeometry(2.0, 0.58);
            g1.rotateX(-Math.PI / 2);
            g1.translate(n.x + s * 9.5, 0.056, n.z + bar);
            whiteGeos.push(prepWorldUv(g1, 2.4, 0xc4ccd8));
            const g2 = new THREE.PlaneGeometry(0.58, 2.0);
            g2.rotateX(-Math.PI / 2);
            g2.translate(n.x + bar, 0.056, n.z + s * 9.5);
            whiteGeos.push(prepWorldUv(g2, 2.4, 0xc4ccd8));
          }
        }
      }
    }

    const roadMat = new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: asphaltMaps.map,
      roughnessMap: asphaltMaps.roughnessMap,
      bumpMap: asphaltMaps.bumpMap,
      bumpScale: 0.055,
      roughness: 1.0,
      metalness: 0.08,
    });
    roadMat.color.setScalar(opts.asphaltGain ?? 1);
    addWetAsphalt(roadMat, this.shading, MAP_ROAD_WET);
    yield 'the city: roads';
    if (roadGeos.length > 0) {
      const rm = new THREE.Mesh(mergeGeometries(roadGeos, false)!, roadMat);
      rm.receiveShadow = true;
      this.group.add(rm);
      roadGeos.forEach((g) => g.dispose());
    }
    const paintMat = new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: roadPaintMaps.map,
      roughnessMap: roadPaintMaps.roughnessMap,
      bumpMap: roadPaintMaps.bumpMap,
      bumpScale: 0.035,
      roughness: 1.0,
      metalness: 0.04,
    });
    if (yellowGeos.length > 0) {
      const ym = new THREE.Mesh(mergeGeometries(yellowGeos, false)!, paintMat);
      ym.name = 'city-yellow-lines';
      ym.receiveShadow = true;
      this.group.add(ym);
      yellowGeos.forEach((g) => g.dispose());
    }
    if (whiteGeos.length > 0) {
      const wm = new THREE.Mesh(mergeGeometries(whiteGeos, false)!, paintMat);
      wm.name = 'city-crosswalks';
      wm.receiveShadow = true;
      this.group.add(wm);
      whiteGeos.forEach((g) => g.dispose());
    }

    yield 'the city: road lines';
    // 4. All Real Buildings (City Glass/Brick/Cladding + unstyled Pastel Cottages & Lighthouse!)
    const bldgGeos: THREE.BufferGeometry[] = [];
    const glassBldgGeos: THREE.BufferGeometry[] = [];
    const brickBldgGeos: THREE.BufferGeometry[] = [];
    const cottageBldgGeos: THREE.BufferGeometry[] = [];
    const roofGeos: THREE.BufferGeometry[] = [];
    const neonItems: { mat: THREE.Matrix4; hex: number }[] = [];
    const awningItems: { mat: THREE.Matrix4; hex: number }[] = [];
    const upAxis = new THREE.Vector3(0, 1, 0);

    const prepacked = opts.prepackedLots && opts.prepackedLots.flags.length === map.lots.length ? opts.prepackedLots : null;
    for (let i = 0; i < map.lots.length; i++) {
      if (!prepacked && i % 24 === 23) yield 'the city: buildings';
      const lot = map.lots[i];
      const isCottageLot = !lot.style;
      const pal = lot.style ? (styles[lot.style] ?? styles.downtown) : styles.residential;
      const wallHex = opts.lotWallColour?.(lot, i) ?? (prepacked
        ? prepacked.wallHex[i]
        : (lot.kind === 'police'
          ? 0x2b4c7e
          : lot.kind === 'fire'
            ? 0xa82424
            : lot.kind === 'hospital'
              ? 0xeef2f6
              : lot.kind === 'lighthouse'
                ? 0xfafaf9
                : lot.wall !== undefined
                  ? lotWallPalette[Math.abs(lot.wall) % lotWallPalette.length]
                  : pal.walls[Math.floor((lot.seed || 0) * pal.walls.length) % pal.walls.length]));

      const h = prepacked ? prepacked.numbers[i * 9 + 5] : getMapLotHeight(lot);
      let bg: THREE.BufferGeometry;
      const awnings: AwningSpan[] = [];
      if (prepacked ? (prepacked.flags[i] & 1) === 0 : lot.kind !== 'lighthouse') {
        const hx = prepacked
          ? prepacked.numbers[i * 9 + 6]
          : (lot.w * Math.abs(Math.cos(lot.rot || 0)) + lot.d * Math.abs(Math.sin(lot.rot || 0))) / 2;
        const hz = prepacked
          ? prepacked.numbers[i * 9 + 7]
          : (lot.w * Math.abs(Math.sin(lot.rot || 0)) + lot.d * Math.abs(Math.cos(lot.rot || 0))) / 2;
        const district: BreachDistrict = prepacked
          ? BREACH_DISTRICTS[prepacked.districtIdx[i]]
          : ((BREACH_DISTRICTS as readonly string[]).includes(lot.style ?? '') ? (lot.style as BreachDistrict) : 'residential');
        this.breachBuildings.push({ minX: lot.x - hx, minZ: lot.z - hz, maxX: lot.x + hx, maxZ: lot.z + hz, height: h, district, wall: wallHex });
        this.breachAwnings.push(awnings);
      }
      if (opts.skipLotBuildings) {
        // Still register exact building collider in CollisionWorld when custom cottage/building meshes draw the lot
        if (collisionWorld) {
          const isBldg = prepacked ? (prepacked.flags[i] & 2) !== 0 : (lot.kind === 'building' || lot.kind === 'house' || lot.kind === 'shop');
          const tag = isBldg ? 'building' : lot.kind;
          const oriented = prepacked ? prepacked.numbers[i * 9 + 8] > 0.5 : Boolean(lot.rot && Math.abs(lot.rot) > 1e-4);
          if (oriented) {
            collisionWorld.addOrientedBox(lot.id, lot.x, lot.z, lot.w, lot.d, lot.rot || 0, tag, h);
          } else {
            collisionWorld.addBoxCenter(lot.id, lot.x, lot.z, lot.w, lot.d, tag, h);
          }
        }
        continue;
      }
      if (lot.kind === 'lighthouse') {
        // Tapered white-and-red coastal lighthouse cylinder!
        bg = new THREE.CylinderGeometry(lot.w * 0.32, lot.w * 0.48, h, 12);
        bg.translate(lot.x, h * 0.5, lot.z);
        cottageBldgGeos.push(prepColored(bg, 0xfafaf9));
        // Red lantern cupola cap
        const cap = new THREE.CylinderGeometry(lot.w * 0.36, lot.w * 0.38, 2.4, 12);
        cap.translate(lot.x, h + 1.2, lot.z);
        roofGeos.push(prepWorldUv(cap, 4.0, 0xc8322c));
      } else {
        bg = new THREE.BoxGeometry(lot.w, h, lot.d);
        const uv = bg.attributes.uv as THREE.BufferAttribute;
        const nrm = bg.attributes.normal as THREE.BufferAttribute;
        for (let v = 0; v < uv.count; v++) {
          if (Math.abs(nrm.getY(v)) > 0.5) {
            uv.setXY(v, 0.015, 0.015);
          } else if (isCottageLot) {
            // 1 window bay every 3.8m horizontally, 1 floor every 3.6m vertically
            const sideSpan = Math.abs(nrm.getX(v)) > 0.5 ? lot.d : lot.w;
            uv.setXY(v, uv.getX(v) * (sideSpan / 3.8), uv.getY(v) * Math.max(1, h / 3.6));
          } else {
            const sideSpan = Math.abs(nrm.getX(v)) > 0.5 ? lot.d : lot.w;
            uv.setXY(v, uv.getX(v) * (sideSpan / 26.0), uv.getY(v) * (h / 24.0));
          }
        }
        if (lot.rot) bg.rotateY(lot.rot);
        bg.translate(lot.x, h * 0.5, lot.z);
        const coloredBldg = prepColored(bg, wallHex);
        if (isCottageLot) cottageBldgGeos.push(coloredBldg);
        else if (lot.kind === 'building' && lot.style === 'downtown') glassBldgGeos.push(coloredBldg);
        else if (lot.kind === 'building' && lot.style === 'oldtown') brickBldgGeos.push(coloredBldg);
        else bldgGeos.push(coloredBldg);
      }

      // Architectural roof parapet cap only on flat-roofed urban city buildings (pitched roofs sit cleanly on cottages/oldtown!)
      const dress = isCottageLot || opts.styledLotDressing !== false;
      if (dress && !isCottageLot && lot.style !== 'oldtown' && lot.style !== 'residential') {
        const parapet = new THREE.BoxGeometry(lot.w + 0.34, 0.38, lot.d + 0.34);
        if (lot.rot) parapet.rotateY(lot.rot);
        parapet.translate(lot.x, h + 0.14, lot.z);
        roofGeos.push(prepWorldUv(parapet, 6.0, 0x626c7a));
      }

      // Exact rooftop mechanical box + district rooftop kits (old-town water tanks, AC units, helipad rims)
      if (!isCottageLot && lot.box && lot.box.length >= 5) {
        const [, , rw, rd, rh] = lot.box;
        const rbh = Math.max(0.9, rh * 1.15);
        const rg = new THREE.BoxGeometry(Math.min(lot.w * 0.65, rw), rbh, Math.min(lot.d * 0.65, rd));
        if (lot.rot) rg.rotateY(lot.rot);
        rg.translate(lot.x, h + rbh * 0.5, lot.z);
        roofGeos.push(prepWorldUv(rg, 4.0, 0x737f90));
      }
      if (lot.style === 'oldtown' && (i % 4 === 0) && lot.w > 8 && lot.d > 8) {
        const tank = new THREE.CylinderGeometry(1.15, 1.2, 2.2, 8);
        tank.translate(lot.x + lot.w * 0.22, h + 1.8, lot.z - lot.d * 0.2);
        roofGeos.push(prepWorldUv(tank, 3.0, 0x9c6e49));
      } else if (lot.style === 'downtown' && h > 16 && (i % 5 === 0)) {
        const pad = new THREE.CylinderGeometry(Math.min(lot.w, lot.d) * 0.34, Math.min(lot.w, lot.d) * 0.34, 0.16, 14);
        pad.translate(lot.x, h + 0.08, lot.z);
        roofGeos.push(prepWorldUv(pad, 5.0, 0x38bdf8));
      }

      // Street-facing Shopfront Awnings & Protruding Vertical Neon Signs!
      const q = new THREE.Quaternion().setFromAxisAngle(upAxis, lot.rot || 0);
      if (dress && (lot.kind === 'building' || lot.kind === 'shop' || lot.kind === 'motel') && lot.seed < pal.shopChance && lot.w > 7 && lot.d > 7) {
        const awHex = pal.awnings[i % pal.awnings.length];
        const sideSign = i % 2 === 0 ? 1 : -1;
        const awMat = new THREE.Matrix4().compose(
          new THREE.Vector3(lot.x, Math.min(2.8, h * 0.72), lot.z + sideSign * (lot.d * 0.5 + 0.65)),
          q,
          new THREE.Vector3(Math.min(lot.w * 0.72, 9.2), 0.36, 1.3),
        );
        awningItems.push({ mat: awMat, hex: awHex });
        if (!lot.rot) {
          const half = Math.min(lot.w * 0.72, 9.2) / 2;
          awnings.push({ side: sideSign > 0 ? 2 : 0, from: lot.x - half, to: lot.x + half });
        }

        // Saturated vertical street blade sign on styled (urban) lots
        if (!isCottageLot && lot.seed < pal.neonChance) {
          const signHex = NEON_TRIM_COLORS[(i * 3 + 1) % NEON_TRIM_COLORS.length];
          const signMat = new THREE.Matrix4().compose(
            new THREE.Vector3(lot.x + sideSign * (lot.w * 0.5 + 0.5), Math.min(h - 1.0, 4.4), lot.z + sideSign * (lot.d * 0.32)),
            q,
            new THREE.Vector3(0.82, 2.1, 0.18),
          );
          neonItems.push({ mat: signMat, hex: signHex });
        }
      }

      // Register exact building collider in CollisionWorld (exact OBB for rotated buildings!)
      if (collisionWorld) {
        const tag = lot.kind === 'building' || lot.kind === 'house' || lot.kind === 'shop' ? 'building' : lot.kind;
        if (lot.rot && Math.abs(lot.rot) > 1e-4) {
          collisionWorld.addOrientedBox(lot.id, lot.x, lot.z, lot.w, lot.d, lot.rot, tag, h);
        } else {
          collisionWorld.addBoxCenter(lot.id, lot.x, lot.z, lot.w, lot.d, tag, h);
        }
      }

      // District neon roofline trim ONLY on arts / downtown lots & civic landmarks (never on pitched cottages!)
      if (dress && ((!isCottageLot && (lot.style === 'arts' || lot.style === 'downtown') && lot.seed < pal.neonChance) || lot.kind === 'police' || lot.kind === 'fire' || lot.kind === 'hospital')) {
        const hex = lot.kind === 'police'
          ? 0x3b82f6
          : lot.kind === 'fire'
            ? 0xef4444
            : lot.kind === 'hospital'
              ? 0x38e8ff
              : NEON_TRIM_COLORS[i % NEON_TRIM_COLORS.length];
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(lot.x, h + 0.18, lot.z),
          q,
          new THREE.Vector3(lot.w + 0.18, 0.24, lot.d + 0.18),
        );
        neonItems.push({ mat: m, hex });
      }
    }
    made.buildingCount = map.lots.length;
    made.awningCount = awningItems.length;

    this.windowTex = facadeMaps.map;
    this.windowEmiTex = facadeMaps.emissiveMap!;
    const makeFacadeMat = (maps: PbrTextureSet, bumpScale: number, metalness: number, cacheKey: string, mist: number) => {
      const m = new THREE.MeshStandardNodeMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: maps.map,
        roughnessMap: maps.roughnessMap,
        bumpMap: maps.bumpMap,
        bumpScale,
        emissive: 0xffffff,
        emissiveMap: maps.emissiveMap,
        emissiveIntensity: MapCityBuilder.WINDOW_GLOW,
        roughness: 1.0,
        metalness,
      });
      m.name = cacheKey;
      addGroundAo(m);
      // v6.5.0 + Task 17 (1:1 original `cityMesh.ts`): living windows (8×8 large panes per tile), and dawn mist.
      addLivingWindows(m, 8);
      // v6.6.0 (1:1 original `BREACH_FRAGMENT_GLSL`): blast craters on the walls, between the windows and the mist.
      if (opts.breaches !== false) addBreaches(m);
      addMorningMist(m, mist);
      // v6.6.2: the window grid's glossy panes and bumps, finer than a pixel further off (and along the street at the
      // screen's edges), shimmered as white streaks: rougher there.
      fx(m).add(footprintSpecularAaFeature());
      this.bldgMats.push(m);
      return m;
    };

    // The mist's district weight: 1 in the old town (brick) and the residential streets (cottages), 0.2 elsewhere.
    // Task 17: matte-satin metalness & moderated bump prevent SSR high-frequency stipple on dark ground-floor windows at night.
    this.bldgMat = makeFacadeMat(facadeMaps, 0.06, 0.08, 'fe-city-bldg-pbr-ao', 0.2);
    const glassBldgMat = makeFacadeMat(glassFacadeMaps, 0.04, 0.16, 'fe-city-glass-pbr-ao', 0.2);
    const brickBldgMat = makeFacadeMat(brickFacadeMaps, 0.10, 0.04, 'fe-city-brick-pbr-ao', 1);

    const mountBuildings = (geos: THREE.BufferGeometry[], mat: THREE.MeshStandardNodeMaterial) => {
      if (geos.length === 0) return;
      const bm = new THREE.Mesh(mergeGeometries(geos, false)!, mat);
      bm.castShadow = true;
      bm.receiveShadow = true;
      this.group.add(bm);
      geos.forEach((g) => g.dispose());
    };
    mountBuildings(bldgGeos, this.bldgMat);
    mountBuildings(glassBldgGeos, glassBldgMat);
    mountBuildings(brickBldgGeos, brickBldgMat);
    yield 'the city: buildings';
    if (cottageBldgGeos.length > 0) {
      // Pastel Keys stucco / timber cottage walls with crisp sky-tinted framed residential windows!
      const cw = 64, ch = 64;
      const cData = new Uint8Array(cw * ch * 4);
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const i = (y * cw + x) * 4;
          const inWin = x >= 18 && x < 46 && y >= 18 && y < 48;
          const inFrame = x >= 15 && x < 49 && y >= 15 && y < 51 && !inWin;
          const inCross = inWin && (Math.abs(x - 32) <= 1 || Math.abs(y - 33) <= 1);
          const inBaseboard = y < 5;
          if (inCross || inFrame) {
            cData[i] = 246; cData[i + 1] = 244; cData[i + 2] = 238; cData[i + 3] = 255;
          } else if (inWin) {
            const grad = (y - 18) / 30;
            cData[i] = Math.round(92 + grad * 58);
            cData[i + 1] = Math.round(124 + grad * 64);
            cData[i + 2] = Math.round(156 + grad * 66);
            cData[i + 3] = 255;
          } else if (inBaseboard) {
            cData[i] = 196; cData[i + 1] = 192; cData[i + 2] = 186; cData[i + 3] = 255;
          } else {
            // Subtle sunlit stucco plaster grain so vertexColors tint cleanly
            const g = 242 + (((x * 13 + y * 29) & 7) - 3);
            cData[i] = g; cData[i + 1] = g; cData[i + 2] = g; cData[i + 3] = 255;
          }
        }
      }
      const cottageTex = new THREE.DataTexture(cData, cw, ch, THREE.RGBAFormat);
      cottageTex.wrapS = cottageTex.wrapT = THREE.RepeatWrapping;
      cottageTex.colorSpace = THREE.SRGBColorSpace;
      cottageTex.needsUpdate = true;
      this.extraTextures.push(cottageTex);

      const cottageMat = new THREE.MeshStandardNodeMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: cottageTex,
        roughness: 0.82,
        metalness: 0.05,
      });
      if (opts.breaches !== false) addBreaches(cottageMat);
      addMorningMist(cottageMat, 1);
      mountBuildings(cottageBldgGeos, cottageMat);
    }

    yield 'the city: buildings';
    if (roofGeos.length > 0) {
      const rfm = new THREE.Mesh(
        mergeGeometries(roofGeos, false)!,
        new THREE.MeshStandardNodeMaterial({
          color: 0xffffff,
          vertexColors: true,
          map: roofMaps.map,
          roughnessMap: roofMaps.roughnessMap,
          bumpMap: roofMaps.bumpMap,
          bumpScale: 0.08,
          roughness: 1.0,
          metalness: 0.18,
        }),
      );
      rfm.castShadow = true;
      rfm.receiveShadow = true;
      this.group.add(rfm);
      roofGeos.forEach((g) => g.dispose());
    }

    // Multiply emissive by per-instance color (`diffuseColor.rgb`) so neon signs glow in TRUE saturated pink/cyan/gold, never blinding white!
    this.neonMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.35, roughness: 0.25 });
    this.neonMat.name = 'fe-neon-instance-colored';
    addColourTintedEmissive(this.neonMat);
    addPowerCut(this.neonMat);
    yield 'the city: roofs';
    if (neonItems.length > 0) {
      const nm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.neonMat, neonItems.length);
      const col = new THREE.Color();
      neonItems.forEach((it, idx) => {
        nm.setMatrixAt(idx, it.mat);
        col.setHex(it.hex);
        nm.setColorAt(idx, col);
      });
      nm.instanceMatrix.needsUpdate = true;
      if (nm.instanceColor) nm.instanceColor.needsUpdate = true;
      this.group.add(nm);
    }

    // Shopfront awnings (woven striped canvas PBR — 1 InstancedMesh draw call across the entire 1024m city!)
    if (awningItems.length > 0) {
      const awMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardNodeMaterial({
          color: 0xffffff,
          map: awningMaps.map,
          roughnessMap: awningMaps.roughnessMap,
          bumpMap: awningMaps.bumpMap,
          bumpScale: 0.05,
          roughness: 1.0,
        }),
        awningItems.length,
      );
      const col = new THREE.Color();
      awningItems.forEach((it, idx) => {
        awMesh.setMatrixAt(idx, it.mat);
        col.setHex(it.hex);
        awMesh.setColorAt(idx, col);
      });
      awMesh.instanceMatrix.needsUpdate = true;
      if (awMesh.instanceColor) awMesh.instanceColor.needsUpdate = true;
      this.group.add(awMesh);
    }

    yield 'the city: neon, awnings';
    // 4b. 3D Civic Landmarks (Police HQ Beacon, Fire Station Arch, Hospital Cross + Parked Fleet Bays!)
    const civicVehGeos: THREE.BufferGeometry[] = [];
    const addParkedVehicle = (bay: MapPlaceBay, bodyHex: number, roofHex: number, len = 4.4, wid = 1.95, hgt = 1.15) => {
      const b = new THREE.BoxGeometry(wid, hgt * 0.62, len);
      b.rotateY(bay.heading);
      b.translate(bay.x, hgt * 0.35, bay.z);
      civicVehGeos.push(prepColored(b, bodyHex));
      const c = new THREE.BoxGeometry(wid * 0.84, hgt * 0.48, len * 0.52);
      c.rotateY(bay.heading);
      c.translate(bay.x, hgt * 0.88, bay.z);
      civicVehGeos.push(prepColored(c, roofHex));
    };
    let civicCount = 0;
    for (const b of map.places.police?.bays ?? []) {
      addParkedVehicle(b, 0x0f172a, 0xf2f2f2, 4.3, 1.94, 1.15);
      collisionWorld?.addOrientedBox(`civic-pol-${civicCount}`, b.x, b.z, 2.0, 4.4, b.heading, 'vehicle', 1.4);
      civicCount++;
    }
    for (const b of map.places.fire?.bays ?? []) {
      addParkedVehicle(b, 0xc3191c, 0xe2e8f0, 7.2, 2.35, 2.25);
      collisionWorld?.addOrientedBox(`civic-fire-${civicCount}`, b.x, b.z, 2.4, 7.2, b.heading, 'vehicle', 2.4);
      civicCount++;
    }
    for (const b of map.places.hospital?.bays ?? []) {
      addParkedVehicle(b, 0xf4f4f0, 0xef4444, 5.2, 2.15, 1.95);
      collisionWorld?.addOrientedBox(`civic-hosp-${civicCount}`, b.x, b.z, 2.2, 5.2, b.heading, 'vehicle', 2.1);
      civicCount++;
    }
    made.civicVehicleCount = civicCount;

    if (civicVehGeos.length > 0) {
      const vm = new THREE.Mesh(
        mergeGeometries(civicVehGeos, false)!,
        new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.32, metalness: 0.45 }),
      );
      vm.castShadow = true;
      vm.receiveShadow = true;
      this.group.add(vm);
      made.civicFleetFallbackMesh = vm;
      civicVehGeos.forEach((g) => g.dispose());
    } else {
      made.civicFleetFallbackMesh = null;
    }

    // Glowing civic beacons, flush on the roof of their building; over the place itself where the map has no such building.
    const beacon = (kind: 'police' | 'fire' | 'hospital', y: number, color: number, emissive: number, glow: number, bars: readonly (readonly [number, number])[]) => {
      const place = map.places[kind];
      if (!place) return;
      const lot = map.lots.filter((l) => l.kind === kind).sort((p, q) => Math.hypot(p.x - place.x, p.z - place.z) - Math.hypot(q.x - place.x, q.z - place.z))[0];
      const material = new THREE.MeshStandardNodeMaterial({ color, emissive, emissiveIntensity: glow });
      // Seat multi-bar beacons (e.g. hospital cross) so the tallest bar rests flush on the roof instead of floating in air.
      const mountY = Math.max(...bars.map(([, bh]) => bh)) * 0.5;
      for (const [w, h] of bars) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.6), material);
        if (lot) { mesh.position.set(lot.x, lot.h + mountY, lot.z); mesh.rotation.y = lot.rot; }
        else mesh.position.set(place.x, y, place.z);
        this.group.add(mesh);
      }
    };
    if (!opts.skipCivicBeacons) {
      beacon('police', 12.5, 0x3b82f6, 0x3b82f6, 5, [[8, 1.4]]);
      beacon('fire', 11, 0xef4444, 0xef4444, 5, [[9, 1.4]]);
      beacon('hospital', 14.5, 0xef4444, 0xff3b4e, 5.2, [[5.2, 1.5], [1.5, 5.2]]);
    }

    yield 'the city: civic landmarks';
    // 5. Traffic lights: the lit lens on each face of the box hung over a signalled junction, in the phase its traffic obeys.
    for (const n of this.graph.nodes) {
      if (!n.hasSignal || n.shape) continue;
      for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        this.signalHeads.push({ nodeId: n.id, dx: Math.abs(fx), dz: Math.abs(fz), x: n.x + fx * 0.27, z: n.z + fz * 0.27, light: 0 });
      }
    }
    if (this.signalHeads.length > 0) {
      const lens = new THREE.CylinderGeometry(0.16, 0.16, 0.08, 10);
      lens.rotateX(Math.PI / 2);
      const sm = new THREE.InstancedMesh(lens, new THREE.MeshBasicNodeMaterial({ color: 0xffffff }), this.signalHeads.length);
      sm.name = 'traffic-lights';
      this.signalMesh = sm;
      this.stepSignals(0);
      this.group.add(sm);
    }

    yield 'the city: traffic lights';
    // 6. All 7,788+ Placed Street Props, Streetlamps, Trees & Palms via PropInstancer!
    if (map.props && map.props.length > 0) {
      made.props = yield* PropInstancer.build(scene, map.props, collisionWorld, undefined, { knockable: opts.knockable, modelPaints: opts.propModelPaints, drawnElsewhere: opts.propsDrawnElsewhere });
    }

    yield 'the city: street furniture';
    // 7. 11 Exact Plaza Fountains + 13 Cycling Lawn Sprinklers (stone basins + shimmering animated water arcs!)
    this.fountains = map.fountains ?? [];
    this.sprinklers = (map.sprinklers ?? []).map((s, i) => ({
      x: s.x,
      z: s.z,
      heading: s.heading ?? 0,
      phase: (i * 19.3) % 75,
    }));
    made.fountainCount = this.fountains.length;
    made.sprinklerCount = this.sprinklers.length;

    if (this.fountains.length > 0) {
      const fGeos: THREE.BufferGeometry[] = [];
      const wGeos: THREE.BufferGeometry[] = [];
      this.fountains.forEach((f, idx) => {
        const rim = new THREE.CylinderGeometry(3.4, 3.6, 0.58, 16);
        rim.translate(f.x, 0.29, f.z);
        fGeos.push(prepWorldUv(rim, 3.2, 0xc8d0da));
        const col = new THREE.CylinderGeometry(0.55, 0.72, 1.55, 10);
        col.translate(f.x, 0.85, f.z);
        fGeos.push(prepWorldUv(col, 2.0, 0xd8dfe8));
        const pool = new THREE.CylinderGeometry(3.05, 3.05, 0.14, 16);
        pool.translate(f.x, 0.52, f.z);
        wGeos.push(prepWorldUv(pool, 3.0, 0x38bdf8));
        collisionWorld?.addCircle(`fountain-${idx}`, f.x, f.z, 3.55, 'prop', 1.6);
      });
      const fm = new THREE.Mesh(
        mergeGeometries(fGeos, false)!,
        new THREE.MeshStandardNodeMaterial({
          color: 0xffffff,
          vertexColors: true,
          map: sidewalkMaps.map,
          roughnessMap: sidewalkMaps.roughnessMap,
          bumpMap: sidewalkMaps.bumpMap,
          bumpScale: 0.05,
          roughness: 1.0,
        }),
      );
      fm.castShadow = true;
      fm.receiveShadow = true;
      const wm = new THREE.Mesh(mergeGeometries(wGeos, false)!, new THREE.MeshStandardNodeMaterial({ color: 0x38bdf8, roughness: 0.12, metalness: 0.2, emissive: 0x0ea5e9, emissiveIntensity: 0.45 }));
      this.group.add(fm, wm);
      fGeos.forEach((g) => g.dispose());
      wGeos.forEach((g) => g.dispose());
    }

    const totalSprayPts = this.fountains.length * 16 + this.sprinklers.length * 12;
    if (totalSprayPts > 0) {
      this.sprayPos = new Float32Array(totalSprayPts * 3);
      this.spraySprites = createPointSprites(this.sprayPos, {
        color: 0xdff6ff,
        map: getSoftGlowTexture(),
        size: 0.34,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      this.spraySprites.name = 'city-fountain-spray';
      this.group.add(this.spraySprites);
    }

    yield 'the city: fountains, sprinklers';
    // 8. Night Road Steam Vents (soft feathered cloud puffs rising from street vents — zero hard squares!)
    for (let i = 0; i < this.graph.edges.length; i += 8) {
      const e = this.graph.edges[i];
      if (e.from > e.to) continue;
      const a = this.graph.nodes[e.from];
      const b = this.graph.nodes[e.to];
      this.steamVents.push({ x: (a.x + b.x) * 0.5 + 3.2, z: (a.z + b.z) * 0.5 - 3.2 });
    }
    made.steamVentCount = this.steamVents.length;
    if (this.steamVents.length > 0) {
      this.steamPos = new Float32Array(this.steamVents.length * 6 * 3);
      this.steamSprites = createPointSprites(this.steamPos, {
        color: 0xcbe4ff,
        map: getSoftSmokeTexture(),
        size: 2.35,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });
      this.steamSprites.name = 'city-steam-vents';
      this.steamMat = this.steamSprites.material as THREE.PointsNodeMaterial;
      this.group.add(this.steamSprites);
    }

    // 9. 4 Sweeping Downtown Tower Searchlight Beams!
    this.searchMat = new THREE.MeshBasicNodeMaterial({
      color: 0x7fd8ff,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dtTowers = (opts.skipSearchlights ? [] : [...map.lots])
      .filter((l) => l.style === 'downtown')
      .sort((a, b) => b.h - a.h)
      .slice(0, 4);
    const beamGeo = new THREE.ConeGeometry(9.5, 130, 14, 1, true);
    beamGeo.translate(0, 65, 0);
    for (const tb of dtTowers) {
      const beam = new THREE.Mesh(beamGeo, this.searchMat);
      beam.position.set(tb.x, tb.h * 2.1 + 1.0, tb.z);
      this.searchlights.push(beam);
      this.group.add(beam);
    }

    scene.add(this.group);
    this.update(0, 0.35, 0.8);
  }

  getDistrictAt(x: number, z: number): { id: DistrictId; name: string; accentHex: number } {
    const a = this.areaMap.lookup(x, z);
    return { id: a.style, name: a.name, accentHex: a.accentHex };
  }

  /**
   * Tune distant scenery visibility (`hideSkyline`: the skyline ring and the bay skirt, both hundreds of metres out,
   * always inside their own huge bounding spheres) & GLB prop distance culling / shadow casting for 60 fps mobile!
   */
  updatePerformance(cx: number, cz: number, propRadius: number, propShadows: boolean, hideSkyline: boolean): void {
    const skyRing = this.group.getObjectByName('city-skyline-ring');
    if (skyRing) skyRing.visible = !hideSkyline;
    const bayRing = this.group.getObjectByName('city-bay-ring');
    if (bayRing) bayRing.visible = !hideSkyline;
    this.props?.setCastShadows(propShadows);
    this.props?.updateCulling(cx, cz, propRadius);
  }

  update(simTime: number, wetness: number, night: number): void {
    this.shading.time.value = simTime;
    this.shading.wetness.value = wetness;
    this.shading.night.value = night;
    this.neonMat.emissiveIntensity = 0.72 + night * 1.65;
    this.props?.update(night);

    // Animate 11 Fountains & 13 Cycling Lawn Sprinklers
    if (this.sprayPos && this.spraySprites) {
      let ptr = 0;
      for (let i = 0; i < this.fountains.length; i++) {
        const f = this.fountains[i];
        for (let k = 0; k < 16; k++) {
          const p = (simTime * 0.95 + k / 16 + i * 0.13) % 1;
          const ang = (k / 16) * Math.PI * 2 + simTime * 0.4;
          const r = p * 2.3;
          this.sprayPos[ptr++] = f.x + Math.cos(ang) * r;
          this.sprayPos[ptr++] = 1.55 + Math.sin(p * Math.PI) * 2.1 - p * 1.05;
          this.sprayPos[ptr++] = f.z + Math.sin(ang) * r;
        }
      }
      for (let i = 0; i < this.sprinklers.length; i++) {
        const sp = this.sprinklers[i];
        const cyc = (simTime + sp.phase) % 75;
        const on = cyc < 45;
        const sweep = sp.heading + Math.sin(simTime * 1.1 + i) * 0.85;
        for (let k = 0; k < 12; k++) {
          if (!on) {
            this.sprayPos[ptr++] = sp.x;
            this.sprayPos[ptr++] = -20;
            this.sprayPos[ptr++] = sp.z;
          } else {
            const p = (simTime * 1.4 + k / 12) % 1;
            this.sprayPos[ptr++] = sp.x + Math.cos(sweep) * p * 5.2;
            this.sprayPos[ptr++] = 0.15 + Math.sin(p * Math.PI) * 1.45;
            this.sprayPos[ptr++] = sp.z + Math.sin(sweep) * p * 5.2;
          }
        }
      }
      markPointSpritesDirty(this.spraySprites);
    }

    // Animate Night Road Steam Vents (skip CPU loop + VBO upload in bright daylight!)
    if (this.steamMat) this.steamMat.opacity = 0.04 + night * 0.24;
    // In daylight the puffs are frozen and ~4 % opaque: skip their draw altogether.
    if (this.steamSprites) this.steamSprites.visible = night > 0.08;
    if (this.steamPos && this.steamSprites && night > 0.08) {
      let ptr = 0;
      for (let i = 0; i < this.steamVents.length; i++) {
        const v = this.steamVents[i];
        for (let k = 0; k < 6; k++) {
          const p = (simTime * 0.34 + k / 6 + i * 0.17) % 1;
          this.steamPos[ptr++] = v.x + Math.sin(simTime + k + i) * 0.55 * p + p * 1.2;
          this.steamPos[ptr++] = 0.12 + p * 4.2;
          this.steamPos[ptr++] = v.z + Math.cos(simTime * 0.8 + k) * 0.55 * p;
        }
      }
      markPointSpritesDirty(this.steamSprites);
    }

    // Animate 4 Downtown Tower Searchlights
    this.searchMat.opacity = 0.14 * night;
    for (let i = 0; i < this.searchlights.length; i++) {
      const b = this.searchlights[i];
      b.visible = night > 0.15;
      if (b.visible) {
        b.rotation.set(Math.sin(simTime * (0.36 + i * 0.09) + i * 2) * 0.48, simTime * 0.26 + i, Math.cos(simTime * (0.31 + i * 0.08) + i) * 0.42);
      }
    }

    // Dirty-throttle traffic signal color uploads to ~4 Hz instead of 60 Hz!
    const sigBucket = Math.floor(simTime * 4);
    if (this.signalMesh && sigBucket !== this.lastSignalBucket) {
      this.lastSignalBucket = sigBucket;
      this.stepSignals(simTime);
    }
  }

  private stepSignals(simTime: number): void {
    const mesh = this.signalMesh;
    if (!mesh) return;
    let changed = false;
    for (let i = 0; i < this.signalHeads.length; i++) {
      const s = this.signalHeads[i];
      const st = this.graph.getSignalState(s.nodeId, s.dx, s.dz, simTime);
      const light = !hasPower(s.x, s.z) ? 0 : st === 'green' ? 3 : st === 'yellow' ? 2 : 1;
      if (light === s.light) continue;
      s.light = light;
      changed = true;
      if (light === 0) {
        // No power: no lens is lit.
        mesh.setMatrixAt(i, this.signalAt.makeScale(0, 0, 0));
        continue;
      }
      this.signalAt.makeRotationY(s.dx ? Math.PI / 2 : 0).setPosition(s.x, SIGNAL_LENS_Y[light - 1], s.z);
      mesh.setMatrixAt(i, this.signalAt);
      const c = SIGNAL_LENS[light - 1];
      mesh.setColorAt(i, this.sigCol.setRGB(c[0], c[1], c[2]));
    }
    if (!changed) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** The glow round each traffic light within `reach` m of (`x`, `z`), into the shared glow batch. */
  signalGlows(glows: GlowSprites, x: number, z: number, reach: number, night: number): void {
    const k = 0.35 + 0.4 * night;
    for (const s of this.signalHeads) {
      if (s.light === 0 || Math.abs(s.x - x) > reach || Math.abs(s.z - z) > reach) continue;
      // Only the faces turned to the eye.
      const node = this.graph.nodes[s.nodeId];
      if ((s.x - node.x) * (x - s.x) + (s.z - node.z) * (z - s.z) <= 0) continue;
      const c = SIGNAL_LENS[s.light - 1];
      const size = 1.3 * (1 - 0.45 * glows.nearness(s.x, 5.95, s.z));
      glows.addFacing(s.x, SIGNAL_LENS_Y[s.light - 1], s.z, 0, size, size, c[0] * k, c[1] * k, c[2] * k, GLOW.disc, 'both');
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.props?.dispose();
    for (const t of this.extraTextures) t.dispose();
    this.group.traverse((o) => {
      if ((o as THREE.Sprite).isSprite) {
        ((o as THREE.Sprite).material as THREE.Material).dispose();
      } else if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
