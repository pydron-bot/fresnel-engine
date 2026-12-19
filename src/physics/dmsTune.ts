/**
 * DMS tuning (`src/physics/dmsTune.ts`): the feel constants of the DMS behaviors as named, ranged, documented
 * settings, and a registry ({@link DmsTunables}) that exposes them together with the supervisor's other
 * config objects (balance, bullets, shot arms, blend times, …) under one key space (`group.field`).
 *
 * Every `DmsSupervisor` owns its own {@link DmsTune} (a deep copy of {@link DEFAULT_DMS_TUNE}), so characters
 * can be tuned independently. Behaviors read it every step, so changes apply live on the next step.
 */

export interface DmsTunableSpec {
  /** Short label for a slider. */
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  /** Display unit (`rad`, `s`, `m`, `N`, `rad/s`, `×`, …). */
  readonly unit?: string;
  /** What changing it does. */
  readonly description: string;
}

/**
 * Feel constants of the DMS behaviors, grouped by behavior. Defaults are the values tuned in 7.12.0, except
 * where a batch sweep found better ones (7.14: `teeter.leanAway` 0.3 → 0.2, `teeter.hipsAway` 0.08 → 0.12).
 */
export const DEFAULT_DMS_TUNE = {
  general: {
    minStandHealth: 0.35,
  },
  windmill: {
    swing: 1.2,
    dirSmoothing: 0.3,
    minSpeed: 5,
    maxSpeed: 13,
    tipSpeedGain: 20,
    baseTone: 0.35,
    toneGain: 0.4,
    fadeOut: 0.4,
  },
  arms: {
    counterbalance: 1.5,
    aimEaseIn: 0.7,
    pointStiffness: 0.8,
    aimCorrection: 4,
    aimCorrectionMax: 0.3,
  },
  lean: {
    easeIn: 0.35,
    torsoAmount: 0.2,
    hipsAmount: 0.08,
    forceAmount: 60,
  },
  headLook: {
    stiffness: 0.7,
    maxYaw: 1.15,
    maxPitchUp: 0.7,
    maxPitchDown: 0.75,
  },
  shot: {
    duration: 1.3,
    torsoCurl: 0.32,
    gutCurl: 0.55,
    twist: 0.35,
    torsoTone: 0.72,
    headDrop: 0.38,
    reachTone: 0.85,
    windmillIntensity: 0.8,
    kneeBuckleTone: 0.12,
    hipBuckleTone: 0.25,
  },
  catchFall: {
    headTuck: 0.45,
    curlGround: 0.32,
    curlAir: 0.15,
    torsoTone: 0.42,
    armTone: 0.58,
    windmillRate: 9.5,
    windmillAmp: 0.95,
    pedalRate: 10.5,
    legTone: 0.32,
    settleSpeed: 0.34,
    settleTime: 0.42,
  },
  electrocute: {
    duration: 1.6,
    buzzRate: 113,
    buzzAmp: 0.22,
    tone: 0.95,
  },
  onFire: {
    duration: 2.5,
    flailRate: 13.5,
    flailAmp: 0.95,
    armTone: 0.85,
  },
  writhe: {
    duration: 2.5,
    rate: 3.4,
    amp: 0.35,
    tone: 0.45,
  },
  getUp: {
    timeout: 3.2,
    rollTorque: 12,
    rollMaxSpin: 3.5,
    rollMaxTime: 0.72,
    pushUpTime: 0.96,
    pushUpHeight: 0.58,
    liftStiffness: 950,
    standDrop: 0.05,
    centerGain: 30,
    handoverSpeed: 0.45,
    handoverCapture: 1.6,
    riseTone: 0.9,
  },
  rollUp: {
    tone: 0.75,
    settleGrace: 3,
  },
  relax: {
    tone: 0.05,
  },
  smartFall: {
    rollSpeed: 2.2,
    braceTimeout: 1.2,
    braceLead: 0.28,
    rollTime: 0.8,
    settleTone: 0.25,
  },
  teeter: {
    probeRange: 0.6,
    minDrop: 0.35,
    trigger: 0.45,
    leanAway: 0.2,
    hipsAway: 0.12,
    giveUpPast: 0.12,
    urgencySmoothing: 0.25,
    calmTime: 0.6,
  },
  collision: {
    leanAway: 0.18,
    hipsAway: 0.05,
    handTone: 0.75,
  },
  fallOverWall: {
    rollRate: 3,
    assistAccel: 28,
    assistAngAccel: 40,
  },
  grab: {
    latchReach: 0.55,
    handSpacing: 0.16,
    maxForce: 650,
    duration: 2.2,
  },
  carried: {
    tone: 0.15,
  },
  underwater: {
    scullRate: 2.6,
    kickRate: 5.2,
  },
};

