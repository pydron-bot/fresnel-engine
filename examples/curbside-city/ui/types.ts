/**
 * `examples/curbside-city/ui/types.ts` — Shared types and constants for Curbside's front-door UI.
 */
import type { NavCommand } from '../../../src/index';

export type InputDevice = 'touch' | 'keyboard' | 'gamepad';

/** `move`: the focus steps to the next control; `deny`: something that can't be done (no money, no road). */
export type UiSound = 'move' | 'click' | 'confirm' | 'back' | 'deny' | 'countdown' | 'go';

export interface FrontDoorAudio {
  unlock(): void;
  ui(sound: UiSound): void;
}

export const NOOP_FRONT_DOOR_AUDIO: FrontDoorAudio = {
  unlock() {},
  ui() {},
};

export interface FrontDoorInputSource {
  readonly lastDevice: InputDevice;
  consumePause(): number;
  consumeNav(): NavCommand | null;
}

/** 1:1 with original Curbside `src/ui/radarLegend.ts`. */
export const RADAR_LEGEND: ReadonlyArray<readonly [icon: string, meaning: string]> = [
  ['H', 'Safehouse: the shop'],
  ['M', 'Ringing payphone: a job'],
  ['☾', 'Night Shift payphone (after dark)'],
  ['S', "Pay 'n' Spray: lose the heat"],
  ['★', 'Police station'],
  ['+', 'Hospital: where the ambulances go'],
  ['!', 'Frenzy'],
  ['R', 'Checkpoint race'],
  ['$', 'Docks: car exports'],
  ['T', 'Taxi fare'],
  ['?', 'Hidden package (with the scanner)'],
];

/** One line: "H safehouse: the shop · M ringing payphone: a job · …". */
export const RADAR_LEGEND_LINE = RADAR_LEGEND
  .map(([icon, text]) => `${icon} ${text.charAt(0).toLowerCase()}${text.slice(1)}`)
  .join(' · ');
