/**
 * GTA V / RAGE Euphoria-Style DMS Behavior Preset Library (`src/physics/dmsPresets.ts`):
 *
 * A clean-room, data-driven catalog of 42 Dynamic Motion Synthesis presets mapped onto
 * Fresnel Engine's 15-body XPBD stack (`ArticulatedHumanoid`, `DmsSupervisor`, `DmsHybridTracker`,
 * and `DmsLearnedTracker`):
 *  - Balance & Stumble (`bodyBalance`, `staggerFall`, `yanked`, `bodyRelax`)
 *  - Gunshot Reactions (`shot`, `shotSnap`, `shotShockSpin`, `shotFallToKnees`, `shotInGuts`, `shotFromBehind`)
 *  - Falls & Impacts (`catchFall`, `highFall`, `rollDownStairs`, `braceForImpact`, `bodyFoetal`)
 *  - Status & Grabs (`electrocute`, `onFire`, `bodyWrithe`, `grab`)
 *  - Hybrid & Learned Acrobatic (`upperBodyFlinch`, `diveRoll`, `vault`, `spinRecovery`)
 *  - Lean, look & aim (`leanTowardsObject`, `leanRandom`, `forceLean`, `headLook`, `pointArm`, `pointGun`, `pointGunDual`)
 *  - Surroundings & falls (`teeter`, `fallOverWall`, `smartFall`, `bodyRollUp`, `armsWindmillAdaptive`)
 *  - Shot extras & character state (`shotBurst`, `shotRelax`, `wounded`, `backpack`, `handcuffed`, `carried`, `underwater`)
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
  | 'bodyRelax'
  | 'leanTowardsObject'
  | 'leanRandom'
  | 'forceLean'
  | 'headLook'
  | 'pointArm'
  | 'pointGun'
  | 'pointGunDual'
  | 'teeter'
  | 'fallOverWall'
  | 'smartFall'
  | 'bodyRollUp'
  | 'armsWindmillAdaptive'
  | 'shotBurst'
  | 'shotRelax'
  | 'wounded'
  | 'backpack'
  | 'handcuffed'
  | 'carried'
  | 'underwater';

export type DmsPresetCategory =
  | 'balance'
  | 'shot'
  | 'fall'
  | 'status'
  | 'grab'
  | 'hybrid'
  | 'acrobatic'
  | 'lean'
  | 'aim'
  | 'environment'
  | 'state';
/** How a preset ends up once it has played out: back on its feet, lying still, or still moving (e.g. treading water). */
export type DmsPresetOutcome = 'standing' | 'down' | 'moving';
export type DmsPresetEngine = 'dms' | 'xpbd' | 'hybrid' | 'learned';

