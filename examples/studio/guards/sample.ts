import type { EntityEdit } from '../../../src/experimental/components';
import { projectRef } from '../../../src/experimental/projectManifest';
import type { Triple } from '../../../src/experimental/scene';

/** A straight, sheltered crossing. Turn behind either screen to get noticed. */
export async function nightWatch(edit: EntityEdit) {
  const scene = await edit.create('Night watch', 'Scenes');
  function part(name: string, position: Triple, size: Triple, color: string, solid = false) {
    return scene.add(name, { components: { transform: { position }, paint: { color }, block: { size, solid } } });
  }
  // Leave the whole crossing clear of the finish gate's 1.5 m approach zone.
  const finishZ = -16.6;
  const guards = [];
  for (const side of [-1, 1]) {
    const west = side < 0,
      z = west ? 0 : -9;
    const label = west ? 'West' : 'East';
    guards.push(
      scene.add(label + ' watch', {
        components: {
          transform: { position: [4 * side, 0, z + 2], yaw: 180 },
          guard: { patrol: [[0, -4]], sight: 7, hearing: 3, angle: 95 },
          paint: { color: west ? '#e46243' : '#2bc0bd' },
        },
      }),
    );
    part(label + ' screen', [side * 2, 0, z], [0.38, 2.15, 6], '#35516a', true);
    for (const end of [-1, 1]) {
      part(label + ' marker ' + end, [side * 2, 0, z + end * 3], [0.5, 2.28, 0.24], '#eb9143', true);
      part(label + ' lamp ' + end, [side * 2, 2.28, z + end * 3], [0.55, 0.14, 0.3], '#fff18a');
    }
    part(label + ' rail', [side * 2, 2.15, z], [0.46, 0.11, 6], '#5c8fa7');
    for (let i = 0; i < 6; i++) {
      const x = side * (7 + (i % 2) * 2),
        depth = 3 - 3.5 * i;
      part(label + ' freight ' + i, [x, 0, depth], [3, 2.7, 2.9], i % 2 ? '#396285' : '#a7493b', true);
    }
    part(label + ' pillar', [side * 1.65, 0, finishZ], [0.4, 3.5, 0.4], '#ffae36', true);
  }
  // A lit loading bay beyond the arch gives the walker a landmark even after crossing.
  part('Warehouse', [0, 0, -19.8], [25, 7, 0.35], '#203752', true);
  part('Bay door', [0, 0, -19.58], [5, 4.2, 0.1], '#36667a');
  part('Canopy', [0, 4.2, -19], [5.6, 0.15, 1.6], '#193251');
  part('Bay light', [0, 4, -19], [3.6, 0.12, 0.45], '#fff1ad');
  for (const side of [-1, 1]) {
    part('Landing light ' + side, [side * 2.2, 0.35, -19.46], [0.11, 3.2, 0.1], '#50e3bb');
    for (let i = 0; i < 3; i++)
      part(
        'Window ' + side + ' ' + i,
        [side * (4.5 + i * 2.7), 3.7, -19.55],
        [1.9, 1.5, 0.12],
        i === 1 ? '#3a5875' : '#ffd997',
      );
  }
  for (let i = 0; i < 5; i++) part('Shutter ' + i, [0, 0.4 + i * 0.7, -19.49], [4.1, 0.07, 0.1], '#284d64');
  part('Exit arch', [0, 3.5, finishZ], [3.7, 0.35, 0.4], '#ffd466');
  part('Finish', [0, 0.02, finishZ], [3, 0.025, 0.36], '#ffc755');
  for (let i = 0; i < 9; i++) part('Guide stripe ' + i, [0, 0.012, 3 - 2 * i], [0.12, 0.01, 0.82], '#70d5ca');
  if (!edit.draft.manifest.entry) edit.draft.set({ entry: projectRef('entities', scene.id) });
  return { scene: scene.id, guard: guards[0] };
}
