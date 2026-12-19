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
