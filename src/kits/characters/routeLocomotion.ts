import { AnimationMixer, CatmullRomCurve3, MathUtils, Quaternion, Vector3, type Object3D } from 'three';
import { setWorldQuat, solveTwoBone } from '../../assets/humanoid/pose';
import type { HumanoidAsset, HumanoidRig } from '../../assets/humanoid/index';

export interface WalkingRoute {
  /** Ordered points on a clear, rounded walking line in the XZ plane. */
  readonly points: readonly { x: number; z: number }[];
  /** Static walkable height in metres, including both sides of each stair edge. */
  heightAt(x: number, z: number): number;
  /** Desired distance between alternating footfalls. Default 0.45 m at standard stature. */
  stepLength?: number;
  /** Cruise speed in metres per second. */
  speed?: number;
}

const up = new Vector3(0, 1, 0);
const across = new Vector3(1, 0, 0);
const ease = (v: number) => MathUtils.smoothstep(v, 0, 1);
const halfStance = 0.56;

// Integral of smoothstep, with one step of acceleration and one step of braking.
function travel(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return t - 0.5;
  return t ** 3 * (1 - t * 0.5);
}

interface Contact {
  step: number;
  sole: Vector3;
  rotation: Quaternion;
  swingHeight: number;
}

/**
 * Drive an unscaled actor group directly under a scene, with the rig as its child.
 * The route is a static animation plan. It does not apply forces, detect moving
 * obstacles, or search for a path through the environment.
 */
