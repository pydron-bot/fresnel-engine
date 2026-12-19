import { expect, test } from 'vitest';
import { district, onLand } from '../examples/bay/district';
import { decodeScene, encodeScene } from '../src/experimental/scene';
import { collisionScene, worldMatrices } from '../src/experimental/hierarchy';

test('the full bay can be round-tripped, the market entered and beacon moved', () => {
  const a = district(),
    doc = decodeScene(encodeScene(a));
  expect(encodeScene(doc)).toBe(encodeScene(district()));
  const { world } = collisionScene(doc);
  expect(world.resolveCircle(1, -5, 0.32)).toMatchObject({ x: 1, z: -5 });
  expect(world.resolveCircle(5, 8, 0.32)).toMatchObject({ x: 5, z: 8 });
  const first = worldMatrices(doc);
  doc.nodes.find((n) => n.id === 'Beacon')!.position[0] += 5;
  expect(first.get('Beacon-0')!.elements[12]).toBe(-20);
  expect(worldMatrices(doc).get('Beacon-0')!.elements[12]).toBe(-15);
  expect(onLand(0, -14)).toBe(true);
  expect(onLand(10, -14)).toBe(false);
});

import { SceneRuntime } from '../src/experimental/runtime';
test('Bay Play can cross the old 40 m patch boundary and still stops at the shore', () => {
  const sim = new SceneRuntime({ version: 1, spawn: [19, -5], nodes: [] }, { walkable: onLand });
  sim.keys.add('KeyD');
  for (let i = 0; i < 60; i++) sim.step();
  expect(sim.player.x).toBeCloseTo(23);
  sim.keys.clear();
  sim.keys.add('KeyW');
  for (let i = 0; i < 120; i++) sim.step();
  expect(sim.player.z).toBeGreaterThan(-8.69);
  expect(sim.player.z).toBeLessThan(-8.6);
  sim.dispose();
});
