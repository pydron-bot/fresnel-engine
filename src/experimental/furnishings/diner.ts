/**
 * Diner furnishings built by rule (`src/experimental/furnishings/diner.ts`):
 *   `booth`, `counter`, `stool`, `table`, `chair`, `coffee_machine`, `pie_case`, `menu_board`.
 * Zero Three.js / DOM imports.
 */
import { PartBuilder, mulberry32 } from './geo';
import { FURNISHING_LAYOUT_SPECS, type FurnishingSpec, type FurnishPart, type GeneratedFurnishing } from './types';

const DINER_VINYL = [0x9e2328, 0x22686c, 0x2d4e70, 0x8f4e22, 0x6c2432] as const;
const LAMINATE_TOP = [0xe8e0d0, 0xd8ebe8, 0xf2dfc8, 0xcfd6dc] as const;
const WOOD_FINISH = ['wood_oiled', 'wood_raw', 'wood_painted'] as const;

function packParts(list: { id: string; recipeId: string; colorHex?: number; roughnessOverride?: number; metalnessOverride?: number; emissiveHex?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number; b: PartBuilder }[]): FurnishPart[] {
  return list.map(({ b, ...meta }) => ({ ...meta, arrays: b.build() }));
}

function sumTris(parts: readonly FurnishPart[]): number {
  let t = 0; for (const p of parts) t += p.arrays.triangleCount; return t;
}

