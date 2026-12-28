/**
 * DMS realism score (`src/physics/dmsRealism.ts`), Phase 0.3 of `docs/archive/dms/REALISM_PHASES.md`: measure how human-like
 * the characters move, not just whether they succeed. A few seeded headless probes (quiet standing, a push of
 * random size and direction, a knockdown) record raw measurements; each metric is compared with a reference range
 * from human data, and the score is the share of metrics in range.
 *
 * The reference ranges are approximate starting values (see {@link DMS_REALISM_REFERENCES}); each carries the source
 * to replace it from before tuning against it. Metrics with no range are reported for information only.
 *
 * CLI: `npm run dms:batch -- --realism` (see `scripts/dms-batch.ts`).
 */
import * as THREE from 'three';
import { ARTICULATED_BODY, ArticulatedHumanoid, type ArticulatedEnvironment, type ArticulatedSensors } from './articulatedBody';
import type { DmsBehaviorName } from './dmsCore';
import { getDmsScenario, seededRandom } from './dmsBatch';
import { DmsSupervisor, type DmsSupervisorConfig } from './dmsSupervisor';

const B = ARTICULATED_BODY;
const DT = 1 / 60;
const FLAT: ArticulatedEnvironment = { heightAt: () => 0 };
const FALL_REACTIONS: readonly DmsBehaviorName[] = ['catchFall', 'smartFall', 'bodyRollUp', 'bodyRelax'];
const TRUNK = [B.PELVIS, B.SPINE, B.CHEST] as const;
/** Push probe: impulse range (N·s) and frames it is spread over. */
const PUSH_MAX = 150;
const PUSH_FRAMES = 8;
const PUSH_AT = 60;
/** A foot counts as lifted after this many frames without contact. */
const LIFT_FRAMES = 3;

export type DmsRealismMetricId =
  | 'swayRms'
  | 'swaySpeed'
  | 'stepOnset'
  | 'firstStepLength'
  | 'stepThreshold'
  | 'fallThreshold'
  | 'stepThresholdForward'
  | 'stepThresholdBackward'
  | 'fallDuration'
  | 'headImpactSpeed'
  | 'riseTime'
  | 'riseTimeSupine'
  | 'riseTimeProne'
  | 'assistPower';

export type DmsRealismMetricStatus =
  | 'measured'
  | 'insufficient_samples'
  | 'inapplicable'
  | 'censored';

export interface DmsRealismReference {
  readonly label: string;
  readonly unit: string;
  /** Human reference range; null = reported, not scored. */
  readonly range: readonly [number, number] | null;
  /** Minimum sample count required before a scored metric counts as fully measured. */
  readonly minSamples?: number;
  /** Where the range comes from, and what to replace it with. */
  readonly source: string;
}

/**
 * Reference ranges. **Approximate literature values to start from** (the plan's note): each phase replaces the
 * ranges it tunes against with figures taken from the cited source first.
 */
