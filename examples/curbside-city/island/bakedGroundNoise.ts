/**
 * Hardware-mipmapped seamless noise tile baked once from `worldLight.noise`'s exact 256×256 lattice
 * (Job 113, `high` and `ultra` tiers only; `phone`/`low`/`medium` untouched).
 *
 * Replaces `worldNoiseUvFn`'s software `floor`/`fract`/`3f²-2f³` ALU and `.level(0)` point-level fetches
 * across `island-ground`, `island-paving`, `city-zones`, and `ubCloudShade` with a single hardware
 * bilinear + trilinear-mipmapped `RGBA8` read.
 */
import * as THREE from 'three/webgpu';

/** Lattice side of `worldLight.noise` (`src/world/worldLight.ts`). */
export const NOISE_SIZE = 256;

/** Upsample factor per `worldLight.noise` lattice cell (2× → 512×512, 1.33 MiB with mips). */
const SCALE = 2;
const SIDE = NOISE_SIZE * SCALE; // 512

const NOISE_MASK = NOISE_SIZE - 1;
let cachedLat: Float32Array | null = null;
let cachedTex: THREE.DataTexture | null = null;
let cachedBuildMs = 0;

/** Exact same PCG lattice bytes as `makeWorldNoiseTexture()` (`src/world/worldLight.ts`). */
function buildLattice(): Float32Array {
  if (cachedLat) return cachedLat;
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      let state = (Math.imul(x + 1048576, 1597334677) ^ Math.imul(y + 1048576, 3812015801)) >>> 0;
      state = (Math.imul(state, 747796405) + 2891336453) >>> 0;
      const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
      out[y * NOISE_SIZE + x] = (((word >>> 22) ^ word) >>> 24) / 255;
    }
  }
  cachedLat = out;
  return out;
}

