/**
 * DMS batch runner (`src/physics/dmsBatch.ts`): run a scenario many times with seeded variations (push
 * direction and strength, facing, hit body, drop time …) and score every run, so "does this tweak help?" is a
 * number instead of one lucky trajectory. Also sweeps one tunable over a list of values and compares results
 * against a saved baseline. Headless and deterministic (fixed-step supervisor, seeded variation).
 *
 * CLI: `npm run dms:batch -- --scenario knockdown --runs 48` (see `scripts/dms-batch.ts`).
 */
import * as THREE from 'three';
import { ARTICULATED_BODY, ARTICULATED_JOINT, ArticulatedHumanoid, type ArticulatedEnvironment } from './articulatedBody';
import type { DmsBehaviorName } from './dmsCore';
import { formatDmsEvent } from './dmsEvents';
import { applyDmsPreset, DMS_PRESETS, type DmsPresetId } from './dmsPresets';
import { DmsSupervisor, type DmsSupervisorConfig } from './dmsSupervisor';

const B = ARTICULATED_BODY;
const DT = 1 / 60;
const FALL_REACTIONS: readonly DmsBehaviorName[] = ['catchFall', 'smartFall', 'bodyRollUp', 'bodyRelax'];

/** Deterministic PRNG (mulberry32) in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a run of a scenario should end as. */
export type DmsExpectedOutcome = 'standing' | 'down' | 'any';

export interface DmsScenarioRun {
  readonly rig: ArticulatedHumanoid;
  readonly dms: DmsSupervisor;
  readonly env: ArticulatedEnvironment;
  /** Seeded variation in [0, 1); draw as many numbers as needed. */
  readonly rand: () => number;
  /** Called before each step `f` (0-based) — pushes etc. Return nothing. */
  each?: (f: number) => void;
}

export interface DmsScenario {
  readonly id: string;
  readonly description: string;
  /** Seconds simulated per run. */
  readonly seconds: number;
  readonly expected: DmsExpectedOutcome;
  /** Set up one run (place the rig, send messages); may return a per-step hook. */
  setup(run: Omit<DmsScenarioRun, 'each'>): ((f: number) => void) | void;
  /** Supervisor config for this scenario's runs. */
  readonly config?: Partial<DmsSupervisorConfig>;
  readonly env?: () => ArticulatedEnvironment;
  /**
   * Custom success test (instead of {@link expected}); return a failure description, or null on success.
   * `fell` is whether a falling reaction ever started.
   */
  judge?(run: { rig: ArticulatedHumanoid; dms: DmsSupervisor; fell: boolean }): string | null;
}

const FLAT: ArticulatedEnvironment = { heightAt: () => 0 };
const lerp = THREE.MathUtils.lerp;

