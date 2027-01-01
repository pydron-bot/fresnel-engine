import * as people from 'fresnel-engine/characters';
import { Object3D, Vector3 } from 'three/webgpu';

/** Make a mirrored pair of shoulders, a torso and a curved strap. Use metres. */
export function outfit() {
  const origin = new Vector3();
  const pad = people.ellipsoid(new Vector3(0.2, 0, 0), 0.08, 0.07, 0.07, 12, 6);
  const belt = people.box(origin, 0.35, 0.04, 0.18);
  const strap = people.tube([origin, new Vector3(0.16, 0.35, 0.1), new Vector3(0.18, 0.33, -0.1)], 0.02, 8);
  const torso = people.loft(
    [
      { y: 0, rx: 0.15, rz: 0.08 },
      { y: 0.35, rx: 0.2, rz: 0.1 },
    ],
    12,
  );
  const shape = people.joinShapes(torso, belt, strap, pad, people.mirrorX(pad.clone()));
  const flat = people.flatten(people.rotateAbout(shape, origin, 0.1, 0, 0));
  return { front: people.frontOf(flat, 0, 0.15), vertices: flat.getAttribute('position').count };
}

/** The cap, face and hair all share the rig's head frame. */
export function hair() {
  const dims = people.humanoidDims();
  const frame = people.humanoidHead(dims);
  const face = people.faceSurface(frame);
  const cut = people.hairCap(frame, { thick: 0.01, top: 0.03, line: [0.3, 0.1, 0, -0.5], locks: 10 }, 16, 6);
  const cap = people.shell(frame.c, frame.ax, frame.ay, frame.az, 0.5, 0.3, 16, 8);
  return {
    counts: [face, cut, cap].map((g) => g.getAttribute('position').count),
    variant: people.variantTag(1, 1, 2),
  };
}

/** Serialize one outfit, with a two-key nod and ground contact points. */
export function courier() {
  const dims = people.humanoidDims({ height: 1.75 });
  const parts = people.buildHumanoidBody('Courier', { jacket: true }, dims);
  const feet = people.humanoidGroundPoints(parts, 2, dims);
  const poser = new people.HumanoidPoser(dims, feet);
  const clip = people.clipFromPoses(
    'Nod',
    24,
    [0, 12],
    [poser.pose({}), poser.pose({ rot: { head: [15, 0, 0] } })],
  );
  const data = people.encodeHumanoidGlb({
    name: 'Courier',
    rigName: 'Runner',
    parts,
    dims,
    palette: {},
    clips: [clip],
  });
  return { bytes: data.length, seconds: clip.duration, contacts: feet.length };
}

/** Sample an animation at a fixed interval and apply it to a resting pose. */
export function moving() {
  const poser = new people.HumanoidPoser(people.humanoidDims());
  const keys = [poser.pose({}), poser.pose({ root: [0, 0, 1] })];
  const clip = people.clipFromPoses('Step', 24, [0, 24], keys);
  const track = people.bakeTrack(clip.tracks[0], clip.duration, 3);
  const bank = new people.ClipBank(poser.rig.root, [clip]);
  const pose = new people.Pose(bank);
  pose.rest();
  const layer = new people.Layer();
  layer.play(bank.get('Step')!, false);
  layer.step(0.5);
  layer.apply(pose, bank.all);
  return { frames: track.frames, position: Array.from(pose.p) };
}

/** Aim an arm. The pole sets the direction in which the elbow bends. */
export function reach() {
  const dims = people.humanoidDims();
  const { root, bones: b } = people.buildHumanoidRig(dims);
  const rest = people.humanoidRestPositions(dims);
  people.setWorldQuat(b.head, people.degQuat([0, 20, 0]));
  people.aimBone(b.chest, new Vector3(0, 1, 0), new Vector3(0, 1, 0.1));
  root.updateMatrixWorld();
  people.solveTwoBone(b.upperArmL, b.lowerArmL, b.handL, new Vector3(0.3, 1.3, 0.4), new Vector3(1, 0, 0));
  return { ok: people.isHumanoidRig(root), from: rest.handL, to: people.resolveDmsTarget(b.handL, new Vector3()) };
}

/** Reserve a crowd slot before requesting the model file. A lazy batch has no visible body yet. */
export function reserve() {
  const batch = new people.CharacterBatch('crowd.glb', 'default', 4, 16, true);
  const actor = new people.CharacterModel(batch, {});
  const result = { body: actor.bodyKind, loaded: batch.loaded };
  batch.dispose();
  return result;
}

