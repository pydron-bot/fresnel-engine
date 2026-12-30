/**
 * Motel room furnishings built by rule (`src/experimental/furnishings/motel.ts`):
 *   `bed`, `night_table`, `lamp`, `television`, `curtain`, `rug`, `bath`.
 * Zero Three.js / DOM imports.
 */
import { PartBuilder, mulberry32 } from './geo';
import { FURNISHING_LAYOUT_SPECS, type FurnishingSpec, type FurnishPart, type GeneratedFurnishing } from './types';

const QUILT_COLS = [0x355c6e, 0x7c4338, 0x4b6344, 0x6e5c4a, 0x4a486e] as const;
const SHADE_COLS = [0xf2e4c8, 0xe8d5b0, 0xebd9c5] as const;

function packParts(list: { id: string; recipeId: string; colorHex?: number; roughnessOverride?: number; metalnessOverride?: number; emissiveHex?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number; b: PartBuilder }[]): FurnishPart[] {
  return list.map(({ b, ...meta }) => ({ ...meta, arrays: b.build() }));
}

function sumTris(parts: readonly FurnishPart[]): number {
  let t = 0; for (const p of parts) t += p.arrays.triangleCount; return t;
}

export function buildBed(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 7331 + 17);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 1 : 2;
  const w = spec.width ?? (rng() > 0.5 ? 1.56 : 1.38); // queen / full
  const d = spec.depth ?? 2.04;
  const h = spec.height ?? (1.06 + rng() * 0.16);
  const quiltCol = QUILT_COLS[Math.floor(rng() * QUILT_COLS.length)];
  const woodId = rng() > 0.35 ? 'wood_oiled' : 'wood_raw';

  const wood = new PartBuilder();
  const mattress = new PartBuilder();
  const quilt = new PartBuilder();
  const pillows = new PartBuilder();

  // Paneled headboard with recessed center inset & rounded cornice cap!
  wood.roundedBox(0, h * 0.52, -d * 0.5 + 0.04, w + 0.12, h, 0.075, 0.018, segs);
  wood.roundedBox(0, h + 0.01, -d * 0.5 + 0.045, w + 0.18, 0.055, 0.105, 0.016, 1);
  // Base bedframe + short solid feet
  wood.roundedBox(0, 0.24, 0, w + 0.06, 0.22, d, 0.016, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    wood.rod(sx * (w * 0.46), 0.16, sz * (d * 0.46), sx * (w * 0.46), 0, sz * (d * 0.46), 0.036, 0.026, 8);
  }
  // Thick rounded mattress with rolled top crown
  mattress.roundedBox(0, 0.47, 0.02, w - 0.02, 0.26, d - 0.08, 0.055, segs);
  // Draped folded quilt/duvet overhanging the mattress foot & flanks
  quilt.roundedBox(0, 0.50, 0.28, w + 0.05, 0.26, d * 0.72, 0.060, segs);
  // Turned-down top cuff blanket fold across middle
  mattress.roundedBox(0, 0.61, -0.34, w + 0.02, 0.06, 0.24, 0.025, segs);
  // Two plush tilted pillows!
  const pCount = w > 1.5 ? 2 : 2;
  for (let i = 0; i < pCount; i++) {
    const px = ((i + 0.5) / pCount - 0.5) * (w - 0.20);
    pillows.pillow(px, 0.67, -d * 0.34, (w * 0.44), 0.19, 0.42, lod === 'far' ? 4 : 6, -0.22, (rng() - 0.5) * 0.10);
  }

  const parts = packParts([
    { id: 'wood', recipeId: woodId, b: wood },
    { id: 'mattress', recipeId: 'cotton', colorHex: 0xeee9df, b: mattress },
    { id: 'quilt', recipeId: 'wool', colorHex: quiltCol, b: quilt },
    { id: 'pillows', recipeId: 'cotton', colorHex: 0xf6f2ea, b: pillows },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'bed', seed: spec.seed, styleName: w > 1.5 ? 'Queen Motel' : 'Full Double', lod,
    dimensions: [w + 0.12, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.bed.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.bed.wallContact,
    parts, totalTriangles: tri, weightKg: 68, soundMaterial: 'fabric',
    collisionBox: { center: [0, 0.52, 0], halfExtents: [w * 0.5, 0.52, d * 0.5] },
    anchors: [{ role: 'sleep', position: [0, 0.62, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildNightTable(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 4817 + 23);
  const lod = spec.lod ?? 'close';
  const w = spec.width ?? (0.48 + rng() * 0.12);
  const d = spec.depth ?? 0.42;
  const h = spec.height ?? (0.56 + rng() * 0.08);
  const woodId = rng() > 0.3 ? 'wood_oiled' : 'wood_painted';
  const drawers = rng() > 0.45 ? 2 : 1;

  const wood = new PartBuilder();
  const hardware = new PartBuilder();

  // Overhanging chamfered top slab
  wood.roundedBox(0, h - 0.018, 0, w + 0.04, 0.036, d + 0.04, 0.012, 2);
  // Carcass flush underneath top slab (zero floating gap!) + lower open shelf on 1-drawer variant
  const cH = drawers === 2 ? h * 0.62 : h * 0.30;
  const cY = h - 0.036 - cH * 0.5;
  wood.roundedBox(0, cY, 0, w, cH, d, 0.012, 1);
  if (drawers === 1) {
    wood.roundedBox(0, 0.22, 0, w - 0.04, 0.028, d - 0.04, 0.008, 1);
  }
  // Raised drawer fronts & horizontal brass pull bars
  for (let i = 0; i < drawers; i++) {
    const dy = drawers === 2 ? (cY - cH * 0.24 + i * cH * 0.48) : cY;
    wood.roundedBox(0, dy, d * 0.5 + 0.01, w - 0.05, drawers === 2 ? cH * 0.42 : cH * 0.78, 0.024, 0.008, 1);
    hardware.rod(-0.075, dy, d * 0.5 + 0.042, 0.075, dy, d * 0.5 + 0.042, 0.008, 0.008, 8);
    hardware.rod(-0.055, dy, d * 0.5 + 0.042, -0.055, dy, d * 0.5 + 0.018, 0.006, 0.006, 6);
    hardware.rod(0.055, dy, d * 0.5 + 0.042, 0.055, dy, d * 0.5 + 0.018, 0.006, 0.006, 6);
  }
  // Splayed midcentury tapered legs extending cleanly all the way up into the carcass base
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    wood.rod(sx * (w * 0.42), cY - cH * 0.45, sz * (d * 0.40), sx * (w * 0.46), 0, sz * (d * 0.44), 0.024, 0.014, 8);
  }

  const parts = packParts([
    { id: 'wood', recipeId: woodId, b: wood },
    { id: 'hardware', recipeId: 'copper_patina', colorHex: 0xd9a84c, metalnessOverride: 0.92, roughnessOverride: 0.20, b: hardware },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'night_table', seed: spec.seed, styleName: drawers === 2 ? 'Two-Drawer Chest' : 'Shelf Nightstand', lod,
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.night_table.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.night_table.wallContact,
    parts, totalTriangles: tri, weightKg: 14, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'place_top', position: [0, h, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildLamp(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6997 + 31);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 12 : 20;
  const h = spec.height ?? (0.52 + rng() * 0.14);
  const shadeCol = SHADE_COLS[Math.floor(rng() * SHADE_COLS.length)];
  const baseCol = [0x4c6b64, 0x8a523b, 0x2f3b48, 0xcabca4][Math.floor(rng() * 4)];
  const brassLamp = rng() > 0.5;

  const base = new PartBuilder();
  const metal = new PartBuilder();
  const shade = new PartBuilder();
  const bulb = new PartBuilder();

  // Lathe-turned urn ceramic or brushed brass pedestal base!
  base.lathe(0, 0, 0, [
    [0.095, 0], [0.095, 0.018], [0.068, 0.04], [0.115, 0.14],
    [0.105, 0.22], [0.045, 0.28], [0.025, 0.31], [0.025, h - 0.18],
  ], segs);
  metal.lathe(0, 0, 0, [[0.10, 0], [0.10, 0.016], [0.02, 0.018]], segs);
  metal.rod(0, h - 0.18, 0, 0, h - 0.08, 0, 0.012, 0.010, 8);
  metal.lathe(0, h - 0.01, 0, [[0.016, 0], [0.008, 0.025], [0.001, 0.032]], 10);
  // Gently flared fabric drum shade + brass trim rings
  const shBot = h - 0.22, shTop = h - 0.015;
  shade.lathe(0, shBot, 0, [[0.175, 0], [0.140, shTop - shBot], [0.136, shTop - shBot], [0.171, 0]], segs);
  metal.torus(0, shBot, 0, 0.173, 0.004, segs, 6);
  metal.torus(0, shTop, 0, 0.138, 0.004, segs, 6);
  bulb.lathe(0, h - 0.14, 0, [[0.004, 0], [0.034, 0.03], [0.030, 0.07], [0.002, 0.085]], 10);

  const parts = packParts([
    { id: 'base', recipeId: brassLamp ? 'copper_patina' : 'ceramic_tile', colorHex: brassLamp ? 0xcfa04c : baseCol, metalnessOverride: brassLamp ? 0.88 : 0.0, roughnessOverride: brassLamp ? 0.26 : 0.18, b: base },
    { id: 'metal', recipeId: 'copper_patina', colorHex: 0xd4a44a, metalnessOverride: 0.92, roughnessOverride: 0.22, b: metal },
    { id: 'shade', recipeId: 'cotton', colorHex: shadeCol, emissiveHex: 0xffc878, emissiveIntensity: 0.45, b: shade },
    { id: 'bulb', recipeId: 'wax', colorHex: 0xfff0cc, emissiveHex: 0xffcf78, emissiveIntensity: 1.5, b: bulb },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'lamp', seed: spec.seed, styleName: brassLamp ? 'Turned Brass Urn' : 'Glazed Ceramic Urn', lod,
    dimensions: [0.35, h, 0.35], clearanceFrontM: FURNISHING_LAYOUT_SPECS.lamp.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.lamp.wallContact,
    parts, totalTriangles: tri, weightKg: 2.8, soundMaterial: 'ceramic',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [0.175, h * 0.5, 0.175] },
    anchors: [{ role: 'place_top', position: [0, 0, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildTelevision(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6133 + 9);
  const retroCrt = rng() > 0.42;
  const w = spec.width ?? (retroCrt ? 0.58 : 0.92);
  const h = spec.height ?? (retroCrt ? 0.48 : 0.58);
  const d = retroCrt ? 0.42 : 0.18;

  const shell = new PartBuilder();
  const screen = new PartBuilder();
  const trim = new PartBuilder();

  if (retroCrt) {
    // Classic wood-grain CRT cabinet with chamfered bezel, curved screen & rotary tuning dials
    shell.roundedBox(0, h * 0.5, -0.02, w, h, d - 0.06, 0.024, 2);
    trim.roundedBox(-0.04, h * 0.5, d * 0.41, w - 0.14, h - 0.08, 0.036, 0.012, 1);
    screen.roundedBox(-0.055, h * 0.5, d * 0.43, w - 0.19, h - 0.13, 0.042, 0.028, 2);
    for (let k = 0; k < 2; k++) {
      trim.lathe(w * 0.37, h * (0.64 - k * 0.18), d * 0.43, [[0.026, 0], [0.024, 0.024], [0.002, 0.026]], 12, Math.PI * 2, 0, Math.PI * 0.5);
    }
    // Rabbit-ear V-antenna
    trim.rod(0, h, -0.05, -0.18, h + 0.30, -0.08, 0.006, 0.004, 6);
    trim.rod(0, h, -0.05, 0.18, h + 0.30, -0.08, 0.006, 0.004, 6);
  } else {
    // Sleek motel flatscreen on sculpted flared pedestal base
    shell.roundedBox(0, 0.014, 0, 0.38, 0.028, 0.22, 0.010, 1);
    shell.rod(0, 0.025, 0, 0, 0.14, 0, 0.028, 0.024, 8);
    shell.roundedBox(0, 0.14 + h * 0.46, 0, w, h * 0.88, 0.042, 0.014, 1);
    screen.roundedBox(0, 0.14 + h * 0.46, 0.022, w - 0.036, h * 0.82, 0.012, 0.004, 1);
    trim.roundedBox(0, 0.14 + h * 0.04, 0.024, w * 0.16, 0.010, 0.010, 0.003, 1);
  }

  const parts = packParts([
    { id: 'shell', recipeId: retroCrt ? 'wood_oiled' : 'plastic_matte', colorHex: retroCrt ? undefined : 0x20242a, b: shell },
    { id: 'screen', recipeId: 'glass_tinted', colorHex: 0x16222c, roughnessOverride: 0.08, metalnessOverride: 0.22, emissiveHex: 0x1d3145, emissiveIntensity: 0.25, b: screen },
    { id: 'trim', recipeId: retroCrt ? 'brushed_aluminum' : 'chrome', b: trim },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'television', seed: spec.seed, styleName: retroCrt ? 'Retro Wood CRT' : 'Slim Flatscreen', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.television.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.television.wallContact,
    parts, totalTriangles: tri, weightKg: retroCrt ? 22 : 9, soundMaterial: 'plastic',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'place_top', position: [0, 0, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildCurtain(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 8111 + 41);
  const lod = spec.lod ?? 'close';
  const w = spec.width ?? (1.42 + rng() * 0.40);
  const h = spec.height ?? (2.15 + rng() * 0.20);
  const col = [0x9e8c72, 0x3b5c62, 0x7c463c, 0xcabca4, 0x54644e][Math.floor(rng() * 5)];
  const pleats = 4 + Math.floor(rng() * 3);

  const fabric = new PartBuilder();
  const rod = new PartBuilder();
  const panelW = w * 0.36;
  // Left & right draped pleated panels framing casement opening
  fabric.pleatedPanel(-w * 0.5 + panelW * 0.52, h - 0.05, 0, panelW, h - 0.05, pleats, 0.048, lod === 'far' ? 12 : 22, 6);
  fabric.pleatedPanel(w * 0.5 - panelW * 0.52, h - 0.05, 0, panelW, h - 0.05, pleats, 0.048, lod === 'far' ? 12 : 22, 6);
  // Brass/steel curtain rod with spherical finials & mounting rings
  rod.rod(-w * 0.56, h - 0.02, 0, w * 0.56, h - 0.02, 0, 0.016, 0.016, 10);
  for (const sx of [-1, 1]) {
    rod.lathe(sx * (w * 0.57), h - 0.02, 0, [[0.008, 0], [0.032, 0.018], [0.034, 0.034], [0.002, 0.052]], 10, Math.PI * 2, 0, 0, sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  }
  for (let i = 0; i < 4; i++) {
    rod.torus(-w * 0.45 + i * 0.14, h - 0.02, 0, 0.024, 0.004, 10, 5, Math.PI * 2, Math.PI * 0.5);
    rod.torus(w * 0.45 - i * 0.14, h - 0.02, 0, 0.024, 0.004, 10, 5, Math.PI * 2, Math.PI * 0.5);
  }

  const parts = packParts([
    { id: 'fabric', recipeId: 'canvas', colorHex: col, roughnessOverride: 0.90, b: fabric },
    { id: 'rod', recipeId: 'copper_patina', colorHex: 0xc99c4c, metalnessOverride: 0.92, roughnessOverride: 0.24, b: rod },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'curtain', seed: spec.seed, styleName: `${pleats}-Pleat Linen Drape`, lod,
    dimensions: [w, h, 0.14], clearanceFrontM: FURNISHING_LAYOUT_SPECS.curtain.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.curtain.wallContact,
    parts, totalTriangles: tri, weightKg: 4.5, soundMaterial: 'fabric',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, 0.08] },
    anchors: [{ role: 'mount_wall', position: [0, h, -0.06], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.6), Math.round(tri * 0.35)],
  };
}

export function buildRug(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 2297 + 37);
  const w = spec.width ?? (1.65 + rng() * 0.55);
  const d = spec.depth ?? (1.10 + rng() * 0.38);
  const mainCols = [0x6f2d2c, 0x2c4b59, 0x4b5c3f, 0x7c5c3e] as const;
  const mainCol = mainCols[Math.floor(rng() * mainCols.length)];

  const outer = new PartBuilder();
  const inner = new PartBuilder();
  const motif = new PartBuilder();
  const fringe = new PartBuilder();

  outer.roundedBox(0, 0.012, 0, w, 0.022, d, 0.010, 2);
  inner.roundedBox(0, 0.016, 0, w - 0.26, 0.020, d - 0.24, 0.008, 1);
  // Geometric diamond/runner center motif
  motif.roundedBox(0, 0.019, 0, w * 0.36, 0.018, d * 0.36, 0.006, 1, 0, Math.PI * 0.25, 0);
  // Delicate fringe tassels along left/right ends
  const tassels = Math.floor(d / 0.09);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < tassels; i++) {
      const z = ((i + 0.5) / tassels - 0.5) * (d - 0.08);
      fringe.rod(sx * (w * 0.5), 0.008, z, sx * (w * 0.5 + 0.06), 0.006, z, 0.006, 0.004, 5);
    }
  }

  const parts = packParts([
    { id: 'border', recipeId: 'wool', colorHex: 0xc9b99b, b: outer },
    { id: 'field', recipeId: 'wool', colorHex: mainCol, b: inner },
    { id: 'motif', recipeId: 'velvet', colorHex: 0xd9a84c, b: motif },
    { id: 'fringe', recipeId: 'cotton', colorHex: 0xe6ddd0, b: fringe },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'rug', seed: spec.seed, styleName: 'Woven Medallion Rug', lod: spec.lod ?? 'close',
    dimensions: [w + 0.12, 0.03, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.rug.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.rug.wallContact,
    parts, totalTriangles: tri, weightKg: 7.5, soundMaterial: 'fabric',
    collisionBox: { center: [0, 0.015, 0], halfExtents: [w * 0.5, 0.015, d * 0.5] },
    anchors: [{ role: 'place_top', position: [0, 0.024, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}

export function buildBath(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 9157 + 11);
  const lod = spec.lod ?? 'close';
  const clawfoot = rng() > 0.45;
  const w = spec.width ?? (1.58 + rng() * 0.12);
  const d = spec.depth ?? 0.76;
  const h = spec.height ?? (clawfoot ? 0.62 : 0.56);
  const rimCol = [0xf2f0ea, 0xe8ecec, 0xf2e8e0][Math.floor(rng() * 3)];

  const tub = new PartBuilder();
  const chrome = new PartBuilder();
  const drain = new PartBuilder();

  // Smooth rounded stadium-oval porcelain tub with deeply curved interior basin & reclined backrest end (`+X`)!
  const baseY = clawfoot ? 0.11 : 0.0;
  const shellH = h - baseY;
  tub.ovalBasin(0, baseY, 0, w, d, shellH, 0.072, lod === 'far' ? 24 : 38, 0.16);
  // Recessed chrome floor drain (flat XZ torus!) & inner wall overflow plate
  drain.lathe(-w * 0.28, baseY + shellH * 0.128, 0, [[0.032, 0], [0.032, 0.008], [0.001, 0.008]], 12);
  chrome.torus(-w * 0.28, baseY + shellH * 0.132, 0, 0.034, 0.007, 12, 6, Math.PI * 2, 0);
  chrome.lathe(-w * 0.40, baseY + shellH * 0.62, 0, [[0.028, 0], [0.028, 0.012], [0.002, 0.014]], 10, Math.PI * 2, 0, 0, -Math.PI * 0.5);

  if (clawfoot) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      chrome.rod(sx * (w * 0.34), 0.15, sz * (d * 0.30), sx * (w * 0.39), 0.01, sz * (d * 0.35), 0.030, 0.020, 8);
      chrome.lathe(sx * (w * 0.39), 0, sz * (d * 0.35), [[0.036, 0], [0.028, 0.028], [0.002, 0.036]], 8);
    }
  }
  // Curved gooseneck chrome faucet spout + hot/cold cross handles!
  chrome.rod(-w * 0.47, h - 0.01, 0, -w * 0.47, h + 0.16, 0, 0.016, 0.015, 10);
  chrome.rod(-w * 0.47, h + 0.16, 0, -w * 0.32, h + 0.14, 0, 0.015, 0.013, 10);
  chrome.rod(-w * 0.32, h + 0.14, 0, -w * 0.32, h + 0.09, 0, 0.013, 0.012, 8);
  for (const sz of [-0.12, 0.12]) {
    chrome.rod(-w * 0.47, h - 0.01, sz, -w * 0.47, h + 0.075, sz, 0.014, 0.012, 8);
    chrome.rod(-w * 0.47, h + 0.075, sz - 0.04, -w * 0.47, h + 0.075, sz + 0.04, 0.007, 0.007, 6);
  }

  const parts = packParts([
    { id: 'porcelain', recipeId: 'ceramic_tile', colorHex: rimCol, roughnessOverride: 0.10, b: tub },
    { id: 'chrome', recipeId: 'chrome', b: chrome },
    { id: 'drain', recipeId: 'brushed_aluminum', colorHex: 0x3b4046, b: drain },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'bath', seed: spec.seed, styleName: clawfoot ? 'Clawfoot Oval Basin' : 'Curved Soaking Tub', lod,
    dimensions: [w, h + 0.16, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.bath.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.bath.wallContact,
    parts, totalTriangles: tri, weightKg: 118, soundMaterial: 'ceramic',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'place_top', position: [0, h, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}
