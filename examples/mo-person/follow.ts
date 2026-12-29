import * as T from 'three/webgpu';
import { HUMANOID_BONES, type HumanoidRig } from '../../src/assets/humanoid/rig';

// Extra joints are private to this costume. The standard rig and both
// grip sockets remain available to the game.
export const joints = [
  ...HUMANOID_BONES,
  'tail',
  'locks',
  'front',
  'back',
  'bamboo',
  'leaf',
  'fingers',
  'eyes',
  'smile',
  'brows',
  'hem',
] as const;
export type Joint = (typeof joints)[number];
export function followers(rig: HumanoidRig, close: boolean) {
  const b = rig.bones;
  function joint(name: Joint, parent: T.Object3D, x: number, y: number, z: number) {
    const bone = new T.Bone();
    bone.name = name;
    parent.add(bone);
    bone.position.copy(parent.worldToLocal(new T.Vector3(x, y, z)));
    return bone;
  }
  function socket(name: Joint, grip: T.Object3D) {
    const bone = new T.Bone();
    bone.name = name;
    bone.position.copy(grip.position);
    grip.parent!.add(bone);
    return bone;
  }
  const size = close ? 1 : 1.12;
  const back = joint('back', b.hips, 0, 0.86, -0.1);
  const extra = {
    tail: joint('tail', b.head, 0, 1.4 + 0.12 * size, -0.14 * size),
    locks: joint('locks', b.head, 0, 1.45, 0.06),
    front: joint('front', b.hips, 0, 0.86, 0.1),
    back,
    hem: joint('hem', back, 0, 0.658, -0.15),
    bamboo: socket('bamboo', rig.gripR),
    leaf: socket('leaf', rig.gripL),
    eyes: joint('eyes', b.head, 0, 1.4 + 0.011 * size, 0.095 * size),
    smile: joint('smile', b.head, 0, 1.4 - 0.044 * size, 0.096 * size),
    brows: joint('brows', b.head, 0, 1.4 + 0.038 * size, 0.095 * size),
    fingers: joint('fingers', b.handL, 0.198, 0.697, 0),
  };
  rig.root.updateMatrixWorld(true);
  return extra;
}
export type Followers = ReturnType<typeof followers>;
