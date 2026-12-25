/**
 * "LIGHTS OUT" (`b1-lightsout`) — City blackout mission controller (`3–4 min`).
 *
 * Act 1 (`failing`):  Night falls (`23:15`); a coordinated hit cascades all 5 City districts dark block by block
 *                     while the Police Station and Hospital stay lit on generators.
 * Act 2 (`chase`):    Track the crew's getaway van driving **without headlights** (`lightsOut = true`) across
 *                     Rustwater Docks → Cobble Row → Maple Flats; spot it by your beams & red reflector/brake glints.
 *                     Stop/disable the van (`vanHp <= 0`) to unlock the **checkpoint** (`restore`).
 * Act 3 (`restore`):  Bring the 5 district substations back online one by one — Rustwater Docks, Maple Flats,
 *                     Cobble Row, Neon Mile, and finally **Glass Heights** for the full skyline surge!
 * Act 4 (`finale`):   Celebrate the skyline lighting back up block by block, award `$6,000` + score, restore all.
 *
 * Every exit path (`passed`, `failed`, `left`, `arrested`, `wasted`, `mapChange`, `reload`) runs `cleanup(...)`,
 * guaranteeing power, sky glow, saved hour, radio, sound, and actors are 100% restored.
 */
import type { PowerGridController } from './powerGrid';

export type LightsOutPhase = 'idle' | 'failing' | 'chase' | 'restore' | 'finale';
export type LightsOutExit = 'passed' | 'failed' | 'left' | 'arrested' | 'wasted' | 'mapChange' | 'reload';

export interface SubstationDef {
  id: string;
  name: string;
  x: number;
  z: number;
}

export const LIGHTS_OUT_ID = 'b1-lightsout';
export const LIGHTS_OUT_TITLE = 'LIGHTS OUT';
export const LIGHTS_OUT_REWARD = 6000;
export const LIGHTS_OUT_HOUR = 23.25;

/** Five City districts restored in order — Glass Heights last for the full skyline surge finale. */
export const CITY_SUBSTATIONS: readonly SubstationDef[] = [
  { id: 'industrial-2', name: 'RUSTWATER DOCKS', x: 185, z: 165 },
  { id: 'residential-3', name: 'MAPLE FLATS', x: -165, z: -155 },
  { id: 'oldtown-1', name: 'COBBLE ROW', x: -155, z: 155 },
  { id: 'arts-4', name: 'NEON MILE', x: 155, z: -155 },
  { id: 'downtown-0', name: 'GLASS HEIGHTS', x: 0, z: -8 },
];

export interface LightsOutHooks {
  powerGrid: PowerGridController;
  getHour(): number;
  setHour(hour: number): void;
  setBlackoutAudio(active: boolean): void;
  onCall(who: string, text: string): void;
  onToast(text: string): void;
  onObjective(text: string, target: { x: number; z: number } | null): void;
  onReward(cash: number, score: number, reason: string): void;
  onSpawnCrewVan(route: readonly { x: number; z: number }[]): { ok: boolean; x: number; z: number };
  onStepCrewVan(dt: number, playerX: number, playerZ: number): { x: number; z: number; hp: number; stopped: boolean; escaped: boolean } | null;
  onReleaseCrewVan(): void;
  onRestoreDone?(): void;
}

export interface LightsOutSnapshot {
  phase: LightsOutPhase;
  elapsed: number;
  timeLeft: number;
  checkpoint: 'start' | 'restore';
  vanHp: number;
  restoredCount: number;
  totalSubstations: number;
  nextSubstation: SubstationDef | null;
  score: number;
  lastExit: LightsOutExit | null;
  active: boolean;
}

