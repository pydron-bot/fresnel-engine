import { expect, it } from 'vitest';
import { islandWorld } from '../examples/studio/shell/island';
import { weather } from '../examples/studio/shell/weather';
import { ProjectKinds } from '../src/experimental/projectKinds';
import { groundAt, span, stride } from '../src/experimental/landscape';
import { tileAt } from '../src/experimental/worldTiles';
import { Camera, Color, DirectionalLight, Scene } from 'three/webgpu';

it('keeps the whole ridge dry across tiles, with a berth in the water', () => {
  const world = islandWorld('Outer bank');
  new ProjectKinds().documents.get('world')!.check(world);
  const ids = new Set();
  for (const a of world.tiles) {
    for (const n of a.nodes) {
      expect(tileAt(n.position[0], n.position[2])).toEqual([a.x, a.z]);
      expect(ids.has(n.id)).toBe(false);
      ids.add(n.id);
    }
    for (const b of world.tiles)
      for (const field of ['paint', 'heights'] as const) {
        const left = a.terrain[field],
          right = b.terrain[field];
        if (a.x === b.x && a.z + 1 === b.z) expect(left.slice(-stride)).toEqual(right.slice(0, stride));
        if (a.z === b.z && a.x + 1 === b.x)
          expect(left.filter((v, i) => i % stride === stride - 1)).toEqual(right.filter((v, i) => i % stride === 0));
      }
  }
  for (let z = world.spawn[1]; z >= -44; z -= 0.25) {
    const [, tz] = tileAt(0, z);
    const t = world.tiles.find((t) => t.x === 0 && t.z === tz)!;
    expect(groundAt(t.terrain, 0, z - tz * span)).toBeGreaterThan(0);
  }
  expect(groundAt(world.tiles[4].terrain, -4.8, 13)).toBeLessThan(-0.5);
});
it('restores the light, sky and render objects after a storm', () => {
  const scene = new Scene(),
    light = new DirectionalLight(),
    sky = new Color('blue');
  scene.add(light);
  scene.background = sky;
  const data = { ...islandWorld('Storm'), storm: true };
  const fx = weather(scene, data)!;
  fx.update(new Camera(), 1);
  expect(scene.children).toHaveLength(3);
  expect(scene.fog).toBeTruthy();
  expect(light.intensity).toBeLessThan(1);
  fx.dispose();
  expect(scene.background).toBe(sky);
  expect(light.intensity).toBe(1);
  expect(scene.children).toEqual([light]);
  expect(scene.fog).toBe(null);
});
