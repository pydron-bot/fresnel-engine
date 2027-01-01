import { Object3D, Quaternion, Vector3, QuaternionKeyframeTrack, VectorKeyframeTrack, AnimationClip } from 'three';

export const position = node => node.getWorldPosition(new Vector3());
export const turn = node => node.getWorldQuaternion(new Quaternion()).normalize();

// Just transforms and channels. Neither the source nor the output needs its pictures decoded to bake a motion.
export function rig(file) {
  const nodes = file.doc.nodes.map((n, i) => {
    const bone = new Object3D();
    bone.name = n.name;
    bone.index = i;
    if (n.matrix) bone.matrix.fromArray(n.matrix).decompose(bone.position, bone.quaternion, bone.scale);
    if (n.translation) bone.position.fromArray(n.translation);
    if (n.rotation) bone.quaternion.fromArray(n.rotation).normalize();
    if (n.scale) bone.scale.fromArray(n.scale);
    return bone;
  });
  file.doc.nodes.forEach((n, i) => n.children?.forEach(j => nodes[i].add(nodes[j])));
  const root = new Object3D();
  for (const i of file.doc.scenes[file.doc.scene ?? 0].nodes) root.add(nodes[i]);
  root.updateMatrixWorld(true);
  const byName = new Map();
  root.traverse(o => byName.set(o.name, byName.has(o.name) ? null : o));
  function bone(name) {
    const b = byName.get(name);
    if (!b) throw Error('Missing or ambiguous bone ' + name);
    return b;
  }
  function clip(a) {
    return new AnimationClip(a.name, -1, a.channels.map(({ sampler, target }) => {
      const { input, output, interpolation = 'LINEAR' } = a.samplers[sampler];
      if (interpolation !== 'LINEAR' || !['rotation', 'translation'].includes(target.path))
        throw Error('Expected linear body motion in ' + a.name);
      const q = target.path === 'rotation', Track = q ? QuaternionKeyframeTrack : VectorKeyframeTrack;
      return new Track(nodes[target.node].name + (q ? '.quaternion' : '.position'), file.read(input), file.read(output));
    }));
  }
  return { root, bone, clip };
}

export function player(root, clip) {
  const apply = clip.tracks.map(track => {
    const [name, key] = track.name.split('.');
    const target = root.getObjectByName(name)[key], sample = track.createInterpolant();
    return t => target.fromArray(sample.evaluate(t));
  });
  return t => {
    for (const f of apply) f(t);
    root.updateMatrixWorld(true);
  };
}

// Constant channels share a single time. Keep neighbouring quaternions on the same hemisphere.
export function appendMotion(file, name, times, tracks) {
  const { doc, accessor } = file;
  doc.animations ??= [];
  if (doc.animations.some(a => a.name === name)) throw Error('Duplicate motion ' + name);
  const anim = { name, channels: [], samplers: [] };
  const inputs = new Map();
  for (const { bone, path, values } of tracks) {
    const q = path === 'rotation', width = q ? 4 : 3;
    if (doc.nodes[bone.index].matrix || values.length !== width * times.length || !values.every(Number.isFinite))
      throw Error('Invalid keys for ' + name + ' / ' + bone.name);
    if (q) for (let i = 4; i < values.length; i += 4) {
      let dot = 0;
      for (let j = i; j < i + 4; j++) dot += values[j] * values[j - 4];
      if (dot < 0) for (let j = i; j < i + 4; j++) values[j] *= -1;
    }
    const n = values.every((v, i) => Math.abs(v - values[i % width]) < 1e-7) ? 1 : times.length;
    if (!inputs.has(n)) inputs.set(n, accessor(times.slice(0, n), 'SCALAR', { min: [times[0]], max: [times[n - 1]] }));
    const output = accessor(new Float32Array(values.slice(0, n * width)), q ? 'VEC4' : 'VEC3');
    anim.channels.push({ target: { node: bone.index, path }, sampler: anim.samplers.length });
    anim.samplers.push({ input: inputs.get(n), output });
  }
  doc.animations.push(anim);
}