export const DMS_REALISM_REFERENCES: Readonly<Record<DmsRealismMetricId, DmsRealismReference>> = {
  swayRms: { label: 'quiet sway RMS', unit: 'mm', range: [1.9, 4.2], minSamples: 4, source: 'Santos & Duarte 2016 (PhysioNet hbedb, ODC-By): COM sway estimated from the force plate, eyes open, firm surface, adults 18-59 (n = 87), p10-p90 of per-subject means over a 10 s window. scripts/dms-reference/santos-duarte-sway.mjs.' },
  swaySpeed: { label: 'quiet sway speed', unit: 'mm/s', range: [2.3, 5.1], minSamples: 4, source: 'Santos & Duarte 2016: mean horizontal COM speed, same selection and window as swayRms.' },
  stepOnset: { label: 'step onset', unit: 's', range: [0.47, 0.61], minSamples: 4, source: 'Push start to first foot-off, reactive stepping. Able-bodied adults in waist-pull / platform-translation studies: 473-610 ms (Rogers et al. 2003, Cogn Brain Res 16:192; Mansfield & Maki 2009, J Biomech 42:1023), as compiled in PMC5466798 (J Neuroeng Rehabil 2017, PMID 28601095, Table 1). Includes 137-280 ms first reaction and ~200 ms unloading/APA. Note: our probe uses a short chest impulse, which may evoke faster liftoff than a ramped pull.' },
  firstStepLength: { label: 'first step length', unit: 'm', range: [0.29, 0.37], minSamples: 4, source: 'Liftoff to touchdown of the first reactive step. Able-bodied adults: 290-371 mm (Mansfield & Maki 2009, J Biomech 42:1023), as cited in PMC5466798 (J Neuroeng Rehabil 2017, PMID 28601095).' },
  stepThreshold: { label: 'step threshold', unit: 'm/s', range: [0.25, 0.41], minSamples: 8, source: 'Push Δv (impulse / mass) above which most pushes cause a step. Robinovitch, Heller, Lui & Cortez 2002, J Neurophysiol 88:613 (PMID 12163514), 23 young adults released from a lean, feet in place: dynamic recovery limit 5.9 ± 1.1° (static limit 14.9 ± 1.4°); pre-tensing the ankles raised it 11 ± 14 %. Converted to an equivalent push by the capture point of an inverted pendulum (Δv = √(gL)·sin θ, COM L = 0.95 m): 0.31 ± 0.06 m/s. Range = mean − 1 SD (0.25) to (mean + 1 SD) × 1.11 (0.41). Consistent with Pai & Patton 1997, J Biomech 30:347 (PMID 9075002): feasible-region bound 0.45 s⁻¹ × body height over the heel (≈ 0.79 m/s at 1.75 m, the static limit), falling to 0 over the toe.' },
  fallThreshold: { label: 'fall threshold', unit: 'm/s', range: [1.3, 1.65], minSamples: 8, source: 'Push Δv above which most pushes cause a fall (multi-step recovery allowed), any direction. Maximum lean angle young adults recover from when released: 32.5° forward, men (Thelen et al. 1997, J Gerontol A 52:M8, PMID 9008663, n = 10, mean 24.3 y); 30.7° forward, women (Wojcik et al. 1999, J Gerontol A 54:M44, PMID 10026662, n = 10, mean 25.0 y); forward 23 % above sideways and 22 % above backward (Carbonneau & Smeesters 2014, Gait Posture 39:365, PMID 24035174), so ≈ 25-26.6° sideways / backward. Extra steps do not raise the limit by more than 1° (Cyr & Smeesters 2009, Gait Posture 29:628, PMID 19243948). Converted as stepThreshold (Δv = √(gL)·sin θ, L = 0.95 m): 25° → 1.29, 32.5° → 1.64 m/s.' },
  stepThresholdForward: { label: 'step threshold, push forward', unit: 'm/s', range: null, minSamples: 0, source: 'Info: Phase 2 expects backward < forward (weak dorsiflexion).' },
  stepThresholdBackward: { label: 'step threshold, push backward', unit: 'm/s', range: null, minSamples: 0, source: 'Info: Phase 2 expects backward < forward.' },
  fallDuration: { label: 'fall duration', unit: 's', range: [0.55, 0.88], minSamples: 4, source: 'Push start to first trunk (pelvis / spine / chest) impact, in pushes that end in a fall. Hsiao & Robinovitch 1998, J Biomech 31:1 (PMID 9596532): young adults (22-35 y) falling after an abrupt translation of the mattress they stood on; pelvis impact 715 ± 160 ms and wrist impact 680 ± 116 ms after perturbation onset, as quoted in the abstract of Robinovitch, Normandin, Stotz & Maurer 2005, J Gerontol A 60:1553 (PMID 16424287). Range = mean ± 1 SD.' },
  headImpactSpeed: { label: 'head impact speed (p90)', unit: 'm/s', range: [2.0, 4.5], minSamples: 4, source: 'Head speed at first ground contact, p90 over falls. Real falls (Kinematic Insights Into Older Adult Fall-Related Head Impact, JAMDA 2025, PMID 40088941: 29 videos): normal 1.76 ± 1.02, tangential 1.27 ± 0.95 m/s, so resultant mean ≈ 2.2 and p90 ≈ 4 (estimated as mean + 1.28 SD, assuming normal). Young adults falling backward onto a mat (Choi et al. 2017, Clin Biomech 49:28, PMID 28843128, n = 8): 2.3 m/s resultant when protecting the head, 4.2 m/s when not trying to. 4.2 is the unprotected edge of this range.' },
  riseTime: { label: 'rise time', unit: 's', range: [3.0, 4.5], minSamples: 4, source: 'Lie-to-stand time. Schwickert et al. 2016, Aging Clin Exp Res 28:277 (PMID 26130427): median 3.7 s in 14 adults aged 20-50 (5.7 s in 10 adults 60+). The abstract gives no spread, so the range is the median ±20 %. Ulbrich et al. 2000 (JAGS 48:1626): young adults rise fastest, no figures in the abstract.' },
  riseTimeSupine: { label: 'rise time, from supine', unit: 's', range: null, minSamples: 0, source: 'Info: riseTime for get-ups that start lying face up (pelvis forward axis pointing up, the getUp rollOver rule). Same events as riseTime.' },
  riseTimeProne: { label: 'rise time, from prone', unit: 's', range: null, minSamples: 0, source: 'Info: riseTime for get-ups that start lying face down or on the side. Same events as riseTime.' },
  assistPower: { label: 'assist power', unit: 'J/s', range: [0, 10], minSamples: 4, source: 'External assist work per simulated second. Plan target (Phase 3), not human data.' },
};

