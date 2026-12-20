/**
 * Highlands (8.3): pure, deterministic generation and selection for a streamed upland backdrop north of the Bay.
 *
 * No Three.js, no DOM, no clock, no `Math.random`. Everything is a function of world `x`/`z` (metres), so tiles are
 * seamless by construction and any machine produces the same terrain.
 *
 * Layout (world space, `y = 0` is the Bay land plane):
 *  - Field covers `x in [-xHalf, xHalf]` (2.048 km) and `z in [z0, zEnd]` (z0 = 70, where it meets the Bay land).
 *  - A `TILES_X x TILES_Z` grid of square `tile` tiles. Grid lines are multiples of the tile size from the field
 *    origin, and every LOD uses power-of-two segment counts, so vertices of different LODs always line up.
 *  - Height is 0 for `|x| <= 90` along `z <= 70` (flush with the old Bay land) and sinks to `seaLevel` at the outer
 *    edges so the water takes over.
 *
 * Crack-free LOD: each tile edge carries an "edge LOD" `max(own, neighbour)`. On that edge a finer tile replaces
 * its in-between vertices by linear interpolation of the shared (coarser) samples, so both tiles trace the same
 * polyline. Skirts hide the remaining rasterisation sparkle and transient mismatches while neighbours rebuild.
 */

// ---------------------------------------------------------------------------------------------------------------
// Reusable math
// ---------------------------------------------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Hermite smoothstep; accepts reversed edges (`edge0 > edge1`). */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Integer lattice hash to `[0, 1)`. */
function hash2(ix: number, iz: number, seed = 0): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth (quintic) value noise in `[0, 1)`. */
function valueNoise2(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x),
    iz = Math.floor(z);
  const fx = x - ix,
    fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz, seed),
    b = hash2(ix + 1, iz, seed),
    c = hash2(ix, iz + 1, seed),
    d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal value noise normalised to `[0, 1)`. */
function fbm2(x: number, z: number, octaves: number, seed = 0, lacunarity = 2, gain = 0.5): number {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2(x * f + o * 17.31, z * f - o * 9.77, seed + o * 31);
    norm += amp;
    amp *= gain;
    f *= lacunarity;
  }
  return sum / norm;
}

/** Ridged multifractal in `[0, 1]`: sharp crests where the underlying noise crosses 0.5. */
function ridged2(x: number, z: number, octaves: number, seed = 0): number {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = 1,
    prev = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(valueNoise2(x * f + o * 13.1, z * f + o * 5.3, seed + o * 17) * 2 - 1);
    const r = n * n;
    sum += amp * r * prev;
    norm += amp;
    prev = clamp(r * 1.6, 0.25, 1);
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

/** Small deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Layout and profiles
// ---------------------------------------------------------------------------------------------------------------

export const HIGHLANDS = {
  /** Field starts here; the old Bay land rectangle ends at z = 72. */
  z0: 70,
  xHalf: 1024,
  tile: 256,
  tilesX: 8,
  tilesZ: 3,
  /** Far edge (`z0 + tilesZ * tile`). */
  zEnd: 70 + 3 * 256,
  /** Sea-floor height at the outer edges (below the Bay water plane at y = -0.65). */
  seaLevel: -3,
  /** Skirt depth in metres. */
  skirt: 7,
} as const;

export interface HighlandProfile {
  /** Segments per tile side, indexed by LOD. Powers of two, strictly decreasing. */
  readonly segments: readonly number[];
  /** Nearest-tile-distance thresholds between LOD n and n + 1. */
  readonly lodDistance: readonly number[];
  readonly maxTiles: number;
  readonly range: number;
  /** Tile refinements per `update()` call by the caller (deterministic budget). */
  readonly buildsPerUpdate: number;
  readonly treesPerTile: number;
  readonly rocksPerTile: number;
  /** Highest LOD that receives vegetation instances. */
  readonly vegetationLod: number;
}

export const HIGHLAND_PROFILES: { readonly phone: HighlandProfile; readonly high: HighlandProfile } = {
  phone: {
    segments: [32, 16, 8, 4],
    lodDistance: [76, 160, 270],
    maxTiles: 12,
    range: 382,
    buildsPerUpdate: 1,
    treesPerTile: 192,
    rocksPerTile: 24,
    vegetationLod: 0,
  },
  high: {
    segments: [32, 16, 8, 4],
    lodDistance: [115, 215, 318],
    maxTiles: 12,
    range: 382,
    buildsPerUpdate: 1,
    treesPerTile: 320,
    rocksPerTile: 70,
    vegetationLod: 0,
  },
};

