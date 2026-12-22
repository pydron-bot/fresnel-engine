/**
 * Waterfront sidewalk pedestrians for the Bay example (`examples/bay/people.ts`).
 *
 * Uses Fresnel's standard 18-bone humanoid builder, `locomotion` clip blender with contact
 * markers, two-bone leg IK grounding, and lazy-initialized 21-body XPBD `ArticulatedHumanoid` +
 * `DmsSupervisor` physical reactions when the nearest pedestrian is shoved.
 *
 * Strict TypeScript, named exports, no `any`, Three.js r186 via `three/webgpu`, Y up.
 */
import * as T from 'three/webgpu';
import { createTrail } from './trail';
import { createFallRecovery } from '../../src/kits/characters/fallRecovery';
import { createMovement } from './movement';
import { footShadows } from './footShadows';
import { addCharacterDetail } from './characterDetail';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  DmsSupervisor,
  buildHumanoid,
  buildHumanoidRig,
  mergeRigidParts,
  solveTwoBone,
  type HumanoidAsset,
  type HumanoidAssetSpec,
  type HumanoidBone,
  type HumanoidPart,
  type HumanoidRig,
  type HumanoidSlot,
} from '../../src/kits/characters/index';
import {
  createBalanceTrial,
  type BalanceTrialMode,
  type BalanceTrialReport,
} from '../../src/kits/characters/balanceTrial';
import { locomotion } from '../../src/experimental/locomotion';

/** Public handle returned by {@link createPeople}. */
export interface PeopleController {
  /** Advance pedestrians and track the player's horizontal position `(x, z)`. */
  update(dt: number, x: number, z: number): void;
  /** Physically shove the nearest pedestrian using DMS active-ragdoll reactions. */
  nearest(): { x: number; z: number };
  readonly reacting: number;
  shove(): void;
  playMovement(): void;
  playTrail(): void;
  trail(): ReturnType<ReturnType<typeof createTrail>['report']> | null;
  playFall(assist: boolean): void;
  fall(): ReturnType<ReturnType<typeof createFallRecovery>['report']> | null;
  movement(): ReturnType<ReturnType<typeof createMovement>['report']> | null;
  readonly trialSeconds: number;
  /** Planted trials keep simulating after scoring. Historical profiles freeze for comparison. */
  trial(mode?: BalanceTrialMode, quiet?: boolean, impulse?: number, angle?: number): { x: number; z: number };
  stopTrial(): void;
  report(): BalanceTrialReport | null;
  /** Remove pedestrians from the scene and release mixers, geometries, and materials. */
  dispose(): void;
}

export const movementStart = { x: -55, z: -5.9 };
const SIDEWALK_MIN_X = -26;
const SIDEWALK_MAX_X = 26;
const SIDEWALK_Y = 0;
const LANE_Z_EASTBOUND = -6;
const LANE_Z_WESTBOUND = -4;
// Author a shorter stride and match each pedestrian's cadence to travel.
// A full 1.6 m cycle forced the hips to drop 13 cm at the limit of leg reach.
const WALK_SPEED = 1.2;
const RUN_SPEED = 5.5;
const SHOVE_IMPULSE = 38;
const SHOVE_DURATION = 1.4;
const DMS_MIN_RECOVERY_TIME = 1.8;
const DMS_MAX_TIME = 10;
const MAX_FRAME_DT = 0.05;
const PHONE_COUNT = 3;
const DESKTOP_COUNT = 6;
const LANE_RETURN_SPEED = 2.0;

type Rgb = readonly [number, number, number];

interface PedestrianPalette {
  readonly shirt: Rgb;
  readonly pants: Rgb;
  readonly hair: Rgb;
  readonly skin: Rgb;
  readonly shoes: Rgb;
  readonly accent: Rgb;
}

