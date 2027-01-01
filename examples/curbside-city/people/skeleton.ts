/** The bones of the people in the game, for whatever moves them (`bodySkeleton`, `BODY`). */
import type * as THREE from 'three/webgpu';
import { AnimSkeleton } from '../../../src/animation/index';
import { HUMANOID_HELPER_NAMES } from '../../../src/assets/humanoid/helpers';
import { HUMANOID_BODY } from '../../../src/kits/characters/index';

const HELPER_NAMES = new Set<string>(HUMANOID_HELPER_NAMES);

/** Which bones do what, and how far a shoe goes behind and ahead of its ankle, m. */
export const BODY = { ...HUMANOID_BODY, shoe: [0.07, 0.17] } as const;

/** The bones of a model from `root` down, without weapon grips or procedural helper bones. */
export function bodySkeleton(model: THREE.Object3D): AnimSkeleton {
  const root = model.name === 'root' ? model : model.getObjectByName('root');
  if (!root) throw new RangeError('This model has no bones');
  const all = AnimSkeleton.from(root);
  return new AnimSkeleton(all.names.flatMap((name, i) => (name.startsWith('grip') || HELPER_NAMES.has(name) ? [] : [{
    name, parent: all.parents[i] < 0 ? null : all.names[all.parents[i]],
    position: [all.rest[i * 7], all.rest[i * 7 + 1], all.rest[i * 7 + 2]] as [number, number, number],
    rotation: [all.rest[i * 7 + 3], all.rest[i * 7 + 4], all.rest[i * 7 + 5], all.rest[i * 7 + 6]] as [number, number, number, number],
  }])));
}
