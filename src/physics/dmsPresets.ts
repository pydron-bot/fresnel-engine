/**
 * GTA V / RAGE Euphoria-Style DMS Behavior Preset Library (`src/physics/dmsPresets.ts`):
 *
 * A clean-room, data-driven catalog of 23 iconic Dynamic Motion Synthesis presets mapped onto
 * Fresnel Engine's 15-body XPBD stack (`ArticulatedHumanoid`, `DmsSupervisor`, `DmsHybridTracker`,
 * and `DmsLearnedTracker`):
 *  - Balance & Stumble (`bodyBalance`, `staggerFall`, `yanked`, `bodyRelax`)
 *  - Gunshot Reactions (`shot`, `shotSnap`, `shotShockSpin`, `shotFallToKnees`, `shotInGuts`, `shotFromBehind`)
 *  - Falls & Impacts (`catchFall`, `highFall`, `rollDownStairs`, `braceForImpact`, `bodyFoetal`)
 *  - Status & Grabs (`electrocute`, `onFire`, `bodyWrithe`, `grab`)
 *  - Hybrid & Learned Acrobatic (`upperBodyFlinch`, `diveRoll`, `vault`, `spinRecovery`)
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
} from './articulatedBody';
import type { DmsSupervisor } from './dmsSupervisor';
import type { DmsHybridTracker } from './dmsHybridTracking';
import type { DmsLearnedTracker } from './dmsLearnedPolicy';

const B = ARTICULATED_BODY;

export type DmsPresetId =
  | 'bodyBalance'
  | 'staggerFall'
  | 'shot'
  | 'shotSnap'
  | 'shotShockSpin'
  | 'shotFallToKnees'
  | 'shotInGuts'
  | 'shotFromBehind'
  | 'catchFall'
  | 'highFall'
  | 'rollDownStairs'
  | 'braceForImpact'
  | 'bodyFoetal'
  | 'electrocute'
  | 'onFire'
  | 'bodyWrithe'
  | 'grab'
  | 'yanked'
  | 'upperBodyFlinch'
  | 'diveRoll'
  | 'vault'
  | 'spinRecovery'
  | 'bodyRelax';

export type DmsPresetCategory = 'balance' | 'shot' | 'fall' | 'status' | 'grab' | 'hybrid' | 'acrobatic';
export type DmsPresetEngine = 'dms' | 'xpbd' | 'hybrid' | 'learned';

export interface DmsPresetDef {
  readonly id: DmsPresetId;
  readonly label: string;
  readonly category: DmsPresetCategory;
  readonly engine: DmsPresetEngine;
  readonly description: string;
}

export const DMS_PRESETS: readonly DmsPresetDef[] = [
  { id: 'bodyBalance', label: 'Balance — Shove recovery (bodyBalance)', category: 'balance', engine: 'dms', description: 'SIMBICON 3D balance absorbs a diagonal shove with protective steps.' },
  { id: 'staggerFall', label: 'Balance — Heavy stumble (staggerFall)', category: 'balance', engine: 'dms', description: 'Multi-step stumble past capture point into catch-fall and physical get-up.' },
  { id: 'yanked', label: 'Balance — Ankle yank (yanked)', category: 'balance', engine: 'dms', description: 'Sudden low sweep yanks the legs out from under the character.' },
  { id: 'shot', label: 'Shot — Shoulder + wound reach (shot)', category: 'shot', engine: 'dms', description: 'Localized shoulder impact with free hand reaching toward the wound.' },
  { id: 'shotSnap', label: 'Shot — Head / upper chest snap (shotSnap)', category: 'shot', engine: 'dms', description: 'Sharp upper-body snap-back from a high-velocity hit.' },
  { id: 'shotShockSpin', label: 'Shot — Shoulder spin-out (shotShockSpin)', category: 'shot', engine: 'dms', description: 'Off-center shoulder hit imparts torso yaw spin and stumble.' },
  { id: 'shotFallToKnees', label: 'Shot — Knee buckle collapse (shotFallToKnees)', category: 'shot', engine: 'dms', description: 'Thigh impact collapses stance leg into a drop to the knees.' },
  { id: 'shotInGuts', label: 'Shot — Gut curl (shotInGuts)', category: 'shot', engine: 'dms', description: 'Abdominal hit folds torso forward as arms clutch the stomach.' },
  { id: 'shotFromBehind', label: 'Shot — Rear impact pitch (shotFromBehind)', category: 'shot', engine: 'dms', description: 'Impact from behind pitches chest forward into a running stumble.' },
  { id: 'catchFall', label: 'Fall — Forward drop brace (catchFall)', category: 'fall', engine: 'dms', description: 'Low ledge drop with directional hand brace and chin tuck.' },
  { id: 'highFall', label: 'Fall — High altitude windmill (highFall)', category: 'fall', engine: 'dms', description: 'High drop triggering airborne arm windmilling and leg pedaling.' },
  { id: 'rollDownStairs', label: 'Fall — Staircase tumble (rollDownStairs)', category: 'fall', engine: 'xpbd', description: 'Soft-muscle 3D rigid-body tumble down the 8-step staircase.' },
  { id: 'braceForImpact', label: 'Fall — Defensive tuck (braceForImpact)', category: 'fall', engine: 'dms', description: 'Mid-air defensive head tuck and arm shield before ground contact.' },
  { id: 'bodyFoetal', label: 'Fall — Foetal curl (bodyFoetal)', category: 'fall', engine: 'dms', description: 'Tight protective foetal curl on the ground.' },
  { id: 'electrocute', label: 'Status — Taser spasm (electrocute)', category: 'status', engine: 'dms', description: '18 Hz tetanic muscle spasm followed by collapse and recovery.' },
  { id: 'onFire', label: 'Status — Frantic flail (onFire)', category: 'status', engine: 'dms', description: 'High-energy arm flailing and staggering panic.' },
  { id: 'bodyWrithe', label: 'Status — Grounded writhe (bodyWrithe)', category: 'status', engine: 'dms', description: 'Asymmetric downed torso curl and writhing.' },
  { id: 'grab', label: 'Grab — Ledge latch pin (grab)', category: 'grab', engine: 'dms', description: 'Reaches for a nearby 3D box edge with a force-limited XPBD hand pin.' },
  { id: 'upperBodyFlinch', label: 'Hybrid — Walk + upper flinch (upperBodyFlinch)', category: 'hybrid', engine: 'hybrid', description: 'Kinematic Walk legs with live XPBD upper body + Feedback Error Learning.' },
  { id: 'diveRoll', label: 'Acrobatic — Combat dive roll (diveRoll)', category: 'acrobatic', engine: 'learned', description: 'Latent manifold + distilled MLP residual dive into tucked shoulder roll.' },
  { id: 'vault', label: 'Acrobatic — Barrier vault (vault)', category: 'acrobatic', engine: 'learned', description: 'Distilled MLP vault with automatic right-hand plant pin on the barrier.' },
  { id: 'spinRecovery', label: 'Acrobatic — Spin recovery (spinRecovery)', category: 'acrobatic', engine: 'learned', description: 'High-angular-momentum aerial spin unwinding into a wide landing.' },
  { id: 'bodyRelax', label: 'Relax — Limp collapse (bodyRelax)', category: 'balance', engine: 'xpbd', description: 'Zero-muscle limp collapse under gravity.' },
];

export interface DmsPresetContext {
  readonly rig: ArticulatedHumanoid;
  readonly dms: DmsSupervisor;
  readonly env: ArticulatedEnvironment;
  readonly hybrid?: DmsHybridTracker;
  readonly learned?: DmsLearnedTracker;
  /** Spawn origin `(x, y, z)` for grounded presets (default `(0, 0, 0.4)`). */
  readonly origin?: THREE.Vector3;
  /** Facing yaw in radians (default `0`). */
  readonly yaw?: number;
  /** Optional staircase top position for `rollDownStairs`. */
  readonly stairTop?: THREE.Vector3;
  /** Optional ledge edge point for `grab`. */
  readonly grabEdge?: THREE.Vector3;
  /** Optional vault barrier top point for `vault`. */
  readonly vaultAnchor?: THREE.Vector3;
  /** Optional platform drop point for `catchFall` / `highFall`. */
  readonly dropOrigin?: THREE.Vector3;
}

