/**
 * Curbside character data: the 9 GLB bodies (`player, player_f, ped_slim, ped_stocky, ped_coat, cop, vex,
 * tuna, pike`) with the lazily loaded story cast, crowd body weights, crowd outfit palettes, per-body
 * hairstyle weights and the look/outfit roller, plus the 11 held weapons of `weapons.glb`. Fed into the
 * engine's generic `CharacterBodies` / `CharacterBatch` / `HeldWeapons`.
 */
import type { QualityTier } from '../../src/index';
import type { CharacterBodiesOptions, CharacterLodOptions, CrowdLook, HeldWeaponDef, Outfit } from '../../src/kits/characters/index';

export type CurbsideBody =
  | 'player'
  | 'player_f'
  | 'ped_slim'
  | 'ped_stocky'
  | 'ped_coat'
  | 'cop'
  | 'vex'
  | 'tuna'
  | 'pike';

export const BODY_KINDS: readonly CurbsideBody[] = [
  'player',
  'player_f',
  'ped_slim',
  'ped_stocky',
  'ped_coat',
  'cop',
  'vex',
  'tuna',
  'pike',
];

export const STORY_BODIES: readonly CurbsideBody[] = ['vex', 'tuna', 'pike'];

export const CROWD_BODIES: ReadonlyArray<readonly [CurbsideBody, number]> = [
  ['player', 0.14],
  ['player_f', 0.14],
  ['ped_slim', 0.26],
  ['ped_stocky', 0.24],
  ['ped_coat', 0.22],
];

export function pickCrowdBody(rand: () => number): CurbsideBody {
  let r = rand();
  for (const [kind, w] of CROWD_BODIES) {
    r -= w;
    if (r <= 0) return kind;
  }
  return CROWD_BODIES[CROWD_BODIES.length - 1][0];
}

export function playerBody(character: 'male' | 'female'): CurbsideBody {
  return character === 'female' ? 'player_f' : 'player';
}

export const CAP_COLOURS = ['#c0392b', '#1f3a7a', '#2e7d4f', '#e8e4d8', '#1a1a1a', '#e08a1e', '#6a2c91'] as const;
export const CROWD_ACCENTS = ['#c84632', '#2d5fa8', '#e0b52c', '#2f8a4a', '#e8e4da', '#1e1e22', '#d0608c', '#e07a28', '#5cc0c8'] as const;
export const CROWD_SHIRTS = ['#c94f4f', '#4f7cc9', '#5aa36a', '#d8d2c0', '#2f2f35', '#a0662f', '#7d4fc9', '#e08a3c'] as const;
export const CROWD_PANTS = ['#2e3a5c', '#3b3b3b', '#6b5a45', '#1f2a24', '#59606b'] as const;
export const CROWD_SKIN = ['#e0ac84', '#c68e63', '#8d5a3b', '#f1c9a5', '#5e3b26'] as const;
export const CROWD_HAIR = ['#281c16', '#5a3a22', '#bfa06a', '#1a1a1a', '#8c8c8c', '#7a3a1a'] as const;

const HAIR_WEIGHTS: Partial<Record<CurbsideBody, readonly number[]>> = {
  player: [4, 3, 1.2, 0.6, 1.2, 0.6],
  player_f: [4, 1, 1.2, 2, 0.2, 2],
  ped_slim: [3, 2, 1.2, 1.2, 0.8, 1.2],
  ped_stocky: [4, 2.5, 1, 0.3, 2, 0.3],
  ped_coat: [4, 1, 1, 2, 0.3, 1],
};

