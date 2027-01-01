import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { inView, matches, SelectionTrail } from '../examples/studio/shell/found';
import { carAt, paste, subtree, type Item } from '../examples/studio/shell/document';
import { box } from '../src/experimental/scene';

it('matches kinds independently of user labels and keeps literal searches', () => {
  const lamp: Item = { ...box('desk'), name: 'Moon [2]', light: { kind: 'spot', color: '#ffffff', intensity: 1 } };
  expect(matches(lamp, 'light')).toBe(true);
  expect(matches(lamp, 'spot')).toBe(true);
  expect(matches(lamp, '[2]')).toBe(true);
  expect(matches(lamp, 'box')).toBe(false);
  expect(matches({ ...box('sam'), person: {} as Item['person'] }, 'person')).toBe(true);
  expect(matches({ ...box('jay'), guard: {} as Item['guard'] }, 'person')).toBe(true);
  expect(matches(carAt([0, 0, 0])[0], 'vehicle')).toBe(true);
});

it('keeps an existing orbit only when the object is visible at a useful size', () => {
  const camera = new PerspectiveCamera(45, 0.5, 0.05, 900);
  camera.position.z = 5;
  const b = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5));
  expect(inView(camera, b)).toBe(true);
  expect(inView(camera, b.clone().translate(new Vector3(0.7, 0, 0)))).toBe(false);
  expect(inView(camera, b.clone().translate(new Vector3(0, 0, 9)))).toBe(false);
  expect(inView(camera, b.clone().translate(new Vector3(0, 0, -300)))).toBe(false);
  camera.rotation.y = Math.PI;
  expect(inView(camera, b)).toBe(false);
});

it('pastes a snapshot with fresh IDs after the originals have changed or gone', () => {
  const car = carAt([2, 0, 1]);
  const scene = { version: 1 as const, nodes: car };
  const group = structuredClone(subtree(scene, new Set([car[0].id, car[1].id])));
  car[0].position[0] = 22;
  const [first] = paste(scene, group);
  const [second] = paste(scene, group, 1.2);
  expect(new Set(scene.nodes.map((n) => n.id)).size).toBe(3 * car.length);
  expect(scene.nodes.find((n) => n.id === first)!.position[0]).toBeCloseTo(2.6);
  expect(scene.nodes.find((n) => n.id === second)!.position[0]).toBeCloseTo(3.2);
  expect(subtree(scene, new Set([second]))).toHaveLength(car.length);
  expect(() => paste({ version: 1, nodes: [] }, [car[1]])).toThrow(/parent/);
});

it('restores multi-selection and empty selection without crossing document or revision boundaries', () => {
  const trail = new SelectionTrail();
  trail.record({ doc: 'yard', from: 'a', to: 'b', before: [], after: ['tree', 'car'] });
  trail.record({ doc: 'yard', from: 'b', to: 'c', before: ['tree', 'car'], after: ['lamp'] });
  expect(trail.recall('yard', 'c', 'b', false)).toEqual(['tree', 'car']);
  expect(trail.recall('yard', 'b', 'a', false)).toEqual([]);
  expect(trail.recall('yard', 'b', 'c', true)).toEqual(['lamp']);
  expect(trail.recall('pier', 'b', 'c', true)).toBeUndefined();
  expect(trail.recall('yard', 'x', 'c', true)).toBeUndefined();
});
