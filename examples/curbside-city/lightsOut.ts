/**
 * "Lights Out", the City's blackout job, three to four minutes at a quarter past eleven at night:
 *
 *  - `failing`: the power goes, district by district. The hospital and the police station run on generators.
 *  - `chase`: the crew that did it drives off in a van without lights. Find it by your own, and stop it.
 *  - `restore`: from here a second try starts. Drive to the five substations and bring the districts back, the
 *    towers of Glass Heights last.
 *  - `finale`: the skyline comes on. Paid.
 *
 * However it ends (`LightsOutExit`), {@link LightsOutController.cleanup} puts back the power, the hour, the radio and
 * the van. The rules only: the game does the rest through {@link LightsOutHooks}.
 */
import type { PowerGridController } from './powerGrid';

export type LightsOutPhase = 'idle' | 'failing' | 'chase' | 'restore' | 'finale';
export type LightsOutExit = 'passed' | 'failed' | 'left' | 'arrested' | 'wasted' | 'mapChange' | 'reload';

export interface SubstationDef {
  /** The district it feeds (`PowerGridController`). */
  id: string;
  name: string;
  x: number;
  z: number;
}

export const LIGHTS_OUT_ID = 'b1-lightsout';
export const LIGHTS_OUT_TITLE = 'LIGHTS OUT';
export const LIGHTS_OUT_REWARD = 6000;
export const LIGHTS_OUT_HOUR = 23.25;

/** The five districts, once round the city and into the middle: the towers come on last. */
export const CITY_SUBSTATIONS: readonly SubstationDef[] = [
  { id: 'industrial-2', name: 'Rustwater Docks', x: 185, z: 165 },
  { id: 'oldtown-1', name: 'Cobble Row', x: -155, z: 155 },
  { id: 'residential-3', name: 'Maple Flats', x: -165, z: -155 },
  { id: 'arts-4', name: 'Neon Mile', x: 155, z: -155 },
  { id: 'downtown-0', name: 'Glass Heights', x: 0, z: -8 },
];

/** The van's round. */
const VAN_ROUND: readonly { x: number; z: number }[] = [
  { x: 185, z: 165 },
  { x: -155, z: 155 },
  { x: -165, z: -155 },
  { x: 155, z: -155 },
];

export interface LightsOutHooks {
  powerGrid: PowerGridController;
  getHour(): number;
  /** `now`: at once, not in a glide. */
  setHour(hour: number, now: boolean): void;
  setBlackoutAudio(active: boolean): void;
  /** Somebody on the radio. */
  onCall(who: string, text: string): void;
  onToast(text: string): void;
  /** A district is coming back on, from its substation. */
  onRestored?(at: SubstationDef): void;
  onReward(cash: number, score: number): void;
  /** Out of time. The next `retry()` starts from `checkpoint`. */
  onFailed(why: string, score: number): void;
  onSpawnCrewVan(round: readonly { x: number; z: number }[]): boolean;
  /** Null: it is gone. */
  onStepCrewVan(dt: number): { x: number; z: number; hp: number; stopped: boolean } | null;
  onReleaseCrewVan(): void;
}

export interface LightsOutSnapshot {
  phase: LightsOutPhase;
  /** Seconds left of this part; null when it isn't against the clock. */
  timeLeft: number | null;
  /** What to do now, in a few words. */
  goal: string;
  /** Where. */
  target: { x: number; z: number } | null;
}

const FAIL_DURATION = 16;
const CHASE_LIMIT = 120;
const RESTORE_LIMIT = 170;
const FINALE_DURATION = 4.5;
const SUBSTATION_RADIUS = 13;

export class LightsOutController {
  phase: LightsOutPhase = 'idle';
  elapsed = 0;
  phaseTime = 0;
  checkpoint: 'start' | 'restore' = 'start';
  vanHp = 100;
  restoredCount = 0;
  score = 0;
  lastExit: LightsOutExit | null = null;
  /** The van, while it is about. */
  private readonly van = { x: 0, z: 0 };
  private savedHour: number | null = null;
  private failStage = 0;
  private seen = false;

  constructor(private readonly hooks: LightsOutHooks) {}

  get active(): boolean {
    return this.phase !== 'idle';
  }

  start(fromCheckpoint = false): void {
    if (this.active) this.cleanup('left');
    const { hooks } = this;
    this.savedHour = hooks.getHour();
    hooks.setHour(LIGHTS_OUT_HOUR, false);
    this.lastExit = null;
    this.elapsed = 0;
    this.phaseTime = 0;
    this.failStage = 0;
    this.seen = false;
    this.restoredCount = 0;
    hooks.setBlackoutAudio(true);

    if (fromCheckpoint && this.checkpoint === 'restore') {
      this.vanHp = 0;
      hooks.powerGrid.failAll(0, 0, 120);
      this.enterRestore();
      return;
    }

    this.checkpoint = 'start';
    this.vanHp = 100;
    this.score = 0;
    this.phase = 'failing';
    hooks.powerGrid.failDistrict('downtown-0', 0, -20, 48);
    hooks.onCall('DISPATCH', 'Power surge in Glass Heights. The grid is going down.');
  }

  /** Again from the checkpoint, if they got that far. */
  retry(): void {
    this.start(this.checkpoint === 'restore');
  }

