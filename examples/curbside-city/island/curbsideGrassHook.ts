/**
 * Curbside adapter for `src/experimental/grass/stylizedGrass.ts` (Job 99 Step 3, behind `?grass=1`).
 *
 * ZERO second zone list: bakes the grass `RGBA8` mask texture straight from Curbside's own `IslandField`
 * (`coast`, `sand`, `urban`, `rural`), `map.surfaces`, `graph` roads/sidewalks, `map.pads`, and `map.lots`.
 * Never spawns blades on water, roads, sidewalks, plazas, car parks, paved pads, houses, or deep sand.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { type CityMapFile, type WorldLift } from '../../../src/kits/urban/index';
import type { QualityTier } from '../../../src/index';
import {
  createStylizedGrass,
  GRASS_KIND_CODE,
  type GrassSeason,
  type GrassTier,
  type StylizedGrass,
  type StylizedGrassMask,
} from '../../../src/experimental/grass/stylizedGrass';
import { RURAL, type IslandField } from './islandField';
import type { RoadGraph } from './roadGraph';
import { srgb, ubFbm, ubNoise, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { clamp, float, mix, smoothstep, vec3 } = TSL as any;

/** True when `?grass=1` is present in the URL (default OFF until reviewed). */
export function wantsCurbsideGrass(search = typeof location !== 'undefined' ? location.search : ''): boolean {
  return new URLSearchParams(search).get('grass') === '1';
}

/**
 * Exact painted-ground base colour matching `islandGrass` & `ruralGround` constants (no `fwidth` so it runs cleanly
 * on both WebGPU WGSL & WebGL 2 GLSL ES 3.0). Keeps grass roots visually indistinguishable from the ground beneath!
 */
function curbsideGrassRootColor(isRural: boolean): (worldXZ: N) => N {
  if (isRural) {
    return (w: N) => {
      const n = ubFbm(w.mul(0.055));
      const lush = mix(srgb(0.24, 0.42, 0.16), srgb(0.32, 0.46, 0.19), n);
      const dry = smoothstep(0.55, 0.85, ubNoise(w.mul(0.09).add(17)));
      return mix(lush, srgb(0.52, 0.47, 0.25), dry.mul(0.52));
    };
  }
  return (w: N) => {
    const patchy = ubFbm(w.mul(0.045));
    const hue = ubNoise(w.mul(0.021).add(3));
    const lush = mix(srgb(0.27, 0.53, 0.19), srgb(0.24, 0.50, 0.26), hue);
    const grass = mix(lush, srgb(0.47, 0.60, 0.25), smoothstep(0.4, 0.78, patchy));
    const dry = smoothstep(0.62, 0.80, ubFbm(w.mul(0.11).add(31)));
    return mix(grass, srgb(0.64, 0.60, 0.36), dry.mul(0.42));
  };
}

/** Helper to mark an oriented rectangle (lot or pad) blocked in the mask raster. */
function clearOrientedBox(
  allow: Uint8Array,
  cols: number,
  rows: number,
  minX: number,
  minZ: number,
  cellW: number,
  cellD: number,
  cx: number,
  cz: number,
  hw: number,
  hd: number,
  rot: number,
): void {
  const fx = Math.sin(rot), fz = Math.cos(rot);
  const rx = fz, rz = -fx;
  const reach = Math.hypot(hw, hd) + Math.max(cellW, cellD);
  const c0 = Math.max(0, Math.floor((cx - reach - minX) / cellW));
  const c1 = Math.min(cols - 1, Math.ceil((cx + reach - minX) / cellW));
  const r0 = Math.max(0, Math.floor((cz - reach - minZ) / cellD));
  const r1 = Math.min(rows - 1, Math.ceil((cz + reach - minZ) / cellD));
  for (let r = r0; r <= r1; r++) {
    const wz = minZ + (r + 0.5) * cellD;
    for (let c = c0; c <= c1; c++) {
      const wx = minX + (c + 0.5) * cellW;
      const dx = wx - cx, dz = wz - cz;
      const lx = dx * rx + dz * rz;
      const lz = dx * fx + dz * fz;
      if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) {
        allow[r * cols + c] = 0;
      }
    }
  }
}

