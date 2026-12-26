/**
 * Held by the police: hauled out of the car and lying there, up again, and on the knees in handcuffs until the time is
 * up. Behind the end screen the rest of the game stands still; this is all that goes on.
 */
import type { CharacterActor, CollisionWorld } from '../../../src/index';
import type { PlayerKnockdown } from '../knockdown';
import type { CurbsideLife } from '../lifeRespawn';

export function holdInCustody(dt: number, o: { life: CurbsideLife; player: CharacterActor; knockdown: PlayerKnockdown; collision: CollisionWorld; time: number }): void {
  const { life, player, knockdown } = o;
  if (knockdown.step(dt, player.ragdoll)) player.standUp();
  player.poseClip = life.kneeling ? 'Arrested' : null;
  player.update(dt, o.time, null, o.collision);
  life.step(dt);
}