/** A two-frame BVH can describe a root trajectory. It cannot drive the missing limbs. */
export function capture() {
  const motion = new people.BvhClip(`HIERARCHY
ROOT Hips
{
 OFFSET 0 0 0
 CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
 End Site
 {
 OFFSET 0 1 0
 }
}
MOTION
Frames: 2
Frame Time: 0.033333
0 0 0 0 0 0
0 0 1 0 0 0`);
  return { frames: motion.frames, unmapped: motion.missing };
}

/** Save tuning, then identify the settings used in a comparison. */
export function tuning() {
  const controls = new people.DmsTunables();
  controls.register(
    'reach',
    { speed: 1 },
    { speed: { label: 'Speed', description: 'Hand speed', min: 0, max: 2 } },
  );
  controls.set('reach.speed', 1.25);
  const file = people.writeDmsTuneJson(controls.toJSON());
  const values = people.readDmsTuneJson(file);
  return { values, run: people.dmsTuneFingerprint(values) };
}

/** Evaluate a reach over flat ground on fixed ticks. A flat surface has no ledge. */
export function balance() {
  const rig = new people.ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const supervisor = new people.DmsSupervisor(rig);
  const ctx: people.DmsContext = {
    rig,
    sensors: rig.computeSensors(),
    env: { heightAt: () => 0 },
    balance: supervisor.balance,
    tune: supervisor.tune,
    time: 0,
    claimedRegions: 0,
  };
  const clock = new people.FixedStepClock(1 / 60);
  const state = { phase: 0 };
  const ticks = clock.advance(1 / 30, (dt) => people.adaptiveWindmill(ctx, state, dt, 0.25));
  return {
    ticks,
    phase: state.phase,
    ledge: people.findLedge(ctx, 0, 1),
    height: people.dmsPelvisHeightAboveSupport(ctx),
    jointError: people.motorError(rig, 0),
  };
}

/** Inspect the starting state before activating a body balance response. */
export function ready() {
  const recipe = new people.RecipeBehavior(),
    anticipation = new people.AnticipationBehavior(),
    hands = new people.WeaponState();
  const preset = people.getDmsPreset('bodyBalance');
  return {
    preset: preset.id,
    region: people.conditionRegionForBody(0),
    priorities: [recipe.priority, anticipation.priority],
    shots: hands.shotsFired,
  };
}

/** Compare the two observation layouts. Zero actions are a baseline, not a trained controller. */
export function observations() {
  const rig = new people.ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const scratch = people.createBalancePolicyScratch();
  const sense = people.extractBalanceObservation(rig, 0, new Float32Array(people.BALANCE_POLICY_OBS_DIM), scratch);
  const stand = new Float32Array(people.BALANCE_POLICY_ACT_DIM);
  people.applyBalanceAction(rig, stand, stand.slice(), 0.5, scratch);
  const rise = people.extractGetUpObservation(rig, 0, new Float32Array(people.GETUP_POLICY_OBS_DIM), scratch);
  const push = new Float32Array(people.GETUP_POLICY_ACT_DIM);
  people.applyGetUpAction(rig, push, push.slice(), 0.5, scratch);
  return { stand: sense.length, rise: rise.length };
}

/** Use unit variance before collecting walk statistics and seed the next trial. */
export function baseline() {
  const model = people.createDefaultWalkPolicy();
  const mean = new Float32Array(people.WALK_POLICY_OBS_DIM);
  people.setWalkPolicyObsNorm(model, mean, mean.slice().fill(1));
  const random = people.createSeededRng(27);
  return { dimensions: mean.length, draw: random() };
}

/** Give a rig that was built without them its helper joints, and bend an elbow. */
export function helpers() {
  const dims = people.humanoidDims({ height: 1.7 });
  const rig = people.buildHumanoidRig(dims);
  const extra = people.attachHumanoidHelpers(rig.root, dims);
  rig.bones.lowerArmL.rotation.x = -1.2;
  extra.update();
  return { joints: extra.list.length };
}

/** Body shapes of ordinary size, for a guard that keeps the hands out of a model nobody measured. */
export function handRoom() {
  const capsules = people.defaultBodyCapsules();
  return capsules.map(({ boneName, rx, rz }) => ({ boneName, wide: rx * 2, deep: rz * 2 }));
}

/** Give somebody a lantern and put it down again. A hat works the same: `wear(hat, { place: 'crown', band: 0.2 })`. */
export function dressing() {
  const { root } = people.buildHumanoidRig(people.humanoidDims());
  const wardrobe = new people.Wardrobe(root);
  const lantern = new Object3D(), ground = new Object3D();
  wardrobe.hold(lantern, 'R', { thick: 0.02, hangs: true });
  // once a frame, after the body has moved
  wardrobe.update(1 / 60);
  const inHand = wardrobe.held('R') === lantern;
  wardrobe.takeOff(lantern, ground);
  return { inHand, free: wardrobe.held('R') === undefined, fingers: wardrobe.hasFingers };
}
