/**
 * Curbside adapter for `src/experimental/grass/stylizedGrass.ts` (Job 105 Round 3, behind `?grass=1`).
 *
 * ZERO second zone list: bakes the grass `RGBA8` mask straight from Curbside's `IslandField`,
 * `map.surfaces`, `graph` roads/sidewalks, `map.pads`, and `map.lots`.
 * For City parks, adds an exact vertex-level path/flower-bed/court exclusion matching `cityGround.ts`
 * so zero blades ever appear on gravel regardless of mask texel size.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { type CityMapFile, type WorldLift } from '../../../src/kits/urban/index';
import type { QualityTier } from '../../../src/index';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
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
const { abs, float, length, max, mix, smoothstep, step, vec2, vec3 } = TSL as any;

/** True when `?grass=1` is present in the URL (default OFF until reviewed). */
export function wantsCurbsideGrass(search = typeof location !== 'undefined' ? location.search : ''): boolean {
  return new URLSearchParams(search).get('grass') === '1';
}

/**
 * Exact painted-ground base colour matching `cityLawn`, `islandGrass`, and `ruralGround`/`meadow`
 * constants (no `fwidth` so it runs cleanly on both WebGPU WGSL & WebGL 2 GLSL ES 3.0).
 */
function curbsideGrassRootColor(isRural: boolean, isCity: boolean): (worldXZ: N) => N {
  if (isCity) {
    return (w: N) => {
      const grass = mix(srgb(0.25, 0.49, 0.16), srgb(0.22, 0.47, 0.22), ubNoise(w.mul(0.03).add(7)));
      const sunlit = mix(grass, srgb(0.44, 0.56, 0.22), smoothstep(0.55, 0.85, ubFbm(w.mul(0.05).add(2))).mul(0.55));
      const worn = smoothstep(0.68, 0.84, ubFbm(w.mul(0.09).add(17)));
      return mix(sunlit, srgb(0.52, 0.47, 0.32), worn.mul(0.45)).mul(0.92);
    };
  }
  if (isRural) {
    return (w: N) => {
      const patchy = ubFbm(w.mul(0.045));
      const hue = ubNoise(w.mul(0.021).add(3));
      const lush = mix(srgb(0.27, 0.53, 0.19), srgb(0.24, 0.50, 0.26), hue);
      const base = mix(lush, srgb(0.47, 0.60, 0.25), smoothstep(0.40, 0.78, patchy));
      const dry = smoothstep(0.62, 0.80, ubFbm(w.mul(0.11).add(31)));
      const g0 = mix(base, srgb(0.64, 0.60, 0.36), dry.mul(0.55)).mul(0.90);
      // Match `meadow()` in `grassTsl.ts` so blades blend seamlessly into Northridge & Northpass plains!
      const gold = smoothstep(0.35, 0.75, ubFbm(w.mul(0.03).add(7)));
      return mix(g0.mul(vec3(0.85, 0.95, 0.75)), g0.mul(vec3(1.15, 1.0, 0.55)), gold).mul(vec3(0.86, 0.92, 0.84));
    };
  }
  return (w: N) => {
    const patchy = ubFbm(w.mul(0.045));
    const hue = ubNoise(w.mul(0.021).add(3));
    const lush = mix(srgb(0.27, 0.53, 0.19), srgb(0.24, 0.50, 0.26), hue);
    const grass = mix(lush, srgb(0.47, 0.60, 0.25), smoothstep(0.4, 0.78, patchy));
    const dry = smoothstep(0.62, 0.80, ubFbm(w.mul(0.11).add(31)));
    return mix(grass, srgb(0.64, 0.60, 0.36), dry.mul(0.55)).mul(0.92);
  };
}

interface ParkRectSpec {
  cx: number; cz: number; hx: number; hz: number;
  hasCourt: boolean; courtY: number;
}

