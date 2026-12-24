/**
 * Procedural Photorealistic Urban PBR Texture Generators (`src/world/urbanTextures.ts`) for Fresnel Engine:
 *  - Pure deterministic `Uint8Array` `DataTexture` generators (works identically in WebGL/WebGPU & Node tests)
 *  - Generates mipmapped, anisotropically-filtered Albedo, Roughness, Bump & Emissive PBR maps for:
 *      1. Aggregate Asphalt (stone grit, tire-wear tracks, tar cracks, matte dry roughness)
 *      2. Poured Concrete Sidewalks (1.8m expansion slab joints, aggregate speckle, curb grime)
 *      3. Urban Park Grass (multi-tone clover/rye variation, subtle mowing bands & soil grain)
 *      4. Architectural Building Facades (glossy tinted glass panes with interior blinds/depth,
 *         dark aluminum mullions, recessed window bump, matte concrete/masonry spandrels & night glow)
 *      5. Soft Car Contact Shadow & Warm Streetlamp Light Pool decals
 */
import { allAtOnce, type Steps } from '../core/steps';
import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  emissiveMap?: THREE.DataTexture;
}

// Fast deterministic integer bit-mix hash (6-8× faster than Math.sin across millions of startup pixels!)
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface CachedPbrPixels {
  width: number;
  height: number;
  alb: Uint8Array;
  rgh: Uint8Array;
  bmp: Uint8Array;
  emi?: Uint8Array;
}

const pbrPixelCache = new Map<string, CachedPbrPixels>();

/**
 * Drop the cached procedural pixels of the bark, foliage and metal sets (kept so a second material of the same kind
 * skips the bake). Textures already made keep their data; the next request bakes again. Call when leaving a city for
 * good (e.g. a single-page app unmounting the game).
 */
export function clearUrbanTextureCache(): void {
  pbrPixelCache.clear();
}

/** How many procedural texture sets are cached (diagnostics, tests). */
export function urbanTextureCacheSize(): number {
  return pbrPixelCache.size;
}

function getCachedPbrSet(
  key: string,
  width: number,
  height: number,
  build: () => { alb: Uint8Array; rgh: Uint8Array; bmp: Uint8Array; emi?: Uint8Array },
): PbrTextureSet {
  let entry = pbrPixelCache.get(key);
  if (!entry) {
    const built = build();
    entry = { width, height, ...built };
    pbrPixelCache.set(key, entry);
  }
  return {
    map: makeDataTex(entry.alb, entry.width, entry.height, true),
    roughnessMap: makeDataTex(entry.rgh, entry.width, entry.height, false),
    bumpMap: makeDataTex(entry.bmp, entry.width, entry.height, false),
    emissiveMap: entry.emi ? makeDataTex(entry.emi, entry.width, entry.height, true) : undefined,
  };
}

function valueNoise2(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}

function fbmTile(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2(u * freq, v * freq, freq, seed + o * 17) * amp;
    norm += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * {@link fbmTile} at every texel of a `size` square tile, `at(x, y)` being `fbmTile(x / size, y / size, …)`: asked row
 * by row, a row's lattice is hashed once and not at each of its texels.
 */
function fbmTexels(size: number, baseFreq: number, octaves: number, seed: number): (x: number, y: number) => number {
  const sum = new Float64Array(size);
  const cell = Array.from({ length: octaves }, () => new Int32Array(size));
  const ease = Array.from({ length: octaves }, () => new Float64Array(size));
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const freq = baseFreq * 2 ** o;
    norm += 0.5 / 2 ** o;
    for (let x = 0; x < size; x++) {
      const at = (x / size) * freq, xi = Math.floor(at), f = at - xi;
      cell[o][x] = xi;
      ease[o][x] = f * f * (3 - 2 * f);
    }
  }
  const above = new Float64Array(baseFreq * 2 ** (octaves - 1) + 1), below = new Float64Array(above.length);
  let row = -1;
  return (x, y) => {
    if (y !== row) {
      row = y;
      sum.fill(0);
      for (let o = 0; o < octaves; o++) {
        const freq = baseFreq * 2 ** o, amp = 0.5 / 2 ** o, k = seed + o * 17;
        const at = (y / size) * freq, yi = Math.floor(at), f = at - yi, v = f * f * (3 - 2 * f);
        for (let c = 0; c <= freq; c++) {
          above[c] = hash2(c % freq, yi, k);
          below[c] = hash2(c % freq, (yi + 1) % freq, k);
        }
        const cells = cell[o], eased = ease[o];
        for (let i = 0; i < size; i++) {
          const c = cells[i], u = eased[i];
          const a = above[c] + (above[c + 1] - above[c]) * u;
          sum[i] += (a + (below[c] + (below[c + 1] - below[c]) * u - a) * v) * amp;
        }
      }
      for (let i = 0; i < size; i++) sum[i] /= norm;
    }
    return sum[x];
  };
}

