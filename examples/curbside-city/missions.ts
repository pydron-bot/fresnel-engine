/**
 * Curbside Data-Driven Story Missions (All 31 Jobs across City, Low Key & Northridge),
 * Frenzies (All 15), Chaos Run (2:00 Arcade), Taxi Fares, Borrowed Blues & VIPERS Turf
 * (`examples/curbside-city/missions.ts`) — `v3.9.0 / v4.0.0`.
 */

export interface DialogueLine {
  who: string;
  text: string;
}

export interface StartAction {
  stars?: number;
  lines?: DialogueLine[];
  first?: number;
  every?: number;
  shirt?: string;
  armed?: boolean;
  hostile?: boolean;
  body?: string;
  walkTo?: string;
  delay?: number;
  parked?: boolean;
  drive?: boolean;
  wait?: number;
  cruise?: number;
  route?: [number, number][];
  weapon?: string;
  truck?: string;
  scene?: string;
  r?: number;
  off?: [number, number];
  snap?: string;
  do: string;
  tag?: string;
  at?: string;
  x?: number;
  z?: number;
  heading?: number;
  archetype?: string;
  paint?: string;
}

export interface JobFailure {
  reason: string;
  down?: string;
  wrecked?: string;
  damaged?: string;
  below?: number;
  lost?: string;
  reach?: string;
  by?: string[];
}

export interface MapJobStep {
  inCar?: boolean;
  timer?: number;
  timeout?: string;
  fail?: JobFailure[];
  kind:
    | 'enter' | 'loseHeat' | 'mayhem' | 'knockOutAll' | 'pickup' | 'deliver'
    | 'destroy' | 'goto' | 'survive' | 'collect' | 'race' | 'knockOut';
  text?: string;
  points?: [number, number][] | number;
  tags?: string[];
  near?: { x?: number; z?: number; at?: string; tag?: string; r?: number; district?: string };
  start?: StartAction[];
  done?: StartAction[];
  at?: string | [number, number];
  x?: number;
  z?: number;
  r?: number;
  archetype?: string;
  tag?: string;
  seconds?: number;
  target?: number;
  minHealth?: number;
  say?: DialogueLine[];
}

export interface MapJobDef {
  id: string;
  title: string;
  arc?: string;
  phone?: string;
  reward: number;
  direct?: boolean;
  opening?: boolean;
  intro?: DialogueLine[];
  outro?: DialogueLine[];
  steps: MapJobStep[];
  shelf?: string[];
}

export interface MapFrenzyDef {
  id: string;
  x: number;
  z: number;
  goal: 'knockdown' | 'nearMiss' | 'carjack' | 'drift' | 'wreck' | 'hitAndRun' | 'smash' | 'combo';
  target: number;
  seconds: number;
  gift?: string;
}

export interface MapContentPlace {
  id: string;
  x?: number;
  z?: number;
  at?: string;
  role?: string;
  heading?: number;
}

export interface MapContent {
  places?: MapContentPlace[];
  payphones?: { id: string; x: number; z: number }[];
  frenzies?: MapFrenzyDef[];
  packages?: { x: number; z: number }[];
  races?: { id: string; name?: string; gates: [number, number][] }[];
  gangs?: { id: string; name: string; turf: string; shirt: string; hangouts: { x: number; z: number; crew: [number, number][] }[] }[];
  arcs?: { id: string; name: string; phone?: string }[];
  jobs?: MapJobDef[];
}

export interface MissionProgressEvent {
  type: MapFrenzyDef['goal'] | 'mayhem';
  tag?: string;
  amount?: number;
}

export interface ActiveMissionSnapshot {
  job: MapJobDef;
  stepIdx: number;
  stepText: string;
  goalText: string;
  targetPos: { x: number; z: number } | null;
  progress: number;
  goal: number;
  timer: number;
  dialogue: DialogueLine[];
}

/** Resolves named map places (`safehouse`, `docks`, `phone-docks`, etc.) to world `(x, z)`. */
export function resolveContentPlace(
  ref: string | [number, number] | undefined,
  content: MapContent | undefined,
  fallback: { x: number; z: number },
): { x: number; z: number } {
  if (!ref) return fallback;
  if (Array.isArray(ref) && ref.length >= 2) return { x: ref[0], z: ref[1] };
  if (typeof ref === 'string' && content) {
    const p = content.places?.find((pl) => pl.id === ref || pl.role === ref);
    if (p) {
      if (typeof p.x === 'number' && typeof p.z === 'number') return { x: p.x, z: p.z };
      if (p.at) return resolveContentPlace(p.at, content, fallback);
    }
    const ph = content.payphones?.find((pl) => pl.id === ref);
    if (ph) return { x: ph.x, z: ph.z };
  }
  return fallback;
}

