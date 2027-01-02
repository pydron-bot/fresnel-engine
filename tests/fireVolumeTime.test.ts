/**
 * The fire volume's clock and the end of its smoke, without a GPU: the real `FireVolume` and `FireSimulation` on a
 * stand-in for the card, one cell of smoke that loses what the solver is told to take (`exp(-dissipation * dt)`, as
 * `smoke.ts` does) and holds its bricks while it is denser than the cutoff. Nothing mixes it with air: it lasts longest.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';

interface Card { time: number; steps: number; smoke: number; activeBrickCount: number; most: number; lost: number[] }
const cards = vi.hoisted(() => [] as unknown[]) as Card[];

vi.mock('../src/experimental/fireVolume/engine/FluidSimulation', () => ({
  FluidSimulation: {
    create: async () => {
      const card = {
        time: 0, steps: 0, smoke: 0, most: 1, activeBrickCount: 0, cutoff: 0, voxelBudget: 0, ground: true, grown: false,
        poolLimited: false, useF16: false, poolSlots: 64, memoryBytes: 0, meshMemoryBytes: 0, forceMemoryBytes: 0, renderBricks: { boxes: [] },
        lost: [] as number[],
        step(frame: { simulation: { dissipation: number }; sources: { smokeRate: number }[] }, dt: number) {
          if (!(dt > 0) || dt > 1 / 30) throw new Error('Simulation step must be in (0, 1/30].');
          this.time += dt;
          this.steps++;
          this.lost.push(frame.simulation.dissipation);
          this.smoke *= Math.exp(-frame.simulation.dissipation * dt);
          if (frame.sources.some((s) => s.smokeRate > 0)) this.smoke = this.most;
          this.activeBrickCount = this.smoke > this.cutoff ? 20 : 0;
        },
        reserve() {}, showSolverField() {}, dispose() {},
        resize() {},
        reset() { this.time = 0; this.smoke = 0; this.activeBrickCount = 0; },
      };
      cards.push(card);
      return card;
    },
  },
}));

vi.mock('../src/experimental/fireVolume/library/SceneVolumeRenderer', async () => {
  const { Mesh } = await import('three/webgpu');
  return {
    SceneVolumeRenderer: {
      create: async (_: unknown, fluid: Card) => Object.assign(new Mesh(), {
        visible: false, sliceBytes: 0, memoryBytes: 0, trims: 0,
        update(this: { visible: boolean }) { this.visible = fluid.activeBrickCount > 0; },
        reset(this: { visible: boolean }) { this.visible = false; },
        trim(this: { trims: number }) { this.trims++; },
        invalidate() {}, setDebug() {}, setExternalLighting() {}, setFog() {}, ensurePrewarmBindings() {}, dispose() {},
      }),
    },
  };
});

import { FireVolume, type FireVolumeOptions } from '../src/experimental/fireVolume/fireVolume';
import { volumeMarchWgsl } from '../src/experimental/fireVolume/engine/shaders/volumeMarch';

const camera = new THREE.PerspectiveCamera(50, 1.6, 0.1, 500);
camera.position.set(0, 3, 10);
camera.updateMatrixWorld();

async function make(options: Partial<FireVolumeOptions> = {}) {
  const device = { features: new Set(['texture-formats-tier1']), lost: new Promise(() => {}) };
  const renderer = { backend: { isWebGPUBackend: true, device }, init: async () => {} } as unknown as THREE.WebGPURenderer;
  const vol = (await FireVolume.create({ renderer, ...options }))!;
  return { vol, card: cards.at(-1)! };
}

beforeEach(() => { cards.length = 0; });

describe('the fire burns as fast as the clock runs', () => {
  /** How much of `seconds` the solver has simulated, with frames of `1 / fps`, give or take `shake` of it. */
  const speed = async (fps: number, options: Partial<FireVolumeOptions> = {}, shake = 0) => {
    const { vol, card } = await make(options);
    vol.start(0, 0, 0, {});
    let real = 0;
    for (let i = 0; real < 20; i++) {
      const dt = (1 + shake * Math.sin(i * 2.4)) / fps;
      real += dt;
      vol.update(dt, camera);
    }
    return { speed: card.time / real, steps: card.steps / real, dropped: vol.stats().droppedTime / real };
  };

  it.each([30, 31, 35, 40, 45, 50, 58, 60, 61, 75, 90, 100, 120, 144, 240])('at %i frames a second', async (fps) => {
    for (const shake of [0, 0.08]) {
      const got = await speed(fps, {}, fps < 31 ? 0 : shake);
      expect(got.speed).toBeGreaterThan(0.99);
      expect(got.speed).toBeLessThan(1.01);
      expect(got.dropped).toBe(0);
      // A fast card doesn't pay for more than it needs: about 30 steps a second.
      if (fps >= 58) expect(got.steps).toBeLessThan(40);
      else expect(got.steps).toBeLessThanOrEqual(fps + 0.1);
    }
  });

  it('as a frame rate goes up and down around 30', async () => {
    const { vol, card } = await make();
    vol.start(0, 0, 0, {});
    let real = 0;
    for (let i = 0; i < 900; i++) {
      const dt = 1 / (30 + 2 * ((i >> 3) % 2) + 0.2);
      real += dt;
      vol.update(dt, camera);
    }
    expect(card.time / real).toBeGreaterThan(0.99);
  });

  it.each([
    ['one and two refreshes in turn', [1, 2].map((n) => n / 59.94)],
    ['one, two and two refreshes', [1, 2, 2].map((n) => n / 59.94)],
    ['16 and 40 ms', [0.016, 0.04]],
    ['18 and 36 ms', [0.018, 0.036]],
    ['one frame of 50 ms in thirty', Array.from({ length: 30 }, (_, i) => (i ? 1 / 60 : 0.05))],
  ])('with long and short frames: %s', async (_, frames) => {
    const { vol, card } = await make();
    vol.start(0, 0, 0, {});
    let real = 0;
    for (let i = 0; real < 30; i++) {
      const dt = frames[i % frames.length];
      real += dt;
      vol.update(dt, camera);
    }
    expect(card.time / real).toBeGreaterThan(0.99);
    expect(card.time / real).toBeLessThan(1.01);
    expect(vol.stats().droppedTime / real).toBeLessThan(0.002);
    expect(card.steps / real).toBeLessThan(40);
  });

  it('with every option that has to do with it', async () => {
    expect((await speed(20, { maxSubsteps: 2 })).speed).toBeGreaterThan(0.99);
    expect((await speed(60, { simHz: 15 })).speed).toBeGreaterThan(0.99);
    expect((await speed(60, { simHz: 60 })).steps).toBeGreaterThan(59);
    expect((await speed(144, { simHz: 120 })).speed).toBeGreaterThan(0.99);
    expect((await speed(60, { timeMode: 'slow' })).speed).toBeGreaterThan(0.99);
    for (const fps of [100, 144, 165, 200, 240]) expect((await speed(fps, { timeMode: 'slow' })).speed, `slow at ${fps}`).toBeGreaterThan(0.98);
    expect((await speed(30, { timeMode: 'slow' })).speed).toBeCloseTo(0.5, 1);
  });

  it('takes one step a frame below 30, and counts what it drops', async () => {
    const got = await speed(20);
    expect(got.steps).toBeCloseTo(20, 0);
    expect(got.speed).toBeCloseTo(2 / 3, 1);
    expect(got.speed + got.dropped).toBeCloseTo(1, 1);
  });
});