function makeDataTex(
  data: Uint8Array,
  width: number,
  height: number,
  srgb: boolean,
  repeat = true,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** 256×256 tileable photorealistic aggregate asphalt PBR set (albedo + roughness + bump). */
export function createAsphaltPbrMaps(size = 256): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);

  const noise1 = fbmTexels(size, 4, 3, 11);
  const noise2 = fbmTexels(size, 16, 2, 29);
  const noise3 = fbmTexels(size, 6, 3, 73);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = noise1(x, y);
      const mid = noise2(x, y);
      const grit = hash2(x, y, 47);
      const speckle = grit > 0.86 ? 20 : grit < 0.14 ? -14 : (grit - 0.5) * 14;

      // Subtle hairline tar crack network
      const crField = Math.abs(noise3(x, y) - 0.5);
      const crack = crField < 0.011 ? 1.0 - crField / 0.011 : 0;

      // Subtle bitumen patch darkening
      const baseLum = 44 + macro * 18 + (mid - 0.5) * 12 + speckle - crack * 22;
      const r = Math.max(14, Math.min(110, Math.round(baseLum * 0.98)));
      const g = Math.max(15, Math.min(112, Math.round(baseLum * 1.01)));
      const b = Math.max(18, Math.min(122, Math.round(baseLum * 1.08)));

      // Dry asphalt roughness ~0.82..0.95 (tar cracks slightly glossier ~0.48)
      const roughVal = Math.max(95, Math.min(245, Math.round((0.88 - macro * 0.08 + (grit - 0.5) * 0.08 - crack * 0.35) * 255)));
      const bumpVal = Math.max(0, Math.min(255, Math.round((0.5 + (mid - 0.5) * 0.35 + (grit - 0.5) * 0.45 - crack * 0.4) * 255)));

      const i = (y * size + x) * 4;
      alb[i] = r; alb[i + 1] = g; alb[i + 2] = b; alb[i + 3] = 255;
      rgh[i] = roughVal; rgh[i + 1] = roughVal; rgh[i + 2] = roughVal; rgh[i + 3] = 255;
      bmp[i] = bumpVal; bmp[i + 1] = bumpVal; bmp[i + 2] = bumpVal; bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 256×256 tileable poured concrete sidewalk paving slabs (expansion joints + speckle). */
export function createSidewalkPbrMaps(size = 256): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const tile = size / 4; // 4×4 concrete slabs per tile

  const noise1 = fbmTexels(size, 8, 3, 103);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ty = y % tile;
    const sy = Math.floor(y / tile);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const tx = x % tile;
      const sx = Math.floor(x / tile);

      const slabVar = (hash2(sx, sy, 91) - 0.5) * 14;
      const macro = noise1(x, y);
      const grain = (hash2(x, y, 131) - 0.5) * 11;
      const seam = tx <= 1 || ty <= 1 ? 1 : tx === 2 || ty === 2 ? 0.35 : 0;

      const lum = 136 + slabVar + (macro - 0.5) * 16 + grain - seam * 42;
      const r = Math.max(40, Math.min(210, Math.round(lum * 1.01)));
      const g = Math.max(40, Math.min(210, Math.round(lum * 1.00)));
      const b = Math.max(42, Math.min(215, Math.round(lum * 0.98)));

      const roughVal = Math.max(165, Math.min(248, Math.round((0.86 + (macro - 0.5) * 0.10 + seam * 0.08) * 255)));
      const bumpVal = Math.max(0, Math.min(255, Math.round((0.65 + (grain / 40) - seam * 0.55) * 255)));

      const i = (y * size + x) * 4;
      alb[i] = r; alb[i + 1] = g; alb[i + 2] = b; alb[i + 3] = 255;
      rgh[i] = roughVal; rgh[i + 1] = roughVal; rgh[i + 2] = roughVal; rgh[i + 3] = 255;
      bmp[i] = bumpVal; bmp[i + 1] = bumpVal; bmp[i + 2] = bumpVal; bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 256×256 tileable lush urban park grass PBR set (mowing bands, clover & soil grain). */
