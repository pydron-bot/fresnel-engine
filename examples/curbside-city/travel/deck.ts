/**
 * The patches and stains of the bridge between two places, while the road moves under the player: to the other map
 * where theirs takes over, or back a step where it goes on. What is painted under the car stays under it.
 */
import type { Gate } from '../crossingRuntime';
import { bridgeDeck } from '../island/ubTsl';

/** Everything on the road past `from` (its way pointing in) has moved by (dx, dz), and is past `to` now. */
export function deckMoved(from: Gate, to: Gate, dx: number, dz: number): void {
  const { cut, shift } = bridgeDeck;
  // (Another bridge than the last: it lies as it was made.)
  if (Math.hypot(cut.value.x - from.x, cut.value.y - from.z) > 1) shift.value.set(0, 0);
  shift.value.x -= dx;
  shift.value.y -= dz;
  cut.value.set(to.x, to.z, -to.dx, -to.dz);
}

/** They came another way: every bridge lies as it was made. */
export function deckAsMade(): void {
  bridgeDeck.cut.value.set(0, 0, 0, 0);
  bridgeDeck.shift.value.set(0, 0);
}
