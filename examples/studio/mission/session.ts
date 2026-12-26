import { DirectorRun, type DirectorMission } from '../../../src/experimental/director';
import { sampleDirectorActor } from '../../../src/experimental/directorSequence';
import { speed, type VehicleState } from '../../../src/physics/arcadeVehicle';
import type { SceneRuntime } from '../../../src/experimental/runtime';
import type { Mix } from './document';

export type Pawn = VehicleState | SceneRuntime['player'];
export interface MissionGame {
  story?: import('./story').StoryGame;
  /** Names the mission's checkpoint among those of every other game at this address. */
  slot: string;
  /** Gameplay revision. Standalone v2 missions ignore objective wording. */
  revision: string;
  /** Exact previous-format revision, for unchanged games shipped before this support. */
  legacyRevision?: string;
  mission: DirectorMission;
  mix: Mix;
  previewAt?: number;
}
export type Mode = 'intro' | 'story' | 'play' | 'complete' | 'failed';
export const driving = (pawn: Pawn): pawn is VehicleState => 'heading' in pawn;

export class Session {
  mode: Mode = 'intro';
  readonly run: DirectorRun;
  time = 0;
  line = 0;
  replies: number[] = [];
  mix: Mix;
  bar = 0;
  constructor(
    readonly data: MissionGame,
    readonly pawn: Pawn,
  ) {
    this.run = new DirectorRun(data.mission);
    this.mix = { ...data.mix };
    this.time = Math.min(data.previewAt ?? 0, this.duration);
    if (!this.duration) this.skip();
  }
  get duration() {
    return this.data.mission.sequence?.duration ?? 0;
  }
  get phase() {
    if (this.mode === 'intro') return 'intro';
    return (this.run.index > 0 && this.run.index === this.run.mission.goals.length - 1) || this.run.remaining <= 15
      ? 'pressure'
      : 'drive';
  }
  get dialogue() {
    return this.run.mission.story?.[this.line];
  }
  skip() {
    if (this.mode !== 'intro') return;
    this.time = this.duration;
    this.bar = 0;
    this.mode = this.dialogue ? 'story' : 'play';
  }
  choose(index: number) {
    const c = this.dialogue?.choices[index];
    if (this.mode !== 'story' || !c) return;
    this.replies.push(index);
    if (c.next !== null) this.line = c.next;
    else {
      const phase = this.phase;
      this.run.index = c.start ?? 0;
      if (this.phase !== phase) this.bar = 0;
      this.mode = 'play';
    }
  }
  tick(dt: number) {
    if (this.mode === 'intro') {
      this.time = Math.min(this.time + dt, this.duration);
      if (this.time >= this.duration) this.skip();
    } else if (this.mode === 'play') {
      const p = this.pawn;
      const phase = this.phase;
      this.run.step(dt, {
        x: p.x,
        z: p.z,
        driving: driving(p),
        speed: driving(p) ? speed(p) : 0,
        stars: 0,
        wrecked: false,
        dead: false,
      });
      if (this.phase !== phase) this.bar = 0;
      if (this.run.complete) this.mode = 'complete';
      else if (this.run.failure) this.mode = 'failed';
    }
  }
  get cast() {
    return (
      this.data.mission.sequence?.actors.map((a) => ({ name: a.name, ...sampleDirectorActor(a, this.time) })) ?? []
    );
  }
  checkpoint() {
    if (this.mode !== 'play') throw Error('Reach gameplay to save a checkpoint.');
    const { index, elapsed, held } = this.run;
    return JSON.stringify({
      version: 1,
      revision: this.data.revision,
      time: this.time,
      cast: this.cast,
      pawn: this.pawn,
      replies: this.replies,
      index,
      elapsed,
      held,
      phase: this.phase,
      bar: this.bar,
      mix: this.mix,
    });
  }
  /** Replay the branch and sample the cast at the saved time. Commit only after every field has passed. */
  restore(text: string) {
    if (text.length > 64000) return false;
    try {
      const c = JSON.parse(text);
      if (
        c?.version !== 1 ||
        (c.revision !== this.data.revision &&
          (!this.data.legacyRevision || c.revision !== this.data.legacyRevision)) ||
        c.time !== this.duration ||
        !Array.isArray(c.replies)
      )
        return false;
      const check = new Session(this.data, { ...this.pawn });
      check.skip();
      for (const n of c.replies) {
        if (!Number.isInteger(n) || check.mode !== 'story' || !check.dialogue?.choices[n]) return false;
        check.choose(n);
      }
      if (check.mode !== 'play' || JSON.stringify(check.cast) !== JSON.stringify(c.cast)) return false;
      if (!Number.isInteger(c.index) || c.index < check.run.index || c.index >= this.run.mission.goals.length)
        return false;
      Object.assign(check.run, { index: c.index, elapsed: c.elapsed, held: c.held });
      if (
        !Number.isFinite(c.elapsed) ||
        c.elapsed < 0 ||
        check.run.remaining <= 0 ||
        !Number.isFinite(c.held) ||
        c.held < 0 ||
        c.held > check.run.goal!.hold ||
        c.held > c.elapsed
      )
        return false;
      if (c.phase !== check.phase || !Number.isSafeInteger(c.bar) || c.bar < 0 || c.bar > 1e7) return false;
      if (
        ![c.mix.music, c.mix.effects].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
        c.mix.source !== this.data.mix.source
      )
        return false;
      for (const [key, value] of Object.entries(check.pawn)) {
        const v = c.pawn[key];
        if (typeof value === 'boolean' ? typeof v !== 'boolean' : !Number.isFinite(v) || Math.abs(v) > 1e7)
          return false;
        Object.assign(check.pawn, { [key]: v });
      }
      Object.assign(this.pawn, check.pawn);
      Object.assign(this.run, { index: c.index, elapsed: c.elapsed, held: c.held });
      this.time = c.time;
      this.line = check.line;
      this.replies = check.replies;
      this.mode = 'play';
      this.bar = c.bar;
      this.mix.music = c.mix.music;
      this.mix.effects = c.mix.effects;
      return true;
    } catch {
      return false;
    }
  }
}
