/**
 * Held by the police: hauled out of the car and lying there, up again, and on the knees in handcuffs until the time is
 * up (`life.kneeling`). Behind the end screen the rest of the game stands still; this is all that goes on.
 */
import type { CollisionWorld } from '../../../src/index';
import type { CharacterActor } from '../../../src/kits/characters/index';
import type { PlayerKnockdown } from '../knockdown';
import type { CurbsideLife } from '../lifeRespawn';

/** Nobody's hand on the controls. */
const STILL = { moveX: 0, moveY: 0, cameraYaw: 0, sprint: false, jump: false } as const;

export function holdInCustody(dt: number, o: { life: CurbsideLife; player: CharacterActor; knockdown: PlayerKnockdown; collision: CollisionWorld; time: number }): void {
  const { life, player, knockdown } = o;
  if (knockdown.step(dt, player.ragdoll)) player.standUp();
  player.update(dt, o.time, STILL, o.collision);
  life.step(dt);
}
