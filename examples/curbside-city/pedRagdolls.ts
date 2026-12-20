/**
 * Curbside's pedestrians on the active ragdoll (6.9.0, `examples/curbside-city/pedRagdolls.ts`).
 *
 * A knocked-down pedestrian (a car, a blast, a KO punch or shot, the horn, the taser) used to play its `Fall` clip.
 * Now, while a ragdoll is free, they go down as the player does: the engine's 17-particle Verlet ragdoll with the
 * active controller (`src/physics/activeRagdoll.ts`: muscles toward a relaxed posture, hands out to break the fall,
 * the head tucked, a shot whipping the shoulder it hits, muscles weakened by the hit and recovering), posed onto their
 * own GPU-skinned crowd body (`CharacterModel.followRig`). Their gameplay is the crowd sim's, unchanged: how long they
 * are down (2.5 s, a KO 8 s), where, when they get up. Shortly before that the body is handed back to the clips at
 * the ragdoll's final place and heading, blending from the ragdoll's pose into the getting-up clip.
 *
 * The budget (`RagdollBudgetPool`, `RAGDOLL_ACTIVE_LIMIT`: phone 2, low 3, medium 4, high 6, ultra 8) is shared with
 * the player, who always comes first: within it a ragdoll is fully active; past it, it runs the simple ragdoll (no
 * muscles or soft limits: hinges and rest heights only). A body that has come to rest stops simulating (frozen where it
 * lies, out of the budget). With every ragdoll busy, the oldest resting one is handed back to the clips; if none is
 * resting, the newcomer falls with the clip, as before.
 */
import { CrowdImpact } from './crowdImpact';
import * as THREE from 'three/webgpu';
import {
  type CollisionWorld,
  type QualityTier,
} from '../../src/index';
import {
  ARTICULATED_BODY as B,
  CharacterActor,
  RAGDOLL_ACTIVE_LIMIT,
  RAGDOLL_JOINTS,
  RagdollBudgetPool,
  type CharacterModel,
} from '../../src/kits/characters/index';

/** What knocked a pedestrian down (the ragdoll's push). */
export type PedKnockCause = 'car' | 'blast' | 'shot' | 'melee' | 'other';

/** The pedestrian state the ragdolls read (a `SidewalkPed` or an officer adapter). */
export interface RagdollPed {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  vx: number;
  vz: number;
  mode: string;
  timer: number;
  dormant?: boolean;
}

/** Minimal officer state fields synced into a reusable `RagdollPed` proxy. */
export interface OfficerRagdollSource {
  active: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  mode: string;
  knocked: number;
}

/** Create a reusable `RagdollPed` proxy for a police officer so officers share `PedRagdolls` and `RagdollBudgetPool`. */
export function createOfficerRagdollProxy(): RagdollPed {
  return { x: 0, z: 0, yaw: 0, speed: 0, vx: 0, vz: 0, mode: 'chase', timer: 0, dormant: true };
}

/** Sync a police officer's current sim state into its `RagdollPed` proxy (before `pedRagdolls.step`). */
export function syncOfficerToRagdollProxy(off: OfficerRagdollSource, proxy: RagdollPed, ragdolled: boolean): void {
  const down = off.mode === 'down' || off.knocked > 0;
  if (!ragdolled) {
    proxy.x = off.x;
    proxy.z = off.z;
    proxy.yaw = off.yaw;
  }
  proxy.vx = off.vx;
  proxy.vz = off.vz;
  proxy.speed = Math.hypot(off.vx, off.vz);
  proxy.mode = down ? 'down' : off.mode;
  proxy.timer = off.mode === 'down' ? 99 : off.knocked;
  proxy.dormant = !off.active;
}

/** Ragdolls past the active cap that run the simple ragdoll, per tier (then the clip fall). */
export const SIMPLE_RAGDOLL_EXTRA: Readonly<Record<QualityTier, number>> = { phone: 2, low: 3, medium: 4, high: 6, ultra: 8 };
/** Hand the body back to the clips this long before the crowd sim stands them up, s (the get-up clip's lead). */
export const RAGDOLL_HANDBACK_LEAD = 0.95;
/** A ragdoll that has come to rest (pelvis slower than this, m/s, after `REST_AFTER` s) stops simulating. */
const REST_SPEED = 0.25;
const REST_AFTER = 1.6;
/** The player's claim on the budget (always first). */
export const PLAYER_RAGDOLL_PRIORITY = 100;

interface Slot {
  actor: CharacterActor;
  rigs: Map<string, THREE.Object3D>;
  attached: THREE.Object3D | null;
  ped: RagdollPed | null;
  model: CharacterModel | null;
  age: number;
  resting: boolean;
  quiet: number;
}