export function createGrassPbrMaps(size = 256): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);

  const noise1 = fbmTexels(size, 4, 3, 211);
  const noise2 = fbmTexels(size, 32, 2, 223);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const patch = noise1(x, y);
      const blades = noise2(x, y);
      const fine = hash2(x, y, 239);
      const mowStripe = Math.sin(u * Math.PI * 4) * 0.06;

      // Natural dark olive-emerald urban park turf (never neon green!)
      const gTone = 0.85 + (patch - 0.5) * 0.35 + (blades - 0.5) * 0.25 + mowStripe;
      const soil = patch < 0.28 ? (0.28 - patch) * 1.4 : 0;
      const r = Math.max(22, Math.min(130, Math.round((56 * gTone + soil * 54) + (fine - 0.5) * 12)));
      const g = Math.max(36, Math.min(155, Math.round((84 * gTone + soil * 24) + (fine - 0.5) * 16)));
      const b = Math.max(18, Math.min(100, Math.round((38 * gTone + soil * 14) + (fine - 0.5) * 10)));

      const roughVal = Math.max(190, Math.min(250, Math.round((0.88 + (fine - 0.5) * 0.08) * 255)));
      const bumpVal = Math.max(0, Math.min(255, Math.round((0.45 + (blades - 0.5) * 0.5 + (fine - 0.5) * 0.4) * 255)));

      const i = (y * size + x) * 4;
      alb[i] = r; alb[i + 1] = g; alb[i + 2] = b; alb[i + 3] = 255;
      rgh[i] = roughVal; rgh[i + 1] = roughVal; rgh[i + 2] = roughVal; rgh[i + 3] = 255;
      bmp[i] = bumpVal; bmp[i + 1] = bumpVal; bmp[i + 2] = bumpVal; bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/**
 * 512×512 Photorealistic Architectural Facade PBR Set:
 *  - High-gloss tinted glass windows (`roughness ≈ 0.09`) with interior blinds, room ceiling bands & sky sheen
 *  - Deep recessed aluminum window frames & concrete/masonry spandrel ledges (`bumpMap`)
 *  - Matte weathered stone/concrete wall structure (`roughness ≈ 0.86`) that tints cleanly with vertexColors!
 *  - Black-mortar Emissive map so only lit office/apartment windows glow at dusk & night!
 */
/**
 * `allPanesEmissive` (v6.5.0): every pane carries its room's light in the emissive map (the albedo is unchanged), so
 * a shader decides which windows are lit (`addLivingWindows`); by default only the baked "lit" rooms glow.
 */
export const createFacadePbrMaps = (seed?: number, size?: number, allPanesEmissive?: boolean): PbrTextureSet => allAtOnce(facadePbrSteps(seed, size, allPanesEmissive));

/** {@link createFacadePbrMaps} in small steps. */
export function* facadePbrSteps(seed = 1, size = 512, allPanesEmissive = false): Steps<PbrTextureSet> {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const emi = new Uint8Array(size * size * 4);

  const cellW = 64; // 8 large window bays per 512px tile (~3.25 m bay, 1:1 with Original Curbside)
  const cellH = 64; // 8 full floors per 512px tile (~3.0 m floor height)

  const noise1 = fbmTexels(size, 16, 2, seed * 19 + 5);
  for (let y = 0; y < size; y++) {
    if (y % 128 === 127) yield 'walls and windows';
    const v = y / size;
    const cy = Math.floor(y / cellH);
    const ly = y % cellH; // 0..63 within floor
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cx = Math.floor(x / cellW);
      const lx = x % cellW; // 0..63 within bay

      const i = (y * size + x) * 4;
      const wallNoise = noise1(x, y);
      const fine = (hash2(x, y, seed * 31 + 7) - 0.5) * 10;

      // Large airy window bay (`arts`/`residential` ~0.55×0.60 cell fraction) + stone sill/lintel
      const inFrame = lx >= 10 && lx <= 53 && ly >= 10 && ly <= 50;
      const inPane = lx >= 13 && lx <= 50 && ly >= 13 && ly <= 47;
      const isMullion = inPane && (lx === 31 || lx === 32);
      const isSill = lx >= 8 && lx <= 55 && (ly >= 51 && ly <= 54);
      const isLedge = ly <= 3; // Horizontal floor spandrel cornice seam

      const roomHash = hash2(cx * 3 + Math.floor(cx / 2), cy * 5, seed * 43);
      const lit = roomHash > 0.52;
      const blindDrop = hash2(cx + 11, cy + 7, seed * 59); // 0..1 Venetian blind height

      if (inPane && !isMullion) {
        const py = (ly - 13) / 34; // 0 top .. 1 bottom of pane
        const hasBlind = py < blindDrop * 0.55;
        const blindSlats = hasBlind ? (ly % 2 === 0 ? 0.78 : 0.62) : 1.0;

        if (lit) {
          // Warm interior apartment/office depth: brighter ceiling strip at top, cooler shadow lower down
          const warm = roomHash > 0.72;
          const coolOffice = roomHash > 0.52 && roomHash <= 0.64;
          const ceilingGrad = 1.15 - py * 0.42;
          const k = ceilingGrad * blindSlats;
          const wr = warm ? 245 : coolOffice ? 175 : 228;
          const wg = warm ? 204 : coolOffice ? 222 : 216;
          const wb = warm ? 142 : coolOffice ? 250 : 196;

          // Subtle daytime tinted glass albedo + rich night emissive
          alb[i] = Math.min(255, Math.round(wr * 0.52 * k + 26));
          alb[i + 1] = Math.min(255, Math.round(wg * 0.52 * k + 32));
          alb[i + 2] = Math.min(255, Math.round(wb * 0.56 * k + 40));

          emi[i] = Math.min(255, Math.round(wr * k));
          emi[i + 1] = Math.min(255, Math.round(wg * k));
          emi[i + 2] = Math.min(255, Math.round(wb * k));
        } else {
          // Deep reflective dark architectural glass (sky reflection shines via low roughness!)
          const interiorTone = 24 + (1 - py) * 18 + (roomHash * 14);
          alb[i] = Math.round(interiorTone * 0.85 * blindSlats);
          alb[i + 1] = Math.round(interiorTone * 1.02 * blindSlats);
          alb[i + 2] = Math.round(interiorTone * 1.24 * blindSlats);
          if (allPanesEmissive) {
            // This room's light when a shader turns it on: warm or cool office, from its own hash.
            const tone = hash2(cx + 23, cy + 41, seed * 61);
            const k = (1.15 - py * 0.42) * blindSlats;
            emi[i] = Math.min(255, Math.round((tone > 0.6 ? 245 : tone > 0.3 ? 228 : 175) * k));
            emi[i + 1] = Math.min(255, Math.round((tone > 0.6 ? 204 : tone > 0.3 ? 216 : 222) * k));
            emi[i + 2] = Math.min(255, Math.round((tone > 0.6 ? 142 : tone > 0.3 ? 196 : 250) * k));
          } else {
            emi[i] = 0; emi[i + 1] = 0; emi[i + 2] = 0;
          }
        }
        // Matte-satin glass roughness (~0.44) prevents SSR high-frequency stipple on dark ground-floor panes at night
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 112;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 64;
      } else if (inFrame || isMullion) {
        // Dark anodized aluminum window frame & center mullion
        const mLum = 44 + fine * 0.4;
        alb[i] = Math.round(mLum * 0.96);
        alb[i + 1] = Math.round(mLum);
        alb[i + 2] = Math.round(mLum * 1.08);
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 115;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 105;
        emi[i] = emi[i + 1] = emi[i + 2] = 0;
      } else {
        // Architectural wall cladding (neutral light masonry/concrete so district vertex colors tint cleanly!)
        // Subtle horizontal courses & vertical panel joints
        const brickCourse = (y % 4 === 0) ? -9 : 0;
        const panelJoint = (x % 32 === 0) ? -12 : 0;
        const sillBoost = isSill ? 18 : isLedge ? -18 : 0;
        const lum = Math.max(95, Math.min(238, Math.round(198 + (wallNoise - 0.5) * 28 + fine + brickCourse + panelJoint + sillBoost)));

        alb[i] = lum;
        alb[i + 1] = lum;
        alb[i + 2] = Math.min(242, Math.round(lum * 1.01));
        rgh[i] = rgh[i + 1] = rgh[i + 2] = Math.round((0.86 + (wallNoise - 0.5) * 0.08) * 255);
        bmp[i] = bmp[i + 1] = bmp[i + 2] = isSill ? 245 : isLedge ? 155 : Math.max(120, Math.min(230, Math.round(188 + fine * 2 + brickCourse * 2)));
        emi[i] = emi[i + 1] = emi[i + 2] = 0;
      }

      alb[i + 3] = 255;
      rgh[i + 3] = 255;
      bmp[i + 3] = 255;
      emi[i + 3] = 255;
    }
  }

  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
    emissiveMap: makeDataTex(emi, size, size, true),
  };
}

