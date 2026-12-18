/**
 * Anticipation and bracing (`src/physics/dmsAnticipation.ts`, realism plan R6).
 *
 * `dms.send('threat', { pos, vel, kind })` tells a character something is coming. The behavior works out the time to
 * impact (TTI) of each threat from its position and velocity relative to the character's centre of mass, decides whether
 * the character can *see* it, and scales a bracing response smoothly as TTI falls from `rampTime` (1 s) to 0:
 *
 *  - **co-contraction** (R2, `motor.coContraction`) on torso, neck and legs: stiffens the joints without moving them;
 *  - **defensive lean and hip shift** away from the threat, through `balance.addLean` / `balance.addHipsOffset` in the
 *    balance pre-pass (so they compose with every other lean and need no undoing);
 *  - **arms up to guard the head and chest** when the threat is an `impact`, `projectile` or `vehicle` and TTI is under
 *    `shieldTime` (0.45 s); arms already owned by a higher-priority behavior (aiming, grabbing, a shot) are left alone.
 *
 * **Unseen hits get no bracing; the contrast is the point.** A threat counts as seen when `seen: true`, or when `seen` is
 * left out and it is in the front hemisphere of the character's facing. `seen: false` forces it unseen. An unseen threat
 * is tracked (it may become visible when the character turns) but drives nothing: no co-contraction, no lean, no arms.
 *
 * Threats are extrapolated along `vel` between messages, drop out when they have passed or missed (closest approach
 * outside the body), and expire after `ttl` seconds, so a thrown object needs one message. The behavior ends itself,
 * zeroing the co-contraction it set, when no threat is left. Not yet: lowering the centre of mass (balance has no
 * vertical hook) and stepping away from edges early.
 */
import * as THREE from 'three';
import { ARTICULATED_BODY, ARTICULATED_JOINT } from './articulatedBody';
import type { ControllerPerformance } from './balanceController';
import { DMS_REGION, type DmsBehavior, type DmsBehaviorName, type DmsContext } from './dmsCore';
import { reachArm } from './dmsExtendedBehaviors';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

export type ThreatKind = 'impact' | 'projectile' | 'vehicle' | 'blast' | 'generic';

/** Kinds that make the character put its arms up (a blast is something to brace against, not to catch). */
const SHIELD_KINDS: ReadonlySet<ThreatKind> = new Set<ThreatKind>(['impact', 'projectile', 'vehicle']);

export interface ThreatMessage {
  /** World position of the threat now. */
  pos?: THREE.Vector3;
  /** World velocity (m/s). Without it a threat is static and produces no anticipation. */
  vel?: THREE.Vector3;
  kind?: ThreatKind;
  /** Threat radius (m, default 0.4); the body adds its own half-width. */
  radius?: number;
  /** `true`: always seen. `false`: never seen. Omitted: seen when in the front hemisphere. */
  seen?: boolean;
  /** Name of the threat (default `'default'`): re-sending the same id updates it, so a moving threat can be tracked. */
  id?: string;
  /** Seconds until the threat is forgotten if never stopped or passed (default 6). */
  ttl?: number;
  /** Stop the threat `id`, or every threat when no `id` is given. */
  stop?: boolean;
}

export interface AnticipationConfig {
  /** TTI (s) at which bracing starts. Default 1. */
  rampTime: number;
  /** TTI (s) below which the arms come up for impact / projectile / vehicle. Default 0.45. */
  shieldTime: number;
  /** Co-contraction at full intensity: torso, neck and head, legs. */
  coTorso: number;
  coNeck: number;
  coLegs: number;
  /** Lean (rad) away from the threat at full intensity. Default 0.12. */
  lean: number;
  /** Hips shift (m) away from the threat at full intensity. Default 0.05. */
  hipsShift: number;
  /** Defensive crouch depth (m) lowering the COM at full intensity. Default 0.10. */
  crouch: number;
  /** Arm tone while guarding [0..1]. Default 0.85. */
  armStrength: number;
  /** Half-width (m) added to a threat's radius when deciding whether it will hit. Default 0.35. */
  bodyHalfWidth: number;
  /** Intensity rise / fall rate (1/s) of the smoothing. */
  riseRate: number;
  fallRate: number;
}