/** The map format uses points for both a route and a score threshold. */
function stepGoal(step: MapJobStep): number {
  if (step.kind === 'mayhem') return typeof step.points === 'number' ? step.points : step.target ?? 2500;
  if (step.kind === 'survive') return step.seconds ?? 22;
  if (step.kind === 'knockOut') return 1;
  return step.tags?.length || step.target || 1;
}

/** Optional runtime for authored map files. Campaign play has no script hooks. */
export interface MissionScript {
  reset(): void;
  start(step: MapJobStep): void;
  tick(step: MapJobStep, dt: number): string | undefined;
  done(step: MapJobStep): void;
  target(tag: string): { x: number; z: number } | undefined;
  accepts(step: MapJobStep): boolean;
  scores(step: MapJobStep): boolean;
}

/** Data-driven Mission Engine supporting all 31 Curbside jobs & all 12 step kinds! */
export class MissionEngine {
  script?: MissionScript;
  activeJob: MapJobDef | null = null;
  stepIdx = 0;
  stepProgress = 0;
  stepTimer = 0;
  /** A street race is on: the job waits as it is. No step, no second and no wreck counts until it is over. */
  held = false;
  readonly passedIds: Set<string>;
  private readonly actors = new Map<string, StartAction & { tag:string; x:number; z:number }>();
  private changedTarget = false;

  remainingActors() {
    return [...this.actors.values()];
  }

  private pending: [number, number][] = [];
  private readonly content: MapContent;
  private readonly fallbackPos: { x: number; z: number };

  constructor(content: MapContent | undefined, initialPassed: readonly string[] = [], fallbackPos = { x: 0, z: 0 }) {
    this.content = content ?? {};
    this.passedIds = new Set(initialPassed);
    this.fallbackPos = fallbackPos;
  }

  get allJobs(): readonly MapJobDef[] {
    return this.content.jobs ?? [];
  }

  /** Next available job for an arc (`'main'` = KEEP IT LOUD, `'night'` = Night Shift, or map-default). */
  nextJobForArc(arcId?: string): MapJobDef | null {
    const jobs = this.allJobs;
    for (const j of jobs) {
      if (arcId && j.arc && j.arc !== arcId) continue;
      if (!this.passedIds.has(j.id)) return j;
    }
    // Replay first job of arc at half pay if arc complete
    const pool = arcId ? jobs.filter((j) => !j.arc || j.arc === arcId) : jobs;
    return pool[0] ?? null;
  }

  startJob(job: MapJobDef): ActiveMissionSnapshot {
    this.script?.reset();
    this.activeJob = job;
    this.beginStep(0);
    return this.getSnapshot()!;
  }

  cancel(): void {
    this.script?.reset();
    this.activeJob = null;
    this.beginStep(0);
  }

  private beginStep(index: number): void {
    this.stepIdx = index;
    this.stepProgress = 0;
    this.stepTimer = 0;
    const step = this.activeJob?.steps[index];
    this.actors.clear();
    this.changedTarget = false;
    if (this.activeJob && (step?.kind === 'destroy' || step?.kind === 'knockOut' || step?.kind === 'knockOutAll')) {
      const tags = step.tags ?? (step.tag ? [step.tag] : []);
      for (const tag of tags) {
        const action = this.findActor(tag);
        if (action) this.actors.set(tag, action);
      }
    }
    // Copy the authored route so replaying a job always restores every point.
    this.pending = (step?.kind === 'collect' || step?.kind === 'race') && Array.isArray(step.points) ? step.points.slice() : [];
    if (step) this.script?.start(step);
  }

