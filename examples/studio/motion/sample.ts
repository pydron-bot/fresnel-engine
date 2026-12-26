import {
  type EntityEdit,
  firstImport,
  materialOf,
  partOf,
  projectRef,
  setMaterial,
  setPart,
} from 'fresnel-engine/experimental';
import { walkingGraph } from './document';

/** A reusable bench prefab, a placed instance and an editable walking character. */
export async function park(edit: EntityEdit, bytes: ArrayBuffer) {
  const d = edit.draft;
  const id = await d.addAsset('model', 'Park bench', bytes, 'glb');
  const model = projectRef('model', id);
  let setup = '';
  for (const [key, file] of Object.entries(d.manifest.documents)) {
    if (file.kind === 'model-setup' && ((await d.read(key)) as { source: string }).source === model) setup = key;
  }
  if (!setup) {
    let s = firstImport(bytes, model, 'park-bench.glb');
    s = setPart(s, partOf(s, 'Middle'), {
      points: { seat: { at: [0, 0.022, 0] } },
      pivot: [0, 0, 0],
      damage: 'Boards',
    });
    s = setMaterial(s, materialOf(s, 'Oak'), { roughness: 0.7 });
    setup = await d.add('model-setup', 'Bench setup', s);
  }
  const graph = await d.add('motion', 'Walk and sit', walkingGraph());
  const bench = await edit.create('Slatted bench');
  bench.add('Bench', { components: { prop: { model, seat: true }, transform: {} } });
  const scene = await edit.create('Park walk', 'Scenes');
  const instance = scene.place(bench.id);
  scene.set(instance, 'transform.position', [0, 0, -1]);
  const character = scene.add('Walker', {
    components: {
      walker: { graph: projectRef('motion', graph), path: true },
      transform: { position: [0, 0, 2.2], yaw: 180 },
    },
  });
  if (!d.manifest.entry) d.set({ entry: projectRef('entities', scene.id) });
  return { scene: scene.id, graph, bench: bench.id, model: id, instance, character, setup };
}
