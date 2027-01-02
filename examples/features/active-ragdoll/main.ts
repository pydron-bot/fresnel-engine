import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Active ragdolls (`CharacterActor`, `ActiveRagdollController`, `RagdollBudgetPool`).
 *
 * An outdoor test pad with a raised drop platform and collision pillars. Demonstrates the 17-particle
 * Velocity-Verlet solver, 18-bone humanoid posing with terminal-bone twist, NASA Neutral Body Posture,
 * soft joint limits, PD muscle drives, self-preservation bracing/head-tuck, rotational impact whip with
 * localized joint weakening, and tier-capped crowd budgets (`RagdollBudgetPool`).
 *
 * Hotkeys: 1 = Car hit, 2 = Fall from height, 3 = Shoulder shot, 4 = Blast / crowd, 5 = Stand up, 0 = Reset.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CollisionWorld, EngineLoop, TouchControls } from '../../../src/index';
import { GamePipeline, NO_DEPTH } from '../../../src/webgpu';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  CharacterActor,
  dmsGroundHeightAt,
  DMS_PRESETS,
  DmsHybridTracker,
  DmsLearnedTracker,
  DmsSupervisor,
  EnvironmentReactionController,
  applyDmsPreset,
  type AcrobaticManeuver,
  type CharacterControlInput,
  type DmsPresetId,
  RAGDOLL_ACTIVE_LIMIT,
  RAGDOLL_JOINTS,
  RagdollBudgetPool,
  buildHumanoid,
  buildHumanoidRig,
  mergeRigidParts,
  type BoxCollider3D,
  type CylinderCollider3D,
  type HumanoidAsset,
  type HumanoidRig,
  type HumanoidSlot,
  type RagdollMode,
} from '../../../src/kits/characters/index';
import { createLab, isCompactLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { FineMotorInspector, type XpbdRigOwner } from './fineMotorInspector';
import { DmsTuner } from './dmsTuner';
import { DmsStudio, type StudioMode } from './studio';

const load = startLoading('active-ragdoll', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 400);
// High enough to look over the 2.2 m fall-over wall at z = 4.3 (straight on from (0, 3.6, 8.8) it hid the DMS
// character from the chest down, and still did from the side once a stumble carried it behind the wall's line),
// slightly right of centre. Phones start closer.
if (isCompactLab()) camera.position.set(1.8, 4.3, 5.8);
else camera.position.set(2.2, 5.4, 7.8);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  onFatal: load.fail,
});
await load.step('scene');

// ---- Lightweight gradient skybox + clean studio sun & hemisphere fill (no heavy volumetric sky)
scene.background = new THREE.Color(0x9ec5e6);
scene.fog = new THREE.Fog(0xb6d3eb, 48, 185);
{
  const skyGeo = new THREE.SphereGeometry(175, 24, 16);
  const posAttr = skyGeo.getAttribute('position');
  const cols = new Float32Array(posAttr.count * 3);
  const cTop = new THREE.Color(0x4b86c8);
  const cMid = new THREE.Color(0xc8e1f5);
  const cBot = new THREE.Color(0x55606e);
  const cTmp = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const ny = THREE.MathUtils.clamp(posAttr.getY(i) / 175, -1, 1);
    if (ny >= 0) cTmp.copy(cMid).lerp(cTop, Math.pow(ny, 0.55));
    else cTmp.copy(cMid).lerp(cBot, Math.pow(-ny, 0.45));
    cols[i * 3] = cTmp.r;
    cols[i * 3 + 1] = cTmp.g;
    cols[i * 3 + 2] = cTmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const skyMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x475569, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff7e6, 2.2);
  sun.position.set(16, 28, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 80;
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 16;
  sun.shadow.camera.bottom = -16;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
}
const controls = new OrbitControls(camera, pipeline.renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1.1, 0);
controls.minDistance = 2.4;
controls.maxDistance = 26;
controls.maxPolarAngle = Math.PI * 0.49;

// ---- Test arena terrain + raised drop platform + collision pillars
const PLAT_X = -4.2;
const PLAT_Z = -2.2;
const PLAT_HALF_X = 2.0;
const PLAT_HALF_Z = 2.0;
const PLAT_H = 2.6;

function heightAt(x: number, z: number): number {
  if (Math.abs(x - PLAT_X) <= PLAT_HALF_X && Math.abs(z - PLAT_Z) <= PLAT_HALF_Z) {
    return PLAT_H;
  }
  return 0;
}

const groundMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b4048, roughness: 0.88 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Subtle grid lines on the test pad — kept out of the depth/normals pre-pass (`NO_DEPTH`) because
// LineSegments carry no vertex normals and would otherwise cause black GTAO/shadow speckles along the grid.
const grid = new THREE.GridHelper(32, 32, 0x64748b, 0x475569);
grid.position.y = 0.01;
grid.layers.set(NO_DEPTH);
scene.add(grid);

// Drop platform
const platMat = new THREE.MeshStandardNodeMaterial({ color: 0x64748b, roughness: 0.78 });
const platform = new THREE.Mesh(new THREE.BoxGeometry(PLAT_HALF_X * 2, PLAT_H, PLAT_HALF_Z * 2), platMat);
platform.position.set(PLAT_X, PLAT_H * 0.5, PLAT_Z);
platform.castShadow = true;
platform.receiveShadow = true;
scene.add(platform);

// Collision pillars for wall-impact testing. Crowd actors use `collisionWorld`; the hero walks the
// whole arena, so `heroCollisionWorld` also holds the platform / staircase blockers (see `syncHeroBlockers`).
const collisionWorld = new CollisionWorld();
const heroCollisionWorld = new CollisionWorld();
const pillarMat = new THREE.MeshStandardNodeMaterial({ color: 0xd97706, roughness: 0.55 });
const PILLARS: [number, number, number][] = [
  [3.8, -1.6, 0.55],
  [3.8, 2.2, 0.55],
  [-3.8, 3.0, 0.55],
];
const xpbdCylinders: CylinderCollider3D[] = [];
PILLARS.forEach(([px, pz, pr], i) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr, 2.6, 18), pillarMat);
  m.position.set(px, 1.3, pz);
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);
  collisionWorld.addCircle(`pillar-${i}`, px, pz, pr);
  heroCollisionWorld.addCircle(`pillar-${i}`, px, pz, pr);
  xpbdCylinders.push({ x: px, z: pz, radius: pr, minY: 0, maxY: 2.6 });
});

// 8-step 3D staircase for Phase 0 XPBD articulated rigid-body tumble testing
const STAIR_X = 0.0;
const STAIR_Z0 = -4.2;
const xpbdBoxes: BoxCollider3D[] = [
  { cx: PLAT_X, cy: PLAT_H * 0.5, cz: PLAT_Z, hx: PLAT_HALF_X, hy: PLAT_H * 0.5, hz: PLAT_HALF_Z },
];
const stairMat = new THREE.MeshStandardNodeMaterial({ color: 0x788292, roughness: 0.76 });
const STAIR_STEPS = 8;
for (let i = 0; i < STAIR_STEPS; i++) {
  const stepH = (STAIR_STEPS - i) * 0.22;
  const cz = STAIR_Z0 + i * 0.34;
  const box: BoxCollider3D = { cx: STAIR_X, cy: stepH * 0.5, cz, hx: 1.4, hy: stepH * 0.5, hz: 0.17, friction: 0.22 };
  xpbdBoxes.push(box);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(box.hx * 2, box.hy * 2, box.hz * 2), stairMat);
  mesh.position.set(box.cx, box.cy, box.cz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
}
const VAULT_BOX: BoxCollider3D = { cx: 1.8, cy: 0.46, cz: 1.4, hx: 0.75, hy: 0.46, hz: 0.14, friction: 0.65 };
xpbdBoxes.push(VAULT_BOX);
const vaultMesh = new THREE.Mesh(
  new THREE.BoxGeometry(VAULT_BOX.hx * 2, VAULT_BOX.hy * 2, VAULT_BOX.hz * 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x0ea5e9, roughness: 0.55 }),
);
vaultMesh.position.set(VAULT_BOX.cx, VAULT_BOX.cy, VAULT_BOX.cz);
vaultMesh.castShadow = true;
vaultMesh.receiveShadow = true;
scene.add(vaultMesh);

// Water surface for the `underwater` DMS preset (hidden otherwise).
const waterMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(14, 14),
  new THREE.MeshStandardNodeMaterial({ color: 0x2f7fb8, roughness: 0.15, transparent: true, opacity: 0.45, depthWrite: false }),
);
waterMesh.rotation.x = -Math.PI / 2;
waterMesh.visible = false;
scene.add(waterMesh);

// Prewarmed visual props for DMS presets (`pointGun`, `backpack`, `handcuffed`, `carried`, look/point targets).
// Added before `pipeline.prewarm({ includeHidden: true })` so toggling them triggers zero mid-game shader compiles.
const presetPropMatDark = new THREE.MeshStandardNodeMaterial({ color: 0x2a2f3a, roughness: 0.42, metalness: 0.55 });
const presetPropMatPack = new THREE.MeshStandardNodeMaterial({ color: 0x4b5c43, roughness: 0.82 });
const presetPropMatCuff = new THREE.MeshStandardNodeMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
const presetPropMatTarget = new THREE.MeshStandardNodeMaterial({
  color: 0xf59e0b,
  emissive: 0xd97706,
  emissiveIntensity: 0.65,
  roughness: 0.35,
});
const presetPropMatCarry = new THREE.MeshStandardNodeMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 0.5,
  roughness: 0.3,
  transparent: true,
  opacity: 0.7,
});

function makePistolProp(): THREE.Group {
  const g = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.045, 0.20), presetPropMatDark);
  barrel.position.set(0, 0.02, 0.08);
  barrel.castShadow = true;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.10, 0.042), presetPropMatDark);
  grip.position.set(0, -0.04, 0);
  grip.rotation.x = 0.2;
  grip.castShadow = true;
  g.add(barrel, grip);
  g.visible = false;
  scene.add(g);
  return g;
}

const propGunR = makePistolProp();
const propGunL = makePistolProp();
const propBackpack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.16), presetPropMatPack);
propBackpack.castShadow = true;
propBackpack.visible = false;
scene.add(propBackpack);

const propCuffs = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 8), presetPropMatCuff);
propCuffs.visible = false;
scene.add(propCuffs);

