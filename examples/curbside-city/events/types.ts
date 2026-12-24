import type { EventWorld, Script, Stage, StageRules } from './stage';

/** One thing that can happen. Places add their own (`CurbsidePlace.life.events`), and the town's are in `catalogue.ts`. */
export interface CurbsideEvent {
  readonly id: string;
  /** For the debug menu. */
  readonly title: string;
  /** One big one at a time; small ones come more often and beside anything. */
  readonly size: 'big' | 'small';
  /** Events alike: not one after another. */
  readonly group?: string;
  /** Seconds before it may come again (default 1200, small ones 420). */
  readonly cooldown?: number;
  readonly rules?: StageRules;
  /** How well it suits this moment: 0 never, 1 ordinary. */
  when(w: EventWorld): number;
  /** Stage it and hand back the script; null when there is nowhere, or nobody, for it. */
  run(s: Stage): Script | null;
}

/** Is `h` between two hours, past midnight if need be? */
export const between = (h: number, from: number, to: number): boolean => (from <= to ? h >= from && h < to : h >= from || h < to);
