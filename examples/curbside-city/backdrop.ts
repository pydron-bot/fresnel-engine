/**
 * Curbside's landscape past each map's edge for the low views (v6.6.2; first person, hood, chase): rolling hills
 * (`createHorizonBackdrop`) dressed with Kenney's Nature Kit (CC0, `assets/curbside/backdrop/kenney-nature/`,
 * `ASSETS_CREDITS.md`) recoloured per map, all baked into one mesh (`mergeBackdrop`): one draw.
 *  - City: green hills beyond the bay with treelines of oaks and round trees;
 *  - Northridge: snowy hills behind its mountains, frosted pines;
 *  - Low Key and Test Lake: a far coast over the sea, sandstone cliffs at the waterline, palms on the slopes.
 * The hills stand in at once; the kit's pieces join them once loaded (before the load-time prewarm, which awaits it).
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bakeKitPiece, createHorizonBackdrop, mergeBackdrop, scatterOnRing, type HorizonBackdropOptions, type KitPalette, type RingLayout } from '../../src/index';

type MapId = 'city' | 'lowkey' | 'northridge' | 'testlake';

interface PieceSet {
  files: readonly string[];
  count: number;
  tFrom: number;
  tTo: number;
  scale: readonly [number, number];
  stretch?: readonly [number, number];
  face?: boolean;
  sink?: number;
}

interface BackdropStyle {
  ring: Omit<HorizonBackdropOptions, 'cx' | 'cz' | 'halfX' | 'halfZ'>;
  palette: KitPalette;
  pieces: readonly PieceSet[];
}

/** The kit's files this uses (and nothing else is shipped). */
export const BACKDROP_KIT_FILES = [
  'tree_default', 'tree_fat', 'tree_oak', 'tree_pineTallA', 'tree_pineTallC', 'tree_pineRoundA',
  'tree_palmTall', 'tree_palmBend', 'cliff_large_rock', 'rock_largeA',
] as const;

const GREEN: KitPalette = { leafsGreen: 0x4c7038, woodBark: 0x5c4330, grass: 0x5a7a40, dirt: 0x76644c };
const SNOW: KitPalette = { leafsDark: 0xb9c8c6, woodBarkDark: 0x4a3c33, grass: 0xe4eaee, dirt: 0x9aa3a8 };
const COAST: KitPalette = { leafsGreen: 0x5c853a, woodBark: 0x8a6a48, grass: 0x6a8c48, dirt: 0xb89c74 };

const COAST_STYLE = (seed: number): BackdropStyle => ({
  ring: { gap: 320, width: 1100, height: 75, base: -0.4, low: 0xc9b48a, high: 0x5d7f4a, seed },
  palette: COAST,
  pieces: [
    // Cliffs along the waterline, facing the map.
    { files: ['cliff_large_rock'], count: 150, tFrom: 0, tTo: 0.03, scale: [70, 120], stretch: [0.35, 0.7], face: true, sink: 4 },
    { files: ['rock_largeA'], count: 90, tFrom: 0.02, tTo: 0.25, scale: [40, 80] },
    { files: ['tree_palmTall', 'tree_palmBend'], count: 320, tFrom: 0.06, tTo: 0.45, scale: [13, 22] },
  ],
});

export const BACKDROP_STYLES: Record<MapId, BackdropStyle> = {
  city: {
    ring: { gap: 420, width: 1300, height: 130, base: -0.4, low: 0x51684a, high: 0x6f7e5c, seed: 1 },
    palette: GREEN,
    pieces: [
      { files: ['tree_oak', 'tree_default', 'tree_fat'], count: 600, tFrom: 0.03, tTo: 0.5, scale: [16, 28] },
      { files: ['rock_largeA'], count: 60, tFrom: 0.1, tTo: 0.5, scale: [40, 70] },
    ],
  },
  northridge: {
    ring: { gap: 260, width: 1500, height: 170, base: -2, low: 0xcfd8dc, high: 0xe9eef1, peak: 0xf7f9fb, peakFrom: 95, seed: 3 },
    palette: SNOW,
    pieces: [{ files: ['tree_pineTallA', 'tree_pineTallC', 'tree_pineRoundA'], count: 700, tFrom: 0.02, tTo: 0.55, scale: [18, 30] }],
  },
  lowkey: COAST_STYLE(5),
  testlake: COAST_STYLE(7),
};

/**
 * The backdrop mesh for `mapId` round `bounds` (hidden: the game shows it in the low views), and a promise that
 * resolves once the kit's pieces are baked into it.
 */
export function createCurbsideBackdrop(mapId: MapId, bounds: { minX: number; minZ: number; maxX: number; maxZ: number }, assetBase: string, version: string): { mesh: THREE.Mesh; ready: Promise<void> } {
  const style = BACKDROP_STYLES[mapId];
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const halfX = (bounds.maxX - bounds.minX) / 2;
  const halfZ = (bounds.maxZ - bounds.minZ) / 2;
  const mesh = createHorizonBackdrop({ ...style.ring, cx, cz, halfX, halfZ });
  mesh.visible = false;
  const layout: RingLayout = { cx, cz, halfX, halfZ, gap: style.ring.gap, width: style.ring.width, height: style.ring.height, seed: style.ring.seed ?? 1, base: style.ring.base ?? 0 };
  const files = [...new Set(style.pieces.flatMap((p) => p.files))];
  const loader = new GLTFLoader();
  const ready = Promise.all(files.map((f) => loader.loadAsync(`${assetBase}backdrop/kenney-nature/${f}.glb?v=${version}`).then((g) => [f, g.scene] as const)))
    .then((loaded) => {
      const geo = new Map<string, THREE.BufferGeometry>();
      for (const [f, scene] of loaded) {
        const g = bakeKitPiece(scene, style.palette);
        if (g) geo.set(f, g);
      }
      const pieces: { geometry: THREE.BufferGeometry; spots: ReturnType<typeof scatterOnRing> }[] = [];
      style.pieces.forEach((set, si) => {
        const per = Math.ceil(set.count / set.files.length);
        set.files.forEach((f, fi) => {
          const g = geo.get(f);
          if (!g) return;
          pieces.push({ geometry: g, spots: scatterOnRing(layout, per, { ...set, seed: (style.ring.seed ?? 1) * 101 + si * 13 + fi }) });
        });
      });
      const old = mesh.geometry;
      mesh.geometry = mergeBackdrop(old, pieces);
      old.dispose();
      for (const g of geo.values()) g.dispose();
    })
    .catch((e) => console.warn('[Curbside] backdrop kit load failed, keeping the bare hills:', e));
  return { mesh, ready };
}