const propTargetMarker = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), presetPropMatTarget);
propTargetMarker.visible = false;
scene.add(propTargetMarker);

const propCarryRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.02, 8, 24), presetPropMatCarry);
propCarryRing.rotation.x = Math.PI / 2;
propCarryRing.visible = false;
scene.add(propCarryRing);

// R6 Anticipation showcase prop: incoming bumper/projectile mesh (prewarmed upfront for zero mid-game compiles)
const propThreat = new THREE.Mesh(
  new THREE.BoxGeometry(0.75, 0.48, 0.9),
  new THREE.MeshStandardNodeMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.25 }),
);
propThreat.castShadow = true;
propThreat.receiveShadow = true;
propThreat.visible = false;
scene.add(propThreat);

interface ActiveThreatDemo {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  impacted: boolean;
  elapsed: number;
}
const threatDemo: ActiveThreatDemo = {
  active: false,
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  impacted: false,
  elapsed: 0,
};

let activePresetPropMode: DmsPresetId | null = null;
const _propV1 = new THREE.Vector3();
const _propV2 = new THREE.Vector3();
const _propUp = new THREE.Vector3(0, 1, 0);

function hidePresetProps(): void {
  activePresetPropMode = null;
  propGunR.visible = false;
  propGunL.visible = false;
  propBackpack.visible = false;
  propCuffs.visible = false;
  propTargetMarker.visible = false;
  propCarryRing.visible = false;
  propThreat.visible = false;
  threatDemo.active = false;
}

function updatePresetProps(): void {
  if (!xpbdActive || !activePresetPropMode) {
    if (propGunR.visible || propGunL.visible || propBackpack.visible || propCuffs.visible || propTargetMarker.visible || propCarryRing.visible) {
      hidePresetProps();
    }
    return;
  }
  const mode = activePresetPropMode;
  if (mode === 'backpack') {
    const chest = xpbdSim.bodies[ARTICULATED_BODY.CHEST];
    propBackpack.position.set(0, 0.05, -0.2).applyQuaternion(chest.quat).add(chest.pos);
    propBackpack.quaternion.copy(chest.quat);
    propBackpack.visible = true;
  } else if (mode === 'pointGun' || mode === 'pointGunDual') {
    const handY = -xpbdSim.dims.lowerArm * 0.55;
    const armR = xpbdSim.bodies[ARTICULATED_BODY.LOWER_ARM_R];
    propGunR.position.set(0, handY, 0).applyQuaternion(armR.quat).add(armR.pos);
    propGunR.quaternion.copy(armR.quat);
    propGunR.visible = true;
    if (mode === 'pointGunDual') {
      const armL = xpbdSim.bodies[ARTICULATED_BODY.LOWER_ARM_L];
      propGunL.position.set(0, handY, 0).applyQuaternion(armL.quat).add(armL.pos);
      propGunL.quaternion.copy(armL.quat);
      propGunL.visible = true;
    }
  } else if (mode === 'handcuffed') {
    const handY = -xpbdSim.dims.lowerArm * 0.55;
    const armL = xpbdSim.bodies[ARTICULATED_BODY.LOWER_ARM_L];
    const armR = xpbdSim.bodies[ARTICULATED_BODY.LOWER_ARM_R];
    _propV1.set(0, handY, 0).applyQuaternion(armL.quat).add(armL.pos);
    _propV2.set(0, handY, 0).applyQuaternion(armR.quat).add(armR.pos);
    const dist = _propV1.distanceTo(_propV2);
    if (dist > 1e-3) {
      propCuffs.position.copy(_propV1).addScaledVector(_propV2.sub(_propV1), 0.5);
      propCuffs.scale.set(1, dist, 1);
      propCuffs.quaternion.setFromUnitVectors(_propUp, _propV2.normalize());
      propCuffs.visible = true;
    }
  } else if (mode === 'carried') {
    const pin = xpbdSim.pins[6];
    if (pin.active) {
      propCarryRing.position.copy(pin.worldTarget);
      propCarryRing.visible = true;
    } else {
      propCarryRing.visible = false;
    }
  }
}

// Low hurdle block (~0.56 m) for automatic low-obstacle hopping while walking
const HURDLE_BOX: BoxCollider3D = { cx: -1.8, cy: 0.28, cz: 1.8, hx: 0.85, hy: 0.28, hz: 0.16, friction: 0.65 };
xpbdBoxes.push(HURDLE_BOX);
const hurdleMesh = new THREE.Mesh(
  new THREE.BoxGeometry(HURDLE_BOX.hx * 2, HURDLE_BOX.hy * 2, HURDLE_BOX.hz * 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x10b981, roughness: 0.58 }),
);
hurdleMesh.position.set(HURDLE_BOX.cx, HURDLE_BOX.cy, HURDLE_BOX.cz);
hurdleMesh.castShadow = true;
hurdleMesh.receiveShadow = true;
scene.add(hurdleMesh);

// Solid test wall (2.2 m tall) for wall hand-brace reaction testing
const WALL_BOX: BoxCollider3D = { cx: -0.2, cy: 1.1, cz: 4.3, hx: 1.8, hy: 1.1, hz: 0.18, friction: 0.75 };
xpbdBoxes.push(WALL_BOX);
collisionWorld.addBoxCenter('test-wall', WALL_BOX.cx, WALL_BOX.cz, WALL_BOX.hx * 2, WALL_BOX.hz * 2);
heroCollisionWorld.addBoxCenter('test-wall', WALL_BOX.cx, WALL_BOX.cz, WALL_BOX.hx * 2, WALL_BOX.hz * 2);
const wallMesh = new THREE.Mesh(
  new THREE.BoxGeometry(WALL_BOX.hx * 2, WALL_BOX.hy * 2, WALL_BOX.hz * 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x94a3b8, roughness: 0.72 }),
);
wallMesh.position.set(WALL_BOX.cx, WALL_BOX.cy, WALL_BOX.cz);
wallMesh.castShadow = true;
wallMesh.receiveShadow = true;
scene.add(wallMesh);

const xpbdEnv = { heightAt, boxes: xpbdBoxes, cylinders: xpbdCylinders };

// ---- Hero blockers: the 2.6 m platform and the staircase are solid from the ground, but the hero must
// still stand on the roof (after "Fall from height") and climb the stairs from the front. `CollisionWorld`
// is 2D, so each blocker is in the hero's world only while the hero is outside the region it guards.
const STAIR_HALF_X = 1.4;
const STAIR_BACK_Z = STAIR_Z0 - 0.17;
const STAIR_FRONT_Z = STAIR_Z0 + (STAIR_STEPS - 1) * 0.34 + 0.17;
/** Room in front of the bottom step where the hero lines up to climb (more than its 0.45 m collision radius). */
const STAIR_APRON = 0.6;
const platformBlocker = heroCollisionWorld.addBox(
  'platform', PLAT_X - PLAT_HALF_X, PLAT_Z - PLAT_HALF_Z, PLAT_X + PLAT_HALF_X, PLAT_Z + PLAT_HALF_Z,
);
const stairBlocker = heroCollisionWorld.addBox(
  'stairs', STAIR_X - STAIR_HALF_X, STAIR_BACK_Z, STAIR_X + STAIR_HALF_X, STAIR_FRONT_Z,
);
let platformBlocking = true;
let stairBlocking = true;

/**
 * Platform: solid unless the hero is over its roof (dropped onto it). Stairs: solid on the sides and
 * back unless the hero is on them or on the front apron, so the front approach climbs normally.
 */
function syncHeroBlockers(x: number, z: number): void {
  const onRoof = Math.abs(x - PLAT_X) <= PLAT_HALF_X + 0.05 && Math.abs(z - PLAT_Z) <= PLAT_HALF_Z + 0.05;
  if (onRoof === platformBlocking) {
    platformBlocking = !onRoof;
    if (platformBlocking) heroCollisionWorld.readd(platformBlocker);
    else heroCollisionWorld.remove(platformBlocker.id);
  }
  const onStairs =
    Math.abs(x - STAIR_X) <= STAIR_HALF_X + 0.05 && z >= STAIR_BACK_Z - 0.05 && z <= STAIR_FRONT_Z + STAIR_APRON;
  if (onStairs === stairBlocking) {
    stairBlocking = !onStairs;
    if (stairBlocking) heroCollisionWorld.readd(stairBlocker);
    else heroCollisionWorld.remove(stairBlocker.id);
  }
}

// ---- Build an in-memory 18-bone procedural humanoid template (zero network fetch)
const HERO_PALETTE: Record<HumanoidSlot, readonly [number, number, number]> = {
  skin: [232, 186, 152],
  hair: [44, 34, 28],
  shirt: [48, 122, 212],
  pants: [38, 46, 62],
  shoes: [228, 232, 238],
  badge: [235, 190, 56],
  accent: [220, 68, 55],
  lens: [24, 30, 42],
};
const CROWD_SHIRTS: readonly (readonly [number, number, number])[] = [
  [208, 72, 62],
  [54, 158, 114],
  [186, 118, 46],
  [124, 82, 188],
  [64, 148, 178],
];

const baseHumanoid: HumanoidAsset = buildHumanoid('ragdoll_demo', {
  palette: HERO_PALETTE,
  hair: 'default',
});

// Share materials across all actors so prewarm compiles only one shader set per slot.
const sharedSlotMats = new Map<string, THREE.MeshStandardNodeMaterial>();
function slotMaterial(slot: HumanoidSlot, shirtRgb: readonly [number, number, number]): THREE.MeshStandardNodeMaterial {
  const rgb = slot === 'shirt' ? shirtRgb : HERO_PALETTE[slot];
  const key = slot === 'shirt' ? `shirt_${rgb.join('_')}` : slot;
  let mat = sharedSlotMats.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardNodeMaterial({
      name: key,
      color: new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255),
      roughness: slot === 'shoes' ? 0.55 : 0.78,
    });
    sharedSlotMats.set(key, mat);
  }
  return mat;
}

