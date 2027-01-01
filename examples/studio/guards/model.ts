import {
  AnimationMixer, Box3, Group, Vector3, type AnimationClip, type Object3D, type Skeleton, type SkinnedMesh,
} from 'three';
import type { ModelCatalog } from '../../../tools/editor/models';
import type { Item } from '../shell/document';
import { attachOutfit } from '../dress/attach';
import { checkFigure } from './figure';

type Models = Pick<ModelCatalog, 'clips' | 'instance'>;
const samples = 48;

/** Remove the forward travel of an authored cycle. Leave the master clip alone,
 * including its cubic tangents. The route supplies all of the net translation. */
function stationary(source: AnimationClip) {
  const clip = source.clone();
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position')) continue;
    const { times, values } = track;
    const last = times.length - 1;
    if (!last || times[last] <= times[0]) continue;
    const size = track.getValueSize(), first = size === 9 ? 3 : 0;
    for (let axis = first; axis < first + 3; axis++) {
      const drift = values[last * size + axis] - values[axis];
      for (let k = 1; k <= last; k++)
        values[k * size + axis] -= drift * (times[k] - times[0]) / (times[last] - times[0]);
    }
  }
  return clip;
}

/** Measure the backwards travel of the supporting foot, including uneven
 * timing within a step. Use the mean heading to turn sideways-authored rigs. */
function measure(root: Group, mixer: AnimationMixer, duration: number) {
  const feet: Object3D[] = [];
  root.traverse(o => {
    if (/foot|ankle/i.test(o.name) && !/toe|end|ik|helper|twist/i.test(o.name)) feet.push(o);
  });
  if (feet.length !== 2) return;
  const deltas: Vector3[] = [];
  const heading = new Vector3();
  let prev: Vector3[] = [];
  for (let i = 0; i <= samples; i++) {
    mixer.setTime(duration * i / samples);
    const next = feet.map(o => o.getWorldPosition(new Vector3()));
    if (i) {
      const stance = prev[0].y + next[0].y <= prev[1].y + next[1].y ? 0 : 1;
      const delta = prev[stance].sub(next[stance]).setY(0);
      heading.add(delta);
      deltas.push(delta);
    }
    prev = next;
  }
  if (heading.length() < .2 || heading.length() > 6) return;
  heading.normalize();
  const travel = [0];
  for (const delta of deltas)
    travel.push(travel[travel.length - 1] + Math.max(.001, delta.dot(heading)));
  const stride = travel[samples];
  if (!Number.isFinite(stride) || stride > 6) return;
  return { stride, yaw: -Math.atan2(heading.x, heading.z), travel };
}

// SkeletonUtils clones each mesh's binding. Reuse one bone palette for
// identical bindings on this guard only. Different skins keep their own binds.
function palettes(root: Object3D) {
  const owned = new Set<Skeleton>();
  root.traverse(o => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const s = mesh.skeleton;
    for (const other of owned) {
      if (other === s) return;
      if (s.bones.length === other.bones.length &&
          s.bones.every((b, i) => b === other.bones[i] && s.boneInverses[i].equals(other.boneInverses[i]))) {
        mesh.skeleton = other;
        s.dispose();
        return;
      }
    }
    owned.add(s);
  });
  return owned;
}

export function dressModel(item: Item, items: Item[], object: (id: string) => Object3D | undefined,
                           models: Models, preview = false) {
  const f = item.figure, parent = object(item.id);
  if (!f || !parent) return;
  const clips = models.clips(f.model);
  checkFigure(f, clips);
  const root = models.instance(f.model);
  const skins = palettes(root);
  const mixer = new AnimationMixer(root);
  const hidden: Object3D[] = [];
  const pivot = new Group();
  pivot.add(root);
  let outfit: ReturnType<typeof attachOutfit> | undefined;
  function dispose() {
    outfit?.dispose();
    pivot.removeFromParent();
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    for (const skin of skins) skin.dispose();
    for (const part of hidden) part.visible = true;
  }
  try {
    // Measure in model space, before mounting under the patrol transform.
    const box = new Box3().setFromObject(root, true);
    const scale = f.height / (box.max.y - box.min.y);
    if (!(scale > 0 && Number.isFinite(scale))) throw Error('This guard model has no measurable height.');
    root.position.copy(box.getCenter(new Vector3())).setY(box.min.y).multiplyScalar(-scale);
    root.scale.setScalar(scale);
    const idle = mixer.clipAction(stationary(clips[f.stand])).play();
    const walk = mixer.clipAction(stationary(clips[f.walk])).play();
    idle.weight = 0;
    const measured = preview ? undefined : measure(root, mixer, walk.getClip().duration);
    const stride = f.stride ?? measured?.stride ?? f.height * .75;
    pivot.rotation.y = measured?.yaw ?? 0;
    let phase = 0, weight = 0;
    function step(speed: number, _angle: number, dt: number) {
      const distance = speed * dt;
      phase = (phase + distance / stride) % 1;
      let progress = phase;
      if (measured) {
        const at = phase * measured.stride, t = measured.travel;
        let i = 1;
        while (i < samples && t[i] < at) i++;
        progress = (i - 1 + (at - t[i - 1]) / (t[i] - t[i - 1])) / samples;
      }
      weight += Math.sign((speed > .01 ? 1 : 0) - weight) * Math.min(dt * 8, 1);
      weight = Math.max(0, Math.min(1, weight));
      idle.time = (idle.time + dt) % idle.getClip().duration;
      idle.weight = 1 - weight;
      walk.time = progress * walk.getClip().duration;
      walk.weight = weight;
      mixer.update(0);
      outfit?.step(dt);
    }
    mixer.setTime(0);
    step(0, 0, 0);
    for (const n of items) {
      if (n.parent !== item.id || n.model || !/^(Jacket|Belt|Head|Visor|Cap|Badge|Boot|Sleeve)$/.test(n.name ?? '')) continue;
      const part = object(n.id);
      if (part?.visible) { hidden.push(part); part.visible = false; }
    }
    if (item.outfit) outfit = attachOutfit(root, item.outfit, models);
    parent.add(pivot);
    return { step, dispose, stride };
  } catch (e) {
    dispose();
    throw e;
  }
}
