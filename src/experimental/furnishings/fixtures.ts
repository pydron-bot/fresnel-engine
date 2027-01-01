/**
 * Kitchen & bathroom fixtures built by rule (`src/experimental/furnishings/fixtures.ts`):
 *   `sink`, `toilet`, `stove`, `refrigerator`.
 * Origin: centre of footprint, `y = 0` on floor, front facing `+Z`, back at `-Z`.
 * Zero Three.js / DOM imports.
 */
import { PartBuilder, mulberry32 } from './geo';
import { FURNISHING_LAYOUT_SPECS, type FurnishingKind, type FurnishingSpec, type FurnishPart, type GeneratedFurnishing } from './types';

function packParts(list: { id: string; recipeId: string; colorHex?: number; roughnessOverride?: number; metalnessOverride?: number; emissiveHex?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number; b: PartBuilder }[]): FurnishPart[] {
  return list.map(({ b, ...meta }) => ({ ...meta, arrays: b.build() }));
}

function sumTris(parts: readonly FurnishPart[]): number {
  let t = 0; for (const p of parts) t += p.arrays.triangleCount; return t;
}

function layoutOf(kind: FurnishingKind) {
  return FURNISHING_LAYOUT_SPECS[kind];
}

export function buildSink(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6311 + 43);
  const lod = spec.lod ?? 'close';
  const ped = rng() > 0.45;
  const w = spec.width ?? (0.56 + rng() * 0.06);
  const d = spec.depth ?? 0.48;
  const h = spec.height ?? 0.84;

  const porcelain = new PartBuilder();
  const base = new PartBuilder();
  const chrome = new PartBuilder();
  const drain = new PartBuilder();

  if (ped) {
    // Classic flared pedestal bathroom sink
    porcelain.lathe(0, 0, -0.02, [
      [0.145, 0], [0.145, 0.04], [0.105, 0.10], [0.088, 0.24],
      [0.092, 0.56], [0.118, 0.68], [0.14, 0.72],
    ], lod === 'far' ? 10 : 16);
  } else {
    // Vanity cabinet with recessed shaker door & brass pull!
    base.roundedBox(0, 0.34, -0.01, w - 0.04, 0.66, d - 0.06, 0.012, 1);
    base.roundedBox(0, 0.05, 0.01, w - 0.08, 0.10, d - 0.10, 0.008, 1);
    base.roundedBox(-w * 0.22, 0.36, d * 0.5 - 0.032, w * 0.42, 0.50, 0.022, 0.008, 1);
    base.roundedBox(w * 0.22, 0.36, d * 0.5 - 0.032, w * 0.42, 0.50, 0.022, 0.008, 1);
    chrome.rod(-0.04, 0.42, d * 0.5 - 0.005, -0.04, 0.52, d * 0.5 - 0.005, 0.007, 0.007, 6);
    chrome.rod(0.04, 0.42, d * 0.5 - 0.005, 0.04, 0.52, d * 0.5 - 0.005, 0.007, 0.007, 6);
  }
  // Curved smooth oval basin bowl + thick backsplash deck
  porcelain.ovalBasin(0, h - 0.16, 0.01, w, d - 0.04, 0.16, 0.062, lod === 'far' ? 18 : 28, 0.02);
  porcelain.roundedBox(0, h + 0.04, -d * 0.5 + 0.035, w, 0.10, 0.055, 0.014, 1);
  // Recessed drain ring + chrome gooseneck faucet & twin handles
  drain.lathe(0, h - 0.135, 0.02, [[0.030, 0], [0.030, 0.008], [0.001, 0.008]], 12);
  chrome.rod(0, h - 0.01, -d * 0.5 + 0.085, 0, h + 0.14, -d * 0.5 + 0.085, 0.014, 0.013, 10);
  chrome.rod(0, h + 0.14, -d * 0.5 + 0.085, 0, h + 0.16, -d * 0.5 + 0.17, 0.013, 0.011, 10);
  chrome.rod(0, h + 0.16, -d * 0.5 + 0.17, 0, h + 0.10, -d * 0.5 + 0.21, 0.011, 0.010, 8);
  for (const sx of [-0.09, 0.09]) {
    chrome.lathe(sx, h - 0.01, -d * 0.5 + 0.085, [[0.018, 0], [0.014, 0.042], [0.002, 0.05]], 8);
    chrome.rod(sx, h + 0.035, -d * 0.5 + 0.085, sx + Math.sign(sx) * 0.045, h + 0.035, -d * 0.5 + 0.085, 0.006, 0.005, 6);
  }

  const list = [
    { id: 'porcelain', recipeId: 'ceramic_tile', colorHex: 0xf4f3ef, roughnessOverride: 0.10, b: porcelain },
    { id: 'chrome', recipeId: 'chrome', b: chrome },
    { id: 'drain', recipeId: 'brushed_aluminum', colorHex: 0x3b4046, b: drain },
  ];
  if (!ped) list.push({ id: 'vanity', recipeId: rng() > 0.5 ? 'wood_oiled' : 'wood_painted', colorHex: rng() > 0.5 ? 0x6f4a2e : 0x4b636b, roughnessOverride: 0.45, b: base });
  const parts = packParts(list);
  const tri = sumTris(parts);
  const l = layoutOf('sink');
  return {
    kind: 'sink', seed: spec.seed, styleName: ped ? 'Pedestal Porcelain' : 'Shaker Vanity Basin', lod,
    dimensions: [w, h + 0.16, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: ped ? 32 : 41, soundMaterial: 'ceramic',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'use', position: [0, h, d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildToilet(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 7487 + 13);
  const lod = spec.lod ?? 'close';
  const w = spec.width ?? 0.44;
  const d = spec.depth ?? 0.72;
  const h = spec.height ?? 0.80;
  const rimCol = rng() > 0.8 ? 0xe8e0d6 : 0xf4f3ef;

  const porcelain = new PartBuilder();
  const seat = new PartBuilder();
  const chrome = new PartBuilder();

  // Rear cistern tank + overhanging beveled lid
  porcelain.roundedBox(0, 0.57, -d * 0.5 + 0.125, w * 0.90, 0.39, 0.22, 0.028, 2);
  porcelain.roundedBox(0, 0.78, -d * 0.5 + 0.125, w * 0.94, 0.048, 0.24, 0.018, 2);
  // Sculpted flared pedestal base rising into elongated oval bowl (`+Z` front!)
  porcelain.lathe(0, 0.0, 0.04, [
    [0.145, 0.0], [0.150, 0.04], [0.112, 0.15], [0.125, 0.22], [0.135, 0.26],
  ], lod === 'far' ? 12 : 20);
  porcelain.ovalBasin(0, 0.19, 0.08, 0.36, 0.48, 0.22, 0.056, lod === 'far' ? 18 : 28, 0.0);
  // Softly rolled hinged seat ring (horizontal XZ plane — torus default!) & closed lid
  seat.torus(0, 0.415, 0.08, 0.148, 0.022, lod === 'far' ? 16 : 24, 8, Math.PI * 2, 0);
  seat.roundedBox(0, 0.435, 0.08, 0.33, 0.026, 0.40, 0.012, 2);
  // Side flush lever on cistern front-left
  chrome.lathe(-w * 0.38, 0.68, -d * 0.5 + 0.235, [[0.016, 0], [0.014, 0.025], [0.002, 0.028]], 8, Math.PI * 2, 0, Math.PI * 0.5);
  chrome.rod(-w * 0.38, 0.68, -d * 0.5 + 0.258, -w * 0.28, 0.675, -d * 0.5 + 0.262, 0.009, 0.007, 6);

  const parts = packParts([
    { id: 'porcelain', recipeId: 'ceramic_tile', colorHex: rimCol, roughnessOverride: 0.10, b: porcelain },
    { id: 'seat', recipeId: 'plastic_glossy', colorHex: rimCol, roughnessOverride: 0.18, b: seat },
    { id: 'chrome', recipeId: 'chrome', b: chrome },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('toilet');
  return {
    kind: 'toilet', seed: spec.seed, styleName: 'Two-Piece Ceramic', lod,
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 38, soundMaterial: 'ceramic',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'sit', position: [0, 0.44, 0.10], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildStove(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 8219 + 7);
  const lod = spec.lod ?? 'close';
  const w = spec.width ?? 0.82;
  const d = spec.depth ?? 0.68;
  const h = spec.height ?? 0.92;
  const enamelCols = [0xd8d3c6, 0x262a30, 0x8f2e2a, 0x3b5c58];
  const bodyCol = enamelCols[Math.floor(rng() * enamelCols.length)];

  const body = new PartBuilder();
  const iron = new PartBuilder();
  const steel = new PartBuilder();
  const glass = new PartBuilder();

  // Base oven cabinet + recessed toe kick + raised rear control backsplash
  body.roundedBox(0, 0.05, -0.02, w - 0.04, 0.10, d - 0.08, 0.008, 1);
  body.roundedBox(0, 0.48, -0.02, w, 0.78, d - 0.04, 0.018, 2);
  body.roundedBox(0, h + 0.11, -d * 0.5 + 0.045, w, 0.24, 0.075, 0.016, 2);
  // Oven door frame + dark viewing glass + full-width tubular towel handle!
  steel.roundedBox(0, 0.48, d * 0.5 - 0.025, w - 0.06, 0.46, 0.042, 0.014, 1);
  glass.roundedBox(0, 0.47, d * 0.5 - 0.002, w - 0.20, 0.28, 0.016, 0.006, 1);
  steel.rod(-w * 0.36, 0.66, d * 0.5 + 0.045, w * 0.36, 0.66, d * 0.5 + 0.045, 0.014, 0.014, 10);
  for (const sx of [-w * 0.30, w * 0.30]) {
    steel.rod(sx, 0.66, d * 0.5 + 0.045, sx, 0.66, d * 0.5 - 0.01, 0.012, 0.012, 8);
  }
  // 4 cast-iron gas burner grates & brass/steel control knobs across top front fascia
  steel.roundedBox(0, 0.895, -0.01, w, 0.036, d - 0.02, 0.010, 1);
  for (const bx of [-w * 0.25, w * 0.25]) for (const bz of [-0.14, 0.14]) {
    // Horizontal gas burner grate ring (`rotX = 0` keeps torus flat in XZ!)
    iron.torus(bx, 0.922, bz, 0.095, 0.010, lod === 'far' ? 10 : 16, 6, Math.PI * 2, 0);
    iron.rod(bx - 0.11, 0.922, bz, bx + 0.11, 0.922, bz, 0.007, 0.007, 6);
    iron.rod(bx, 0.922, bz - 0.11, bx, 0.922, bz + 0.11, 0.007, 0.007, 6);
    iron.lathe(bx, 0.908, bz, [[0.036, 0], [0.036, 0.014], [0.002, 0.016]], 10);
  }
  for (let i = 0; i < 4; i++) {
    const kx = -w * 0.32 + i * (w * 0.64 / 3);
    steel.lathe(kx, h + 0.10, -d * 0.5 + 0.088, [[0.024, 0], [0.022, 0.026], [0.002, 0.030]], 10, Math.PI * 2, 0, Math.PI * 0.5);
  }

  const parts = packParts([
    { id: 'body', recipeId: 'plastic_glossy', colorHex: bodyCol, roughnessOverride: 0.24, b: body },
    { id: 'steel', recipeId: 'brushed_aluminum', b: steel },
    { id: 'iron', recipeId: 'steel', colorHex: 0x1c1e22, roughnessOverride: 0.72, b: iron },
    { id: 'glass', recipeId: 'glass_tinted', colorHex: 0x12161c, roughnessOverride: 0.08, b: glass },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('stove');
  return {
    kind: 'stove', seed: spec.seed, styleName: '4-Burner Gas Range', lod,
    dimensions: [w, h + 0.22, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 64, soundMaterial: 'metal',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'use', position: [0, h, d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildRefrigerator(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 5569 + 29);
  const retro = rng() > 0.45;
  const w = spec.width ?? 0.75;
  const d = spec.depth ?? 0.75;
  const h = spec.height ?? 1.80;
  const bodyCol = retro
    ? [0x7eb6a8, 0xdccbb0, 0x9b302d, 0x4b6e82][Math.floor(rng() * 4)]
    : [0xcfd4da, 0xe8e5dc, 0x2a2e34][Math.floor(rng() * 3)];

  const shell = new PartBuilder();
  const trim = new PartBuilder();
  const rubber = new PartBuilder();

  // Main rounded insulated body + bottom vent grille
  shell.roundedBox(0, h * 0.5 + 0.03, -0.02, w, h - 0.06, d - 0.06, retro ? 0.075 : 0.022, 2);
  rubber.roundedBox(0, 0.04, 0, w - 0.06, 0.08, d - 0.12, 0.008, 1);
  // Rubber door gasket seam
  rubber.roundedBox(0, h * 0.74, d * 0.5 - 0.04, w - 0.03, h * 0.44, 0.02, 0.006, 1);
  rubber.roundedBox(0, h * 0.28, d * 0.5 - 0.04, w - 0.03, h * 0.44, 0.02, 0.006, 1);
  // Separate rounded freezer & main doors
  shell.roundedBox(0, h * 0.745, d * 0.5 - 0.015, w - 0.016, h * 0.43, 0.065, retro ? 0.045 : 0.016, 2);
  shell.roundedBox(0, h * 0.285, d * 0.5 - 0.015, w - 0.016, h * 0.46, 0.065, retro ? 0.045 : 0.016, 2);
  // Vertical curved chrome handles + retro horizontal brand bar
  const hx = w * 0.36;
  trim.rod(hx, h * 0.62, d * 0.5 + 0.055, hx, h * 0.85, d * 0.5 + 0.055, 0.014, 0.014, 10);
  trim.rod(hx, h * 0.62, d * 0.5 + 0.055, hx, h * 0.62, d * 0.5 + 0.005, 0.011, 0.011, 8);
  trim.rod(hx, h * 0.85, d * 0.5 + 0.055, hx, h * 0.85, d * 0.5 + 0.005, 0.011, 0.011, 8);
  trim.rod(hx, h * 0.26, d * 0.5 + 0.055, hx, h * 0.46, d * 0.5 + 0.055, 0.014, 0.014, 10);
  trim.rod(hx, h * 0.26, d * 0.5 + 0.055, hx, h * 0.26, d * 0.5 + 0.005, 0.011, 0.011, 8);
  trim.rod(hx, h * 0.46, d * 0.5 + 0.055, hx, h * 0.46, d * 0.5 + 0.005, 0.011, 0.011, 8);
  trim.roundedBox(0, h * 0.72, d * 0.5 + 0.022, w * 0.26, 0.032, 0.014, 0.005, 1);

  const parts = packParts([
    { id: 'shell', recipeId: retro ? 'plastic_glossy' : 'brushed_aluminum', colorHex: bodyCol, metalnessOverride: retro ? 0.06 : 0.42, roughnessOverride: retro ? 0.22 : 0.34, b: shell },
    { id: 'trim', recipeId: 'chrome', metalnessOverride: 0.78, roughnessOverride: 0.20, b: trim },
    { id: 'rubber', recipeId: 'tire_rubber', colorHex: 0x202328, b: rubber },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('refrigerator');
  return {
    kind: 'refrigerator', seed: spec.seed, styleName: retro ? 'Rounded 50s Fridge' : 'Brushed Steel Fridge', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 94, soundMaterial: 'metal',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'use', position: [0, 1.0, d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}
