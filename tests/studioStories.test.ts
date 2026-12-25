import { it, expect } from 'vitest';
import { Group } from 'three';
import { CollisionWorld } from '../src/physics/collision';
import { MemoryProjectBackend, EntityEditor, projectRef } from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { prepareGame } from '../examples/studio/publish/game';
import { studioTypes } from '../examples/studio/project/components';
import { keyGate } from '../examples/studio/behavior/sample';
import { addPass } from '../examples/studio/mission/pass';
import { storyKind, type StoryFile } from '../examples/studio/mission/story';
import { checkRoute, sampleMission, packMission } from '../examples/studio/mission/document';
import { Journey } from '../examples/studio/mission/journey';
import { escort } from '../examples/studio/mission/guide';
import { walkingGraph } from '../examples/studio/motion/document';
import type { MissionGame } from '../examples/studio/mission/session';
const project = () => workspaceStore(new MemoryProjectBackend()).create('Pass');
const pawn = () => ({ x: 0, y: 0, z: -13, yaw: 0, pitch: 0, vy: 0 });
async function sample() {
  const p = await project();
  const id = await addPass(p);
  const site = await prepareGame(p.contents());
  return { p, id, data: JSON.parse(site.json).mission as MissionGame, layout: JSON.parse(site.json).layout };
}
function finish(j: Journey) {
  const goal = j.session.run.goal!;
  Object.assign(j.pawn, { x: goal.x, z: goal.z });
  j.session.tick(1 / 60);
  expect(j.session.mode).toBe('complete');
  return j.advance();
}
it.each([0, 1])('publishes, crosses a seam and reloads route %i from one save', async (reply) => {
  const { data, layout } = await sample();
  expect(layout.tiles).toHaveLength(9);
  const first = new Journey(data, pawn());
  first.session.choose(reply);
  expect(finish(first)).toBe(true);
  expect(first.index).toBe(reply + 1);
  first.pawn.z = -21;
  first.guide = { x: 1, z: -22, yaw: 1.4 };
  const second = new Journey(data, pawn());
  expect(second.restore(first.checkpoint())).toBe(true);
  expect(second.guide).toEqual(first.guide);
  expect(second.pawn.z).toBe(-21);
  expect(second.index).toBe(reply + 1);
  if (!reply) expect(finish(second)).toBe(true);
  expect(finish(second)).toBe(false);
  expect(second.reward + second.session.run.reward).toBe(reply ? 150 : 300);
});
it('does not let a changed route redirect an existing checkpoint or move the player', async () => {
  const { data } = await sample();
  const j = new Journey(data, pawn());
  j.session.choose(0);
  finish(j);
  const save = JSON.parse(j.checkpoint());
  save.trail[0].replies = [1];
  const other = new Journey(data, pawn());
  expect(other.restore(JSON.stringify(save))).toBe(false);
  expect(other.pawn).toEqual(pawn());
  expect(new Journey({ ...data, revision: 'changed' }, pawn()).restore(j.checkpoint())).toBe(false);
});
it('uses the elapsed time or banked reward and can resume at a conversation', async () => {
  const { data } = await sample();
  const [a, , b] = data.story!.chapters;
  b.script.story = a.script.story;
  for (const test of ['seconds', 'reward'] as const) {
    a.when = { test, value: test === 'seconds' ? 1 : 50, then: b.mission };
    const j = new Journey(data, pawn());
    j.session.choose(0);
    finish(j);
    expect(j.index).toBe(2);
    const resume = new Journey(data, pawn());
    expect(resume.restore(j.checkpoint())).toBe(true);
    expect(resume.session.mode).toBe('story');
    expect(resume.reward).toBe(50);
  }
});
it('checks branches, exit replies and objectives on the shipped terrain', async () => {
  const { p, id, layout, data } = await sample();
  const file = await p.read<StoryFile>(id);
  const [a, b] = file.chapters;
  b.next = a.mission;
  expect(() => storyKind.check(file)).toThrow(/later/);
  b.next = null;
  a.when!.value = 3;
  await p.commit('Change exit', (d) => d.write(id, file));
  await expect(prepareGame(p.contents())).rejects.toThrow(/exit reply/);
  data.mission.goals[0].x = 90;
  expect(() => checkRoute(data.mission, layout)).toThrow(/tile/);
});
it('uses the resolved component scene and includes the prefab behavior in mission games', async () => {
  const p = await project();
  let scene = '';
  await new EntityEditor(p, studioTypes).edit('Gate', async (edit) => {
    scene = (await keyGate(edit)).scene;
  });
  await p.commit('Add mission', async (d) => {
    const data = sampleMission(scene, { version: 1, nodes: [] }, 'entities');
    const id = await d.add('studio-mission', 'Relay', await packMission(d, data));
    d.set({ entry: projectRef('studio-mission', id) });
  });
  const game = await prepareGame(p.contents());
  expect(game.hasMission && game.hasBehaviors).toBe(true);
  expect(game.json).not.toContain('export function');
});
it('walks around a wall, waits and turns to face the player, then continues', () => {
  const scene = new Group(),
    p = { x: 0, z: 2 };
  const world = new CollisionWorld();
  world.addBox('wall', -1, -4, 1, -3, 'solid', 4, 0);
  const guide = escort(
    { name: 'Guide', graph: walkingGraph(), wait: 4 },
    scene,
    () => 0,
    () => true,
    world,
    p,
    { x: 0, z: 0, yaw: 0 },
  );
  const tick = () => guide.step(1 / 60, { x: 0, z: -9 });
  for (let i = 0; i < 120; i++) tick();
  expect(tick()).toBe('waiting');
  const at = guide.spot();
  expect(at.z).toBeLessThan(-1);
  expect(at.yaw).toBeCloseTo(Math.atan2(-at.x, 2 - at.z));
  let detour = false;
  for (let i = 0; i < 500; i++) {
    p.z = guide.spot().z + 1;
    tick();
    const { x, z } = guide.spot();
    if (z < -3 && z > -4) {
      expect(Math.abs(x)).toBeGreaterThan(1);
      detour = true;
    }
  }
  expect(detour).toBe(true);
  expect(guide.spot().z).toBeLessThan(-8);
  guide.dispose();
  expect(scene.children).toHaveLength(0);
});
