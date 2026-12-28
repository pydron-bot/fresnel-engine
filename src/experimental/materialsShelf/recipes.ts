/**
 * Procedural Material Shelf recipes (zero Three.js/DOM imports — portable data for Studio & games).
 * Covers all 44 recipes across 8 material families (`<= 8` compiled shaders total when rendered together).
 * Every pattern is specified at true physical scale in meters (`tileMeters`), with `sssMm` mean-free-path
 * ready for Job 139 subsurface scattering.
 */

export const MATERIAL_FAMILIES = [
  'metal',
  'stone',
  'wood',
  'fabric',
  'plastic',
  'glass',
  'paint',
  'living',
] as const;

export type MaterialFamily = (typeof MATERIAL_FAMILIES)[number];

export interface MaterialLayerSettings {
  /** Edge & surface abrasion / chipped wear (`0..1`). */
  wear: number;
  /** Upward-facing dry matte dust settling (`0..1`). */
  dust: number;
  /** Rain wetness darkening, lowered roughness & clearcoat sheen (`0..1`). */
  wetness: number;
  /** Cold crystalline frost buildup & sparkle (`0..1`). */
  frost: number;
}

export const DEFAULT_LAYER_SETTINGS: MaterialLayerSettings = {
  wear: 0,
  dust: 0,
  wetness: 0,
  frost: 0,
};

export interface MaterialRecipe {
  readonly id: string;
  readonly name: string;
  readonly family: MaterialFamily;
  /** Physical repeat width in meters (`1.0` = pattern repeats every 1 m in world space). */
  readonly tileMeters: number;
  /** Primary sRGB hex albedo (`0xrrggbb`). */
  readonly baseColor: number;
  /** Secondary pattern sRGB hex (`0xrrggbb`) — veins, grain, grout, patina, threads, etc. */
  readonly altColor: number;
  /** Accent hex (`0xrrggbb`) — bare steel under chip, moss, oxide, flake shimmer, etc. */
  readonly accentColor: number;
  /** Base roughness (`0..1`). */
  readonly roughness: number;
  /** Base metalness (`0..1`). */
  readonly metalness: number;
  /** Clearcoat weight (`0..1`). */
  readonly clearcoat: number;
  /** Clearcoat roughness (`0..1`). */
  readonly clearcoatRoughness: number;
  /** Micro-fiber fabric sheen (`0..1`). */
  readonly sheen: number;
  /** Transmission (`0..1`, glass/film family). */
  readonly transmission: number;
  /** Index of refraction (`1.0..2.5`). */
  readonly ior: number;
  /** Thin-film iridescence weight (`0..1`). */
  readonly iridescence: number;
  /** Pattern selector integer read by the family's single shared shader (`0..7`). */
  readonly variant: number;
  /** Pattern frequency multiplier within `tileMeters`. */
  readonly patternScale: number;
  /** Normal/bump relief amplitude (`0..1`). */
  readonly relief: number;
  /** Mean free path in millimeters per RGB channel for subsurface scattering (`[0,0,0]` = opaque). */
  readonly sssMm: readonly [number, number, number];
  /** Short physical reference note. */
  readonly note: string;
}

