/**
 * Deterministic procedural generator for the shared tileable fine-relief array texture (`src/materials/tileSheet.ts`).
 *
 * Each layer is a standalone square periodic tile (`tileSize x tileSize` RGBA8) for `THREE.DataArrayTexture`:
 *   - R: tangent-space normal X (`128` = flat, `+X` right -> rising right has `nx < 0`)
 *   - G: tangent-space normal Y in **GLB green-up convention** (`128` = flat, `+Y` up = `-V` row -> rising down has `ny > 0`)
 *   - B: signed roughness nudge (`128` = neutral, `0` = -0.35, `255` = +0.35)
 *   - A: normalized surface height (`0` = crevice, `255` = raised peak)
 *
 * Zero Three.js or DOM imports — safe in Node, workers, WebGPU, and WebGL 2.
 */
import { SKIN_MATERIAL_KINDS, type SkinMaterialKind, type SkinMaterialPreset, type TileSheetData } from './types';

export const SKIN_MATERIAL_PRESETS: Readonly<Record<SkinMaterialKind, SkinMaterialPreset>> = {
  knit: {
    kind: 'knit',
    label: 'Knit wool',
    tileIndex: 0,
    tileMeters: 0.055,
    normalStrength: 0.85,
    roughnessDelta: 0.12,
    reliefDepth: 0.008,
  },
  canvas: {
    kind: 'canvas',
    label: 'Light canvas weave',
    tileIndex: 1,
    tileMeters: 0.040,
    normalStrength: 0.45,
    roughnessDelta: 0.08,
    reliefDepth: 0.005,
  },
  leather: {
    kind: 'leather',
    label: 'Pebbled leather',
    tileIndex: 2,
    tileMeters: 0.085,
    normalStrength: 0.72,
    roughnessDelta: -0.06,
    reliefDepth: 0.007,
  },
  skin_pores: {
    kind: 'skin_pores',
    label: 'Skin pores',
    tileIndex: 3,
    tileMeters: 0.028,
    normalStrength: 0.48,
    roughnessDelta: -0.04,
    reliefDepth: 0.003,
  },
  short_fur: {
    kind: 'short_fur',
    label: 'Short fur',
    tileIndex: 4,
    tileMeters: 0.050,
    normalStrength: 0.82,
    roughnessDelta: 0.10,
    reliefDepth: 0.008,
  },
  worn_wood: {
    kind: 'worn_wood',
    label: 'Worn wood',
    tileIndex: 5,
    tileMeters: 0.28,
    normalStrength: 0.85,
    roughnessDelta: 0.06,
    reliefDepth: 0.020,
  },
  cast_iron: {
    kind: 'cast_iron',
    label: 'Cast iron',
    tileIndex: 6,
    tileMeters: 0.13,
    normalStrength: 0.80,
    roughnessDelta: 0.05,
    reliefDepth: 0.014,
  },
  brushed_metal: {
    kind: 'brushed_metal',
    label: 'Brushed metal',
    tileIndex: 7,
    tileMeters: 0.11,
    normalStrength: 0.42,
    roughnessDelta: -0.10,
    reliefDepth: 0.004,
  },
  painted_metal: {
    kind: 'painted_metal',
    label: 'Painted sheet metal',
    tileIndex: 8,
    tileMeters: 0.060,
    normalStrength: 0.12,
    roughnessDelta: -0.02,
    reliefDepth: 0.001,
  },
  none: {
    kind: 'none',
    label: 'Smooth (no relief)',
    tileIndex: -1,
    tileMeters: 1.0,
    normalStrength: 0.0,
    roughnessDelta: 0.0,
    reliefDepth: 0.0,
  },
};

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash2(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const x = ((ix % periodX) + periodX) % periodX;
  const y = ((iy % periodY) + periodY) % periodY;
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const fx = u * px;
  const fy = v * py;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, px, py, seed);
  const b = hash2(ix + 1, iy, px, py, seed);
  const c = hash2(ix, iy + 1, px, py, seed);
  const d = hash2(ix + 1, iy + 1, px, py, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

function tFbm(u: number, v: number, px: number, py: number, seed: number): number {
  return tNoise(u, v, px, py, seed) * 0.54
    + tNoise(u, v, px * 2, py * 2, seed + 17) * 0.29
    + tNoise(u, v, px * 4, py * 4, seed + 41) * 0.17;
}

function voronoiEdge(u: number, v: number, nx: number, ny: number, seed: number): [number, number] {
  const rx = u * nx;
  const ry = v * ny;
  const ix = Math.floor(rx);
  const iy = Math.floor(ry);
  let d1 = 9;
  let d2 = 9;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx + 0.15 + hash2(ix + dx, iy + dy, nx, ny, seed) * 0.70;
      const cy = iy + dy + 0.15 + hash2(ix + dx, iy + dy, nx, ny, seed + 29) * 0.70;
      const d = Math.hypot(rx - cx, ry - cy);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return [d1, d2 - d1];
}

/** Evaluates `[height ∈ 0..1, roughDelta ∈ -1..1]` periodically over `[0, 1)²`. */
function evalTile(kind: SkinMaterialKind, u: number, v: number): [number, number] {
  const tau = Math.PI * 2;
  switch (kind) {
    case 'knit': {
      const cols = 12;
      const rows = 14;
      const cu = (u * cols) % 1;
      const cv = v * rows;
      const half = cu < 0.5 ? cu * 2 : (1 - cu) * 2;
      const loopY = (cv + half * 0.45) % 1;
      const yarn = Math.sin(loopY * Math.PI) * Math.sin(half * Math.PI);
      const twist = 0.08 * Math.sin((cv * 3 + half * 2) * tau);
      const fuzz = (tFbm(u, v, 32, 32, 11) - 0.5) * 0.12;
      const h = clamp01(0.18 + yarn * 0.72 + twist + fuzz);
      return [h, 0.28 - h * 0.36];
    }
    case 'canvas': {
      const threads = 26;
      const fx = u * threads;
      const fy = v * threads;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const warpUp = (ix + iy) % 2 === 0;
      const wProfile = Math.sin(tx * Math.PI) * (warpUp ? 0.85 : 0.45);
      const fProfile = Math.sin(ty * Math.PI) * (warpUp ? 0.45 : 0.85);
      const jitter = (tNoise(u, v, 44, 44, 23) - 0.5) * 0.08;
      const h = clamp01(Math.max(wProfile, fProfile) * 0.68 + 0.16 + jitter);
      return [h, 0.18 - h * 0.20];
    }
    case 'leather': {
      const [d1, edge] = voronoiEdge(u, v, 14, 14, 37);
      const pebble = smooth(0.0, 0.18, edge) * (0.72 + 0.28 * clamp01(1 - d1));
      const micro = tFbm(u, v, 28, 28, 53);
      const h = clamp01(pebble * 0.78 + micro * 0.22);
      return [h, 0.34 - h * 0.52];
    }
    case 'skin_pores': {
      const [d1] = voronoiEdge(u, v, 32, 32, 71);
      const pore = smooth(0.06, 0.22, d1);
      const lineA = Math.abs(Math.sin((u * 12 + v * 7 + tNoise(u, v, 12, 12, 5) * 0.3) * Math.PI));
      const lineB = Math.abs(Math.sin((u * 8 - v * 11 + tNoise(u, v, 12, 12, 9) * 0.3) * Math.PI));
      const mesh = smooth(0.0, 0.18, lineA) * smooth(0.0, 0.18, lineB);
      const h = clamp01(0.28 + pore * 0.48 + mesh * 0.18 + (tFbm(u, v, 48, 48, 83) - 0.5) * 0.08);
      return [h, 0.22 - pore * 0.38];
    }
    case 'short_fur': {
      const tufts = tFbm(u, v, 36, 8, 97);
      const strand = Math.sin((u * 48 + tNoise(u, v, 16, 4, 101) * 1.4) * tau) * 0.5 + 0.5;
      const tip = smooth(0.0, 0.85, (v * 8 + tufts * 0.8) % 1);
      const fine = tNoise(u, v, 64, 16, 113);
      const h = clamp01(0.15 + tufts * 0.40 + strand * tip * 0.35 + fine * 0.10);
      return [h, 0.30 - h * 0.32];
    }
    case 'worn_wood': {
      const plankRow = Math.floor(v * 2);
      const pv = (v * 2) % 1;
      const seam = smooth(0.0, 0.055, Math.min(pv, 1 - pv));
      const warp = tFbm(u, v, 4, 16, 131 + plankRow * 17) * 0.35;
      const ring = Math.sin((v * 26 + warp * 12) * tau) * 0.5 + 0.5;
      const pore = tNoise(u, v, 16, 64, 149);
      const chip = smooth(0.75, 0.92, tFbm(u, v, 12, 24, 163));
      const h = clamp01(seam * (0.42 + ring * 0.34 + pore * 0.20 - chip * 0.24));
      return [h, 0.38 - h * 0.42 + (1 - seam) * 0.35];
    }
    case 'cast_iron': {
      const base = tFbm(u, v, 18, 18, 179);
      const grit = tNoise(u, v, 56, 56, 193);
      const [, edge] = voronoiEdge(u, v, 20, 20, 211);
      const pit = smooth(0.04, 0.14, tFbm(u, v, 10, 10, 223));
      const h = clamp01(0.22 + base * 0.40 + grit * 0.22 + smooth(0.0, 0.16, edge) * 0.14 - (1 - pit) * 0.28);
      return [h, 0.42 - h * 0.48];
    }
    case 'brushed_metal': {
      const streakA = tNoise(u, v, 6, 96, 239);
      const streakB = tNoise(u, v, 12, 192, 251);
      const wave = tNoise(u, v, 3, 24, 263);
      const h = clamp01(0.32 + streakA * 0.38 + streakB * 0.20 + wave * 0.10);
      return [h, -0.30 + (1 - h) * 0.46];
    }
    case 'painted_metal': {
      // Very fine enamel orange peel only: NO Voronoi cells, NO pits, ~1/10th strength of raw cast iron!
      const peelA = tNoise(u, v, 24, 24, 277);
      const peelB = tNoise(u, v, 48, 48, 283);
      const h = clamp01(0.50 + (peelA - 0.5) * 0.22 + (peelB - 0.5) * 0.12);
      return [h, (0.50 - h) * 0.16];
    }
    case 'none':
      return [0.5, 0.0];
  }
}

/**
 * Generates the shared multi-layer tileable array texture data (`tileSize` defaults to `256`).
 * Stores normals in **GLB green-up convention** (`nx = -dx/inv`, `ny = +dy/inv` for row-down arrays).
 */
export function generateSharedTileSheet(tileSize = 256): TileSheetData {
  const layers = SKIN_MATERIAL_KINDS.length;
  const sliceBytes = tileSize * tileSize * 4;
  const rgba = new Uint8Array(sliceBytes * layers);
  const hBuf = new Float32Array(tileSize * tileSize);
  const rBuf = new Float32Array(tileSize * tileSize);

  const slopes: Readonly<Record<Exclude<SkinMaterialKind, 'none'>, number>> = {
    knit: 3.6,
    canvas: 1.8,
    leather: 3.1,
    skin_pores: 2.0,
    short_fur: 3.4,
    worn_wood: 4.0,
    cast_iron: 3.6,
    brushed_metal: 1.9,
    // ~1/10th slope of cast_iron — subtle painted enamel orange peel without leather-like cracking!
    painted_metal: 0.36,
  };

  for (let idx = 0; idx < layers; idx++) {
    const kind = SKIN_MATERIAL_KINDS[idx];
    const layerOffset = idx * sliceBytes;

    for (let y = 0; y < tileSize; y++) {
      const v = y / tileSize;
      for (let x = 0; x < tileSize; x++) {
        const u = x / tileSize;
        const [h, rd] = evalTile(kind, u, v);
        const k = y * tileSize + x;
        hBuf[k] = h;
        rBuf[k] = rd;
      }
    }

    const slope = slopes[kind];
    for (let y = 0; y < tileSize; y++) {
      const ym = (y - 1 + tileSize) % tileSize;
      const yp = (y + 1) % tileSize;
      for (let x = 0; x < tileSize; x++) {
        const xm = (x - 1 + tileSize) % tileSize;
        const xp = (x + 1) % tileSize;
        // GLB green-up tangent space: row `y` increases downward (`-Y`), so top slope (`dh/dy > 0`) faces UP (`ny > 0`).
        const dx = (hBuf[y * tileSize + xp] - hBuf[y * tileSize + xm]) * slope;
        const dy = (hBuf[yp * tileSize + x] - hBuf[ym * tileSize + x]) * slope;
        const inv = 1 / Math.hypot(dx, dy, 1);
        const nx = -dx * inv;
        const ny = dy * inv;
        const dst = layerOffset + (y * tileSize + x) * 4;
        rgba[dst + 0] = Math.round(clamp01(nx * 0.5 + 0.5) * 255);
        rgba[dst + 1] = Math.round(clamp01(ny * 0.5 + 0.5) * 255);
        rgba[dst + 2] = Math.round(clamp01(0.5 + rBuf[y * tileSize + x] * 0.5) * 255);
        rgba[dst + 3] = Math.round(clamp01(hBuf[y * tileSize + x]) * 255);
      }
    }
  }

  return { layers, tileSize, width: tileSize, height: tileSize, rgba };
}

/**
 * Computes the edge discontinuity (mean absolute normal difference across left/right & top/bottom borders)
 * for one layer in the array texture, verifying periodic seamlessness.
 */
export function measureTileSeamError(sheet: TileSheetData, kind: Exclude<SkinMaterialKind, 'none'>): number {
  const idx = SKIN_MATERIAL_PRESETS[kind].tileIndex;
  const s = sheet.tileSize;
  const off = idx * s * s * 4;
  let sum = 0;
  for (let i = 0; i < s; i++) {
    const lx = off + (i * s) * 4;
    const rx = off + (i * s + (s - 1)) * 4;
    const ty = off + i * 4;
    const by = off + ((s - 1) * s + i) * 4;
    sum += Math.abs(sheet.rgba[lx] - sheet.rgba[rx]) + Math.abs(sheet.rgba[lx + 1] - sheet.rgba[rx + 1]);
    sum += Math.abs(sheet.rgba[ty] - sheet.rgba[by]) + Math.abs(sheet.rgba[ty + 1] - sheet.rgba[by + 1]);
  }
  return sum / (s * 4 * 255);
}