/** Built-in scenarios. `preset:<id>` runs any entry of `DMS_PRESETS` (see {@link getDmsScenario}). */
export const DMS_SCENARIOS: Readonly<Record<string, DmsScenario>> = {
  shove: {
    id: 'shove',
    description: 'Standing, then a horizontal push on the chest (10–60 N·s over 8 frames, any direction). Should stay up.',
    seconds: 8,
    expected: 'standing',
    judge: ({ dms, fell }) => (fell ? 'fell' : dms.isActive('balance') && dms.balance.state === 'standing' ? null : `still ${dms.balance.state}`),
    setup({ rig, dms, rand }) {
      rig.resetStanding(0, 0, 0, rand() * Math.PI * 2);
      dms.reset(dms.balance.config.desiredYaw);
      const a = rand() * Math.PI * 2;
      const per = lerp(10, 60, rand()) / 8;
      const push = new THREE.Vector3(Math.sin(a) * per, 0, Math.cos(a) * per);
      return (f) => {
        if (f >= 30 && f < 38) rig.applyImpulseAtBody(B.CHEST, push);
      };
    },
  },
  knockdown: {
    id: 'knockdown',
    description: 'A hard upward-and-sideways blast into catchFall, any facing. Should get back up and stay up.',
    seconds: 25,
    expected: 'standing',
    setup({ rig, dms, rand }) {
      const yaw = rand() * Math.PI * 2;
      rig.resetStanding(0, 0, 0, yaw);
      dms.reset(yaw);
      const a = rand() * Math.PI * 2;
      rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(Math.sin(a), 4, Math.cos(a)).multiplyScalar(lerp(45, 75, rand())));
      dms.send('catchFall');
    },
  },
  shot: {
    id: 'shot',
    description: 'Shot in a random body part (12–45 N·s, any direction). Should end standing (getting up if knocked down).',
    seconds: 20,
    expected: 'standing',
    setup({ rig, dms, rand }) {
      const yaw = rand() * Math.PI * 2;
      rig.resetStanding(0, 0, 0, yaw);
      dms.reset(yaw);
      const bodies = [B.CHEST, B.SPINE, B.PELVIS, B.HEAD, B.UPPER_ARM_L, B.UPPER_ARM_R, B.THIGH_L, B.THIGH_R];
      const body = bodies[Math.floor(rand() * bodies.length)];
      const a = rand() * Math.PI * 2;
      const impulse = lerp(12, 45, rand());
      return (f) => {
        if (f === 30) dms.send('shot', { bodyIndex: body, dir: new THREE.Vector3(Math.sin(a), 0.05, Math.cos(a)), impulse });
      };
    },
  },
  dropped: {
    id: 'dropped',
    description: 'Carried (any facing, hold 1.1–1.5 m high) for 2–4 s, then dropped. Should get back up and stay up.',
    seconds: 25,
    expected: 'standing',
    setup({ rig, dms, rand }) {
      const yaw = rand() * Math.PI * 2;
      rig.resetStanding(0, 0, 0, yaw);
      dms.reset(yaw);
      // (A body hanging still ends up in the same state whatever the carry time, so vary facing and hold.)
      const back = lerp(0.1, 0.45, rand());
      const hold = new THREE.Vector3(-Math.sin(yaw) * back, lerp(1.1, 1.5, rand()), -Math.cos(yaw) * back);
      dms.send('carried', { pelvis: hold, duration: lerp(2, 4, rand()) });
    },
  },
  ledge: {
    id: 'ledge',
    description: 'Standing near a 1 m drop and pushed toward it (8–28 N·s). Succeeds when it stays on the ledge without falling.',
    seconds: 6,
    expected: 'standing',
    judge: ({ rig, fell }) => (fell ? 'fell' : rig.bodies[B.PELVIS].pos.y < 1.5 ? 'went over the edge' : null),
    config: { autoGrab: false },
    env: () => ({ heightAt: () => 0, boxes: [{ cx: 0, cy: 0.5, cz: -2, hx: 2, hy: 0.5, hz: 2.25 }] }),
    setup({ rig, dms, rand }) {
      rig.resetStanding(0, 1, lerp(-0.08, 0.05, rand()), 0);
      dms.reset(0);
      const per = lerp(8, 28, rand()) / 8;
      return (f) => {
        if (f >= 40 && f < 48) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, per));
      };
    },
  },
};

/**
 * Diagnostic scenarios (excluded from default `--all` baseline checks so `docs/dms-baseline.json` stays comparable).
 * Available by id through {@link getDmsScenario} and `dms:batch --scenario <id>`.
 */