export interface DmsPresetResult {
  readonly preset: DmsPresetDef;
  readonly engine: DmsPresetEngine;
  /** Optional sustained chest push frames (used by `bodyBalance` / `staggerFall`). */
  readonly pushFrames: number;
  readonly pushImpulse: THREE.Vector3;
}

const _dir = new THREE.Vector3();
const _hit = new THREE.Vector3();

/** Look up a preset definition by id. */
export function getDmsPreset(id: DmsPresetId): DmsPresetDef {
  return DMS_PRESETS.find((p) => p.id === id) ?? DMS_PRESETS[0];
}

/**
 * Trigger any of the 23 GTA-style DMS presets cleanly on the provided XPBD rig & controllers.
 * Returns which engine mode (`'dms' | 'xpbd' | 'hybrid' | 'learned'`) the caller should step.
 */
export function applyDmsPreset(id: DmsPresetId, ctx: DmsPresetContext): DmsPresetResult {
  const preset = getDmsPreset(id);
  const { rig, dms, env, hybrid, learned } = ctx;
  const ox = ctx.origin?.x ?? 0;
  const oy = ctx.origin?.y ?? 0;
  const oz = ctx.origin?.z ?? 0.4;
  const yaw = ctx.yaw ?? 0;
  const pushImpulse = new THREE.Vector3();
  let pushFrames = 0;

  rig.clearAllPins();
  learned?.stop(rig);

  switch (id) {
    case 'bodyBalance':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      pushFrames = 12;
      pushImpulse.set(110 / 60, 0, 210 / 60);
      break;

    case 'staggerFall':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      pushFrames = 14;
      pushImpulse.set(140 / 60, 0, 420 / 60);
      break;

    case 'yanked':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      rig.applyImpulseAtBody(B.SHIN_L, _dir.set(25, 30, 145));
      rig.applyImpulseAtBody(B.SHIN_R, _dir.set(-15, 25, 130));
      break;

    case 'shot':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', {
        bodyIndex: B.UPPER_ARM_L,
        dir: new THREE.Vector3(-0.55, 0.06, -0.82),
        impulse: 32,
        reachForWound: true,
        duration: 1.5,
      });
      break;

    case 'shotSnap':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', {
        bodyIndex: B.HEAD,
        dir: new THREE.Vector3(0.15, 0.25, -0.95),
        impulse: 48,
        reachForWound: false,
        duration: 1.2,
      });
      break;

    case 'shotShockSpin':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', {
        bodyIndex: B.UPPER_ARM_R,
        dir: new THREE.Vector3(-0.35, 0.08, -0.92),
        impulse: 46,
        reachForWound: true,
        duration: 1.6,
      });
      rig.bodies[B.CHEST].angVel.y += 6.5;
      break;

    case 'shotFallToKnees':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', {
        bodyIndex: B.THIGH_R,
        dir: new THREE.Vector3(0.1, -0.25, -0.95),
        impulse: 42,
        reachForWound: true,
        duration: 1.8,
      });
      break;

    case 'shotInGuts':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', {
        bodyIndex: B.SPINE,
        dir: new THREE.Vector3(0, -0.1, -1),
        impulse: 38,
        reachForWound: true,
        duration: 2.0,
      });
      break;

    case 'shotFromBehind':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', {
        bodyIndex: B.CHEST,
        dir: new THREE.Vector3(0.12, 0.12, 0.98),
        impulse: 48,
        reachForWound: false,
        duration: 1.4,
      });
      break;

    case 'catchFall': {
      const dx = ctx.dropOrigin?.x ?? ox;
      const dy = ctx.dropOrigin?.y ?? oy + 1.8;
      const dz = ctx.dropOrigin?.z ?? oz;
      rig.resetStanding(dx, dy, dz, yaw);
      dms.reset(yaw);
      rig.applyImpulseAtBody(B.CHEST, _dir.set(18, -10, 95));
      break;
    }

    case 'highFall': {
      const dx = ctx.dropOrigin?.x ?? ox;
      const dy = (ctx.dropOrigin?.y ?? oy + 2.4) + 2.6;
      const dz = ctx.dropOrigin?.z ?? oz;
      rig.resetStanding(dx, dy, dz, yaw);
      dms.reset(yaw);
      rig.applyImpulseAtBody(B.CHEST, _dir.set(22, 12, 48));
      rig.bodies[B.PELVIS].angVel.set(1.8, 0.9, -1.2);
      break;
    }

    case 'rollDownStairs': {
      const sx = ctx.stairTop?.x ?? 0;
      const sy = ctx.stairTop?.y ?? 1.84;
      const sz = ctx.stairTop?.z ?? -4.16;
      rig.resetStanding(sx, sy, sz, 0);
      rig.setAllMotorStrength(0.12, 0.18);
      _hit.copy(rig.bodies[B.CHEST].pos).add(_dir.set(0.12, 0.1, 0));
      rig.applyImpulseAtBody(B.CHEST, _dir.set(14, -10, 150), _hit);
      rig.applyImpulseAtBody(B.PELVIS, _dir.set(-4, 16, 68));
      break;
    }

    case 'braceForImpact':
      rig.resetStanding(ox, oy + 1.35, oz, yaw);
      dms.reset(yaw);
      rig.applyImpulseAtBody(B.PELVIS, _dir.set(0, -35, 110));
      rig.applyImpulseAtBody(B.CHEST, _dir.set(0, -25, 130));
      break;

    case 'bodyFoetal':
      rig.resetStanding(ox, oy + 0.45, oz, yaw);
      dms.reset(yaw);
      rig.applyImpulseAtBody(B.CHEST, _dir.set(35, -45, 35));
      dms.send('writhe', { duration: 3.0, intensity: 1.0 });
      break;

    case 'electrocute':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('electrocute', { duration: 1.8, intensity: 1.0 });
      break;

    case 'onFire':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('onFire', { duration: 2.8, intensity: 1.0 });
      break;

    case 'bodyWrithe':
      rig.resetStanding(ox, oy + 0.35, oz, yaw);
      dms.reset(yaw);
      rig.applyImpulseAtBody(B.PELVIS, _dir.set(25, -40, 20));
      dms.send('writhe', { duration: 3.2, intensity: 0.9 });
      break;

    case 'grab': {
      const gx = ctx.grabEdge?.x ?? ox + 0.45;
      const gy = ctx.grabEdge?.y ?? oy + 1.85;
      const gz = ctx.grabEdge?.z ?? oz;
      rig.resetStanding(gx + 0.35, gy - 1.35, gz, -Math.PI / 2);
      dms.reset(-Math.PI / 2);
      dms.send('grab', { targetPoint: new THREE.Vector3(gx, gy, gz), maxForce: 950, duration: 2.4 }, env);
      break;
    }

    case 'upperBodyFlinch':
      rig.resetStanding(ox, oy, oz, yaw);
      hybrid?.fel.reset();
      hybrid?.triggerUpperBodyFlinch(rig, _dir.set(-0.35, 0.08, -0.92), 24);
      break;

    case 'diveRoll':
      rig.resetStanding(ox, oy, oz - 0.8, yaw);
      learned?.start(rig, 'diveRoll', yaw);
      break;

    case 'vault': {
      const vx = ctx.vaultAnchor?.x ?? ox;
      const vy = ctx.vaultAnchor?.y ?? oy + 0.92;
      const vz = ctx.vaultAnchor?.z ?? oz + 0.8;
      rig.resetStanding(vx, oy, vz - 0.72, 0);
      learned?.start(rig, 'vault', 0, new THREE.Vector3(vx - 0.18, vy, vz));
      break;
    }

    case 'spinRecovery':
      rig.resetStanding(ox, oy, oz - 0.4, yaw);
      learned?.start(rig, 'spinRecovery', yaw);
      break;

    case 'bodyRelax':
      rig.resetStanding(ox, oy, oz, yaw);
      rig.setAllMotorStrength(0, 0.08);
      rig.applyImpulseAtBody(B.CHEST, _dir.set(12, -5, 18));
      break;
  }

  return { preset, engine: preset.engine, pushFrames, pushImpulse };
}
