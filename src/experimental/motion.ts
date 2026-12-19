import { Vector3 } from 'three';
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
