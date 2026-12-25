import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Vector3 } from 'three';
import {
  MemoryProjectBackend,
  projectRef,
  modelPoints,
  type LoadedGltf,
  type ModelSetup,
  setMaterial,
  setPart,
  materialOf,
  partOf,
  firstImport,
} from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { reviewModel, setups, prepareModel } from '../examples/studio/motion/models';
import { prepareGame } from '../examples/studio/publish/game';
import { box } from '../src/experimental/scene';

const bench = (wide = false) =>
  new Uint8Array(readFileSync('examples/public/studio-samples/park-bench' + (wide ? '-wide' : '') + '.glb'))
    .buffer;
async function project(withSetup = true) {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Overlook');
  let id = '',
    setup = '';
  await p.commit('Park', async (d) => {
    id = await d.addAsset('model', 'Bench', bench(), 'glb');
    const model = projectRef('model', id);
    if (withSetup) {
      let doc = firstImport(bench(), model, 'bench.glb');
      doc = setPart(doc, partOf(doc, 'Middle'), {
        pivot: [0, 0, 0],
        damage: 'slats',
        points: { seat: { at: [0, 0.022, 0] } },
      });
      doc = setMaterial(doc, materialOf(doc, 'Oak'), { roughness: 0.82 });
      setup = await d.add('model-setup', 'Oak seat', doc);
    }
    const scene = await d.add('scene', 'Yard', { version: 1, nodes: [{ ...box('b'), model }] });
    d.set({ entry: projectRef('scene', scene) });
  });
  return { p, id, setup };
}
it('reviews without mutation, carries a seat and material through a changed origin and undoes the whole step', async () => {
  const { p, id, setup } = await project();
  const original = p.manifest.assets[id].hash,
    prior = p.manifest.documents[setup].hash;
  const review = await reviewModel(p, id, 'wider.glb', bench(true));
  const change = review.review({});
  expect(change.plan?.parts.find((part) => part.was === 'Middle')?.by).toBe('key');
  expect(change.plan?.questions).toEqual([]);
  expect(p.manifest.assets[id].hash).toBe(original);
  await review.apply({});
  const next = await p.read<ModelSetup>(setup);
  const plank = partOf(next, 'Seat plank');
  expect(next.set.parts[plank].damage).toBe('slats');
  expect(next.set.materials[materialOf(next, 'Oak')].roughness).toBe(0.82);
  expect(p.manifest.assets[id].hash).not.toBe(original);
  const built = await prepareModel(await p.asset(id), (await setups(p.contents())).get(projectRef('model', id)));
  const game = JSON.parse((await prepareGame(p.contents())).json);
  expect(Buffer.from(game.models[projectRef('model', id)].bytes, 'base64').equals(Buffer.from(built))).toBe(true);
  const gltf = await new GLTFLoader().parseAsync(built, '');
  const spot = modelPoints(gltf as unknown as LoadedGltf)
    .get(plank)!
    .get('seat')!
    .getWorldPosition(new Vector3());
  expect(spot.distanceTo(new Vector3(0, 0.47, 0))).toBeLessThan(0.001);
  await p.undo();
  expect(p.manifest.assets[id].hash).toBe(original);
  expect(p.manifest.documents[setup].hash).toBe(prior);
});
it('upgrades a plain GLB only on apply and rejects an outdated review', async () => {
  const { p, id } = await project(false);
  const old = await reviewModel(p, id, 'one.glb', bench(true));
  expect((await setups(p.contents())).size).toBe(0);
  const next = await reviewModel(p, id, 'two.glb', bench(true));
  await next.apply({});
  expect((await setups(p.contents())).size).toBe(1);
  await expect(old.apply({})).rejects.toThrow(/changed during review/);
  await p.undo();
  expect((await setups(p.contents())).size).toBe(0);
});