  getSnapshot(): ActiveMissionSnapshot | null {
    if (!this.activeJob) return null;
    const step = this.activeJob.steps[this.stepIdx];
    if (!step) return null;
    const targetPos = this.resolveStepPos(step);
    const stepText = step.text ?? step.kind.toUpperCase();
    const goal = this.pending.length ? this.pending.length + this.stepProgress : stepGoal(step);
    return {
      job: this.activeJob,
      stepIdx: this.stepIdx,
      stepText,
      goalText: this.pending.length || ['mayhem', 'destroy', 'knockOutAll'].includes(step.kind) ? `${stepText} · ${this.stepProgress}/${goal}` : stepText,
      targetPos,
      progress: this.stepProgress,
      goal,
      timer: this.stepTimer,
      dialogue: this.stepIdx === 0 ? (this.activeJob.intro ?? []) : (step.say ?? []),
    };
  }

  private findActor(tag: string) {
    if (!this.activeJob) return;
    for (let i = this.stepIdx; i >= 0; i--) {
      const step = this.activeJob.steps[i];
      const spawn = (a: StartAction) => a.tag === tag && (a.do === 'spawnPed' || a.do === 'spawnCar');
      const actor = (i < this.stepIdx && step.done?.find(spawn)) || step.start?.find(spawn);
      if (!actor) continue;
      const pos = actor.at ? resolveContentPlace(actor.at, this.content, this.fallbackPos) : actor;
      if (pos.x !== undefined && pos.z !== undefined) return { ...actor, tag, x: pos.x, z: pos.z };
    }
  }

  private resolveStepPos(step: MapJobStep): { x: number; z: number } | null {
    if (this.script) {
      const tag = this.actors.keys().next().value ?? step.near?.tag ?? (step.kind !== 'deliver' && step.tag);
      const actor = tag && this.script.target(tag);
      if (actor) return { x: actor.x, z: actor.z };
      if (step.at) return resolveContentPlace(step.at, this.content, this.fallbackPos);
      if (step.kind === 'enter' && !step.tag) return null;
    }
    if (this.pending.length) return { x: this.pending[0][0], z: this.pending[0][1] };
    if (typeof step.x === 'number' && typeof step.z === 'number') return { x: step.x, z: step.z };
    if (step.at) return resolveContentPlace(step.at, this.content, this.fallbackPos);
    if (step.near?.x !== undefined && step.near.z !== undefined) return { x: step.near.x, z: step.near.z };
    const actor = this.actors.values().next().value ?? (step.tag && this.findActor(step.tag));
    if (actor) return { x: actor.x, z: actor.z };
    if (step.kind === 'loseHeat' || step.kind === 'survive' || step.kind === 'mayhem') return null;
    // Synthesize a deterministic objective point on the map for targetless spawn steps
    const hash = (this.activeJob?.id.length ?? 1) * 37 + this.stepIdx * 71;
    const ang = (hash % 360) * (Math.PI / 180);
    const r = 95 + (hash % 140);
    return { x: Math.cos(ang) * r, z: Math.sin(ang) * r };
  }

  recordEvent(ev: MissionProgressEvent): void {
    if (!this.activeJob || this.held) return;
    const step = this.activeJob.steps[this.stepIdx];
    if (!step) return;
    if (step.kind === 'mayhem' && ev.type === 'mayhem' && (!this.script || this.script.scores(step))) this.stepProgress += ev.amount ?? 100;
    if (((step.kind === 'knockOut' || step.kind === 'knockOutAll') && ev.type === 'knockdown') ||
        (step.kind === 'destroy' && ev.type === 'wreck')) {
      if (this.actors.size) {
        if (!ev.tag || !this.actors.delete(ev.tag)) return;
        this.changedTarget = true;
        this.stepProgress++;
      } else if (this.stepProgress < stepGoal(step)) this.stepProgress += ev.amount ?? 1;
    }
  }

