import { Quaternion, Vector3 } from 'three';
/** Strictly increasing speed thresholds. Adjacent clips share unit weight. */
export function blendWeights(keys: readonly number[], value: number) {
  if (
    !keys.length ||
    !Number.isFinite(value) ||
    keys.some((k, i) => !Number.isFinite(k) || (i > 0 && keys[i - 1] >= k))
  )
    throw RangeError('Invalid blend axis');
  const w = keys.map(() => 0 as number),
    i = keys.findIndex((k) => k >= value);
  if (i <= 0) w[i === 0 ? 0 : w.length - 1] = 1;
  else {
    w[i] = (value - keys[i - 1]) / (keys[i] - keys[i - 1]);
    w[i - 1] = 1 - w[i];
  }
  return w;
}
/**
 * Frame-rate-independent exponential transition between normalized weight vectors.
 * Uses `alpha = 1 - exp(-dt / blendDuration)`. A `blendDuration` of `0` snaps to `target`.
 */
export function smoothBlendWeights(
  current: readonly number[],
  target: readonly number[],
  dt: number,
  blendDuration: number,
): number[] {
  if (!current.length || current.length !== target.length)
    throw RangeError('Invalid blend weight vectors');
  if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(blendDuration) || blendDuration < 0)
    throw RangeError('Invalid blend timing');
  let targetSum = 0;
  for (let i = 0; i < target.length; i++) {
    if (!Number.isFinite(current[i]) || !Number.isFinite(target[i]) || target[i] < 0)
      throw RangeError('Invalid blend weight');
    targetSum += target[i];
  }
  if (targetSum <= 0) throw RangeError('Target weights must sum above zero');
  const normalizedTarget = target.map((v) => v / targetSum);
  if (blendDuration === 0) return normalizedTarget;
  const alpha = 1 - Math.exp(-dt / blendDuration);
  const blended = new Array<number>(target.length);
  let sum = 0;
  for (let i = 0; i < target.length; i++) {
    const v = Math.max(0, current[i]) + (normalizedTarget[i] - Math.max(0, current[i])) * alpha;
    blended[i] = v;
    sum += v;
  }
  if (sum <= 0) return normalizedTarget;
  return blended.map((v) => v / sum);
}
/**
 * Returns a unit bend direction orthogonal to `target - root`.
 * Falls back to `previousBend` (or a world axis) on collinear/zero-length singularities,
 * and prevents hemisphere flips relative to `previousBend`.
 */
export function stabilizePole(
  root: Vector3,
  target: Vector3,
  pole: Vector3,
  previousBend?: Vector3 | null,
): Vector3 {
  const axis = target.clone().sub(root);
  if (axis.lengthSq() < 1e-12) axis.set(1, 0, 0);
  else axis.normalize();
  const projected = pole.clone().sub(root);
  projected.addScaledVector(axis, -projected.dot(axis));
  if (previousBend && previousBend.lengthSq() > 1e-12) {
    const prev = previousBend.clone();
    prev.addScaledVector(axis, -prev.dot(axis));
    if (prev.lengthSq() > 1e-12) {
      prev.normalize();
      if (projected.lengthSq() < 1e-8) return prev;
      projected.normalize();
      if (projected.dot(prev) < 0) projected.negate();
      return projected;
    }
  }
  if (projected.lengthSq() < 1e-12) {
    projected.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.9) projected.set(0, 0, 1);
    projected.addScaledVector(axis, -projected.dot(axis));
  }
  return projected.normalize();
}
/**
 * Clamps `target` rotation to stay within `maxAngleRad` radians of `rest` (shortest arc).
 * Returns a normalized quaternion without mutating inputs.
 */
