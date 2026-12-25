import type { EntityEdit } from '../../../src/experimental/components';
import { projectRef } from '../../../src/experimental/projectManifest';
import { gateSource } from './document';
export async function keyGate(edit: EntityEdit) {
  const d = edit.draft;
  const script = await d.add('behavior', 'Key gate', { format: 'fresnel-behavior-v1', source: gateSource });
  const gate = await edit.create('Security gate');
  const root = gate.add('Gate', {
    components: {
      transform: {},
      block: { size: [3.8, 2.5, 0.18] },
      paint: { color: '#14786b' },
      behavior: { barrier: true, script: projectRef('behavior', script), numbers: { radius: 2.5 } },
    },
  });
  for (let i = -4; i <= 4; i++)
    gate.add('Rib ' + (i + 5), {
      parent: root,
      components: {
        transform: { position: [i * 0.4, 0.16, 0.095] },
        block: { size: [0.05, 2.18, 0.04] },
        paint: { color: '#1b8e80' },
      },
    });
  for (const y of [0.04, 2.31])
    gate.add('Rail', {
      parent: root,
      components: {
        transform: { position: [0, y, 0.14] },
        block: { size: [3.8, 0.15, 0.08] },
        paint: { color: '#19293b' },
      },
    });
  for (const x of [-1.6, -1.1, -0.6, 0.6, 1.1, 1.6])
    gate.add('Reflector', {
      parent: root,
      components: {
        transform: { position: [x, 0.06, 0.19] },
        block: { size: [0.24, 0.1, 0.04] },
        paint: { color: '#ffc64c' },
      },
    });
  const scene = await edit.create('Key walk', 'Scenes');
  const instance = scene.place(gate.id);
  scene.set(instance, 'behavior.numbers.radius', 3.5);
  for (const x of [-2.12, 2.12])
    scene.add('Post', {
      components: {
        transform: { position: [x, 0, 0] },
        block: { size: [0.36, 4.8, 0.4] },
        paint: { color: '#425277' },
      },
    });
  const key = scene.add('Brass key', {
    components: {
      transform: { position: [0, 0.7, 2.8] },
      block: { size: [0.44, 0.07, 0.07] },
      paint: { color: '#ffb823' },
      pickup: {},
    },
  });
  for (const [x, y, w, h] of [
    [-0.28, -0.1, 0.08, 0.28],
    [-0.09, -0.1, 0.075, 0.28],
    [-0.18, 0.13, 0.24, 0.06],
    [-0.18, -0.12, 0.24, 0.06],
    [0.2, -0.12, 0.07, 0.15],
    [0.09, -0.08, 0.06, 0.1],
  ])
    scene.add('Brass', {
      parent: key,
      components: {
        transform: { position: [x, y, 0] },
        block: { size: [w, h, 0.07] },
        paint: { color: '#ffd25f' },
      },
    });
  if (!d.manifest.entry) d.set({ entry: projectRef('entities', scene.id) });
  return { script, scene: scene.id, gate: gate.id, instance, root };
}