/** 64×64 soft elliptical contact shadow texture for grounding cars & props onto asphalt. */
export function createContactShadowTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      // Rounded-rectangle distance field matching car footprint
      const qx = Math.max(0, Math.abs(nx) - 0.42);
      const qy = Math.max(0, Math.abs(ny) - 0.52);
      const d = Math.hypot(qx, qy) / 0.55;
      const a = Math.max(0, 1 - d * d);
      const i = (y * size + x) * 4;
      data[i] = 8;
      data[i + 1] = 10;
      data[i + 2] = 16;
      data[i + 3] = Math.round(a * a * 185);
    }
  }
  return makeDataTex(data, size, size, false, false);
}

/** 64×64 soft radial glow texture for warm streetlamp asphalt light pools at night. */
export function createLightPoolTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const r = Math.min(1, Math.hypot(nx, ny));
      const g = Math.pow(1 - r, 2.4);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 224;
      data[i + 2] = 172;
      data[i + 3] = Math.round(g * 220);
    }
  }
  return makeDataTex(data, size, size, true, false);
}

/** 256×256 Downtown sleek glass curtain-wall skyscraper PBR set (tints cleanly with vertexColors). */
/** `allPanesEmissive`: as `createFacadePbrMaps`. */
export function createGlassTowerFacadePbrMaps(seed = 2, size = 256, allPanesEmissive = false): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const emi = new Uint8Array(size * size * 4);
  const cellW = 32; // 8 wide downtown curtain-wall bays per 256px tile (~3.2 m floor, 0.82×0.68 glass)
  const cellH = 32;

  for (let y = 0; y < size; y++) {
    const cy = Math.floor(y / cellH);
    const ly = y % cellH;
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / cellW);
      const lx = x % cellW;
      const i = (y * size + x) * 4;
      const isSpandrel = ly <= 4 || ly >= 27;
      const isMullion = lx <= 1 || lx >= 30;
      const roomHash = hash2(cx * 3, cy * 7, seed * 29 + 11);
      const lit = roomHash > 0.46;

      if (!isSpandrel && !isMullion) {
        const py = (ly - 4) / 23;
        if (lit) {
          const cool = roomHash > 0.68;
          const k = 1.12 - py * 0.36;
          const wr = cool ? 175 : 238;
          const wg = cool ? 225 : 218;
          const wb = cool ? 255 : 178;
          alb[i] = Math.min(255, Math.round(wr * 0.52 * k + 34));
          alb[i + 1] = Math.min(255, Math.round(wg * 0.56 * k + 40));
          alb[i + 2] = Math.min(255, Math.round(wb * 0.64 * k + 50));
          emi[i] = Math.min(255, Math.round(wr * k));
          emi[i + 1] = Math.min(255, Math.round(wg * k));
          emi[i + 2] = Math.min(255, Math.round(wb * k));
        } else {
          const g = 52 + (1 - py) * 32 + roomHash * 22;
          alb[i] = Math.round(g * 0.85);
          alb[i + 1] = Math.round(g * 1.02);
          alb[i + 2] = Math.min(255, Math.round(g * 1.24));
          if (allPanesEmissive) {
            const cool = hash2(cx + 19, cy + 5, seed * 47) > 0.55;
            const k = 1.12 - py * 0.36;
            emi[i] = Math.min(255, Math.round((cool ? 175 : 238) * k));
            emi[i + 1] = Math.min(255, Math.round((cool ? 225 : 218) * k));
            emi[i + 2] = Math.min(255, Math.round((cool ? 255 : 178) * k));
          } else {
            emi[i] = emi[i + 1] = emi[i + 2] = 0;
          }
        }
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 108;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 88;
      } else {
        // Anodized aluminum spandrel / mullion
        const m = isMullion ? 68 : 138 + (hash2(x, y, seed * 13) - 0.5) * 14;
        alb[i] = Math.round(m * 0.96);
        alb[i + 1] = Math.round(m);
        alb[i + 2] = Math.min(255, Math.round(m * 1.08));
        rgh[i] = rgh[i + 1] = rgh[i + 2] = isMullion ? 70 : 120;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = isMullion ? 210 : 175;
        emi[i] = emi[i + 1] = emi[i + 2] = 0;
      }
      alb[i + 3] = rgh[i + 3] = bmp[i + 3] = emi[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
    emissiveMap: makeDataTex(emi, size, size, true),
  };
}