function sampleCubic(lat: Float32Array, px: number, py: number): number {
  const fx0 = Math.floor(px);
  const fy0 = Math.floor(py);
  const fx = px - fx0;
  const fy = py - fy0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = fx0 & NOISE_MASK;
  const y0 = fy0 & NOISE_MASK;
  const x1 = (x0 + 1) & NOISE_MASK;
  const y1 = (y0 + 1) & NOISE_MASK;
  const r0 = y0 * NOISE_SIZE;
  const r1 = y1 * NOISE_SIZE;
  const a = lat[r0 + x0];
  const b = lat[r0 + x1];
  const c = lat[r1 + x0];
  const d = lat[r1 + x1];
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/**
 * Return the shared seamless mipmapped `1024×1024` `RGBA8` noise tile (~5.33 MiB GPU VRAM with mips):
 * - `R`: exact cubic-Hermite `worldNoise(p)` at period `256` (`uv = p / 256`).
 * - `G`: seamless periodic 3-octave fBm (`0.60·n(p) + 0.28·n(2p+17) + 0.12·n(4p+41)`).
 * - `B`: unused (`255`, reserved for optional static surface packs).
 * - `A`: `255`.
 */
export function getBakedGroundNoiseTexture(): THREE.DataTexture {
  if (cachedTex) return cachedTex;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const lat = buildLattice();
  const rgba = new Uint8Array(SIDE * SIDE * 4);
  const invScale = 1 / SCALE;
  for (let y = 0; y < SIDE; y++) {
    const py = y * invScale;
    for (let x = 0; x < SIDE; x++) {
      const px = x * invScale;
      const r = sampleCubic(lat, px, py);
      const g =
        r * 0.6 +
        sampleCubic(lat, px * 2 + 17, py * 2 + 17) * 0.28 +
        sampleCubic(lat, px * 4 + 41, py * 4 + 41) * 0.12;
      const idx = (y * SIDE + x) * 4;
      rgba[idx + 0] = Math.max(0, Math.min(255, Math.round(r * 255)));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      rgba[idx + 2] = 255;
      rgba[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(rgba, SIDE, SIDE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'curbside-baked-ground-noise-1024';
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedBuildMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  cachedTex = tex;
  return tex;
}

/** CPU build time (ms) of the baked tile for reporting. */
export function bakedGroundNoiseBuildMs(): number {
  return cachedBuildMs;
}

/** GPU VRAM footprint (bytes, including mipmap chain) of the baked tile. */
export const BAKED_GROUND_NOISE_BYTES = Math.round(SIDE * SIDE * 4 * (4 / 3));

/** World repeat period (m) of the seamless `islandGrass` high-frequency detail tile. */
export const GRASS_TILE_METERS = 6;
const GRASS_TILE_SIDE = 512;

let cachedGrassTex: THREE.DataTexture | null = null;
let cachedGrassBuildMs = 0;

function samplePeriodic(
  lat: Float32Array, px: number, py: number, periodX: number, periodY: number, seedX = 0, seedY = 0,
): number {
  const fx0 = Math.floor(px);
  const fy0 = Math.floor(py);
  const fx = px - fx0;
  const fy = py - fy0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  let x0 = fx0 % periodX; if (x0 < 0) x0 += periodX;
  let y0 = fy0 % periodY; if (y0 < 0) y0 += periodY;
  const x1 = x0 + 1 === periodX ? 0 : x0 + 1;
  const y1 = y0 + 1 === periodY ? 0 : y0 + 1;
  const lx0 = (x0 + seedX) & NOISE_MASK;
  const ly0 = (y0 + seedY) & NOISE_MASK;
  const lx1 = (x1 + seedX) & NOISE_MASK;
  const ly1 = (y1 + seedY) & NOISE_MASK;
  const r0 = ly0 * NOISE_SIZE;
  const r1 = ly1 * NOISE_SIZE;
  const a = lat[r0 + lx0];
  const b = lat[r0 + lx1];
  const c = lat[r1 + lx0];
  const d = lat[r1 + lx1];
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

function sampleRotBlade(
  lat: Float32Array, u: number, v: number,
  dx: number, dy: number, kAlong: number, kAcross: number,
  seedX: number, seedY: number,
): number {
  // Exact integer basis (dx, dy) and (-dy, dx) guarantees C1 seamless wrap on [0, 1)^2.
  const p1 = (dx * u + dy * v) * kAlong;
  const p2 = (-dy * u + dx * v) * kAcross;
  return samplePeriodic(lat, p1, p2, kAlong, kAcross, seedX, seedY);
}

function smoothstepJS(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Shared seamless mipmapped `512×512 RGBA8` grass micro-detail tile (~1.33 MiB with mips, `6 m` repeat):
 * replaces 13 `ubNoise` fetches + 3 `mat2` rotations in `islandGrass` with 1 hardware-mipmapped fetch.
 * - `R`: `tuft` (`0.6·n(13u) + 0.4·n(28u)`)
 * - `G`: `clover` (`smoothstep(0.45, 0.60, n(39u))`)
 * - `B`: `big` 3-direction blade streaks (`(1.6, 11)`)
 * - `A`: `small` 3-direction blade streaks (`(4, 30)`)
 */
export function getBakedGrassDetailTexture(): THREE.DataTexture {
  if (cachedGrassTex) return cachedGrassTex;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const lat = buildLattice();
  const rgba = new Uint8Array(GRASS_TILE_SIDE * GRASS_TILE_SIDE * 4);
  const inv = 1 / GRASS_TILE_SIDE;
  for (let y = 0; y < GRASS_TILE_SIDE; y++) {
    const v = y * inv;
    for (let x = 0; x < GRASS_TILE_SIDE; x++) {
      const u = x * inv;
      const tuft =
        samplePeriodic(lat, u * 13, v * 13, 13, 13, 5, 5) * 0.6 +
        samplePeriodic(lat, u * 28, v * 28, 28, 28, 9, 9) * 0.4;
      const clover = smoothstepJS(0.45, 0.6, samplePeriodic(lat, u * 39, v * 39, 39, 39, 2, 2));
      let w1 = samplePeriodic(lat, u * 2, v * 2, 2, 2, 21, 21);
      let w2 = samplePeriodic(lat, u * 2, v * 2, 2, 2, 43, 43);
      let w3 = samplePeriodic(lat, u * 2, v * 2, 2, 2, 65, 65);
      w1 = w1 * w1 * w1 * w1;
      w2 = w2 * w2 * w2 * w2;
      w3 = w3 * w3 * w3 * w3;
      const ws = Math.max(w1 + w2 + w3, 1e-6);
      w1 /= ws; w2 /= ws; w3 /= ws;
      // Exact integer-basis directions matching grassTsl: (0.8,0.6), (1,3)/√10, (-0.6,0.8)
      const big =
        w1 * sampleRotBlade(lat, u, v, 4, 3, 2, 13, 11, 17) +
        w2 * sampleRotBlade(lat, u, v, 1, 3, 3, 21, 37, 53) +
        w3 * sampleRotBlade(lat, u, v, -3, 4, 2, 13, 83, 29);
      const small =
        w1 * sampleRotBlade(lat, u, v, 4, 3, 5, 36, 101, 41) +
        w2 * sampleRotBlade(lat, u, v, 1, 3, 8, 57, 131, 79) +
        w3 * sampleRotBlade(lat, u, v, -3, 4, 5, 36, 163, 109);
      const idx = (y * GRASS_TILE_SIDE + x) * 4;
      rgba[idx + 0] = Math.max(0, Math.min(255, Math.round(tuft * 255)));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(clover * 255)));
      rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(big * 255)));
      rgba[idx + 3] = Math.max(0, Math.min(255, Math.round(small * 255)));
    }
  }
  const tex = new THREE.DataTexture(rgba, GRASS_TILE_SIDE, GRASS_TILE_SIDE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'curbside-baked-grass-detail-512';
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedGrassBuildMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  cachedGrassTex = tex;
  return tex;
}

export function bakedGrassDetailBuildMs(): number {
  return cachedGrassBuildMs;
}