export class PedRagdolls {
  readonly budget: RagdollBudgetPool;
  /** Main-thread time of the last {@link step}, ms (diagnostics, the benchmark). */
  lastStepMs = 0;
  /** Peak of {@link lastStepMs} since the last {@link resetPeak}. */
  peakStepMs = 0;
  private tier: QualityTier;
  private impact?: CrowdImpact;
  private contact?: Slot;
  get articulated(){return this.contact?.ped??null}
  private slots: Slot[] = [];
  /** A scene of their own: the simulators' procedural mannequins are never drawn. */
  private readonly simScene = new THREE.Scene();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();

  constructor(
    tier: QualityTier,
    private readonly heightAt: (x: number, z: number) => number,
  ) {
    this.tier = tier;
    this.budget = new RagdollBudgetPool(tier);
    this.build();
  }

  /** Ragdolls there are (active + simple). */
  get capacity(): number {
    return this.slots.length;
  }

  /** Ragdolls in use (simulating or resting). */
  get inUse(): number {
    let n = 0;
    for (const s of this.slots) if (s.ped) n++;
    return n;
  }

  /** Ragdolls simulating now, and of those how many fully active (not the simple fallback). */
  get simulating(): { total: number; active: number } {
    let total = 0;
    let active = 0;
    for (const s of this.slots) {
      if (!s.ped || s.resting) continue;
      total++;
      if (s.actor.activeRagdoll.config.mode !== 'simple') active++;
    }
    return { total, active };
  }

  /** The ragdoll mode a pedestrian is in, or null (not ragdolled). */
  modeOf(ped: RagdollPed): string | null {
    const s = this.slots.find((sl) => sl.ped === ped);
    if (!s) return null;
    return s.resting ? 'resting' : this.contact===s?'dms':s.actor.activeRagdoll.config.mode;
  }

  /** A new tier: its budget (and ragdoll count). Every pedestrian is handed back to the clips. */
  setTier(tier: QualityTier): void {
    if (tier === this.tier) return;
    this.clear();
    this.tier = tier;
    this.budget.setTier(tier);
    this.build();
  }

  /**
   * `ped` just went down (`model`: its body): ragdoll them, thrown away from (fromX, fromZ) at `push` m/s, by `cause`
   * (a shot at height `hitY` whips the shoulder it struck). False if no ragdoll was free (they fall with the clip).
   */
  knock(ped: RagdollPed, model: CharacterModel, fromX: number, fromZ: number, push: number, cause: PedKnockCause, hitY = 1.2): boolean {
    let slot = this.slots.find((s) => s.ped === ped) ?? this.slots.find((s) => !s.ped) ?? null;
    if (!slot) {
      // The longest-resting body goes back to the clips for the newcomer.
      let oldest: Slot | null = null;
      for (const s of this.slots) if (s.resting && (!oldest || s.age > oldest.age)) oldest = s;
      if (!oldest) return false;
      this.handBack(oldest);
      slot = oldest;
    }
    const a = slot.actor;
    const fresh = slot.ped !== ped;
    if (fresh) {
      const rig = this.rigFor(slot, model);
      if (!rig) return false;
      slot.ped = ped;
      slot.model = model;
      slot.age = 0;
      a.position.set(ped.x, this.heightAt(ped.x, ped.z), ped.z);
      a.yaw = ped.yaw;
      a.speed = Math.min(ped.speed, 6);
      a.resetInterpolation();
      a.activeRagdoll.reset();
      model.followRig(rig);
    }
    slot.resting = false;
    slot.quiet = 0;
    this.budget.acquire(ped, a.activeRagdoll, 0);
    const dx = ped.x - fromX;
    const dz = ped.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    const dir = this.tmp.set(dx / d, 0, dz / d);
    if(this.contact===slot){
      this.impact!.hit(dir.x,dir.z,push);
      return true;
    }
    // Keep the player first and reserve only one close contact on higher tiers.
    // Explosions and very fast impacts use the ballistic pool as before.
    if(fresh&&!this.contact&&(this.tier==='high'||this.tier==='ultra')&&
      (cause==='car'||cause==='melee')&&push>=2&&push<=12&&a.activeRagdoll.config.mode!=='simple'){
      const target=model.cloneRig();
      this.impact??=new CrowdImpact(this.heightAt);
      if(target&&this.impact.begin(target,ped.x,ped.z,ped.yaw,dir.x,dir.z,push)){
        this.contact=slot;
        this.budget.acquire(ped,a.activeRagdoll,1);
        model.followRig(target);
        return true;
      }
    }
    if (cause === 'shot') {
      // A bullet: a light shove, and the struck shoulder (the side facing the shooter) whipped back.
      dir.y = 0.15;
      a.triggerRagdoll(dir, Math.max(2.5, push * 0.8));
      const rightX = Math.cos(a.yaw), rightZ = -Math.sin(a.yaw);
      const fromRight = -(dx * rightX + dz * rightZ) > 0;
      const joint = hitY > 1.15 ? (fromRight ? RAGDOLL_JOINTS.R_SH : RAGDOLL_JOINTS.L_SH) : RAGDOLL_JOINTS.PELVIS;
      a.applyImpulseAtJoint(joint, this.tmp2.set(dx / d, 0.05, dz / d), 9);
    } else if (cause === 'blast') {
      dir.y = 0.75;
      a.triggerRagdoll(dir, THREE.MathUtils.clamp(push * 2.8, 7, 18));
    } else if (cause === 'car') {
      dir.y = 0.5;
      a.triggerRagdoll(dir, THREE.MathUtils.clamp(push * 2.4, 6, 16));
    } else {
      dir.y = 0.35;
      a.triggerRagdoll(dir, THREE.MathUtils.clamp(push * 1.8, 4, 12));
    }
    return true;
  }