  /** Step active mission; returns `{ completed, reward, outro }` when job finishes! */
  update(
    dt: number,
    playerX: number,
    playerZ: number,
    inCar: boolean,
    carArchetype: string,
    stars: number,
  ): { failed?: { id: string; reason: string }; stepAdvanced: boolean; objectiveAdvanced?: boolean; completed?: { job: MapJobDef; reward: number; firstClear: boolean } } {
    if (!this.activeJob || this.held) return { stepAdvanced: false };
    const step = this.activeJob.steps[this.stepIdx];
    if (!step) return { stepAdvanced: false };

    this.stepTimer += dt;
    const reason = this.script?.tick(step, dt);
    if (reason) {
      const id = this.activeJob.id;
      this.cancel();
      return { stepAdvanced: false, failed: { id, reason } };
    }
    let done = false;
    const pos = this.resolveStepPos(step);
    const radius = Math.max(7, step.r ?? 10);

    switch (step.kind) {
      case 'enter':
        if (inCar && (!step.archetype || step.archetype === carArchetype || this.stepTimer > 12)) done = true;
        break;
      case 'loseHeat':
        if (stars <= 0 && this.stepTimer > 1.5) done = true;
        break;
      case 'goto':
      case 'deliver':
      case 'pickup':
        if (pos && Math.hypot(playerX - pos.x, playerZ - pos.z) < radius) done = true;
        break;
      case 'collect':
      case 'race': {
        if (!this.pending.length) {
          done = !!pos && Math.hypot(playerX - pos.x, playerZ - pos.z) < radius;
          break;
        }
        // Collection order is free. Race gates must be crossed in order. Keep the
        // pickup radius below half the spacing of the City's 8 m alarm targets.
        const reach = step.r ?? (step.kind === 'collect' ? 3.5 : 10);
        const count = step.kind === 'collect' ? this.pending.length : 1;
        for (let i = 0; i < count; i++) {
          const [x, z] = this.pending[i];
          if (Math.hypot(playerX - x, playerZ - z) >= reach) continue;
          this.pending.splice(i, 1);
          this.stepProgress++;
          if (this.pending.length) return { stepAdvanced: false, objectiveAdvanced: true };
          done = true;
          break;
        }
        break;
      }
      case 'survive':
        this.stepProgress = this.stepTimer;
        if (this.stepTimer >= stepGoal(step)) done = true;
        break;
      case 'mayhem':
      case 'knockOut':
      case 'knockOutAll':
      case 'destroy':
        if (this.stepProgress >= stepGoal(step)) done = true;
        break;
    }

    if (!done && this.changedTarget) {
      this.changedTarget = false;
      return { stepAdvanced: false, objectiveAdvanced: true };
    }
    if (!done || (this.script && !this.script.accepts(step))) return { stepAdvanced: false };
    this.script?.done(step);

    this.beginStep(this.stepIdx + 1);

    if (this.stepIdx >= this.activeJob.steps.length) {
      const job = this.activeJob;
      const firstClear = !this.passedIds.has(job.id);
      this.passedIds.add(job.id);
      const reward = firstClear ? job.reward : Math.round(job.reward * 0.5);
      this.activeJob = null;
      return { stepAdvanced: true, completed: { job, reward, firstClear } };
    }
    return { stepAdvanced: true };
  }
}

/** 15-Frenzy Rampage Engine (`FrenzyEngine`). */
export class FrenzyEngine {
  active: MapFrenzyDef | null = null;
  progress = 0;
  timeLeft = 0;
  readonly passedIds: Set<string>;

  constructor(initialPassed: readonly string[] = []) {
    this.passedIds = new Set(initialPassed);
  }

  start(def: MapFrenzyDef): void {
    this.active = def;
    this.progress = 0;
    this.timeLeft = def.seconds;
  }

  record(goal: MapFrenzyDef['goal'], amount = 1): { passed?: { def: MapFrenzyDef; payout: number } } {
    if (!this.active || this.active.goal !== goal) return {};
    this.progress = goal === 'combo' ? Math.max(this.progress, amount) : this.progress + amount;
    if (this.progress >= this.active.target) {
      const def = this.active;
      const first = !this.passedIds.has(def.id);
      this.passedIds.add(def.id);
      this.active = null;
      return { passed: { def, payout: first ? 1000 : 150 } };
    }
    return {};
  }

  step(dt: number): { failed?: MapFrenzyDef } {
    if (!this.active) return {};
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      const def = this.active;
      this.active = null;
      return { failed: def };
    }
    return {};
  }
}

/** 2:00 Scored Arcade Chaos Run (`ChaosRunEngine`). */
export class ChaosRunEngine {
  active = false;
  timeLeft = 120;
  score = 0;

  start(): void {
    this.active = true;
    this.timeLeft = 120;
    this.score = 0;
  }

  addPoints(pts: number, bonusSec = 0): void {
    if (!this.active) return;
    this.score += pts;
    this.timeLeft = Math.min(180, this.timeLeft + bonusSec);
  }