function weightedChoice(weights: readonly number[], rand: () => number): number {
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

export function randomCrowdLook(body: string, rand: () => number, tourist = false): { look: CrowdLook; accent: string } {
  const hair = weightedChoice(HAIR_WEIGHTS[body as CurbsideBody] ?? [1], rand);
  const capped = body === 'ped_stocky' && hair === 0;
  const hat = capped ? 0 : tourist ? weightedChoice([3.0, 0.3, 1.8, 2.2, 1.2, 1.5], rand) : weightedChoice([6.5, 1.2, 1.6, 0.7], rand);
  const back = weightedChoice([5, 2, 1.5, body === 'ped_slim' ? 1.5 : 0], rand);
  const pattern = tourist ? weightedChoice([3, 1.2, 1.0, 0.8, 0.1, 3.2], rand) : weightedChoice([6, 1.4, 1.4, 1, 0.35], rand);
  const face = rand() < (tourist ? 0.42 : 0.16) ? 1 : 0;
  const accent = CROWD_ACCENTS[Math.floor(rand() * CROWD_ACCENTS.length)];
  return { look: { hair, hat, back, pattern, face }, accent };
}

export function randomCrowdOutfit(body: string, rand: () => number, tourist = false): Outfit {
  const { look, accent } = randomCrowdLook(body, rand, tourist);
  const capped = body === 'ped_stocky' && look.hair === 0;
  return {
    skin: CROWD_SKIN[Math.floor(rand() * CROWD_SKIN.length)],
    hair: capped
      ? CAP_COLOURS[Math.floor(rand() * CAP_COLOURS.length)]
      : CROWD_HAIR[Math.floor(rand() * CROWD_HAIR.length)],
    shirt: CROWD_SHIRTS[Math.floor(rand() * CROWD_SHIRTS.length)],
    pants: CROWD_PANTS[Math.floor(rand() * CROWD_PANTS.length)],
    shoes: rand() < 0.35 ? '#e2e0d8' : '#1b1d22',
    accent,
    look,
  };
}

/** The 11 held weapons of Curbside's `weapons.glb` (ids, root nodes, aim poses & muzzle guesses). */
export const CURBSIDE_HELD_WEAPONS: readonly HeldWeaponDef[] = [
  { id: 'pistol', node: 'pistol', pose: 'one', muzzle: 0.2, muzzleHeight: 0.05 },
  { id: 'smg', node: 'smg', pose: 'two', muzzle: 0.38, muzzleHeight: 0.07 },
  { id: 'shotgun', node: 'shotgun', pose: 'two', muzzle: 0.73, muzzleHeight: 0.07 },
  { id: 'grenade', node: 'grenade', pose: false, muzzle: 0, muzzleHeight: 0 },
  { id: 'molotov', node: 'molotov', pose: false, muzzle: 0, muzzleHeight: 0 },
  { id: 'rocket', node: 'rocket_launcher', pose: 'rocket', muzzle: 0.76, muzzleHeight: 0.11 },
  { id: 'horn', node: 'air_horn', pose: 'one', muzzle: 0.2, muzzleHeight: 0.06 },
  { id: 'taser', node: 'taser', pose: 'one', muzzle: 0.15, muzzleHeight: 0.05 },
  { id: 'stinger', node: 'stinger', pose: false, muzzle: 0, muzzleHeight: 0 },
  { id: 'smoke', node: 'smoke_grenade', pose: false, muzzle: 0, muzzleHeight: 0 },
  { id: 'charge', node: 'sticky_charge', pose: false, muzzle: 0, muzzleHeight: 0 },
];

/** `CharacterBodies` options (bodies, lazy story cast & held weapons) shared by every Curbside map. */
export const CURBSIDE_CHARACTER_BODIES: Pick<CharacterBodiesOptions, 'bodies' | 'lazyBodies' | 'heldWeapons'> = {
  bodies: BODY_KINDS,
  lazyBodies: STORY_BODIES,
  heldWeapons: CURBSIDE_HELD_WEAPONS,
};

/**
 * People's distance LOD per quality tier (`CharacterBodies.setLod`). Every tier gives near and far people their own
 * mesh (up to 2 draws a body), so only people actually close to the camera get the detailed model. Phone, low and
 * medium switch at 14 m, high and ultra at 22 m. (6.7.0 kept phone to one draw a body, which made everyone of a body
 * detailed while any one of them was within 14 m: in first person during a chain of explosions that peaked at 340k
 * triangles, over the phone budget; phone now has the draw headroom for the split.) On phones only the four closest are
 * detailed (5,000 triangles each, 1,000 from afar): people gather round what happens in the street.
 */
const LOD_PHONE: CharacterLodOptions = { distance: 14, split: true, near: 4 };
const LOD_NEAR: CharacterLodOptions = { distance: 14, split: true };
const LOD_SPLIT: CharacterLodOptions = { distance: 22, split: true };
export function curbsideCharacterLod(tier: QualityTier): CharacterLodOptions {
  return tier === 'high' || tier === 'ultra' ? LOD_SPLIT : tier === 'phone' ? LOD_PHONE : LOD_NEAR;
}