  /**
   * One frame (before the bodies are drawn): simulate the moving ragdolls, rest the settled ones, and hand bodies back
   * to the clips that the crowd sim is about to stand up (or that got up, or went away).
   */
  step(dt: number, time: number, collision?: CollisionWorld): void {
    const t0 = performance.now();
    for (const s of this.slots) {
      const ped = s.ped;
      if (!ped) continue;
      if (ped.mode !== 'down' || ped.dormant || ped.timer < RAGDOLL_HANDBACK_LEAD) {
        this.handBack(s);
        continue;
      }
      if (dt <= 0) continue;
      s.age += dt;
      if (s.resting) continue;
      if(this.contact===s){
        this.impact!.step(dt,collision);
        // The crowd owns the get-up clip. Stop the solver once the body settles.
        const body=this.impact!.rig.bodies[B.PELVIS];
        if(s.age>.7&&body.vel.lengthSq()<.04)s.quiet+=dt;else s.quiet=0;
        if(s.quiet>.35||s.age>2.4){s.resting=true;this.budget.release(ped)}
        continue;
      }
      s.actor.update(dt, time, null, collision);
      const v = s.actor.activeRagdoll.getPelvisVelocity(this.tmp);
      if (s.age > REST_AFTER && v.length() < REST_SPEED) {
        s.quiet += dt;
        if (s.quiet > 0.3) {
          s.resting = true;
          this.budget.release(ped);
        }
      } else s.quiet = 0;
    }
    this.lastStepMs = performance.now() - t0;
    this.peakStepMs = Math.max(this.peakStepMs, this.lastStepMs);
  }

  resetPeak(): void {
    this.peakStepMs = 0;
  }

  /** Hand every body back to the clips. */
  clear(): void {
    for (const s of this.slots) if (s.ped) this.handBack(s, 0);
  }

  private handBack(s: Slot, blend = 0.35): void {
    const ped = s.ped;
    if (!ped) return;
    // Where the ragdoll came to lie, facing from its head to its hips (as the lying and getting-up clips do).
    const a = s.actor;
    const bodies=this.contact===s?this.impact?.rig.bodies:undefined;
    if(this.contact===s)this.contact=undefined;
    const pelvis = bodies?.[B.PELVIS].pos??a.getJointPosition(RAGDOLL_JOINTS.PELVIS, this.tmp);
    const head = bodies?.[B.HEAD].pos??a.getJointPosition(RAGDOLL_JOINTS.HEAD, this.tmp2);
    if (ped.mode === 'down') {
      ped.x = pelvis.x;
      ped.z = pelvis.z;
      const fx = pelvis.x - head.x;
      const fz = pelvis.z - head.z;
      if (fx * fx + fz * fz > 0.01) ped.yaw = Math.atan2(fx, fz);
    }
    s.model?.followRig(null, blend);
    this.budget.release(ped);
    a.standUp();
    s.ped = null;
    s.model = null;
    s.resting = false;
  }

  private rigFor(s: Slot, model: CharacterModel): THREE.Object3D | null {
    let rig = s.rigs.get(model.bodyKind);
    if (!rig) {
      const r = model.cloneRig();
      if (!r) return null;
      rig = r;
      s.rigs.set(model.bodyKind, rig);
    }
    if (s.attached !== rig) {
      s.actor.attachSkinnedModel(rig);
      s.attached = rig;
    }
    return rig;
  }

  private build(): void {
    const n = RAGDOLL_ACTIVE_LIMIT[this.tier] + SIMPLE_RAGDOLL_EXTRA[this.tier];
    while (this.slots.length < n) {
      const actor = new CharacterActor(this.simScene, this.heightAt);
      this.slots.push({ actor, rigs: new Map(), attached: null, ped: null, model: null, age: 0, resting: false, quiet: 0 });
    }
    this.slots.length = n;
  }
}