export const DEFAULT_ANTICIPATION_CONFIG: Readonly<AnticipationConfig> = {
  rampTime: 1,
  shieldTime: 0.45,
  coTorso: 0.6,
  coNeck: 0.8,
  coLegs: 0.5,
  lean: 0.12,
  hipsShift: 0.05,
  crouch: 0.10,
  armStrength: 0.85,
  bodyHalfWidth: 0.35,
  riseRate: 10,
  fallRate: 5,
};

/** Threat slots (re-sending an id reuses its slot; the oldest is replaced when all are busy). */
export const MAX_THREATS = 4;

interface Threat {
  used: boolean;
  id: string;
  kind: ThreatKind;
  radius: number;
  seenFlag: boolean | undefined;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  ttl: number;
  age: number;
  /** TTI computed this step (Infinity: static, passed or missed). */
  tti: number;
  seen: boolean;
  /** Has had a finite TTI (it was on course); used to tell "passed" from "never hits". */
  onCourse: boolean;
  /** Moving away (or past closest approach) without touching: nothing more to anticipate. */
  passed: boolean;
  /** Time spent at TTI 0 (the hit has landed). */
  landed: number;
}

const CO_LEG_JOINTS = [J.HIP_L, J.KNEE_L, J.ANKLE_L, J.TOE_L, J.HIP_R, J.KNEE_R, J.ANKLE_R, J.TOE_R] as const;
const CO_TORSO_JOINTS = [J.SPINE, J.CHEST] as const;
const CO_NECK_JOINTS = [J.NECK, J.HEAD] as const;

