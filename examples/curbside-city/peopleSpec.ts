/**
 * Curbside's 9 people (`npm run build:people` writes them to `public/assets/curbside/<body>.glb`), on the engine's
 * humanoid rig (`src/assets/humanoid`). Identities kept from the original game's Blender generator
 * (`blender/generators/characters.py`): the same proportions, silhouettes, accessories and default colours; the
 * game recolours every person through its slots (skin, hair, shirt, pants, shoes, accent).
 *
 *   player      the player (yellow jacket), crowd variety
 *   player_f    the player's other body: narrower shoulders, a waist, wider hips, a ponytail
 *   ped_slim    tall and narrow, with a backpack
 *   ped_stocky  broad, a belly and a baseball cap
 *   ped_coat    long coat / dress silhouette, long hair
 *   cop         peaked cap, short sleeves, badge, duty belt and holster
 *   vex         overalls over a tee, tool belt with pouches (story)
 *   tuna        short and wide, hoodie with the hood down, big headphones (story)
 *   pike        tall, ankle-length coat over a suit, raised collar, slicked hair (story)
 */
import type { HumanoidAssetSpec } from '../../src/kits/characters/index';

/** Ground speeds the Walk / Run cycles are authored for (m/s), and the Ride hip height (vehicles' `<arch>_seat`). */
export const PEOPLE_WALK_SPEED = 1.6;
export const PEOPLE_RUN_SPEED = 5.5;
export const PEOPLE_RIDE_HIP = 0.75;

const PLAYER = {
  skin: [224, 172, 132],
  hair: [40, 28, 22],
  shirt: [230, 196, 60],
  pants: [52, 62, 92],
  shoes: [30, 30, 30],
} as const;

const COMMON: Pick<HumanoidAssetSpec, 'walkSpeed' | 'runSpeed' | 'rideHip' | 'roughness'> = {
  walkSpeed: PEOPLE_WALK_SPEED,
  runSpeed: PEOPLE_RUN_SPEED,
  rideHip: PEOPLE_RIDE_HIP,
  roughness: { hair: 0.9, lens: 0.25, badge: 0.4 },
};

const ACCENT = [200, 70, 50] as const;
const LENS = [18, 18, 22] as const;
/** The badge slot on people without one: the whites of the eyes, trainer soles and zips. */
const WHITE = [232, 228, 220] as const;

export const CURBSIDE_PEOPLE: Readonly<Record<string, HumanoidAssetSpec>> = {
  player: { ...COMMON, rigName: 'Player', jacket: true, variants: true, palette: { ...PLAYER, accent: ACCENT, badge: WHITE, lens: LENS } },
  player_f: {
    ...COMMON,
    rigName: 'player_f',
    height: 0.97,
    shoulders: 0.9,
    depth: 0.92,
    limbs: 0.88,
    waist: true,
    hips: 1.12,
    ponytail: true,
    sleeves: 'short',
    variants: true,
    palette: { ...PLAYER, accent: ACCENT, badge: WHITE, lens: LENS },
  },
  ped_slim: {
    ...COMMON,
    height: 1.06,
    shoulders: 0.88,
    depth: 0.9,
    limbs: 0.85,
    backpack: true,
    jacket: true,
    variants: true,
    palette: { skin: [190, 140, 105], hair: [25, 20, 18], shirt: [70, 130, 170], pants: [60, 60, 64], shoes: [200, 60, 50], accent: ACCENT, badge: WHITE, lens: LENS },
  },
  ped_stocky: {
    ...COMMON,
    height: 0.95,
    shoulders: 1.18,
    depth: 1.2,
    limbs: 1.2,
    belly: true,
    sleeves: 'short',
    hair: 'cap',
    variants: true,
    palette: { skin: [140, 95, 70], hair: [180, 40, 40], shirt: [90, 150, 80], pants: [120, 100, 70], shoes: [40, 34, 30], accent: ACCENT, badge: WHITE, lens: LENS },
  },
  ped_coat: {
    ...COMMON,
    height: 1.0,
    shoulders: 0.92,
    depth: 0.95,
    limbs: 0.9,
    coat: true,
    longHair: true,
    soles: 'dark',
    variants: true,
    palette: { skin: [236, 190, 160], hair: [120, 70, 40], shirt: [150, 60, 90], pants: [40, 40, 48], shoes: [25, 25, 25], accent: ACCENT, badge: WHITE, lens: LENS },
  },
  // Cap crown in the hair slot (the game sets it navy); brim, belt and holster in shoes; band and badge silver.
  cop: {
    ...COMMON,
    height: 1.02,
    shoulders: 1.05,
    depth: 1.05,
    limbs: 1.05,
    police: true,
    palette: { skin: [205, 150, 115], hair: [28, 36, 70], shirt: [60, 80, 130], pants: [28, 36, 70], shoes: [18, 18, 20], badge: [214, 218, 226], lens: LENS },
  },
  vex: {
    ...COMMON,
    height: 0.98,
    hair: 'short',
    overalls: true,
    sleeves: 'short',
    soles: 'dark',
    toolbelt: true,
    palette: { skin: [176, 120, 88], hair: [230, 120, 40], shirt: [220, 220, 210], pants: [60, 90, 140], shoes: [70, 50, 34], badge: WHITE, lens: LENS },
  },
  tuna: {
    ...COMMON,
    height: 0.86,
    shoulders: 1.25,
    depth: 1.2,
    limbs: 1.2,
    belly: true,
    hair: 'short',
    hood: true,
    headphones: true,
    palette: { skin: [120, 84, 60], hair: [20, 18, 16], shirt: [240, 120, 160], pants: [50, 56, 70], shoes: [30, 200, 190], badge: WHITE, lens: LENS },
  },
  pike: {
    ...COMMON,
    height: 1.06,
    shoulders: 1.05,
    depth: 1.0,
    limbs: 0.95,
    hair: 'slick',
    longCoat: true,
    soles: 'dark',
    roughness: { ...COMMON.roughness, badge: 0.6 },
    palette: { skin: [226, 196, 176], hair: [30, 30, 34], shirt: [34, 34, 40], pants: [70, 26, 34], shoes: [16, 16, 18], badge: [188, 188, 192], lens: LENS },
  },
};