export const DMS_DIAGNOSTIC_SCENARIOS: Readonly<Record<string, DmsScenario>> = {
  quietStanding: {
    id: 'quietStanding',
    description: 'Matched-yaw quiet standing for 8 s with no impulse. Should stay standing.',
    seconds: 8,
    expected: 'standing',
    judge: ({ dms, fell }) => (fell ? 'fell' : dms.isActive('balance') && dms.balance.state === 'standing' ? null : `still ${dms.balance.state}`),
    setup({ rig, dms, rand }) {
      const yaw = rand() * Math.PI * 2;
      rig.resetStanding(0, 0, 0, yaw);
      dms.reset(yaw);
    },
  },
  shoveMatchedYaw: {
    id: 'shoveMatchedYaw',
    description: 'Versioned shove fixture with matched rig & desired yaw (same random draws, direction & magnitude as legacy shove).',
    seconds: 8,
    expected: 'standing',
    judge: ({ dms, fell }) => (fell ? 'fell' : dms.isActive('balance') && dms.balance.state === 'standing' ? null : `still ${dms.balance.state}`),
    setup({ rig, dms, rand }) {
      const yaw = rand() * Math.PI * 2;
      rig.resetStanding(0, 0, 0, yaw);
      dms.reset(yaw);
      const a = rand() * Math.PI * 2;
      const per = lerp(10, 60, rand()) / 8;
      const push = new THREE.Vector3(Math.sin(a) * per, 0, Math.cos(a) * per);
      return (f) => {
        if (f >= 30 && f < 38) rig.applyImpulseAtBody(B.CHEST, push);
      };
    },
  },
};

/** A built-in scenario by id, diagnostic scenario by id, or `preset:<id>` for any `DMS_PRESETS` entry (dms engine only). */
export function getDmsScenario(id: string): DmsScenario {
  const s = DMS_SCENARIOS[id] ?? DMS_DIAGNOSTIC_SCENARIOS[id];
  if (s) return s;
  if (id.startsWith('preset:')) {
    const pid = id.slice(7) as DmsPresetId;
    const def = DMS_PRESETS.find((p) => p.id === pid);
    if (!def) throw new Error(`Unknown DMS preset "${pid}"`);
    if (def.engine !== 'dms') throw new Error(`Preset "${pid}" runs on the ${def.engine} engine; the batch runner only runs DMS presets`);
    return {
      id,
      description: def.description,
      seconds: 25,
      expected: def.outcome === 'down' ? 'down' : def.outcome === 'moving' ? 'any' : 'standing',
      setup({ rig, dms, env, rand }) {
        const res = applyDmsPreset(pid, {
          rig,
          dms,
          env,
          origin: new THREE.Vector3(0, 0, 0),
          yaw: rand() * Math.PI * 2,
          grabEdge: new THREE.Vector3(1.5, 2.0, 0),
          vaultAnchor: new THREE.Vector3(0, 0.92, 0.8),
        });
        let push = res.pushFrames;
        return () => {
          if (push-- > 0) rig.applyImpulseAtBody(B.CHEST, res.pushImpulse);
        };
      },
    };
  }
  throw new Error(`Unknown DMS scenario "${id}" (built-in: ${Object.keys(DMS_SCENARIOS).join(', ')}, or preset:<id>)`);
}

/** Score of one run. */
export interface DmsRunResult {
  readonly seed: number;
  /** Ended as the scenario expects. */
  readonly success: boolean;
  /** Ended standing on balance (not stepping). */
  readonly standingAtEnd: boolean;
  /** A falling reaction started at some point. */
  readonly fell: boolean;
  /** Fell again after having stood back up. */
  readonly refell: boolean;
  /** Seconds from the first fall until finally standing (null: never fell, or never stood again). */
  readonly timeToStand: number | null;
  readonly getUpAttempts: number;
  /** Get-ups handed over to balance by the timeout rather than settled. */
  readonly getUpTimeouts: number;
  readonly gaveUp: boolean;
  /** Largest capture-point offset while balancing (m). */
  readonly maxIcp: number;
  /** Mean per-step change of body angular velocity over the last 2 s (≈ 0 at rest; thrashing ≫ 1). */
  readonly endJitter: number;
  /** Fraction of steps in which any leg motor was saturated. */
  readonly legSaturation: number;
  /** Cumulative absolute mechanical work (J) done by external assists during the run. */
  readonly assistWork: number;
  /** Cumulative linear impulse (N·s) applied by external assists during the run. */
  readonly assistImpulse: number;
  /** Cumulative angular impulse (N·m·s) applied by external assists during the run. */
  readonly assistAngularImpulse: number;
  /** Why it failed (last few events), when it did. */
  readonly failure?: string;
}

export interface DmsBatchProtocol {
  readonly version: 2;
  readonly seed: number;
  readonly runs: number;
  readonly seconds: number;
  readonly mode: string;
  readonly tuneFingerprint: string;
}