export interface DmsPresetDef {
  readonly id: DmsPresetId;
  readonly label: string;
  readonly category: DmsPresetCategory;
  readonly engine: DmsPresetEngine;
  readonly description: string;
  /** Expected end state after ~25 s (used by the long-run stability test). Default `'standing'`. */
  readonly outcome?: DmsPresetOutcome;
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
  { id: 'rollDownStairs', label: 'Fall — Staircase tumble (rollDownStairs)', category: 'fall', engine: 'xpbd', description: 'Soft-muscle 3D rigid-body tumble down the 8-step staircase.', outcome: 'down' },
  { id: 'braceForImpact', label: 'Fall — Defensive tuck (braceForImpact)', category: 'fall', engine: 'dms', description: 'Mid-air defensive head tuck and arm shield before ground contact.' },
  { id: 'bodyFoetal', label: 'Fall — Foetal curl (bodyFoetal)', category: 'fall', engine: 'dms', description: 'Tight protective foetal curl on the ground.' },
  { id: 'electrocute', label: 'Status — Taser spasm (electrocute)', category: 'status', engine: 'dms', description: '18 Hz tetanic muscle spasm followed by collapse and recovery.' },
  { id: 'onFire', label: 'Status — Frantic flail (onFire)', category: 'status', engine: 'dms', description: 'High-energy arm flailing and staggering panic.' },
  { id: 'bodyWrithe', label: 'Status — Grounded writhe (bodyWrithe)', category: 'status', engine: 'dms', description: 'Asymmetric downed torso curl and writhing.' },
  { id: 'grab', label: 'Grab — Ledge latch pin (grab)', category: 'grab', engine: 'dms', description: 'Reaches for a nearby 3D box edge with a force-limited XPBD hand pin.' },
  { id: 'upperBodyFlinch', label: 'Hybrid — Walk + upper flinch (upperBodyFlinch)', category: 'hybrid', engine: 'hybrid', description: 'Kinematic Walk legs with live XPBD upper body + Feedback Error Learning.', outcome: 'moving' },
  { id: 'diveRoll', label: 'Acrobatic — Combat dive roll (diveRoll)', category: 'acrobatic', engine: 'learned', description: 'Latent manifold + distilled MLP residual dive into tucked shoulder roll.' },
  { id: 'vault', label: 'Acrobatic — Barrier vault (vault)', category: 'acrobatic', engine: 'learned', description: 'Distilled MLP vault with automatic right-hand plant pin on the barrier.' },
  { id: 'spinRecovery', label: 'Acrobatic — Spin recovery (spinRecovery)', category: 'acrobatic', engine: 'learned', description: 'High-angular-momentum aerial spin unwinding into a wide landing.' },
  { id: 'bodyRelax', label: 'Relax — Limp collapse (bodyRelax)', category: 'balance', engine: 'dms', description: 'Zero-muscle limp collapse under gravity.', outcome: 'down' },
  { id: 'leanTowardsObject', label: 'Lean — Toward a point (leanTowardsObject)', category: 'lean', engine: 'dms', description: 'Leans the torso toward a point beside the character for 4 s, feet planted.' },
  { id: 'leanRandom', label: 'Lean — Drunk sway (leanRandom + hipsLeanRandom)', category: 'lean', engine: 'dms', description: 'Slow wandering torso and hip sway for 6 s.' },
  { id: 'forceLean', label: 'Lean — Wind gust (forceLeanInDirection)', category: 'lean', engine: 'dms', description: 'A 1.5 s sideways push the character leans and staggers with.' },
  { id: 'headLook', label: 'Aim — Look at a point (headLook)', category: 'aim', engine: 'dms', description: 'Turns the head to watch a point up and to the side for 4 s.' },
  { id: 'pointArm', label: 'Aim — Point at something (pointArm)', category: 'aim', engine: 'dms', description: 'Points the left arm at a spot ahead and to the side, looking at it, for 4 s.' },
  { id: 'pointGun', label: 'Aim — Pistol aim & fire (pointGun)', category: 'aim', engine: 'dms', description: 'Registers a pistol, aims two-handed at a target and fires once.' },
  { id: 'pointGunDual', label: 'Aim — Dual pistols (pointGun dual)', category: 'aim', engine: 'dms', description: 'Two pistols aimed at a target; both fire once.' },
  { id: 'teeter', label: 'Environment — Ledge teeter (teeter)', category: 'environment', engine: 'dms', description: 'Nudged toward a ledge: leans back and windmills instead of stepping off.' },
  { id: 'fallOverWall', label: 'Environment — Over a waist-high wall (fallOverWall)', category: 'environment', engine: 'dms', description: 'Shoved into a waist-high barrier and tips over it.' },
  { id: 'smartFall', label: 'Fall — Reading the fall (smartFall)', category: 'fall', engine: 'dms', description: 'High drop with the smartFall reaction: adaptive windmill, directional brace, roll on fast impact.' },
  { id: 'bodyRollUp', label: 'Fall — Tuck into a ball (bodyRollUp)', category: 'fall', engine: 'dms', description: 'Curls into a tight ball for 2 s, then gets up.' },
  { id: 'armsWindmillAdaptive', label: 'Balance — Stagger + adaptive windmill (armsWindmillAdaptive)', category: 'balance', engine: 'dms', description: 'A shove while the arms windmill against the tipping.' },
  { id: 'shotBurst', label: 'Shot — Burst of hits (shotNewBullet)', category: 'shot', engine: 'dms', description: 'Three hits in quick succession that stack into one prolonged reaction.' },
  { id: 'shotRelax', label: 'Shot — Fatal hit (shotRelax)', category: 'shot', engine: 'dms', description: 'Shot, then muscles give out (legs first) and the character stays down.', outcome: 'down' },
  { id: 'wounded', label: 'State — Badly hurt (setCharacterHealth 0.45)', category: 'state', engine: 'dms', description: 'Weakened muscles, then a shove: staggers further and struggles to recover. (Below health 0.35 a character collapses.)' },
  { id: 'backpack', label: 'State — Heavy backpack (defineAttachedObject)', category: 'state', engine: 'dms', description: 'Carries 15 kg on the back, then takes a shove.' },
  { id: 'handcuffed', label: 'State — Handcuffed (configureConstraints)', category: 'state', engine: 'dms', description: 'Hands cuffed behind the back, then shoved.' },
  { id: 'carried', label: 'State — Carried over the shoulder (carried)', category: 'state', engine: 'dms', description: 'Carried around a 1.5 m circle for 5 s, then dropped.' },
  { id: 'underwater', label: 'State — Treading water (setCharacterUnderwater)', category: 'state', engine: 'dms', description: 'Water at 2.2 m: floats and treads water with the head up.', outcome: 'moving' },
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
  /** Optional ledge for `teeter`: a point on the edge (at the top) and the horizontal direction off it. */
  readonly ledge?: { readonly point: THREE.Vector3; readonly outward: THREE.Vector3 };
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
 * Trigger any of the DMS presets cleanly on the provided XPBD rig & controllers.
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
  dms.stopAll();
  // Each preset starts from default character state (no water, restraints, weapons, injuries…).
  dms.resetCharacterState();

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
        damage: 0.25,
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
        damage: 0.55,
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
        damage: 0.28,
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
        damage: 0.30,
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
        damage: 0.35,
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
        damage: 0.32,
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
      dms.send('bodyRollUp', { duration: 3.0 });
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
      const spawnZ = vz - 0.72;
      const groundY = ctx.vaultAnchor ? (env.heightAt ? env.heightAt(vx, spawnZ) : 0) : oy;
      rig.resetStanding(vx, groundY, spawnZ, 0);
      learned?.start(rig, 'vault', 0, new THREE.Vector3(vx - 0.18, vy, vz));
      break;
    }

    case 'spinRecovery':
      rig.resetStanding(ox, oy, oz - 0.4, yaw);
      learned?.start(rig, 'spinRecovery', yaw);
      break;

    case 'bodyRelax':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      // Use a very large finite duration so BodyRelaxBehavior stays limp instead of auto-getting-up on settle
      dms.send('bodyRelax', { duration: 1e9, relaxation: 0 });
      rig.applyImpulseAtBody(B.CHEST, _dir.set(12, -5, 18));
      break;

    case 'leanTowardsObject':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('leanTowardsObject', { target: new THREE.Vector3(ox + 2, oy + 1, oz + 1), amount: 0.28, duration: 4 });
      break;

    case 'leanRandom':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('leanRandom', { amount: 0.25, duration: 6 });
      dms.send('hipsLeanRandom', { amount: 0.06, duration: 6 });
      break;

    case 'forceLean':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('forceLeanInDirection', { dir: _dir.set(Math.cos(yaw), 0, -Math.sin(yaw)), amount: 70, duration: 1.5 });
      break;

    case 'headLook':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('headLook', { target: new THREE.Vector3(ox + 2.5, oy + 2.2, oz + 1.5), duration: 4 });
      break;

    case 'pointArm': {
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      const spot = new THREE.Vector3(ox + 2, oy + 1.2, oz + 3);
      dms.send('pointArm', { left: spot, duration: 4 });
      dms.send('headLook', { target: spot, duration: 4 });
      break;
    }

    case 'pointGun':
    case 'pointGunDual': {
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      const target = new THREE.Vector3(ox + 0.6, oy + 1.4, oz + 4);
      dms.send('registerWeapon', { id: 'pistolR', hand: 'right', mass: 1.1, recoil: 6 });
      dms.send('registerWeapon', { id: 'pistolL', hand: 'left', mass: 1.1, recoil: 6 });
      dms.send('setWeaponMode', { mode: id === 'pointGunDual' ? 'dual' : 'pistol' });
      // Defer the first shot until the arms have raised onto the target (~0.4 s at 60 Hz)
      let aimSteps = 0;
      let fired = false;
      dms.send('pointGun', {
        target: () => {
          if (!fired && ++aimSteps >= 24) {
            fired = true;
            dms.send('fireWeapon');
          }
          return target;
        },
      });
      dms.send('headLook', { target });
      break;
    }

    case 'teeter': {
      const edge = ctx.ledge?.point;
      const out = ctx.ledge?.outward ?? _dir.set(0, 0, 1);
      // Stand near the edge (feet 16 cm back), facing off it, and nudge toward it.
      const sx = edge ? edge.x - out.x * 0.16 : ox;
      const sz = edge ? edge.z - out.z * 0.16 : oz;
      const sy = edge ? edge.y : oy;
      const faceYaw = Math.atan2(out.x, out.z);
      rig.resetStanding(sx, sy, sz, faceYaw);
      dms.reset(faceYaw);
      pushFrames = 8;
      pushImpulse.set(out.x * 12 / 8, 0, out.z * 12 / 8);
      break;
    }

    case 'fallOverWall': {
      // Run-up toward the vault barrier (a waist-high box) and get shoved into it.
      const vx = ctx.vaultAnchor?.x ?? ox;
      const vz = ctx.vaultAnchor?.z ?? oz + 0.8;
      const spawnZ = vz - 0.75;
      const groundY = ctx.vaultAnchor ? (env.heightAt ? env.heightAt(vx, spawnZ) : 0) : oy;
      rig.resetStanding(vx, groundY, spawnZ, 0);
      dms.reset(0);
      pushFrames = 14;
      pushImpulse.set(0, 0, 6);
      break;
    }

    case 'smartFall': {
      const dx = ctx.dropOrigin?.x ?? ox;
      const dy = (ctx.dropOrigin?.y ?? oy + 2.4) + 1.6;
      const dz = ctx.dropOrigin?.z ?? oz;
      rig.resetStanding(dx, dy, dz, yaw);
      dms.reset(yaw);
      dms.send('setFallingReaction', { reaction: 'smartFall' });
      dms.send('smartFall');
      rig.applyImpulseAtBody(B.PELVIS, _dir.set(Math.sin(yaw) * 90, 0, Math.cos(yaw) * 90));
      break;
    }

    case 'bodyRollUp':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('bodyRollUp', { duration: 2 });
      break;

    case 'armsWindmillAdaptive':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('armsWindmillAdaptive', { duration: 2 });
      pushFrames = 10;
      pushImpulse.set(Math.sin(yaw) * 0.9, 0, Math.cos(yaw) * 0.9);
      break;

    case 'shotBurst': {
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      const back = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      dms.send('shot', { bodyIndex: B.CHEST, dir: back, impulse: 22, damage: 0.16, duration: 1.2 });
      dms.send('shotNewBullet', { bodyIndex: B.SPINE, dir: back, impulse: 18, damage: 0.16 });
      dms.send('shotNewBullet', { bodyIndex: B.UPPER_ARM_R, dir: back, impulse: 16, damage: 0.16 });
      break;
    }

    case 'shotRelax':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), impulse: 28, damage: 0.35 });
      dms.send('shotRelax', { relaxPeriodUpper: 1.6, relaxPeriodLower: 0.9 });
      break;

    case 'wounded':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('setCharacterHealth', { health: 0.45 });
      pushFrames = 10;
      pushImpulse.set(Math.sin(yaw) * 1.2, 0, Math.cos(yaw) * 1.2);
      break;

    case 'backpack':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('defineAttachedObject', { bodyIndex: B.CHEST, mass: 15, offset: new THREE.Vector3(0, 0.05, -0.2) });
      pushFrames = 10;
      pushImpulse.set(Math.sin(yaw) * 1.2, 0, Math.cos(yaw) * 1.2);
      break;

    case 'handcuffed':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true });
      pushFrames = 10;
      pushImpulse.set(Math.cos(yaw) * 1.0, 0, -Math.sin(yaw) * 1.0);
      break;

    case 'carried': {
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      // A carrier walking a 1.5 m circle, holding the hips at shoulder height (one sample per step).
      let t = 0;
      const hold = new THREE.Vector3();
      dms.send('carried', {
        pelvis: () => {
          t += 1 / 60;
          return hold.set(ox + Math.sin(t * 0.8) * 1.5, oy + 1.55, oz + Math.cos(t * 0.8) * 1.5 - 1.5);
        },
        duration: 5,
      });
      break;
    }

    case 'underwater':
      rig.resetStanding(ox, oy, oz, yaw);
      dms.reset(yaw);
      dms.send('setCharacterUnderwater', { underwater: true, water: { level: oy + 2.2 } });
      break;
  }

  return { preset, engine: preset.engine, pushFrames, pushImpulse };
}
