/** The bones of the people in the game, for whatever moves them (`bodySkeleton`, `BODY`). */
import type * as THREE from 'three/webgpu';
import { AnimSkeleton } from '../../../src/animation/index';
import { HUMANOID_BODY } from '../../../src/kits/characters/index';

/** Which bones do what, and how far a shoe goes behind and ahead of its ankle, m. */
export const BODY = { ...HUMANOID_BODY, shoe: [0.07, 0.17] } as const;

/**
 * The bones of a model from `root` down, without the ones that only hold a weapon or move the face and the fingers.
 * Nor are its body parts bones: a model straight from its file has them among its joints, and one that is drawn in a
 * single piece, or a rig nobody sees, doesn't. All of them must give the same skeleton.
 */
export function bodySkeleton(model: THREE.Object3D): AnimSkeleton {
  const root = model.name === 'root' ? model : model.getObjectByName('root');
  if (!root) throw new RangeError('This model has no bones');
  const all = AnimSkeleton.from(root), parts = new Set<string>();
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.add(o.name); });
  return new AnimSkeleton(all.names.flatMap((name, i) => (parts.has(name) || /^(grip|face_|index|finger|thumb)/.test(name) ? [] : [{
    name, parent: all.parents[i] < 0 ? null : all.names[all.parents[i]],
    position: [all.rest[i * 7], all.rest[i * 7 + 1], all.rest[i * 7 + 2]] as [number, number, number],
    rotation: [all.rest[i * 7 + 3], all.rest[i * 7 + 4], all.rest[i * 7 + 5], all.rest[i * 7 + 6]] as [number, number, number, number],
  }])));
}