export function buildDinerBooth(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 7919 + 11);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 1 : 2;
  const w = spec.width ?? (1.18 + rng() * 0.24);
  const d = spec.depth ?? 1.88;
  const h = spec.height ?? (0.98 + rng() * 0.14);
  const vinyl = DINER_VINYL[Math.floor(rng() * DINER_VINYL.length)];
  const topCol = LAMINATE_TOP[Math.floor(rng() * LAMINATE_TOP.length)];
  const woodId = WOOD_FINISH[Math.floor(rng() * 2)];
  const channels = 3 + Math.floor(rng() * 3); // 3–5 tufted leather ribs!

  const base = new PartBuilder();
  const uphol = new PartBuilder();
  const tableTop = new PartBuilder();
  const chrome = new PartBuilder();

  for (const side of [-1, 1]) {
    const zSeat = side * (d * 0.5 - 0.30);
    const zBack = side * (d * 0.5 - 0.08);
    // Solid recessed plinth kick-base
    base.roundedBox(0, 0.16, zSeat, w - 0.04, 0.32, 0.50, 0.015, 1);
    // Padded rolled seat cushion
    uphol.roundedBox(0, 0.40, zSeat - side * 0.02, w, 0.14, 0.54, 0.042, segs);
    // Tufted vertical leather back channels (curved shoulders catching key light!)
    const cw = (w - 0.02) / channels;
    for (let c = 0; c < channels; c++) {
      const cx = (c + 0.5) * cw - (w - 0.02) * 0.5;
      uphol.roundedBox(cx, 0.44 + (h - 0.40) * 0.5, zBack, cw - 0.008, h - 0.40, 0.14, 0.036, segs, -side * 0.06, 0, 0);
    }
    // Rounded hardwood cap rail across top of backrest & outer side cheek panel
    base.roundedBox(0, h + 0.025, zBack, w + 0.03, 0.055, 0.14, 0.018, 1);
    for (const sx of [-1, 1]) {
      base.roundedBox(sx * (w * 0.5 + 0.018), h * 0.46, zSeat + side * 0.08, 0.04, h * 0.92, 0.42, 0.012, 1);
    }
  }

  // Diner laminate tabletop with curved chrome bullnose edge band & flared twin pedestal column!
  const tw = w - 0.06;
  const td = d - 1.14;
  tableTop.roundedBox(0, 0.745, 0, tw, 0.042, td, 0.018, segs);
  chrome.roundedBox(0, 0.745, 0, tw + 0.016, 0.030, td + 0.016, 0.014, 1);
  // Subtle recessed wood core under edge trim keeps laminate visible on top
  tableTop.roundedBox(0, 0.752, 0, tw - 0.004, 0.032, td - 0.004, 0.014, 1);
  // Central flared pedestal column + foot
  chrome.lathe(0, 0, 0, [[0.24, 0.0], [0.24, 0.02], [0.16, 0.05], [0.055, 0.12], [0.055, 0.69], [0.16, 0.72]], lod === 'far' ? 10 : 16);

  const parts = packParts([
    { id: 'base', recipeId: woodId, b: base },
    { id: 'upholstery', recipeId: 'leather', colorHex: vinyl, roughnessOverride: 0.36, b: uphol },
    { id: 'tabletop', recipeId: 'marble', colorHex: topCol, roughnessOverride: 0.22, b: tableTop },
    { id: 'chrome', recipeId: 'chrome', b: chrome },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'booth', seed: spec.seed, styleName: channels >= 5 ? 'Classic Ribbed 50s' : 'Diner Tufted', lod,
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.booth.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.booth.wallContact,
    parts, totalTriangles: tri, weightKg: 82, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [
      { role: 'sit', position: [-w * 0.25, 0.46, d * 0.5 - 0.32], facingYawRad: Math.PI },
      { role: 'sit', position: [w * 0.25, 0.46, -d * 0.5 + 0.32], facingYawRad: 0 },
      { role: 'serve', position: [0, 0.77, 0], facingYawRad: 0 },
    ],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildDinerCounter(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6133 + 3);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 1 : 2;
  const w = spec.width ?? (2.1 + rng() * 0.6);
  const d = spec.depth ?? 0.74;
  const h = spec.height ?? (1.02 + rng() * 0.08);
  const woodId = rng() > 0.4 ? 'wood_oiled' : 'wood_painted';
  const topCol = LAMINATE_TOP[Math.floor(rng() * LAMINATE_TOP.length)];
  const fluted = rng() > 0.35;

  const body = new PartBuilder();
  const top = new PartBuilder();
  const metal = new PartBuilder();
  const kick = new PartBuilder();

  kick.roundedBox(0, 0.06, 0.02, w - 0.04, 0.12, d - 0.16, 0.008, 1);
  body.roundedBox(0, 0.12 + (h - 0.17) * 0.5, -0.02, w - 0.02, h - 0.17, d - 0.14, 0.014, 1);
  if (fluted) {
    const slats = Math.max(8, Math.floor(w / 0.11));
    for (let i = 0; i < slats; i++) {
      const sx = ((i + 0.5) / slats - 0.5) * (w - 0.08);
      body.roundedBox(sx, 0.14 + (h - 0.21) * 0.5, d * 0.5 - 0.085, (w / slats) * 0.58, h - 0.21, 0.032, 0.012, 1);
    }
  }
  // Overhanging rounded bullnose top slab
  top.roundedBox(0, h - 0.024, 0.03, w + 0.06, 0.056, d + 0.04, 0.020, segs);
  // Chrome/brass edge trim & full-length tubular footrail on curved brackets
  metal.roundedBox(0, h - 0.024, 0.03, w + 0.072, 0.028, d + 0.052, 0.012, 1);
  top.roundedBox(0, h - 0.016, 0.03, w + 0.055, 0.044, d + 0.035, 0.014, 1);
  metal.rod(-w * 0.46, 0.20, d * 0.5 + 0.10, w * 0.46, 0.20, d * 0.5 + 0.10, 0.022, 0.022, 12);
  for (const bx of [-w * 0.42, 0, w * 0.42]) {
    metal.rod(bx, 0.20, d * 0.5 + 0.10, bx, 0.20, d * 0.5 - 0.08, 0.016, 0.018, 8);
    metal.rod(bx, 0.20, d * 0.5 + 0.10, bx, 0.01, d * 0.5 + 0.10, 0.016, 0.016, 8);
  }

  const parts = packParts([
    { id: 'kick', recipeId: 'brushed_aluminum', colorHex: 0x3b4048, b: kick },
    { id: 'body', recipeId: woodId, b: body },
    { id: 'top', recipeId: 'marble', colorHex: topCol, roughnessOverride: 0.20, b: top },
    { id: 'metal', recipeId: rng() > 0.5 ? 'chrome' : 'copper_patina', colorHex: rng() > 0.5 ? 0xeef2f6 : 0xcfa24e, metalnessOverride: 0.94, roughnessOverride: 0.16, b: metal },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'counter', seed: spec.seed, styleName: fluted ? 'Fluted Classic' : 'Smooth Panel', lod,
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.counter.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.counter.wallContact,
    parts, totalTriangles: tri, weightKg: 96, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'serve', position: [0, h, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildBarStool(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 4099 + 7);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 10 : 18;
  const h = spec.height ?? (0.72 + rng() * 0.08);
  const seatR = 0.18 + rng() * 0.028;
  const vinyl = DINER_VINYL[Math.floor(rng() * DINER_VINYL.length)];
  const hasBack = rng() > 0.55;

  const chrome = new PartBuilder();
  const cushion = new PartBuilder();

  // Spun flared chrome bell pedestal + tapered shaft + ribbed footrest ring
  chrome.lathe(0, 0, 0, [[0.20, 0.0], [0.20, 0.015], [0.17, 0.04], [0.06, 0.10], [0.032, 0.16], [0.028, h - 0.10], [0.09, h - 0.08]], segs);
  chrome.torus(0, h * 0.36, 0, 0.19, 0.012, segs, 8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    chrome.rod(0, h * 0.36, 0, Math.cos(a) * 0.19, h * 0.36, Math.sin(a) * 0.19, 0.008, 0.008, 6);
  }
  // Thick piped vinyl cushion with subtle dome top
  cushion.lathe(0, h - 0.09, 0, [
    [0.01, 0], [seatR * 0.94, 0], [seatR, 0.02], [seatR * 1.02, 0.065],
    [seatR * 0.96, 0.10], [seatR * 0.72, 0.116], [0.01, 0.12],
  ], segs);
  // Crisp contrasting chrome piping ring around seat seam
  chrome.torus(0, h - 0.02, 0, seatR * 1.01, 0.007, segs, 6);

  if (hasBack) {
    chrome.rod(-0.08, h - 0.07, -seatR + 0.02, -0.10, h + 0.18, -seatR - 0.02, 0.012, 0.011, 8);
    chrome.rod(0.08, h - 0.07, -seatR + 0.02, 0.10, h + 0.18, -seatR - 0.02, 0.012, 0.011, 8);
    cushion.roundedBox(0, h + 0.21, -seatR - 0.01, 0.34, 0.14, 0.06, 0.028, 2);
  }

  const parts = packParts([
    { id: 'chrome', recipeId: 'chrome', b: chrome },
    { id: 'cushion', recipeId: 'leather', colorHex: vinyl, roughnessOverride: 0.34, b: cushion },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'stool', seed: spec.seed, styleName: hasBack ? 'Low-Back Swivel' : '50s Counter Swivel', lod,
    dimensions: [seatR * 2, hasBack ? h + 0.28 : h + 0.03, seatR * 2], clearanceFrontM: FURNISHING_LAYOUT_SPECS.stool.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.stool.wallContact,
    parts, totalTriangles: tri, weightKg: 9.5, soundMaterial: 'metal',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [seatR, h * 0.5, seatR] },
    anchors: [{ role: 'sit', position: [0, h + 0.03, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.6), Math.round(tri * 0.3)],
  };
}

export function buildTable(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 5231 + 19);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 1 : 2;
  const round = rng() > 0.58;
  const w = spec.width ?? (round ? 0.90 + rng() * 0.22 : 1.10 + rng() * 0.45);
  const d = spec.depth ?? (round ? w : 0.78 + rng() * 0.18);
  const h = spec.height ?? 0.75;
  const woodId = WOOD_FINISH[Math.floor(rng() * 2)];
  const topCol = round ? LAMINATE_TOP[Math.floor(rng() * LAMINATE_TOP.length)] : undefined;

  const top = new PartBuilder();
  const base = new PartBuilder();
  const trim = new PartBuilder();

  if (round) {
    top.lathe(0, h - 0.04, 0, [[0.01, 0], [w * 0.5, 0], [w * 0.5, 0.034], [w * 0.49, 0.042], [0.01, 0.042]], lod === 'far' ? 12 : 24);
    trim.torus(0, h - 0.02, 0, w * 0.502, 0.013, 24, 6);
    base.lathe(0, 0, 0, [[0.28, 0], [0.28, 0.024], [0.16, 0.06], [0.045, 0.14], [0.045, h - 0.04], [0.18, h - 0.04]], 14);
  } else {
    top.roundedBox(0, h - 0.022, 0, w, 0.044, d, 0.016, segs);
    base.roundedBox(0, h - 0.075, 0, w - 0.16, 0.068, d - 0.16, 0.008, 1); // recessed apron skirt
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const lx = sx * (w * 0.5 - 0.10), lz = sz * (d * 0.5 - 0.10);
      base.rod(lx, h - 0.05, lz, lx + sx * 0.03, 0, lz + sz * 0.03, 0.032, 0.018, 10);
      trim.rod(lx + sx * 0.028, 0.035, lz + sz * 0.028, lx + sx * 0.03, 0, lz + sz * 0.03, 0.019, 0.019, 8);
    }
  }

  const parts = packParts([
    { id: 'top', recipeId: round ? 'marble' : woodId, colorHex: topCol, roughnessOverride: round ? 0.24 : undefined, b: top },
    { id: 'base', recipeId: round ? 'steel' : woodId, colorHex: round ? 0x262a30 : undefined, b: base },
    { id: 'trim', recipeId: round ? 'chrome' : 'copper_patina', colorHex: round ? 0xeef2f6 : 0xcfa24e, metalnessOverride: 0.94, roughnessOverride: 0.18, b: trim },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'table', seed: spec.seed, styleName: round ? 'Bistro Pedestal' : 'Midcentury Apron', lod,
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.table.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.table.wallContact,
    parts, totalTriangles: tri, weightKg: 28, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'serve', position: [0, h, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.6), Math.round(tri * 0.3)],
  };
}

export function buildChair(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 3571 + 29);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 1 : 2;
  const w = spec.width ?? (0.44 + rng() * 0.06);
  const d = spec.depth ?? (0.45 + rng() * 0.05);
  const h = spec.height ?? (0.84 + rng() * 0.08);
  const woodId = WOOD_FINISH[Math.floor(rng() * 3)];
  const padVinyl = DINER_VINYL[Math.floor(rng() * DINER_VINYL.length)];
  const padded = rng() > 0.35;

  const frame = new PartBuilder();
  const pad = new PartBuilder();

  // Splayed tapered legs meeting contoured saddle seat
  for (const sx of [-1, 1]) {
    frame.rod(sx * (w * 0.42), 0.43, d * 0.38, sx * (w * 0.46), 0, d * 0.44, 0.020, 0.014, 8);
    // Continuous rear stile rising from floor through angled backrest!
    frame.rod(sx * (w * 0.41), 0.43, -d * 0.38, sx * (w * 0.45), 0, -d * 0.45, 0.021, 0.014, 8);
    frame.rod(sx * (w * 0.41), 0.43, -d * 0.38, sx * (w * 0.41), h - 0.02, -d * 0.48, 0.020, 0.016, 8);
    // Side stretcher
    frame.rod(sx * (w * 0.43), 0.17, d * 0.40, sx * (w * 0.42), 0.17, -d * 0.41, 0.011, 0.011, 6);
  }
  frame.roundedBox(0, 0.43, 0, w, 0.036, d, 0.014, segs);
  if (padded) pad.roundedBox(0, 0.465, 0.01, w - 0.04, 0.042, d - 0.05, 0.020, segs);
  // Sculpted curved crest rail + vertical spindles
  frame.roundedBox(0, h - 0.04, -d * 0.47, w * 0.94, 0.095, 0.036, 0.016, segs, -0.14, 0, 0);
  for (const sp of [-0.11, 0, 0.11]) {
    frame.rod(sp, 0.44, -d * 0.38, sp * 1.05, h - 0.06, -d * 0.46, 0.009, 0.008, 6);
  }

  const list: { id: string; recipeId: string; colorHex?: number; roughnessOverride?: number; b: PartBuilder }[] = [{ id: 'frame', recipeId: woodId, b: frame }];
  if (padded) list.push({ id: 'pad', recipeId: 'leather', colorHex: padVinyl, roughnessOverride: 0.40, b: pad });
  const parts = packParts(list);
  const tri = sumTris(parts);
  return {
    kind: 'chair', seed: spec.seed, styleName: padded ? 'Spindle Padded' : 'Bentwood Cafe', lod,
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.chair.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.chair.wallContact,
    parts, totalTriangles: tri, weightKg: 6.2, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'sit', position: [0, 0.48, 0.02], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.6), Math.round(tri * 0.3)],
  };
}