export type DmsTune = typeof DEFAULT_DMS_TUNE;
export type DmsTuneGroup = keyof DmsTune;

type Specs<T> = { readonly [K in keyof T]: DmsTunableSpec };

const s = (label: string, min: number, max: number, unit: string, description: string, step?: number): DmsTunableSpec => ({
  label,
  min,
  max,
  unit,
  description,
  step: step ?? (max - min) / 100,
});

/** Range, unit and description of every {@link DmsTune} field. */
export const DMS_TUNE_SPECS: { readonly [G in DmsTuneGroup]: Specs<DmsTune[G]> } = {
  general: {
    minStandHealth: s('Min stand health', 0, 1, '', 'Below this `setCharacterHealth` the character collapses and stays down.'),
  },
  windmill: {
    swing: s('Swing', 0.2, 1.6, 'rad', 'How far the windmilling arms swing back and forth along the fall.'),
    dirSmoothing: s('Direction smoothing', 0.02, 1, 's', 'Smoothing of the circling direction (too short pumps sway instead of damping it).'),
    minSpeed: s('Min speed', 1, 15, 'rad/s', 'Circling speed when barely tipping.'),
    maxSpeed: s('Max speed', 3, 25, 'rad/s', 'Fastest circling speed.'),
    tipSpeedGain: s('Speed per tip rate', 0, 60, '', 'Extra circling speed per unit of tipping.'),
    baseTone: s('Base tone', 0, 1, '', 'Arm tone at zero intensity.'),
    toneGain: s('Tone gain', 0, 1, '', 'Extra arm tone at full intensity.'),
    fadeOut: s('Fade-out', 0, 2, 's', '`armsWindmillAdaptive`: seconds to ease the arms out at the end.'),
  },
  arms: {
    counterbalance: s('Counterbalance', 0, 8, 'rad/m', 'Torso lean back per metre the outstretched arms move the centre of mass forward.'),
    aimEaseIn: s('Aim ease-in', 0.05, 2, 's', 'Seconds for pointing / aiming arms to rise to full tone.'),
    pointStiffness: s('Point tone', 0.1, 1, '', 'Default arm tone for `pointArm`.'),
    aimCorrection: s('Aim correction', 0, 10, '1/s', 'How fast a pointing / aiming arm corrects for sagging below its target (0 = off; above ~6 it overshoots and wobbles).'),
    aimCorrectionMax: s('Max aim correction', 0, 0.8, 'rad', 'Largest correction (keeps it from winding up against a joint limit).'),
  },
  lean: {
    easeIn: s('Ease-in', 0.02, 2, 's', 'Seconds a lean takes to reach full strength.'),
    torsoAmount: s('Torso lean', 0, 0.3, 'rad', 'Default `lean*` angle.'),
    hipsAmount: s('Hips shift', 0, 0.12, 'm', 'Default `hipsLean*` shift.'),
    forceAmount: s('Force lean', 0, 300, 'N', 'Default `forceLean*` push on the upper body.'),
  },
  headLook: {
    stiffness: s('Tone', 0.1, 1, '', 'Default neck / head tone.'),
    maxYaw: s('Max yaw', 0.2, 1.6, 'rad', 'How far the head turns sideways.'),
    maxPitchUp: s('Max look up', 0.1, 1.2, 'rad', 'How far the head tilts up.'),
    maxPitchDown: s('Max look down', 0.1, 1.2, 'rad', 'How far the head tilts down.'),
  },
  shot: {
    duration: s('Duration', 0.2, 4, 's', 'Default length of a shot reaction.'),
    torsoCurl: s('Torso curl', 0, 1, 'rad', 'Forward curl of spine and chest on a torso hit.'),
    gutCurl: s('Gut curl', 0, 1.2, 'rad', 'Forward curl on a pelvis / spine (gut) hit.'),
    twist: s('Twist', 0, 1, 'rad', 'Torso twist away from the hit side.'),
    torsoTone: s('Torso tone', 0, 1, '', 'Spine / chest tone during the reaction.'),
    headDrop: s('Head drop', 0, 1, 'rad', 'Head looking down toward the wound.'),
    reachTone: s('Wound-reach tone', 0, 1, '', 'Tone of the arm reaching for the wound.'),
    windmillIntensity: s('Arm windmill', 0, 1.5, '', 'Free-arm windmilling while the hit makes the character stumble.'),
    kneeBuckleTone: s('Knee buckle tone', 0, 1, '', 'Knee tone on the struck leg (lower = buckles more).'),
    hipBuckleTone: s('Hip buckle tone', 0, 1, '', 'Hip tone on the struck leg.'),
  },
  catchFall: {
    headTuck: s('Head tuck', 0, 1, 'rad', 'Chin tuck while falling.'),
    curlGround: s('Curl near ground', 0, 1, 'rad', 'Protective torso curl near the ground.'),
    curlAir: s('Curl in air', 0, 1, 'rad', 'Torso curl while airborne.'),
    torsoTone: s('Torso tone', 0, 1, '', 'Spine / chest tone.'),
    armTone: s('Arm tone', 0, 1, '', 'Shoulder tone (windmill / brace).'),
    windmillRate: s('Windmill rate', 1, 20, 'rad/s', 'Arm windmill speed in the air.'),
    windmillAmp: s('Windmill amplitude', 0, 1.6, 'rad', 'Arm windmill amplitude in the air.'),
    pedalRate: s('Pedal rate', 1, 20, 'rad/s', 'Leg pedalling speed in the air.'),
    legTone: s('Leg tone', 0, 1, '', 'Hip tone while falling (knees slightly less).'),
    settleSpeed: s('Settle speed', 0.05, 1, 'm/s', 'Body speed below which a fall counts as settled (every falling reaction).'),
    settleTime: s('Settle time', 0.05, 2, 's', 'Seconds settled before catchFall / smartFall hand over to the get-up.'),
  },
  electrocute: {
    duration: s('Duration', 0.2, 5, 's', 'Default taser duration.'),
    buzzRate: s('Buzz rate', 20, 200, 'rad/s', 'Spasm frequency.'),
    buzzAmp: s('Buzz amplitude', 0, 0.6, 'rad', 'Spasm amplitude.'),
    tone: s('Tone', 0, 1, '', 'Rigid muscle tone during the spasm.'),
  },
  onFire: {
    duration: s('Duration', 0.2, 8, 's', 'Default on-fire duration.'),
    flailRate: s('Flail rate', 2, 30, 'rad/s', 'Arm flailing speed.'),
    flailAmp: s('Flail amplitude', 0, 1.6, 'rad', 'Arm flailing amplitude.'),
    armTone: s('Arm tone', 0, 1, '', 'Shoulder tone while flailing.'),
  },
  writhe: {
    duration: s('Duration', 0.2, 8, 's', 'Default writhe duration.'),
    rate: s('Rate', 0.5, 10, 'rad/s', 'Writhing speed.'),
    amp: s('Amplitude', 0, 1, 'rad', 'Writhing amplitude.'),
    tone: s('Tone', 0, 1, '', 'Torso tone while writhing.'),
  },
  getUp: {
    timeout: s('Timeout', 0.5, 8, 's', 'Seconds before an attempt that hasn\'t settled upright is handed over (upright) or failed (on the floor).'),
    rollTorque: s('Roll torque', 0, 40, 'rad/s²', 'Assist spin rolling a supine body onto its front.'),
    rollMaxSpin: s('Roll max spin', 0.5, 10, 'rad/s', 'Spin rate the roll assist stops adding at.'),
    rollMaxTime: s('Roll max time', 0.1, 2, 's', 'Longest roll-over stage.'),
    pushUpTime: s('Push-up time', 0.1, 2, 's', 'Longest push-up stage.'),
    pushUpHeight: s('Push-up height', 0.2, 1, 'm', 'Pelvis height the push-up lifts to.'),
    liftStiffness: s('Lift stiffness', 100, 3000, 'N/m', 'Pelvis-height spring of the lift assist (damping is critical).'),
    standDrop: s('Stand drop', -0.1, 0.2, 'm', 'How far below rest height the rise aims (loads the feet).'),
    centerGain: s('Centre over feet', 0, 80, 's⁻²', 'Pull of the pelvis over the feet while rising (needs motorBlend > 0).'),
    handoverSpeed: s('Hand-over speed', 0.05, 2, 'm/s', 'Pelvis speed below which the rise counts as settled.'),
    handoverCapture: s('Hand-over capture', 0.5, 4, '×', 'Capture-point margin (× balance step trigger) allowed at hand-over.'),
    riseTone: s('Rise tone', 0, 1, '', 'Leg / spine tone during the rise.'),
  },
  rollUp: {
    tone: s('Tone', 0, 1, '', 'Muscle tone of the curled ball.'),
    settleGrace: s('Settle grace', 0, 10, 's', 'Extra seconds a timed roll-up / relax waits to settle before handing over.'),
  },
  relax: {
    tone: s('Tone', 0, 0.5, '', 'Remaining muscle tone when going limp.'),
  },
  smartFall: {
    rollSpeed: s('Roll speed', 0.5, 6, 'm/s', 'Horizontal landing speed above which the character rolls.'),
    braceTimeout: s('Brace timeout', 0.2, 4, 's', 'Brace → settle after this long even without pelvis contact.'),
    braceLead: s('Brace lead', 0.05, 1, 's', 'Time to impact at which the brace starts.'),
    rollTime: s('Roll time', 0.1, 3, 's', 'Longest roll after landing.'),
    settleTone: s('Lie tone', 0, 1, '', 'Muscle tone while lying after the fall.'),
  },
  teeter: {
    probeRange: s('Ledge probe range', 0.2, 1.5, 'm', 'How far past the feet to look for a drop.'),
    minDrop: s('Min drop', 0.1, 1.5, 'm', 'Drop height that counts as a ledge.'),
    trigger: s('Trigger', 0.1, 1, '×', 'Start teetering once the capture point is this fraction of the way to the ledge.'),
    leanAway: s('Lean away', 0, 0.6, 'rad', 'Torso lean away from the ledge at full urgency.'),
    hipsAway: s('Hips away', 0, 0.12, 'm', 'Hips shift away from the ledge at full urgency.'),
    giveUpPast: s('Give up past', 0, 0.5, 'm', 'Give up once the capture point is this far beyond the edge.'),
    urgencySmoothing: s('Urgency smoothing', 0.02, 1, 's', 'Smoothing of the reaction strength (too short rocks at the edge).'),
    calmTime: s('Calm time', 0.1, 3, 's', 'Seconds back from the edge before teetering ends.'),
  },
  collision: {
    leanAway: s('Lean away', 0, 0.5, 'rad', 'Torso lean away from an obstacle bumped while balancing.'),
    hipsAway: s('Hips away', 0, 0.12, 'm', 'Hips shift away from the obstacle.'),
    handTone: s('Hand tone', 0, 1, '', 'Tone of the hand braced against the obstacle.'),
  },
  fallOverWall: {
    rollRate: s('Roll rate', 0.5, 8, 'rad/s', 'Seesaw rotation rate over the wall top.'),
    assistAccel: s('Assist accel', 0, 80, 'm/s²', 'Largest linear acceleration the roll-over assist adds per body.'),
    assistAngAccel: s('Assist ang. accel', 0, 120, 'rad/s²', 'Largest angular acceleration the roll-over assist adds per body.'),
  },
  grab: {
    latchReach: s('Latch reach', 0.1, 1.2, 'm', 'Hand-to-target distance at which a grip latches.'),
    handSpacing: s('Hand spacing', 0, 0.4, 'm', 'Half the spacing between the hands along the edge.'),
    maxForce: s('Grip force', 50, 3000, 'N', 'Default grip strength before it breaks.'),
    duration: s('Duration', 0.2, 8, 's', 'Default grab hold time.'),
  },
  carried: {
    tone: s('Tone', 0, 1, '', 'Default muscle tone while carried.'),
  },
  underwater: {
    scullRate: s('Scull rate', 0.5, 8, 'rad/s', 'Arm sculling speed.'),
    kickRate: s('Kick rate', 0.5, 12, 'rad/s', 'Flutter-kick speed.'),
  },
};

