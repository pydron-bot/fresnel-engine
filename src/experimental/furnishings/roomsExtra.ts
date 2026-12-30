/**
 * Additional storage, seating, desk & small room props built by rule (`src/experimental/furnishings/roomsExtra.ts`):
 *   `shelves`, `cupboard`, `till`, `desk`, `sofa`, `wardrobe`,
 *   `plates_and_cups`, `bottles`, `boxes`, `plants`, `pictures`.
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

const layoutOf = (kind: FurnishingKind) => FURNISHING_LAYOUT_SPECS[kind];

export function buildShelves(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6421 + 5);
  const w = spec.width ?? (1.12 + rng() * 0.24);
  const d = spec.depth ?? 0.36;
  const h = spec.height ?? (1.76 + rng() * 0.16);
  const tiers = 5;
  const woodId = rng() > 0.35 ? 'wood_oiled' : 'wood_raw';

  const frame = new PartBuilder();
  const metal = new PartBuilder();
  const props = new PartBuilder();

  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    frame.roundedBox(sx * (w * 0.5 - 0.025), h * 0.5, sz * (d * 0.5 - 0.025), 0.042, h, 0.042, 0.008, 1);
  }
  for (let i = 0; i < tiers; i++) {
    const sy = 0.12 + i * ((h - 0.24) / (tiers - 1));
    frame.roundedBox(0, sy, 0, w - 0.02, 0.032, d - 0.01, 0.008, 1);
    if (i < tiers - 1 && rng() > 0.25) {
      // Neat row of books / tins on shelf
      const cnt = 3 + Math.floor(rng() * 3);
      for (let b = 0; b < cnt; b++) {
        const bw = 0.05 + rng() * 0.05;
        const bh = 0.18 + rng() * 0.09;
        props.roundedBox(-w * 0.36 + b * 0.11, sy + 0.016 + bh * 0.5, 0, bw, bh, d * 0.58, 0.006, 1);
      }
    }
  }
  // X cross-brace rods across back
  metal.rod(-w * 0.46, 0.15, -d * 0.48, w * 0.46, h - 0.15, -d * 0.48, 0.008, 0.008, 6);
  metal.rod(w * 0.46, 0.15, -d * 0.48, -w * 0.46, h - 0.15, -d * 0.48, 0.008, 0.008, 6);

  const parts = packParts([
    { id: 'wood', recipeId: woodId, b: frame },
    { id: 'brace', recipeId: 'steel', colorHex: 0x262a30, b: metal },
    { id: 'books', recipeId: 'canvas', colorHex: [0x6e3a32, 0x355464, 0x4b5c42][Math.floor(rng() * 3)], b: props },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('shelves');
  return {
    kind: 'shelves', seed: spec.seed, styleName: '5-Tier Shelving Unit', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 28, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'place_top', position: [0, 0.92, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}

export function buildCupboard(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 4129 + 11);
  const w = spec.width ?? (1.04 + rng() * 0.18);
  const d = spec.depth ?? 0.48;
  const h = spec.height ?? (1.82 + rng() * 0.14);
  const woodId = rng() > 0.4 ? 'wood_painted' : 'wood_oiled';
  const paintCol = woodId === 'wood_painted' ? [0xc8c2b4, 0x526b62, 0x3f4c59][Math.floor(rng() * 3)] : undefined;

  const wood = new PartBuilder();
  const hardware = new PartBuilder();
  // Recessed plinth + main carcass + stepped cornice crown
  wood.roundedBox(0, 0.05, -0.01, w - 0.06, 0.10, d - 0.08, 0.008, 1);
  wood.roundedBox(0, h * 0.5, -0.01, w, h - 0.12, d - 0.04, 0.014, 1);
  wood.roundedBox(0, h - 0.025, 0.01, w + 0.06, 0.055, d + 0.04, 0.014, 2);
  // Twin shaker upper + lower cabinet doors with brass knobs
  for (const sx of [-1, 1]) {
    wood.roundedBox(sx * (w * 0.24), h * 0.64, d * 0.5 - 0.01, w * 0.44, h * 0.54, 0.028, 0.010, 1);
    wood.roundedBox(sx * (w * 0.24), h * 0.22, d * 0.5 - 0.01, w * 0.44, h * 0.28, 0.028, 0.010, 1);
    hardware.lathe(sx * 0.05, h * 0.52, d * 0.5 + 0.012, [[0.016, 0], [0.014, 0.022], [0.002, 0.026]], 8, Math.PI * 2, 0, Math.PI * 0.5);
    hardware.lathe(sx * 0.05, h * 0.28, d * 0.5 + 0.012, [[0.016, 0], [0.014, 0.022], [0.002, 0.026]], 8, Math.PI * 2, 0, Math.PI * 0.5);
  }

  const parts = packParts([
    { id: 'wood', recipeId: woodId, colorHex: paintCol, b: wood },
    { id: 'brass', recipeId: 'copper_patina', colorHex: 0xcfa04c, metalnessOverride: 0.90, roughnessOverride: 0.24, b: hardware },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('cupboard');
  return {
    kind: 'cupboard', seed: spec.seed, styleName: 'Double-Door Cupboard', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 54, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'use', position: [0, 1.0, d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}

export function buildTill(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 3191 + 17);
  const retro = rng() > 0.45;
  const w = spec.width ?? 0.44;
  const d = spec.depth ?? 0.42;
  const h = spec.height ?? 0.36;

  const base = new PartBuilder();
  const keys = new PartBuilder();
  const screen = new PartBuilder();
  const metal = new PartBuilder();

  // Cash drawer box + drawer handle seam
  base.roundedBox(0, 0.055, 0, w, 0.11, d, 0.012, 1);
  metal.roundedBox(0, 0.055, d * 0.5 + 0.008, w * 0.24, 0.022, 0.018, 0.004, 1);
  // Sloped upper keypad register body + proud tactile 3x4 keypad buttons clearly exposed on front!
  base.roundedBox(0, 0.175, -0.05, w * 0.86, 0.13, d * 0.66, 0.018, 2, 0.34, 0, 0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    keys.roundedBox(-0.105 + c * 0.070, 0.205 + r * 0.025, 0.088 - r * 0.058, 0.044, 0.026, 0.040, 0.006, 1, 0.34, 0, 0);
  }
  // Raised customer price display turret + receipt roll hood
  metal.rod(-0.08, 0.22, -0.10, -0.08, h - 0.03, -0.10, 0.016, 0.014, 8);
  base.roundedBox(-0.08, h - 0.02, -0.10, 0.18, 0.085, 0.065, 0.010, 1);
  screen.roundedBox(-0.08, h - 0.02, -0.066, 0.145, 0.050, 0.010, 0.003, 1);
  base.lathe(0.11, 0.25, -0.09, [[0.042, 0], [0.042, 0.07], [0.038, 0.075]], 10, Math.PI * 2, 0, Math.PI * 0.5);

  const parts = packParts([
    { id: 'body', recipeId: retro ? 'copper_patina' : 'plastic_matte', colorHex: retro ? 0xcfa44e : 0x262a32, metalnessOverride: retro ? 0.78 : 0.05, roughnessOverride: retro ? 0.30 : 0.55, b: base },
    { id: 'keys', recipeId: 'plastic_glossy', colorHex: 0xeae4d6, b: keys },
    { id: 'screen', recipeId: 'glass_tinted', colorHex: 0x162b22, emissiveHex: 0x4be090, emissiveIntensity: 0.7, b: screen },
    { id: 'metal', recipeId: 'brushed_aluminum', b: metal },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('till');
  return {
    kind: 'till', seed: spec.seed, styleName: retro ? 'Brass Diner Register' : 'Electronic POS Till', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 11, soundMaterial: 'metal',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'use', position: [0, h, d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}

export function buildDesk(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6043 + 3);
  const w = spec.width ?? (1.16 + rng() * 0.22);
  const d = spec.depth ?? 0.62;
  const h = spec.height ?? 0.76;
  const woodId = rng() > 0.35 ? 'wood_oiled' : 'wood_raw';

  const wood = new PartBuilder();
  const hardware = new PartBuilder();
  // Chamfered writing desktop
  wood.roundedBox(0, h - 0.022, 0, w, 0.044, d, 0.014, 2);
  // Modesty apron + right-side 3-drawer pedestal cabinet
  wood.roundedBox(-w * 0.14, h - 0.09, -d * 0.24, w * 0.62, 0.12, 0.032, 0.008, 1);
  wood.roundedBox(w * 0.30, 0.39, 0, w * 0.32, h - 0.14, d - 0.08, 0.012, 1);
  for (let i = 0; i < 3; i++) {
    const dy = 0.20 + i * 0.185;
    wood.roundedBox(w * 0.30, dy, d * 0.5 - 0.036, w * 0.27, 0.155, 0.024, 0.008, 1);
    hardware.rod(w * 0.30 - 0.05, dy, d * 0.5 - 0.012, w * 0.30 + 0.05, dy, d * 0.5 - 0.012, 0.007, 0.007, 6);
  }
  // Tapered splayed legs on left + short pedestal feet on right
  for (const sz of [-1, 1]) {
    wood.rod(-w * 0.43, h - 0.04, sz * (d * 0.38), -w * 0.46, 0, sz * (d * 0.42), 0.028, 0.016, 8);
    wood.rod(w * 0.18, 0.09, sz * (d * 0.36), w * 0.18, 0, sz * (d * 0.36), 0.022, 0.016, 8);
    wood.rod(w * 0.42, 0.09, sz * (d * 0.36), w * 0.42, 0, sz * (d * 0.36), 0.022, 0.016, 8);
  }

  const parts = packParts([
    { id: 'wood', recipeId: woodId, b: wood },
    { id: 'brass', recipeId: 'copper_patina', colorHex: 0xcfa04c, metalnessOverride: 0.90, roughnessOverride: 0.22, b: hardware },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('desk');
  return {
    kind: 'desk', seed: spec.seed, styleName: 'Drawer Writing Desk', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 34, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'sit', position: [-w * 0.14, 0.46, d * 0.5 + 0.35], facingYawRad: Math.PI }, { role: 'place_top', position: [0, h, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildSofa(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 9001 + 21);
  const w = spec.width ?? (1.88 + rng() * 0.20);
  const d = spec.depth ?? 0.86;
  const h = spec.height ?? 0.84;
  const cols = [0x3c5b63, 0x6c4238, 0x526249, 0x5e554d, 0x454962];
  const fabCol = cols[Math.floor(rng() * cols.length)];
  const cushions = 3;

  const wood = new PartBuilder();
  const fabric = new PartBuilder();
  const pillow = new PartBuilder();

  // Solid recessed base rail + splayed wooden feet
  wood.roundedBox(0, 0.17, 0, w - 0.10, 0.12, d - 0.08, 0.014, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    wood.rod(sx * (w * 0.44), 0.15, sz * (d * 0.38), sx * (w * 0.46), 0, sz * (d * 0.40), 0.028, 0.018, 8);
  }
  // Rolled side armrests + tall backrest frame
  for (const sx of [-1, 1]) {
    fabric.roundedBox(sx * (w * 0.5 - 0.10), 0.44, 0, 0.19, 0.48, d - 0.02, 0.055, 2);
  }
  fabric.roundedBox(0, 0.52, -d * 0.5 + 0.11, w - 0.06, 0.62, 0.22, 0.055, 2);
  // 3 plump separate seat cushions + 3 angled back cushions!
  const cw = (w - 0.40) / cushions;
  for (let i = 0; i < cushions; i++) {
    const cx = (i + 0.5) * cw - (w - 0.40) * 0.5;
    fabric.roundedBox(cx, 0.34, 0.06, cw - 0.012, 0.20, d - 0.22, 0.058, 2);
    fabric.roundedBox(cx, 0.60, -d * 0.5 + 0.22, cw - 0.015, 0.38, 0.18, 0.055, 2, -0.14, 0, 0);
  }
  // Two tilted accent throw pillows tucked into the armrests
  pillow.pillow(-w * 0.34, 0.52, -0.02, 0.34, 0.32, 0.12, 5, -0.18, 0.42);
  pillow.pillow(w * 0.34, 0.52, -0.02, 0.34, 0.32, 0.12, 5, -0.18, -0.42);

  const parts = packParts([
    { id: 'legs', recipeId: 'wood_oiled', b: wood },
    { id: 'fabric', recipeId: 'wool', colorHex: fabCol, b: fabric },
    { id: 'throw', recipeId: 'velvet', colorHex: 0xc99c52, b: pillow },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('sofa');
  return {
    kind: 'sofa', seed: spec.seed, styleName: '3-Seat Plush Sofa', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 62, soundMaterial: 'fabric',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [
      { role: 'sit', position: [-w * 0.28, 0.44, 0.08], facingYawRad: 0 },
      { role: 'sit', position: [0, 0.44, 0.08], facingYawRad: 0 },
      { role: 'sit', position: [w * 0.28, 0.44, 0.08], facingYawRad: 0 },
    ],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildWardrobe(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 7717 + 19);
  const w = spec.width ?? (1.12 + rng() * 0.16);
  const d = spec.depth ?? 0.60;
  const h = spec.height ?? 2.02;
  const woodId = rng() > 0.3 ? 'wood_oiled' : 'wood_painted';

  const wood = new PartBuilder();
  const hardware = new PartBuilder();
  wood.roundedBox(0, 0.055, -0.01, w - 0.06, 0.11, d - 0.08, 0.010, 1);
  wood.roundedBox(0, h * 0.5 + 0.02, -0.01, w, h - 0.14, d - 0.04, 0.016, 1);
  wood.roundedBox(0, h - 0.03, 0.01, w + 0.08, 0.065, d + 0.05, 0.016, 2);
  // Full-height twin hinged doors + recessed lower drawer
  for (const sx of [-1, 1]) {
    wood.roundedBox(sx * (w * 0.24), h * 0.57, d * 0.5 - 0.01, w * 0.45, h * 0.66, 0.032, 0.012, 1);
    hardware.rod(sx * 0.05, h * 0.48, d * 0.5 + 0.024, sx * 0.05, h * 0.62, d * 0.5 + 0.024, 0.008, 0.008, 8);
  }
  wood.roundedBox(0, 0.25, d * 0.5 - 0.01, w - 0.06, 0.20, 0.030, 0.010, 1);
  for (const sx of [-0.20, 0.20]) {
    hardware.lathe(sx, 0.25, d * 0.5 + 0.014, [[0.016, 0], [0.014, 0.022], [0.002, 0.026]], 8, Math.PI * 2, 0, Math.PI * 0.5);
  }

  const parts = packParts([
    { id: 'wood', recipeId: woodId, b: wood },
    { id: 'brass', recipeId: 'copper_patina', colorHex: 0xcfa04c, metalnessOverride: 0.90, roughnessOverride: 0.22, b: hardware },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('wardrobe');
  return {
    kind: 'wardrobe', seed: spec.seed, styleName: 'Twin-Door Armoire', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 76, soundMaterial: 'wood',
    collisionBox: { center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, d * 0.5] },
    anchors: [{ role: 'use', position: [0, 1.0, d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}

export function buildPlatesAndCups(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 4391 + 9);
  const ceramic = new PartBuilder();
  const coffee = new PartBuilder();
  const plateStack = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < plateStack; i++) {
    ceramic.lathe(-0.12, i * 0.018, 0.02, [[0.08, 0], [0.125, 0.014], [0.132, 0.020], [0.085, 0.012], [0.004, 0.008]], 16);
  }
  // Cup handles oriented vertically in XY plane (`rotX = Math.PI * 0.5`!)
  for (const [cx, cz] of [[0.14, 0.06], [0.10, -0.10]]) {
    ceramic.lathe(cx, 0, cz, [[0.036, 0], [0.042, 0.018], [0.044, 0.088], [0.038, 0.088], [0.036, 0.016], [0.002, 0.016]], 14);
    ceramic.torus(cx + 0.042, 0.050, cz, 0.022, 0.006, 10, 5, Math.PI * 1.15, Math.PI * 0.5);
    coffee.lathe(cx, 0.070, cz, [[0.002, 0], [0.035, 0], [0.035, 0.003], [0.002, 0.003]], 12);
  }
  // Serving saucer + small bowl
  ceramic.lathe(-0.08, 0, -0.13, [[0.055, 0], [0.082, 0.012], [0.082, 0.016], [0.004, 0.006]], 14);

  const parts = packParts([
    { id: 'ceramic', recipeId: 'ceramic_tile', colorHex: [0xf2efe6, 0xe2ebea, 0xf2e4d8][Math.floor(rng() * 3)], roughnessOverride: 0.14, b: ceramic },
    { id: 'coffee', recipeId: 'wood_oiled', colorHex: 0x26140c, roughnessOverride: 0.12, b: coffee },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('plates_and_cups');
  return {
    kind: 'plates_and_cups', seed: spec.seed, styleName: 'Diner Dishware Set', lod: spec.lod ?? 'close',
    dimensions: [0.58, 0.16, 0.46], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 2.2, soundMaterial: 'ceramic',
    collisionBox: { center: [0, 0.08, 0], halfExtents: [0.29, 0.08, 0.23] },
    anchors: [{ role: 'place_top', position: [0, 0, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildBottles(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 3881 + 27);
  const green = new PartBuilder();
  const amber = new PartBuilder();
  const label = new PartBuilder();
  const spots: [number, number, number, boolean][] = [
    [-0.14, 0.02, 0.32, true],
    [-0.04, -0.05, 0.28, false],
    [0.06, 0.04, 0.30, true],
    [0.15, -0.03, 0.25, false],
  ];
  for (const [bx, bz, bh, isGreen] of spots) {
    const r = 0.036 + rng() * 0.008;
    const tgt = isGreen ? green : amber;
    tgt.lathe(bx, 0, bz, [
      [0.004, 0], [r, 0], [r, bh * 0.56], [r * 0.42, bh * 0.72],
      [r * 0.34, bh * 0.94], [r * 0.40, bh], [0.004, bh],
    ], 14);
    label.lathe(bx, bh * 0.22, bz, [[r + 0.001, 0], [r + 0.001, bh * 0.26]], 12);
  }
  const parts = packParts([
    { id: 'emerald', recipeId: 'glass_tinted', colorHex: 0x2c6e46, roughnessOverride: 0.06, transparent: true, opacity: 0.82, b: green },
    { id: 'amber', recipeId: 'glass_tinted', colorHex: 0x8f4e18, roughnessOverride: 0.06, transparent: true, opacity: 0.82, b: amber },
    { id: 'label', recipeId: 'canvas', colorHex: 0xeae0cc, b: label },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('bottles');
  return {
    kind: 'bottles', seed: spec.seed, styleName: 'Mixed Glass Bottles', lod: spec.lod ?? 'close',
    dimensions: [0.44, 0.34, 0.24], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 3.1, soundMaterial: 'glass',
    collisionBox: { center: [0, 0.17, 0], halfExtents: [0.22, 0.17, 0.12] },
    anchors: [{ role: 'place_top', position: [0, 0, 0], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildBoxes(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 5059 + 33);
  const card = new PartBuilder();
  const tape = new PartBuilder();
  card.roundedBox(-0.08, 0.17, 0, 0.44, 0.34, 0.38, 0.012, 1, 0, 0.08, 0);
  tape.roundedBox(-0.08, 0.342, 0, 0.44, 0.008, 0.055, 0.002, 1, 0, 0.08, 0);
  card.roundedBox(0.18, 0.14, 0.08, 0.28, 0.28, 0.28, 0.010, 1, 0, -0.22, 0);
  tape.roundedBox(0.18, 0.282, 0.08, 0.28, 0.008, 0.048, 0.002, 1, 0, -0.22, 0);
  // Top stacked box
  card.roundedBox(-0.06, 0.47, -0.02, 0.34, 0.26, 0.30, 0.012, 1, 0, (rng() - 0.5) * 0.35, 0);
  tape.roundedBox(-0.06, 0.602, -0.02, 0.34, 0.008, 0.05, 0.002, 1, 0, 0, 0);

  const parts = packParts([
    { id: 'cardboard', recipeId: 'canvas', colorHex: 0xa68258, roughnessOverride: 0.90, b: card },
    { id: 'tape', recipeId: 'plastic_matte', colorHex: 0xcfb284, roughnessOverride: 0.52, b: tape },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('boxes');
  return {
    kind: 'boxes', seed: spec.seed, styleName: 'Stacked Shipping Boxes', lod: spec.lod ?? 'close',
    dimensions: [0.68, 0.62, 0.50], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 12, soundMaterial: 'wood',
    collisionBox: { center: [0, 0.31, 0], halfExtents: [0.34, 0.31, 0.25] },
    anchors: [{ role: 'place_top', position: [-0.06, 0.61, -0.02], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}

export function buildPlants(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 6841 + 15);
  const pot = new PartBuilder();
  const soil = new PartBuilder();
  const leaves = new PartBuilder();

  pot.lathe(0, 0, 0, [
    [0.12, 0], [0.16, 0.24], [0.175, 0.28], [0.178, 0.32], [0.145, 0.32], [0.142, 0.27],
  ], 16);
  soil.lathe(0, 0.27, 0, [[0.004, 0.012], [0.142, 0], [0.142, 0.01]], 12);
  // Sculpted rosette of 10 arching broadleaf blades at varied angles & pitches
  const count = 9 + Math.floor(rng() * 4);
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.28;
    const pitch = 0.65 + (i % 3) * 0.24 + rng() * 0.14;
    const len = 0.34 + rng() * 0.20;
    const wid = 0.10 + rng() * 0.05;
    leaves.archLeaf(0, 0.275, 0, yaw, pitch, len, wid, 0.28 + rng() * 0.16, 4);
  }

  const parts = packParts([
    { id: 'pot', recipeId: 'brick', colorHex: rng() > 0.4 ? 0xb46240 : 0x526b64, b: pot },
    { id: 'soil', recipeId: 'asphalt', colorHex: 0x3b2c1e, roughnessOverride: 0.96, b: soil },
    { id: 'foliage', recipeId: 'leaves', colorHex: 0x3d6e34, roughnessOverride: 0.52, b: leaves },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('plants');
  return {
    kind: 'plants', seed: spec.seed, styleName: 'Potted Broadleaf Plant', lod: spec.lod ?? 'close',
    dimensions: [0.48, 0.90, 0.48], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 7.5, soundMaterial: 'ceramic',
    collisionBox: { center: [0, 0.45, 0], halfExtents: [0.24, 0.45, 0.24] },
    anchors: [{ role: 'use', position: [0, 0.4, 0.24], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.65), Math.round(tri * 0.35)],
  };
}

export function buildPictures(spec: FurnishingSpec): GeneratedFurnishing {
  const rng = mulberry32(spec.seed * 8887 + 7);
  const w = spec.width ?? (0.76 + rng() * 0.24);
  const h = spec.height ?? (0.56 + rng() * 0.18);
  const d = 0.048;

  const frame = new PartBuilder();
  const matBoard = new PartBuilder();
  const art = new PartBuilder();
  const sun = new PartBuilder();

  // Origin bottom center (`y = 0..h`, front `+Z`, back `-Z` flush against wall)
  const cy = h * 0.5;
  frame.roundedBox(0, h - 0.025, 0, w, 0.05, d, 0.008, 1);
  frame.roundedBox(0, 0.025, 0, w, 0.05, d, 0.008, 1);
  frame.roundedBox(-w * 0.5 + 0.025, cy, 0, 0.05, h - 0.05, d, 0.008, 1);
  frame.roundedBox(w * 0.5 - 0.025, cy, 0, 0.05, h - 0.05, d, 0.008, 1);
  matBoard.roundedBox(0, cy, -0.008, w - 0.08, h - 0.08, 0.016, 0.003, 1);
  art.roundedBox(0, cy, 0.003, w - 0.22, h - 0.22, 0.008, 0.002, 1);
  // Subtle geometric landscape sun/hill relief inside frame
  sun.lathe((rng() - 0.5) * 0.2, cy + 0.05, 0.009, [[0.068, 0], [0.068, 0.006], [0.002, 0.006]], 14, Math.PI * 2, 0, Math.PI * 0.5);

  const parts = packParts([
    { id: 'frame', recipeId: rng() > 0.5 ? 'wood_oiled' : 'copper_patina', colorHex: rng() > 0.5 ? undefined : 0xb89448, b: frame },
    { id: 'mat', recipeId: 'canvas', colorHex: 0xebe4d6, b: matBoard },
    { id: 'canvas', recipeId: 'canvas', colorHex: [0x355c78, 0x48624b, 0x6b4a3e][Math.floor(rng() * 3)], b: art },
    { id: 'sun', recipeId: 'paint_plain', colorHex: 0xe2a854, b: sun },
  ]);
  const tri = sumTris(parts);
  const l = layoutOf('pictures');
  return {
    kind: 'pictures', seed: spec.seed, styleName: 'Framed Landscape Print', lod: spec.lod ?? 'close',
    dimensions: [w, h, d], clearanceFrontM: l.clearanceFrontM, wallContact: l.wallContact,
    parts, totalTriangles: tri, weightKg: 3.4, soundMaterial: 'wood',
    collisionBox: { center: [0, cy, 0], halfExtents: [w * 0.5, cy, d * 0.5] },
    anchors: [{ role: 'mount_wall', position: [0, cy, -d * 0.5], facingYawRad: 0 }],
    lodTriangles: [tri, Math.round(tri * 0.7), Math.round(tri * 0.4)],
  };
}