export function buildCoffeeMachine(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 2909 + 5);
  const lod = spec.lod ?? 'close';
  const segs = lod === 'far' ? 1 : 2;
  const w = spec.width ?? (0.48 + rng() * 0.16);
  const d = spec.depth ?? 0.38;
  const h = spec.height ?? (0.42 + rng() * 0.08);
  const accent = rng() > 0.5 ? 0x9e2328 : 0x262c32;

  const steel = new PartBuilder();
  const trim = new PartBuilder();
  const glass = new PartBuilder();
  const coffee = new PartBuilder();

  // Base drip tray & raised commercial boiler body
  steel.roundedBox(0, 0.032, 0.02, w, 0.064, d, 0.010, 1);
  steel.roundedBox(0, h * 0.54, -d * 0.14, w * 0.96, h * 0.72, d * 0.68, 0.018, segs);
  trim.roundedBox(0, h * 0.90, -d * 0.10, w * 0.92, 0.055, d * 0.66, 0.012, 1); // cup warmer rail/panel
  trim.roundedBox(0, h * 0.62, d * 0.21, w * 0.88, 0.11, 0.038, 0.008, 1); // grouphead brow fascia
  // Two commercial brew heads + portafilter handles or dual diner carafes
  for (const gx of [-w * 0.24, w * 0.24]) {
    steel.lathe(gx, h * 0.44, d * 0.24, [[0.052, 0], [0.052, 0.06], [0.044, 0.09], [0.032, 0.12]], 12);
    trim.rod(gx, h * 0.44, d * 0.26, gx, h * 0.41, d * 0.44, 0.012, 0.014, 8);
    // Glass pot resting on warmer plate underneath!
    glass.lathe(gx, 0.068, d * 0.22, [[0.068, 0], [0.078, 0.05], [0.072, 0.12], [0.048, 0.17], [0.054, 0.18]], 12);
    coffee.lathe(gx, 0.074, d * 0.22, [[0.062, 0], [0.070, 0.048], [0.064, 0.09], [0.001, 0.092]], 10);
  }
  // Steam wand & pressure gauge dial
  steel.rod(w * 0.42, h * 0.46, d * 0.20, w * 0.46, 0.20, d * 0.36, 0.007, 0.005, 6);
  steel.lathe(0, h * 0.62, d * 0.23, [[0.028, 0], [0.028, 0.018], [0.001, 0.02]], 10, Math.PI * 2, 0, Math.PI * 0.5);

  const parts = packParts([
    { id: 'steel', recipeId: 'brushed_aluminum', b: steel },
    { id: 'trim', recipeId: 'plastic_glossy', colorHex: accent, roughnessOverride: 0.24, b: trim },
    { id: 'glass', recipeId: 'glass_clear', transparent: true, opacity: 0.42, b: glass },
    { id: 'coffee', recipeId: 'wood_oiled', colorHex: 0x24140c, roughnessOverride: 0.12, b: coffee },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'coffee_machine', seed: spec.seed, styleName: 'Dual-Carafe Brewer', lod,
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.coffee_machine.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.coffee_machine.wallContact,
    parts, totalTriangles: tri, weightKg: 18, soundMaterial: 'metal',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'serve', position: [0, 0.08, d * 0.3], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildPieCase(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 1999 + 13);
  const lod = spec.lod ?? 'close';
  const r = (spec.width ?? 0.48) * 0.5;
  const h = spec.height ?? (0.58 + rng() * 0.10);
  const tiers = 3;

  const steel = new PartBuilder();
  const glass = new PartBuilder();
  const crustGold = new PartBuilder();
  const crustChoc = new PartBuilder();
  const cherryFill = new PartBuilder();
  const pumpkinFill = new PartBuilder();
  const chocFill = new PartBuilder();
  const cream = new PartBuilder();

  // Brushed stainless base drum, recessed trim & vertical door handle
  steel.lathe(0, 0, 0, [[r * 0.96, 0], [r * 0.96, 0.07], [r * 0.90, 0.09], [r * 0.14, 0.10], [0.02, 0.12], [0.02, h - 0.04], [r * 0.92, h - 0.02]], 18);
  steel.torus(0, 0.092, 0, r * 0.94, 0.008, 20, 6);
  steel.torus(0, h - 0.025, 0, r * 0.90, 0.009, 20, 6);
  steel.rod(r * 0.88, 0.22, r * 0.42, r * 0.88, 0.42, r * 0.42, 0.008, 0.008, 8);
  // Curved clear glass dome enclosure
  glass.lathe(0, 0.09, 0, [[r * 0.94, 0], [r * 0.94, h - 0.16], [r * 0.88, h - 0.11], [r * 0.05, h - 0.10]], 20);

  // Rotating chrome wire shelves holding 3 DISTINCT pies (fluted crimped crusts + glossy fillings + lattice/rosettes!)
  const pieR = r * 0.62;
  for (let t = 0; t < tiers; t++) {
    const ty = 0.175 + t * ((h - 0.34) / Math.max(1, tiers - 1));
    steel.torus(0, ty, 0, r * 0.72, 0.008, 18, 6);
    steel.lathe(0, ty - 0.005, 0, [[0.01, 0], [r * 0.72, 0], [r * 0.72, 0.008], [0.01, 0.008]], 16);
    const cBuilder = t === 2 ? crustChoc : crustGold;
    // Aluminum pie tin
    steel.lathe(0, ty + 0.005, 0, [[pieR * 0.84, 0], [pieR * 0.98, 0.032], [pieR * 1.03, 0.034]], 18);
    // Scalloped fluted pastry rim crust (outer lip ring + 14 crimped knots around perimeter!)
    cBuilder.lathe(0, ty + 0.008, 0, [[pieR * 0.82, 0], [pieR * 0.95, 0.030], [pieR * 1.00, 0.044], [pieR * 0.89, 0.050], [pieR * 0.82, 0.032]], 18);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + t * 0.2;
      cBuilder.roundedBox(Math.cos(a) * pieR * 0.93, ty + 0.048, Math.sin(a) * pieR * 0.93, 0.028, 0.018, 0.024, 0.008, 1, 0, a, 0);
    }
    if (t === 0) {
      // Bottom tier: Cherry Lattice Pie (deep crimson glossy filling + woven pastry strips!)
      cherryFill.lathe(0, ty + 0.010, 0, [[0.01, 0.036], [pieR * 0.86, 0.034], [pieR * 0.84, 0.042], [0.01, 0.044]], 16);
      for (const s of [-0.048, 0, 0.048]) {
        const span = Math.sqrt(Math.max(0.004, pieR * pieR * 0.72 - s * s)) * 2;
        crustGold.roundedBox(0, ty + 0.054, s, span, 0.010, 0.020, 0.004, 1);
        crustGold.roundedBox(s, ty + 0.058, 0, 0.020, 0.010, span, 0.004, 1);
      }
    } else if (t === 1) {
      // Middle tier: Golden Pumpkin Custard Pie + whipped cream rosette ring!
      pumpkinFill.lathe(0, ty + 0.010, 0, [[0.01, 0.035], [pieR * 0.86, 0.033], [pieR * 0.83, 0.040], [0.01, 0.042]], 16);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        cream.lathe(Math.cos(a) * pieR * 0.62, ty + 0.044, Math.sin(a) * pieR * 0.62, [[0.020, 0], [0.018, 0.012], [0.008, 0.024], [0.001, 0.030]], 8);
      }
    } else {
      // Top tier: Dark Chocolate Cream / Key Lime Pie + center dollop & rim rosettes!
      chocFill.lathe(0, ty + 0.010, 0, [[0.01, 0.036], [pieR * 0.86, 0.034], [pieR * 0.83, 0.041], [0.01, 0.043]], 16);
      cream.lathe(0, ty + 0.046, 0, [[0.032, 0], [0.026, 0.018], [0.010, 0.034], [0.001, 0.040]], 10);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        cream.lathe(Math.cos(a) * pieR * 0.56, ty + 0.045, Math.sin(a) * pieR * 0.56, [[0.018, 0], [0.014, 0.014], [0.002, 0.026]], 8);
      }
    }
  }

  const keyLime = rng() > 0.5;
  const parts = packParts([
    { id: 'steel', recipeId: 'brushed_aluminum', b: steel },
    { id: 'glass', recipeId: 'glass_clear', transparent: true, opacity: 0.28, b: glass },
    { id: 'crust_gold', recipeId: 'wood_raw', colorHex: 0xc98d44, roughnessOverride: 0.72, b: crustGold },
    { id: 'crust_choc', recipeId: 'wood_oiled', colorHex: 0x4b2e1e, roughnessOverride: 0.80, b: crustChoc },
    { id: 'cherry', recipeId: 'fruit', colorHex: 0x8e1820, roughnessOverride: 0.20, b: cherryFill },
    { id: 'pumpkin', recipeId: 'fruit', colorHex: 0xc97024, roughnessOverride: 0.36, b: pumpkinFill },
    { id: 'top_fill', recipeId: 'fruit', colorHex: keyLime ? 0x99b842 : 0x3b2014, roughnessOverride: 0.24, b: chocFill },
    { id: 'cream', recipeId: 'cotton', colorHex: 0xf7f2e8, roughnessOverride: 0.65, b: cream },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'pie_case', seed: spec.seed, styleName: keyLime ? 'Cherry / Pumpkin / Key Lime' : 'Cherry / Pumpkin / Chocolate', lod,
    dimensions: [r * 2, h, r * 2], clearanceFrontM: FURNISHING_LAYOUT_SPECS.pie_case.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.pie_case.wallContact,
    parts, totalTriangles: tri, weightKg: 14, soundMaterial: 'glass',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [r, h * 0.5, r] },
    anchors: [{ role: 'serve', position: [0, 0.10, r + 0.1], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.6), Math.round(tri * 0.3)],
  };
}

