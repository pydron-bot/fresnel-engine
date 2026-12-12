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
import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  emissiveMap?: THREE.DataTexture;
}

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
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

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbmTile(u, v, 4, 3, 11);
      const mid = fbmTile(u, v, 16, 2, 29);
      const grit = hash2(x, y, 47);
      const speckle = grit > 0.86 ? 20 : grit < 0.14 ? -14 : (grit - 0.5) * 14;

      // Subtle hairline tar crack network
      const crField = Math.abs(fbmTile(u, v, 6, 3, 73) - 0.5);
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

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ty = y % tile;
    const sy = Math.floor(y / tile);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const tx = x % tile;
      const sx = Math.floor(x / tile);

      const slabVar = (hash2(sx, sy, 91) - 0.5) * 14;
      const macro = fbmTile(u, v, 8, 3, 103);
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

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const patch = fbmTile(u, v, 4, 3, 211);
      const blades = fbmTile(u, v, 32, 2, 223);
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
export function createFacadePbrMaps(seed = 1, size = 512): PbrTextureSet {
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  const emi = new Uint8Array(size * size * 4);

  const cellW = 32; // 16 window columns per 512px tile
  const cellH = 32; // 16 floors per 512px tile

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const cy = Math.floor(y / cellH);
    const ly = y % cellH; // 0..31 within floor
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cx = Math.floor(x / cellW);
      const lx = x % cellW; // 0..31 within bay

      const i = (y * size + x) * 4;
      const wallNoise = fbmTile(u, v, 16, 2, seed * 19 + 5);
      const fine = (hash2(x, y, seed * 31 + 7) - 0.5) * 10;

      // Window bay geometry: recessed glass pane with dark aluminum frame + sill ledge
      const inFrame = lx >= 4 && lx <= 27 && ly >= 6 && ly <= 25;
      const inPane = lx >= 6 && lx <= 25 && ly >= 8 && ly <= 23;
      const isMullion = inPane && (lx === 15 || lx === 16);
      const isSill = lx >= 3 && lx <= 28 && (ly === 26 || ly === 27);
      const isLedge = ly <= 2; // Horizontal floor spandrel cornice seam

      const roomHash = hash2(cx * 3 + Math.floor(cx / 2), cy * 5, seed * 43);
      const lit = roomHash > 0.52;
      const blindDrop = hash2(cx + 11, cy + 7, seed * 59); // 0..1 Venetian blind height

      if (inPane && !isMullion) {
        const py = (ly - 8) / 15; // 0 top .. 1 bottom of pane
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
          emi[i] = 0; emi[i + 1] = 0; emi[i + 2] = 0;
        }
        // Glossy glass roughness (~0.09) + recessed bump
        rgh[i] = rgh[i + 1] = rgh[i + 2] = 24;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 42;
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
