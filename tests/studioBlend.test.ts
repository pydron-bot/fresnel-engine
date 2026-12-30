import { it, expect } from 'vitest';
import { Animator } from '../src/animation';
import { walkingGraph, checkMotion, motions, type PlaneBlend } from '../examples/studio/motion/document';
function example() {
  const file = walkingGraph();
  file.params.energy = 0;
  const plane: PlaneBlend = {
    by: ['speed', 'energy'],
    at: [
      [0, 0, 'Idle'],
      [1, 0, 'Walk'],
      [0, 1, 'Cheer'],
      [1, 1, 'Run'],
    ],
  };
  file.layers[0].states.Stride.motion = plane;
  return { file, plane };
}
it('preserves both axes as plain data and drives the game animator', () => {
  const { file } = example();
  const raw: unknown = JSON.parse(JSON.stringify(file));
  checkMotion(raw);
  const actor = new Animator(motions(raw), { ...raw, params: { speed: 0, energy: 0, seated: false } });
  actor.set('energy', 1);
  for (let i = 0; i < 90; i++) actor.update(1 / 60);
  expect(actor.inspect()[0].motions.find((m) => m.name === 'Cheer')?.weight).toBeCloseTo(1);
  actor.set('speed', 1);
  for (let i = 0; i < 90; i++) actor.update(1 / 60);
  expect(actor.inspect()[0].motions.find((m) => m.name === 'Run')?.weight).toBeCloseTo(1);
  actor.set('seated', true);
  actor.update(0.1);
  expect(actor.inspect()[0].state).toBe('Lower');
});
it.each([
  { by: ['speed', 'speed'] },
  { by: ['energy', 'seated'] },
  { by: ['unknown', 'energy'] },
  { by: ['energy'] },
  {
    at: [
      [0, 0, 'Idle'],
      [0, 0, 'Walk'],
    ],
  },
  { at: [[0, 'Walk']] },
  { at: [[0, 1, 'Missing']] },
  { at: [[0, Infinity, 'Walk']] },
  { at: [[0, 1, 'Idle', 2]] },
  { at: [] },
])('rejects malformed blend %j', (bad) => {
  const { file, plane } = example();
  Object.assign(plane, bad);
  expect(() => checkMotion(file)).toThrow();
});

import { readFileSync } from 'node:fs';
import { type SkinnedMesh } from 'three';
import { AnimationStateMachine } from '../src/animation/stateMachine';
import { fitPreview } from '../examples/studio/motion/rigPreview';
import { person } from '../examples/studio/motion/actor';
it('skins the actual Curbside player and applies authored poses through the state machine', async () => {
  const bytes = readFileSync('examples/public/assets/curbside/player.glb');
  const preview = await fitPreview(new Uint8Array(bytes).buffer, true);
  const { file } = example();
  const source = person(file);
  const machine = AnimationStateMachine.fromGraph(source.model, motions(file), file);
  const arm = preview.model.getObjectByName('upperArmR')!;
  const initial = arm.quaternion.clone();
  machine.animator.set('energy', 1);
  for (let i = 0; i < 60; i++) machine.update(1 / 60);
  preview.pose(source.model);
  expect(initial.angleTo(arm.quaternion)).toBeGreaterThan(0.2);
  let skinned = 0;
  preview.model.traverse((o) => {
    const m = o as SkinnedMesh;
    if (m.isMesh) {
      expect(m.isSkinnedMesh).toBe(true);
      skinned++;
    }
  });
  expect(skinned).toBeGreaterThan(2);
  preview.dispose();
  source.dispose();
});
