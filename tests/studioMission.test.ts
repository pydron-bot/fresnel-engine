import { afterEach, expect, it, vi } from 'vitest';
import { MemoryProjectBackend, projectRef } from 'fresnel-engine/experimental';
import { createVehicleState } from '../src/physics/arcadeVehicle';
import { workspaceStore } from '../examples/studio/project/kinds';
import { prepareGame } from '../examples/studio/publish/game';
import { checkRoute, packMission, sampleMission, readMission } from '../examples/studio/mission/document';
import { checkpoint } from '../examples/studio/mission/runtime';
import { Session, type Pawn } from '../examples/studio/mission/session';

const scene = { version: 1 as const, nodes: [], spawn: [0, 5] as [number, number] };
const sample = () => ({ ...sampleMission('d-0123456789012345', scene), slot: 'p/m', revision: 'v1' });
const foot = () => ({ x: 0, y: 0, z: 5, vy: 0, yaw: 0, pitch: 0 });
const session = (pawn: Pawn = foot()) => new Session(sample(), pawn);
it('keeps cast poses through a cut, a dialogue loop and either exit', () => {
  const a = session(),
    b = session();
  a.tick(3);
  expect(a.mode).toBe('intro');
  a.tick(3);
  b.skip();
  expect(a.cast).toEqual(b.cast);
  expect(a.cast.length).toBeGreaterThan(0);
  a.dialogue!.choices.push({ text: 'Repeat', next: 0 });
  a.choose(2);
  a.choose(0);
  b.choose(1);
  expect(a.replies).toEqual([2, 0]);
  expect(a.run.goal!.label).toBe('Meet the guide');
  expect(b.run.goal!.label).toBe('Reach the relay');
  expect(b.phase).toBe('pressure');
  expect(a.run.elapsed).toBe(0);
});
it('restores mid-hold and switches music exactly once when the goal changes', () => {
  const a = session();
  a.run.goal!.hold = 2;
  a.skip();
  a.choose(0);
  a.pawn.z = 0;
  Object.assign(a.pawn, { yaw: 0.1 });
  a.tick(0.75);
  a.bar = 4;
  a.mix.effects = 0.21;
  const b = new Session(a.data, foot());
  expect(b.restore(a.checkpoint())).toBe(true);
  expect(b.checkpoint()).toBe(a.checkpoint());
  b.tick(1.25);
  expect(b.mode).toBe('play');
  expect(b.phase).toBe('pressure');
  expect(b.bar).toBe(0);
  b.pawn.z = -8;
  b.tick(0.01);
  expect(b.mode).toBe('complete');
  expect(b.run.reward).toBe(250);
  expect(() => b.checkpoint()).toThrow();
});
it('restores forward speed, heading and drive state into a fresh car', () => {
  const a = session(createVehicleState(2, 4, 0.5));
  a.run.mission.goals[1].kind = 'drive';
  a.skip();
  a.choose(1);
  Object.assign(a.pawn, { vz: -8, yawRate: 0.2 });
  a.tick(0.2);
  const b = new Session(a.data, createVehicleState(0, 0, 0));
  expect(b.restore(a.checkpoint())).toBe(true);
  expect(b.pawn).toEqual(a.pawn);
  b.tick(75);
  expect(b.phase).toBe('pressure');
  b.tick(15);
  expect(b.mode).toBe('failed');
  expect(b.run.reward).toBe(0);
});
it('rejects inconsistent or stale checkpoints atomically', () => {
  const a = session(),
    b = session();
  a.skip();
  a.choose(1);
  a.tick(0.01);
  for (const edit of [
    { revision: 'older' },
    { version: 2 },
    { pawn: {} },
    { cast: [] },
    { time: 0 },
    { replies: [] },
    { replies: [8] },
    { index: 0 },
    { held: 2 },
    { bar: -1 },
    { mix: null },
    { phase: 'drive' },
    { elapsed: 90 },
  ]) {
    expect(b.restore(JSON.stringify({ ...JSON.parse(a.checkpoint()), ...edit }))).toBe(false);
    expect(b.mode).toBe('intro');
    expect(b.pawn).toEqual(foot());
  }
});
it('exports linked recordings and scores once, rejects a missing asset and invalidates edits', async () => {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Tower');
  let id = '',
    sceneId = '';
  await p.commit('Add a mission', async (d) => {
    sceneId = await d.add('scene', 'Clifftop', scene);
    const data = sampleMission(sceneId, scene);
    const sound = data.mission.sound!;
    sound.cues[0].voice = { name: 'Ping', pcm: 'AQACAA==' };
    sound.cues[1].voice = sound.cues[0].voice;
    id = await d.add('studio-mission', 'Signal', await packMission(d, data));
    d.set({ entry: projectRef('studio-mission', id) });
  });
  const data = await readMission(p, id);
  const one = await prepareGame(p.contents());
  expect(one.hasMission).toBe(true);
  expect(JSON.parse(one.json).mission.mission).toEqual(data.mission);
  expect(one.used.filter((u) => u.name.endsWith('.wav'))).toHaveLength(1);
  const source = p.contents();
  source.manifest.assets = {};
  await expect(prepareGame(source)).rejects.toThrow(/missing/);
  await p.commit('Move start', (d) => d.write(sceneId, { ...scene, spawn: [1, 5] }));
  const two = await prepareGame(p.contents());
  expect(JSON.parse(two.json).mission.revision).not.toBe(JSON.parse(one.json).mission.revision);
});
it('refuses impossible objectives', () => {
  const { mission } = sample();
  mission.goals[0].kind = 'stop';
  expect(() => checkRoute(mission, scene)).toThrow(/action/);
  mission.goals[0].kind = 'reach';
  mission.goals[0].x = 40;
  expect(() => checkRoute(mission, scene)).toThrow(/walking/);
});

afterEach(() => vi.unstubAllGlobals());
it('keeps one checkpoint for a mission, whatever becomes of the game, and says when it no longer fits', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null });
  const a = session();
  expect(checkpoint(a.data, false)).toEqual({});
  a.skip();
  a.choose(0);
  data.set('studio:mission:p/m', a.checkpoint());
  expect(checkpoint(a.data, false)).toEqual({ save: a.checkpoint() });
  expect(checkpoint({ ...a.data, revision: 'v2' }, false)).toEqual({ stale: true });
  expect(checkpoint(a.data, true)).toEqual({ stale: true }); // on foot then, by car now
  expect(checkpoint({ ...a.data, previewAt: 0 }, false)).toEqual({});
  expect(checkpoint({ ...a.data, slot: 'p/other' }, false)).toEqual({});
  data.set('studio:mission:p/m', '{ half');
  expect(checkpoint(a.data, false)).toEqual({ stale: true });
  vi.stubGlobal('localStorage', { getItem: () => { throw Error('blocked'); } });
  expect(checkpoint(a.data, false)).toEqual({});
});
it('starts again when it is left in a shot or a conversation, which hold no progress', () => {
  const a = session();
  a.tick(1);
  expect(() => a.checkpoint()).toThrow();
  a.skip();
  expect(a.mode).toBe('story');
  expect(() => a.checkpoint()).toThrow();
});
