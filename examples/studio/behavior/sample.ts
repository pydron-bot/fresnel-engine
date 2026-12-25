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
      behavior: { script: projectRef('behavior', script), numbers: { radius: 2.5 } },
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
  scene.add('Brass key', {
    components: {
      transform: { position: [0, 0.7, 2.8] },
      block: { size: [0.42, 0.28, 0.16] },
      paint: { color: '#ffb823' },
      pickup: {},
    },
  });
  if (!d.manifest.entry) d.set({ entry: projectRef('entities', scene.id) });
  return { script, scene: scene.id, gate: gate.id, instance, root };
}