function instantiateSkinnedHumanoid(shirtRgb: readonly [number, number, number]): {
  root: THREE.Object3D;
  rig: HumanoidRig;
  clips: THREE.AnimationClip[];
} {
  const rig = buildHumanoidRig(baseHumanoid.dims);
  for (const part of baseHumanoid.parts) {
    if (part.lod !== 0 || part.variant !== undefined) continue;
    const mesh = new THREE.Mesh(part.geometry, slotMaterial(part.slot, shirtRgb));
    mesh.name = part.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    rig.bones[part.bone].add(mesh);
  }
  mergeRigidParts(rig.root);
  // Wrap the skeleton's `root` bone in a container Group (matching GLTFLoader scenes) so
  // AnimationMixer tracks on `root.position` / `root.quaternion` never overwrite `skinnedRoot`'s world transform!
  const wrapper = new THREE.Group();
  wrapper.name = 'humanoid_wrapper';
  wrapper.add(rig.root);
  return { root: wrapper, rig, clips: baseHumanoid.clips };
}

// Phase 0/1/2 XPBD 15-body articulated rigid-body + Composable DmsSupervisor (amber shirt)
const xpbdSim = new ArticulatedHumanoid();
const xpbdDms = new DmsSupervisor(xpbdSim);
const xpbdVisual = instantiateSkinnedHumanoid([235, 168, 38]);
scene.add(xpbdVisual.root);
let xpbdActive = false;
let xpbdDmsEnabled = false;
let xpbdHybridEnabled = false;
let xpbdLearnedEnabled = false;
let xpbdPushFrames = 0;
const xpbdPushImpulse = new THREE.Vector3();
xpbdVisual.root.visible = false;
const xpbdSensors = xpbdSim.computeSensors();

// Phase 3: hidden animation-driver rig + Feedback Error Learning hybrid tracker
const hybridAnimRig = buildHumanoidRig(baseHumanoid.dims);
const hybridWalkClip = baseHumanoid.clips.find((c) => c.name === 'Walk') ?? baseHumanoid.clips[0];
const hybridMixer = new THREE.AnimationMixer(hybridAnimRig.root);
hybridMixer.clipAction(hybridWalkClip).play();
const hybridWalkDuration = Math.max(0.1, hybridWalkClip.duration);
let hybridPhase = 0;
const hybridTracker = new DmsHybridTracker({ mode: 'partialUpper', enableFel: true });

// Phase 4: lightweight distilled MLP + latent manifold acrobatic tracker (~5.6 KB weights)
const learnedTracker = new DmsLearnedTracker();

// ---- Actors: 1 hero + up to 10 pooled crowd dummies, all built upfront for zero mid-game compiles
const MAX_CROWD = 10;
const budget = new RagdollBudgetPool(pipeline.tier);

interface DemoActor {
  /** Stable id for the inspector ('hero', 'crowd-1'…); never derived from the visible-list position. */
  id: string;
  actor: CharacterActor;
  skinned: { root: THREE.Object3D; rig: HumanoidRig; clips: THREE.AnimationClip[] };
  home: THREE.Vector3;
  yaw: number;
  isHero: boolean;
}

const actors: DemoActor[] = [];
/** Built after the lab panel (it docks into the lab bar) and before prewarm (its gizmos must compile up front). */
let inspector: FineMotorInspector | null = null;
let studio: DmsStudio | null = null;
/** The user panned the view (two-finger drag / right-drag): stop following until a scenario starts or Recentre. */
let followPaused = false;
let userCamActive = false;
let heroMovedAt = -1e9;
const envReactions = new EnvironmentReactionController();
let envReactionsEnabled = true;

function createDemoActor(id: string, home: THREE.Vector3, yaw: number, isHero: boolean, shirtIdx: number): DemoActor {
  let actorRef: CharacterActor | null = null;
  // Hero: step-up boxes (stairs) count as ground. The reach is measured from the hero's feet, not its
  // ragdolled pelvis, so ragdoll particles can't snap up onto the hurdle / vault box.
  const actorHeightAt = isHero
    ? (x: number, z: number) =>
        envReactionsEnabled && actorRef ? envReactions.walkableHeightAt(x, z, actorRef, xpbdEnv) : heightAt(x, z)
    : heightAt;
  const actor = new CharacterActor(scene, actorHeightAt);
  actorRef = actor;
  actor.position.copy(home);
  actor.yaw = yaw;
  actor.resetInterpolation();
  const shirt = isHero ? HERO_PALETTE.shirt : CROWD_SHIRTS[shirtIdx % CROWD_SHIRTS.length];
  const skinned = instantiateSkinnedHumanoid(shirt);
  actor.attachSkinnedModel(skinned.root, skinned.clips);
  return { id, actor, skinned, home, yaw, isHero };
}

const hero = createDemoActor('hero', new THREE.Vector3(0, 0, 0), 0, true, 0);
actors.push(hero);

for (let i = 0; i < MAX_CROWD; i++) {
  const angle = (i / MAX_CROWD) * Math.PI * 2 + 0.35;
  const dist = 2.6 + (i % 2) * 1.1;
  const hx = Math.cos(angle) * dist;
  const hz = Math.sin(angle) * dist;
  const d = createDemoActor(`crowd-${i + 1}`, new THREE.Vector3(hx, 0, hz), angle + Math.PI, false, i);
  actors.push(d);
}

// ---- Control state
let preferredMode: RagdollMode = 'active';
let bodyVisual: 'humanoid' | 'mannequin' = 'humanoid';
let crowdCount = 2;
let timeScale = 1.0;

function visibleActors(): DemoActor[] {
  return actors.slice(0, 1 + crowdCount);
}

function syncActorVisibility(): void {
  for (let i = 0; i < actors.length; i++) {
    const show = i <= crowdCount;
    const d = actors[i];
    d.actor.group.visible = show;
    if (!show) {
      budget.release(d.actor);
      if (d.actor.ragdoll) d.actor.standUp();
    }
  }
}

function syncBodyVisual(): void {
  for (const d of actors) {
    if (bodyVisual === 'humanoid') {
      d.actor.attachSkinnedModel(d.skinned.root, d.skinned.clips);
    } else {
      d.actor.attachSkinnedModel(null);
    }
  }
}

function applyConfigToAll(): void {
  xpbdSim.config.motorScale = Number(lab.get('muscleStrength'));
  xpbdSim.config.selfCollision = Boolean(lab.get('selfCol'));
  for (const d of actors) {
    const currentMode = d.actor.activeRagdoll.config.mode;
    const keepSimple = !d.isHero && currentMode === 'simple' && d.actor.ragdoll;
    d.actor.configureRagdoll({
      mode: keepSimple ? 'simple' : preferredMode,
      muscleStrength: Number(lab.get('muscleStrength')),
      neutralPostureStrength: Number(lab.get('nbpStrength')),
      softLimitStiffness: Number(lab.get('softStiff')),
      selfPreservation: Boolean(lab.get('selfPres')),
      impactWeakening: Boolean(lab.get('impactWeak')),
      selfCollision: Boolean(lab.get('selfCol')),
    });
  }
  // Inspector edits are more specific than the main panel: keep them.
  inspector?.reapplyOverrides();
}

function collisionFor(d: DemoActor): CollisionWorld {
  if (!d.isHero) return collisionWorld;
  syncHeroBlockers(d.actor.position.x, d.actor.position.z);
  return heroCollisionWorld;
}

interface ResetActorOptions {
  /** Feet height to place the actor at (default: the ground under `pos`). */
  y?: number;
  /**
   * Skip the settling update that snaps the actor onto the ground (for spawning it in mid-air, e.g.
   * "Fall from height" dropping from 4.5 m rather than from the 2.6 m roof it would otherwise snap to).
   */
  skipGroundSnap?: boolean;
}

function resetActor(d: DemoActor, pos = d.home, opts: ResetActorOptions = {}): void {
  budget.release(d.actor);
  d.actor.position.set(pos.x, opts.y ?? heightAt(pos.x, pos.z), pos.z);
  d.actor.yaw = d.yaw;
  d.actor.resetPose();
  d.actor.resetInterpolation();
  if (!opts.skipGroundSnap) d.actor.update(0.016, 0, null, collisionFor(d));
}

/** Deactivate the XPBD dummy and clear its active mode flags (shared across walk dismissal, Verlet scenarios & reset). */
function deactivateXpbd(): void {
  xpbdActive = false;
  xpbdDmsEnabled = false;
  xpbdHybridEnabled = false;
  if (xpbdLearnedEnabled) learnedTracker.stop(xpbdSim);
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdVisual.root.visible = false;
  waterMesh.visible = false;
  hidePresetProps();
  if (!studio?.active) hero.actor.group.visible = true;
}

/** Put the XPBD dummy away and clear hero reaction state before a Verlet-only quick scenario. */
function enterVerletScenario(): void {
  scenarioStarted();
  deactivateXpbd();
  envReactions.reset();
}

/** A sandbox scenario starts: back to the sandbox if a studio mode was on, and the camera follows again. */
function scenarioStarted(): void {
  if (studio?.active) studio.setMode('sandbox');
  inspector?.onScenarioStart();
  followPaused = false;
}

function resetAll(): void {
  followPaused = false;
  budget.clear();
  for (const d of actors) resetActor(d);
  inspector?.resetAll();
  for (const d of actors) d.actor.activeRagdoll.resetTuning();
  applyConfigToAll();
  xpbdActive = false;
  xpbdDmsEnabled = false;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  learnedTracker.stop(xpbdSim);
  envReactions.reset();
  xpbdPushFrames = 0;
  // Water, restraints, weapons, health… set by presets must not leak into the next scenario.
  xpbdDms.resetCharacterState();
  xpbdDms.stopAll();
  xpbdSim.clearAllPins();
  xpbdVisual.root.visible = false;
  waterMesh.visible = false;
  hidePresetProps();
  controls.target.set(0, 1.1, 0);
}

function triggerXpbdStairs(): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = false;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdSim.clearAllPins();
  xpbdVisual.root.visible = true;
  waterMesh.visible = false;
  hidePresetProps();
  const topY = STAIR_STEPS * 0.22 + 0.08;
  xpbdSim.resetStanding(STAIR_X, topY, STAIR_Z0 + 0.04, 0);
  const strength = THREE.MathUtils.clamp(Number(lab.get('muscleStrength')) * 0.12, 0, 0.25);
  xpbdSim.setAllMotorStrength(strength, 0.18);
  // Realistic forward stumble + slight twist so the body tumbles all 8 steps onto the bottom floor
  xpbdSim.applyImpulseAtBody(
    ARTICULATED_BODY.CHEST,
    new THREE.Vector3(14, -10, 150),
    xpbdSim.bodies[ARTICULATED_BODY.CHEST].pos.clone().add(new THREE.Vector3(0.12, 0.10, 0)),
  );
  xpbdSim.applyImpulseAtBody(
    ARTICULATED_BODY.PELVIS,
    new THREE.Vector3(-4, 16, 68),
  );
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

