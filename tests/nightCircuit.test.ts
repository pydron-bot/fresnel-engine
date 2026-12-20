import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CharacterBatch } from '../src/kits/characters/index';
import { NightCircuit, nightRoutes } from '../examples/curbside-city/nightCircuit';
import { PedRagdolls } from '../examples/curbside-city/pedRagdolls';

function game() {
  let data: string | null = null;
  const store = {
    getItem: () => data,
    setItem: (_: string, s: string) => {
      data = s;
    },
  };
  return { run: new NightCircuit(store), store };
}
it('places every gate on a real intersection and carries medals and unlocks across launches', () => {
  const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8'));
  const { run, store } = game();
  expect(run.start(1, 1, 'sports')).toBe(false);
  for (let i = 0; i < nightRoutes.length; i++) {
    expect(run.start(i, 1, 'sports')).toBe(true);
    for (const [x, z] of run.mission.gates) {
      expect(
        map.roads.nodes.some((p: { x: number; z: number }) => p.x === x && p.z === z),
        String([i, x, z]),
      ).toBe(true);
      if (run.speedGate) {
        expect(run.step(1, x, z, 4, 1, 'sports', true, false)).toBeUndefined();
        expect(run.missed).toBe(true);
      }
      run.step(5, x, z, 16, 1, 'sports', true, false);
    }
    expect(run.phase).toBe('won');
    expect(run.stars).toBe(3);
    expect(run.step(1, ...run.target, 20, 1, 'sports', true, false)).toBeUndefined();
    expect(new NightCircuit(store).records).toHaveLength(i + 1);
  }
  run.start(2, 1, 'sports');
  run.step(1, 0, 0, 10, 0.7, 'sports', true, false);
  run.step(1, 0, 0, 10, 1, 'sports', true, false);
  expect(run.step(1, 0, 0, 10, 0.75, 'sports', true, false)).toBe('failed');
  expect(run.reason).toBe('Broken seal');
});
it('handles timeouts, abandoned cars, autopilot, damaged saves and blocked storage', () => {
  const r = new NightCircuit({
    getItem() {
      return '[{"stars":100,"time":-2}]';
    },
    setItem() {
      throw Error();
    },
  });
  expect(r.records).toHaveLength(0);
  for (const [dt, driving, auto] of [
    [120, true, false],
    [1, false, false],
    [1, true, true],
  ] as const) {
    r.start(0, 1, 'sports');
    expect(r.step(dt, 0, 0, 0, 1, 'sports', driving, auto)).toBe('failed');
  }
  r.start(0, 1, 'sports');
  for (const g of r.mission.gates) r.step(14, ...g, 0, 0.8, 'sports', true, false);
  expect(r.stars).toBe(1);
  expect(r.saved).toBe(false);
  expect(r.records).toHaveLength(1);
});
it('runs one high-tier DMS impact on stocky crowd bones, then blends back and releases the budget', async () => {
  const buf = readFileSync('examples/public/assets/curbside/ped_stocky.glb');
  const gltf = await new GLTFLoader().parseAsync(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  );
  const batch = new CharacterBatch('', 'ped_stocky');
  batch.useModel(gltf.scene, gltf.animations);
  const pool = new PedRagdolls('high', () => 0);
  const p = { x: 5, z: 7, speed: 0, yaw: 0, vx: 3, vz: 0, timer: 2.5, mode: 'down' };
  const m = batch.create({});
  m.root.position.set(5, 0, 7);
  m.update(1 / 60, 0);
  expect(pool.knock(p, m, 4, 7, 7, 'car')).toBe(true);
  expect(pool.modeOf(p)).toBe('dms');
  const p2 = { ...p, x: 9 };
  const other = batch.create({});
  expect(pool.knock(p2, other, 8, 7, 7, 'car')).toBe(true);
  expect(pool.modeOf(p2)).toBe('active');
  for (let i = 0; i < 60; i++) {
    pool.step(1 / 60, i / 60);
    m.update(1 / 60, 0, true, 2);
    const rig = (m as unknown as { rig: import('three').Object3D }).rig;
    expect(rig.position.length()).toBeLessThan(6);
    expect(rig.getObjectByName('hips')!.quaternion.length()).toBeCloseTo(1);
  }
  p.timer = 0.2;
  pool.step(1 / 60, 1);
  expect(p.x).toBeGreaterThan(5);
  expect(m.following).toBe(false);
  expect(pool.articulated).toBeNull();
  pool.setTier('phone');
  p.timer = 2;
  expect(pool.knock(p, m, 4, 7, 7, 'car')).toBe(true);
  expect(pool.modeOf(p)).toBe('active');
});

import { GhostTrack } from '../examples/curbside-city/ghostTrack';
it('samples compact replays across the yaw seam, skips teleports and rejects malformed input', () => {
  const track = new GhostTrack(),
    p = { x: 0, z: 0, yaw: 0 };
  track.record(0, 0, 0, Math.PI - 0.1);
  track.record(0.1, 2, 0, 0);
  track.record(0.2, 6, 0, -Math.PI + 0.1);
  track.record(0.4, 250, 0, 0);
  const again = GhostTrack.read(JSON.parse(JSON.stringify(track)));
  expect(again.length).toBe(3);
  expect(again.sample(0.1, p)).toBe(true);
  expect(p.x).toBeCloseTo(3);
  expect(p.yaw).toBeCloseTo(Math.PI);
  expect(again.sample(0.3, p)).toBe(false);
  expect(GhostTrack.read([0, 0, 0, 1, 2, 0, 0, 1]).length).toBe(0);
  expect(GhostTrack.read([0, NaN, 0, 0]).length).toBe(0);
});
it('retains the best ghost on a slower replay', () => {
  const { run, store } = game();
  for (const dt of [3, 9]) {
    run.start(0, 1, 'sports');
    for (const [x, z] of run.mission.gates) run.step(dt, x, z, 12, 1, 'sports', true, false);
  }
  const loaded = new NightCircuit(store);
  loaded.start(0, 1, 'sports');
  expect(loaded.records[0].time).toBe(15);
  expect(loaded.best.toJSON()[0]).toBe(3000);
});
