/**
 * Compiled documentation snippets — Humanoid Rig, Input Shaping, Handling Tuning & Cameras (`docs/GUIDE.md` §13.5–§13.7).
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import * as THREE from 'three/webgpu';
import {
  ActionInput,
  GameCameraRig,
} from 'fresnel-engine';
import {
  tuneSpec,
  NEUTRAL_HANDLING,
  type HandlingTuning,
  type VehicleSpec,
} from 'fresnel-engine/vehicles';
import {
  buildHumanoid,
  CharacterActor,
  haulOut,
  HumanoidFrame,
  HumanoidMove,
  HumanoidPuppet,
  HumanoidStance,
  type CharacterModel,
  type HumanoidAssetSpec,
} from 'fresnel-engine/characters';

/** §13.5 — 18-bone procedural humanoid rig & GLB-ready asset (`kit:characters`). */
export function snippetHumanoidRig(spec: HumanoidAssetSpec) {
  const asset = buildHumanoid('citizen', spec);
  return {
    partCount: asset.parts.length,
    clipCount: asset.clips.length,
  };
}

/** §13.5 — somebody climbs out of the water over a rail that heaves, hands and feet on it (`kit:characters`). */
export function snippetClimbAboard(model: CharacterModel, railObject: THREE.Object3D, waterObject: THREE.Object3D) {
  const puppet = new HumanoidPuppet(model.cloneRig()!, 1), stance = new HumanoidStance(), move = new HumanoidMove();
  const frames = { rail: new HumanoidFrame(), water: new HumanoidFrame() };
  haulOut(move, 0, puppet, { on: 'rail', water: 'water', floor: 0.45, top: 0.37, radius: 0.28, grips: { L: [0.25, 0, -0.27], R: [-0.25, 0, -0.27] } });
  model.followRig(puppet.rig);
  let t = 0;
  return (dt: number): boolean => {
    frames.rail.from(railObject);
    frames.water.from(waterObject);
    move.sample((t += dt), frames, puppet, stance);
    puppet.pose(stance, dt);
    return t < move.seconds;
  };
}

/** §13.6 — CharacterActor IK + Verlet ragdoll (`kit:characters`). */
export function snippetCharacterActor(
  scene: THREE.Scene,
  heightAt: (x: number, z: number) => number,
) {
  const actor = new CharacterActor(scene, heightAt, new THREE.Vector3(0, 0, 0));
  actor.update(1 / 60, 0, { moveX: 0, moveY: 1, cameraYaw: 0, sprint: false, jump: false });
  actor.triggerRagdoll(new THREE.Vector3(4, 2, 0));
  return actor;
}

/** §13.7 — Input steer shaping, vehicle handling tuning (`kit:vehicles`) & 1P/chase camera (`core`). */
export function snippetInputHandlingAndCamera(
  camera: THREE.PerspectiveCamera,
  heightAt: (x: number, z: number) => number,
  baseSpec: VehicleSpec,
) {
  const actions = new ActionInput({
    holds: ['boost'] as const,
    presses: ['horn'] as const,
    keyboard: {
      up: ['KeyW', 'ArrowUp'],
      down: ['KeyS', 'ArrowDown'],
      left: ['KeyA', 'ArrowLeft'],
      right: ['KeyD', 'ArrowRight'],
      bindings: [
        { codes: ['ShiftLeft'], hold: 'boost' },
        { codes: ['KeyH'], press: 'horn' },
      ],
    },
  });
  const tuning: HandlingTuning = { ...NEUTRAL_HANDLING, grip: 1.15 };
  const tunedSpec = tuneSpec(baseSpec, tuning);

  const rig = new GameCameraRig(camera, heightAt);
  rig.mode = 'firstPerson';
  rig.update(
    1 / 60,
    {
      position: new THREE.Vector3(0, 1.6, 0),
      yaw: 0,
      speed: 0,
    },
    0,
    0,
    0,
  );

  return { actions, tunedSpec, rig };
}