function triggerXpbdShove(heavy = false): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = true;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdVisual.root.visible = true;
  xpbdSim.resetStanding(0, 0, 0.4, 0);
  xpbdDms.resetCharacterState();
  waterMesh.visible = false;
  hidePresetProps();
  xpbdDms.reset(0);
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
  xpbdPushFrames = heavy ? 14 : 12;
  if (heavy) xpbdPushImpulse.set(140 / 60, 0, 420 / 60);
  else xpbdPushImpulse.set(110 / 60, 0, 210 / 60);
}

function triggerDmsShot(): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = true;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdVisual.root.visible = true;
  xpbdSim.resetStanding(0, 0, 0.4, 0);
  xpbdDms.resetCharacterState();
  waterMesh.visible = false;
  hidePresetProps();
  xpbdDms.reset(0);
  xpbdDms.condition.applyDamage('leftArm', 0.7);
  xpbdDms.send('shot', {
    bodyIndex: ARTICULATED_BODY.UPPER_ARM_L,
    dir: new THREE.Vector3(-0.55, 0.06, -0.82),
    impulse: 32,
    reachForWound: true,
    duration: 1.5,
  });
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

/** R6 Anticipation showcase: launch a visible incoming bumper from the front (seen → brace + arm guard) or behind (unseen → blindsided). */
function triggerDmsThreat(seen: boolean): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = true;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdVisual.root.visible = true;
  xpbdSim.resetStanding(0, 0, 0.4, 0);
  xpbdDms.resetCharacterState();
  waterMesh.visible = false;
  hidePresetProps();
  xpbdDms.reset(0);
  const startZ = seen ? 6.9 : -6.1;
  const vz = seen ? -6.5 : 6.5;
  threatDemo.active = true;
  threatDemo.impacted = false;
  threatDemo.elapsed = 0;
  threatDemo.pos.set(0, 1.0, startZ);
  threatDemo.vel.set(0, 0, vz);
  propThreat.position.copy(threatDemo.pos);
  propThreat.visible = true;
  xpbdDms.send('threat', {
    id: 'demo-bumper',
    pos: threatDemo.pos.clone(),
    vel: threatDemo.vel.clone(),
    kind: 'vehicle',
    radius: 0.45,
  });
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

/** R5 Persistent damage showcase: injure the left leg so its torque capacity drops and follow with a light push. */
function triggerDmsLegInjury(): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = true;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdVisual.root.visible = true;
  xpbdSim.resetStanding(0, 0, 0.4, 0);
  xpbdDms.resetCharacterState();
  waterMesh.visible = false;
  hidePresetProps();
  xpbdDms.reset(0);
  xpbdDms.condition.applyDamage('leftLeg', 0.85);
  xpbdDms.send('shot', {
    bodyIndex: ARTICULATED_BODY.THIGH_L,
    dir: new THREE.Vector3(0.25, 0.04, -0.96),
    impulse: 24,
    reachForWound: true,
    duration: 1.4,
  });
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

function triggerDmsStatus(kind: 'electrocute' | 'onFire'): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = true;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdVisual.root.visible = true;
  xpbdSim.resetStanding(0, 0, 0.4, 0);
  xpbdDms.resetCharacterState();
  waterMesh.visible = false;
  hidePresetProps();
  xpbdDms.reset(0);
  xpbdDms.send(kind, { duration: kind === 'electrocute' ? 1.6 : 2.6, intensity: 1.0 });
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

function triggerDmsGrab(): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = true;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdVisual.root.visible = true;
  // Place beside the 2.6 m platform's +X edge so hands reach up and latch on
  const edgeX = PLAT_X + PLAT_HALF_X;
  xpbdSim.resetStanding(edgeX + 0.35, PLAT_H - 1.35, PLAT_Z, -Math.PI / 2);
  xpbdDms.resetCharacterState();
  waterMesh.visible = false;
  hidePresetProps();
  xpbdDms.reset(-Math.PI / 2);
  xpbdDms.send('grab', { targetPoint: new THREE.Vector3(edgeX, PLAT_H, PLAT_Z), maxForce: 950, duration: 2.2 }, xpbdEnv);
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

function triggerHybridWalk(withFlinch = true): void {
  scenarioStarted();
  const alreadyHybrid = xpbdActive && xpbdHybridEnabled;
  xpbdActive = true;
  xpbdDmsEnabled = false;
  xpbdHybridEnabled = true;
  xpbdLearnedEnabled = false;
  xpbdPushFrames = 0;
  xpbdSim.clearAllPins();
  xpbdVisual.root.visible = true;
  waterMesh.visible = false;
  hidePresetProps();
  if (!alreadyHybrid) {
    xpbdSim.resetStanding(0, 0, 0, 0);
    hybridTracker.fel.reset();
    hybridPhase = 0;
    hybridMixer.update(0.01);
    hybridAnimRig.root.updateMatrixWorld(true);
    hybridTracker.step(xpbdSim, 1 / 60, hybridPhase, hybridAnimRig.bones, xpbdEnv);
  }
  if (withFlinch) {
    hybridTracker.triggerUpperBodyFlinch(xpbdSim, new THREE.Vector3(-0.35, 0.08, -0.92), 24);
  }
  hybridTracker.poseBlendedHumanoidRig(xpbdSim, hybridAnimRig.bones, xpbdVisual.rig.bones, 1.0);
}

function triggerLearnedManeuver(maneuver: AcrobaticManeuver): void {
  scenarioStarted();
  xpbdActive = true;
  xpbdDmsEnabled = false;
  xpbdHybridEnabled = false;
  xpbdLearnedEnabled = true;
  xpbdPushFrames = 0;
  // The learned policy hands off to the DMS supervisor on landing: start it from clean character state.
  xpbdDms.resetCharacterState();
  xpbdDms.stopAll();
  xpbdSim.clearAllPins();
  xpbdVisual.root.visible = true;
  waterMesh.visible = false;
  hidePresetProps();
  learnedTracker.style.athleticism = Number(lab.get('styleAth'));
  learnedTracker.style.tuck = Number(lab.get('styleTuck'));
  if (maneuver === 'vault') {
    xpbdSim.resetStanding(VAULT_BOX.cx, 0, VAULT_BOX.cz - 0.72, 0);
    learnedTracker.start(xpbdSim, 'vault', 0, new THREE.Vector3(VAULT_BOX.cx - 0.18, VAULT_BOX.cy + VAULT_BOX.hy, VAULT_BOX.cz));
  } else {
    xpbdSim.resetStanding(0, 0, -0.4, 0);
    learnedTracker.start(xpbdSim, maneuver, 0);
  }
  xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
}

function acquireFor(d: DemoActor): void {
  budget.acquire(d.actor, d.actor.activeRagdoll, d.isHero ? 100 : 0, preferredMode);
}

function triggerCarHit(): void {
  enterVerletScenario();
  resetActor(hero, new THREE.Vector3(-0.8, 0, 0));
  acquireFor(hero);
  hero.actor.applyImpulseAtJoint(RAGDOLL_JOINTS.PELVIS, new THREE.Vector3(1.0, 0.34, 0.12), 11.5);
}

function triggerFall(): void {
  enterVerletScenario();
  // 4.5 m up, over the platform's roof: keep it there (no ground snap) so it really falls 1.9 m first.
  resetActor(hero, new THREE.Vector3(PLAT_X + 1.4, PLAT_H + 1.9, PLAT_Z + 0.6), { y: PLAT_H + 1.9, skipGroundSnap: true });
  acquireFor(hero);
  hero.actor.triggerRagdoll(new THREE.Vector3(0.55, 0.12, 0.35), 4.2);
}

function triggerShoulderShot(): void {
  enterVerletScenario();
  resetActor(hero, new THREE.Vector3(0, 0, 0));
  acquireFor(hero);
  hero.actor.applyImpulseAtJoint(RAGDOLL_JOINTS.R_SH, new THREE.Vector3(-0.75, 0.12, -0.65), 11.0);
}

function triggerBlast(): void {
  resetAll();
  const center = new THREE.Vector3(0, 0.2, 0.8);
  for (const d of visibleActors()) {
    acquireFor(d);
    const dir = d.actor.position.clone().sub(center);
    if (dir.lengthSq() < 0.04) dir.set(0.15, 0.8, -0.9);
    else {
      dir.normalize();
      dir.y = 0.68;
    }
    d.actor.triggerRagdoll(dir, d.isHero ? 10.5 : 8.5 + Math.random() * 3.5);
  }
}

function triggerStandUp(): void {
  for (const d of visibleActors()) {
    if (d.actor.ragdoll) {
      d.actor.standUp();
      budget.release(d.actor);
    }
  }
}

// ---- Manual hero control: keyboard (WASD / Arrows / Shift / Space) + mouse orbit + TouchControls
let manualControl = true;
let selectedPreset: DmsPresetId = 'shot';
const keysDown = new Set<string>();
let jumpQueued = false;
const heroCtrl: CharacterControlInput = {
  moveX: 0,
  moveY: 0,
  sprint: false,
  jump: false,
  cameraYaw: 0,
};

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  keysDown.add(e.code);
  // Browser / OS shortcuts (Ctrl+R, Cmd+P, Alt+…) are not lab hotkeys. `KeyP` (trigger preset) is the
  // `runPreset` button's hotkey in `createLab`; handling it here too fired the preset twice.
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space') jumpQueued = true;
  if (e.code === 'KeyR' && hero.actor.ragdoll) triggerStandUp();
});
window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
});
window.addEventListener('blur', () => {
  keysDown.clear();
});

const touch = new TouchControls(
  [
    { id: 'sprint', label: 'SPRINT', hold: true },
    { id: 'jump', label: 'JUMP', hold: false, accent: true, onPress: () => { jumpQueued = true; } },
    { id: 'preset', label: 'PRESET', hold: false, onPress: () => triggerSelectedPreset() },
    { id: 'reset', label: 'RESET', hold: false, danger: true, onPress: () => resetAll() },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 14 },
);
{
  // Keep touch controls above the lab chrome and shift the stick clear of the 330px side panel when open.
  const touchStyle = document.createElement('style');
  touchStyle.textContent = `
    .fe-touch-root { z-index: 25 !important; }
    @media (min-width: 721px) {
      body:has(.lab-panel:not(.collapsed)) .fe-touch-root .fe-stick-base {
        left: 356px;
        transition: left 0.16s ease;
      }
    }
  `;
  document.head.appendChild(touchStyle);
}

