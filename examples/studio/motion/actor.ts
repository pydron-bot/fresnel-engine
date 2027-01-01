import { Group, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { AnimationStateMachine } from '../../../src/animation/stateMachine';
import { AnimCharacter } from '../../../src/animation';
import { HUMANOID_BODY } from '../../../src/kits/characters/animatedPerson';
import {
  buildHumanoidBody,
  buildHumanoidRig,
  mergeRigidParts,
  type HumanoidSlot,
} from '../../../src/assets/humanoid';
import { dims, motions, type MotionFile } from './document';

const palette: Record<HumanoidSlot, number> = {
  hair: 0x30212b,
  skin: 0xcd8259,
  shirt: 0x13817c,
  pants: 0x273348,
  accent: 0xee723b,
  shoes: 0x181c24,
  badge: 0xf7c55c,
  lens: 0x252d41,
};

/** The same rig and library in the editor, timeline and game. */
export function person(file: MotionFile) {
  const rig = buildHumanoidRig(dims);
  const model = new Group().add(rig.root);
  const materials = new Map<string, MeshStandardMaterial>();
  const parts = buildHumanoidBody('Walker', { jacket: true, ponytail: true, wristCuffs: true }, dims);
  for (const part of parts) {
    if (part.lod || part.variant !== undefined) continue;
    const vertexColors = !!part.geometry.getAttribute('color');
    const id = part.slot + vertexColors;
    if (!materials.has(id))
      materials.set(
        id,
        new MeshStandardMaterial({ color: palette[part.slot], roughness: 0.82, vertexColors }),
      );
    materials.get(id)!.userData.slot = part.slot;
    const mesh = new Mesh(part.geometry, materials.get(id)!);
    mesh.name = part.name;
    rig.bones[part.bone].add(mesh);
  }
  const skin = mergeRigidParts(model);
  for (const part of parts) part.geometry.dispose();
  const { bones, animator } = AnimationStateMachine.fromGraph(model, motions(file), file);
  const body = new AnimCharacter(animator, { body: HUMANOID_BODY });
  const step = (dt: number) => {
    body.update(dt);
    body.write(model, bones);
  };
  step(0);
  return {
    model,
    skin,
    body,
    animator,
    // Parameter names come from a file. Animator.set checks the name and value kind at runtime.
    set: animator.set.bind(animator) as (name: string, value: number | boolean) => void,
    step,
    dispose() {
      model.removeFromParent();
      for (const m of materials.values()) m.dispose();
      for (const mesh of skin) mesh.geometry.dispose();
      skin[0]?.skeleton.dispose();
    },
  };
}
export function restPerson(file: MotionFile, parent: Object3D) {
  const actor = person(file);
  parent.add(actor.model);
  return actor.dispose;
}