export function highlandProfile(phone: boolean): HighlandProfile {
  return phone ? HIGHLAND_PROFILES.phone : HIGHLAND_PROFILES.high;
}

const SEED = 8301;

// ---------------------------------------------------------------------------------------------------------------
// Height field
// ---------------------------------------------------------------------------------------------------------------

/**
 * Terrain height at world `(x, z)`. Pure and defined for every input.
 *  - `0` for `z <= 70` and `|x| <= 90` (flush with the Bay land, zero slope at the join).
 *  - Foothills rise over ~170 m, a taller ridge belt follows behind (up to roughly 150-200 m).
 *  - Falls to `HIGHLANDS.seaLevel` at the outer x/z edges and beside the Bay shore.
 */
export function highlandHeight(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  if (z < HIGHLANDS.z0) return 0;
  if (Math.abs(x) >= HIGHLANDS.xHalf || z >= HIGHLANDS.zEnd) return HIGHLANDS.seaLevel;
  const dz = z - HIGHLANDS.z0;
  const rise = smoothstep(0, 170, dz);
  const back = smoothstep(60, 460, dz);

  const hills = fbm2(x * 0.0062 + 11.3, z * 0.0062 - 4.7, 4, SEED);
  const macro = fbm2(x * 0.0013 - 3.1, z * 0.0013 + 8.9, 2, SEED + 1);
  const warp = (valueNoise2(x * 0.004, z * 0.004, SEED + 5) - 0.5) * 220;
  const crest = ridged2((x + warp) * 0.0024 + 2.2, z * 0.003 - 1.4, 4, SEED + 2);

  let land = 12 + hills * 48 + Math.pow(crest, 1.5) * (45 + 80 * back) * (0.4 + 0.8 * macro);
  land *= rise;
  // Crags and bumps; scaled by the same ramp so the join stays exactly flat.
  land += (fbm2(x * 0.045, z * 0.045, 3, SEED + 9) - 0.5) * 10 * smoothstep(0, 60, dz) * (0.5 + crest);

  const edgeDistance = Math.min(HIGHLANDS.xHalf - Math.abs(x), HIGHLANDS.zEnd - z);
  const edgeMask = smoothstep(0, 280, edgeDistance);
  // Bay shoreline: land is full-strength for |x| <= 90 at the join and the shore wedge opens up behind it.
  const shoreMask = smoothstep(0, 70, 160 + 3.5 * dz - Math.abs(x));
  const m = edgeMask * shoreMask;
  return HIGHLANDS.seaLevel + (land - HIGHLANDS.seaLevel) * m;
}

interface HighlandSurface {
  h: number;
  nx: number;
  ny: number;
  nz: number;
  /** `tan` of the slope angle (|grad h|). */
  slope: number;
}

/** Height, unit normal and slope at `(x, z)`; `h` may be passed to skip one evaluation. */
function highlandSurface(x: number, z: number, out: HighlandSurface, h?: number): HighlandSurface {
  const e = 1.5;
  const gx = (highlandHeight(x + e, z) - highlandHeight(x - e, z)) / (2 * e);
  const gz = (highlandHeight(x, z + e) - highlandHeight(x, z - e)) / (2 * e);
  const inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
  out.h = h ?? highlandHeight(x, z);
  out.nx = -gx * inv;
  out.ny = inv;
  out.nz = -gz * inv;
  out.slope = Math.hypot(gx, gz);
  return out;
}

export function highlandSlope(x: number, z: number): number {
  return highlandSurface(x, z, { h: 0, nx: 0, ny: 0, nz: 0, slope: 0 }, 0).slope;
}

/** Forest patch density in `[0, 1]`, shared by vertex colours and tree placement so they agree. */
function highlandForestDensity(x: number, z: number): number {
  return smoothstep(0.38, 0.62, fbm2(x * 0.011 + 5, z * 0.011 - 3, 3, SEED + 3));
}

// ---------------------------------------------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------------------------------------------

function linear(hex: number): [number, number, number] {
  const f = (c: number) => Math.pow(c / 255, 2.2);
  return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255)];
}