export function buildMenuBoard(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 8819 + 2);
  const w = spec.width ?? (1.18 + rng() * 0.34);
  const h = spec.height ?? (0.76 + rng() * 0.18);
  const d = 0.055;
  const rows = 5 + Math.floor(rng() * 3);
  const darkBoard = rng() > 0.35;

  const frame = new PartBuilder();
  const back = new PartBuilder();
  const bars = new PartBuilder();
  const accent = new PartBuilder();

  // Mitered chamfered perimeter frame rails (origin bottom-center `y = 0..h`!)
  const cy = h * 0.5;
  frame.roundedBox(0, h - 0.028, 0, w, 0.055, d, 0.010, 1);
  frame.roundedBox(0, 0.028, 0, w, 0.055, d, 0.010, 1);
  frame.roundedBox(-w * 0.5 + 0.028, cy, 0, 0.055, h, d, 0.010, 1);
  frame.roundedBox(w * 0.5 - 0.028, cy, 0, 0.055, h, d, 0.010, 1);
  back.roundedBox(0, cy, -0.012, w - 0.05, h - 0.05, 0.022, 0.004, 1);
  // Header stripe
  accent.roundedBox(0, cy + h * 0.33, 0.006, w - 0.18, 0.075, 0.010, 0.004, 1);
  // Tactile raised letter-strip rows & right-side price bars (zero unreadable gibberish text!)
  for (let r = 0; r < rows; r++) {
    const ry = cy + h * 0.18 - r * ((h * 0.54) / Math.max(1, rows - 1));
    const lw = (0.36 + rng() * 0.34) * (w - 0.34);
    bars.roundedBox(-w * 0.38 + lw * 0.5, ry, 0.006, lw, 0.022, 0.008, 0.003, 1);
    bars.roundedBox(w * 0.31, ry, 0.006, 0.14, 0.022, 0.008, 0.003, 1);
  }

  const parts = packParts([
    { id: 'frame', recipeId: rng() > 0.5 ? 'wood_oiled' : 'brushed_aluminum', b: frame },
    { id: 'back', recipeId: 'plastic_matte', colorHex: darkBoard ? 0x191d21 : 0xebe3d0, roughnessOverride: 0.88, b: back },
    { id: 'bars', recipeId: 'cotton', colorHex: darkBoard ? 0xf2ede0 : 0x24282c, b: bars },
    { id: 'accent', recipeId: 'paint_plain', colorHex: DINER_VINYL[Math.floor(rng() * DINER_VINYL.length)], b: accent },
  ]);
  const tri = sumTris(parts);
  return {
    kind: 'menu_board', seed: spec.seed, styleName: darkBoard ? 'Slotted Letterboard' : 'Cream Enamel Menu', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: FURNISHING_LAYOUT_SPECS.menu_board.clearanceFrontM, wallContact: FURNISHING_LAYOUT_SPECS.menu_board.wallContact,
    parts, totalTriangles: tri, weightKg: 8.5, soundMaterial: 'wood',
    collisionBox: { center: [0, cy, 0], halfExtents: [w * 0.5, cy, d * 0.5] },
    anchors: [{ role: 'mount_wall', position: [0, cy, -d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}