export const MATERIAL_RECIPES: readonly MaterialRecipe[] = [
  // ---- METAL (6) ----
  { id: 'steel', name: 'Rolled Steel', family: 'metal', tileMeters: 0.6, baseColor: 0xb0b7bf, altColor: 0x89929c, accentColor: 0xd8dfe6, roughness: 0.30, metalness: 1.0, clearcoat: 0, clearcoatRoughness: 0.1, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.16, sssMm: [0, 0, 0], note: 'Mill-scale rolled steel with subtle directional haze.' },
  { id: 'brushed_aluminum', name: 'Brushed Aluminum', family: 'metal', tileMeters: 0.3, baseColor: 0xd6dce2, altColor: 0xb8c1c9, accentColor: 0xf0f4f8, roughness: 0.24, metalness: 1.0, clearcoat: 0, clearcoatRoughness: 0.1, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 1, patternScale: 1.0, relief: 0.06, sssMm: [0, 0, 0], note: 'Fine horizontal abrasive grain with elongated specular.' },
  { id: 'chrome', name: 'Chrome', family: 'metal', tileMeters: 0.5, baseColor: 0xeef2f6, altColor: 0xd9e0e7, accentColor: 0xffffff, roughness: 0.05, metalness: 1.0, clearcoat: 0, clearcoatRoughness: 0.05, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 2, patternScale: 1.0, relief: 0.02, sssMm: [0, 0, 0], note: 'Mirror-finish electroplated chromium.' },
  { id: 'copper_patina', name: 'Patina Copper', family: 'metal', tileMeters: 0.8, baseColor: 0xd8885e, altColor: 0x4b9384, accentColor: 0x8ac9b8, roughness: 0.28, metalness: 0.92, clearcoat: 0, clearcoatRoughness: 0.2, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.34, sssMm: [0, 0, 0], note: 'Warm copper oxidized with matte verdigris patina patches.' },
  { id: 'painted_chipped', name: 'Chipped Metal', family: 'metal', tileMeters: 0.7, baseColor: 0x3b657d, altColor: 0xc2c8ce, accentColor: 0x7b4228, roughness: 0.36, metalness: 0.25, clearcoat: 0.35, clearcoatRoughness: 0.18, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 4, patternScale: 1.0, relief: 0.42, sssMm: [0, 0, 0], note: 'Enamel coating chipped to bare steel and flash rust.' },
  { id: 'rust', name: 'Iron Rust', family: 'metal', tileMeters: 0.5, baseColor: 0x6f3921, altColor: 0x9b522a, accentColor: 0x432318, roughness: 0.86, metalness: 0.15, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 5, patternScale: 1.2, relief: 0.65, sssMm: [0, 0, 0], note: 'Flaky ferric oxide crust with dark pitted pores.' },

  // ---- STONE & GROUND (6) ----
  { id: 'concrete', name: 'Cast Concrete', family: 'stone', tileMeters: 1.5, baseColor: 0x9a9994, altColor: 0x7c7b76, accentColor: 0xb6b4ae, roughness: 0.88, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.4, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.38, sssMm: [0, 0, 0], note: 'Matte poured concrete with form mottling & pores.' },
  { id: 'granite', name: 'Speckled Granite', family: 'stone', tileMeters: 0.4, baseColor: 0x8f8a84, altColor: 0x3b3835, accentColor: 0xd9d3c9, roughness: 0.42, metalness: 0.0, clearcoat: 0.18, clearcoatRoughness: 0.14, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 1, patternScale: 2.0, relief: 0.24, sssMm: [0, 0, 0], note: 'Polished quartz, feldspar and dark mica speckles.' },
  { id: 'marble', name: 'Carrara Marble', family: 'stone', tileMeters: 1.2, baseColor: 0xe6e3dc, altColor: 0x8c8f94, accentColor: 0xf7f5f0, roughness: 0.16, metalness: 0.0, clearcoat: 0.45, clearcoatRoughness: 0.08, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 2, patternScale: 1.0, relief: 0.08, sssMm: [3.2, 2.8, 2.2], note: 'Veined translucent stone with soft polished luster.' },
  { id: 'brick', name: 'Red Brick Bond', family: 'stone', tileMeters: 0.9, baseColor: 0x914a35, altColor: 0xbab4a9, accentColor: 0x623023, roughness: 0.86, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.4, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.62, sssMm: [0, 0, 0], note: 'True 215×65 mm running-bond clay bricks & mortar.' },
  { id: 'asphalt', name: 'Weathered Asphalt', family: 'stone', tileMeters: 1.0, baseColor: 0x3b3d42, altColor: 0x585a60, accentColor: 0x26282c, roughness: 0.84, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.3, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 4, patternScale: 1.8, relief: 0.56, sssMm: [0, 0, 0], note: 'Crushed mineral aggregate bound in bitumen tar.' },
  { id: 'ceramic_tile', name: 'Ceramic Tile', family: 'stone', tileMeters: 0.6, baseColor: 0xdce1e4, altColor: 0x868a8d, accentColor: 0xc2cdd4, roughness: 0.18, metalness: 0.0, clearcoat: 0.65, clearcoatRoughness: 0.06, sheen: 0, transmission: 0, ior: 1.52, iridescence: 0, variant: 5, patternScale: 1.0, relief: 0.34, sssMm: [0, 0, 0], note: 'Glazed 200 mm square tiles with matte recessed grout.' },

  // ---- WOOD (4) ----
  { id: 'wood_raw', name: 'Raw Oak', family: 'wood', tileMeters: 0.6, baseColor: 0xb69062, altColor: 0x805f39, accentColor: 0xcfae80, roughness: 0.80, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.4, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.38, sssMm: [0, 0, 0], note: 'Unfinished open-grain oak timber.' },
  { id: 'wood_oiled', name: 'Oiled Walnut', family: 'wood', tileMeters: 0.6, baseColor: 0x6f482b, altColor: 0x3f2414, accentColor: 0x91633c, roughness: 0.38, metalness: 0.0, clearcoat: 0.28, clearcoatRoughness: 0.26, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 1, patternScale: 1.0, relief: 0.22, sssMm: [0, 0, 0], note: 'Satin linseed-oiled hardwood with deep growth rings.' },
  { id: 'wood_painted', name: 'Painted Timber', family: 'wood', tileMeters: 0.6, baseColor: 0x56776a, altColor: 0x3d584d, accentColor: 0x98744c, roughness: 0.44, metalness: 0.0, clearcoat: 0.14, clearcoatRoughness: 0.32, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 2, patternScale: 1.0, relief: 0.26, sssMm: [0, 0, 0], note: 'Matte porch-enamel coat telegraphing wood grain.' },
  { id: 'wood_old_planks', name: 'Old Barn Planks', family: 'wood', tileMeters: 1.2, baseColor: 0x6b6054, altColor: 0x453d35, accentColor: 0x8f8578, roughness: 0.90, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.62, sssMm: [0, 0, 0], note: 'Sun-bleached weathered planks with dark seams.' },

  // ---- FABRIC & LEATHER (7) ----
  { id: 'cotton', name: 'Plain Cotton', family: 'fabric', tileMeters: 0.08, baseColor: 0xd9d4cb, altColor: 0xbcb5a9, accentColor: 0xeae6de, roughness: 0.90, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0.55, transmission: 0, ior: 1.45, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.28, sssMm: [0, 0, 0], note: 'Soft matte plain-weave shirt cotton.' },
  { id: 'denim', name: 'Indigo Denim', family: 'fabric', tileMeters: 0.07, baseColor: 0x2c476b, altColor: 0x5c7596, accentColor: 0x1a2c47, roughness: 0.86, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0.45, transmission: 0, ior: 1.45, iridescence: 0, variant: 1, patternScale: 1.4, relief: 0.40, sssMm: [0, 0, 0], note: 'Diagonal indigo/white cotton twill weave.' },
  { id: 'wool', name: 'Heathered Wool', family: 'fabric', tileMeters: 0.12, baseColor: 0x6f6860, altColor: 0x4c4640, accentColor: 0x999187, roughness: 0.96, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.6, sheen: 0.82, transmission: 0, ior: 1.45, iridescence: 0, variant: 2, patternScale: 1.2, relief: 0.52, sssMm: [0, 0, 0], note: 'Lofty fuzzy wool with soft grazing rim sheen.' },
  { id: 'velvet', name: 'Crimson Velvet', family: 'fabric', tileMeters: 0.10, baseColor: 0x5c111f, altColor: 0xc43754, accentColor: 0x30060f, roughness: 0.78, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 1.0, transmission: 0, ior: 1.45, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.04, sssMm: [0, 0, 0], note: 'Deep dark pile flipping bright rose at grazing angles.' },
  { id: 'silk', name: 'Teal Silk', family: 'fabric', tileMeters: 0.06, baseColor: 0x246b70, altColor: 0x5fb4b8, accentColor: 0x16444a, roughness: 0.34, metalness: 0.0, clearcoat: 0.18, clearcoatRoughness: 0.30, sheen: 0.90, transmission: 0, ior: 1.50, iridescence: 0.18, variant: 4, patternScale: 1.0, relief: 0.12, sssMm: [0, 0, 0], note: 'Tight satin weave with luminous shifted highlights.' },
  { id: 'leather', name: 'Grain Leather', family: 'fabric', tileMeters: 0.18, baseColor: 0x5d3924, altColor: 0x381f12, accentColor: 0x825438, roughness: 0.48, metalness: 0.0, clearcoat: 0.12, clearcoatRoughness: 0.35, sheen: 0.18, transmission: 0, ior: 1.48, iridescence: 0, variant: 5, patternScale: 1.5, relief: 0.46, sssMm: [0.4, 0.2, 0.1], note: 'Pebbled saddle leather with subtle oil polish.' },
  { id: 'canvas', name: 'Heavy Canvas', family: 'fabric', tileMeters: 0.14, baseColor: 0xa69b80, altColor: 0x82775f, accentColor: 0xc2b89f, roughness: 0.92, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0.36, transmission: 0, ior: 1.45, iridescence: 0, variant: 6, patternScale: 1.1, relief: 0.50, sssMm: [0, 0, 0], note: 'Coarse duck-cotton tarpaulin weave.' },

  // ---- PLASTIC & RUBBER (4) ----
  { id: 'plastic_glossy', name: 'Glossy ABS', family: 'plastic', tileMeters: 0.4, baseColor: 0xca372e, altColor: 0xb12921, accentColor: 0xf46056, roughness: 0.14, metalness: 0.0, clearcoat: 0.85, clearcoatRoughness: 0.06, sheen: 0, transmission: 0, ior: 1.49, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.02, sssMm: [0.8, 0.2, 0.1], note: 'Injection-molded consumer polymer shell.' },
  { id: 'plastic_matte', name: 'Matte Plastic', family: 'plastic', tileMeters: 0.25, baseColor: 0x454c56, altColor: 0x363c45, accentColor: 0x5c6572, roughness: 0.62, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.3, sheen: 0, transmission: 0, ior: 1.48, iridescence: 0, variant: 1, patternScale: 1.8, relief: 0.18, sssMm: [0, 0, 0], note: 'Micro-textured dark dash/electronics housing.' },
  { id: 'plastic_soft_touch', name: 'Soft-Touch', family: 'plastic', tileMeters: 0.2, baseColor: 0x2f3c42, altColor: 0x263136, accentColor: 0x465860, roughness: 0.78, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.4, sheen: 0.45, transmission: 0, ior: 1.46, iridescence: 0, variant: 2, patternScale: 1.0, relief: 0.12, sssMm: [0, 0, 0], note: 'Velvety rubberized matte coating with soft sheen.' },
  { id: 'tire_rubber', name: 'Tire Rubber', family: 'plastic', tileMeters: 0.35, baseColor: 0x1a1c20, altColor: 0x2c2e33, accentColor: 0x0e0f12, roughness: 0.88, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0, transmission: 0, ior: 1.52, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.68, sssMm: [0, 0, 0], note: 'Vulcanized carbon-black rubber with siped tread ribs.' },

  // ---- GLASS & FILM (5) ----
  { id: 'glass_clear', name: 'Clear Glass', family: 'glass', tileMeters: 0.5, baseColor: 0xeef7f7, altColor: 0xcbe3e3, accentColor: 0xffffff, roughness: 0.04, metalness: 0.0, clearcoat: 0.4, clearcoatRoughness: 0.04, sheen: 0, transmission: 0.92, ior: 1.52, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.0, sssMm: [0, 0, 0], note: 'Architectural float glass (IOR 1.52).' },
  { id: 'glass_frosted', name: 'Frosted Glass', family: 'glass', tileMeters: 0.3, baseColor: 0xe2ebee, altColor: 0xc3d1d6, accentColor: 0xf4f8fa, roughness: 0.38, metalness: 0.0, clearcoat: 0.1, clearcoatRoughness: 0.28, sheen: 0, transmission: 0.78, ior: 1.50, iridescence: 0, variant: 1, patternScale: 2.0, relief: 0.24, sssMm: [0, 0, 0], note: 'Acid-etched diffusing privacy glass.' },
  { id: 'glass_tinted', name: 'Tinted Glass', family: 'glass', tileMeters: 0.5, baseColor: 0x2c4b59, altColor: 0x1b303a, accentColor: 0x5c8b9c, roughness: 0.06, metalness: 0.0, clearcoat: 0.6, clearcoatRoughness: 0.04, sheen: 0, transmission: 0.68, ior: 1.52, iridescence: 0, variant: 2, patternScale: 1.0, relief: 0.0, sssMm: [0, 0, 0], note: 'Automotive solar-tinted blue-green glazing.' },
  { id: 'soap_film', name: 'Soap Film', family: 'glass', tileMeters: 0.35, baseColor: 0xf2f7ff, altColor: 0xb9f0e8, accentColor: 0xf7b9e6, roughness: 0.04, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.02, sheen: 0, transmission: 0.88, ior: 1.33, iridescence: 1.0, variant: 3, patternScale: 1.2, relief: 0.04, sssMm: [0, 0, 0], note: 'Thin-film interference bubble rainbow shifts.' },
  { id: 'headlamp_lens', name: 'Headlamp Lens', family: 'glass', tileMeters: 0.25, baseColor: 0xf5f9ff, altColor: 0xc9d7ea, accentColor: 0xffffff, roughness: 0.08, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.03, sheen: 0, transmission: 0.84, ior: 1.59, iridescence: 0.15, variant: 4, patternScale: 1.0, relief: 0.58, sssMm: [0, 0, 0], note: 'Polycarbonate Fresnel-fluted optic lens (IOR 1.59).' },

  // ---- PAINT (4) ----
  { id: 'paint_plain', name: 'Plain Enamel', family: 'paint', tileMeters: 0.5, baseColor: 0x2a5b8c, altColor: 0x214a73, accentColor: 0x4b80b8, roughness: 0.26, metalness: 0.0, clearcoat: 0.90, clearcoatRoughness: 0.06, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.04, sssMm: [0, 0, 0], note: 'Solid pigment automotive coat under clear lacquer.' },
  { id: 'paint_metallic', name: 'Metallic Flake', family: 'paint', tileMeters: 0.2, baseColor: 0x3b4f69, altColor: 0x6b87a8, accentColor: 0xd0e2f7, roughness: 0.24, metalness: 0.72, clearcoat: 1.0, clearcoatRoughness: 0.05, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 1, patternScale: 2.0, relief: 0.10, sssMm: [0, 0, 0], note: 'Sparkling aluminum micro-flake coat under gloss clearcoat.' },
  { id: 'paint_pearl', name: 'Pearl White', family: 'paint', tileMeters: 0.25, baseColor: 0xe8e8ea, altColor: 0xd6d2e8, accentColor: 0xcce8e4, roughness: 0.22, metalness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.04, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0.58, variant: 2, patternScale: 1.5, relief: 0.06, sssMm: [0, 0, 0], note: 'Mica-pearl angle-shifting highlight flop.' },
  { id: 'paint_matte', name: 'Satin Matte Paint', family: 'paint', tileMeters: 0.5, baseColor: 0x3f4940, altColor: 0x333b34, accentColor: 0x637265, roughness: 0.60, metalness: 0.22, clearcoat: 0.12, clearcoatRoughness: 0.42, sheen: 0, transmission: 0, ior: 1.5, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.08, sssMm: [0, 0, 0], note: 'Stealth satin olive finish scattering highlights broadly.' },

  // ---- LIVING & SOFT (8) ----
  { id: 'skin', name: 'Human Skin', family: 'living', tileMeters: 0.08, baseColor: 0xd9a180, altColor: 0xc27f64, accentColor: 0xe8be9e, roughness: 0.46, metalness: 0.0, clearcoat: 0.10, clearcoatRoughness: 0.34, sheen: 0, transmission: 0, ior: 1.44, iridescence: 0, variant: 0, patternScale: 1.0, relief: 0.16, sssMm: [12.0, 4.0, 2.2], note: 'Warm dermal scatter (R 12 / G 4 / B 2.2 mm MFP).' },
  { id: 'wax', name: 'Candle Wax', family: 'living', tileMeters: 0.2, baseColor: 0xf2e4c4, altColor: 0xd8be8c, accentColor: 0xfff5dc, roughness: 0.36, metalness: 0.0, clearcoat: 0.22, clearcoatRoughness: 0.26, sheen: 0, transmission: 0, ior: 1.44, iridescence: 0, variant: 1, patternScale: 1.0, relief: 0.10, sssMm: [16.0, 10.5, 4.5], note: 'Warm translucent beeswax glowing softly under flame.' },
  { id: 'jade', name: 'Imperial Jade', family: 'living', tileMeters: 0.25, baseColor: 0x3b8f6b, altColor: 0x6ac99c, accentColor: 0x1f5740, roughness: 0.16, metalness: 0.0, clearcoat: 0.65, clearcoatRoughness: 0.09, sheen: 0, transmission: 0, ior: 1.66, iridescence: 0, variant: 2, patternScale: 1.0, relief: 0.06, sssMm: [3.0, 11.0, 6.2], note: 'Deep emerald stone passing green glow through rims.' },
  { id: 'milk', name: 'Whole Milk', family: 'living', tileMeters: 0.3, baseColor: 0xf7f4eb, altColor: 0xeae2ce, accentColor: 0xffffff, roughness: 0.08, metalness: 0.0, clearcoat: 0.72, clearcoatRoughness: 0.05, sheen: 0, transmission: 0, ior: 1.35, iridescence: 0, variant: 3, patternScale: 1.0, relief: 0.0, sssMm: [14.0, 12.2, 8.5], note: 'Creamy colloid scattering warm white deep inside.' },
  { id: 'fruit', name: 'Ripe Orange Peel', family: 'living', tileMeters: 0.06, baseColor: 0xe87c1e, altColor: 0xc25b0e, accentColor: 0xffa642, roughness: 0.42, metalness: 0.0, clearcoat: 0.32, clearcoatRoughness: 0.20, sheen: 0, transmission: 0, ior: 1.46, iridescence: 0, variant: 4, patternScale: 1.8, relief: 0.56, sssMm: [9.0, 4.2, 1.0], note: 'Dimpled citrus peel with warm orange scatter.' },
  { id: 'leaves', name: 'Fresh Foliage', family: 'living', tileMeters: 0.15, baseColor: 0x4b7d31, altColor: 0x73a83b, accentColor: 0x2c521c, roughness: 0.48, metalness: 0.0, clearcoat: 0.18, clearcoatRoughness: 0.28, sheen: 0, transmission: 0, ior: 1.45, iridescence: 0, variant: 5, patternScale: 1.0, relief: 0.32, sssMm: [4.5, 9.5, 1.8], note: 'Veined waxy leaf glowing yellow-green against sun.' },
  { id: 'ice', name: 'Glacial Ice', family: 'living', tileMeters: 0.5, baseColor: 0xaad8ec, altColor: 0x62a5c9, accentColor: 0xe8f7ff, roughness: 0.12, metalness: 0.0, clearcoat: 0.85, clearcoatRoughness: 0.05, sheen: 0, transmission: 0.38, ior: 1.31, iridescence: 0, variant: 6, patternScale: 1.2, relief: 0.28, sssMm: [3.2, 9.5, 16.0], note: 'Clear blue-scattering ice with internal fracture lines.' },
  { id: 'snow', name: 'Fresh Snow', family: 'living', tileMeters: 0.4, baseColor: 0xedf3f8, altColor: 0xc2d5ea, accentColor: 0xffffff, roughness: 0.82, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 0.4, sheen: 0.35, transmission: 0, ior: 1.31, iridescence: 0, variant: 7, patternScale: 1.6, relief: 0.38, sssMm: [6.0, 9.5, 14.0], note: 'Fine crystalline snow with cool blue shadows & glints.' },
];

export const HERO_TWELVE_IDS = [
  'brushed_aluminum',
  'copper_patina',
  'painted_chipped',
  'brick',
  'marble',
  'wood_oiled',
  'denim',
  'velvet',
  'tire_rubber',
  'soap_film',
  'paint_metallic',
  'jade',
] as const;

const RECIPE_MAP = new Map(MATERIAL_RECIPES.map((r) => [r.id, r]));

export function getMaterialRecipe(id: string): MaterialRecipe {
  const r = RECIPE_MAP.get(id);
  if (!r) throw new Error(`Unknown material shelf recipe: ${id}`);
  return r;
}

export function listMaterialRecipes(family?: MaterialFamily): readonly MaterialRecipe[] {
  return family ? MATERIAL_RECIPES.filter((r) => r.family === family) : MATERIAL_RECIPES;
}