function triggerSelectedPreset(id: DmsPresetId = selectedPreset): void {
  scenarioStarted();
  const presetOrigin = new THREE.Vector3(
    hero.actor.position.x,
    dmsGroundHeightAt(xpbdEnv, hero.actor.position.x, hero.actor.position.z, hero.actor.position.y + 0.45),
    hero.actor.position.z,
  );
  const res = applyDmsPreset(id, {
    rig: xpbdSim,
    dms: xpbdDms,
    env: xpbdEnv,
    hybrid: hybridTracker,
    learned: learnedTracker,
    // Ground under the hero, stair steps included (not inside them at y = 0); boxes well above its feet don't count.
    origin: presetOrigin,
    yaw: hero.actor.yaw,
    stairTop: new THREE.Vector3(STAIR_X, STAIR_STEPS * 0.22 + 0.08, STAIR_Z0 + 0.04),
    grabEdge: new THREE.Vector3(PLAT_X + PLAT_HALF_X, PLAT_H, PLAT_Z),
    vaultAnchor: new THREE.Vector3(VAULT_BOX.cx, VAULT_BOX.cy + VAULT_BOX.hy, VAULT_BOX.cz),
    dropOrigin: new THREE.Vector3(PLAT_X + 1.4, PLAT_H + 0.2, PLAT_Z + 0.6),
    ledge: { point: new THREE.Vector3(PLAT_X + PLAT_HALF_X, PLAT_H, PLAT_Z), outward: new THREE.Vector3(1, 0, 0) },
  });
  // Show visual props / target markers matching the triggered preset
  hidePresetProps();
  activePresetPropMode = id;
  if (id === 'pointGun' || id === 'pointGunDual') {
    propTargetMarker.position.set(presetOrigin.x + 0.6, presetOrigin.y + 1.4, presetOrigin.z + 4);
    propTargetMarker.visible = true;
  } else if (id === 'headLook') {
    propTargetMarker.position.set(presetOrigin.x + 2.5, presetOrigin.y + 2.2, presetOrigin.z + 1.5);
    propTargetMarker.visible = true;
  } else if (id === 'pointArm') {
    propTargetMarker.position.set(presetOrigin.x + 2, presetOrigin.y + 1.2, presetOrigin.z + 3);
    propTargetMarker.visible = true;
  } else if (id === 'leanTowardsObject') {
    propTargetMarker.position.set(presetOrigin.x + 2, presetOrigin.y + 1, presetOrigin.z + 1);
    propTargetMarker.visible = true;
  }
  // Show the water the `underwater` preset puts the character in (at its spawn point + 2.2 m).
  waterMesh.visible = id === 'underwater';
  if (waterMesh.visible) {
    const p = xpbdSim.bodies[ARTICULATED_BODY.PELVIS].pos;
    waterMesh.position.set(p.x, heightAt(p.x, p.z) + 2.2, p.z);
  }
  xpbdActive = true;
  xpbdDmsEnabled = res.engine === 'dms';
  xpbdHybridEnabled = res.engine === 'hybrid';
  xpbdLearnedEnabled = res.engine === 'learned';
  xpbdPushFrames = res.pushFrames;
  xpbdPushImpulse.copy(res.pushImpulse);
  xpbdVisual.root.visible = true;
  if (xpbdHybridEnabled) {
    hybridPhase = 0;
    hybridMixer.update(0.01);
    hybridAnimRig.root.updateMatrixWorld(true);
    hybridTracker.step(xpbdSim, 1 / 60, hybridPhase, hybridAnimRig.bones, xpbdEnv);
    hybridTracker.poseBlendedHumanoidRig(xpbdSim, hybridAnimRig.bones, xpbdVisual.rig.bones, 1.0);
  } else {
    xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
  }
}