/** 256×256 Old Town weathered running-bond brick & tall sash-window facade PBR set. */
/** `allPanesEmissive`: as `createFacadePbrMaps`. */
export function createBrickFacadePbrMaps(seed = 3, size = 256, allPanesEmissive = false): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const emi = new Uint8Array(size * size * 4);
  const cellW = 32; // 8 tall oldtown sash-window bays per 256px tile (~3.0 m floor, 0.42×0.58 + stone sill/lintel)
  const cellH = 32;

  for (let y = 0; y < size; y++) {
    const cy = Math.floor(y / cellH);
    const ly = y % cellH;
    const brickRow = Math.floor(y / 3);
    const rowOff = (brickRow % 2) * 4;
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / cellW);
      const lx = x % cellW;
      const i = (y * size + x) * 4;

      const inPane = lx >= 9 && lx <= 22 && ly >= 6 && ly <= 24;
      const isFrame = lx >= 7 && lx <= 24 && ly >= 4 && ly <= 26 && !inPane;
      const isSill = lx >= 5 && lx <= 26 && (ly === 27 || ly === 28);
      const isLintel = lx >= 5 && lx <= 26 && (ly === 2 || ly === 3);
      const roomHash = hash2(cx * 5 + 3, cy * 7, seed * 37);
      const lit = roomHash > 0.48;

      if (inPane) {
        const isBar = lx === 15 || lx === 16 || ly === 15;
        if (isBar) {
          alb[i] = 52; alb[i + 1] = 48; alb[i + 2] = 44;
          rgh[i] = rgh[i + 1] = rgh[i + 2] = 150;
          bmp[i] = bmp[i + 1] = bmp[i + 2] = 115;
          emi[i] = emi[i + 1] = emi[i + 2] = 0;
        } else if (lit) {
          const py = (ly - 6) / 18;
          const k = 1.1 - py * 0.35;
          alb[i] = Math.min(255, Math.round(240 * 0.55 * k + 24));
          alb[i + 1] = Math.min(255, Math.round(192 * 0.52 * k + 20));
          alb[i + 2] = Math.min(255, Math.round(126 * 0.48 * k + 18));
          emi[i] = Math.min(255, Math.round(248 * k));
          emi[i + 1] = Math.min(255, Math.round(196 * k));
          emi[i + 2] = Math.min(255, Math.round(118 * k));
          rgh[i] = rgh[i + 1] = rgh[i + 2] = 112;
          bmp[i] = bmp[i + 1] = bmp[i + 2] = 64;
        } else {
          alb[i] = 28; alb[i + 1] = 34; alb[i + 2] = 44;
          if (allPanesEmissive) {
            const k = 1.1 - ((ly - 6) / 18) * 0.35;
            emi[i] = Math.min(255, Math.round(248 * k));
            emi[i + 1] = Math.min(255, Math.round(196 * k));
            emi[i + 2] = Math.min(255, Math.round(118 * k));
          } else {
            emi[i] = emi[i + 1] = emi[i + 2] = 0;
          }
          rgh[i] = rgh[i + 1] = rgh[i + 2] = 112;
          bmp[i] = bmp[i + 1] = bmp[i + 2] = 64;
        }
      } else if (isSill || isLintel) {
        // Carved sandstone sill & lintel
        const st = 212 + (hash2(x, y, 71) - 0.5) * 16;
        alb[i] = Math.round(st); alb[i + 1] = Math.round(st * 0.96); alb[i + 2] = Math.round(st * 0.88);
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 225;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 245;
        emi[i] = emi[i + 1] = emi[i + 2] = 0;
      } else if (isFrame) {
        alb[i] = 64; alb[i + 1] = 58; alb[i + 2] = 54;
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 165;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 110;
        emi[i] = emi[i + 1] = emi[i + 2] = 0;
      } else {
        // Neutral running-bond brick pattern (vertexColors provide brick hue!)
        const bx = (x + rowOff) % 8;
        const by = y % 3;
        const mortar = bx === 0 || by === 0;
        const brickId = hash2(Math.floor((x + rowOff) / 8), brickRow, seed * 17);
        const lum = mortar ? 148 : 178 + (brickId - 0.5) * 44 + (hash2(x, y, 83) - 0.5) * 14;
        alb[i] = Math.max(90, Math.min(242, Math.round(lum * 1.03)));
        alb[i + 1] = Math.max(85, Math.min(238, Math.round(lum * 0.98)));
        alb[i + 2] = Math.max(80, Math.min(234, Math.round(lum * 0.94)));
        rgh[i] = rgh[i + 1] = rgh[i + 2] = mortar ? 242 : 218;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = mortar ? 100 : Math.round(185 + (brickId - 0.5) * 35);
        emi[i] = emi[i + 1] = emi[i + 2] = 0;
      }
      alb[i + 3] = rgh[i + 3] = bmp[i + 3] = emi[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
    emissiveMap: makeDataTex(emi, size, size, true),
  };
}

