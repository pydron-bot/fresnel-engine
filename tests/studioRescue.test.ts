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

import { MemoryProjectBackend, projectRef } from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { prepareGame } from '../examples/studio/publish/game';
import { packMission, sampleMission, type MissionFile } from '../examples/studio/mission/document';
import { Session, type MissionGame } from '../examples/studio/mission/session';
import { mapBounds } from '../examples/studio/mission/routeMap';

it('plots negative tiles and refuses a gap', () => {
  const world = islandWorld('Gaps');
  world.tiles.splice(4, 1);
  const { point } = mapBounds(world);
  expect(point(0.5, 0.5)).toBeUndefined();
  expect(point(0.5, 0.125)).toEqual({ x: 0, z: -45 });
  expect(point(0.5, 1)).toBeUndefined();
});
it('resumes a copy edit and a matching legacy build, but rejects moving the rescue', async () => {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Mayday');
  let id = '';
  await p.commit('Route', async (d) => {
    const world = islandWorld('Gale'),
      wid = await d.add('world', 'Gale', world);
    id = await d.add('studio-mission', 'Safety', await packMission(d, sampleMission(wid, world, 'world')));
    d.set({ entry: projectRef('studio-mission', id) });
  });
  const build = async () => JSON.parse((await prepareGame(p.contents())).json).mission as MissionGame;
  const create = (data: MissionGame) => new Session(data, { x: 0, y: 0, z: -27, vy: 0, yaw: 0, pitch: 0 });
  const a = await build(),
    s = create(a);
  s.skip();
  s.choose(0);
  const save = s.checkpoint();
  const old = JSON.stringify({ ...JSON.parse(save), revision: a.legacyRevision });
  expect(create(a).restore(old)).toBe(true);
  const update = (move: boolean) =>
    p.commit('Edit goal', async (d) => {
      const file = (await d.read(id)) as MissionFile;
      const goal = file.script.missions[0].goals[0];
      if (move) goal.z -= 1;
      else goal.label = 'New wording';
      await d.write(id, file);
    });
  await update(false);
  const copy = await build();
  expect(copy.legacyRevision).not.toBe(a.legacyRevision);
  expect(create(copy).restore(save)).toBe(true);
  expect(create(copy).restore(old)).toBe(false);
  await update(true);
  expect(create(await build()).restore(save)).toBe(false);
});
