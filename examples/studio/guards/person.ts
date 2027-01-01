import {
  AnimationMixer,
  Quaternion,
  Vector3,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  type AnimationClip,
  type Object3D,
  type SkinnedMesh,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  buildHumanoidBody,
  buildHumanoidClips,
  buildHumanoidRig,
  humanoidDims,
  mergeRigidParts,
  type HumanoidBodySpec,
  type HumanoidSlot,
} from '../../../src/assets/humanoid';
import { isUniform, type Uniform } from './styles';

const wardrobe: Record<
  Uniform,
  { clothes: HumanoidBodySpec; shirt: number; skin: number; hair: number; trim: number }
> = {
  harbour: {
    clothes: {
      hair: 'cap',
      jacket: true,
      toolbelt: true,
      wristCuffs: true,
      shoulders: 1.09,
      depth: 1.12,
      height: 1.04,
    },
    shirt: 0x215068,
    skin: 0x914d36,
    hair: 0x122538,
    trim: 0xffbd43,
  },
  station: {
    clothes: {
      ponytail: true,
      waist: true,
      hips: 1.08,
      shoulders: 0.96,
      height: 0.96,
      jacket: true,
      wristCuffs: true,
      toolbelt: true,
    },
    shirt: 0x213551,
    skin: 0xde9771,
    hair: 0x462a25,
    trim: 0x9fede0,
  },
  gatehouse: {
    clothes: { police: true, shoulders: 1.12, limbs: 1.09, depth: 1.13, belly: true },
    shirt: 0x37415b,
    skin: 0xc47c51,
    hair: 0x1e293e,
    trim: 0xffdd92,
  },
};

// One draw per person. Colour the existing baked shade before merging so all
// cloth, face and equipment can share one material without a texture fetch.
function tailor(style: Uniform) {
  const { clothes, shirt, skin, hair, trim } = wardrobe[style];
  const palette: Record<HumanoidSlot, number> = {
    shirt,
    skin,
    hair,
    pants: 0x1a263a,
    accent: trim,
    badge: 0xfade8e,
    shoes: 0x141a24,
    lens: 0x101b2a,
  };
  const dims = humanoidDims(clothes);
  const rig = buildHumanoidRig(dims);
  const root = new Group().add(rig.root);
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const parts = buildHumanoidBody('Watch', { ...clothes, soles: 'dark' }, dims);
  // Reflective tape on the upper sleeves. A separate ring keeps the edges
  // sharp without interpolating the tape over the whole arm.
  for (const side of ['L', 'R'] as const) {
    const r = (clothes.police ? 0.063 : 0.057) * dims.lw;
    const tape = new CylinderGeometry(r, r * 0.985, 0.04 * dims.h, 12, 1, true);
    tape.translate(side === 'L' ? 0.007 : -0.007, -0.113 * dims.h, 0);
    parts.push({ name: 'Tape', slot: 'accent', bone: `upperArm${side}`, geometry: tape, lod: 0 });
  }
  for (const part of parts) {
    if (part.lod || part.variant !== undefined) continue;
    const g = part.geometry,
      position = g.getAttribute('position');
    const shade = g.getAttribute('color');
    const tinted = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
    const c = new Color(palette[part.slot]);
    for (let i = 0; i < position.count; i++) {
      tinted.setXYZ(i, c.r * (shade?.getX(i) ?? 1), c.g * (shade?.getY(i) ?? 1), c.b * (shade?.getZ(i) ?? 1));
    }
    g.setAttribute('color', tinted);
    rig.bones[part.bone].add(new Mesh(g, material));
  }
  const [mesh] = mergeRigidParts(root);
  for (const part of parts) part.geometry.dispose();
  return { root, material, mesh, users: 0 };
}

const uniforms = new Map<Uniform, ReturnType<typeof tailor>>();
const movements = new Map<Uniform, AnimationClip[]>();