/** 128×128 Tar-and-gravel rooftop membrane + panel seams PBR set. */
export function createRooftopPbrMaps(size = 128): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const noise1 = fbmTexels(size, 4, 3, 307);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = noise1(x, y);
      const grit = hash2(x, y, 311);
      const seam = (x % 32 === 0 || y % 32 === 0) ? 1 : 0;
      const lum = Math.max(75, Math.min(220, Math.round(155 + (macro - 0.5) * 36 + (grit - 0.5) * 28 - seam * 38)));
      const i = (y * size + x) * 4;
      alb[i] = lum; alb[i + 1] = lum; alb[i + 2] = Math.min(225, Math.round(lum * 1.03)); alb[i + 3] = 255;
      const rv = Math.round((0.86 - seam * 0.15 + (grit - 0.5) * 0.1) * 255);
      rgh[i] = rgh[i + 1] = rgh[i + 2] = rv; rgh[i + 3] = 255;
      const bv = Math.max(0, Math.min(255, Math.round((0.55 + (grit - 0.5) * 0.45 - seam * 0.35) * 255)));
      bmp[i] = bmp[i + 1] = bmp[i + 2] = bv; bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 128×128 Woven striped storefront awning canvas PBR set (tints cleanly with instanceColor!). */
export function createAwningCanvasPbrMaps(size = 128): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stripe = Math.floor(x / 16) % 2 === 0;
      const weave = ((x + y) % 2 === 0 ? 1 : -1) * 6;
      const lum = (stripe ? 242 : 148) + weave + (hash2(x, y, 401) - 0.5) * 8;
      const c = Math.max(90, Math.min(252, Math.round(lum)));
      const i = (y * size + x) * 4;
      alb[i] = alb[i + 1] = alb[i + 2] = c; alb[i + 3] = 255;
      rgh[i] = rgh[i + 1] = rgh[i + 2] = 228; rgh[i + 3] = 255;
      bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.round(128 + weave * 5 + (stripe ? 14 : -14)); bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 128×128 Weathered thermoplastic crosswalk & lane paint PBR set (tire scuffs + grit). */
export function createRoadPaintPbrMaps(size = 128): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const noise1 = fbmTexels(size, 6, 3, 443);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wear = noise1(x, y);
      const grit = hash2(x, y, 449);
      const scuff = wear < 0.34 ? (0.34 - wear) * 1.9 : 0;
      const lum = Math.max(95, Math.min(250, Math.round(234 - scuff * 115 + (grit - 0.5) * 20)));
      const i = (y * size + x) * 4;
      alb[i] = alb[i + 1] = alb[i + 2] = lum; alb[i + 3] = 255;
      const rv = Math.round((0.72 + scuff * 0.22 + (grit - 0.5) * 0.08) * 255);
      rgh[i] = rgh[i + 1] = rgh[i + 2] = rv; rgh[i + 3] = 255;
      bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.round((0.55 + (grit - 0.5) * 0.4 - scuff * 0.25) * 255); bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 128×128 Fissured tree bark PBR set for city tree trunks. */