const C_SAND = linear(0xc8b78a);
const C_SEABED = linear(0x1f6670);
const C_MEADOW = linear(0x6f9a45);
const C_FOREST = linear(0x3a683a);
const C_ALPINE = linear(0x8b9460);
const C_ROCK = linear(0x77746f);
const C_ROCK_PALE = linear(0xa49f94);
const C_HAZE = linear(0x9db6c6);

function mix3(a: readonly number[], b: readonly number[], t: number, out: number[]): number[] {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

/** Linear-space vertex colour: meadow/forest low, alpine grass higher, rock on slopes and crests, sand and sea floor at the water. */
function highlandColor(x: number, z: number, h: number, slope: number, out: number[]): number[] {
  const patch = fbm2(x * 0.02, z * 0.02, 3, SEED + 4);
  const grain = fbm2(x * 0.09 + 7, z * 0.09 - 2, 2, SEED + 6);
  mix3(C_MEADOW, C_FOREST, highlandForestDensity(x, z) * smoothstep(8, 35, h), out);
  mix3(out, C_ALPINE, smoothstep(70, 115, h + (patch - 0.5) * 30), out);
  const rock = Math.max(
    smoothstep(0.5, 0.95, slope + (grain - 0.5) * 0.35),
    smoothstep(125, 165, h + (patch - 0.5) * 20),
  );
  const rockTone = mix3(C_ROCK, C_ROCK_PALE, clamp(grain * 1.4 - 0.2 + h / 400, 0, 1), [0, 0, 0]);
  mix3(out, rockTone, rock, out);
  mix3(out, C_SAND, smoothstep(1.4, 0.2, h) * (1 - rock * 0.7), out);
  mix3(out, C_SEABED, smoothstep(-0.3, -1.2, h), out);
  mix3(out, C_HAZE, smoothstep(200, 820, z) * 0.07, out);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Tile layout and selection
// ---------------------------------------------------------------------------------------------------------------

export interface HighlandTileSpec {
  readonly ix: number;
  readonly iz: number;
  readonly lod: number;
  /** Edge LODs `[north (-z), south (+z), west (-x), east (+x)]`, each `>= lod`; shared with the neighbour. */
  readonly edges: readonly [number, number, number, number];
  /** Stable tile id `ix,iz`. */
  readonly id: string;
  /** Geometry identity: changes whenever the generated mesh would change. */
  readonly key: string;
  /** Distance from the eye to the nearest point of the tile. */
  readonly distance: number;
}

function tileId(ix: number, iz: number): string {
  return ix + ',' + iz;
}

function tileOrigin(ix: number, iz: number): { x0: number; z0: number } {
  return { x0: -HIGHLANDS.xHalf + ix * HIGHLANDS.tile, z0: HIGHLANDS.z0 + iz * HIGHLANDS.tile };
}

function rectDistance(ix: number, iz: number, ex: number, ez: number): number {
  const { x0, z0 } = tileOrigin(ix, iz);
  const dx = Math.max(x0 - ex, 0, ex - (x0 + HIGHLANDS.tile));
  const dz = Math.max(z0 - ez, 0, ez - (z0 + HIGHLANDS.tile));
  return Math.hypot(dx, dz);
}

/** LOD for a nearest-tile distance. */
function lodForDistance(distance: number, profile: HighlandProfile): number {
  let lod = 0;
  while (lod < profile.lodDistance.length && distance >= profile.lodDistance[lod]) lod++;
  return lod;
}

function inGrid(ix: number, iz: number): boolean {
  return ix >= 0 && iz >= 0 && ix < HIGHLANDS.tilesX && iz < HIGHLANDS.tilesZ;
}

/**
 * Tiles to show for an eye position: those within `range`, nearest first (ties by grid order), capped at
 * `maxTiles`. Edge LODs are derived from the same distance rule for every neighbour in the grid, whether or not
 * it is selected, so both sides of a shared edge always agree.
 */
export function selectHighlandTiles(
  eyeX: number,
  eyeZ: number,
  options: { phone: boolean; maxTiles?: number; range?: number },
): HighlandTileSpec[] {
  if (!Number.isFinite(eyeX) || !Number.isFinite(eyeZ)) return [];
  const profile = highlandProfile(options.phone);
  const range = options.range ?? profile.range;
  const cap = Math.max(0, Math.floor(options.maxTiles ?? profile.maxTiles));
  const lodAt = (ix: number, iz: number): number => lodForDistance(rectDistance(ix, iz, eyeX, eyeZ), profile);
  const found: { ix: number; iz: number; d: number }[] = [];
  for (let iz = 0; iz < HIGHLANDS.tilesZ; iz++)
    for (let ix = 0; ix < HIGHLANDS.tilesX; ix++) {
      const d = rectDistance(ix, iz, eyeX, eyeZ);
      if (d <= range) found.push({ ix, iz, d });
    }
  found.sort((a, b) => a.d - b.d || a.iz - b.iz || a.ix - b.ix);
  return found.slice(0, cap).map(({ ix, iz, d }) => {
    const lod = lodForDistance(d, profile);
    const edge = (jx: number, jz: number) => (inGrid(jx, jz) ? Math.max(lod, lodAt(jx, jz)) : lod);
    const edges: [number, number, number, number] = [
      edge(ix, iz - 1),
      edge(ix, iz + 1),
      edge(ix - 1, iz),
      edge(ix + 1, iz),
    ];
    return {
      ix,
      iz,
      lod,
      edges,
      id: tileId(ix, iz),
      key: tileId(ix, iz) + ':' + lod + ':' + edges.join(''),
      distance: d,
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Tile mesh
// ---------------------------------------------------------------------------------------------------------------

export interface HighlandTileMesh {
  /** World-space positions; the first `(segments + 1)^2` vertices are the surface grid (row-major along x), skirts follow. */
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGB. */
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  segments: number;
  vertexCount: number;
  triangleCount: number;
  original: Float32Array;
  /** Surface heights `(segments + 1)^2`, after edge stitching (matches the rendered surface). */
  grid: Float32Array;
  x0: number;
  z0: number;
}

/** Triangle count of a tile (surface + skirts) without building it. */
export function highlandTileTriangles(lod: number, phone: boolean): number {
  const s = highlandProfile(phone).segments[lod];
  return s * s * 2 + s * 8;
}

const SURFACE_TMP: HighlandSurface = { h: 0, nx: 0, ny: 0, nz: 0, slope: 0 };
const COLOR_TMP = [0, 0, 0];

/** Build one tile. Deterministic; cost is bounded by the LOD's segment count. */
export function buildHighlandTile(spec: HighlandTileSpec, phone: boolean): HighlandTileMesh {
  const profile = highlandProfile(phone);
  const S = profile.segments[spec.lod];
  const stride = S + 1;
  const step = HIGHLANDS.tile / S;
  const { x0, z0 } = tileOrigin(spec.ix, spec.iz);
  const top = stride * stride;
  const vertexCount = top + 4 * stride;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const grid = new Float32Array(top);

  for (let j = 0; j < stride; j++)
    for (let i = 0; i < stride; i++) grid[j * stride + i] = highlandHeight(x0 + i * step, z0 + j * step);

  // Normals and colours come from the field itself, so shared border vertices are identical in both tiles.
  for (let j = 0; j < stride; j++)
    for (let i = 0; i < stride; i++) {
      const v = j * stride + i;
      const x = x0 + i * step,
        z = z0 + j * step;
      const s = SURFACE_TMP;
      if (!i || !j || i === S || j === S) highlandSurface(x, z, s, grid[v]);
      else {
        const dx = (grid[v + 1] - grid[v - 1]) / (2 * step),
          dz = (grid[v + stride] - grid[v - stride]) / (2 * step);
        s.h = grid[v];
        s.slope = Math.hypot(dx, dz);
        s.ny = 1 / Math.sqrt(1 + dx * dx + dz * dz);
        s.nx = -dx * s.ny;
        s.nz = -dz * s.ny;
      }
      normals[v * 3] = s.nx;
      normals[v * 3 + 1] = s.ny;
      normals[v * 3 + 2] = s.nz;
      highlandColor(x, z, s.h, s.slope, COLOR_TMP);
      colors[v * 3] = COLOR_TMP[0];
      colors[v * 3 + 1] = COLOR_TMP[1];
      colors[v * 3 + 2] = COLOR_TMP[2];
    }

  const edgeIndex = [
    (t: number) => t, // north: j = 0
    (t: number) => S * stride + t, // south: j = S
    (t: number) => t * stride, // west: i = 0
    (t: number) => t * stride + S, // east: i = S
  ];
  for (let j = 0; j < stride; j++)
    for (let i = 0; i < stride; i++) {
      const v = j * stride + i;
      positions[v * 3] = x0 + i * step;
      positions[v * 3 + 1] = grid[v];
      positions[v * 3 + 2] = z0 + j * step;
    }

  const triangleCount = S * S * 2 + S * 8;
  const indices: Uint16Array | Uint32Array =
    vertexCount < 65536 ? new Uint16Array(triangleCount * 3) : new Uint32Array(triangleCount * 3);
  let n = 0;
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const a = j * stride + i,
        b = a + 1,
        c = a + stride,
        d = c + 1;
      // Counter-clockwise seen from +y.
      indices[n++] = a;
      indices[n++] = c;
      indices[n++] = b;
      indices[n++] = b;
      indices[n++] = c;
      indices[n++] = d;
    }

  // Skirts: duplicate each border vertex, drop it, and bridge outwards.
  const flips = [false, true, true, false];
  for (let k = 0; k < 4; k++) {
    const at = edgeIndex[k];
    const base = top + k * stride;
    for (let t = 0; t <= S; t++) {
      const src = at(t),
        dst = base + t;
      positions[dst * 3] = positions[src * 3];
      positions[dst * 3 + 1] = positions[src * 3 + 1] - HIGHLANDS.skirt;
      positions[dst * 3 + 2] = positions[src * 3 + 2];
      for (let q = 0; q < 3; q++) {
        normals[dst * 3 + q] = normals[src * 3 + q];
        colors[dst * 3 + q] = colors[src * 3 + q];
      }
    }
    for (let t = 0; t < S; t++) {
      const tA = at(t),
        tB = at(t + 1),
        sA = base + t,
        sB = base + t + 1;
      if (flips[k]) {
        indices[n++] = tA;
        indices[n++] = sA;
        indices[n++] = tB;
        indices[n++] = tB;
        indices[n++] = sA;
        indices[n++] = sB;
      } else {
        indices[n++] = tA;
        indices[n++] = tB;
        indices[n++] = sA;
        indices[n++] = tB;
        indices[n++] = sB;
        indices[n++] = sA;
      }
    }
  }

  const mesh = {
    positions,
    normals,
    colors,
    indices,
    segments: S,
    vertexCount,
    triangleCount,
    grid,
    original: grid.slice(),
    x0,
    z0,
  };
  stitchHighland(
    mesh,
    spec.edges.map((e) => profile.segments[e]),
  );
  return mesh;
}

/** Restitch only boundary samples when a neighbour finishes refining. The four
 * counts are the resident segments on -Z, +Z, -X, +X. Missing neighbours use 0. */
export function stitchHighland(mesh: HighlandTileMesh, neighbours: readonly number[]) {
  const { segments: S, grid, original, positions } = mesh;
  const stride = S + 1;
  for (let k = 0; k < 4; k++) {
    const count = neighbours[k] || S;
    const ratio = Math.max(1, S / count);
    const start = k === 1 ? S * stride : k === 3 ? S : 0;
    const step = k < 2 ? 1 : stride;
    for (let i = 1; i < S; i++) {
      const index = start + i * step;
      const r = i % ratio;
      const a = index - r * step;
      const y = r ? lerp(original[a], original[a + ratio * step], r / ratio) : original[index];
      positions[index * 3 + 1] = grid[index] = y;
      positions[(stride * stride + k * stride + i) * 3 + 1] = y - HIGHLANDS.skirt;
    }
  }
}

/** Exact height of the indexed triangle at the sample, clamped to this tile. */
export function tileSurfaceY(tile: HighlandTileMesh, x: number, z: number): number {
  const S = tile.segments;
  const stride = S + 1;
  const step = HIGHLANDS.tile / S;
  const gx = clamp((x - tile.x0) / step, 0, S),
    gz = clamp((z - tile.z0) / step, 0, S);
  const i = Math.min(S - 1, Math.floor(gx)),
    j = Math.min(S - 1, Math.floor(gz));
  const fx = gx - i,
    fz = gz - j;
  const g = tile.grid,
    a = g[j * stride + i],
    b = g[j * stride + i + 1],
    c = g[(j + 1) * stride + i],
    d = g[(j + 1) * stride + i + 1];
  return fx + fz <= 1 ? a + fx * (b - a) + fz * (c - a) : d + (1 - fx) * (c - d) + (1 - fz) * (b - d);
}

// ---------------------------------------------------------------------------------------------------------------
// Vegetation
// ---------------------------------------------------------------------------------------------------------------

const TREE_STRIDE = 5; // x, y, z, height (m), tone 0..1
const ROCK_STRIDE = 5; // x, y, z, size (m), yaw (rad)
/** No vegetation south of this z, so it never overlaps the Bay's own forest and buildings. */
const VEGETATION_MIN_Z = 84;

export interface HighlandVegetation {
  trees: Float32Array;
  rocks: Float32Array;
  treeCount: number;
  rockCount: number;
}

/**
 * Seeded trees and rocks for one tile. Placement is independent of viewer position.
 * Trees favour forest patches on gentle slopes below the tree line; rocks gather on steep slopes and crests.
 * `surfaceY` lets the caller sit instances on the rendered (LOD-dependent) surface instead of the exact field.
 */
export function vegetationForTile(
  ix: number,
  iz: number,
  maxTrees: number,
  maxRocks: number,
  surfaceY: (x: number, z: number) => number = highlandHeight,
): HighlandVegetation {
  const { x0, z0 } = tileOrigin(ix, iz);
  const rng = mulberry32(Math.imul(ix + 1, 7919) ^ Math.imul(iz + 1, 104729) ^ SEED);
  const trees = new Float32Array(Math.max(0, maxTrees) * TREE_STRIDE);
  const rocks = new Float32Array(Math.max(0, maxRocks) * ROCK_STRIDE);
  let treeCount = 0,
    rockCount = 0;
  const s = SURFACE_TMP;

  if (maxTrees > 0) {
    const g = Math.ceil(Math.sqrt(maxTrees * 3));
    const cells = g * g;
    const cell = HIGHLANDS.tile / g;
    for (let k = 0; k < cells; k++) {
      const r1 = rng(),
        r2 = rng(),
        r3 = rng(),
        r4 = rng();
      if (treeCount >= maxTrees) continue; // keep RNG consumption fixed
      const c = (k * 7919) % cells; // decorrelated cell order so truncation has no directional bias
      const x = x0 + ((c % g) + r1) * cell,
        z = z0 + (Math.floor(c / g) + r2) * cell;
      if (z < VEGETATION_MIN_Z) continue;
      const h = highlandHeight(x, z);
      if (h < 4 || h > 118) continue;
      highlandSurface(x, z, s, h);
      if (s.slope > 0.91) continue;
      if (r3 > (0.18 + 0.82 * highlandForestDensity(x, z)) * (1 - smoothstep(89, 118, h))) continue;
      const o = treeCount++ * TREE_STRIDE;
      trees[o] = x;
      trees[o + 1] = surfaceY(x, z);
      trees[o + 2] = z;
      trees[o + 3] = 7 + 10 * r4;
      trees[o + 4] = r3;
    }
  }

  if (maxRocks > 0) {
    const g = Math.ceil(Math.sqrt(maxRocks * 4));
    const cells = g * g;
    const cell = HIGHLANDS.tile / g;
    for (let k = 0; k < cells; k++) {
      const r1 = rng(),
        r2 = rng(),
        r3 = rng(),
        r4 = rng();
      if (rockCount >= maxRocks) break;
      const c = (k * 7919) % cells;
      const x = x0 + ((c % g) + r1) * cell,
        z = z0 + (Math.floor(c / g) + r2) * cell;
      if (z < VEGETATION_MIN_Z) continue;
      const h = highlandHeight(x, z);
      if (h < 2) continue;
      highlandSurface(x, z, s, h);
      if (r3 > smoothstep(0.38, 0.8, s.slope) * 0.9 + 0.05 * smoothstep(15, 60, h)) continue;
      const o = rockCount++ * ROCK_STRIDE;
      rocks[o] = x;
      rocks[o + 1] = surfaceY(x, z);
      rocks[o + 2] = z;
      rocks[o + 3] = 1.6 + 4.2 * r4 * r4;
      rocks[o + 4] = r1 * Math.PI * 2;
    }
  }

  return { trees, rocks, treeCount, rockCount };
}