const PEDESTRIAN_PALETTES: readonly PedestrianPalette[] = [
  {
    shirt: [46, 107, 158],
    pants: [42, 48, 58],
    hair: [52, 38, 28],
    skin: [222, 184, 154],
    shoes: [38, 38, 42],
    accent: [216, 168, 72],
  },
  {
    shirt: [176, 78, 62],
    pants: [56, 62, 70],
    hair: [28, 24, 22],
    skin: [186, 138, 104],
    shoes: [48, 42, 38],
    accent: [232, 226, 214],
  },
  {
    shirt: [68, 128, 104],
    pants: [76, 72, 64],
    hair: [118, 86, 52],
    skin: [234, 198, 172],
    shoes: [42, 42, 46],
    accent: [224, 186, 112],
  },
  {
    shirt: [214, 192, 146],
    pants: [44, 58, 78],
    hair: [36, 28, 22],
    skin: [148, 104, 76],
    shoes: [44, 38, 34],
    accent: [158, 68, 58],
  },
  {
    shirt: [92, 84, 122],
    pants: [48, 50, 56],
    hair: [156, 152, 146],
    skin: [228, 194, 168],
    shoes: [34, 36, 40],
    accent: [204, 138, 92],
  },
  {
    shirt: [198, 134, 62],
    pants: [52, 64, 72],
    hair: [64, 42, 26],
    skin: [208, 164, 128],
    shoes: [46, 40, 36],
    accent: [62, 92, 124],
  },
];

const BASE_SPEC: HumanoidAssetSpec = {
  height: 1.0,
  shoulders: 1.0,
  depth: 1.0,
  limbs: 1.0,
  hips: 1.0,
  hair: 'short',
  coat: true,
  wristCuffs: true,
  walkSpeed: WALK_SPEED,
  runSpeed: RUN_SPEED,
  palette: {
    skin: [222, 184, 154],
    hair: [52, 38, 28],
    shirt: [46, 107, 158],
    pants: [42, 48, 58],
    shoes: [38, 38, 42],
    accent: [216, 168, 72],
  },
};

const SLOT_ROUGHNESS: Readonly<Record<HumanoidSlot, number>> = {
  skin: 0.72,
  hair: 0.85,
  shirt: 0.82,
  pants: 0.86,
  shoes: 0.65,
  badge: 0.32,
  accent: 0.55,
  lens: 0.18,
};

interface PedestrianState {
  readonly index: number;
  readonly group: T.Group;
  readonly rig: HumanoidRig;
  skin: T.SkinnedMesh[];
  readonly loco: ReturnType<typeof locomotion>;
  readonly laneZ: number;
  readonly speed: number;
  x: number;
  z: number;
  dirX: 1 | -1;
  yaw: number;
  mode: 'walk' | 'dms';
  dmsTime: number;
  phys: ArticulatedHumanoid | null;
  dms: DmsSupervisor | null;
}

interface SpawnSpec {
  readonly x: number;
  readonly laneZ: number;
  readonly dirX: 1 | -1;
  readonly speed: number;
  readonly startPhase: number;
}

const DESKTOP_SPAWNS: readonly SpawnSpec[] = [
  { x: -20, laneZ: LANE_Z_EASTBOUND, dirX: 1, speed: 1.45, startPhase: 0.0 },
  { x: -2, laneZ: LANE_Z_EASTBOUND, dirX: 1, speed: 1.65, startPhase: 0.35 },
  { x: 16, laneZ: LANE_Z_EASTBOUND, dirX: 1, speed: 1.35, startPhase: 0.65 },
  { x: 22, laneZ: LANE_Z_WESTBOUND, dirX: -1, speed: 1.55, startPhase: 0.18 },
  { x: 4, laneZ: LANE_Z_WESTBOUND, dirX: -1, speed: 1.72, startPhase: 0.52 },
  { x: -14, laneZ: LANE_Z_WESTBOUND, dirX: -1, speed: 1.4, startPhase: 0.84 },
];

const PHONE_SPAWNS: readonly SpawnSpec[] = [
  { x: -16, laneZ: LANE_Z_EASTBOUND, dirX: 1, speed: 1.5, startPhase: 0.0 },
  { x: 2, laneZ: LANE_Z_WESTBOUND, dirX: -1, speed: 1.62, startPhase: 0.4 },
  { x: 18, laneZ: LANE_Z_EASTBOUND, dirX: 1, speed: 1.42, startPhase: 0.72 },
];