/** Stable deterministic fingerprint of a tunable override map. */
export function dmsTuneFingerprint(tune: Readonly<Record<string, number>>): string {
  const keys = Object.keys(tune).sort();
  return JSON.stringify(keys.map((k) => [k, tune[k]]));
}

/** Aggregate over runs. */
export interface DmsBatchSummary {
  readonly scenario: string;
  readonly runs: number;
  readonly seed: number;
  readonly successRate: number;
  readonly fellRate: number;
  readonly refallRate: number;
  readonly timeToStandMedian: number | null;
  readonly timeToStandP90: number | null;
  readonly getUpTimeoutRate: number | null;
  readonly gaveUpRate: number;
  readonly maxIcpMean: number;
  readonly endJitterMean: number;
  readonly legSaturationMean: number;
  /** Mean external-assist absolute mechanical work per run (J). */
  readonly assistWorkMean: number;
  /** Mean external-assist linear impulse per run (N·s). */
  readonly assistImpulseMean: number;
  /** Mean external-assist angular impulse per run (N·m·s). */
  readonly assistAngularImpulseMean: number;
  /** Tunable overrides in effect (`DmsTunables.toJSON()`). */
  readonly tune: Record<string, number>;
  /** Protocol metadata for strict comparison (Follow-up Sec 2). */
  readonly protocol?: DmsBatchProtocol;
}

export interface DmsBatchResult {
  readonly summary: DmsBatchSummary;
  readonly results: readonly DmsRunResult[];
}

export interface DmsBatchOptions {
  readonly scenario: string | DmsScenario;
  readonly runs?: number;
  /** First seed; run `i` uses `seed + i`. Default 1. */
  readonly seed?: number;
  /** Tunable overrides (`{ 'getUp.timeout': 4 }`), applied to every run. */
  readonly tune?: Record<string, number>;
  /** Override the scenario's length (s). */
  readonly seconds?: number;
  /** Supervisor config on top of the scenario's. */
  readonly config?: Partial<DmsSupervisorConfig>;
  /** Makes the body of each run. Default: the average adult. */
  readonly body?: () => ArticulatedHumanoid;
}

const J = ARTICULATED_JOINT;
const LEG_JOINTS: readonly number[] = [J.HIP_L, J.KNEE_L, J.ANKLE_L, J.HIP_R, J.KNEE_R, J.ANKLE_R];