/** One metric of a realism report. */
export interface DmsRealismMetric {
  readonly id: DmsRealismMetricId;
  /** null: no run produced a sample (e.g. nothing fell). */
  readonly value: number | null;
  /** Samples behind the value. */
  readonly samples: number;
  readonly range: readonly [number, number] | null;
  /** null when not scored (no range or no value). */
  readonly inRange: boolean | null;
  /** Explicit measurement coverage status (added in M2b; absent in legacy baselines). */
  readonly status?: DmsRealismMetricStatus;
  /** Signed distance outside `range` (0 when inside, negative below lo, positive above hi). */
  readonly distanceToRange?: number | null;
}

export interface DmsRealismDiagnostic {
  readonly schemaVersion: 1;
  readonly tickResolutionS: number;
  readonly requiredMetrics: number;
  readonly coveredMetrics: number;
  readonly missingMetrics: readonly DmsRealismMetricId[];
  readonly trialWeights: Readonly<Record<string, number>>;
}

export interface DmsRealismAssistCounters {
  readonly work: number;
  readonly linearImpulse: number;
  readonly angularImpulse: number;
  readonly maxRunWork: number;
  readonly maxRunImpulse: number;
  readonly maxRunAngularImpulse: number;
  readonly invalidRuns: number;
}

export interface DmsRealismReport {
  readonly runs: number;
  readonly seed: number;
  readonly metrics: readonly DmsRealismMetric[];
  /** Share of scored metrics in range [0..1]. */
  readonly score: number;
  readonly scored: number;
  /** True when every required (ranged) metric met its minimum sample count or valid censored bound. */
  readonly complete?: boolean;
  /** Total rise attempts run in the rise probe (includes failed rises). */
  readonly riseAttempts?: number;
  /** Rise attempts that did not finish standing within the probe window. */
  readonly riseFailures?: number;
  /** Aggregated and per-run peak external assist counters across all probes (Sec 2). */
  readonly assistCounters?: DmsRealismAssistCounters;
  /** Versioned diagnostic metadata (M2c). */
  readonly diagnostic?: DmsRealismDiagnostic;
  /** Tunable overrides in effect. */
  readonly tune: Record<string, number>;
}

export interface DmsRealismOptions {
  /** Runs per probe (the push probe uses twice as many). Default 24. */
  readonly runs?: number;
  readonly seed?: number;
  readonly tune?: Record<string, number>;
  readonly config?: Partial<DmsSupervisorConfig>;
  /** Makes the body of each run. Default: the average adult. */
  readonly body?: () => ArticulatedHumanoid;
}

interface Probe {
  readonly rig: ArticulatedHumanoid;
  readonly dms: DmsSupervisor;
  readonly sensors: ArticulatedSensors;
}

function makeProbe(opts: DmsRealismOptions, config?: Partial<DmsSupervisorConfig>): Probe {
  const rig = opts.body?.() ?? new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig, { ...config, ...opts.config });
  if (opts.tune) {
    const r = dms.tunables.load(opts.tune);
    if (r.unknown.length) throw new Error(`Unknown tunable(s): ${r.unknown.join(', ')}`);
  }
  return { rig, dms, sensors: rig.computeSensors() };
}

/** Raw measurements of one push run. */
export interface DmsPushSample {
  /** Push Δv (impulse / body mass, m/s). */
  readonly dv: number;
  /** Push direction relative to facing: 'forward' pushes the body forward. */
  readonly dir: 'forward' | 'backward' | 'side';
  readonly stepped: boolean;
  readonly fell: boolean;
  /** Push start to first foot-off (s), when it stepped. */
  readonly stepOnset: number | null;
  /** Horizontal travel of the first lifted foot from liftoff to touchdown (m). */
  readonly firstStepLength: number | null;
  /** Push start to first trunk contact after a falling reaction started (s), when it fell. */
  readonly fallDuration: number | null;
  /** Head speed at its first ground contact (m/s); 0 if the head never touched. Only when it went down: null when it was caught on hands and knees. */
  readonly headImpactSpeed: number | null;
}

