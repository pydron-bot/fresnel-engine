/** The arithmetic behind bent limbs (`src/assets/humanoid/ik.ts`), for `pose.ts`, `stance.ts` and `moves.ts`. */
import * as THREE from 'three';

const _to = new THREE.Vector3();
const _bend = new THREE.Vector3();

/**
 * Where the middle joint of a two-bone chain goes: `from` its root, bones `l1` and `l2` long, bent toward `pole`. Brings
 * `target` within reach when it isn't. `bend` receives the unit direction the joint sticks out in.
 */
export function twoBoneJoint(l1: number, l2: number, from: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, out: THREE.Vector3, bend = _bend): THREE.Vector3 {
  _to.subVectors(target, from);
  const raw = _to.length();
  const d = THREE.MathUtils.clamp(raw, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995);
  if (raw > 1e-6) _to.multiplyScalar(1 / raw);
  else _to.set(0, -1, 0);
  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  bend.copy(pole).addScaledVector(_to, -pole.dot(_to));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(_to, -_to.z);
  bend.normalize();
  target.copy(from).addScaledVector(_to, d);
  return out.copy(from).addScaledVector(_to, l1 * cosA).addScaledVector(bend, l1 * sinA);
}

const _ax = new THREE.Vector3();
const _ay = new THREE.Vector3();
const _az = new THREE.Vector3();
const _am = new THREE.Matrix4();

/** The rotation whose +Y runs along `along` and whose +Z leans toward `toward` (neither need be unit, nor square to the other). */
export function axesQuat(along: ArrayLike<number>, toward: ArrayLike<number>, out = new THREE.Quaternion()): THREE.Quaternion {
  _ay.set(along[0], along[1], along[2]).normalize();
  _az.set(toward[0], toward[1], toward[2]);
  _az.addScaledVector(_ay, -_az.dot(_ay));
  // Parallel: any square direction will do.
  if (_az.lengthSq() < 1e-10) _az.set(Math.abs(_ay.x) < 0.9 ? 1 : 0, Math.abs(_ay.x) < 0.9 ? 0 : 1, 0).addScaledVector(_ay, Math.abs(_ay.x) < 0.9 ? -_ay.x : -_ay.y);
  _az.normalize();
  _ax.crossVectors(_ay, _az);
  return out.setFromRotationMatrix(_am.makeBasis(_ax, _ay, _az));
}
