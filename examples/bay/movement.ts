import { AnimationMixer, MathUtils, Quaternion, Vector3 } from 'three';
import { solveTwoBone, setWorldQuat, type HumanoidAsset, type HumanoidRig } from '../../src/kits/characters/index';

const WALK = 1.2;
const JOG = 2.6;
const DURATION = 10.5;
const ramp = (t: number) => MathUtils.smoothstep(t, 0, 1);

// Integral of a one-second smoothstep. Distance, cadence and speed all share this clock.
function integral(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return t - 0.5;
  return t * t * t * (1 - 0.5 * t);
}

const jogTime = (t: number) => integral(t - 3.5) - integral(t - 7.5);
const cycles = (t: number) => t + 0.5 * jogTime(t);
const distanceAt = (t: number) => WALK * (integral(t - 0.5) - integral(t - 8.5)) + (JOG - WALK) * jogTime(t);

// Each anchor marks mid-stance. Walking has brief double support, jogging brief flight.
// Plan footsteps once, so frame drops cannot shift the point where a shoe meets the ground.
function planFoot(first: number) {
  const anchors = [];
  for (let center = first - 1; center < cycles(DURATION) + 2; center++) {
    let lo = 0,
      hi = DURATION;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (cycles(mid) < center) lo = mid;
      else hi = mid;
    }
    const jog = ramp(hi - 3.5) - ramp(hi - 7.5);
    const half = 0.27 - 0.1 * jog;
    // Land just behind mid-stance to leave knee flexion when slowing from the jog.
    // Feet start and finish together, including the first and last half strides.
    const z = hi < 0.8 ? 0 : hi > 9.2 ? distanceAt(DURATION) : distanceAt(hi - 0.032);
    anchors.push({ start: center - half, end: center + half, z });
  }
  return anchors;
}

const left = planFoot(0.25),
  right = planFoot(0.75);

function phase(t: number) {
  if (t < 0.5) return 'Ready';
  if (t < 3.5) return 'Walk';
  if (t < 7.5) return 'Jog';
  if (t < 8.5) return 'Slow down';
  if (t < 9.5) return 'Stop';
  return 'Standing';
}

/**
 * Timed flat-ground gait study. The caller moves the unscaled parent along its
 * local +Z by report().distance from the start. This animation owns the rig
 * until dispose(). It does not drive physics or contribute to DMS scores.
 */
export function createMovement(rig: HumanoidRig, asset: HumanoidAsset) {
  const { dims } = asset;
  const b = rig.bones;
  const clips = ['Idle', 'Walk', 'Run'].map((name) => {
    const clip = asset.clips.find((c) => c.name === name);
    if (!clip) throw new Error('Missing movement clip ' + name);
    return clip;
  });
  // Physics poses translate the hips. The locomotion clips only key the root position.
  b.hips.position.copy(dims.offsets.hips);
  const mixer = new AnimationMixer(rig.root);
  const actions = clips.map((clip) => mixer.clipAction(clip).play());
  const target = new Vector3(),
    pole = new Vector3(),
    facing = new Quaternion();
  const pitchAxis = new Vector3(1, 0, 0),
    shoe = new Quaternion();
  let elapsed = 0,
    speed = 0,
    distance = 0,
    disposed = false;

  function leg(steps: typeof left, cycle: number, jog: number, moving: number) {
    const isLeft = steps === left;
    const thigh = isLeft ? b.thighL : b.thighR;
    const shin = isLeft ? b.shinL : b.shinR;
    const foot = isLeft ? b.footL : b.footR;
    let index = 0;
    while (steps[index + 1].start <= cycle) index++;
    const stance = steps[index],
      next = steps[index + 1];
    const u = (cycle - stance.start) / (stance.end - stance.start);
    let z = stance.z,
      clearance = 0;
    const toeOff = 0.38 + 0.22 * jog,
      heelStrike = -0.16;
    let pitch = heelStrike * (1 - ramp(u / 0.22)) + toeOff * ramp((u - 0.65) / 0.35);
    if (cycle > stance.end) {
      const swing = (cycle - stance.end) / (next.start - stance.end);
      const arc = Math.sin(Math.PI * swing) ** 2;
      clearance = arc * (0.064 + 0.098 * jog);
      pitch = MathUtils.lerp(toeOff, heelStrike, ramp(swing));
      z = MathUtils.lerp(stance.z, next.z, ramp(swing));
    }
    pitch *= moving;
    // Rotate about the heel or the ball of the shoe, keeping that point fixed on the floor.
    const pivot = (pitch > 0 ? 0.175 : -0.043) * (0.7 + 0.3 * dims.h);
    const sin = Math.sin(pitch),
      cos = Math.cos(pitch);
    target.set(
      thigh.position.x,
      dims.ankle * cos + pivot * sin + clearance * moving * dims.h,
      z * dims.h - distance + pivot * (1 - cos) + dims.ankle * sin,
    );
    if (rig.root.parent) rig.root.parent.localToWorld(target);
    pole.set(isLeft ? 0.07 : -0.07, 0, 1).applyQuaternion(facing);
    solveTwoBone(thigh, shin, foot, target, pole);
    setWorldQuat(foot, shoe.setFromAxisAngle(pitchAxis, pitch).premultiply(facing));
  }

  function sample() {
    const moving = ramp(elapsed - 0.5) - ramp(elapsed - 8.5);
    const jog = ramp(elapsed - 3.5) - ramp(elapsed - 7.5);
    speed = dims.h * (moving * WALK + jog * (JOG - WALK));
    distance = dims.h * distanceAt(elapsed);
    const cycle = cycles(elapsed);
    // Sample the supplied clips in phase for facing, counter-rotation, arm swing and breathing.
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      action.time = i === 0 ? elapsed % clips[i].duration : (cycle % 1) * clips[i].duration;
      action.setEffectiveWeight(i === 0 ? 1 - moving : i === 1 ? moving - jog : jog);
    }
    mixer.update(0);
    // Allow knee flexion at landing, limiting vertical motion to a few centimetres per step.
    const rise = Math.cos(cycle * 4 * Math.PI);
    rig.root.position.set(
      0.018 * moving * Math.sin(cycle * 2 * Math.PI) * dims.h,
      -(0.009 + moving * (0.036 + 0.016 * rise) + jog * (0.034 - 0.021 * rise)) * dims.h,
      0,
    );
    if (rig.root.parent) rig.root.parent.getWorldQuaternion(facing);
    else facing.identity();
    leg(left, cycle, jog, moving);
    leg(right, cycle, jog, moving);
  }

  sample();
  return {
    update(dt: number) {
      if (disposed || elapsed === DURATION || !Number.isFinite(dt) || dt <= 0) return;
      elapsed = Math.min(DURATION, elapsed + dt);
      if (DURATION - elapsed < 1e-9) elapsed = DURATION;
      sample();
    },
    report() {
      return { elapsed, speed, distance, phase: phase(elapsed), done: elapsed === DURATION };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(rig.root);
    },
  };
}