/** Track a fall (a falling reaction starting), its duration from the push and the head impact. */
class FallTracker {
  fellAt = -1;
  /** Frame the perturbation started: the fall duration counts from here, like the human data. */
  constructor(private readonly pushAt: number) {}
  trunkAt = -1;
  headSpeed: number | null = null;
  private headWasDown = false;
  private readonly prevHeadVel = new THREE.Vector3();

  attach(dms: DmsSupervisor, frame: () => number): () => void {
    return dms.events.onEvent((e) => {
      if (this.fellAt < 0 && e.kind === 'start' && e.behavior && FALL_REACTIONS.includes(e.behavior)) {
        this.fellAt = frame();
        this.headSpeed = 0;
      }
    });
  }

  /** Before `dms.step`: remember the head's velocity going into the frame. */
  pre(rig: ArticulatedHumanoid): void {
    this.prevHeadVel.copy(rig.bodies[B.HEAD].vel);
  }

  /** After `dms.step` of frame `f`. */
  post(rig: ArticulatedHumanoid, f: number): void {
    if (this.fellAt < 0) return;
    if (this.trunkAt < 0 && TRUNK.some((i) => rig.bodies[i].inContact)) this.trunkAt = f;
    const down = rig.bodies[B.HEAD].inContact;
    if (down && !this.headWasDown) this.headSpeed = Math.max(this.headSpeed ?? 0, this.prevHeadVel.length());
    this.headWasDown = down;
  }

  /** The head's speed at impact. A fall caught on hands and knees brought neither trunk nor head down: it has none. */
  get impact(): number | null {
    return this.trunkAt >= 0 || (this.headSpeed ?? 0) > 0 ? this.headSpeed : null;
  }

  get duration(): number | null {
    return this.fellAt >= 0 && this.trunkAt >= 0 ? (this.trunkAt - this.pushAt) * DT : null;
  }
}

/** Standing, then a chest push of 0–150 N·s in a random direction; 8 s. */
export function runDmsPushProbe(seed: number, opts: DmsRealismOptions = {}): DmsPushSample & { assistWork: number; assistImpulse: number; assistAngularImpulse: number; seconds: number } {
  const rand = seededRandom(seed * 2246822519 + 7);
  const { rig, dms } = makeProbe(opts);
  const yaw = rand() * Math.PI * 2;
  rig.resetStanding(0, 0, 0, yaw);
  dms.reset(yaw);
  rig.resetAssistStats();
  const rel = rand() * Math.PI * 2; // push direction relative to facing
  const impulse = rand() * PUSH_MAX;
  const a = yaw + rel;
  const per = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(impulse / PUSH_FRAMES);
  const fwd = Math.cos(rel);
  const dir = fwd > Math.SQRT1_2 ? 'forward' : fwd < -Math.SQRT1_2 ? 'backward' : 'side';

  let f = 0;
  const fall = new FallTracker(PUSH_AT);
  const off = fall.attach(dms, () => f);
  const feet = [B.FOOT_L, B.FOOT_R];
  const airFrames = [0, 0];
  let liftFoot = -1;
  let liftFrame = -1;
  const liftPos = new THREE.Vector3();
  let stepLength: number | null = null;
  const seconds = 8;
  const steps = Math.round(seconds / DT);
  for (; f < steps; f++) {
    if (f >= PUSH_AT && f < PUSH_AT + PUSH_FRAMES) rig.applyImpulseAtBody(B.CHEST, per);
    fall.pre(rig);
    dms.step(DT, FLAT);
    fall.post(rig, f);
    if (f < PUSH_AT) continue;
    for (let k = 0; k < 2; k++) {
      const body = rig.bodies[feet[k]];
      if (body.inContact) {
        if (k === liftFoot && stepLength === null && liftFrame >= 0) {
          stepLength = Math.hypot(body.pos.x - liftPos.x, body.pos.z - liftPos.z);
        }
        airFrames[k] = 0;
      } else if (++airFrames[k] === LIFT_FRAMES && liftFoot < 0 && fall.fellAt < 0) {
        liftFoot = k;
        liftFrame = f - (LIFT_FRAMES - 1);
        // (Position at liftoff ≈ position now: a lifted foot moves little in two frames.)
        liftPos.copy(body.pos);
      }
    }
  }
  off();
  const fell = fall.fellAt >= 0;
  const stepped = liftFoot >= 0;
  return {
    dv: impulse / rig.totalMass,
    dir,
    stepped,
    fell,
    stepOnset: stepped ? (liftFrame - PUSH_AT) * DT : null,
    firstStepLength: stepped ? stepLength : null,
    fallDuration: fall.duration,
    headImpactSpeed: fell ? fall.impact : null,
    assistWork: rig.assistStats.work,
    assistImpulse: rig.assistStats.linearImpulse,
    assistAngularImpulse: rig.assistStats.angularImpulse,
    seconds,
  };
}