const FAIL_DURATION = 16;
const CHASE_LIMIT = 105;
const RESTORE_LIMIT = 150;
const FINALE_DURATION = 3.5;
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
  private savedHour: number | null = null;
  private cleanupCount = 0;
  private failStage = 0;
  private chaseTipSent = false;

  constructor(private readonly hooks: LightsOutHooks) {}

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /** Total times `cleanup` ran (useful in unit tests). */
  get cleanups(): number {
    return this.cleanupCount;
  }

  start(fromCheckpoint = false): void {
    if (this.active) this.cleanup('left');
    this.savedHour = this.hooks.getHour();
    this.hooks.setHour(LIGHTS_OUT_HOUR);
    this.lastExit = null;
    this.elapsed = 0;
    this.phaseTime = 0;
    this.failStage = 0;
    this.chaseTipSent = false;

    if (fromCheckpoint && this.checkpoint === 'restore') {
      this.restoredCount = 0;
      this.vanHp = 0;
      this.hooks.powerGrid.failAll(0, 0, 120);
      this.hooks.setBlackoutAudio(true);
      this.enterRestore(true);
      return;
    }

    this.checkpoint = 'start';
    this.vanHp = 100;
    this.restoredCount = 0;
    this.score = 0;
    this.phase = 'failing';
    this.hooks.setBlackoutAudio(true);
    this.hooks.powerGrid.failDistrict('downtown-0', 0, -20, 48);
    this.hooks.onCall('DISPATCH', 'Surge at Glass Heights! Grid is going down across the city!');
    this.hooks.onToast('LIGHTS OUT — High beams: H');
    this.hooks.onObjective('HOLD ON — The grid is failing', null);
  }

  retry(): void {
    this.start(this.checkpoint === 'restore');
  }

  /** Called once per simulation tick while active. */
  step(dt: number, playerX: number, playerZ: number): LightsOutSnapshot {
    if (!this.active) return this.snapshot();
    const safeDt = Math.max(0, Math.min(0.25, dt));
    this.elapsed += safeDt;
    this.phaseTime += safeDt;

    if (this.phase === 'failing') {
      if (this.failStage === 0 && this.phaseTime >= 3.0) {
        this.failStage = 1;
        this.hooks.powerGrid.failDistrict('arts-4', 155, -155, 58);
        this.hooks.powerGrid.failDistrict('oldtown-1', -155, 155, 58);
        this.hooks.onCall('DISPATCH', 'Neon Mile and Cobble Row just dropped. Hospital & precinct on backup!');
      } else if (this.failStage === 1 && this.phaseTime >= 6.5) {
        this.failStage = 2;
        this.hooks.powerGrid.failDistrict('residential-3', -165, -155, 62);
        this.hooks.powerGrid.failDistrict('industrial-2', 185, 165, 62);
        this.hooks.onCall('CONTROL', 'Total blackout. Crew spotted running dark near Rustwater Docks!');
      } else if (this.phaseTime >= FAIL_DURATION) {
        this.enterChase();
      }
      return this.snapshot();
    }

    if (this.phase === 'chase') {
      const van = this.hooks.onStepCrewVan(safeDt, playerX, playerZ);
      if (!van) {
        this.cleanup('failed');
        this.hooks.onToast('Mission failed — lost the crew');
        return this.snapshot();
      }
      this.vanHp = Math.max(0, Math.round(van.hp));
      const d = Math.hypot(van.x - playerX, van.z - playerZ);
      if (!this.chaseTipSent && d < 55) {
        this.chaseTipSent = true;
        this.hooks.onCall('DISPATCH', 'They killed their headlights! Keep your beams on their reflectors and stop that van!');
      }
      this.hooks.onObjective(`STOP THE DARK VAN (${this.vanHp}% HP)`, { x: van.x, z: van.z });
      if (van.stopped || van.hp <= 0) {
        this.score += Math.round(1200 + Math.max(0, CHASE_LIMIT - this.phaseTime) * 18);
        this.checkpoint = 'restore';
        this.hooks.onReleaseCrewVan();
        this.enterRestore(false);
        return this.snapshot();
      }
      if (van.escaped || this.phaseTime >= CHASE_LIMIT) {
        this.cleanup('failed');
        this.hooks.onCall('DISPATCH', 'Crew vanished into the dark. Try again.');
        this.hooks.onToast('LIGHTS OUT FAILED — Retry available');
        return this.snapshot();
      }
      return this.snapshot();
    }

    if (this.phase === 'restore') {
      const sub = CITY_SUBSTATIONS[this.restoredCount];
      if (!sub) {
        this.enterFinale();
        return this.snapshot();
      }
      this.hooks.onObjective(`RESTORE ${sub.name} (${this.restoredCount + 1}/${CITY_SUBSTATIONS.length})`, { x: sub.x, z: sub.z });
      if (Math.hypot(playerX - sub.x, playerZ - sub.z) <= SUBSTATION_RADIUS) {
        this.hooks.powerGrid.restoreDistrict(sub.id, sub.x, sub.z, 84);
        this.restoredCount++;
        this.score += 650 + (this.restoredCount === CITY_SUBSTATIONS.length ? 1500 : 0);
        if (this.restoredCount < CITY_SUBSTATIONS.length) {
          const next = CITY_SUBSTATIONS[this.restoredCount];
          this.hooks.onCall('CONTROL', `${sub.name} is back! Next breaker: ${next.name}.`);
          this.hooks.onToast(`${sub.name} ONLINE (${this.restoredCount}/${CITY_SUBSTATIONS.length})`);
        } else {
          this.enterFinale();
        }
        return this.snapshot();
      }
      if (this.phaseTime >= RESTORE_LIMIT) {
        this.cleanup('failed');
        this.hooks.onCall('CONTROL', 'Backup generators ran dry before the grid returned.');
        this.hooks.onToast('LIGHTS OUT FAILED — Checkpoint saved at Restore');
      }
      return this.snapshot();
    }

    if (this.phase === 'finale') {
      if (this.phaseTime >= FINALE_DURATION) {
        const finalScore = this.score + Math.round(Math.max(0, RESTORE_LIMIT - this.elapsed) * 5);
        this.score = finalScore;
        this.hooks.onReward(LIGHTS_OUT_REWARD, finalScore, 'LIGHTS OUT COMPLETE');
        this.cleanup('passed');
      }
    }
    return this.snapshot();
  }

  /**
   * Guaranteed teardown for EVERY exit path (`passed`, `failed`, `left`, `arrested`, `wasted`, `mapChange`, `reload`).
   * Safe to call multiple times or while idle.
   */
  cleanup(reason: LightsOutExit): void {
    this.cleanupCount++;
    this.lastExit = reason;
    this.phase = 'idle';
    this.phaseTime = 0;
    this.hooks.onReleaseCrewVan();
    this.hooks.powerGrid.restoreAll();
    this.hooks.setBlackoutAudio(false);
    if (this.savedHour !== null) {
      this.hooks.setHour(this.savedHour);
      this.savedHour = null;
    }
    this.hooks.onObjective('', null);
    this.hooks.onRestoreDone?.();
  }

  snapshot(): LightsOutSnapshot {
    const nextSub = this.phase === 'restore' ? CITY_SUBSTATIONS[this.restoredCount] ?? null : null;
    const limit = this.phase === 'chase' ? CHASE_LIMIT : this.phase === 'restore' ? RESTORE_LIMIT : this.phase === 'failing' ? FAIL_DURATION : 0;
    return {
      phase: this.phase,
      elapsed: this.elapsed,
      timeLeft: Math.max(0, limit - this.phaseTime),
      checkpoint: this.checkpoint,
      vanHp: this.vanHp,
      restoredCount: this.restoredCount,
      totalSubstations: CITY_SUBSTATIONS.length,
      nextSubstation: nextSub,
      score: this.score,
      lastExit: this.lastExit,
      active: this.active,
    };
  }

  private enterChase(): void {
    this.phase = 'chase';
    this.phaseTime = 0;
    const spawned = this.hooks.onSpawnCrewVan([
      { x: 185, z: 165 },
      { x: -155, z: 155 },
      { x: -165, z: -155 },
      { x: 155, z: -155 },
    ]);
    if (!spawned.ok) {
      this.checkpoint = 'restore';
      this.enterRestore(true);
      return;
    }
    this.hooks.onCall('CONTROL', 'Track the dark van! No headlights — look for brake glints and catch them in your beams!');
    this.hooks.onObjective('STOP THE DARK VAN (100% HP)', { x: spawned.x, z: spawned.z });
  }

  private enterRestore(fromCheckpoint: boolean): void {
    this.phase = 'restore';
    this.phaseTime = 0;
    const first = CITY_SUBSTATIONS[0];
    this.hooks.onCall(
      'CONTROL',
      fromCheckpoint
        ? 'Checkpoint: Crew secured! Flip all 5 substations — start at Rustwater Docks.'
        : 'Van disabled! Now flip the substations back one by one — save Glass Heights for last!',
    );
    this.hooks.onObjective(`RESTORE ${first.name} (1/${CITY_SUBSTATIONS.length})`, { x: first.x, z: first.z });
  }

  private enterFinale(): void {
    this.phase = 'finale';
    this.phaseTime = 0;
    this.hooks.setBlackoutAudio(false);
    this.hooks.onCall('DISPATCH', 'Glass Heights is lit! Whole skyline is back online — nice driving.');
    this.hooks.onToast('GLASS HEIGHTS ONLINE — Grid restored!');
    this.hooks.onObjective('WATCH THE SKYLINE LIGHT UP', null);
  }
}