/** Run one seeded run and score it. */
export function runDmsScenario(scenarioOrId: string | DmsScenario, seed: number, opts: Omit<DmsBatchOptions, 'scenario' | 'runs' | 'seed'> = {}): DmsRunResult {
  const sc = typeof scenarioOrId === 'string' ? getDmsScenario(scenarioOrId) : scenarioOrId;
  const env = sc.env?.() ?? FLAT;
  const rig = opts.body?.() ?? new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig, { ...sc.config, ...opts.config });
  if (opts.tune) {
    const r = dms.tunables.load(opts.tune);
    if (r.unknown.length) throw new Error(`Unknown tunable(s): ${r.unknown.join(', ')}`);
  }
  const rand = seededRandom(seed * 2654435761);
  const seconds = opts.seconds ?? sc.seconds;
  const steps = Math.round(seconds / DT);
  const jitterFrom = steps - Math.round(2 / DT);
  const prevAng = rig.bodies.map((b) => b.frameAngVel.clone());
  let jitterSum = 0;
  let jitterN = 0;
  let maxIcp = 0;
  let saturatedSteps = 0;
  let fell = false;
  let firstFall = -1;
  let stoodAfterFall = -1;
  let refell = false;
  let getUpAttempts = 0;
  let getUpTimeouts = 0;
  /** Events leading up to the re-fall (for the failure text). */
  let refallContext = '';

  const offEvent = dms.events.onEvent((e) => {
    if (e.kind === 'start' && e.behavior && FALL_REACTIONS.includes(e.behavior)) {
      if (stoodAfterFall >= 0 && !refell) {
        refell = true;
        refallContext = dms.events.last(5).map(formatDmsEvent).join(' | ');
      }
      if (!fell) firstFall = e.step;
      fell = true;
      stoodAfterFall = -1;
    }
    if (e.kind === 'start' && e.behavior === 'getUp') getUpAttempts++;
    if (e.kind === 'end' && e.behavior === 'getUp' && e.reason.startsWith('timed out upright')) getUpTimeouts++;
    if (e.kind === 'balance' && e.what === 'standing' && fell) stoodAfterFall = e.step;
    if (e.kind === 'start' && e.behavior === 'balance' && fell && stoodAfterFall < 0) stoodAfterFall = e.step;
  });
  // (After subscribing: a scenario's setup may already knock the character down.)
  const each = sc.setup({ rig, dms, env, rand });
  rig.resetAssistStats();

  for (let f = 0; f < steps; f++) {
    each?.(f);
    dms.step(DT, env);
    if (dms.isActive('balance') && Number.isFinite(dms.balance.icpOffset)) {
      maxIcp = Math.max(maxIcp, dms.balance.icpOffset);
    }
    let sat = false;
    for (let k = 0; k < LEG_JOINTS.length; k++) if (rig.motorLoad[LEG_JOINTS[k]] >= 1) sat = true;
    if (sat) saturatedSteps++;
    if (f >= jitterFrom) {
      for (let b = 0; b < rig.bodies.length; b++) {
        jitterSum += rig.bodies[b].frameAngVel.distanceTo(prevAng[b]);
        prevAng[b].copy(rig.bodies[b].frameAngVel);
      }
      jitterN++;
    } else {
      for (let b = 0; b < rig.bodies.length; b++) prevAng[b].copy(rig.bodies[b].frameAngVel);
    }
  }
  offEvent();

  const standingAtEnd = dms.isActive('balance') && dms.balance.state === 'standing';
  const tel = dms.getTelemetry();
  const endJitter = jitterN ? jitterSum / (jitterN * rig.bodies.length) : 0;
  const settled = endJitter <= 1;
  const judged = sc.judge ? sc.judge({ rig, dms, fell }) : undefined;
  const success = judged !== undefined ? judged === null
    : sc.expected === 'standing' ? standingAtEnd && !refell && settled
      : sc.expected === 'down' ? !standingAtEnd && settled
        : true;
  const result: DmsRunResult = {
    seed,
    success,
    standingAtEnd,
    fell,
    refell,
    timeToStand: fell && standingAtEnd && stoodAfterFall >= 0 ? (stoodAfterFall - firstFall) * DT : null,
    getUpAttempts,
    getUpTimeouts,
    gaveUp: tel.gaveUpGettingUp,
    maxIcp,
    endJitter,
    legSaturation: saturatedSteps / steps,
    assistWork: rig.assistStats.work,
    assistImpulse: rig.assistStats.linearImpulse,
    assistAngularImpulse: rig.assistStats.angularImpulse,
  };
  if (success) return result;
  if (judged) return { ...result, failure: `${judged}. Last events: ${dms.events.last(4).map(formatDmsEvent).join(' | ')}` };
  if (refell) return { ...result, failure: `fell again after standing up: ${refallContext}` };
  const why = !settled ? `still moving at the end (jitter ${endJitter.toFixed(2)})`
    : sc.expected === 'standing' ? `not standing at the end (${tel.activeBehaviors.join(', ')}; balance ${tel.balanceState})`
      : 'standing at the end, expected down';
  return { ...result, failure: `${why}. Last events: ${dms.events.last(4).map(formatDmsEvent).join(' | ')}` };
}