/** Exact vertex-level exclusion matching `cityLotPark` (`cityGround.ts:45-78`) plus `0.24 m` edge margin. */
function buildCityParkExcludeNode(parks: readonly ParkRectSpec[]): ((worldXZ: N) => N) | null {
  if (parks.length === 0) return null;
  const pad = 0.24;
  return (w: N) => {
    let ok = float(1);
    for (let i = 0; i < parks.length; i++) {
      const p = parks[i];
      const lp = w.sub(vec2(p.cx, p.cz));
      const ax = abs(lp.x), ay = abs(lp.y);
      const edge = max(ax.sub(p.hx), ay.sub(p.hz));
      const inside = step(edge, float(0.2));
      const bed = length(lp);
      const ring = step(float(-3.4 - pad), edge).mul(step(edge, float(-1.8 + pad)));
      const diag = step(abs(ax.sub(ay)), float(1.1 + pad)).mul(step(edge, float(-2.0 + pad)));
      const inBed = step(bed, float(5.6 + pad));
      let blocked = max(max(ring, diag), inBed);
      if (p.hasCourt) {
        const cy = abs(lp.y.sub(p.courtY));
        const inCourt = step(ax, float(13.0 + pad)).mul(step(cy, float(8.0 + pad)));
        blocked = max(blocked, inCourt);
      }
      ok = ok.mul(float(1).sub(inside.mul(blocked)));
    }
    return ok;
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
 * Bake the `RGBA8` grass mask straight from Curbside's own `IslandField`,
 * `map.surfaces`, `graph`, `map.pads`, and `map.lots`.
 */
export function buildCurbsideGrassMask(
  map: CityMapFile,
  field: IslandField,
  graph: RoadGraph,
  lift?: WorldLift | null,
  isCity = false,
): { mask: StylizedGrassMask; heightMap: THREE.DataTexture | null; isRural: boolean; cityParks: ParkRectSpec[] } {
  const worldW = field.cols * field.cell;
  const worldD = field.rows * field.cell;
  const texCap = 512;
  const texW = Math.min(texCap, Math.max(128, Math.round(worldW / 1.4)));
  const texH = Math.min(texCap, Math.max(128, Math.round(worldD / 1.4)));
  const cw = worldW / texW;
  const cd = worldD / texH;
  const minX = field.minX;
  const minZ = field.minZ;
  const isRural = field.rural !== null;
  const cityParks: ParkRectSpec[] = [];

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
      hVar[idx] = Math.floor((Math.sin(wx * 0.27 + wz * 0.43) * 0.5 + 0.5) * 255);
      edge[idx] = 255;

      if (coast <= 1.2) continue;

      if (sand > -1.0) {
        if (sand < 3.6 && coast > 6.5) {
          allow[idx] = 185;
          kind[idx] = Math.round(GRASS_KIND_CODE.beach * 255);
          edge[idx] = Math.round(Math.max(0.25, 1 - Math.max(0, sand) / 3.6) * 255);
        }
        continue;
      }

      if (field.urban) {
        const uCode = field.urban[fi];
        if (uCode > 0) {
          const sk = map.surfaces[uCode - 1]?.kind ?? '';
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
          allow[idx] = 215;
          kind[idx] = Math.round(GRASS_KIND_CODE.verge * 255);
        }
        continue;
      }

      if (!isCity) {
        allow[idx] = 255;
        // Testlake keeps neat mown lawns across park expanses; Low Key & Palmera mix verge/meadow patches.
        if (map.id === 'testlake') {
          const patch = Math.sin(wx * 0.045 + wz * 0.035) * 0.5 + 0.5;
          kind[idx] = Math.round((patch > 0.72 ? GRASS_KIND_CODE.verge : GRASS_KIND_CODE.lawn) * 255);
        } else {
          const patch = Math.sin(wx * 0.055 + wz * 0.041) * 0.5 + 0.5;
          const sub = Math.sin(wx * 0.13 - wz * 0.09 + 1.7) * 0.5 + 0.5;
          const fieldScore = patch * 0.65 + sub * 0.35;
          kind[idx] = Math.round(
            (fieldScore > 0.62 ? GRASS_KIND_CODE.meadow : fieldScore > 0.34 ? GRASS_KIND_CODE.verge : GRASS_KIND_CODE.lawn) * 255,
          );
        }
      }
    }
  }

  // 2. Carve out every road + sidewalk from `graph`, leaving planted boulevard medians green.
  for (const E of graph.edges) {
    const sidewalk = isCity ? 4.0 : 4.2;
    const roadHalf = E.width * 0.5 + sidewalk;
    const medianHalf = E.median > 0.25 ? Math.max(0.6, E.median * 0.5 - 0.1) : -1;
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
            if (kind[idx] === 0 && !isCity && map.id !== 'testlake' && d < roadHalf + 2.6) {
              kind[idx] = Math.round(GRASS_KIND_CODE.verge * 255);
            }
          }
        }
      }
    }
  }

  // 3. Collect exact City park geometries for vertex-level exclusion AND carve the mask raster with safety margin.
  if (isCity) {
    const pad = Math.hypot(cw, cd) * 0.65;
    for (const s of map.surfaces) {
      if (s.kind !== 'park' && s.kind !== 'botanical') continue;
      let sMinX = Infinity, sMaxX = -Infinity, sMinZ = Infinity, sMaxZ = -Infinity;
      for (const [px, pz] of s.poly) {
        if (px < sMinX) sMinX = px; if (px > sMaxX) sMaxX = px;
        if (pz < sMinZ) sMinZ = pz; if (pz > sMaxZ) sMaxZ = pz;
      }
      const pcx = (sMinX + sMaxX) * 0.5, pcz = (sMinZ + sMaxZ) * 0.5;
      const hx = (sMaxX - sMinX) * 0.5, hz = (sMaxZ - sMinZ) * 0.5;
      const seed = s.seed ?? 0.5;
      const hasCourt = s.kind === 'park' && ((seed * 7.13) % 1) < 0.22;
      const courtY = ((seed * 3.31) % 1) < 0.5 ? 15 : -15;
      cityParks.push({ cx: pcx, cz: pcz, hx, hz, hasCourt, courtY });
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
          const onRing = edgeD > -3.4 - pad && edgeD < -1.8 + pad;
          const onDiag = Math.abs(Math.abs(lx) - Math.abs(lz)) < 1.1 + pad && edgeD < -2.0 + pad;
          const onCourt = hasCourt && Math.abs(lx) < 13 + pad && Math.abs(lz - courtY) < 8 + pad;
          if (bed < 5.6 + pad || onRing || onDiag || onCourt) allow[r * texW + c] = 0;
        }
      }
    }
  }

  // 4. Carve out every building footprint (`map.lots`) & paved pad (`map.pads`).
  for (const lot of map.lots) {
    clearOrientedBox(allow, texW, texH, minX, minZ, cw, cd, lot.x, lot.z, lot.w * 0.5 + 0.65, lot.d * 0.5 + 0.65, lot.rot);
  }
  for (const pad of map.pads ?? []) {
    const pw = (pad as { w?: number }).w ?? 4;
    const pd = (pad as { d?: number }).d ?? 4;
    const rot = (pad as { rot?: number }).rot ?? 0;
    clearOrientedBox(allow, texW, texH, minX, minZ, cw, cd, pad.x, pad.z, pw * 0.5 + 0.5, pd * 0.5 + 0.5, rot);
  }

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

  void lift;
  return {
    mask: { texture: maskTex, minX, minZ, width: worldW, depth: worldD },
    heightMap: null,
    isRural,
    cityParks,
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
  reactGround?: ReactingGround | null,
): { grass: StylizedGrass; dispose: () => void } | null {
  if (!wantsCurbsideGrass()) return null;
  const { mask, heightMap, isRural, cityParks } = buildCurbsideGrassMask(map, field, graph, lift, isCity);
  const isLawnTown = isCity || map.id === 'testlake';
  const grass = createStylizedGrass({
    tier: tier as GrassTier,
    mask,
    // Tighten near ring on City & Testlake lawns for ~2x blades/m² with zero extra GPU triangles!
    nearSpanOverride: isLawnTown ? (tier === 'phone' || tier === 'low' ? 8.2 : tier === 'ultra' ? 14.0 : 11.2) : undefined,
    allowThreshold: isCity ? 0.68 : 0.70,
    excludeNode: isCity ? buildCityParkExcludeNode(cityParks) : null,
    heightMap,
    liftNode: lift ? (w: N) => lift.liftNode(w, true) : null,
    groundColorNode: curbsideGrassRootColor(isRural, isCity),
    deformNode: reactGround ? (w: N) => reactGround.sampleDeform(w) : null,
    season: curbsideGrassSeason(map.id),
    baseY: isCity ? 0.064 : 0.03,
    receiveShadow: true,
    painterly: true,
  });
  if (lift) {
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