export function createBarkPbrMaps(size = 128): PbrTextureSet {
  return getCachedPbrSet(`bark:${size}`, size, size, () => {
    const alb = new Uint8Array(size * size * 4);
    const rgh = new Uint8Array(size * size * 4);
    const bmp = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const ridge = fbmTile(u * 3.0, v * 0.75, 4, 3, 503);
        const grain = hash2(x, y, 509);
        const furrow = ridge < 0.42 ? (0.42 - ridge) * 1.8 : 0;
        const lum = Math.max(38, Math.min(185, Math.round(126 + (ridge - 0.5) * 60 - furrow * 65 + (grain - 0.5) * 18)));
        const i = (y * size + x) * 4;
        alb[i] = Math.round(lum * 1.12);
        alb[i + 1] = Math.round(lum * 0.86);
        alb[i + 2] = Math.round(lum * 0.66);
        alb[i + 3] = 255;
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 238; rgh[i + 3] = 255;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.max(0, Math.min(255, Math.round((0.6 + (ridge - 0.5) * 0.7 - furrow * 0.5) * 255))); bmp[i + 3] = 255;
      }
    }
    return { alb, rgh, bmp };
  });
}

/** 128×128 Dappled leaf-cluster foliage micro-detail PBR set (neutral so green/flower tints cleanly!). */
export function createFoliagePbrMaps(size = 128): PbrTextureSet {
  return getCachedPbrSet(`foliage:${size}`, size, size, () => {
    const alb = new Uint8Array(size * size * 4);
    const rgh = new Uint8Array(size * size * 4);
    const bmp = new Uint8Array(size * size * 4);
    const noise1 = fbmTexels(size, 12, 3, 557);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const leaf = noise1(x, y);
        const fine = hash2(x, y, 563);
        const lum = Math.max(105, Math.min(250, Math.round(188 + (leaf - 0.5) * 95 + (fine - 0.5) * 26)));
        const i = (y * size + x) * 4;
        alb[i] = Math.round(lum * 0.96);
        alb[i + 1] = Math.min(255, Math.round(lum * 1.04));
        alb[i + 2] = Math.round(lum * 0.90);
        alb[i + 3] = 255;
        rgh[i] = rgh[i + 1] = rgh[i + 2] = Math.round((0.78 + (fine - 0.5) * 0.14) * 255); rgh[i + 3] = 255;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.max(0, Math.min(255, Math.round((0.5 + (leaf - 0.5) * 0.8 + (fine - 0.5) * 0.3) * 255))); bmp[i + 3] = 255;
      }
    }
    return { alb, rgh, bmp };
  });
}

/** 128×128 Weathered painted metal / brushed gunmetal PBR set (neutral for vertexColors & GLB tinting). */
export function createUrbanMetalPbrMaps(size = 128): PbrTextureSet {
  return getCachedPbrSet(`metal:${size}`, size, size, () => {
    const alb = new Uint8Array(size * size * 4);
    const rgh = new Uint8Array(size * size * 4);
    const bmp = new Uint8Array(size * size * 4);
    const noise1 = fbmTexels(size, 6, 3, 607);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const streak = fbmTile(u * 4, v * 0.5, 4, 2, 601);
        const blotch = noise1(x, y);
        const scratch = hash2(x, y, 613) > 0.96 ? 18 : 0;
        const seam = (x % 64 === 0 || y % 64 === 0) ? -22 : 0;
        const lum = Math.max(150, Math.min(252, Math.round(224 + (streak - 0.5) * 22 + (blotch - 0.5) * 24 + scratch + seam)));
        const i = (y * size + x) * 4;
        alb[i] = alb[i + 1] = alb[i + 2] = lum; alb[i + 3] = 255;
        const rv = Math.max(70, Math.min(220, Math.round((0.46 + (blotch - 0.5) * 0.24 - scratch * 0.008) * 255)));
        rgh[i] = rgh[i + 1] = rgh[i + 2] = rv; rgh[i + 3] = 255;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.max(0, Math.min(255, Math.round(135 + (streak - 0.5) * 45 + seam * 2 + scratch * 2))); bmp[i + 3] = 255;
      }
    }
    return { alb, rgh, bmp };
  });
}

/** 128×128 Woven cotton/denim fabric twill PBR set for characters (neutral albedo so outfit color shines). */
export function createFabricPbrMaps(size = 128): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const noise1 = fbmTexels(size, 4, 2, 653);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const twill = ((x + y) % 4 < 2) ? 1 : -1;
      const fold = noise1(x, y);
      const grain = (hash2(x, y, 659) - 0.5) * 10;
      const lum = Math.max(170, Math.min(250, Math.round(228 + twill * 7 + (fold - 0.5) * 22 + grain)));
      const i = (y * size + x) * 4;
      alb[i] = alb[i + 1] = alb[i + 2] = lum; alb[i + 3] = 255;
      rgh[i] = rgh[i + 1] = rgh[i + 2] = Math.round((0.86 + (fold - 0.5) * 0.08) * 255); rgh[i + 3] = 255;
      bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.round(128 + twill * 32 + grain * 2); bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 128×128 Metallic micro-flake car paint roughness/bump + ribbed rubber tire tread PBR sets. */