/** Quiet standing for 12 s; horizontal COM sway after the first 2 s. */
export function runDmsQuietProbe(seed: number, opts: DmsRealismOptions = {}): { swayRms: number; swaySpeed: number; assistWork: number; assistImpulse: number; assistAngularImpulse: number; seconds: number } {
  const rand = seededRandom(seed * 3266489917 + 11);
  const { rig, dms, sensors } = makeProbe(opts);
  const yaw = rand() * Math.PI * 2;
  rig.resetStanding(0, 0, 0, yaw);
  dms.reset(yaw);
  dms.balance.seedSway(seed);
  rig.resetAssistStats();
  const seconds = 12;
  const steps = Math.round(seconds / DT);
  const from = Math.round(2 / DT);
  const xs: number[] = [];
  const zs: number[] = [];
  let path = 0;
  for (let f = 0; f < steps; f++) {
    dms.step(DT, FLAT);
    if (f < from) continue;
    rig.computeSensors(sensors);
    const n = xs.length;
    if (n) path += Math.hypot(sensors.com.x - xs[n - 1], sensors.com.z - zs[n - 1]);
    xs.push(sensors.com.x);
    zs.push(sensors.com.z);
  }
  const mx = mean(xs);
  const mz = mean(zs);
  let ss = 0;
  for (let i = 0; i < xs.length; i++) ss += (xs[i] - mx) ** 2 + (zs[i] - mz) ** 2;
  return {
    swayRms: Math.sqrt(ss / xs.length) * 1000,
    swaySpeed: (path / ((xs.length - 1) * DT)) * 1000,
    assistWork: rig.assistStats.work,
    assistImpulse: rig.assistStats.linearImpulse,
    assistAngularImpulse: rig.assistStats.angularImpulse,
    seconds,
  };
}

/** How the body lay when a get-up started. */
export type DmsLyingPosture = 'supine' | 'prone';

/**
 * Supine when the pelvis forward axis (local +Z) points up, the same test as the getUp behavior's rollOver stage;
 * otherwise prone (face down or on the side).
 */
export function dmsLyingPosture(rig: ArticulatedHumanoid): DmsLyingPosture {
  const q = rig.bodies[B.PELVIS].quat;
  // y component of (0, 0, 1) rotated by q.
  const fwdY = 2 * (q.y * q.z - q.w * q.x);
  return fwdY > 0.25 ? 'supine' : 'prone';
}

/**
 * The batch `knockdown` scenario; rise time of the get-up attempt that ends standing, and how the body lay when
 * that attempt started.
 */
export function runDmsRiseProbe(
  seed: number,
  opts: DmsRealismOptions = {},
): { riseTime: number | null; posture: DmsLyingPosture | null; assistWork: number; assistImpulse: number; assistAngularImpulse: number; seconds: number } {
  const sc = getDmsScenario('knockdown');
  const { rig, dms } = makeProbe(opts, sc.config);
  let f = 0;
  let getUpAt = -1;
  let startPosture: DmsLyingPosture | null = null;
  let rise: number | null = null;
  let posture: DmsLyingPosture | null = null;
  const off = dms.events.onEvent((e) => {
    if (e.kind === 'start' && e.behavior === 'getUp') {
      getUpAt = f;
      startPosture = dmsLyingPosture(rig);
    }
    if (getUpAt >= 0 && e.kind === 'balance' && e.what === 'standing') {
      rise = (f - getUpAt) * DT;
      posture = startPosture;
      getUpAt = -1;
    }
    if (e.kind === 'start' && e.behavior && FALL_REACTIONS.includes(e.behavior)) {
      rise = null;
      posture = null;
    }
  });
  const each = sc.setup({ rig, dms, env: FLAT, rand: seededRandom(seed * 2654435761) });
  rig.resetAssistStats();
  const seconds = sc.seconds;
  const steps = Math.round(seconds / DT);
  for (; f < steps; f++) {
    each?.(f);
    dms.step(DT, FLAT);
  }
  off();
  const standing = dms.isActive('balance') && dms.balance.state === 'standing';
  return {
    riseTime: standing ? rise : null,
    posture: standing && rise !== null ? posture : null,
    assistWork: rig.assistStats.work,
    assistImpulse: rig.assistStats.linearImpulse,
    assistAngularImpulse: rig.assistStats.angularImpulse,
    seconds,
  };
}