const median = (xs: number[]): number | null => quantile(xs, 0.5);
function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Run a scenario `runs` times (seeds `seed … seed + runs − 1`) and summarise. */
export function runDmsBatch(opts: DmsBatchOptions): DmsBatchResult {
  const sc = typeof opts.scenario === 'string' ? getDmsScenario(opts.scenario) : opts.scenario;
  const runs = Math.max(1, Math.floor(opts.runs ?? 24));
  const seed = opts.seed ?? 1;
  const results: DmsRunResult[] = [];
  for (let i = 0; i < runs; i++) results.push(runDmsScenario(sc, seed + i, opts));
  const n = results.length;
  const stood = results.map((r) => r.timeToStand).filter((t): t is number => t !== null);
  const attempts = results.reduce((a, r) => a + r.getUpAttempts, 0);
  const tuneCopy = { ...(opts.tune ?? {}) };
  const mode = opts.config?.useLearnedBalance
    ? (opts.config?.useLearnedGetUp ? 'learned-both' : 'learned-balance')
    : 'procedural';
  return {
    results,
    summary: {
      scenario: sc.id,
      runs: n,
      seed,
      successRate: results.filter((r) => r.success).length / n,
      fellRate: results.filter((r) => r.fell).length / n,
      refallRate: results.filter((r) => r.refell).length / n,
      timeToStandMedian: median(stood),
      timeToStandP90: quantile(stood, 0.9),
      getUpTimeoutRate: attempts ? results.reduce((a, r) => a + r.getUpTimeouts, 0) / attempts : null,
      gaveUpRate: results.filter((r) => r.gaveUp).length / n,
      maxIcpMean: mean(results.map((r) => r.maxIcp)),
      endJitterMean: mean(results.map((r) => r.endJitter)),
      legSaturationMean: mean(results.map((r) => r.legSaturation)),
      assistWorkMean: mean(results.map((r) => r.assistWork)),
      assistImpulseMean: mean(results.map((r) => r.assistImpulse)),
      assistAngularImpulseMean: mean(results.map((r) => r.assistAngularImpulse)),
      tune: tuneCopy,
      protocol: {
        version: 2,
        seed,
        runs: n,
        seconds: opts.seconds ?? sc.seconds,
        mode,
        tuneFingerprint: dmsTuneFingerprint(tuneCopy),
      },
    },
  };
}

/** One row per value of `key`: the batch summary with `key` set to that value. */
export function sweepDmsTunable(opts: DmsBatchOptions, key: string, values: readonly number[]): { value: number; summary: DmsBatchSummary }[] {
  return values.map((value) => ({ value, summary: runDmsBatch({ ...opts, tune: { ...opts.tune, [key]: value } }).summary }));
}

/** A metric that got worse than the baseline by more than its tolerance (or a missing/invalid scenario or protocol mismatch). */
export interface DmsRegression {
  readonly scenario: string;
  readonly metric: keyof DmsBatchSummary | 'missingScenario' | 'unknownScenario' | 'invalidCounter' | 'protocolMismatch';
  readonly baseline: number | null;
  readonly current: number | null;
  readonly detail?: string;
}

export interface DmsCompareOptions {
  /** Extra run-rate tolerance (runs). Default `0`. */
  readonly slack?: number;
  /** Skip missing-scenario checks when intentionally comparing a subset. Default `false`. */
  readonly allowSubset?: boolean;
  /** Require strictly zero external assistance across work, linear impulse, and angular impulse. Default `false`. */
  readonly strictZero?: boolean;
  /** Optional per-run results keyed by scenario id so per-run violations cannot hide behind averages. */
  readonly perRunByScenario?: Readonly<Record<string, readonly DmsRunResult[]>>;
  /** Fail protocol mismatches (`seed`, `runs`, `seconds`, `mode`, `tuneFingerprint`). Default `false` for backward compat. */
  readonly strictProtocol?: boolean;
  /** Tolerances for assist work (J): `max(abs, baseline * rel)`. Default 25 J / 10 %. */
  readonly assistWorkAbs?: number;
  readonly assistWorkRel?: number;
  /** Tolerances for assist linear impulse (N·s): `max(abs, baseline * rel)`. Default 15 N·s / 10 %. */
  readonly assistImpulseAbs?: number;
  readonly assistImpulseRel?: number;
  /** Tolerances for assist angular impulse (N·m·s): `max(abs, baseline * rel)`. Default 20 N·m·s / 10 %. */
  readonly assistAngImpulseAbs?: number;
  readonly assistAngImpulseRel?: number;
}

