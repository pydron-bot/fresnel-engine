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
it('does not commit a guess when two anonymous slats could take the same seat', async () => {
  const { p, id, setup } = await project();
  const old = p.manifest.assets[id].hash;
  const bytes = bench();
  // Replace a pair of named parts with two equally plausible unkeyed copies in the GLB JSON chunk.
  const chunk = new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true));
  const doc = JSON.parse(new TextDecoder().decode(chunk));
  const index = doc.nodes.findIndex((n: { name: string }) => n.name === 'Middle');
  const copy = { ...doc.nodes[index], extras: undefined };
  doc.nodes[index] = { ...copy, name: 'A' };
  doc.nodes[0] = { ...copy, name: 'B' };
  const json = new TextEncoder().encode(JSON.stringify(doc));
  chunk.fill(32);
  chunk.set(json);
  const review = await reviewModel(p, id, 'twins.glb', bytes);
  const [q] = review.review({}).plan!.questions;
  expect(q.candidates.sort()).toEqual(['A', 'B']);
  await expect(review.apply({})).rejects.toThrow(/destination/);
  expect(p.manifest.assets[id].hash).toBe(old);
  await review.apply({ [q.id]: 'B' });
  const changed = await p.read<ModelSetup>(setup);
  expect(changed.set.parts[partOf(changed, 'B')].points?.seat).toBeDefined();
  await p.undo();
  expect(p.manifest.assets[id].hash).toBe(old);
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

import { checkMotion, walkingGraph, isolated } from '../examples/studio/motion/document';
import { walker } from '../examples/studio/motion/runtime';
import { park } from '../examples/studio/motion/sample';
import { studioTypes } from '../examples/studio/project/components';
import { EntityEditor } from 'fresnel-engine/experimental';

it('reports unreachable states, a missing clip and a broken blend', () => {
  const doc = walkingGraph();
  checkMotion(doc);
  expect(isolated(doc)).toEqual([]);
  doc.layers[0].states.Extra = { motion: 'Swivel' };
  expect(isolated(doc).join(' ')).toContain('Extra');
  expect(() => checkMotion(doc)).toThrow(/missing clip.*Swivel/);
  doc.layers[0].states.Extra.motion = {
    by: 'speed',
    at: [
      [1, 'Walk'],
      [1, 'Idle'],
    ],
  };
  expect(() => checkMotion(doc)).toThrow();
});
it('walks to a point, sits level with the bench and stands again at 60 Hz', () => {
  const actor = walker(walkingGraph(), { x: 0, y: 0, z: 3, yaw: Math.PI }, [{ x: 0, y: 0, z: 0, yaw: 0 }]);
  const run = (s: number, key = '') => {
    const input = new Set([key]);
    for (let i = 0; i < s * 60; i++) actor.step(1 / 60, input);
  };
  run(0.5, 'KeyW');
  expect(actor.body.z).toBeLessThan(2.8);
  actor.use();
  run(5);
  expect(actor.action()).toBe('Get up');
  expect(actor.animator.state()).toBe('Rest');
  const hips = actor.model.getObjectByName('hips')!.getWorldPosition(new Vector3());
  expect(hips.y).toBeCloseTo(0.552, 2);
  expect(hips.z).toBeCloseTo(0, 2);
  expect(actor.body.z).toBeCloseTo(0.41, 2);
  actor.use();
  run(2);
  expect(actor.animator.state()).toBe('Stride');
  expect(actor.body.z).toBeCloseTo(0.41, 2);
  actor.dispose();
});
it('follows a rotated raised seat even with an in-place clip and holds the same origin through the rise', () => {
  const graph = walkingGraph();
  graph.layers[0].states.Stride.motion = 'Idle';
  const actor = walker(graph, { x: 3, y: 0, z: 1, yaw: 0 }, [{ x: 0, y: 0.12, z: 1, yaw: Math.PI / 2 }]);
  const keys = new Set<string>();
  actor.use();
  for (let i = 0; i < 300; i++) actor.step(1 / 60, keys);
  expect(actor.action()).toBe('Get up');
  const hips = actor.model.getObjectByName('hips')!.getWorldPosition(new Vector3());
  expect(hips.distanceTo(new Vector3(0, 0.672, 1))).toBeLessThan(0.002);
  actor.use();
  for (let i = 0; i < 120; i++) {
    actor.step(1 / 60, keys);
    expect(actor.body.x).toBeCloseTo(0.41, 3);
  }
  actor.dispose();
});
it('keeps a placed seat prefab and its override through a new GLB, publication and undo', async () => {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Park');
  let sample!: Awaited<ReturnType<typeof park>>;
  await new EntityEditor(p, studioTypes).edit('Make park', async (e) => {
    sample = await park(e, bench());
  });
  const bake = async () => prepareGame(p.contents());
  const was = await bake();
  expect(was.hasMotion).toBe(true);
  const d = p.manifest.documents;
  const hashes = [d[sample.scene].hash, d[sample.graph].hash, d[sample.bench].hash];
  await (await reviewModel(p, sample.model, 'wide.glb', bench(true))).apply({});
  const next = await bake();
  expect(next.json).not.toBe(was.json);
  const now = p.manifest.documents;
  expect([now[sample.scene].hash, now[sample.graph].hash, now[sample.bench].hash]).toEqual(hashes);
  const nodes = JSON.parse(next.json).layout.nodes;
  expect(nodes.find((n: { id: string }) => n.id === sample.instance).position[2]).toBe(-1);
  await p.undo();
  expect((await bake()).json).toBe(was.json);
});

import { transfer } from '../examples/studio/motion/borrow';
import { buildHumanoidClips, humanoidDims, humanoidSkeleton } from 'fresnel-engine/characters';
it('retargets a taller skeleton and plays the stored clip without the source', () => {
  const dims = humanoidDims({ height: 1.28, shoulders: 1.2 });
  const clip = buildHumanoidClips(dims, []).find((c) => c.name === 'IdleFold')!;
  const graph = walkingGraph();
  graph.clips.push(transfer(humanoidSkeleton(dims), clip, 'Fold'));
  graph.layers[0].states.Stride.motion = 'Fold';
  const stored = JSON.parse(JSON.stringify(graph));
  checkMotion(stored);
  const actor = walker(stored, { x: 0, y: 0, z: 0, yaw: 0 }, []);
  actor.step(0.1, new Set());
  expect(actor.animator.inspect()[0].motions[0].name).toBe('Fold');
  expect(actor.model.getObjectByName('lowerArmR')!.quaternion.angleTo(actor.model.quaternion)).toBeGreaterThan(
    0.4,
  );
  actor.dispose();
});
