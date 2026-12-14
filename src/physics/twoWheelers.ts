/**
 * Ridden vehicles' pose and crashes (`src/physics/twoWheelers.ts`) — v6.2.0, a 1:1 port of the parts of Original
 * Curbside's `game/streetLife.ts` and `main.ts` (`throwRider`) that aren't game wiring. The lean itself, the throw
 * threshold and the slide on its side are `arcadeVehicle.ts`' (`leanOf`, `bikeThrows`, `slideOnSide`).
 *
 * - A ridden vehicle leans into its turns: the whole bike and its rider roll about the bike's long axis toward
 *   `leanOf(s) × share` (a bike's whole lean, a snowmobile some, a quad hardly), followed at `LEAN_FOLLOW` per
 *   second (the sim's yaw rate steps) and capped at `MAX_LEAN`; a wrecked one sits up straight.
 * - A rider sits with their hips on the bike's `<arch>_seat` (vehicles.glb), the character's root `RIDE_HIP` below
 *   it (the `Ride` clip's own hip height).
 * - A crash harder than `BIKE_THROW_IMPACT` throws the rider off over the bars, flung on along the way the bike
 *   was going (`throwPush`), and leaves the bike on its side (`TIPPED_ROLL`, raised `TIPPED_LIFT`), scraping to a
 *   stop (`slideOnSide`, then `stepVehicle` with no controls) until someone stands it back up and gets on.
 * Pure: no three.js.
 */
import { MAX_LEAN, leanOf, slideOnSide, stepVehicle, type Tyres, type VehicleControls, type VehicleSpec, type VehicleState } from './arcadeVehicle';

/** How fast the drawn lean follows its target, per s. */
export const LEAN_FOLLOW = 10;
/** The Ride clip sits the hips this far above the character's root (the original's docs/BLENDER_TODO.md §9), m. */
export const RIDE_HIP = 0.75;
/** A tipped-over bike lies on its side: this roll, raised this much, rad / m. */
export const TIPPED_ROLL = 1.38;
export const TIPPED_LIFT = 0.28;
/** Off a bike in a hard crash: knocked flat this long (the player), s; hurt by this much per m/s of impact. */
export const BIKE_THROW_STUN = 1.6;
export const BIKE_THROW_HURT = 1.4;

/**
 * One frame of a ridden vehicle's lean: `was` (the last drawn lean, uncapped) toward `leanOf(s) × share` (0 when
 * `wrecked`). Returns the new lean; draw it capped (`drawnLean`).
 */
export function followLean(was: number, s: VehicleState, share: number, dt: number, wrecked = false): number {
  const target = wrecked ? 0 : leanOf(s) * share;
  return was + (target - was) * Math.min(1, dt * LEAN_FOLLOW);
}

/** The lean as drawn: a roll about the bike's forward axis, rad, capped at `MAX_LEAN` either way. */
export function drawnLean(lean: number): number {
  return Math.max(-MAX_LEAN, Math.min(MAX_LEAN, lean));
}

/** How hard a rider thrown off in a crash at `impact` m/s is flung (the knock-down's push), m/s. */
export function throwPush(impact: number): number {
  return Math.min(9, 3 + impact * 0.4);
}

/** No pedals: what a bike on its side is stepped with. */
const NO_CONTROLS: VehicleControls = { throttle: 0, steer: 0, handbrake: false };

/**
 * One sim step of a bike lying on its side (the original's per-vehicle step for `v.tipped`): it scrapes
 * (`slideOnSide`), then the integrator runs with no controls on whatever ground it's on. Returns `stepVehicle`'s
 * landing speed.
 */
export function stepTipped(s: VehicleState, spec: VehicleSpec, dt: number, tyres?: Tyres, ground?: { readonly grip: number; readonly top: number }): number {
  slideOnSide(s, dt);
  return stepVehicle(s, NO_CONTROLS, spec, dt, tyres, ground);
}