const ZERO_EPS = 1e-9;

function checkStrictCounter(
  out: DmsRegression[],
  scenario: string,
  metric: 'assistWorkMean' | 'assistImpulseMean' | 'assistAngularImpulseMean',
  value: unknown,
  unit: string,
  scope: string,
): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    out.push({ scenario, metric: 'invalidCounter', baseline: 0, current: null, detail: `${scope} ${metric} missing or non-finite (${String(value)})` });
    return;
  }
  if (value < 0) {
    out.push({ scenario, metric: 'invalidCounter', baseline: 0, current: value, detail: `${scope} ${metric} is negative (${unit})` });
    return;
  }
  if (value > ZERO_EPS) {
    out.push({ scenario, metric, baseline: 0, current: value, detail: `${scope} strictZero violation (${unit})` });
  }
}

/**
 * Compare summaries with a baseline (same scenario, runs and seed):
 * - Missing baseline scenarios fail full comparisons unless `allowSubset: true`.
 * - Unknown scenarios in a subset comparison fail, and at least one comparison is required when a baseline is given.
 * - With `strictZero: true`, all three counters must be finite, non-negative, and `<= 1e-9` (missing values fail,
 *   never coerced to 0). When `perRunByScenario` is provided, every run is gated individually.
 * - With `strictProtocol: true`, mismatched protocol fields fail comparison.
 */