export function createRouteLocomotion(
  actor: Object3D,
  rig: HumanoidRig,
  asset: HumanoidAsset,
  route: WalkingRoute,
) {
  if (rig.root.parent !== actor) throw new Error('Attach the rig directly to its walking group');
  const { dims } = asset;
  const h = dims.h,
    stride = route.stepLength ?? 0.45 * h,
    cruise = route.speed ?? h;
  if (!(stride >= 0.25 * h && stride <= 0.55 * h && cruise > 0 && cruise <= stride * 3))
    throw new RangeError('Walking route requires a 0.25–0.55 m scaled step and at most 3 steps per second');
  const points = route.points.map(({ x, z }) => new Vector3(x, 0, z));
  if (
    points.length < 2 ||
    points.some((p, i) => !Number.isFinite(p.x + p.z) || (i > 0 && p.equals(points[i - 1])))
  )
    throw new RangeError('Expected distinct consecutive finite route points');
  const curve = new CatmullRomCurve3(points);
  curve.arcLengthDivisions = Math.max(200, points.length * 64);
  const length = curve.getLength();
  if (!Number.isFinite(length) || length < stride) throw new RangeError('Route is shorter than one step');
  const count = Math.ceil(length / stride - 1e-8);
  if (count > 4096) throw new RangeError('Split routes longer than 4096 steps into shorter plans');
  const stepSize = length / count;
  const cadence = Math.min(3, cruise / stepSize);
  const duration = (count + 2) / cadence;
  if (!Number.isFinite(duration)) throw new RangeError('Expected a finite walking duration');
  const b = rig.bones;

  function height(x: number, z: number) {
    const y = route.heightAt(x, z);
    if (!Number.isFinite(y)) throw new RangeError('Non-finite walking surface');
    return y;
  }

  function contact(step: number, side: number): Contact {
    const u = MathUtils.clamp(step / count, 0, 1);
    const dir = curve.getTangentAt(u);
    const sole = curve.getPointAt(u);
    const hip = dims.offsets.thighL.x * side;
    sole.x += dir.z * hip;
    sole.z -= dir.x * hip;

    // Slide the planned landing fore/aft if the shoe would straddle a riser.
    // Slope is measured under the footprint, separately from the route heading.
    const sample = (s: number, lateral = 0) =>
      height(sole.x + dir.x * s + dir.z * lateral, sole.z + dir.z * s - dir.x * lateral);
    let best = Infinity,
      shift = 0,
      pitch = 0,
      roll = 0;
    for (const offset of [0, -0.04, 0.04, -0.08, 0.08]) {
      const mid = offset * h;
      const y = sample(mid);
      const slope = (sample(mid + 0.04 * h) - sample(mid - 0.04 * h)) / (0.08 * h);
      const bank = (sample(mid, 0.04 * h) - sample(mid, -0.04 * h)) / (0.08 * h);
      const error =
        Math.abs(sample(mid - 0.07 * h) - y + slope * 0.07 * h) +
        Math.abs(sample(mid + 0.19 * h) - y - slope * 0.19 * h);
      const score = error + 0.08 * Math.abs(mid);
      if (score < best) {
        best = score;
        shift = mid;
        pitch = slope;
        roll = bank;
      }
    }
    if (best > 0.035 * h || Math.max(Math.abs(pitch), Math.abs(roll)) > 0.45)
      throw new RangeError('No supported landing near step ' + step);
    sole.addScaledVector(dir, shift);
    sole.y = height(sole.x, sole.z);
    const normal = new Vector3(-dir.x * pitch - dir.z * roll, 1, -dir.z * pitch + dir.x * roll).normalize();
    const heading = new Quaternion().setFromAxisAngle(up, Math.atan2(dir.x, dir.z));
    const rotation = new Quaternion().setFromUnitVectors(up, normal).multiply(heading);
    return { step, sole, rotation, swingHeight: sole.y };
  }

  const steps = Array.from({ length: count + 3 }, (_, i) => contact(i - 1, i % 2 ? 1 : -1));
  for (let i = 1; i < steps.length; i++) {
    const current = steps[i];
    if (Math.abs(current.sole.y - steps[i - 1].sole.y) > h * 0.2)
      throw new RangeError('Step exceeds walking height at ' + current.step);
    if (i < 2) continue;
    const from = steps[i - 2];
    let top = Math.max(from.sole.y, current.sole.y);
    for (let k = 1; k < 12; k++) {
      top = Math.max(
        top,
        height(
          MathUtils.lerp(from.sole.x, current.sole.x, k / 12),
          MathUtils.lerp(from.sole.z, current.sole.z, k / 12),
        ),
      );
    }
    if (top - Math.max(from.sole.y, current.sole.y) > 0.2 * h)
      throw new RangeError('Obstacle exceeds walking height at ' + current.step);
    from.swingHeight = top + 0.098 * h;
  }

  const clips = ['Idle', 'Walk'].map((name) => {
    const clip = asset.clips.find((c) => c.name === name);
    if (!clip) throw new Error('Missing walking clip ' + name);
    return clip;
  });
  b.hips.position.copy(dims.offsets.hips);
  const mixer = new AnimationMixer(rig.root);
  const actions = clips.map((clip) => mixer.clipAction(clip).play());
  // The mixer skips writes to unchanged tracks. Restore the authored rotations
  // before each sample so turn anticipation and IK never compound across strides.
  const overlays = [b.head, b.chest, b.thighL, b.shinL, b.footL, b.thighR, b.shinR, b.footR].map((bone) => ({
    bone,
    authored: bone.quaternion.clone(),
  }));
  const dir = new Vector3(),
    look = new Vector3(),
    pos = new Vector3(),
    offset = new Vector3(),
    pole = new Vector3();
  const legs = [b.thighL, b.thighR].map((thigh, i) => ({
    thigh,
    shin: i ? b.shinR : b.shinL,
    foot: i ? b.footR : b.footL,
    target: new Vector3(),
    orient: new Quaternion(),
    planted: true,
  }));
  let elapsed = 0,
    distance = 0,
    speed = 0,
    yaw = 0,
    disposed = false;

  // Anticipate the lower support during a descent and keep bend in the trailing knee uphill.
  function crouch(j: number) {
    const y = steps[j + 1].sole.y;
    const next = steps[j + 2].sole.y - y,
      previous = y - steps[j].sole.y;
    return Math.max(0, -next * 0.72, -previous * 0.72, next * 0.32, previous * 0.32);
  }

  // A monotone cubic follows long ramps at steady vertical speed. Its tangent
  // vanishes at a crest to avoid overshooting the top or bottom of a staircase.
  function slope(j: number) {
    const y = steps[j + 1].sole.y;
    const rise = y - steps[j].sole.y;
    const next = steps[j + 2].sole.y - y;
    return rise * next > 0 ? (2 * rise * next) / (rise + next) : 0;
  }

  function sample() {
    const t = elapsed * cadence - 0.5;
    const weight = ease(t) - ease(t - count);
    const progress = MathUtils.clamp(travel(t) - travel(t - count), 0, count);
    distance = stepSize * progress;
    speed = stepSize * cadence * weight;
    const u = progress / count;
    curve.getPointAt(u, pos);
    curve.getTangentAt(u, dir);
    yaw = Math.atan2(dir.x, dir.z);
    const k = Math.min(Math.floor(progress), count - 1);
    const start = steps[k + 1],
      end = steps[k + 2];
    // Interpolate the support line instead of jumping the root onto the next stair.
    const fraction = progress - k;
    pos.y =
      MathUtils.lerp(start.sole.y, end.sole.y, ease(fraction)) +
      fraction * (1 - fraction) * ((1 - fraction) * slope(k) - fraction * slope(k + 1));
    actor.position.copy(pos);
    actor.rotation.set(0, yaw, 0);
    actions[0].time = elapsed % clips[0].duration;
    actions[1].time = ((t + 2) % 2) * 0.5 * clips[1].duration;
    actions[0].setEffectiveWeight(1 - weight);
    actions[1].setEffectiveWeight(weight);
    for (const { bone, authored } of overlays) bone.quaternion.copy(authored);
    mixer.update(0);
    for (const { bone, authored } of overlays) authored.copy(bone.quaternion);

    // Lead a bend with the gaze and shoulders. Keep the head level during the turn.
    curve.getTangentAt(Math.min(1, u + (0.68 * h) / length), look);
    const turn = MathUtils.clamp(Math.atan2(look.x * dir.z - look.z * dir.x, look.dot(dir)), -0.55, 0.55) * weight;
    b.chest.rotateY(turn * 0.3);
    b.head.rotateY(turn * 0.65);
    const effort = MathUtils.lerp(crouch(k), crouch(k + 1), ease(progress - k));
    const lift = (0.012 + weight * (0.034 + 0.013 * Math.cos(2 * Math.PI * t))) * h + effort;
    rig.root.position.set(0.024 * h * weight * Math.cos(Math.PI * (t - 0.5)), -lift, 0);

    // Assign contacts by absolute phase, including after a skipped frame.
    let lowerBy = 0;
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const first = i === 0 ? 1 : 0;
      // Left and right contacts alternate. The initial pair precedes the first step.
      const through = t + 0.5 + halfStance;
      const index = first + 2 * Math.max(0, Math.floor((through - first) / 2));
      const from = steps[index],
        to = steps[index + 2];
      const delta = t - 0.5 - from.step;
      leg.planted = !to || delta <= halfStance;
      const tilt = 0.27;
      let pitch = 0;
      leg.target.copy(from.sole);
      leg.orient.copy(from.rotation);
      if (leg.planted) {
        if (from.step > 0 && from.step <= count) pitch -= 0.105 * (1 - ease((delta + halfStance) / 0.21));
        if (to) pitch += tilt * ease((delta - 0.22) / (halfStance - 0.22));
      } else {
        const swing = (delta - halfStance) / (2 - 2 * halfStance);
        const move = ease((swing - 0.15) / 0.77);
        leg.target.lerp(to.sole, move);
        // Lift before travelling over a riser. Descend after clearing the far edge.
        const rise = to.sole.y > from.sole.y;
        const arch = Math.sin(Math.PI * swing) ** 2;
        leg.target.y =
          MathUtils.lerp(from.sole.y, to.sole.y, ease((swing - (rise ? 0 : 0.44)) / (rise ? 0.49 : 0.56))) +
          arch * (from.swingHeight - Math.max(from.sole.y, to.sole.y));
        leg.orient.slerp(to.rotation, move);
        pitch = MathUtils.lerp(tilt, to.step > count ? 0 : -0.105, ease(swing));
      }
      // Move the ankle about the grounded heel/toe while the sole rolls.
      const pivot = (pitch > 0 ? 0.175 : -0.043) * (0.7 + 0.3 * h);
      const sin = Math.sin(pitch),
        cos = Math.cos(pitch);
      offset.set(0, dims.ankle * cos + pivot * sin, pivot * (1 - cos) + dims.ankle * sin);
      leg.target.add(offset.applyQuaternion(leg.orient));
      leg.orient.multiply(rotation.setFromAxisAngle(across, pitch));

      // Keep enough bend in both knees at double support. Moving the pelvis
      // down first avoids sliding a planted foot to satisfy an unreachable IK target.
      leg.thigh.getWorldPosition(offset);
      offset.sub(leg.target);
      const reach = (dims.thigh + dims.shin) * 0.989;
      const maxRise = Math.sqrt(Math.max(0, reach * reach - offset.x * offset.x - offset.z * offset.z));
      lowerBy = Math.max(lowerBy, offset.y - maxRise);
    }
    rig.root.position.y -= lowerBy;
    for (const leg of legs) {
      pole.copy(dir);
      solveTwoBone(leg.thigh, leg.shin, leg.foot, leg.target, pole);
      setWorldQuat(leg.foot, leg.orient);
    }
  }
  const rotation = new Quaternion();
  sample();
  return {
    update(dt: number) {
      if (disposed || !Number.isFinite(dt) || dt <= 0 || elapsed === duration) return;
      elapsed = Math.min(duration, elapsed + dt);
      if (duration - elapsed < 1e-9) elapsed = duration;
      sample();
    },
    report() {
      return {
        elapsed,
        duration,
        speed,
        distance,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw,
        leftPlanted: legs[0].planted,
        rightPlanted: legs[1].planted,
        done: elapsed === duration,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(rig.root);
    },
  };
}
