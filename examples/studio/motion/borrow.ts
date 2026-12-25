import { AnimationClip, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import { AssetLibrary } from '../../../src/assets/gltfLibrary';
import { extractGlbMetadata } from '../../../src/experimental/assetMetadata';
import { AnimSkeleton, retargetClip } from '../../../src/animation';
import { humanoidRetarget } from '../../../src/kits/characters/animatedPerson';
import { choose, pickFile } from '../project/sheet';
import { skeleton } from './document';

export function transfer(source: AnimSkeleton, clip: AnimationClip, name: string) {
  if (!(clip.duration > 0 && clip.duration <= 120)) throw Error('Choose a clip up to two minutes long.');
  const options = humanoidRetarget(source);
  const bones = { ...options.bones };
  for (const key of skeleton.names) if (source.indexOf(key) >= 0) bones[key] = key;
  if (!bones.hips || !bones.thighL || !bones.thighR)
    throw Error('Cannot find the hips and thighs. Use a humanoid skeleton with named joints.');
  const moved = retargetClip(source, clip, skeleton, { ...options, bones, name });
  return AnimationClip.toJSON(moved);
}

/** The loader reads line by line and fails in the middle of a file that ends early or is none. Say it as that. */
export function readBvh(text: string) {
  try {
    if (!/^\s*HIERARCHY\s/.test(text)) throw Error();
    return new BVHLoader().parse(text);
  } catch {
    throw Error('This BVH file is damaged or incomplete. Export it again.');
  }
}
export async function borrow(names: string[]) {
  const file = await pickFile('.glb,.bvh');
  if (!file) return;
  const library = new AssetLibrary();
  try {
    let root: Object3D, clips: AnimationClip[];
    if (/\.bvh$/i.test(file.name)) {
      const { clip, skeleton } = readBvh(await file.text());
      root = skeleton.bones[0];
      clip.name = file.name.slice(0, -4);
      clips = [clip];
    } else {
      const data = await file.arrayBuffer();
      extractGlbMetadata(data);
      const gltf = await new GLTFLoader().parseAsync(data, '');
      root = gltf.scene;
      clips = gltf.animations;
      library.register('source', root, clips);
      let i = 0;
      root.traverse((obj) => {
        if (!obj.name) obj.name = 'Group_' + i++;
      });
    }
    if (!clips.length) throw Error('This file has no animation. Export a skeleton and an action.');
    const which =
      clips.length === 1
        ? 0
        : await choose(
            'Import motion',
            'Choose a clip to fit to this character.',
            clips.map((c, value) => ({
              label: c.name || 'Clip ' + (value + 1),
              value,
              note: c.duration.toFixed(2) + ' s',
            })),
          );
    if (which === undefined) return;
    const clip = clips[which];
    const base = (clip.name.trim() || 'Imported').slice(0, 54);
    let name = base;
    for (let i = 2; names.includes(name); i++) name = base + ' ' + i;
    return transfer(AnimSkeleton.from(root), clip, name);
  } finally {
    library.dispose();
  }
}