// ---- Lab controls
const captureFrames=meter(pipeline);
const lab = createLab('active-ragdoll', [
  { kind: 'section', label: 'GTA / DMS Animation Presets' },
  {
    kind: 'select',
    id: 'dmsPreset',
    label: `Behavior preset (${DMS_PRESETS.length})`,
    value: 'shot',
    options: DMS_PRESETS.map((p) => ({ value: p.id, label: p.label })),
    onChange: (v) => {
      selectedPreset = v as DmsPresetId;
    },
  },
  {
    kind: 'buttons',
    label: 'Preset & Control Actions',
    buttons: [
      { id: 'runPreset', label: 'Trigger preset', hotkey: 'KeyP', onClick: () => triggerSelectedPreset() },
      { id: 'reset', label: 'Reset', hotkey: 'Digit0', onClick: resetAll },
      { id: 'exportDebug', label: 'Export debug JSON', onClick: downloadDebugSnapshot },
    ],
  },
  {
    kind: 'toggle',
    id: 'autoGetUp',
    label: 'Auto get-up after falls (off = stay down / fatal)',
    value: true,
    onChange: (v) => {
      xpbdDms.config.autoGetUp = v;
    },
  },
  {
    kind: 'toggle',
    id: 'learnedBalance',
    label: 'Zero-assist learned balance (R3)',
    value: false,
    onChange: (v) => {
      xpbdDms.setLearnedBalance(v);
    },
  },
  {
    kind: 'toggle',
    id: 'learnedGetUp',
    label: 'Zero-assist learned get-up (R3)',
    value: false,
    onChange: (v) => {
      xpbdDms.setLearnedGetUp(v);
    },
  },
  {
    kind: 'toggle',
    id: 'manualCtrl',
    label: 'Control hero (WASD / Mouse / Touch)',
    value: true,
    onChange: (v) => {
      manualControl = v;
    },
  },
  {
    kind: 'toggle',
    id: 'envReact',
    label: 'Environment reactions (stairs / wall / hop)',
    value: true,
    onChange: (v) => {
      envReactionsEnabled = v;
      if (!v) envReactions.reset();
    },
  },
  {
    kind: 'toggle',
    id: 'showTouch',
    label: 'Show on-screen touch pad',
    value: false,
    onChange: (v) => {
      touch.setVisible(v);
    },
  },
  {
    kind: 'buttons',
    label: 'Quick Scenarios',
    buttons: [
      { id: 'carHit', label: 'Car hit', hotkey: 'Digit1', onClick: triggerCarHit },
      { id: 'fall', label: 'Fall from height', hotkey: 'Digit2', onClick: triggerFall },
      { id: 'shot', label: 'Shoulder shot', hotkey: 'Digit3', onClick: triggerShoulderShot },
      { id: 'blast', label: 'Blast / crowd', hotkey: 'Digit4', onClick: triggerBlast },
      { id: 'stand', label: 'Stand up', hotkey: 'Digit5', onClick: triggerStandUp },
      { id: 'xpbdStairs', label: 'Stairs tumble (XPBD)', hotkey: 'Digit6', onClick: triggerXpbdStairs },
      { id: 'xpbdShove', label: 'Shove & balance (SIMBICON)', hotkey: 'Digit7', onClick: () => triggerXpbdShove(false) },
      { id: 'xpbdStumble', label: 'Heavy stumble (SIMBICON)', hotkey: 'Digit8', onClick: () => triggerXpbdShove(true) },
      { id: 'dmsShot', label: 'DMS Shot + wound reach', hotkey: 'Digit9', onClick: triggerDmsShot },
      { id: 'dmsThreatSeen', label: 'R6 Threat (seen → brace)', onClick: () => triggerDmsThreat(true) },
      { id: 'dmsThreatBlind', label: 'R6 Threat (behind → blind)', onClick: () => triggerDmsThreat(false) },
      { id: 'dmsLegDmg', label: 'R5 Leg injury (damage)', onClick: triggerDmsLegInjury },
      { id: 'dmsTaser', label: 'DMS Taser (electrocute)', onClick: () => triggerDmsStatus('electrocute') },
      { id: 'dmsFire', label: 'DMS On fire (flail)', onClick: () => triggerDmsStatus('onFire') },
      { id: 'dmsGrab', label: 'DMS Ledge grab (pin)', onClick: triggerDmsGrab },
      { id: 'dmsHybrid', label: 'Hybrid walk + flinch (FEL)', onClick: () => triggerHybridWalk(true) },
      { id: 'dmsDiveRoll', label: 'Dive roll (Learned MLP)', onClick: () => triggerLearnedManeuver('diveRoll') },
      { id: 'dmsVault', label: 'Vault barrier (Learned MLP)', onClick: () => triggerLearnedManeuver('vault') },
      { id: 'dmsSpin', label: 'Spin recovery (Learned MLP)', onClick: () => triggerLearnedManeuver('spinRecovery') },
    ],
  },
  { kind: 'section', label: 'Solver & Body' },
  {
    kind: 'select',
    id: 'mode',
    label: 'Ragdoll mode',
    value: 'active',
    options: [
      { value: 'active', label: 'Active (NBP + brace + soft limits)' },
      { value: 'animated', label: 'Animated (PD tracks live IK)' },
      { value: 'bracing', label: 'Bracing (defensive tension)' },
      { value: 'limp', label: 'Limp (zero muscles)' },
      { value: 'simple', label: 'Simple (crowd fallback)' },
    ],
    onChange: (v) => {
      preferredMode = v as RagdollMode;
      applyConfigToAll();
    },
  },
  {
    kind: 'select',
    id: 'body',
    label: 'Body visual',
    value: 'humanoid',
    options: [
      { value: 'humanoid', label: '18-bone skinned humanoid' },
      { value: 'mannequin', label: '17-joint procedural mannequin' },
    ],
    onChange: (v) => {
      bodyVisual = v as 'humanoid' | 'mannequin';
      syncBodyVisual();
    },
  },
  {
    kind: 'slider',
    id: 'crowd',
    label: 'Crowd dummies (budget pool)',
    min: 0,
    max: MAX_CROWD,
    step: 1,
    value: 2,
    onInput: (v) => {
      crowdCount = Math.round(v);
      syncActorVisibility();
    },
  },
  {
    kind: 'slider',
    id: 'slowmo',
    label: 'Time scale',
    min: 0.1,
    max: 1.0,
    step: 0.05,
    value: 1.0,
    unit: '×',
    onInput: (v) => {
      timeScale = v;
    },
  },
  { kind: 'section', label: 'Muscle & Limit Tuning' },
  {
    kind: 'slider',
    id: 'muscleStrength',
    label: 'Muscle strength (PD)',
    min: 0,
    max: 2,
    step: 0.05,
    value: 1.0,
    onInput: applyConfigToAll,
  },
  {
    kind: 'slider',
    id: 'nbpStrength',
    label: 'Neutral posture (NBP)',
    min: 0,
    max: 1,
    step: 0.02,
    value: 0.38,
    onInput: applyConfigToAll,
  },
  {
    kind: 'slider',
    id: 'softStiff',
    label: 'Soft limit stiffness',
    min: 0.05,
    max: 1.0,
    step: 0.05,
    value: 0.55,
    onInput: applyConfigToAll,
  },
  { kind: 'toggle', id: 'selfPres', label: 'Self-preservation (brace & tuck)', value: true, onChange: applyConfigToAll },
  { kind: 'toggle', id: 'impactWeak', label: 'Impact muscle weakening', value: true, onChange: applyConfigToAll },
  { kind: 'toggle', id: 'selfCol', label: 'Self-collision separation', value: true, onChange: applyConfigToAll },
  { kind: 'section', label: 'Phase 3: Hybrid & Modifiers' },
  { kind: 'toggle', id: 'hybridFel', label: 'Feedback Error Learning (FEL)', value: true, onChange: () => {} },
  { kind: 'slider', id: 'modInjury', label: 'Injury limp', min: 0, max: 1, step: 0.05, value: 0, onInput: () => {} },
  { kind: 'slider', id: 'modFatigue', label: 'Fatigue / hunch', min: 0, max: 1, step: 0.05, value: 0, onInput: () => {} },
  { kind: 'slider', id: 'modDrag', label: 'Surface drag (mud)', min: 0, max: 1, step: 0.05, value: 0, onInput: () => {} },
  { kind: 'section', label: 'Phase 4: Learned Policy Style' },
  { kind: 'slider', id: 'styleAth', label: 'Athleticism', min: 0, max: 1, step: 0.05, value: 0.75, onInput: () => {} },
  { kind: 'slider', id: 'styleTuck', label: 'Tuck tightness', min: 0, max: 1, step: 0.05, value: 0.8, onInput: () => {} },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);

/** Heading (rad) of the XPBD pelvis, in `resetStanding`'s yaw convention (0 faces +Z). */
const pelvisFwd = new THREE.Vector3();
function xpbdPelvisYaw(): number {
  pelvisFwd.set(0, 0, 1).applyQuaternion(xpbdSim.bodies[ARTICULATED_BODY.PELVIS].quat);
  return Math.hypot(pelvisFwd.x, pelvisFwd.z) > 1e-3 ? Math.atan2(pelvisFwd.x, pelvisFwd.z) : 0;
}

function xpbdRigOwner(): XpbdRigOwner {
  if (!xpbdActive) return 'off';
  if (xpbdLearnedEnabled) return 'learned';
  if (xpbdHybridEnabled) return 'hybrid';
  if (xpbdDmsEnabled) return 'dms';
  return 'free';
}

inspector = new FineMotorInspector({
  scene,
  camera,
  domElement: pipeline.renderer.domElement,
  controls,
  xpbdSim,
  getActors: () => visibleActors().map((d) => ({ id: d.id, label: d.isHero ? 'Hero (Blue)' : `Crowd #${d.id.slice(6)}`, actor: d.actor })),
  rigOwner: xpbdRigOwner,
  takeOverXpbd: ({ keepPose, suspendPelvis }) => {
    const wasActive = xpbdActive;
    if (xpbdLearnedEnabled) learnedTracker.stop(xpbdSim);
    // Stop the DMS behaviors (grab / carried / handcuffed…) and release their pins, or the puppet stays
    // frozen to the old pin targets. Taking over never happens mid limb-drag, so slot 3 is free here.
    if (xpbdDmsEnabled) xpbdDms.stopAll();
    xpbdActive = true;
    xpbdDmsEnabled = false;
    xpbdHybridEnabled = false;
    xpbdLearnedEnabled = false;
    xpbdPushFrames = 0;
    xpbdVisual.root.visible = true;
    if (!keepPose || !wasActive) {
      xpbdSim.clearAllPins();
      xpbdSim.resetStanding(0, suspendPelvis ? 0.45 : 0, 0.2, 0);
      xpbdSim.setAllMotorStrength(0.55, 0.35);
    }
    const pelvis = xpbdSim.bodies[ARTICULATED_BODY.PELVIS];
    if (suspendPelvis) {
      if (pelvis.pos.y < 1.15) {
        xpbdSim.resetStanding(pelvis.pos.x, 0.45, pelvis.pos.z, 0);
        xpbdSim.holdCurrentPose();
      }
      pelvis.kinematic = true;
    }
    xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
  },
  releaseVerletRagdoll: (actor) => budget.release(actor),
  ensureVerletRagdoll: (actor) => {
    const d = actors.find((a) => a.actor === actor);
    if (d && !actor.ragdoll) {
      acquireFor(d);
      actor.triggerRagdoll(new THREE.Vector3(0, 0.05, 0.05), 0.5);
    }
  },
  reapplyMainConfig: applyConfigToAll,
  labBar: document.querySelector<HTMLElement>('.lab-bar'),
  labPanel: document.querySelector<HTMLElement>('.lab-panel'),
});

// DMS Tuner: live settings, timeline graphs and the event log for the XPBD DMS character (T).
const tuner = new DmsTuner({ dms: xpbdDms, labBar: document.querySelector<HTMLElement>('.lab-bar') });
lab.addOverlay(inspector.element);
lab.addOverlay(tuner.element);

// Phones / Simplified view (`?view=simple` or auto on compact screens): compact bottom dock with preset picker,
// one-tap physics actions, R3 zero-assist toggle, and movement-stick toggle, hiding desktop lab clutter.
const quickBar = document.createElement('div');
quickBar.className = 'ar-quick';
quickBar.innerHTML =
  `<div class="ar-quick-row">` +
  `<select title="Preset"></select>` +
  `<button data-act="run" title="Trigger preset">▶</button>` +
  `<button data-act="reset" title="Reset">↺</button>` +
  `</div>` +
  `<div class="ar-quick-row ar-quick-actions">` +
  `<button data-act="shove" title="Shove & balance">Shove</button>` +
  `<button data-act="shot" title="DMS Shot + wound reach">Shot</button>` +
  `<button data-act="threat" title="R6 Seen threat → brace + arm guard">Threat</button>` +
  `<button data-act="stairs" title="Stairs tumble">Stairs</button>` +
  `<button data-act="r3" title="Zero-assist learned balance (R3)">R3 0-Assist</button>` +
  `<button data-act="stick" title="On-screen movement stick">Stick</button>` +
  `</div>`;
const quickSelect = quickBar.querySelector('select')!;
for (const p of DMS_PRESETS) {
  const o = document.createElement('option');
  o.value = p.id;
  o.textContent = p.label;
  quickSelect.append(o);
}
quickSelect.value = selectedPreset;
quickSelect.onchange = () => lab.set('dmsPreset', quickSelect.value);
const quickBtn = (act: string) => quickBar.querySelector<HTMLButtonElement>(`button[data-act="${act}"]`)!;
quickBtn('run').onclick = () => triggerSelectedPreset();
quickBtn('reset').onclick = () => resetAll();
quickBtn('shove').onclick = () => triggerXpbdShove(false);
quickBtn('shot').onclick = () => triggerDmsShot();
let nextThreatSeen = true;
quickBtn('threat').onclick = () => {
  triggerDmsThreat(nextThreatSeen);
  nextThreatSeen = !nextThreatSeen;
};
quickBtn('stairs').onclick = () => triggerXpbdStairs();
const quickR3Btn = quickBtn('r3');
const quickStickBtn = quickBtn('stick');
quickR3Btn.onclick = () => {
  const next = !Boolean(lab.get('learnedBalance'));
  lab.set('learnedBalance', next);
  quickR3Btn.classList.toggle('on', next);
};
quickStickBtn.onclick = () => {
  const next = !Boolean(lab.get('showTouch'));
  lab.set('showTouch', next);
  quickStickBtn.classList.toggle('on', next);
};

// Simplified / Full view toggle pill in `.lab-bar` (auto-enabled on touch phones, overrideable via `?view=simple|full`).
const isTouchPhone = (): boolean => isCompactLab() && window.matchMedia('(pointer: coarse)').matches;
const viewParam = new URLSearchParams(location.search).get('view');
let simpleView = viewParam === 'simple' ? true : viewParam === 'full' ? false : isTouchPhone();
const simpleBtn = document.createElement('button');
simpleBtn.className = 'pill ar-simple-toggle';
simpleBtn.title = 'Switch between Simplified phone view and Full lab controls';
function setSimpleView(on: boolean, syncUrl = true): void {
  simpleView = on;
  document.body.classList.toggle('ar-simple', on);
  simpleBtn.textContent = on ? '⚙ Full' : '📱 Simple';
  simpleBtn.classList.toggle('on', on);
  if (on) {
    lab.panel.classList.add('collapsed');
    if (document.body.classList.contains('fm-open')) inspector?.setOpen(false);
    if (tuner.isOpen) tuner.setOpen(false);
  }
  if (syncUrl) {
    const q = new URLSearchParams(location.search);
    if (on === isTouchPhone()) q.delete('view');
    else q.set('view', on ? 'simple' : 'full');
    history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
  }
}
simpleBtn.onclick = () => {
  const next = !simpleView;
  setSimpleView(next);
  if (!next) lab.panel.classList.remove('collapsed');
};

const quickCss = document.createElement('style');
quickCss.textContent = `
  .ar-quick { position: fixed; z-index: 14; left: 8px; right: 8px; bottom: max(10px, env(safe-area-inset-bottom, 10px));
    display: none; flex-direction: column; gap: 6px; }
  .ar-quick.show { display: flex; }
  .ar-quick-row { display: flex; gap: 6px; align-items: center; }
  .ar-quick select, .ar-quick button { background: rgba(10, 15, 24, 0.86); backdrop-filter: blur(10px); color: #eef4fc;
    border: 1px solid rgba(255,255,255,0.18); border-radius: 999px; font: 600 12.5px system-ui, sans-serif; padding: 8px 11px;
    cursor: pointer; white-space: nowrap; }
  .ar-quick select { flex: 1; min-width: 0; }
  .ar-quick button[data-act="run"] { width: 44px; background: #2674d8; border-color: #79beff; }
  .ar-quick button[data-act="reset"] { width: 44px; }
  .ar-quick-actions { justify-content: space-between; overflow-x: auto; scrollbar-width: none; }
  .ar-quick-actions::-webkit-scrollbar { display: none; }
  .ar-quick-actions button { flex: 1 0 auto; padding: 7px 10px; font-size: 12px; }
  .ar-quick button.on { background: #2674d8; border-color: #79beff; }
  @media (max-width: 480px) {
    .ar-quick-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .ar-quick-actions button { padding: 7px 3px; min-height: 36px; }
    body.ar-simple:has(.ar-quick.show) .fe-touch-root { bottom: 142px !important; }
  }
  body.ar-simple .lab-bar > button:not(.lab-stats):not(.ar-simple-toggle):not([title="Follow the character again"]),
  body.ar-simple .lab-bar > .lab-tiers,
  body.ar-simple .lab-bar > .lab-tier-select,
  body.ar-simple .lab-bar > select { display: none !important; }
  body.ar-simple .fe-touch-root { bottom: 108px !important; }
  @media (min-width: 721px) {
    .ar-quick { left: 50%; right: auto; transform: translateX(-50%); width: min(520px, calc(100vw - 24px)); }
  }
  @media (max-height: 500px) and (min-width: 721px) {
    .ar-quick { left: auto; right: max(8px, env(safe-area-inset-right, 8px)); transform: none; width: min(460px, 58vw); bottom: 8px; }
    .ar-quick select, .ar-quick button { padding: 6px 10px; font-size: 12px; }
  }
`;
document.head.append(quickCss);
document.body.append(quickBar);
lab.addOverlay(quickBar);

// DMS Studio: Character view, Pose studio, Recipe builder, A/B compare (the mode pill in the bar).
const xpbdVisualA = instantiateSkinnedHumanoid([96, 156, 232]);
scene.add(xpbdVisualA.root);
studio = new DmsStudio({
  scene,
  camera,
  controls,
  lab,
  labBar: document.querySelector<HTMLElement>('.lab-bar'),
  rig: xpbdSim,
  dms: xpbdDms,
  visual: xpbdVisual,
  visualA: xpbdVisualA,
  keep: [ground],
  onEnter: () => {
    resetAll();
    if (simpleView) setSimpleView(false, false);
    if (document.body.classList.contains('fm-open')) inspector?.setOpen(false);
    lab.panel.classList.add('collapsed');
  },
  onExit: () => resetAll(),
});
lab.addOverlay(studio.element);
controls.addEventListener('start', () => (userCamActive = true));
controls.addEventListener('end', () => (userCamActive = false));
const panProbe = new THREE.Vector3();
// Shown while the view is panned away: follow the character again.
const recentreBtn = document.createElement('button');
recentreBtn.className = 'pill';
recentreBtn.textContent = '◎ Recentre';
recentreBtn.title = 'Follow the character again';
recentreBtn.hidden = true;
recentreBtn.onclick = () => (followPaused = false);
{
  const bar = document.querySelector<HTMLElement>('.lab-bar');
  bar?.insertBefore(simpleBtn, bar.querySelector('.lab-stats'));
  bar?.insertBefore(recentreBtn, bar.querySelector('.lab-stats'));
}
setSimpleView(simpleView, false);

// Prewarm every mesh/material before the first frame (inspector marker, tether and rotate gizmo included)
await load.step('shaders');
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: true });
inspector.finishPrewarm();
lab.apply();
syncActorVisibility();
syncBodyVisual();
resetAll();

