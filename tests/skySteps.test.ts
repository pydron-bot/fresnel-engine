/** The sky's light tables worked out a few rows at a time beside a running game are the ones made in one go. */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { buildAtmosphere } from '../src/webgpu/sky/atmosphere';

const frame = (sunDir: THREE.Vector3, rain = 0) => ({
  dt: 0, time: 0, sunDir, night: 0, mode: 'physical (Hillaire)', rayleighSpace: 'LMS', weatherMode: 'Manual', manualRain: rain, manualWind: 1,
  manualCloudCov: 0.5, manualCloudType: 0.5, manualSnow: 0, underwater: 0, autoExposureOn: false, manualExposure: 1,
}) as const;

describe('a sky made in steps', () => {
  it('is the same sky, in many small pieces, and is not worked out again by the first update', () => {
    const sun = new THREE.Vector3(0.5, 0.4, 0.3).normalize();
    const whole = buildAtmosphere(new THREE.Scene(), 1), steps = buildAtmosphere(new THREE.Scene(), 1);
    whole.update(frame(sun, 0.4));
    const names = [...steps.prepare({ sunDir: sun, rayleighSpace: 'LMS', rain: 0.4, snow: 0 })];
    expect(names.length).toBeGreaterThan(20);
    const made = steps.skyViewTex.version;
    steps.update(frame(sun, 0.4));
    expect(steps.skyViewTex.version).toBe(made);
    expect(steps.skyViewTex.image.data).toEqual(whole.skyViewTex.image.data);
    expect(steps.horizonColor).toEqual(whole.horizonColor);
    expect(steps.zenithColor).toEqual(whole.zenithColor);
    // Another hour or another weather by then: worked out as ever.
    const later = new THREE.Vector3(0.5, 0.1, 0.3).normalize();
    whole.update(frame(later));
    steps.update(frame(later));
    expect(steps.skyViewTex.version).toBeGreaterThan(made);
    expect(steps.skyViewTex.image.data).toEqual(whole.skyViewTex.image.data);
    whole.dispose();
    steps.dispose();
  });
});

/** A worker that runs the engine's own source here, an answer at a time. */
class HandWorker {
  static made: HandWorker[] = [];
  static source: Blob;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  jobs: unknown[] = [];
  ended = false;
  constructor() { HandWorker.made.push(this); }
  postMessage(job: unknown): void { this.jobs.push(structuredClone(job)); }
  terminate(): void { this.ended = true; }
  async answer(): Promise<void> {
    const self = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (data: unknown) => this.onmessage?.({ data }) };
    new Function('self', await HandWorker.source.text())(self);
    const jobs = this.jobs.splice(0);
    for (const data of jobs) self.onmessage!({ data });
  }
}

describe('skies worked out in a worker', () => {
  const at = (y: number) => new THREE.Vector3(0.5, y, 0.3).normalize();
  const near = (a: ArrayLike<number>, b: ArrayLike<number>) => {
    let most = 0;
    for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(THREE.DataUtils.fromHalfFloat(a[i]) - THREE.DataUtils.fromHalfFloat(b[i])));
    return most;
  };

  it('share one worker, which holds on to a sky only while its answer is out, and each gets its own air', async () => {
    const alone = [0, 1].map(() => buildAtmosphere(new THREE.Scene(), 1));
    const rains = [0, 0.9];
    alone.forEach((sky, i) => { sky.update(frame(at(0.4), rains[i])); sky.update(frame(at(0.2), rains[i])); });

    vi.resetModules();
    vi.stubGlobal('Worker', HandWorker);
    const url = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { HandWorker.source = b as Blob; return 'blob:sky'; });
    try {
      const fresh = await import('../src/webgpu/sky/atmosphere');
      const skies = [0, 1].map(() => fresh.buildAtmosphere(new THREE.Scene(), 1));
      skies.forEach((sky, i) => sky.update(frame(at(0.4), rains[i])));
      expect(HandWorker.made).toHaveLength(0);
      // Twice before an answer: the last one counts, and changed air in between is not lost.
      skies.forEach((sky, i) => { sky.update(frame(at(0.3), 1 - rains[i])); sky.update(frame(at(0.2), rains[i])); });
      expect(HandWorker.made).toHaveLength(1);
      const [worker] = HandWorker.made;
      expect(worker.jobs).toHaveLength(2);
      await worker.answer();
      expect(worker.jobs).toHaveLength(2);
      await worker.answer();
      expect(worker.jobs).toHaveLength(0);
      skies.forEach((sky, i) => {
        expect(near(sky.skyViewTex.image.data as Uint16Array, alone[i].skyViewTex.image.data as Uint16Array)).toBeLessThan(0.02);
        expect(sky.horizonColor.r).toBeCloseTo(alone[i].horizonColor.r, 1);
      });

      // An answer to a sky that is gone changes nothing; one that never comes is made up for.
      skies.forEach((sky, i) => sky.update(frame(at(0.1), rains[i])));
      skies[0].dispose();
      const version = skies[0].skyViewTex.version, before = skies[1].skyViewTex.version;
      worker.onerror!();
      expect(worker.ended).toBe(true);
      expect(skies[0].skyViewTex.version).toBe(version);
      skies[1].update(frame(at(0.1), rains[1]));
      expect(skies[1].skyViewTex.version).toBeGreaterThan(before);
      expect(HandWorker.made).toHaveLength(1);
    } finally {
      url.mockRestore();
      vi.unstubAllGlobals();
      HandWorker.made = [];
    }
  });

  it('a world left without dispose() is not kept in memory by the worker', async () => {
    setFlagsFromString('--expose_gc');
    const collect = runInNewContext('gc') as () => void;
    vi.resetModules();
    vi.stubGlobal('Worker', HandWorker);
    const url = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { HandWorker.source = b as Blob; return 'blob:sky'; });
    try {
      const fresh = await import('../src/webgpu/sky/atmosphere');
      const leave = (): WeakRef<THREE.Scene> => {
        const scene = new THREE.Scene(), sky = fresh.buildAtmosphere(scene, 1);
        sky.update(frame(at(0.4)));
        sky.update(frame(at(0.2)));
        return new WeakRef(scene);
      };
      const left = leave();
      const [worker] = HandWorker.made;
      expect(worker.jobs).toHaveLength(1);
      await worker.answer();
      for (let i = 0; i < 10 && left.deref(); i++) {
        await new Promise((r) => setTimeout(r, 5));
        collect();
      }
      expect(left.deref()).toBeUndefined();
      expect(worker.ended).toBe(false);
    } finally {
      url.mockRestore();
      vi.unstubAllGlobals();
      HandWorker.made = [];
    }
  });
});