describe('the smoke of a lone blast', () => {
  /** When the last of it is gone, s: smoke of density `most` once the blast has made it all. */
  const gone = async (most: number, what: (vol: FireVolume, t: number) => void = () => {}) => {
    const { vol, card } = await make();
    card.most = most;
    vol.update(1 / 60, camera);
    vol.trigger(0, 0, 0, {});
    let end = 0;
    for (let i = 1; i < 90 * 60 && !end; i++) {
      what(vol, i / 60);
      vol.update(1 / 60, camera);
      if (i > 60 && !card.activeBrickCount) end = i / 60;
    }
    return { end, vol, card };
  };

  it('is there past 11 s, thins out softly, and is gone by 25 s however thick it was', async () => {
    for (const most of [0.5, 1, 3, 8]) {
      const { end, card } = await gone(most);
      expect(end, `density ${most}`).toBeGreaterThan(12);
      expect(end, `density ${most}`).toBeLessThan(25);
      // Never a jump: no step takes much more than the one before.
      for (let i = 1; i < card.lost.length; i++) expect(card.lost[i] - card.lost[i - 1]).toBeLessThan(0.04);
    }
  });

  it('gives everything back once it is gone', async () => {
    const { vol } = await gone(1);
    expect(vol.active).toBe(false);
    for (let i = 0; i < 11; i++) vol.update(1, camera);
    expect((vol.sim.volumeMesh as unknown as { trims: number }).trims).toBe(1);
  });

  it('does not take the smoke of a fire that burns beside it, and lets that go, too, once it is out', async () => {
    const { vol, card } = await make();
    const h = vol.start(0, 0, 0, { fadeSeconds: 1 });
    vol.trigger(2, 0, 0, {});
    for (let i = 0; i < 40 * 60; i++) vol.update(1 / 60, camera);
    expect(card.lost.at(-1)).toBeCloseTo(0.045);
    vol.stop(h);
    for (let i = 0; i < 20 * 60; i++) vol.update(1 / 60, camera);
    expect(card.activeBrickCount).toBe(0);
  });

  it('takes nothing from the next blast', async () => {
    const { vol, card } = await gone(3);
    for (let i = 0; i < 5 * 60; i++) vol.update(1 / 60, camera);
    card.lost.length = 0;
    vol.trigger(0, 0, 0, {});
    for (let i = 0; i < 60; i++) vol.update(1 / 60, camera);
    expect(Math.max(...card.lost)).toBeCloseTo(0.045);
  });
});

describe('the detail close by', () => {
  it('never jumps: a phase is left out only where it weighs nothing', () => {
    const from = volumeMarchWgsl.indexOf('fn fireProApplyDetail(');
    const code = volumeMarchWgsl.slice(from, volumeMarchWgsl.indexOf('let billow', from));
    const blendOf = new Function('phaseA', 'abs', 'clamp', `return ${/let blend = (.+);/.exec(code)![1]};`);
    const [a, b] = [...code.matchAll(/if (blend [<>] [\d.]+) \{/g)].map((m) => new Function('blend', `return ${m[1]};`));
    const weight = (phase: number) => {
      const blend = blendOf(phase, Math.abs, (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x)));
      return { a: a(blend) ? 1 - blend : 0, b: b(blend) ? blend : 0, both: a(blend) && b(blend) };
    };
    let both = 0, last = weight(0);
    for (let i = 0; i <= 10_000; i++) {
      const now = weight((i % 10_000) / 10_000);
      expect(now.a + now.b).toBeCloseTo(1, 9);
      expect(Math.abs(now.a - last.a)).toBeLessThan(0.001);
      if (now.both) both++;
      last = now;
    }
    // Each starts anew (A at 0, B at a half) unseen, and as much of the time only one is worked out as before.
    expect(weight(0).a).toBe(0);
    expect(weight(0.5).b).toBe(0);
    expect(both / 10_000).toBeCloseTo(0.84, 2);
  });
});