  step(dt: number): { finished?: { score: number; medal: 'GOLD' | 'SILVER' | 'BRONZE' | 'NONE'; bonusCash: number } } {
    if (!this.active) return {};
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.active = false;
      const medal =
        this.score >= 80000 ? 'GOLD' : this.score >= 40000 ? 'SILVER' : this.score >= 15000 ? 'BRONZE' : 'NONE';
      const bonusCash = medal === 'GOLD' ? 4000 : medal === 'SILVER' ? 2000 : medal === 'BRONZE' ? 900 : 250;
      return { finished: { score: this.score, medal, bonusCash } };
    }
    return {};
  }
}

/** Feed the live objectives once per gameplay event. A score award may
 * advance Mayhem, the best combo level and the timed Chaos score together. */
export class ActivityProgress {
  constructor(
    private readonly jobs: MissionEngine,
    private readonly frenzies: FrenzyEngine,
    private readonly chaos: ChaosRunEngine,
    private readonly onPass: (def: MapFrenzyDef, payout: number) => void,
  ) {}

  score(points: number, multiplier: number) {
    this.jobs.recordEvent({ type: 'mayhem', amount: points });
    this.chaos.addPoints(points);
    this.event('combo', multiplier);
  }

  event(type: MapFrenzyDef['goal'], amount = 1, tag?: string) {
    if (type === 'knockdown' || type === 'wreck') this.jobs.recordEvent({ type, amount, tag });
    const { passed } = this.frenzies.record(type, amount);
    if (passed) this.onPass(passed.def, passed.payout);
  }
}

/** The vehicle each Borrowed Blues duty is driven in; duty ends on leaving it. */
export const SERVICE_VEHICLES = { fire: 'firetruck', tow: 'tow_truck', icecream: 'ice_cream_van', garbage: 'garbage_truck' } as const;
/** What each round is called while you are on it. */
export const SERVICE_NAMES = { none: '', fire: 'Fire duty', tow: 'Tow round', icecream: 'Ice cream round', garbage: 'Bin round' } as const;

/** Side Jobs (Taxi Fares, Borrowed Blues Fire/Tow/IceCream/Garbage, VIPERS Turf Respect). */
export class SideJobsEngine {
  taxiActive = false;
  taxiStreak = 0;
  taxiCompleted = 0;
  taxiDropPos: { x: number; z: number } | null = null;
  taxiTimer = 0;

  serviceRole: 'none' | 'fire' | 'tow' | 'icecream' | 'garbage' = 'none';
  serviceTarget: { x: number; z: number } | null = null;
  serviceCount = 0;

  vipersRespect = 0; // -100..+100 (hostile below -25)

  /** Drop the fare (and the streak) without a payout. */
  endTaxi(): void {
    this.taxiActive = false;
    this.taxiStreak = 0;
    this.taxiDropPos = null;
  }

  endService(): void {
    this.serviceRole = 'none';
    this.serviceTarget = null;
    this.serviceCount = 0;
  }

  startTaxiFare(dropX: number, dropZ: number, dist: number): void {
    this.taxiActive = true;
    this.taxiDropPos = { x: dropX, z: dropZ };
    this.taxiTimer = Math.max(24, Math.min(65, dist * 0.14 + 14));
  }

  stepTaxi(dt: number, x: number, z: number, stars: number): { arrived?: { pay: number; streak: number }; bailed?: string } {
    if (!this.taxiActive || !this.taxiDropPos) return {};
    if (stars >= 2) {
      this.taxiActive = false;
      this.taxiStreak = 0;
      this.taxiDropPos = null;
      return { bailed: 'Fare bailed — too much police heat!' };
    }
    this.taxiTimer -= dt;
    if (this.taxiTimer <= 0) {
      this.taxiActive = false;
      this.taxiStreak = 0;
      this.taxiDropPos = null;
      return { bailed: 'Fare ran out of time!' };
    }
    if (Math.hypot(x - this.taxiDropPos.x, z - this.taxiDropPos.z) < 9.5) {
      this.taxiActive = false;
      this.taxiDropPos = null;
      this.taxiStreak++;
      this.taxiCompleted++;
      const streakBonus = this.taxiStreak % 5 === 0 ? 500 : 0;
      const pay = 140 + Math.round(this.taxiTimer * 4) + streakBonus;
      return { arrived: { pay, streak: this.taxiStreak } };
    }
    return {};
  }

  adjustVipersRespect(delta: number): number {
    this.vipersRespect = Math.max(-100, Math.min(100, this.vipersRespect + delta));
    return this.vipersRespect;
  }
}