export function constrainOrientation(
  target: Quaternion,
  rest: Quaternion,
  maxAngleRad: number,
): Quaternion {
  if (!Number.isFinite(maxAngleRad) || maxAngleRad < 0)
    throw RangeError('Invalid orientation limit');
  const qTarget = target.clone();
  const qRest = rest.clone();
  if (qTarget.lengthSq() < 1e-12 || qRest.lengthSq() < 1e-12)
    throw RangeError('Invalid quaternion');
  qTarget.normalize();
  qRest.normalize();
  if (maxAngleRad === 0) return qRest;
  const dot = qRest.dot(qTarget);
  if (dot < 0) {
    qTarget.set(-qTarget.x, -qTarget.y, -qTarget.z, -qTarget.w);
  }
  const clampedDot = Math.min(1, Math.max(-1, qRest.dot(qTarget)));
  const angle = 2 * Math.acos(clampedDot);
  if (angle <= maxAngleRad || angle < 1e-9) return qTarget;
  return qRest.slerp(qTarget, maxAngleRad / angle).normalize();
}
export interface ConstrainedTwoBoneOptions {
  previousBend?: Vector3 | null;
  targetOrientation?: Quaternion;
  restOrientation?: Quaternion;
  maxAngleRad?: number;
}
export interface ConstrainedTwoBoneResult {
  joint: Vector3;
  end: Vector3;
  bend: Vector3;
  orientation?: Quaternion;
  clamped: boolean;
  reachRatio: number;
}
/** Position-only IK. Pole is a point in the same coordinate frame as root. */
export function solveTwoBone(root: Vector3, target: Vector3, pole: Vector3, a: number, b: number) {
  if (![a, b].every((v) => Number.isFinite(v) && v > 0)) throw RangeError('Invalid length');
  const axis = target.clone().sub(root),
    requested = axis.length();
  if (requested === 0) axis.set(1, 0, 0);
  else axis.normalize();
  const d = Math.max(Math.abs(a - b), Math.min(a + b, requested));
  const along = d === 0 ? 0 : (d * d + a * a - b * b) / (2 * d);
  const bend = pole.clone().sub(root).addScaledVector(axis, -pole.clone().sub(root).dot(axis));
  if (bend.lengthSq() < 1e-12) {
    bend.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.9) bend.set(0, 0, 1);
    bend.addScaledVector(axis, -bend.dot(axis));
  }
  const joint = root
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - along * along)));
  return { joint, end: root.clone().addScaledVector(axis, d) };
}
/**
 * Two-bone IK with pole stabilization, reach diagnostics, and optional orientation cone limit.
 */
export function solveTwoBoneConstrained(
  root: Vector3,
  target: Vector3,
  pole: Vector3,
  upperLength: number,
  lowerLength: number,
  options: ConstrainedTwoBoneOptions = {},
): ConstrainedTwoBoneResult {
  if (![upperLength, lowerLength].every((v) => Number.isFinite(v) && v > 0))
    throw RangeError('Invalid length');
  const requested = target.distanceTo(root);
  const minReach = Math.abs(upperLength - lowerLength);
  const maxReach = upperLength + lowerLength;
  const clamped = requested < minReach - 1e-9 || requested > maxReach + 1e-9;
  const bend = stabilizePole(root, target, pole, options.previousBend);
  const pose = solveTwoBone(root, target, root.clone().add(bend), upperLength, lowerLength);
  let orientation: Quaternion | undefined;
  if (options.targetOrientation) {
    if (options.restOrientation && options.maxAngleRad !== undefined) {
      orientation = constrainOrientation(
        options.targetOrientation,
        options.restOrientation,
        options.maxAngleRad,
      );
    } else {
      orientation = options.targetOrientation.clone();
      if (orientation.lengthSq() < 1e-12) throw RangeError('Invalid quaternion');
      orientation.normalize();
    }
  }
  return {
    joint: pose.joint,
    end: pose.end,
    bend,
    ...(orientation ? { orientation } : {}),
    clamped,
    reachRatio: requested / maxReach,
  };
}
/** Combined longitudinal and lateral force within a wheel's friction circle, in N. */
export function limitGrip(longitudinal: number, lateral: number, normal: number, mu: number) {
  if (![longitudinal, lateral, normal, mu].every(Number.isFinite) || mu < 0)
    throw RangeError('Invalid tire input');
  const force = Math.hypot(longitudinal, lateral),
    limit = Math.max(0, normal) * mu;
  if (!limit) return [0, 0];
  const ratio = force > limit ? limit / force : 1;
  return [longitudinal * ratio, lateral * ratio];
}