const _r = new THREE.Vector3();
const _v = new THREE.Vector3();
const _h = new THREE.Vector3();
const _right = new THREE.Vector3();
const _guard = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class AnticipationBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'anticipate';
  readonly priority = 13;
  mask: number = DMS_REGION.NONE;
  active = false;
  elapsed = 0;

  readonly config: AnticipationConfig = { ...DEFAULT_ANTICIPATION_CONFIG };
  private readonly threats: Threat[] = Array.from({ length: MAX_THREATS }, () => ({
    used: false, id: '', kind: 'generic' as ThreatKind, radius: 0.4, seenFlag: undefined,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), ttl: 6, age: 0, tti: Infinity, seen: false, onCourse: false, passed: false, landed: 0,
  }));

  /** Smoothed bracing intensity [0..1]. */
  level = 0;
  /** Arm-guard amount [0..1]. */
  shield = 0;
  /** TTI (s) of the most imminent *seen* threat this step, Infinity when none. */
  tti = Infinity;
  /** Unit horizontal direction from the character toward that threat. */
  private readonly toward = new THREE.Vector3();
  private shieldKind = false;
  private coApplied = false;

  /** Number of live threats (seen or not). */
  get threatCount(): number {
    let n = 0;
    for (const t of this.threats) if (t.used) n++;
    return n;
  }

  trigger(msg: ThreatMessage): boolean {
    if (msg.stop) {
      if (msg.id === undefined) for (const t of this.threats) t.used = false;
      else for (const t of this.threats) if (t.used && t.id === msg.id) t.used = false;
      if (this.threatCount === 0 && this.level <= 0 && this.shield <= 0 && !this.coApplied) this.active = false;
      return true;
    }
    if (!msg.pos) return false;
    const id = msg.id ?? 'default';
    let slot = this.threats.find((t) => t.used && t.id === id) ?? this.threats.find((t) => !t.used);
    if (!slot) slot = this.threats.reduce((a, b) => (b.age > a.age ? b : a));
    const fresh = !slot.used || slot.id !== id;
    slot.used = true;
    slot.id = id;
    slot.kind = msg.kind ?? 'generic';
    slot.radius = Math.max(0, msg.radius ?? 0.4);
    slot.seenFlag = msg.seen;
    slot.pos.copy(msg.pos);
    slot.vel.copy(msg.vel ?? _v.set(0, 0, 0));
    slot.ttl = msg.ttl ?? 6;
    if (fresh) {
      slot.age = 0;
      slot.onCourse = false;
      slot.passed = false;
      slot.landed = 0;
    }
    slot.tti = Infinity;
    this.active = true;
    return true;
  }

  canHandle(): number {
    return this.active ? 13 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
  }

  /**
   * Balance pre-pass: advance every threat, find the most imminent seen one, ease the intensity, and issue this
   * frame's lean and hips-shift requests. Runs before behavior claims are computed, so `mask` is current.
   */
  prepare(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const cfg = this.config;
    const yaw = ctx.balance.currentFacingYaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const fallen = ctx.balance.state === 'fallen';

    let best = Infinity;
    let bestShield = false;
    for (const t of this.threats) {
      if (!t.used) continue;
      t.age += dt;
      t.pos.addScaledVector(t.vel, dt);
      this.evaluate(ctx, t, fx, fz);
      if (t.tti === 0) t.landed += dt;
      // Forget it when it has passed, missed after being on course, landed, or timed out.
      if (t.age > t.ttl || t.landed > 0.3 || (t.onCourse && !Number.isFinite(t.tti)) || t.passed) t.used = false;
      else if (t.seen && t.tti < best) {
        best = t.tti;
        bestShield = SHIELD_KINDS.has(t.kind);
        this.toward.set(t.pos.x - ctx.sensors.com.x, 0, t.pos.z - ctx.sensors.com.z);
      }
    }
    this.tti = best;
    this.shieldKind = bestShield;

    let target = 0;
    let shieldTarget = 0;
    if (!fallen && Number.isFinite(best)) {
      target = 1 - THREE.MathUtils.smoothstep(best, 0, cfg.rampTime);
      if (bestShield) shieldTarget = 1 - THREE.MathUtils.smoothstep(best, cfg.shieldTime * 0.35, cfg.shieldTime);
    }
    const rate = target > this.level ? cfg.riseRate : cfg.fallRate;
    const k = 1 - Math.exp(-rate * dt);
    this.level += (target - this.level) * k;
    this.shield += (shieldTarget - this.shield) * (1 - Math.exp(-(shieldTarget > this.shield ? cfg.riseRate : cfg.fallRate) * dt));
    if (this.level < 1e-3 && target === 0) this.level = 0;
    if (this.shield < 1e-3 && shieldTarget === 0) this.shield = 0;

    this.mask = this.shield > 0.02 ? DMS_REGION.ARMS : DMS_REGION.NONE;

    if (this.level > 0 && this.toward.lengthSq() > 1e-8) {
      _h.copy(this.toward).normalize().negate(); // away from the threat
      const rx = -Math.cos(yaw);
      const rz = Math.sin(yaw);
      const L = cfg.lean * this.level;
      ctx.balance.addLean(L * (_h.x * fx + _h.z * fz), L * (_h.x * rx + _h.z * rz));
      ctx.balance.addHipsOffset(_h.x * cfg.hipsShift * this.level, _h.z * cfg.hipsShift * this.level);
      ctx.balance.addCrouch(cfg.crouch * this.level);
      // Prevent stepping *into* an incoming vehicle/impact while bracing.
      if (this.shieldKind && this.level > 0.25) {
        ctx.balance.blockStepsToward(-_h.x, -_h.z);
      }
    }

    // Nothing left to track and fully relaxed: end (releases the co-contraction).
    if (this.threatCount === 0 && this.level === 0 && this.shield === 0) this.onExit(ctx);
  }

  step(ctx: DmsContext): void {
    const cfg = this.config;
    const rig = ctx.rig;
    if (this.level > 0) {
      const lv = this.level;
      for (const j of CO_TORSO_JOINTS) rig.motors[j].coContraction = cfg.coTorso * lv;
      for (const j of CO_NECK_JOINTS) rig.motors[j].coContraction = cfg.coNeck * lv;
      for (const j of CO_LEG_JOINTS) rig.motors[j].coContraction = cfg.coLegs * lv;
      this.coApplied = true;
    } else if (this.coApplied) this.clearCoContraction(ctx);

    if (this.shield > 0.02 && this.shieldKind && this.toward.lengthSq() > 1e-8) {
      // Guard: hands up in front of the face, on the side the threat is coming from.
      _h.copy(this.toward).normalize();
      _right.crossVectors(_h, UP);
      const head = rig.bodies[B.HEAD].pos;
      for (let side = 0; side < 2; side++) {
        if (ctx.claimedRegions & (side === 0 ? DMS_REGION.LEFT_ARM : DMS_REGION.RIGHT_ARM)) continue;
        const sgn = side === 0 ? -1 : 1; // left arm = character's left = -right
        _guard.copy(head).addScaledVector(_h, 0.22).addScaledVector(_right, 0.11 * sgn);
        _guard.y -= 0.06;
        reachArm(rig, side, _guard, cfg.armStrength * (0.5 + 0.5 * this.shield), false, 0.2, this.shield, B.CHEST);
      }
    }
  }

  onExit(ctx?: DmsContext): void {
    if (ctx && this.coApplied) this.clearCoContraction(ctx);
    this.coApplied = false;
    this.active = false;
    this.level = 0;
    this.shield = 0;
    this.tti = Infinity;
    this.mask = DMS_REGION.NONE;
    for (const t of this.threats) t.used = false;
  }

  /** Time to impact and visibility for one threat (writes `t.tti`, `t.seen`, `t.onCourse`). */
  private evaluate(ctx: DmsContext, t: Threat, fx: number, fz: number): void {
    const com = ctx.sensors.com;
    // Vertical distances count half: the body is tall, so a head-high shot and a hip-high one both hit.
    _r.set(t.pos.x - com.x, (t.pos.y - com.y) * 0.5, t.pos.z - com.z);
    _v.set(t.vel.x - ctx.sensors.comVel.x, (t.vel.y - ctx.sensors.comVel.y) * 0.5, t.vel.z - ctx.sensors.comVel.z);

    // Visibility: explicit flag, else in the front hemisphere.
    if (t.seenFlag !== undefined) t.seen = t.seenFlag;
    else {
      const hl = Math.hypot(_r.x, _r.z);
      t.seen = hl < 1e-4 || (_r.x * fx + _r.z * fz) / hl > 0;
    }

    const R = t.radius + this.config.bodyHalfWidth;
    const vv = _v.lengthSq();
    const rv = _r.dot(_v);
    const rr = _r.lengthSq();
    let tti = Infinity;
    t.passed = vv > 1e-6 && rv >= 0 && rr > R * R;
    if (vv > 1e-6) {
      if (rr <= R * R) tti = rv < 0 ? 0 : Infinity; // already touching: landing, or leaving
      else if (rv < 0) {
        const disc = rv * rv - vv * (rr - R * R);
        if (disc >= 0) tti = Math.max(0, (-rv - Math.sqrt(disc)) / vv);
      }
    }
    t.tti = tti;
    if (Number.isFinite(tti)) t.onCourse = true;
  }

  private clearCoContraction(ctx: DmsContext): void {
    for (const j of CO_TORSO_JOINTS) ctx.rig.motors[j].coContraction = 0;
    for (const j of CO_NECK_JOINTS) ctx.rig.motors[j].coContraction = 0;
    for (const j of CO_LEG_JOINTS) ctx.rig.motors[j].coContraction = 0;
    this.coApplied = false;
  }
}