export function compareDmsBaseline(
  current: readonly DmsBatchSummary[],
  baseline: readonly DmsBatchSummary[],
  slackOrOpts: number | DmsCompareOptions = 0,
): DmsRegression[] {
  const opts: DmsCompareOptions = typeof slackOrOpts === 'number' ? { slack: slackOrOpts } : slackOrOpts;
  const slack = opts.slack ?? 0;
  const allowSubset = opts.allowSubset ?? false;
  const strictZero = opts.strictZero ?? false;
  const out: DmsRegression[] = [];

  if (!allowSubset) {
    for (const b of baseline) {
      if (!current.some((c) => c.scenario === b.scenario)) {
        out.push({
          scenario: b.scenario,
          metric: 'missingScenario',
          baseline: b.runs,
          current: 0,
          detail: `missing scenario "${b.scenario}" in full comparison`,
        });
      }
    }
  }

  if (baseline.length > 0 && current.length === 0) {
    out.push({ scenario: '*', metric: 'missingScenario', baseline: baseline.length, current: 0, detail: 'no scenarios provided for comparison' });
    return out;
  }

  let matched = 0;
  for (const c of current) {
    if (strictZero) {
      checkStrictCounter(out, c.scenario, 'assistWorkMean', c.assistWorkMean, 'J', 'summary');
      checkStrictCounter(out, c.scenario, 'assistImpulseMean', c.assistImpulseMean, 'N·s', 'summary');
      checkStrictCounter(out, c.scenario, 'assistAngularImpulseMean', c.assistAngularImpulseMean, 'N·m·s', 'summary');
      const runs = opts.perRunByScenario?.[c.scenario];
      if (runs) {
        for (const r of runs) {
          const scope = `seed ${r.seed}`;
          checkStrictCounter(out, c.scenario, 'assistWorkMean', r.assistWork, 'J', scope);
          checkStrictCounter(out, c.scenario, 'assistImpulseMean', r.assistImpulse, 'N·s', scope);
          checkStrictCounter(out, c.scenario, 'assistAngularImpulseMean', r.assistAngularImpulse, 'N·m·s', scope);
        }
      }
    }

    const b = baseline.find((x) => x.scenario === c.scenario);
    if (!b) {
      if (allowSubset && baseline.length > 0) {
        out.push({
          scenario: c.scenario,
          metric: 'unknownScenario',
          baseline: null,
          current: c.runs,
          detail: `scenario "${c.scenario}" is not present in baseline`,
        });
      }
      continue;
    }
    matched++;

    if (opts.strictProtocol && (c.protocol || b.protocol)) {
      const cp = c.protocol;
      const bp = b.protocol;
      if (!cp || !bp) {
        out.push({ scenario: c.scenario, metric: 'protocolMismatch', baseline: bp?.version ?? null, current: cp?.version ?? null, detail: 'missing protocol metadata in strict comparison' });
      } else if (
        cp.version !== bp.version ||
        cp.seed !== bp.seed ||
        cp.runs !== bp.runs ||
        cp.seconds !== bp.seconds ||
        cp.mode !== bp.mode ||
        cp.tuneFingerprint !== bp.tuneFingerprint
      ) {
        out.push({
          scenario: c.scenario,
          metric: 'protocolMismatch',
          baseline: bp.version,
          current: cp.version,
          detail: `protocol mismatch: base=${JSON.stringify(bp)} cur=${JSON.stringify(cp)}`,
        });
      }
    }

    const runTol = (1 + slack) / c.runs + ZERO_EPS;
    const worse = (metric: keyof DmsBatchSummary, higherIsBetter: boolean, tol: (base: number) => number, detail?: string) => {
      const cv = c[metric];
      const bv = b[metric];
      if (typeof cv !== 'number' || typeof bv !== 'number') return;
      if (!Number.isFinite(cv) || !Number.isFinite(bv)) {
        out.push({ scenario: c.scenario, metric: 'invalidCounter', baseline: Number.isFinite(bv) ? bv : null, current: Number.isFinite(cv) ? cv : null, detail: `${String(metric)} is non-finite` });
        return;
      }
      const delta = higherIsBetter ? bv - cv : cv - bv;
      if (delta > tol(bv)) out.push({ scenario: c.scenario, metric, baseline: bv, current: cv, ...(detail ? { detail } : {}) });
    };
    worse('successRate', true, () => runTol);
    worse('refallRate', false, () => runTol);
    worse('gaveUpRate', false, () => runTol);
    worse('timeToStandMedian', false, (bv) => Math.max(0.3, bv * 0.15));
    worse('endJitterMean', false, (bv) => Math.max(0.05, bv * 0.5));
    if (!strictZero) {
      worse('assistWorkMean', false, (bv) => Math.max(opts.assistWorkAbs ?? 25, bv * (opts.assistWorkRel ?? 0.10)), 'J');
      worse('assistImpulseMean', false, (bv) => Math.max(opts.assistImpulseAbs ?? 15, bv * (opts.assistImpulseRel ?? 0.10)), 'N·s');
      worse('assistAngularImpulseMean', false, (bv) => Math.max(opts.assistAngImpulseAbs ?? 20, bv * (opts.assistAngImpulseRel ?? 0.10)), 'N·m·s');
    }
  }

  if (baseline.length > 0 && matched === 0 && !out.some((r) => r.metric === 'unknownScenario')) {
    out.push({ scenario: '*', metric: 'missingScenario', baseline: baseline.length, current: 0, detail: 'no matched scenarios compared' });
  }
  return out;
}

/** A plain-text table of summaries. */
export function formatDmsSummaries(rows: readonly (DmsBatchSummary & { label?: string })[]): string {
  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
  const sec = (x: number | null) => (x === null ? '—' : `${x.toFixed(2)}s`);
  const head = ['', 'runs', 'success', 'fell', 're-fell', 'stand (med)', 'stand (p90)', 'get-up timeouts', 'gave up', 'max ICP', 'end jitter', 'leg sat.', 'assist (J)', 'assist (N·s)'];
  const body = rows.map((r) => [
    r.label ?? r.scenario,
    String(r.runs),
    pct(r.successRate),
    pct(r.fellRate),
    pct(r.refallRate),
    sec(r.timeToStandMedian),
    sec(r.timeToStandP90),
    pct(r.getUpTimeoutRate),
    pct(r.gaveUpRate),
    `${r.maxIcpMean.toFixed(2)}m`,
    r.endJitterMean.toFixed(2),
    pct(r.legSaturationMean),
    `${Math.round(r.assistWorkMean)}J`,
    `${Math.round(r.assistImpulseMean)}`,
  ]);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((row) => row[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join('  ');
  return [line(head), ...body.map(line)].join('\n');
}
