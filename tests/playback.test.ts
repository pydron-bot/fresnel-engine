import { expect, it } from 'vitest';
import { Group } from 'three/webgpu';
import { samplePlayback } from './docs/playback';
import { GhostTrack } from '../src/experimental/ghostTrack';
import { CrowdImpact } from '../src/kits/characters/crowdImpact';

it('exercises the public replay, detail, collision and recovery guide', () => {
  const r = samplePlayback();
  expect(r.pose.x).toBe(0.5);
  expect(r.pose.z).toBe(1.5);
  expect(r.pose.yaw).toBeCloseTo(Math.PI);
  expect(r.detail).toBe(84);
  expect(r.active).toBe(false);
  expect(r.converged).toBe(true);
});
it('caps recording at ten minutes, ignores backwards time, and protects the live track from edits', () => {
  const g = new GhostTrack();
  for (let i = 0; i <= 610 * 60; i++) g.record(i / 60, i / 600, 0, 0);
  expect(g.length).toBe(3001);
  g.record(1, 0, 0, NaN);
  g.record(0.1, 0, 0, 0);
  expect(g.end).toBe(600);
  const snapshot = g.toJSON(),
    copy = GhostTrack.read(snapshot);
  snapshot[1] = 4;
  expect(g.toJSON()[1]).toBe(0);
  expect(copy.toJSON()[1]).toBe(0);
  expect(GhostTrack.read(snapshot, 601).length).toBe(0);
  expect(GhostTrack.read(snapshot, NaN).length).toBe(0);
  expect(GhostTrack.read(snapshot, 599).length).toBe(0);
});
it('samples exact timestamps without bridging time gaps', () => {
  const g = new GhostTrack(),
    pose = { x: 4, z: 9, yaw: 0 };
  g.record(2, 1, 2, 3);
  expect(g.sample(2, pose)).toBe(true);
  g.record(3, 5, 6, 7);
  expect(g.sample(2.9, pose)).toBe(false);
  expect(pose.x).toBe(1);
  expect(g.sample(3, pose)).toBe(true);
  expect(pose.x).toBe(5);
  expect(g.sample(3.2, pose)).toBe(false);
});
it('rejects incomplete or non-finite crowd targets without driving a stale rig', () => {
  const p = new CrowdImpact(() => 0);
  const root = new Group();
  expect(p.begin(root, 0, 0, 0, 1, 0, 4)).toBe(false);
  root.name = 'root';
  const hips = new Group();
  hips.name = 'hips';
  root.add(hips);
  expect(p.begin(root, 0, 0, 0, 1, 0, 4)).toBe(true);
  p.step(0.02);
  expect(p.active).toBe(true);
  expect(p.begin(root, NaN, 0, 0, 1, 0, 4)).toBe(false);
  p.hit(1, 0, 1);
  p.step(0.05);
  expect(p.active).toBe(false);
});