export function createCarDetailPbrMaps(size = 128): { paint: PbrTextureSet; tire: PbrTextureSet } {
  const pAlb = new Uint8Array(size * size * 4);
  const pRgh = new Uint8Array(size * size * 4);
  const pBmp = new Uint8Array(size * size * 4);
  const tAlb = new Uint8Array(size * size * 4);
  const tRgh = new Uint8Array(size * size * 4);
  const tBmp = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Metallic flake sparkle on car paint
      const fl = hash2(x, y, 701);
      const sparkle = fl > 0.88 ? 20 : (fl - 0.5) * 10;
      const pl = Math.max(215, Math.min(255, Math.round(244 + sparkle)));
      pAlb[i] = pAlb[i + 1] = pAlb[i + 2] = pl; pAlb[i + 3] = 255;
      pRgh[i] = pRgh[i + 1] = pRgh[i + 2] = Math.round((0.18 + (fl - 0.5) * 0.08) * 255); pRgh[i + 3] = 255;
      pBmp[i] = pBmp[i + 1] = pBmp[i + 2] = Math.round((0.5 + (fl - 0.5) * 0.25) * 255); pBmp[i + 3] = 255;

      // Directional rubber tire tread ribs
      const groove = (y % 8 < 2) || ((x + (y >> 2) * 3) % 16 < 2);
      const tl = groove ? 32 : 58 + (hash2(x, y, 709) - 0.5) * 14;
      tAlb[i] = tAlb[i + 1] = tAlb[i + 2] = Math.round(tl); tAlb[i + 3] = 255;
      tRgh[i] = tRgh[i + 1] = tRgh[i + 2] = groove ? 245 : 212; tRgh[i + 3] = 255;
      tBmp[i] = tBmp[i + 1] = tBmp[i + 2] = groove ? 40 : 210; tBmp[i + 3] = 255;
    }
  }
  return {
    paint: {
      map: makeDataTex(pAlb, size, size, true),
      roughnessMap: makeDataTex(pRgh, size, size, false),
      bumpMap: makeDataTex(pBmp, size, size, false),
    },
    tire: {
      map: makeDataTex(tAlb, size, size, true),
      roughnessMap: makeDataTex(tRgh, size, size, false),
      bumpMap: makeDataTex(tBmp, size, size, false),
    },
  };
}

/** 128×128 Hazard-striped ribbed concrete/steel PBR set for stunt ramps & service bays. */
export function createHazardConcretePbrMaps(size = 128): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const noise1 = fbmTexels(size, 6, 2, 757);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const border = x < 14 || x > size - 15;
      const chevron = ((x + y) % 24) < 12;
      const grit = (hash2(x, y, 751) - 0.5) * 18;
      const rib = (y % 8 === 0) ? -22 : 0;
      const macro = noise1(x, y);
      const i = (y * size + x) * 4;
      if (border && chevron) {
        alb[i] = 232; alb[i + 1] = 166; alb[i + 2] = 28;
      } else if (border) {
        alb[i] = 34; alb[i + 1] = 38; alb[i + 2] = 46;
      } else {
        const lum = Math.max(70, Math.min(185, Math.round(122 + (macro - 0.5) * 32 + grit + rib)));
        alb[i] = lum; alb[i + 1] = Math.round(lum * 1.02); alb[i + 2] = Math.round(lum * 1.08);
      }
      alb[i + 3] = 255;
      rgh[i] = rgh[i + 1] = rgh[i + 2] = Math.round((0.76 + (macro - 0.5) * 0.14) * 255); rgh[i + 3] = 255;
      bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.max(0, Math.min(255, Math.round(140 + rib * 2 + grit * 2))); bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}

/** 128×128 Rippled coastal bay ocean water PBR bump/roughness set. */
export function createOceanRipplePbrMaps(size = 128): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const noise1 = fbmTexels(size, 6, 3, 809);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const w1 = noise1(x, y);
      const w2 = fbmTile(u * 2, v, 10, 2, 811);
      const wave = w1 * 0.65 + w2 * 0.35;
      const i = (y * size + x) * 4;
      alb[i] = Math.round(16 + wave * 24);
      alb[i + 1] = Math.round(42 + wave * 36);
      alb[i + 2] = Math.round(64 + wave * 48);
      alb[i + 3] = 255;
      rgh[i] = rgh[i + 1] = rgh[i + 2] = Math.round((0.12 + (1 - wave) * 0.14) * 255); rgh[i + 3] = 255;
      bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.round(wave * 255); bmp[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
}