/** A fresh, independent copy of {@link DEFAULT_DMS_TUNE}. */
export function createDmsTune(): DmsTune {
  return JSON.parse(JSON.stringify(DEFAULT_DMS_TUNE)) as DmsTune;
}

interface TunableEntry {
  readonly key: string;
  readonly group: string;
  readonly field: string;
  readonly spec: DmsTunableSpec;
  readonly target: Record<string, unknown>;
  readonly defaultValue: number;
}

/** A change to one setting (`DmsTunables.onChange`). */
export interface DmsTunableChange {
  readonly key: string;
  readonly value: number;
}

/**
 * Every tunable number of one DMS character under one key space (`group.field`), with range, unit and
 * description: the supervisor's {@link DmsTune} plus the config objects it registers (balance, bullets, …).
 * Writes go straight into the live objects, so the next step uses them. Values set here are *overrides*:
 * they survive `resetCharacterState()` (which restores message-set config to defaults, then re-applies them).
 */
export class DmsTunables {
  private readonly entries = new Map<string, TunableEntry>();
  private readonly overrides = new Map<string, number>();
  private readonly listeners = new Set<(c: DmsTunableChange) => void>();

  /**
   * Register the numeric fields of `target` listed in `specs` as `group.field`. The current values become
   * the defaults that {@link reset} restores.
   */
  register<T extends object>(group: string, target: T, specs: { readonly [K in keyof T]?: DmsTunableSpec }): void {
    const t = target as Record<string, unknown>;
    for (const field of Object.keys(specs)) {
      const spec = (specs as Record<string, DmsTunableSpec | undefined>)[field];
      const v = t[field];
      if (!spec || typeof v !== 'number') continue;
      const key = `${group}.${field}`;
      this.entries.set(key, { key, group, field, spec, target: t, defaultValue: v });
    }
  }