const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function quantile(xs: readonly number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
}

/**
 * The Δv that best separates runs with `hit` false (below) from true (above): the cut that misclassifies the
 * fewest runs, placed midway between neighbouring samples. null when every run agrees (no threshold within the
 * probed range) or there are fewer than 4 samples.
 */
export function separatingThreshold(samples: readonly { dv: number; hit: boolean }[]): number | null {
  if (samples.length < 4) return null;
  const s = [...samples].sort((a, b) => a.dv - b.dv);
  const totalHit = s.reduce((n, x) => n + (x.hit ? 1 : 0), 0);
  if (totalHit === 0 || totalHit === s.length) return null;
  // errors(cut after i) = hits at or below i + misses above i
  let best = Infinity;
  let bestCut = 0;
  let hitsBelow = 0;
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i].hit) hitsBelow++;
    const missesAbove = s.length - 1 - i - (totalHit - hitsBelow);
    const err = hitsBelow + missesAbove;
    if (err < best) {
      best = err;
      bestCut = 0.5 * (s[i].dv + s[i + 1].dv);
    }
  }
  return bestCut;
}

/** Run every probe and score the result. */
export function runDmsRealism(opts: DmsRealismOptions = {}): DmsRealismReport {
  const runs = Math.max(1, Math.floor(opts.runs ?? 24));
  const seed = opts.seed ?? 1;
  let assistWork = 0;
  let assistImpulse = 0;
  let assistAngularImpulse = 0;
  let maxRunWork = 0;
  let maxRunImpulse = 0;
  let maxRunAngularImpulse = 0;
  let invalidRuns = 0;
  let simSeconds = 0;

  const quiet: ReturnType<typeof runDmsQuietProbe>[] = [];
  const pushes: ReturnType<typeof runDmsPushProbe>[] = [];
  const rises: ReturnType<typeof runDmsRiseProbe>[] = [];
  for (let i = 0; i < runs; i++) quiet.push(runDmsQuietProbe(seed + i, opts));
  for (let i = 0; i < runs * 2; i++) pushes.push(runDmsPushProbe(seed + i, opts));
  for (let i = 0; i < runs; i++) rises.push(runDmsRiseProbe(seed + i, opts));
  for (const r of [...quiet, ...pushes, ...rises]) {
    if (
      !Number.isFinite(r.assistWork) || r.assistWork < 0 ||
      !Number.isFinite(r.assistImpulse) || r.assistImpulse < 0 ||
      !Number.isFinite(r.assistAngularImpulse) || r.assistAngularImpulse < 0
    ) {
      invalidRuns++;
    } else {
      assistWork += r.assistWork;
      assistImpulse += r.assistImpulse;
      assistAngularImpulse += r.assistAngularImpulse;
      if (r.assistWork > maxRunWork) maxRunWork = r.assistWork;
      if (r.assistImpulse > maxRunImpulse) maxRunImpulse = r.assistImpulse;
      if (r.assistAngularImpulse > maxRunAngularImpulse) maxRunAngularImpulse = r.assistAngularImpulse;
    }
    simSeconds += r.seconds;
  }

  const nums = (xs: readonly (number | null)[]) => xs.filter((x): x is number => x !== null);
  const steppedThresh = (filter: (p: DmsPushSample) => boolean) => {
    const s = pushes.filter(filter).map((p) => ({ dv: p.dv, hit: p.stepped || p.fell }));
    return { value: separatingThreshold(s), samples: s.length };
  };
  const onsets = nums(pushes.map((p) => p.stepOnset));
  const lengths = nums(pushes.map((p) => p.firstStepLength));
  const durations = nums(pushes.map((p) => p.fallDuration));
  const heads = nums(pushes.map((p) => p.headImpactSpeed));
  const riseTimes = nums(rises.map((r) => r.riseTime));
  const riseFrom = (p: DmsLyingPosture) => nums(rises.map((r) => (r.posture === p ? r.riseTime : null)));
  const riseSupine = riseFrom('supine');
  const riseProne = riseFrom('prone');
  const fallS = pushes.map((p) => ({ dv: p.dv, hit: p.fell }));

  const raw: Record<DmsRealismMetricId, { value: number | null; samples: number }> = {
    swayRms: { value: quantile(quiet.map((q) => q.swayRms), 0.5), samples: quiet.length },
    swaySpeed: { value: quantile(quiet.map((q) => q.swaySpeed), 0.5), samples: quiet.length },
    stepOnset: { value: quantile(onsets, 0.5), samples: onsets.length },
    firstStepLength: { value: quantile(lengths, 0.5), samples: lengths.length },
    stepThreshold: steppedThresh(() => true),
    fallThreshold: { value: separatingThreshold(fallS), samples: fallS.length },
    stepThresholdForward: steppedThresh((p) => p.dir === 'forward'),
    stepThresholdBackward: steppedThresh((p) => p.dir === 'backward'),
    fallDuration: { value: quantile(durations, 0.5), samples: durations.length },
    headImpactSpeed: { value: quantile(heads, 0.9), samples: heads.length },
    riseTime: { value: quantile(riseTimes, 0.5), samples: riseTimes.length },
    riseTimeSupine: { value: quantile(riseSupine, 0.5), samples: riseSupine.length },
    riseTimeProne: { value: quantile(riseProne, 0.5), samples: riseProne.length },
    assistPower: { value: simSeconds ? assistWork / simSeconds : 0, samples: quiet.length + pushes.length + rises.length },
  };
  // No fall within the probed pushes: the threshold is above the probe's top, which is in range if the range
  // reaches past it.
  const topDv = PUSH_MAX / (opts.body?.() ?? new ArticulatedHumanoid()).totalMass;

  const metrics: DmsRealismMetric[] = (Object.keys(DMS_REALISM_REFERENCES) as DmsRealismMetricId[]).map((id) => {
    const ref = DMS_REALISM_REFERENCES[id];
    const range = ref.range;
    const minSamples = ref.minSamples ?? 0;
    const { value, samples } = raw[id];
    let inRange: boolean | null = null;
    let status: DmsRealismMetricStatus = 'measured';
    const isCensoredFall = Boolean(range && id === 'fallThreshold' && fallS.length && fallS.every((s) => !s.hit));
    if (range && value !== null) {
      inRange = value >= range[0] && value <= range[1];
      status = samples >= minSamples ? 'measured' : 'insufficient_samples';
    } else if (isCensoredFall && range) {
      inRange = range[1] > topDv;
      status = fallS.length >= minSamples ? 'censored' : 'insufficient_samples';
    } else if (value === null) {
      status = range ? (samples === 0 ? 'inapplicable' : 'insufficient_samples') : 'inapplicable';
    } else {
      status = samples >= minSamples ? 'measured' : 'insufficient_samples';
    }
    const distanceToRange = range && value !== null
      ? (value < range[0] ? value - range[0] : value > range[1] ? value - range[1] : 0)
      : null;
    return { id, value, samples, range, inRange, status, distanceToRange };
  });
  const required = metrics.filter((m) => m.range !== null);
  const missingMetrics = required
    .filter((m) => m.status === 'insufficient_samples' || m.status === 'inapplicable')
    .map((m) => m.id);
  const scoredMetrics = metrics.filter((m) => m.inRange !== null);
  const riseAttempts = rises.length;
  const riseFailures = rises.filter((r) => r.riseTime === null).length;
  return {
    runs,
    seed,
    metrics,
    score: scoredMetrics.length ? scoredMetrics.filter((m) => m.inRange).length / scoredMetrics.length : 0,
    scored: scoredMetrics.length,
    complete: missingMetrics.length === 0,
    riseAttempts,
    riseFailures,
    assistCounters: {
      work: assistWork,
      linearImpulse: assistImpulse,
      angularImpulse: assistAngularImpulse,
      maxRunWork,
      maxRunImpulse,
      maxRunAngularImpulse,
      invalidRuns,
    },
    diagnostic: {
      schemaVersion: 1,
      tickResolutionS: DT,
      requiredMetrics: required.length,
      coveredMetrics: required.length - missingMetrics.length,
      missingMetrics,
      trialWeights: {
        balance: 0.2,
        falls: 0.2,
        recovery: 0.15,
        physicalPlausibility: 0.2,
        motionQuality: 0.15,
        robustness: 0.1,
      },
    },
    tune: { ...(opts.tune ?? {}) },
  };
}

