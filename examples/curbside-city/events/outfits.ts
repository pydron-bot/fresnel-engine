/** What people wear for the job (colours of `CharacterModel`'s parts; `look` as in `cityServices.ts`). */
import type { Outfit } from '../../../src/kits/characters/index';
import { GUARD as SHOP_GUARD, OFFICER as POLICE } from '../cityServices';

const LOOK = { hair: 0, hat: 0, back: 0, pattern: 0 } as const;
const with_ = (more: Partial<NonNullable<Outfit['look']>>): NonNullable<Outfit['look']> => ({ ...LOOK, ...more });

/** All of it said: whoever puts it on keeps no hat, bag, pattern or colour of their own. */
const dress = (o: Outfit): Outfit => ({ accent: o.shirt, look: LOOK, ...o });

export const GUARD = dress(SHOP_GUARD);
export const OFFICER = dress(POLICE);
export const ROBBER = dress({ shirt: 0x1b1d22, pants: 0x23262d, shoes: 0x0d0d0f, hair: 0x101114, skin: 0x2a2b30 });
export const WORKER = dress({ shirt: 0xf07a1a, pants: 0x27313f, shoes: 0x3b2a1c, hair: 0xf2c230, skin: 0xc68c62, accent: 0xf4f45a, look: with_({ hat: 1 }) });
export const FIREFIGHTER = dress({ shirt: 0xc9a227, pants: 0x2a2a2c, shoes: 0x111111, hair: 0xb3161b, skin: 0xc98f66, accent: 0xf4f45a, look: with_({ hat: 1 }) });
export const STEWARD = dress({ shirt: 0xe8f03c, pants: 0x1f2937, shoes: 0x111827, hair: 0x3a2a1e, skin: 0xd9a074 });
export const DIRECTOR = dress({ shirt: 0x2c2f36, pants: 0x9b8b6c, shoes: 0x2a1f16, hair: 0x1d1d20, skin: 0xe0b08c, look: with_({ hat: 1 }) });
export const CREW = dress({ shirt: 0x26282d, pants: 0x3b4658, shoes: 0x16171a, hair: 0x4a3423, skin: 0xb67b52 });
export const STUNT = dress({ shirt: 0xc92f2a, pants: 0xf0f0ec, shoes: 0x111111, hair: 0xc92f2a, skin: 0xd9a074, look: with_({ hat: 1 }) });
export const PILOT = dress({ shirt: 0x6d4b2d, pants: 0x4b5a45, shoes: 0x2a1c12, hair: 0x3b2a1e, skin: 0xe0ac84, accent: 0xc7a34a });
export const KEEPER = dress({ shirt: 0x5c7a45, pants: 0x7a6a4a, shoes: 0x2f2418, hair: 0x6b4a2b, skin: 0xd7a27a, accent: 0xe8dcb8, look: with_({ hat: 1 }) });
export const LIFEGUARD = dress({ shirt: 0xe23c2e, pants: 0xe23c2e, shoes: 0xd7a27a, hair: 0xd8b065, skin: 0xc98f66 });
export const DOCKER = dress({ shirt: 0x2f5a78, pants: 0x3a3f46, shoes: 0x2a1c12, hair: 0xf2c230, skin: 0xb67b52, accent: 0xf4f45a, look: with_({ hat: 1 }) });
export const RANGER = dress({ shirt: 0x8c8a5e, pants: 0x4a5a3c, shoes: 0x2f2418, hair: 0x5a4a2e, skin: 0xd7a27a, look: with_({ hat: 1 }) });
export const BRIDE = dress({ shirt: 0xfaf7f0, pants: 0xfaf7f0, shoes: 0xf2ece0, hair: 0x4a2c1a, skin: 0xe2b592 });
export const GROOM = dress({ shirt: 0x1a1d26, pants: 0x1a1d26, shoes: 0x0b0b0d, hair: 0x241a12, skin: 0xc58e68, accent: 0xf4f1e8 });
export const STAR = dress({ shirt: 0x7a1f3d, pants: 0x16161a, shoes: 0xc7a34a, hair: 0xe5c56a, skin: 0xe0b08c });
export const BUSKER = dress({ shirt: 0x8b3a2f, pants: 0x2f3f5a, shoes: 0x4a2f1c, hair: 0x2a1a10, skin: 0xb67b52, look: with_({ hat: 1 }) });
const RUNNER_SHIRTS = [0xe8413c, 0xf6c22e, 0x3aa1e0, 0x4db566, 0xf07ab2, 0xf5f5f0, 0xff7b2e, 0x8a5fd0];
export const runner = (i: number): Outfit => dress({ shirt: RUNNER_SHIRTS[i % 8], pants: i % 3 ? 0x1d2430 : 0x3a4a6a, shoes: [0xf5f5f0, 0xe8413c, 0x3aa1e0][i % 3], hair: [0x2a1a10, 0x6b4a2b, 0x111114, 0xb98a4a][i % 4], skin: [0xe0ac84, 0x8a5a3c, 0xc68c62, 0x5e3b26][(i * 3) % 4] });
export const dancer = (i: number): Outfit => dress({ shirt: RUNNER_SHIRTS[(i * 3) % 8], pants: RUNNER_SHIRTS[(i * 5 + 2) % 8], shoes: 0xf5e6a8, hair: RUNNER_SHIRTS[(i + 4) % 8], skin: [0x8a5a3c, 0xc68c62, 0xe0ac84][i % 3], accent: 0xffd84a });
export const tourist = (i: number): Outfit => dress({ shirt: [0xff9a3c, 0x3fb8af][i % 2], pants: [0xd9c79a, 0xf0ede2][i % 2], shoes: 0xf5f5f0, hair: [0xc9c4bb, 0x9a5a32][i % 2], skin: [0xe8b796, 0xd9a074][i % 2], accent: 0x6b4226, look: with_({ hat: 1, back: 1, pattern: 1 }) });
