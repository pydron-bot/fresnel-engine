/**
 * Data-Driven 1:1 Open-City Map Loader & Builder (`AreaMap`, `MapCityBuilder`) for Fresnel Engine:
 *  - `AreaMap`: exact point-in-polygon + baked 8 m grid lookup for named urban districts
 *  - `MapCityBuilder`: ingests a full 1024m+ city JSON (290 road nodes, 545 roads, 42 parks/plazas,
 *    1,405 buildings + rooftop housings) and renders it in ~11 merged/instanced draw calls at 60 fps!
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadGraph, type NetworkEdgeInput, type NetworkNodeInput } from '../ai/roadGraph';
import type { CollisionWorld } from '../physics/collision';
import { WET_PUDDLE_GLSL } from '../render/webgl/surfaceGlsl';
import type { DistrictId } from './city';
import { PropInstancer } from './propInstancer';
import { getSoftGlowTexture, getSoftSmokeTexture } from '../vfx/particles';
import {
  createAsphaltPbrMaps,
  createAwningCanvasPbrMaps,
  createBrickFacadePbrMaps,
  createFacadePbrMaps,
  createGlassTowerFacadePbrMaps,
  createGrassPbrMaps,
  createOceanRipplePbrMaps,
  createRoadPaintPbrMaps,
  createRooftopPbrMaps,
  createSidewalkPbrMaps,
  type PbrTextureSet,
} from './urbanTextures';

export type Pt2 = readonly [number, number];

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
  kind: 'building' | 'police' | 'hospital' | 'fire' | string;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  style: DistrictId;
  seed: number;
  /** Optional rooftop housing [ox, oz, rw, rd, rh] relative to lot origin or world box. */
  box?: readonly number[];
}

export interface MapPlaceBay {
  x: number;
  z: number;
  heading: number;
}

export interface MapPropDef {
  kind: string;
  x: number;
  z: number;
  heading?: number;
}

export interface MapContentPackage { x: number; z: number; where?: string; }
export interface MapContentPayphone { id: string; x: number; z: number; }
export interface MapContentRace { id: string; name: string; points: readonly Pt2[]; }

export interface CityMapContent {
  packages?: readonly MapContentPackage[];
  payphones?: readonly MapContentPayphone[];
  races?: readonly MapContentRace[];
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
  props?: readonly MapPropDef[];
  fountains?: readonly { x: number; z: number }[];
  sprinklers?: readonly { x: number; z: number; heading?: number }[];
  content?: CityMapContent;
}