  /** All keys, in registration order (optionally only one group). */
  keys(group?: string): string[] {
    const out: string[] = [];
    for (const e of this.entries.values()) if (group === undefined || e.group === group) out.push(e.key);
    return out;
  }

  /** Groups, in registration order. */
  groups(): string[] {
    const seen = new Set<string>();
    for (const e of this.entries.values()) seen.add(e.group);
    return [...seen];
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  spec(key: string): DmsTunableSpec {
    return this.entry(key).spec;
  }

  defaultValue(key: string): number {
    return this.entry(key).defaultValue;
  }

  get(key: string): number {
    const e = this.entry(key);
    return e.target[e.field] as number;
  }

  /** Set a value (clamped to the spec's range) and keep it as an override. Returns the value applied. */
  set(key: string, value: number): number {
    const e = this.entry(key);
    if (!Number.isFinite(value)) return this.get(key);
    const v = Math.min(e.spec.max, Math.max(e.spec.min, value));
    e.target[e.field] = v;
    if (v === e.defaultValue) this.overrides.delete(key);
    else this.overrides.set(key, v);
    for (const l of this.listeners) l({ key, value: v });
    return v;
  }

  /** Restore one key, a whole group (`'getUp'`), or everything (no argument) to the defaults. */
  reset(keyOrGroup?: string): void {
    for (const e of this.entries.values()) {
      if (keyOrGroup !== undefined && e.key !== keyOrGroup && e.group !== keyOrGroup) continue;
      if (e.target[e.field] !== e.defaultValue || this.overrides.has(e.key)) this.set(e.key, e.defaultValue);
    }
  }

  /** Write every override back into its object (after something reset the object to its defaults). */
  reapply(): void {
    for (const [key, v] of this.overrides) {
      const e = this.entries.get(key);
      if (e) e.target[e.field] = v;
    }
  }

  /** Keys whose value differs from the default. */
  changed(): string[] {
    return [...this.overrides.keys()];
  }

  /** Overrides as a flat `{ key: value }` object (only changed values unless `all`). */
  toJSON(all = false): Record<string, number> {
    const out: Record<string, number> = {};
    if (all) for (const key of this.entries.keys()) out[key] = this.get(key);
    else for (const [key, v] of this.overrides) out[key] = v;
    return out;
  }

  /**
   * Apply a `{ key: value }` object (from {@link toJSON}). Unknown keys are reported, not thrown, so older
   * files still load. With `replace`, everything not in it goes back to the default first.
   */
  load(values: Record<string, unknown>, replace = false): { applied: number; unknown: string[] } {
    if (replace) this.reset();
    const unknown: string[] = [];
    let applied = 0;
    for (const [key, v] of Object.entries(values)) {
      if (!this.entries.has(key) || typeof v !== 'number') {
        unknown.push(key);
        continue;
      }
      this.set(key, v);
      applied++;
    }
    return { applied, unknown };
  }

  /** Listen for changes; returns an unsubscribe function. */
  onChange(listener: (c: DmsTunableChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private entry(key: string): TunableEntry {
    const e = this.entries.get(key);
    if (!e) throw new Error(`Unknown DMS tunable "${key}"`);
    return e;
  }
}

/** Envelope format written by `DmsTuner`, `dms:optimize`, and `writeDmsTuneJson()`. */
export interface DmsTuneFile {
  readonly kind: 'fresnel-dms-tune';
  readonly version: 1;
  readonly tunables: Record<string, number>;
}

/** Wrap tunable overrides in the unified `fresnel-dms-tune` JSON envelope. */
export function writeDmsTuneJson(tunables: Record<string, number>): DmsTuneFile {
  return { kind: 'fresnel-dms-tune', version: 1, tunables: { ...tunables } };
}

/**
 * Extract numeric `{ key: value }` tunable overrides from any supported JSON format:
 * `fresnel-dms-tune` envelope (`{ tunables: { ... } }`) or bare flat `{ key: value }` maps.
 */
export function readDmsTuneJson(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const src = obj.tunables && typeof obj.tunables === 'object' ? (obj.tunables as Record<string, unknown>) : obj;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}