  /** Each step of the game while it is on. */
  step(dt: number, playerX: number, playerZ: number): void {
    if (!this.active) return;
    const { hooks } = this;
    const { powerGrid } = hooks;
    const safeDt = Math.max(0, Math.min(0.25, dt));
    this.elapsed += safeDt;
    this.phaseTime += safeDt;

    if (this.phase === 'failing') {
      if (this.failStage === 0 && this.phaseTime >= 3) {
        this.failStage = 1;
        powerGrid.failDistrict('arts-4', 155, -155, 58);
        powerGrid.failDistrict('oldtown-1', -155, 155, 58);
        hooks.onCall('DISPATCH', 'Neon Mile and Cobble Row are out. The hospital and the precinct are on generators.');
      } else if (this.failStage === 1 && this.phaseTime >= 6.5) {
        this.failStage = 2;
        powerGrid.failDistrict('residential-3', -165, -155, 62);
        powerGrid.failDistrict('industrial-2', 185, 165, 62);
      } else if (this.phaseTime >= FAIL_DURATION) this.enterChase();
      return;
    }

    if (this.phase === 'chase') {
      const van = hooks.onStepCrewVan(safeDt);
      if (!van) {
        this.fail('The van got away');
        return;
      }
      this.vanHp = Math.max(0, Math.round(van.hp));
      this.van.x = van.x;
      this.van.z = van.z;
      if (!this.seen && Math.hypot(van.x - playerX, van.z - playerZ) < 55) {
        this.seen = true;
        hooks.onCall('DISPATCH', 'That’s them, no lights. Ram the van until it stops.');
      }
      if (van.stopped || van.hp <= 0) {
        this.score += Math.round(1200 + Math.max(0, CHASE_LIMIT - this.phaseTime) * 18);
        this.checkpoint = 'restore';
        this.enterRestore();
      } else if (this.phaseTime >= CHASE_LIMIT) this.fail('The van got away');
      return;
    }

    if (this.phase === 'restore') {
      const sub = CITY_SUBSTATIONS[this.restoredCount];
      if (Math.hypot(playerX - sub.x, playerZ - sub.z) <= SUBSTATION_RADIUS) {
        powerGrid.restoreDistrict(sub.id, sub.x, sub.z, 84);
        this.restoredCount++;
        this.score += 650;
        hooks.onRestored?.(sub);
        const next = CITY_SUBSTATIONS[this.restoredCount];
        if (next) hooks.onCall('CONTROL', `${sub.name} is back. ${next.name} next.`);
        else {
          this.score += 1500;
          this.phase = 'finale';
          this.phaseTime = 0;
          hooks.setBlackoutAudio(false);
          hooks.onCall('DISPATCH', 'Look up. The whole city is back on. Good driving.');
        }
      } else if (this.phaseTime >= RESTORE_LIMIT) this.fail('The generators ran dry');
      return;
    }

    if (this.phaseTime >= FINALE_DURATION) {
      this.score += Math.round(Math.max(0, FAIL_DURATION + CHASE_LIMIT + RESTORE_LIMIT - this.elapsed) * 5);
      this.checkpoint = 'start';
      this.cleanup('passed');
      hooks.onReward(LIGHTS_OUT_REWARD, this.score);
    }
  }

  /** It is over, one way or another: everything as it was. Nothing happens when it isn't on. */
  cleanup(reason: LightsOutExit): void {
    if (!this.active) return;
    const { hooks } = this;
    this.lastExit = reason;
    this.phase = 'idle';
    this.phaseTime = 0;
    hooks.onReleaseCrewVan();
    hooks.powerGrid.restoreAll();
    hooks.setBlackoutAudio(false);
    if (this.savedHour !== null) hooks.setHour(this.savedHour, reason === 'mapChange' || reason === 'reload');
    this.savedHour = null;
  }

  snapshot(): LightsOutSnapshot {
    const { phase } = this;
    if (phase === 'chase') return { phase, timeLeft: CHASE_LIMIT - this.phaseTime, goal: this.seen ? `Stop the dark van · ${this.vanHp}%` : 'Find the van without lights', target: this.van };
    if (phase === 'restore') {
      const sub = CITY_SUBSTATIONS[this.restoredCount];
      return { phase, timeLeft: RESTORE_LIMIT - this.phaseTime, goal: `Restore ${sub.name} · ${this.restoredCount + 1} of ${CITY_SUBSTATIONS.length}`, target: sub };
    }
    return { phase, timeLeft: null, goal: phase === 'failing' ? 'The power is going' : phase === 'finale' ? 'The lights are back' : '', target: null };
  }

  private fail(why: string): void {
    const { score } = this;
    this.cleanup('failed');
    this.hooks.onFailed(why, score);
  }

  private enterChase(): void {
    this.phaseTime = 0;
    if (!this.hooks.onSpawnCrewVan(VAN_ROUND)) {
      this.checkpoint = 'restore';
      this.enterRestore();
      return;
    }
    this.phase = 'chase';
    this.hooks.onCall('CONTROL', 'The crew that did it is in a van with its lights off. Yours will find it.');
  }

  private enterRestore(): void {
    this.phase = 'restore';
    this.phaseTime = 0;
    this.hooks.onCall('CONTROL', 'Now the five substations, one by one. Rustwater Docks first, Glass Heights last.');
  }
}