/** A plain-text table of a realism report. */
export function formatDmsRealism(r: DmsRealismReport): string {
  const fmt = (x: number | null, unit: string) => (x === null ? '—' : `${unit === 'mm' || unit === 'mm/s' || unit === 'J/s' ? x.toFixed(1) : x.toFixed(2)} ${unit}`);
  const head = ['metric', 'value', 'human range', 'in range', 'n', 'status', 'dist'];
  const body = r.metrics.map((m) => {
    const ref = DMS_REALISM_REFERENCES[m.id];
    const dist = m.distanceToRange === undefined || m.distanceToRange === null
      ? '—'
      : m.distanceToRange === 0
        ? '0'
        : `${m.distanceToRange > 0 ? '+' : ''}${m.distanceToRange.toFixed(3)}`;
    return [
      ref.label,
      fmt(m.value, ref.unit),
      m.range ? `${m.range[0]}–${m.range[1]} ${ref.unit}` : 'info',
      m.inRange === null ? '—' : m.inRange ? 'yes' : 'NO',
      String(m.samples),
      m.status ?? 'legacy',
      dist,
    ];
  });
  const w = head.map((h, i) => Math.max(h.length, ...body.map((row) => row[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join('  ');
  const scoredIn = r.metrics.filter((m) => m.inRange).length;
  const lines = [line(head), ...body.map(line), '', `Realism score: ${Math.round(r.score * 100)}% (${scoredIn}/${r.scored} in range)`];
  if (r.riseAttempts !== undefined) {
    lines.push(`Rise attempts: ${r.riseAttempts - (r.riseFailures ?? 0)}/${r.riseAttempts} succeeded (${r.riseFailures ?? 0} failed)`);
  }
  if (r.complete === false && r.diagnostic) {
    lines.push(`Coverage: INCOMPLETE (${r.diagnostic.coveredMetrics}/${r.diagnostic.requiredMetrics} required; missing: ${r.diagnostic.missingMetrics.join(', ')})`);
  }
  return lines.join('\n');
}

/** A metric that was in range in the baseline and no longer is, a lower score, or lost coverage. */
export interface DmsRealismRegression {
  readonly what: DmsRealismMetricId | 'score' | 'coverage';
  readonly baseline: number | null;
  readonly current: number | null;
  readonly detail?: string;
}

/**
 * Compare with a saved report:
 * - Score may not drop.
 * - No metric that was in range in the baseline may leave its range OR become null/unscored.
 * - When evaluating full coverage, a required metric that drops to insufficient/inapplicable blocks passing.
 */
export function compareDmsRealism(current: DmsRealismReport, baseline: DmsRealismReport): DmsRealismRegression[] {
  const out: DmsRealismRegression[] = [];
  if (current.score < baseline.score - 1e-9) out.push({ what: 'score', baseline: baseline.score, current: current.score });
  for (const b of baseline.metrics) {
    const c = current.metrics.find((m) => m.id === b.id);
    if (!c) {
      if (b.range !== null) out.push({ what: b.id, baseline: b.value, current: null, detail: 'missing metric in current report' });
      continue;
    }
    if (b.inRange && c.inRange === false) {
      out.push({ what: b.id, baseline: b.value, current: c.value });
    } else if (b.inRange && (c.inRange === null || (c.value === null && c.status !== 'censored'))) {
      out.push({ what: b.id, baseline: b.value, current: c.value, detail: `passing metric became ${c.status ?? 'null'}` });
    } else if (
      b.range !== null &&
      b.status === 'measured' &&
      (c.status === 'insufficient_samples' || c.status === 'inapplicable')
    ) {
      out.push({ what: b.id, baseline: b.samples, current: c.samples, detail: `required metric degraded to ${c.status}` });
    }
  }
  if (baseline.complete !== false && current.complete === false) {
    out.push({
      what: 'coverage',
      baseline: baseline.diagnostic?.coveredMetrics ?? baseline.scored,
      current: current.diagnostic?.coveredMetrics ?? current.scored,
      detail: current.diagnostic?.missingMetrics.length
        ? `incomplete coverage: ${current.diagnostic.missingMetrics.join(', ')}`
        : 'incomplete coverage',
    });
  }
  return out;
}