function colorFromRgb(rgb: Rgb): T.Color {
  return new T.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
}

function yawForDir(dirX: 1 | -1): number {
  return dirX > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
}

function findClip(asset: HumanoidAsset, name: string): T.AnimationClip {
  const clip = asset.clips.find((c) => c.name === name);
  if (!clip) throw new Error(`Missing humanoid clip: ${name}`);
  return clip;
}

function selectPartsForTier(parts: readonly HumanoidPart[], phone: boolean): HumanoidPart[] {
  const targetLod: 0 | 1 = phone ? 1 : 0;
  return parts.filter((p) => p.lod === targetLod && p.variant === undefined);
}

function makeMaterial(slot: HumanoidSlot, rgb: Rgb): T.MeshStandardMaterial {
  return new T.MeshStandardMaterial({
    color: colorFromRgb(rgb),
    roughness: SLOT_ROUGHNESS[slot],
    metalness: slot === 'badge' ? 0.65 : 0.04,
  });
}

function attachRigMeshes(
  rig: HumanoidRig,
  parts: readonly HumanoidPart[],
  materials: Readonly<Record<HumanoidSlot, T.MeshStandardMaterial>>,
  castShadow: boolean,
): void {
  const bones = rig.bones as Record<HumanoidBone, T.Object3D>;
  for (const part of parts) {
    const mesh = new T.Mesh(part.geometry, materials[part.slot]);
    mesh.name = part.name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    bones[part.bone].add(mesh);
  }
}

function isRecovered(dms: DmsSupervisor, dmsTime: number): boolean {
  if (dmsTime >= DMS_MAX_TIME) return true;
  if (dmsTime < DMS_MIN_RECOVERY_TIME) return false;
  const tel = dms.getTelemetry();
  if (tel.gaveUpGettingUp) return false;
  if (tel.balanceState !== 'standing') return false;
  return tel.activeBehaviors.every((name) => name === 'balance');
}

/**
 * Create animated waterfront pedestrians walking along `x ∈ [-26, 26]`, lanes `z = -6` and `z = -4`, `y = 0`.
 * Capped at 3 pedestrians on phone and 6 on desktop.
 */