/**
 * Bake the `RGBA8` grass mask (and optional terrain height map) straight from Curbside's own `IslandField`,
 * `map.surfaces`, `graph`, `map.pads`, and `map.lots`. Sliced at low resolution (`<= 384²`) so load stays < 8 ms.
 */
export function buildCurbsideGrassMask(
  map: CityMapFile,
  field: IslandField,
  graph: RoadGraph,
  lift?: WorldLift | null,
  isCity = false,
): { mask: StylizedGrassMask; heightMap: THREE.DataTexture | null; isRural: boolean } {
  const worldW = field.cols * field.cell;
  const worldD = field.rows * field.cell;
  const texW = Math.min(384, Math.max(128, Math.round(worldW / 2.2)));
  const texH = Math.min(384, Math.max(128, Math.round(worldD / 2.2)));
  const cw = worldW / texW;
  const cd = worldD / texH;
  const minX = field.minX;
  const minZ = field.minZ;
  const isRural = field.rural !== null;

  const allow = new Uint8Array(texW * texH);
  const kind = new Uint8Array(texW * texH);
  const edge = new Uint8Array(texW * texH);
  const hVar = new Uint8Array(texW * texH);

  // 1. Seed straight from Curbside's baked `IslandField` + surface kinds (NO second zone list!).
  for (let r = 0; r < texH; r++) {
    const wz = minZ + (r + 0.5) * cd;
    const fr = Math.min(field.rows - 1, Math.max(0, Math.floor((wz - field.minZ) / field.cell)));
    for (let c = 0; c < texW; c++) {
      const wx = minX + (c + 0.5) * cw;
      const fc = Math.min(field.cols - 1, Math.max(0, Math.floor((wx - field.minX) / field.cell)));
      const fi = fr * field.cols + fc;
      const idx = r * texW + c;

      const coast = field.coast.length === 1 ? field.coast[0] : field.coast[fi];
      const sand = field.sand.length === 1 ? field.sand[0] : field.sand[fi];
      // Deterministic tiny height variation byte
      hVar[idx] = Math.floor((Math.sin(wx * 0.27 + wz * 0.43) * 0.5 + 0.5) * 255);
      edge[idx] = 255;

      // Never in water or deep beach sand.
      if (coast <= 1.2) continue;

      if (sand > -1.0) {
        // Sparse coastal beach grass tufts only near the inland sand fringe!
        if (sand < 3.6 && coast > 6.5) {
          allow[idx] = 175;
          kind[idx] = Math.round(GRASS_KIND_CODE.beach * 255);
          edge[idx] = Math.round(Math.max(0.25, 1 - Math.max(0, sand) / 3.6) * 255);
        }
        continue;
      }

      if (field.urban) {
        const uCode = field.urban[fi];
        if (uCode > 0) {
          const sk = map.surfaces[uCode - 1]?.kind ?? '';
          // City/town ground: ONLY parks & botanical gardens get lawn grass; never plazas, carparks, paved, or waste!
          if (sk === 'park' || sk === 'botanical') {
            allow[idx] = 255;
            kind[idx] = Math.round(GRASS_KIND_CODE.lawn * 255);
          }
          continue;
        }
      }

      if (field.rural) {
        const rc = field.rural[fi];
        if (rc === RURAL.lawn) {
          allow[idx] = 255;
          kind[idx] = Math.round(GRASS_KIND_CODE.lawn * 255);
        } else if (rc === RURAL.meadow) {
          allow[idx] = 255;
          kind[idx] = Math.round(GRASS_KIND_CODE.meadow * 255);
        } else if (rc === RURAL.woods) {
          allow[idx] = 245;
          kind[idx] = Math.round(GRASS_KIND_CODE.verge * 255);
        } else if (rc === RURAL.forest) {
          // Soft mossy verge tufts across forest floor (mountains/gorges/gravel/dirt stay bare!).
          allow[idx] = 215;
          kind[idx] = Math.round(GRASS_KIND_CODE.verge * 255);
        }
        // forest floor, gravel, dirt, mountain, gorge stay bare!
        continue;
      }

      // Open inland grass (Low Key, Testlake, Palmera, etc.): never bare City concrete yards!
      // Keep neat mown lawn patches alongside natural taller verge/meadow swells so open fields read clearly at eye height.
      if (!isCity) {
        allow[idx] = 255;
        const patch = Math.sin(wx * 0.055 + wz * 0.041) * 0.5 + 0.5;
        const sub = Math.sin(wx * 0.13 - wz * 0.09 + 1.7) * 0.5 + 0.5;
        const fieldScore = patch * 0.65 + sub * 0.35;
        kind[idx] = Math.round(
          (fieldScore > 0.62 ? GRASS_KIND_CODE.meadow : fieldScore > 0.34 ? GRASS_KIND_CODE.verge : GRASS_KIND_CODE.lawn) * 255,
        );
      }
    }
  }

  // 2. Carve out every road + sidewalk from `graph`, leaving planted boulevard medians green!
  // On country maps, keep grass right up to the road verge without erasing adjacent meadows.
  for (const E of graph.edges) {
    const sidewalk = isCity ? 3.8 : 2.8;
    const roadHalf = E.width * 0.5 + sidewalk;
    const medianHalf = E.median > 0.25 ? Math.max(0.4, E.median * 0.5 - 0.15) : -1;
    const vergeOuter = roadHalf + 4.5;
    const span = Math.ceil(vergeOuter / Math.min(cw, cd));
    for (let i = 0; i < E.xs.length; i++) {
      const ex = E.xs[i], ez = E.zs[i];
      const pc = Math.floor((ex - minX) / cw);
      const pr = Math.floor((ez - minZ) / cd);
      for (let r = Math.max(0, pr - span); r <= Math.min(texH - 1, pr + span); r++) {
        const wz = minZ + (r + 0.5) * cd;
        for (let c = Math.max(0, pc - span); c <= Math.min(texW - 1, pc + span); c++) {
          const wx = minX + (c + 0.5) * cw;
          const d = Math.hypot(wx - ex, wz - ez);
          const idx = r * texW + c;
          if (medianHalf > 0 && d <= medianHalf) {
            allow[idx] = 255;
            kind[idx] = Math.round(GRASS_KIND_CODE.lawn * 255);
            edge[idx] = 220;
          } else if (d <= roadHalf) {
            allow[idx] = 0;
          } else if (d <= vergeOuter && allow[idx] > 0) {
            const k = (d - roadHalf) / (vergeOuter - roadHalf);
            edge[idx] = Math.min(edge[idx], Math.round((0.30 + 0.70 * k) * 255));
            // Keep park mown lawn neat; turn roadside strips into uneven `verge`!
            if (kind[idx] === 0 && !isCity && d < roadHalf + 2.6) {
              kind[idx] = Math.round(GRASS_KIND_CODE.verge * 255);
            }
          }
        }
      }
    }
  }

  // 3. Carve out every City park ring path, diagonal cross-path, and central fountain bed (matches `cityGround.ts`).
  if (isCity) {
    for (const s of map.surfaces) {
      if (s.kind !== 'park' && s.kind !== 'botanical') continue;
      let sMinX = Infinity, sMaxX = -Infinity, sMinZ = Infinity, sMaxZ = -Infinity;
      for (const [px, pz] of s.poly) {
        if (px < sMinX) sMinX = px; if (px > sMaxX) sMaxX = px;
        if (pz < sMinZ) sMinZ = pz; if (pz > sMaxZ) sMaxZ = pz;
      }
      const pcx = (sMinX + sMaxX) * 0.5, pcz = (sMinZ + sMaxZ) * 0.5;
      const hx = (sMaxX - sMinX) * 0.5, hz = (sMaxZ - sMinZ) * 0.5;
      const c0 = Math.max(0, Math.floor((sMinX - minX) / cw));
      const c1 = Math.min(texW - 1, Math.ceil((sMaxX - minX) / cw));
      const r0 = Math.max(0, Math.floor((sMinZ - minZ) / cd));
      const r1 = Math.min(texH - 1, Math.ceil((sMaxZ - minZ) / cd));
      for (let r = r0; r <= r1; r++) {
        const wz = minZ + (r + 0.5) * cd;
        for (let c = c0; c <= c1; c++) {
          const wx = minX + (c + 0.5) * cw;
          const lx = wx - pcx, lz = wz - pcz;
          const edgeD = Math.max(Math.abs(lx) - hx, Math.abs(lz) - hz);
          const bed = Math.hypot(lx, lz);
          const onRing = edgeD > -4.5 && edgeD < -0.9;
          const onDiag = Math.abs(Math.abs(lx) - Math.abs(lz)) < 2.8 && edgeD < -1.2;
          if (bed < 6.8 || onRing || onDiag) allow[r * texW + c] = 0;
        }
      }
    }
  }

  // 4. Carve out every building footprint (`map.lots`) & paved pad (`map.pads`) so ZERO blades poke through a house/carpark!
  for (const lot of map.lots) {
    clearOrientedBox(allow, texW, texH, minX, minZ, cw, cd, lot.x, lot.z, lot.w * 0.5 + 0.65, lot.d * 0.5 + 0.65, lot.rot);
  }
  for (const pad of map.pads ?? []) {
    const pw = (pad as { w?: number }).w ?? 4;
    const pd = (pad as { d?: number }).d ?? 4;
    const rot = (pad as { rot?: number }).rot ?? 0;
    clearOrientedBox(allow, texW, texH, minX, minZ, cw, cd, pad.x, pad.z, pw * 0.5 + 0.5, pd * 0.5 + 0.5, rot);
  }

  // Also carve small `park` / `plaza` / `paved` surface patches explicitly if rural/city overlays them? Already in `field.urban`.

  const rgba = new Uint8Array(texW * texH * 4);
  for (let i = 0; i < texW * texH; i++) {
    rgba[i * 4 + 0] = allow[i];
    rgba[i * 4 + 1] = kind[i];
    rgba[i * 4 + 2] = edge[i];
    rgba[i * 4 + 3] = hVar[i];
  }
  const maskTex = new THREE.DataTexture(rgba, texW, texH, THREE.RGBAFormat);
  maskTex.type = THREE.UnsignedByteType;
  maskTex.colorSpace = THREE.NoColorSpace;
  maskTex.needsUpdate = true;

  // When Curbside uses `WorldLift` (Northpass, Palmera), `setupPosition` lifts every scene material
  // automatically — do NOT also pass `heightMap`, which would double-lift grass by `lift.ground(x, z)`.
  const heightMap: THREE.DataTexture | null = null;
  void lift;

  return {
    mask: { texture: maskTex, minX, minZ, width: worldW, depth: worldD },
    heightMap,
    isRural,
  };
}