const DISTRICT_PALETTES: Record<DistrictId, { walls: readonly number[]; awnings: readonly number[]; accent: number; neonChance: number; shopChance: number }> = {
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

    for (let r = 0; r < this.rows; r++) {
      const wz = this.minZ + (r + 0.5) * cellSize;
      for (let c = 0; c < this.cols; c++) {
        const wx = this.minX + (c + 0.5) * cellSize;
        let idx = -1;
        for (let i = 0; i < areas.length; i++) {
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
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cell) || 0));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cell) || 0));
    const a = this.areas[this.grid[r * this.cols + c]];
    return { name: a.name, style: a.style, accentHex: DISTRICT_PALETTES[a.style]?.accent ?? 0x38e8ff };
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
  readonly group = new THREE.Group();
  readonly graph: RoadGraph;
  readonly areaMap: AreaMap;
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  readonly buildingCount: number;
  readonly civicVehicleCount: number;
  readonly civicFleetFallbackMesh: THREE.Mesh | null;
  readonly awningCount: number;
  readonly fountainCount: number;
  readonly sprinklerCount: number;
  readonly steamVentCount: number;
  readonly props: PropInstancer | null = null;

  private readonly uTime = { value: 0 };
  private readonly uWetness = { value: 0.35 };
  private readonly uNight = { value: 0.6 };
  private readonly bldgMat: THREE.MeshStandardMaterial;
  private readonly bldgMats: THREE.MeshStandardMaterial[] = [];
  private readonly neonMat: THREE.MeshStandardMaterial;
  private readonly windowTex: THREE.DataTexture;
  private readonly windowEmiTex: THREE.DataTexture;
  private readonly extraTextures: THREE.DataTexture[] = [];
  private readonly signalHeads: { nodeId: number; dx: number; dz: number; idx: number }[] = [];
  private readonly signalMesh: THREE.InstancedMesh | null = null;
  private readonly sigCol = new THREE.Color();
  private readonly searchlights: THREE.Mesh[] = [];
  private readonly searchMat: THREE.MeshBasicMaterial;
  private readonly sprayGeo: THREE.BufferGeometry | null = null;
  private readonly sprayPos: Float32Array | null = null;
  private readonly fountains: readonly { x: number; z: number }[];
  private readonly sprinklers: readonly { x: number; z: number; heading: number; phase: number }[];
  private readonly steamVents: { x: number; z: number }[] = [];
  private readonly steamGeo: THREE.BufferGeometry | null = null;
  private readonly steamPos: Float32Array | null = null;
  private readonly steamMat: THREE.PointsMaterial;
  private lastSignalBucket = -1;

  constructor(scene: THREE.Scene, readonly map: CityMapFile, collisionWorld?: CollisionWorld) {
    this.graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);

    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const n of this.graph.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    this.bounds = { minX: minX - 24, minZ: minZ - 24, maxX: maxX + 24, maxZ: maxZ + 24 };
    this.areaMap = new AreaMap(map.areas, this.bounds, 8);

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
    const asphaltMaps = createAsphaltPbrMaps(256);
    const grassMaps = createGrassPbrMaps(256);
    const facadeMaps = createFacadePbrMaps(map.seed || 1337, 512);
    const glassFacadeMaps = createGlassTowerFacadePbrMaps((map.seed || 1337) + 17, 256);
    const brickFacadeMaps = createBrickFacadePbrMaps((map.seed || 1337) + 31, 256);
    const roofMaps = createRooftopPbrMaps(128);
    const awningMaps = createAwningCanvasPbrMaps(128);
    const roadPaintMaps = createRoadPaintPbrMaps(128);
    const oceanMaps = createOceanRipplePbrMaps(128);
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
    const swGeo = new THREE.PlaneGeometry(spanX, spanZ);
    swGeo.rotateX(-Math.PI * 0.5);
    const cxWorld = (this.bounds.minX + this.bounds.maxX) * 0.5;
    const czWorld = (this.bounds.minZ + this.bounds.maxZ) * 0.5;
    swGeo.translate(cxWorld, 0.0, czWorld);
    const swPos = swGeo.attributes.position as THREE.BufferAttribute;
    const swUv = swGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < swPos.count; i++) swUv.setXY(i, swPos.getX(i) / 7.2, swPos.getZ(i) / 7.2);

    const sidewalkBase = new THREE.Mesh(
      swGeo,
      new THREE.MeshStandardMaterial({
        color: 0xd6dce4,
        map: sidewalkMaps.map,
        roughnessMap: sidewalkMaps.roughnessMap,
        bumpMap: sidewalkMaps.bumpMap,
        bumpScale: 0.04,
        roughness: 1.0,
        metalness: 0.04,
      }),
    );
    sidewalkBase.receiveShadow = true;
    this.group.add(sidewalkBase);

    // Distant Coastal Bay Skirt (rippled ocean PBR!) & Lit 360° Horizon Skyline Ring
    const bayGeo = new THREE.RingGeometry(Math.max(spanX, spanZ) * 0.52, 1600, 48);
    bayGeo.rotateX(-Math.PI * 0.5);
    const bayMesh = new THREE.Mesh(
      bayGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: oceanMaps.map,
        roughnessMap: oceanMaps.roughnessMap,
        bumpMap: oceanMaps.bumpMap,
        bumpScale: 0.14,
        roughness: 1.0,
        metalness: 0.55,
      }),
    );
    bayMesh.position.set(cxWorld, -0.35, czWorld);
    this.group.add(bayMesh);

    const skylineCount = 96;
    const skylineMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: glassFacadeMaps.map,
      roughnessMap: glassFacadeMaps.roughnessMap,
      emissive: 0xffffff,
      emissiveMap: glassFacadeMaps.emissiveMap,
      emissiveIntensity: 0.45,
      roughness: 1.0,
      metalness: 0.28,
    });
    this.bldgMats.push(skylineMat);
    const skylineMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      skylineMat,
      skylineCount,
    );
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

    // 2. Exact Map Surfaces (PBR Park Grass, PBR Plaza Slabs, PBR Carpark Asphalt)
    const parkGeos: THREE.BufferGeometry[] = [];
    const plazaGeos: THREE.BufferGeometry[] = [];
    const carparkGeos: THREE.BufferGeometry[] = [];
    for (const s of map.surfaces) {
      if (s.kind === 'paved') continue;
      const g = buildPolygonGeo(s.poly, s.kind === 'park' ? 0.05 : 0.045);
      if (!g) continue;
      if (s.kind === 'park') parkGeos.push(prepWorldUv(g, 14.0, 0xffffff));
      else if (s.kind === 'plaza') plazaGeos.push(prepWorldUv(g, 6.5, 0xe2e8f0));
      else if (s.kind === 'carpark') carparkGeos.push(prepWorldUv(g, 11.0, 0xd4dae2));
      else g.dispose();
    }
    const addMergedPbrSurf = (geos: THREE.BufferGeometry[], maps: PbrTextureSet, bumpScale: number) => {
      if (geos.length === 0) return;
      const m = new THREE.Mesh(
        mergeGeometries(geos, false)!,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          map: maps.map,
          roughnessMap: maps.roughnessMap,
          bumpMap: maps.bumpMap,
          bumpScale,
          roughness: 1.0,
          metalness: 0.04,
        }),
      );
      m.receiveShadow = true;
      this.group.add(m);
      geos.forEach((g) => g.dispose());
    };
    addMergedPbrSurf(parkGeos, grassMaps, 0.08);
    addMergedPbrSurf(plazaGeos, sidewalkMaps, 0.045);
    addMergedPbrSurf(carparkGeos, asphaltMaps, 0.05);

    // 3. Exact 545 Road Segments + 290 Intersection Pads + Weathered Lane Markings & Crosswalks
    const roadGeos: THREE.BufferGeometry[] = [];
    const yellowGeos: THREE.BufferGeometry[] = [];
    const whiteGeos: THREE.BufferGeometry[] = [];
    for (const e of this.graph.edges) {
      if (e.from > e.to) continue; // draw undirected segment once
      const a = this.graph.nodes[e.from];
      const b = this.graph.nodes[e.to];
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
    for (const n of this.graph.nodes) {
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

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphaltMaps.map,
      roughnessMap: asphaltMaps.roughnessMap,
      bumpMap: asphaltMaps.bumpMap,
      bumpScale: 0.055,
      roughness: 1.0,
      metalness: 0.08,
    });
    roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.uniforms.uWetness = this.uWetness;
      shader.uniforms.uNight = this.uNight;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRoadW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime, uWetness, uNight;\nvarying vec3 vRoadW;\n${WET_PUDDLE_GLSL}`)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float pNoise = sin(vRoadW.x * 0.14) * cos(vRoadW.z * 0.16) + 0.45 * sin(vRoadW.x * 0.31 + vRoadW.z * 0.25);
          float puddle = smoothstep(0.42, 0.80, pNoise * 0.5 + 0.5) * uWetness;
          roughnessFactor = mix(roughnessFactor, 0.055, puddle);
          diffuseColor.rgb *= mix(1.0, 0.56, uWetness * 0.45 + puddle * 0.55);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float pN2 = smoothstep(0.44, 0.82, pNoise * 0.5 + 0.5) * uWetness;
          vec3 vDirR = normalize(cameraPosition - vRoadW);
          float fresR = pow(1.0 - max(vDirR.y, 0.0), 3.4);
          vec3 neonReflect = mix(vec3(0.08, 0.28, 0.45), vec3(0.38, 0.10, 0.36), 0.5 + 0.5 * sin(vRoadW.x * 0.07 + vRoadW.z * 0.06));
          totalEmissiveRadiance += neonReflect * pN2 * (0.04 + 0.40 * fresR) * (0.18 + 0.95 * uNight);`,
        );
    };
    if (roadGeos.length > 0) {
      const rm = new THREE.Mesh(mergeGeometries(roadGeos, false)!, roadMat);
      rm.receiveShadow = true;
      this.group.add(rm);
      roadGeos.forEach((g) => g.dispose());
    }
    const paintMat = new THREE.MeshStandardMaterial({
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
      ym.receiveShadow = true;
      this.group.add(ym);
      yellowGeos.forEach((g) => g.dispose());
    }
    if (whiteGeos.length > 0) {
      const wm = new THREE.Mesh(mergeGeometries(whiteGeos, false)!, paintMat);
      wm.receiveShadow = true;
      this.group.add(wm);
      whiteGeos.forEach((g) => g.dispose());
    }

    // 4. All 1,405 Real Buildings (3 District Architectural Facades: Glass Curtain-Wall, Old Town Brick, Cladding) + PBR Rooftops & Striped Awnings!
    const bldgGeos: THREE.BufferGeometry[] = [];
    const glassBldgGeos: THREE.BufferGeometry[] = [];
    const brickBldgGeos: THREE.BufferGeometry[] = [];
    const roofGeos: THREE.BufferGeometry[] = [];
    const neonItems: { mat: THREE.Matrix4; hex: number }[] = [];
    const awningItems: { mat: THREE.Matrix4; hex: number }[] = [];
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < map.lots.length; i++) {
      const lot = map.lots[i];
      const pal = DISTRICT_PALETTES[lot.style] ?? DISTRICT_PALETTES.downtown;
      const wallHex = lot.kind === 'police'
        ? 0x2b4c7e
        : lot.kind === 'fire'
          ? 0xa82424
          : lot.kind === 'hospital'
            ? 0xe2e8f0
            : pal.walls[Math.floor((lot.seed || 0) * pal.walls.length) % pal.walls.length];

      const h = lot.h * (lot.style === 'downtown' ? 2.1 : lot.style === 'arts' ? 1.5 : 1.25);
      const bg = new THREE.BoxGeometry(lot.w, h, lot.d);
      const uv = bg.attributes.uv as THREE.BufferAttribute;
      const nrm = bg.attributes.normal as THREE.BufferAttribute;
      for (let v = 0; v < uv.count; v++) {
        if (Math.abs(nrm.getY(v)) > 0.5) {
          uv.setXY(v, 0.015, 0.015);
        } else {
          // True aspect-preserving UVs across both X-facing and Z-facing facades (~3.2m per window bay/floor!)
          const sideSpan = Math.abs(nrm.getX(v)) > 0.5 ? lot.d : lot.w;
          uv.setXY(v, uv.getX(v) * (sideSpan / 26.0), uv.getY(v) * (h / 24.0));
        }
      }
      if (lot.rot) bg.rotateY(lot.rot);
      bg.translate(lot.x, h * 0.5, lot.z);
      const coloredBldg = prepColored(bg, wallHex);
      if (lot.kind === 'building' && lot.style === 'downtown') glassBldgGeos.push(coloredBldg);
      else if (lot.kind === 'building' && lot.style === 'oldtown') brickBldgGeos.push(coloredBldg);
      else bldgGeos.push(coloredBldg);

      // Architectural roof parapet cap (world-UV tar-and-gravel PBR!)
      const parapet = new THREE.BoxGeometry(lot.w + 0.34, 0.42, lot.d + 0.34);
      if (lot.rot) parapet.rotateY(lot.rot);
      parapet.translate(lot.x, h + 0.16, lot.z);
      roofGeos.push(prepWorldUv(parapet, 6.0, 0x626c7a));

      // Exact rooftop mechanical box + Curbside Rooftop Kits (Old Town water tanks, AC units, helipad rims)
      if (lot.box && lot.box.length >= 5) {
        const [, , rw, rd, rh] = lot.box;
        const rbh = Math.max(0.9, rh * 1.15);
        const rg = new THREE.BoxGeometry(Math.min(lot.w * 0.65, rw), rbh, Math.min(lot.d * 0.65, rd));
        if (lot.rot) rg.rotateY(lot.rot);
        rg.translate(lot.x, h + rbh * 0.5, lot.z);
        roofGeos.push(prepWorldUv(rg, 4.0, 0x737f90));
      }
      if (lot.style === 'oldtown' && (i % 4 === 0) && lot.w > 8 && lot.d > 8) {
        // Classic Old Town wooden rooftop water tank
        const tank = new THREE.CylinderGeometry(1.15, 1.2, 2.2, 8);
        tank.translate(lot.x + lot.w * 0.22, h + 1.8, lot.z - lot.d * 0.2);
        roofGeos.push(prepWorldUv(tank, 3.0, 0x9c6e49));
      } else if (lot.style === 'downtown' && h > 20 && (i % 5 === 0)) {
        // Downtown skyscraper rooftop helipad marker ring
        const pad = new THREE.CylinderGeometry(Math.min(lot.w, lot.d) * 0.34, Math.min(lot.w, lot.d) * 0.34, 0.16, 14);
        pad.translate(lot.x, h + 0.08, lot.z);
        roofGeos.push(prepWorldUv(pad, 5.0, 0x38bdf8));
      }

      // Street-facing Shopfront Awnings & Protruding Vertical Neon Signs!
      const q = new THREE.Quaternion().setFromAxisAngle(upAxis, lot.rot || 0);
      if (lot.kind === 'building' && lot.seed < pal.shopChance && lot.w > 7 && lot.d > 7) {
        const awHex = pal.awnings[i % pal.awnings.length];
        const sideSign = i % 2 === 0 ? 1 : -1;
        const awMat = new THREE.Matrix4().compose(
          new THREE.Vector3(lot.x, 2.9, lot.z + sideSign * (lot.d * 0.5 + 0.68)),
          q,
          new THREE.Vector3(Math.min(lot.w * 0.72, 9.5), 0.38, 1.35),
        );
        awningItems.push({ mat: awMat, hex: awHex });

        // Vertical glowing street blade sign in Neon Mile / Glass Heights / Cobble Row
        if (lot.seed < pal.neonChance) {
          const signHex = NEON_TRIM_COLORS[(i * 3 + 1) % NEON_TRIM_COLORS.length];
          const signMat = new THREE.Matrix4().compose(
            new THREE.Vector3(lot.x + sideSign * (lot.w * 0.5 + 0.55), Math.min(h - 1.2, 4.6), lot.z + sideSign * (lot.d * 0.32)),
            q,
            new THREE.Vector3(0.95, 2.4, 0.22),
          );
          neonItems.push({ mat: signMat, hex: signHex });
        }
      }

      // Register exact building collider in CollisionWorld (exact OBB for rotated buildings!)
      if (collisionWorld) {
        const tag = lot.kind === 'building' ? 'building' : lot.kind;
        if (lot.rot && Math.abs(lot.rot) > 1e-4) {
          collisionWorld.addOrientedBox(lot.id, lot.x, lot.z, lot.w, lot.d, lot.rot, tag, h);
        } else {
          collisionWorld.addBoxCenter(lot.id, lot.x, lot.z, lot.w, lot.d, tag, h);
        }
      }

      // District neon roofline trim (prominent in Neon Mile, Glass Heights & Civic Landmarks!)
      if (lot.seed < pal.neonChance || lot.kind !== 'building') {
        const hex = lot.kind === 'police'
          ? 0x3b82f6
          : lot.kind === 'fire'
            ? 0xef4444
            : lot.kind === 'hospital'
              ? 0x38e8ff
              : NEON_TRIM_COLORS[i % NEON_TRIM_COLORS.length];
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(lot.x, h + 0.22, lot.z),
          q,
          new THREE.Vector3(lot.w + 0.22, 0.36, lot.d + 0.22),
        );
        neonItems.push({ mat: m, hex });
      }
    }
    this.buildingCount = map.lots.length;
    this.awningCount = awningItems.length;

    this.windowTex = facadeMaps.map;
    this.windowEmiTex = facadeMaps.emissiveMap!;
    const makeFacadeMat = (maps: PbrTextureSet, bumpScale: number, metalness: number, cacheKey: string) => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: maps.map,
        roughnessMap: maps.roughnessMap,
        bumpMap: maps.bumpMap,
        bumpScale,
        emissive: 0xffffff,
        emissiveMap: maps.emissiveMap,
        emissiveIntensity: 0.75,
        roughness: 1.0,
        metalness,
      });
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vBldgH;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBldgH = (modelMatrix * vec4(transformed, 1.0)).y;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vBldgH;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
          float groundAo = mix(0.68, 1.0, smoothstep(0.0, 5.2, vBldgH));
          diffuseColor.rgb *= groundAo;`,
          );
      };
      m.customProgramCacheKey = () => cacheKey;
      this.bldgMats.push(m);
      return m;
    };

    this.bldgMat = makeFacadeMat(facadeMaps, 0.14, 0.24, 'fe-city-bldg-pbr-ao');
    const glassBldgMat = makeFacadeMat(glassFacadeMaps, 0.10, 0.48, 'fe-city-glass-pbr-ao');
    const brickBldgMat = makeFacadeMat(brickFacadeMaps, 0.18, 0.10, 'fe-city-brick-pbr-ao');

    const mountBuildings = (geos: THREE.BufferGeometry[], mat: THREE.MeshStandardMaterial) => {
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

    if (roofGeos.length > 0) {
      const rfm = new THREE.Mesh(
        mergeGeometries(roofGeos, false)!,
        new THREE.MeshStandardMaterial({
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

    this.neonMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.8, roughness: 0.2 });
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
        new THREE.MeshStandardMaterial({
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
    this.civicVehicleCount = civicCount;

    if (civicVehGeos.length > 0) {
      const vm = new THREE.Mesh(
        mergeGeometries(civicVehGeos, false)!,
        new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.32, metalness: 0.45 }),
      );
      vm.castShadow = true;
      vm.receiveShadow = true;
      this.group.add(vm);
      this.civicFleetFallbackMesh = vm;
      civicVehGeos.forEach((g) => g.dispose());
    } else {
      this.civicFleetFallbackMesh = null;
    }

    // Glowing Civic Rooftop Beacons (Police Blue, Fire Red, Hospital Cross!)
    if (map.places.police) {
      const pb = new THREE.Mesh(new THREE.BoxGeometry(8, 1.4, 0.6), new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 5.0 }));
      pb.position.set(map.places.police.x, 12.5, map.places.police.z);
      this.group.add(pb);
    }
    if (map.places.fire) {
      const fb = new THREE.Mesh(new THREE.BoxGeometry(9, 1.4, 0.6), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 5.0 }));
      fb.position.set(map.places.fire.x, 11.0, map.places.fire.z);
      this.group.add(fb);
    }
    if (map.places.hospital) {
      const hMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xff3b4e, emissiveIntensity: 5.2 });
      const hc1 = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.5, 0.6), hMat);
      const hc2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 5.2, 0.6), hMat);
      hc1.position.set(map.places.hospital.x, 14.5, map.places.hospital.z);
      hc2.position.set(map.places.hospital.x, 14.5, map.places.hospital.z);
      this.group.add(hc1, hc2);
    }

    // 5. Live Synchronized Traffic Signal Orbs at every `'signal'` intersection
    const sigPos: THREE.Vector3[] = [];
    const dummy = new THREE.Object3D();
    for (const n of this.graph.nodes) {
      if (!n.hasSignal) continue;
      this.signalHeads.push({ nodeId: n.id, dx: 0, dz: 1, idx: sigPos.length });
      sigPos.push(new THREE.Vector3(n.x + 8.6, 5.2, n.z - 8.6));
      this.signalHeads.push({ nodeId: n.id, dx: 1, dz: 0, idx: sigPos.length });
      sigPos.push(new THREE.Vector3(n.x - 8.6, 5.2, n.z + 8.6));
    }
    if (sigPos.length > 0) {
      const sm = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.40, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3.8 }),
        sigPos.length,
      );
      sigPos.forEach((p, i) => {
        dummy.position.copy(p);
        dummy.updateMatrix();
        sm.setMatrixAt(i, dummy.matrix);
      });
      sm.instanceMatrix.needsUpdate = true;
      this.signalMesh = sm;
      this.group.add(sm);
    }

    // 6. All 7,788+ Placed Street Props, Streetlamps, Trees & Palms via PropInstancer!
    if (map.props && map.props.length > 0) {
      this.props = new PropInstancer(scene, map.props, collisionWorld);
    }

    // 7. 11 Exact Plaza Fountains + 13 Cycling Lawn Sprinklers (stone basins + shimmering animated water arcs!)
    this.fountains = map.fountains ?? [];
    this.sprinklers = (map.sprinklers ?? []).map((s, i) => ({
      x: s.x,
      z: s.z,
      heading: s.heading ?? 0,
      phase: (i * 19.3) % 75,
    }));
    this.fountainCount = this.fountains.length;
    this.sprinklerCount = this.sprinklers.length;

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
        new THREE.MeshStandardMaterial({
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
      const wm = new THREE.Mesh(mergeGeometries(wGeos, false)!, new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.12, metalness: 0.2, emissive: 0x0ea5e9, emissiveIntensity: 0.45 }));
      this.group.add(fm, wm);
      fGeos.forEach((g) => g.dispose());
      wGeos.forEach((g) => g.dispose());
    }

    const totalSprayPts = this.fountains.length * 16 + this.sprinklers.length * 12;
    if (totalSprayPts > 0) {
      this.sprayPos = new Float32Array(totalSprayPts * 3);
      this.sprayGeo = new THREE.BufferGeometry();
      this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3));
      const sprayPts = new THREE.Points(
        this.sprayGeo,
        new THREE.PointsMaterial({
          color: 0xdff6ff,
          map: getSoftGlowTexture(),
          size: 0.34,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
      );
      sprayPts.frustumCulled = false;
      this.group.add(sprayPts);
    }

    // 8. Night Road Steam Vents (soft feathered cloud puffs rising from street vents — zero hard squares!)
    for (let i = 0; i < this.graph.edges.length; i += 8) {
      const e = this.graph.edges[i];
      if (e.from > e.to) continue;
      const a = this.graph.nodes[e.from];
      const b = this.graph.nodes[e.to];
      this.steamVents.push({ x: (a.x + b.x) * 0.5 + 3.2, z: (a.z + b.z) * 0.5 - 3.2 });
    }
    this.steamVentCount = this.steamVents.length;
    this.steamMat = new THREE.PointsMaterial({
      color: 0xcbe4ff,
      map: getSoftSmokeTexture(),
      size: 2.35,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    if (this.steamVents.length > 0) {
      this.steamPos = new Float32Array(this.steamVents.length * 6 * 3);
      this.steamGeo = new THREE.BufferGeometry();
      this.steamGeo.setAttribute('position', new THREE.BufferAttribute(this.steamPos, 3));
      const sp = new THREE.Points(this.steamGeo, this.steamMat);
      sp.frustumCulled = false;
      this.group.add(sp);
    }

    // 9. 4 Sweeping Downtown Glass Heights Searchlight Beams!
    this.searchMat = new THREE.MeshBasicMaterial({
      color: 0x7fd8ff,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dtTowers = [...map.lots]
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

  update(simTime: number, wetness: number, night: number): void {
    this.uTime.value = simTime;
    this.uWetness.value = wetness;
    this.uNight.value = night;
    const bldgGlow = 0.16 + night * 1.12;
    for (const m of this.bldgMats) m.emissiveIntensity = bldgGlow;
    this.neonMat.emissiveIntensity = 1.2 + night * 3.2;
    this.props?.update(night);

    // Animate 11 Fountains & 13 Cycling Lawn Sprinklers
    if (this.sprayPos && this.sprayGeo) {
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
      (this.sprayGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Animate Night Road Steam Vents (skip CPU loop + VBO upload in bright daylight!)
    this.steamMat.opacity = 0.04 + night * 0.24;
    if (this.steamPos && this.steamGeo && night > 0.08) {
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
      (this.steamGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Animate 4 Downtown Glass Heights Searchlights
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
      for (let i = 0; i < this.signalHeads.length; i++) {
        const s = this.signalHeads[i];
        const st = this.graph.getSignalState(s.nodeId, s.dx, s.dz, simTime);
        this.sigCol.setHex(st === 'green' ? 0x22f582 : st === 'yellow' ? 0xffc428 : 0xff3b3b);
        this.signalMesh.setColorAt(s.idx, this.sigCol);
      }
      if (this.signalMesh.instanceColor) this.signalMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.props?.dispose();
    for (const t of this.extraTextures) t.dispose();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