export function createPeople(scene: T.Scene, phone: boolean): PeopleController {
  const asset = buildHumanoid('BayPedestrian', BASE_SPEC);
  const activeParts = selectPartsForTier(asset.parts, phone);
  const idleClip = findClip(asset, 'Idle');
  const walkClip = findClip(asset, 'Walk');
  const runClip = findClip(asset, 'Run');
  const walkSpeed = BASE_SPEC.walkSpeed ?? WALK_SPEED;
  const runSpeed = BASE_SPEC.runSpeed ?? RUN_SPEED;
  const ankleY = asset.dims.ankle;
  const castShadow = !phone;

  const spawns = phone ? PHONE_SPAWNS.slice(0, PHONE_COUNT) : DESKTOP_SPAWNS.slice(0, DESKTOP_COUNT);
  const createdMaterials: T.MeshStandardMaterial[] = [];
  const pedestrians: PedestrianState[] = [];

  const groundEnv = {
    heightAt: (_x: number, _z: number): number => SIDEWALK_Y,
    groundFriction: 0.9,
  };

  // Reusable scratch vectors to avoid per-frame allocations.
  const footTarget = new T.Vector3();
  const kneePole = new T.Vector3();
  const shoveDir = new T.Vector3();
  const initVel = new T.Vector3();

  let playerX = 0;
  let playerZ = 0;
  let disposed = false;
  let activeTrial: ReturnType<typeof createBalanceTrial> | null = null;
  let trialRig: HumanoidRig | undefined;
  let keepMoving = false;
  let trail: ReturnType<typeof createTrail> | undefined;
  let fall: ReturnType<typeof createFallRecovery> | undefined;
  let motion: ReturnType<typeof createMovement> | undefined;
  let contacts: ReturnType<typeof footShadows> | undefined;
  const trialGroup = new T.Group();
  trialGroup.name = 'bay-balance-trial';
  let disposeDetail: (() => void) | undefined;

  const groundLeg = (thigh: T.Object3D, shin: T.Object3D, foot: T.Object3D, yaw: number): void => {
    foot.getWorldPosition(footTarget);
    const minFootY = SIDEWALK_Y + ankleY;
    if (footTarget.y < minFootY) {
      footTarget.y = minFootY;
      kneePole.set(Math.sin(yaw), 0, Math.cos(yaw));
      solveTwoBone(thigh, shin, foot, footTarget, kneePole);
    }
  };

  for (let i = 0; i < spawns.length; i++) {
    const spawn = spawns[i];
    const palette = PEDESTRIAN_PALETTES[i % PEDESTRIAN_PALETTES.length];
    const materials: Record<HumanoidSlot, T.MeshStandardMaterial> = {
      skin: makeMaterial('skin', palette.skin),
      hair: makeMaterial('hair', palette.hair),
      shirt: makeMaterial('shirt', palette.shirt),
      pants: makeMaterial('pants', palette.pants),
      shoes: makeMaterial('shoes', palette.shoes),
      badge: makeMaterial('badge', palette.accent),
      accent: makeMaterial('accent', palette.accent),
      lens: makeMaterial('lens', [40, 56, 72]),
    };
    createdMaterials.push(
      materials.skin,
      materials.hair,
      materials.shirt,
      materials.pants,
      materials.shoes,
      materials.badge,
      materials.accent,
      materials.lens,
    );

    const rig = buildHumanoidRig(asset.dims);
    attachRigMeshes(rig, activeParts, materials, castShadow);
    const skin = mergeRigidParts(rig.root);

    const group = new T.Group();
    group.name = `bay-pedestrian-${i}`;
    const yaw = yawForDir(spawn.dirX);
    group.position.set(spawn.x, SIDEWALK_Y, spawn.laneZ);
    group.rotation.y = yaw;
    group.add(rig.root);
    scene.add(group);

    const loco = locomotion(rig.root, [idleClip, walkClip, runClip], [0, walkSpeed, runSpeed], {
      blendDuration: 0.12,
      markerPolicy: 'dominant',
    });
    // Seed initial cycle phase so pedestrians are visibly mid-stride out of sync.
    loco.step(walkSpeed, spawn.startPhase);
    group.updateMatrixWorld(true);
    groundLeg(rig.bones.thighL, rig.bones.shinL, rig.bones.footL, yaw);
    groundLeg(rig.bones.thighR, rig.bones.shinR, rig.bones.footR, yaw);

    pedestrians.push({
      index: i,
      group,
      rig,
      skin,
      loco,
      laneZ: spawn.laneZ,
      speed: spawn.speed,
      x: spawn.x,
      z: spawn.laneZ,
      dirX: spawn.dirX,
      yaw,
      mode: 'walk',
      dmsTime: 0,
      phys: null,
      dms: null,
    });
  }

  const update = (dt: number, x: number, z: number): void => {
    if (disposed) return;
    if (Number.isFinite(x)) playerX = x;
    if (Number.isFinite(z)) playerZ = z;
    if (!Number.isFinite(dt) || dt <= 0) return;

    const safeDt = Math.min(dt, MAX_FRAME_DT);
    if (activeTrial && trialRig && (!activeTrial.done || keepMoving)) {
      activeTrial.update(safeDt, keepMoving);
      activeTrial.pose(trialRig.bones);
      contacts?.update();
    } else if (trail) {
      trail.update(safeDt);
    } else if (fall && trialRig) {
      fall.update(safeDt);
      fall.pose(trialRig.bones);
      contacts?.update();
    } else if (motion && !motion.report().done) {
      motion.update(safeDt);
      trialGroup.position.x = movementStart.x + motion.report().distance;
      contacts?.update();
    }

    for (let i = 0; i < pedestrians.length; i++) {
      const p = pedestrians[i];

      if (p.mode === 'dms' && p.phys && p.dms) {
        p.dmsTime += safeDt;
        p.group.position.set(0, 0, 0);
        p.group.rotation.set(0, 0, 0);
        p.dms.step(safeDt, groundEnv);
        p.phys.poseHumanoidRig(p.rig.bones, p.dms.interpolationAlpha);

        const pelvis = p.phys.bodies[ARTICULATED_BODY.PELVIS];
        p.x = pelvis.pos.x;
        p.z = pelvis.pos.z;

        if (isRecovered(p.dms, p.dmsTime)) {
          p.mode = 'walk';
          p.dmsTime = 0;
          p.x = Math.max(SIDEWALK_MIN_X, Math.min(SIDEWALK_MAX_X, p.x));
          p.rig.root.position.set(0, 0, 0);
          p.rig.root.quaternion.identity();
          // DMS writes world position to hips. The walking clips translate the root instead.
          p.rig.bones.hips.position.copy(asset.dims.offsets.hips);
          p.group.position.set(p.x, SIDEWALK_Y, p.z);
          p.group.rotation.set(0, p.yaw, 0);
          p.loco.step(walkSpeed, (safeDt * p.speed) / walkSpeed);
          p.group.updateMatrixWorld(true);
          groundLeg(p.rig.bones.thighL, p.rig.bones.shinL, p.rig.bones.footL, p.yaw);
          groundLeg(p.rig.bones.thighR, p.rig.bones.shinR, p.rig.bones.footR, p.yaw);
        }
        continue;
      }

      // Advance along the sidewalk lane and turn back cleanly at x = ±26.
      p.x += p.dirX * p.speed * safeDt;
      if (p.x >= SIDEWALK_MAX_X) {
        p.x = SIDEWALK_MAX_X;
        p.dirX = -1;
        p.yaw = yawForDir(-1);
      } else if (p.x <= SIDEWALK_MIN_X) {
        p.x = SIDEWALK_MIN_X;
        p.dirX = 1;
        p.yaw = yawForDir(1);
      }

      // Gently drift back toward assigned lane z after a DMS recovery.
      const dz = p.laneZ - p.z;
      if (Math.abs(dz) > 1e-3) {
        const stepZ = Math.sign(dz) * Math.min(Math.abs(dz), LANE_RETURN_SPEED * safeDt);
        p.z += stepZ;
      }

      p.group.position.set(p.x, SIDEWALK_Y, p.z);
      p.group.rotation.set(0, p.yaw, 0);
      p.loco.step(walkSpeed, (safeDt * p.speed) / walkSpeed);
      p.group.updateMatrixWorld(true);
      groundLeg(p.rig.bones.thighL, p.rig.bones.shinL, p.rig.bones.footL, p.yaw);
      groundLeg(p.rig.bones.thighR, p.rig.bones.shinR, p.rig.bones.footR, p.yaw);
    }
  };

  const closest = () => {
    let nearest = pedestrians[0];
    let bestDistSq = Infinity;
    for (let i = 0; i < pedestrians.length; i++) {
      const p = pedestrians[i];
      const dx = p.x - playerX;
      const dz = p.z - playerZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        nearest = p;
      }
    }

    return nearest;
  };
  function stopTrial() {
    fall = undefined;
    trail?.dispose();
    trail = undefined;
    contacts?.setVisible(true);
    motion?.dispose();
    motion = undefined;
    scene.remove(trialGroup);
    activeTrial = null;
  }
  function showActor() {
    stopTrial();
    if (!trialRig) {
      trialRig = buildHumanoidRig(asset.dims);
      disposeDetail = addCharacterDetail(trialRig, phone);
      trialGroup.add(trialRig.root);
      contacts = footShadows(trialGroup, trialRig);
    }
    scene.add(trialGroup);
    return trialRig;
  }
  const trial = (mode: BalanceTrialMode = 'planted', quiet = false, impulse = 25, angle = Math.PI / 2) => {
    if (disposed) return { x: 0, z: 0 };
    const actor = showActor();
    // East jetty, on the 3 cm deck boards, away from passing traffic.
    trialGroup.position.set(20, 0.03, -14);
    trialGroup.rotation.y = 0;
    keepMoving = mode === 'planted' || mode === 'step' || mode === 'recover';
    activeTrial = quiet ? createBalanceTrial(mode, 0, Math.PI / 2, 60) : createBalanceTrial(mode, impulse, angle);
    activeTrial.pose(actor.bones);
    contacts?.update();
    return { x: trialGroup.position.x, z: trialGroup.position.z };
  };
  const playTrail = () => {
    if (disposed) return;
    const actor = showActor();
    contacts?.setVisible(false);
    trail = createTrail(scene, trialGroup, actor, asset, phone);
  };
  const playFall = (assist: boolean) => {
    if (disposed) return;
    const actor = showActor();
    trialGroup.position.set(movementStart.x, 0, movementStart.z);
    trialGroup.rotation.y = Math.PI / 2;
    fall = createFallRecovery(assist);
    fall.pose(actor.bones);
    contacts?.update();
  };
  const playMovement = () => {
    if (disposed) return;
    const actor = showActor();
    trialGroup.position.set(movementStart.x, 0, movementStart.z);
    trialGroup.rotation.y = Math.PI / 2;
    motion = createMovement(actor, asset);
    contacts?.update();
  };
  const shove = () => {
    if (disposed || !pedestrians.length) return;
    stopTrial();
    const nearest = closest();
    const dx = nearest.x - playerX;
    const dz = nearest.z - playerZ;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-4) {
      shoveDir.set(dx / dist, 0.14, dz / dist).normalize();
    } else {
      shoveDir.set(Math.sin(nearest.yaw), 0.14, Math.cos(nearest.yaw)).normalize();
    }

    if (!nearest.phys || !nearest.dms) {
      nearest.phys = new ArticulatedHumanoid(BASE_SPEC);
      nearest.dms = new DmsSupervisor(nearest.phys, {
        autoGetUp: true,
        autoGrab: false,
        autoTeeter: false,
        autoFallOverWall: false,
        autoCollisionReaction: false,
        motorBlend: 1,
        fixedStep: 1 / 60,
        maxStepsPerFrame: 4,
      });
    }

    if (nearest.mode !== 'dms') {
      initVel.set(nearest.dirX * nearest.speed, 0, 0);
      nearest.phys.resetStanding(nearest.x, SIDEWALK_Y, nearest.z, nearest.yaw, initVel);
      nearest.dms.reset(nearest.yaw);
      nearest.mode = 'dms';
      nearest.dmsTime = 0;
    }

    nearest.dms.send('shot', {
      bodyIndex: ARTICULATED_BODY.CHEST,
      dir: shoveDir.clone(),
      impulse: SHOVE_IMPULSE,
      reachForWound: false,
      duration: SHOVE_DURATION,
    });
    // Sync immediate visual frame so shove reaction is visible even before the next update().
    nearest.group.position.set(0, 0, 0);
    nearest.group.rotation.set(0, 0, 0);
    nearest.phys.poseHumanoidRig(nearest.rig.bones, 1);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    stopTrial();
    disposeDetail?.();
    contacts?.dispose();
    for (let i = 0; i < pedestrians.length; i++) {
      const p = pedestrians[i];
      p.loco.dispose();
      for (const mesh of p.skin) {
        mesh.geometry.dispose();
        mesh.skeleton.dispose();
      }
      scene.remove(p.group);
    }
    pedestrians.length = 0;
    for (let i = 0; i < asset.parts.length; i++) {
      asset.parts[i].geometry.dispose();
    }
    for (let i = 0; i < createdMaterials.length; i++) {
      createdMaterials[i].dispose();
    }
    createdMaterials.length = 0;
  };

  return {
    update,
    shove,
    trial,
    playMovement,
    playTrail,
    trail: () => trail?.report() ?? null,
    playFall,
    fall: () => fall?.report() ?? null,
    movement: () => motion?.report() ?? null,
    get trialSeconds() {
      return activeTrial?.simulatedSeconds ?? 0;
    },
    stopTrial,
    report: () => activeTrial?.report() ?? null,
    dispose,
    nearest() {
      const { x, z } = closest();
      return { x, z };
    },
    get reacting() {
      return pedestrians.reduce((n, p) => n + Number(p.mode === 'dms'), activeTrial && !activeTrial.done ? 1 : 0);
    },
  };
}