// Start with a gentle showcase hit so the scene is alive on arrival
const params = new URLSearchParams(location.search);
const startMode = params.get('mode');
if (startMode && ['character', 'pose', 'recipe', 'compare'].includes(startMode)) {
  if (simpleView) setSimpleView(false, false);
  studio.setMode(startMode as StudioMode);
}
const auto = params.get('auto');
if (auto === 'fall') triggerFall();
else if (auto === 'shot') triggerShoulderShot();
else if (auto === 'blast') triggerBlast();


let simTime = 0;
let frames = 0;
let lastCpuMs = 0;
const followTarget = new THREE.Vector3(0, 1.1, 0);

/**
 * Centre the camera's target in the part of the screen the bar, panel and drawers leave free (a view offset),
 * instead of the middle of the canvas: on a phone the bottom sheet covers ~40 % of the screen and the character
 * ended up behind it or squeezed against the top bar.
 */
let lastFrameKey = '';
function frameSubject(): void {
  const W = innerWidth;
  const H = innerHeight;
  const ins = lab.insets();
  const cx = (ins.left + (W - ins.right)) / 2;
  const cy = (ins.top + (H - ins.bottom)) / 2;
  const dx = Math.round(W / 2 - cx);
  const dy = Math.round(H / 2 - cy);
  const key = `${W}x${H}:${dx},${dy}`;
  if (key === lastFrameKey) return;
  lastFrameKey = key;
  if (dx === 0 && dy === 0) camera.clearViewOffset();
  else camera.setViewOffset(W, H, dx, dy, W, H);
}

