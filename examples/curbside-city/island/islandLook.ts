/**
 * The original's map look (`world/islandWorld.ts` + `render/island/*`), ported 1:1 and put together for one map:
 * the paving (roads, junctions, sidewalks, car parks, driveways, decks), and what `islandLook*` modules add. Each a
 * single draw (or instanced). `update` feeds them the world's sun, rain and snow each frame.
 */
import * as THREE from 'three/webgpu';
import { pixelGlyphRows, type CityMapFile, type QualityTier } from '../../../src/index';
import { graphFromMap } from './islandMap';
import { buildDecks, buildPavingGeometry, pavingMaterial, type PavingZones } from './islandPaving';
import { ruralRoad, type RoadGraph } from './roadGraph';
import { setIslandEnv } from './ubTsl';

/** The original's DISTRICTS order (and its PAVINGS: one per district, in the same order). */
const DISTRICTS = ['downtown', 'oldtown', 'arts', 'industrial', 'residential'] as const;

export interface IslandLookOptions {
  /** The map's district at (x, z) (the port's `AreaMap`), for a city map's sidewalks and crossings. */
  districtAt?: (x: number, z: number) => string;
  tier?: QualityTier;
}

export interface IslandLook {
  readonly group: THREE.Group;
  readonly graph: RoadGraph;
  update(env: { sunDir: THREE.Vector3; rain?: number; snow?: number }): void;
  dispose(): void;
}

/** Contact shadows' texel (`islandGround.ts` AO_CELL), m. */
const AO_CELL = 1.1;

export function buildIslandLook(map: CityMapFile, opts: IslandLookOptions = {}): IslandLook {
  const group = new THREE.Group();
  group.name = 'curbside-island-look';
  const disposables: Array<{ dispose(): void }> = [];
  const graph = graphFromMap(map);
  const city = graph.cityStreets;
  const country = graph.edges.some((E) => ruralRoad(E.kind));

  const zones = city && opts.districtAt ? cityZones(map, graph, opts.districtAt) : null;
  if (zones) {
    disposables.push(zones.tex);
    if (zones.ao) disposables.push(zones.ao);
  }
  const b = buildPavingGeometry(graph, map.pads ?? [], city);
  buildDecks(b, graph);
  const geo = b.build();
  const mat = pavingMaterial({ city, country, zones, glyph: pixelGlyphRows });
  const paving = new THREE.Mesh(geo, mat);
  paving.name = 'island-paving';
  paving.receiveShadow = true;
  // After the ground (it writes no depth: each layer paints over the last, all over the ground).
  paving.renderOrder = 1;
  group.add(paving);
  disposables.push(geo, mat);

  return {
    group,
    graph,
    update(env) {
      setIslandEnv(env.sunDir, env.rain ?? 0, env.snow ?? 0);
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}

/** A city map's per-cell district (and its paving), 4 m cells, and its buildings' contact shadows. */
function cityZones(map: CityMapFile, graph: RoadGraph, districtAt: (x: number, z: number) => string): PavingZones {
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
  const ao = contactShadows(rects, minX, minZ, size, texels);
  return { tex, minX, minZ, cell, cols, rows, ao, aoInfo: [minX, minZ, size] };
}

/** `contactShadows` (the original's `islandGround.ts`): footprints rasterised and box-blurred three times. */
export function contactShadows(rects: ReadonlyArray<{ minX: number; minZ: number; maxX: number; maxZ: number }>, minX: number, minZ: number, size: number, n: number): THREE.DataTexture {
  const scale = n / size;
  const MAX = 65280;
  const a = new Uint16Array(n * n).fill(MAX);
  for (const b of rects) {
    const x0 = Math.max(0, Math.round((b.minX - minX) * scale));
    const x1 = Math.min(n, Math.round((b.maxX - minX) * scale));
    const z0 = Math.max(0, Math.round((b.minZ - minZ) * scale));
    const z1 = Math.min(n, Math.round((b.maxZ - minZ) * scale));
    for (let z = z0; z < z1; z++) a.fill(0, z * n + x0, z * n + x1);
  }
  const line = new Uint16Array(n);
  for (let pass = 0; pass < 3; pass++) {
    boxBlurInPlace(a, line, n, 1, n);
    boxBlurInPlace(a, line, n, n, 1);
  }
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const v = (a[i] + 128) >> 8;
    data[i * 4] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function boxBlurInPlace(buf: Uint16Array, line: Uint16Array, n: number, step: number, lineStep: number): void {
  const last = n - 1;
  for (let k = 0; k < n; k++) {
    const base = k * lineStep;
    for (let i = 0; i < n; i++) line[i] = buf[base + i * step];
    for (let i = 0; i < n; i++) {
      const l = i > 0 ? line[i - 1] : line[0];
      const r = i < last ? line[i + 1] : line[last];
      buf[base + i * step] = ((l + line[i] + r + 1) / 3) | 0;
    }
  }
}