/** Independent bones and time, shared immutable clothes and gait tracks. */
export function nightGuard(style: Uniform, parent: Object3D, yaw = 0, phase = 0) {
  let body = uniforms.get(style);
  if (!body) uniforms.set(style, (body = tailor(style)));
  body.users++;
  const model = clone(body.root);
  const mesh = model.children.find((child) => (child as SkinnedMesh).isSkinnedMesh) as SkinnedMesh;
  const head = model.getObjectByName('head')!;
  const baseHead = head.quaternion.clone();
  const mixer = new AnimationMixer(model);
  let clips = movements.get(style);
  if (!clips) {
    const library = buildHumanoidClips(humanoidDims(wardrobe[style].clothes), []);
    clips = ['Idle', 'Walk', 'Run'].map((name) => library.find((c) => c.name === name)!);
    // Bake the narrower stance into the guard's private Idle clip once.
    // A five degree swing at the shoulder brings each hand in about 5 cm.
    const pose = new Quaternion();
    for (const track of clips[0].tracks) {
      const arm = /^(upper|lower)Arm([LR])\.quaternion$/.exec(track.name);
      if (!arm) continue;
      const upper = arm[1] === 'upper';
      const degrees = upper ? (arm[2] === 'L' ? -5 : 5) : -6;
      const delta = new Quaternion().setFromAxisAngle(
        upper ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0),
        MathUtils.degToRad(degrees),
      );
      for (let i = 0; i < track.values.length; i += 4)
        pose.fromArray(track.values, i).premultiply(delta).normalize().toArray(track.values, i);
    }
    movements.set(style, clips);
  }
  const [idle, walk, run] = clips.map((clip) => mixer.clipAction(clip).play());
  idle.time = phase * idle.getClip().duration;
  let heading = yaw,
    weight = 0,
    sprint = 0,
    time = phase * 6;
  // The navigation root owns translation and the exact sight direction. Lag
  // only the drawing so a sudden reversal never changes the simulation.
  function step(speed: number, target: number, dt: number, alert = false) {
    time += dt;
    const turn = Math.atan2(Math.sin(target - heading), Math.cos(target - heading));
    heading += MathUtils.clamp(turn, -dt * 4.8, dt * 4.8);
    model.rotation.y = heading - target;
    const pace = Math.max(speed, Math.min(0.85, Math.abs(turn) * 1.6));
    weight = MathUtils.damp(weight, MathUtils.smoothstep(pace, 0.025, 0.65), 15, dt);
    sprint = MathUtils.damp(sprint, MathUtils.smoothstep(speed, 2.15, 3.6), 10, dt);
    idle.weight = 1 - weight;
    walk.weight = weight * (1 - sprint);
    run.weight = weight * sprint;
    walk.timeScale = MathUtils.clamp(pace / 1.6, 0.2, 1.65);
    run.timeScale = MathUtils.clamp(speed / 5.5, 0.55, 1.55);
    head.quaternion.copy(baseHead);
    mixer.update(dt);
    baseHead.copy(head.quaternion);
    const scan = alert ? 0 : (1 - weight) * 0.39 * Math.sin((time * Math.PI) / 3);
    head.rotateY(scan + MathUtils.clamp(turn, -0.46, 0.46));
  }
  parent.add(model);
  step(0, yaw, 0);
  return {
    model,
    mesh,
    step,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      model.removeFromParent();
      mesh.dispose();
      mesh.skeleton.dispose();
      if (--body.users === 0) {
        uniforms.delete(style);
        body.mesh.skeleton.dispose();
        body.mesh.geometry.dispose();
        body.material.dispose();
      }
    },
  };
}

// Plain scenes keep their original box outfit for undo and for switching
// back. Only conceal those pieces, never a custom prop or its descendants.
export function dress(
  item: import('../shell/document').Item,
  items: import('../shell/document').Item[],
  object: (id: string) => Object3D | undefined,
  yaw = 0,
  phase = 0,
) {
  const parent = object(item.id);
  const style = item.guard?.uniform;
  if (!parent || !isUniform(style)) return;
  const hidden: Object3D[] = [];
  if (item.patrolPath) {
    for (const n of items) {
      if (n.parent !== item.id || n.model || !/^(Jacket|Belt|Head|Visor|Cap|Badge|Boot|Sleeve)$/.test(n.name ?? ''))
        continue;
      const part = object(n.id);
      if (part?.visible) {
        hidden.push(part);
        part.visible = false;
      }
    }
  }
  const actor = nightGuard(style, parent, yaw, phase);
  return {
    step: actor.step,
    dispose() {
      for (const part of hidden) part.visible = true;
      actor.dispose();
    },
  };
}

export async function prepareUniforms(items: import('../shell/document').Item[], hint: HTMLElement) {
  const styles = new Set(items.map((item) => item.guard?.uniform).filter(isUniform));
  if (!styles.size) return;
  const bar = document.createElement('progress');
  bar.setAttribute('aria-label', 'Preparing night watch');
  bar.max = styles.size;
  bar.value = 0;
  const caption = document.createElement('span');
  hint.replaceChildren(caption, document.createElement('br'), bar);
  const staged: ReturnType<typeof nightGuard>[] = [];
  function release() {
    for (const actor of staged.splice(0)) actor.dispose();
  }
  try {
    for (const style of styles) {
      caption.textContent = 'Preparing night watch · ' + (staged.length + 1) + ' of ' + styles.size;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      staged.push(nightGuard(style, new Group()));
      bar.value = staged.length;
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return release;
  } catch (error) {
    release();
    throw error;
  }
}
