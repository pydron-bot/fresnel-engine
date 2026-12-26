import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { LightningSystem } from '../src/webgpu/sky/lightning';
import type { PlacedSound } from '../src/audio/soundSpace';
import { WeatherSound } from '../src/audio/weatherSound';
import { FakeAudio, type FakeNode, type FakeParam } from './helpers/fakeAudio';

describe('the master level of the weather', () => {
  const setup = () => {
    const audio = new FakeAudio(), out = audio.node('out'), sides = [audio.node('left'), audio.node('right')], strike = audio.node('strike');
    const weather = new WeatherSound(audio.context, out as unknown as AudioNode, 0.5, sides as unknown as AudioNode[]);
    /** The gain right before `to`. */
    const before = (to: FakeNode): number[] => audio.nodes.filter((n) => n.to.has(to)).map((n) => (n.gain as FakeParam).at(audio.currentTime));
    return { audio, out, sides, strike, weather, before };
  };
  it('is that of the rain, of a wind with a side and of thunder with a place, and changes them all', () => {
    const { audio, out, sides, strike, weather, before } = setup();
    weather.thunder(400, 0, { input: strike, keep() {} } as unknown as PlacedSound);
    expect([out, ...sides, strike].map(before)).toEqual([[0.5], [0.5], [0.5], [0.5]]);
    weather.setVolume(0);
    audio.currentTime += 2;
    for (const to of [out, ...sides, strike]) expect(before(to)[0]).toBeLessThan(1e-6);
    // The next one starts as loud as it is set now, and is taken off its place when it is over.
    (audio.started.find(({ node }) => node.onended)!.node.onended as () => void)();
    expect(before(strike)).toEqual([]);
    weather.thunder(400, 0, { input: strike, keep() {} } as unknown as PlacedSound);
    expect(before(strike)).toEqual([0]);
    weather.dispose();
    expect([out, ...sides, strike].flatMap(before)).toEqual([]);
  });
});

describe('6.19 lightning', () => {
  it('a strike: leader, then the return stroke fires onStrike once, flickers with restrikes, and is gone in < 1.5 s', () => {
    const L = new LightningSystem(1, 42);
    L.groundAt = () => 120;
    L.cloudBase = 1500;
    const cam = new THREE.Vector3(0, 150, 0);
    const fired: number[] = [];
    L.onStrike = (s) => fired.push(s.distance);
    const info = L.strike(cam, { azimuth: 90, distance: 3000 });
    expect(info.ground.x).toBeCloseTo(3000, 3); // azimuth 90° = east (+x)
    expect(info.ground.y).toBe(120);
    expect(info.top.y).toBeGreaterThanOrEqual(1500);
    const flashes: number[] = [];
    let t = 0;
    for (; t < 2; t += 1 / 120) {
      L.update(1 / 120, cam, 1 / 800);
      flashes.push(L.flash);
      if (t < 0.1) expect(fired.length).toBe(0); // still the leader
    }
    expect(fired).toEqual([3000]);
    // Restrikes: the flash rises again after falling at least once.
    let rises = 0;
    for (let i = 2; i < flashes.length; i++) if (flashes[i] > flashes[i - 1] + 0.05 && flashes[i - 1] < flashes[i - 2]) rises++;
    expect(rises).toBeGreaterThanOrEqual(1);
    expect(Math.max(...flashes)).toBeGreaterThan(0.5);
    expect(flashes[flashes.length - 1]).toBe(0);
    expect(L.mesh.visible).toBe(false);
  });

  it('rate: strikes arrive at about `rate` a minute; nearer strikes flash brighter', () => {
    const L = new LightningSystem(1, 7);
    const cam = new THREE.Vector3();
    let n = 0;
    L.onStrike = () => n++;
    L.rate = 6;
    for (let i = 0; i < 60 * 60 * 10; i++) L.update(1 / 60, cam, 1 / 800); // 10 minutes
    expect(n).toBeGreaterThan(35);
    expect(n).toBeLessThan(90);
    const peak = (d: number) => {
      const M = new LightningSystem(1, 3);
      M.strike(cam, { distance: d, azimuth: 0 });
      let p = 0;
      for (let i = 0; i < 120; i++) { M.update(1 / 120, cam, 1 / 800); p = Math.max(p, M.flash); }
      return p;
    };
    expect(peak(2000)).toBeGreaterThan(peak(10000));
  });
});

describe('6.19 weather sound', () => {
  function fakeCtx() {
    const log = { starts: [] as number[] };
    const mkParam = () => {
      const p: Record<string, unknown> = { value: 0 };
      for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) p[m] = () => p;
      return p;
    };
    const node = (): unknown => new Proxy({} as Record<string | symbol, unknown>, {
      get(o, k) {
        if (k in o) return o[k];
        if (typeof k !== 'string' || k === 'then') return undefined;
        if (['gain', 'frequency', 'Q', 'playbackRate'].includes(k)) return (o[k] = mkParam());
        if (k === 'connect') return (d: unknown) => d;
        if (k === 'start') return (t?: number) => { log.starts.push(t ?? 0); };
        return () => undefined;
      },
      set(o, k, v) { o[k] = v; return true; },
    });
    const ctx = new Proxy({ currentTime: 10, sampleRate: 4000 } as Record<string, unknown>, {
      get(o, k) {
        if (k in o) return o[k as string];
        if (k === 'createBuffer') return (ch: number, len: number, sr: number) => ({ length: len, sampleRate: sr, numberOfChannels: ch, getChannelData: () => new Float32Array(len) });
        if (typeof k === 'string' && k.startsWith('create')) return () => node();
        return undefined;
      },
    });
    return { ctx: ctx as unknown as BaseAudioContext, log, dest: node() as AudioNode };
  }

  it('thunder arrives distance / 343 s later; at most four rolls at once', () => {
    const f = fakeCtx();
    const ws = new WeatherSound(f.ctx, f.dest);
    const before = f.log.starts.length;
    expect(ws.thunder(3430)).toBeCloseTo(10, 6);
    // The roll starts at currentTime + 10 s.
    expect(f.log.starts.slice(before)).toContain(20);
    expect(ws.thunder(800)).toBeGreaterThan(0); // near: crack + thump too
    ws.thunder(5000);
    ws.thunder(6000);
    expect(ws.thunder(7000)).toBe(-1);
    ws.rain = 1; ws.wind = 2;
    ws.update(1 / 60);
    ws.dispose();
    expect(ws.thunder(100)).toBe(-1);
  });
});