const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) {
    const scaledDt = dt * timeScale;
    simTime += scaledDt;
    const t0 = performance.now();
    // Build live manual hero input (keyboard + TouchControls + OrbitControls camera heading)
    let heroInput: CharacterControlInput | null = null;
    if (manualControl) {
      const kx = (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) - (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
      const ky = (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0) - (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
      const mx = THREE.MathUtils.clamp(kx + touch.state.moveX, -1, 1);
      const my = THREE.MathUtils.clamp(ky + touch.state.moveY, -1, 1);
      const camDx = controls.target.x - camera.position.x;
      const camDz = controls.target.z - camera.position.z;
      heroCtrl.moveX = mx;
      heroCtrl.moveY = my;
      heroCtrl.sprint = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight') || Boolean(touch.state.holds.sprint);
      heroCtrl.jump = jumpQueued;
      heroCtrl.cameraYaw = Math.atan2(-camDx, -camDz);
      jumpQueued = false;
      heroInput = heroCtrl;
      if (Math.abs(mx) > 0.1 || Math.abs(my) > 0.1) {
        heroMovedAt = simTime;
        // Walking the hero dismisses the XPBD dummy, unless the inspector is holding it as a puppet.
        if (xpbdActive && !inspector?.holdsRig) {
          deactivateXpbd();
        }
      }
    }
    if (envReactionsEnabled) {
      envReactions.preUpdate(hero.actor, heroInput, xpbdEnv, scaledDt);
    }
    for (const d of visibleActors()) {
      d.actor.update(scaledDt, simTime, d.isHero ? heroInput : null, collisionFor(d));
    }
    if (envReactionsEnabled && bodyVisual === 'humanoid') {
      envReactions.applyBoneOverlays(hero.skinned.rig.bones, hero.actor);
    }
    inspector?.stepFixed();
    if (studio?.active) {
      studio.fixedUpdate(scaledDt);
    } else if (xpbdActive) {
      if (xpbdPushFrames > 0) {
        xpbdSim.applyImpulseAtBody(ARTICULATED_BODY.CHEST, xpbdPushImpulse);
        xpbdPushFrames--;
      }
      if (xpbdLearnedEnabled) {
        learnedTracker.style.athleticism = Number(lab.get('styleAth'));
        learnedTracker.style.tuck = Number(lab.get('styleTuck'));
        const done = learnedTracker.step(xpbdSim, scaledDt, xpbdEnv);
        if (done) {
          // Seamless handoff into DMS Supervisor balance / physical get-up after landing
          xpbdLearnedEnabled = false;
          xpbdDmsEnabled = true;
          xpbdDms.reset(xpbdPelvisYaw());
        }
        xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones, xpbdLearnedEnabled ? learnedTracker.clock.alpha : 1);
      } else if (xpbdHybridEnabled) {
        hybridMixer.update(scaledDt);
        hybridAnimRig.root.updateMatrixWorld(true);
        hybridPhase = (hybridPhase + scaledDt / hybridWalkDuration) % 1;
        hybridTracker.config.enableFel = Boolean(lab.get('hybridFel'));
        if (!xpbdDms.condition.pristine) {
          hybridTracker.syncCondition(xpbdDms.condition);
        } else {
          hybridTracker.modifiers.injury = Number(lab.get('modInjury'));
          hybridTracker.modifiers.fatigue = Number(lab.get('modFatigue'));
        }
        hybridTracker.modifiers.surfaceDrag = Number(lab.get('modDrag'));
        hybridTracker.step(xpbdSim, scaledDt, hybridPhase, hybridAnimRig.bones, xpbdEnv);
        hybridTracker.poseBlendedHumanoidRig(xpbdSim, hybridAnimRig.bones, xpbdVisual.rig.bones, 1.0, hybridTracker.clock.alpha);
      } else if (xpbdDmsEnabled) {
        if (threatDemo.active) {
          threatDemo.elapsed += scaledDt;
          threatDemo.pos.addScaledVector(threatDemo.vel, scaledDt);
          propThreat.position.copy(threatDemo.pos);
          if (!threatDemo.impacted) {
            const chest = xpbdSim.bodies[ARTICULATED_BODY.CHEST];
            const dz = threatDemo.pos.z - chest.pos.z;
            const passed = threatDemo.vel.z < 0 ? dz <= 0.45 : dz >= -0.45;
            if (passed) {
              threatDemo.impacted = true;
              const impDir = threatDemo.vel.z < 0 ? -1 : 1;
              xpbdSim.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 6, impDir * 44));
              xpbdDms.condition.applyDamage('torso', 0.35);
            }
          }
          if (threatDemo.elapsed > 1.8) {
            threatDemo.active = false;
            propThreat.visible = false;
          }
        }
        // Fixed-step supervisor: slow motion runs fewer 1/60 s steps, so pose between them.
        xpbdDms.step(scaledDt, xpbdEnv);
        xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones, xpbdDms.interpolationAlpha);
      } else {
        xpbdSim.step(scaledDt, xpbdEnv);
        xpbdSim.poseHumanoidRig(xpbdVisual.rig.bones);
      }
    }
    lastCpuMs = performance.now() - t0;
  },
  onRender(dt, alpha, emaMs) {
    for (const d of visibleActors()) d.actor.interpolate(alpha);
    // Keep the Verlet hero hidden while the XPBD dummy occupies the same spawn spot in Sandbox mode.
    if (!studio?.active) hero.actor.group.visible = !xpbdActive || Boolean(inspector?.holdsRig);
    // Simplified / Phone dock: shown in Simple view (or on compact screens with all sheets closed).
    const showQuick =
      !studio?.active &&
      (simpleView || isCompactLab()) &&
      lab.panel.classList.contains('collapsed') &&
      !tuner.isOpen &&
      !document.body.classList.contains('fm-open');
    if (showQuick !== quickBar.classList.contains('show')) quickBar.classList.toggle('show', showQuick);
    if (quickSelect.value !== selectedPreset && document.activeElement !== quickSelect) quickSelect.value = selectedPreset;
    quickR3Btn.classList.toggle('on', xpbdDms.useLearnedBalance);
    quickStickBtn.classList.toggle('on', Boolean(lab.get('showTouch')));
    frameSubject();
    if (studio?.active) {
      studio.render(dt, !followPaused);
    } else if (!followPaused) {
      // Gently keep the orbit camera following the active hero (XPBD dummy when active, else Verlet hero)
      const prevTargetX = controls.target.x;
      const prevTargetY = controls.target.y;
      const prevTargetZ = controls.target.z;
      const followXpbd = xpbdActive && !(inspector?.holdsRig && simTime - heroMovedAt < 1.5);
      const hp = followXpbd
        ? followTarget.copy(xpbdSim.bodies[ARTICULATED_BODY.PELVIS].pos)
        : followTarget.set(hero.actor.renderPosition.x, hero.actor.renderPosition.y + 1.0, hero.actor.renderPosition.z);
      controls.target.lerp(hp, Math.min(1, dt * 8));
      // Translate camera by the same delta so OrbitControls tracks a walking hero without drifting behind
      camera.position.x += controls.target.x - prevTargetX;
      camera.position.y += controls.target.y - prevTargetY;
      camera.position.z += controls.target.z - prevTargetZ;
    }
    // A pan by the user (two fingers / right-drag) moves the target: stop following so the view stays put.
    panProbe.copy(controls.target);
    controls.update();
    if (userCamActive && panProbe.distanceToSquared(controls.target) > 1e-8) followPaused = true;
    if (recentreBtn.hidden === followPaused) recentreBtn.hidden = !followPaused;
    inspector?.updateVisuals();
    tuner.update();
    updatePresetProps();

    pipeline.render(dt);
    frames++;
    if (frames % 12 === 0) {
      const s = pipeline.stats;
      const tel = hero.actor.getRagdollTelemetry();
      const cap = RAGDOLL_ACTIVE_LIMIT[pipeline.tier];
      let ragCount = 0;
      let simpleCount = 0;
      for (const d of visibleActors()) {
        if (!d.actor.ragdoll) continue;
        ragCount++;
        if (d.actor.activeRagdoll.config.mode === 'simple') simpleCount++;
      }
      const activeCount = ragCount - simpleCount;
      if (xpbdActive && xpbdLearnedEnabled) {
        const ltel = learnedTracker.getTelemetry();
        lab.setStats(
          `${(1000 / emaMs).toFixed(0)} fps · Learned MLP (${ltel.maneuver} ${(ltel.phase * 100).toFixed(0)}%)` +
          ` · infer ${ltel.inferenceMs.toFixed(3)} ms · ${(ltel.weightBytes / 1024).toFixed(1)} KB` +
          ` · ${lastCpuMs.toFixed(2)} ms CPU`,
        );
      } else if (xpbdActive && xpbdHybridEnabled) {
        const htel = hybridTracker.getTelemetry();
        lab.setStats(
          `${(1000 / emaMs).toFixed(0)} fps · Hybrid (${htel.mode})` +
          ` · err ${(htel.meanTrackingErrorRad * 57.3).toFixed(1)}°` +
          ` · FEL ${(htel.felRmsRad * 57.3).toFixed(1)}°` +
          ` · ${lastCpuMs.toFixed(2)} ms CPU`,
        );
      } else if (xpbdActive) {
        xpbdSim.computeSensors(xpbdSensors, heightAt);
        const dtel = xpbdDmsEnabled ? xpbdDms.getTelemetry() : null;
        lab.setStats(
          `${(1000 / emaMs).toFixed(0)} fps · XPBD 21-body` +
          (dtel ? ` · DMS [${dtel.activeBehaviors.join('+') || 'idle'}]` : '') +
          (dtel && dtel.learnedBalance ? ` · R3 zero-assist` : '') +
          (xpbdDmsEnabled && xpbdDms.anticipation.level > 0.05
            ? ` · ${xpbdDms.anticipation.shield > 0.1 ? 'SHIELD' : 'BRACE'} ${Math.round(xpbdDms.anticipation.level * 100)}%`
            : '') +
          (xpbdDmsEnabled && !xpbdDms.condition.pristine
            ? ` · DMG ${Math.round(Math.min(xpbdDms.condition.healthOf('leftLeg'), xpbdDms.condition.healthOf('rightLeg'), xpbdDms.condition.healthOf('leftArm'), xpbdDms.condition.healthOf('torso')) * 100)}%`
            : '') +
          (dtel && dtel.grabbing ? ` · GRAB ${Math.round(Math.max(dtel.leftPinForce, dtel.rightPinForce))}N` : '') +
          (dtel && dtel.getUpStage !== 'none' ? ` · ${dtel.getUpStage}` : '') +
          ` · ${lastCpuMs.toFixed(2)} ms CPU · |L| ${xpbdSensors.angularMomentum.length().toFixed(1)}`,
        );
      } else {
        const er = envReactionsEnabled ? envReactions.getTelemetry() : null;
        const reactTag =
          er && er.state !== 'none'
            ? er.state === 'wallBrace'
              ? ` · WALL BRACE ${(er.wallBraceWeight * 100).toFixed(0)}%`
              : er.state === 'lowHop'
                ? ` · LOW HOP`
                : er.state === 'stairsUp'
                  ? ` · STAIRS UP`
                  : ` · STAIRS DOWN`
            : '';
        lab.setStats(
          `${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${activeCount}/${cap} active` +
          (simpleCount ? ` + ${simpleCount} simple` : '') +
          ` · ${lastCpuMs.toFixed(2)} ms CPU · tone ${(tel.muscleTone * 100).toFixed(0)}%` +
          (tel.braceWeight > 0.1 ? ` · brace ${(tel.braceWeight * 100).toFixed(0)}%` : '') +
          (tel.headTuckWeight > 0.1 ? ` · tuck ${(tel.headTuckWeight * 100).toFixed(0)}%` : '') +
          reactTag,
        );
      }
    }
  },
});

if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
await load.done();

function buildDebugSnapshot() {
  const r3 = (n: number) => Number(n.toFixed(4));
  const v3 = (v: THREE.Vector3) => [r3(v.x), r3(v.y), r3(v.z)];
  const q4 = (q: THREE.Quaternion) => [r3(q.x), r3(q.y), r3(q.z), r3(q.w)];
  return {
    timestamp: new Date().toISOString(),
    backend: pipeline.backendName,
    tier: pipeline.tier,
    simTime: r3(simTime),
    frames,
    cpuMs: r3(lastCpuMs),
    envReactions: envReactions.getTelemetry(),
    xpbd: {
      active: xpbdActive,
      dmsEnabled: xpbdDmsEnabled,
      hybridEnabled: xpbdHybridEnabled,
      learnedEnabled: xpbdLearnedEnabled,
      dmsTelemetry: xpbdDmsEnabled ? xpbdDms.getTelemetry() : null,
      dmsTuning: tuner.snapshot(),
      hybridTelemetry: xpbdHybridEnabled ? hybridTracker.getTelemetry() : null,
      learnedTelemetry: xpbdLearnedEnabled ? learnedTracker.getTelemetry() : null,
      pins: xpbdSim.pins.map((p, i) => ({
        slot: i,
        active: p.active,
        bodyIndex: p.bodyIndex,
        lastForce: r3(p.lastForce),
        worldTarget: v3(p.worldTarget),
      })),
      bodies: xpbdSim.bodies.map((b) => ({
        bone: b.bone,
        pos: v3(b.pos),
        vel: v3(b.vel),
        quat: q4(b.quat),
        angVel: v3(b.angVel),
        inContact: b.inContact,
        kinematic: b.kinematic,
      })),
    },
    actors: actors.map((d, idx) => {
      const bones: Record<string, { pos: number[]; quat: number[] }> = {};
      d.skinned.root.traverse((o) => {
        if ((o as THREE.Bone).isBone || o.name === 'root' || o.name === 'hips') {
          bones[o.name] = { pos: v3(o.position), quat: q4(o.quaternion) };
        }
      });
      const joints: number[][] = [];
      const jTmp = new THREE.Vector3();
      for (let ji = 0; ji < RAGDOLL_JOINTS.COUNT; ji++) {
        joints.push(v3(d.actor.getJointPosition(ji, jTmp)));
      }
      return {
        index: idx,
        isHero: d.isHero,
        visible: d.actor.group.visible,
        position: v3(d.actor.position),
        yaw: r3(d.actor.yaw),
        speed: r3(d.actor.speed),
        ragdoll: d.actor.ragdoll,
        telemetry: d.actor.getRagdollTelemetry(),
        skinnedRootPos: v3(d.skinned.root.position),
        skinnedRootQuat: q4(d.skinned.root.quaternion),
        joints,
        bones,
      };
    }),
  };
}

function downloadDebugSnapshot(): void {
  const snap = buildDebugSnapshot();
  const json = JSON.stringify(snap, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `active-ragdoll-debug-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: pipeline.backendName,
    frames,
    tier: pipeline.tier,
    heroRagdoll: hero.actor.ragdoll,
    activeBudget: budget.activeCount,
    maxActive: budget.maxActive,
    cpuMs: Number(lastCpuMs.toFixed(2)),
    ...pipeline.stats,
  }),
  exportDebug: buildDebugSnapshot,
  exportTuning: () => inspector?.exportTuningJson(),
  importTuning: (json: string) => inspector?.importTuningJson(json),
  inspector,
  tuner,
  lab,
  camera,
  triggerCarHit,
  triggerFall,
  triggerShoulderShot,
  triggerBlast,
  triggerStandUp,
  resetAll,
  pipeline,
  hero,
  budget,
};