/** Map a Curbside town id to its seasonal tint matching the trees. */
export function curbsideGrassSeason(mapId: string): GrassSeason {
  if (mapId === 'northpass') return 'Autumn';
  if (mapId === 'northridge') return 'Spring';
  return 'Summer';
}

/** Build Curbside's standing grass (`null` unless `?grass=1` is passed). */
export function createCurbsideGrass(
  map: CityMapFile,
  field: IslandField,
  graph: RoadGraph,
  tier: QualityTier,
  lift?: WorldLift | null,
  isCity = false,
  deformNode?: ((worldXZ: N) => { deform: N; fade: N; enabled: N }) | null,
): { grass: StylizedGrass; dispose: () => void } | null {
  if (!wantsCurbsideGrass()) return null;
  const { mask, heightMap, isRural } = buildCurbsideGrassMask(map, field, graph, lift, isCity);
  const grass = createStylizedGrass({
    tier: tier as GrassTier,
    mask,
    heightMap,
    liftNode: lift ? (w: N) => lift.liftNode(w, true) : null,
    groundColorNode: curbsideGrassRootColor(isRural),
    deformNode: deformNode ?? null,
    season: curbsideGrassSeason(map.id),
    baseY: isCity ? 0.064 : 0.03,
    receiveShadow: true,
    painterly: true,
  });
  if (lift) {
    // `liftNode` already anchors every blade to live bare terrain height under WorldLift; opt out of `positionLocal` patching.
    grass.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.userData.unlifted = true;
    });
  }
  return {
    grass,
    dispose: () => {
      grass.dispose();
      mask.texture.dispose();
      heightMap?.dispose();
    },
  };
}
