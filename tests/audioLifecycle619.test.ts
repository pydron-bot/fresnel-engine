import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioBus } from '../src/core/audio';
import { suspendWhenHidden } from '../src/audio/lifecycle';
import { CarEngineAudio, EngineModel, createCarSound } from '../src/audio/carSound';
import { ENGINE_PROFILES } from '../examples/curbside-city/engineProfiles';

/** A Web Audio stand-in that tracks contexts, started / stopped sources and suspend / resume. */
function fakeAudio() {
  const log = { contexts: 0, started: 0, stopped: 0, suspends: 0, resumes: 0 };
  const mkParam = () => {
    const p: Record<string, unknown> = { value: 0 };
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) p[m] = () => p;
    return p;
  };
  const mkNode = (): unknown => new Proxy({} as Record<string | symbol, unknown>, {
    get(o, k) {
      if (k in o) return o[k];
      if (typeof k !== 'string' || k === 'then') return undefined;
      if (['gain', 'frequency', 'Q', 'detune', 'playbackRate', 'pan', 'offset', 'delayTime'].includes(k)) return (o[k] = mkParam());
      if (k === 'connect') return (d: unknown) => d;
      if (k === 'start') return () => { log.started++; };
      if (k === 'stop') return () => { log.stopped++; };
      return () => undefined;
    },
    set(o, k, v) { o[k] = v; return true; },
  });
  class Ctx {
    currentTime = 0;
    sampleRate = 4000;
    state = 'running';
    destination = mkNode();
    constructor() { log.contexts++; }
    createBuffer(ch: number, len: number, sr: number) {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (c: number) => data[c] };
    }
    suspend() { log.suspends++; this.state = 'suspended'; return Promise.resolve(); }
    resume() { log.resumes++; this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  const proxied = new Proxy(Ctx, {
    construct(T, args) {
      const c = new T(...(args as []));
      return new Proxy(c, {
        get(o, k) {
          if (k in o) return (o as unknown as Record<string | symbol, unknown>)[k];
          if (typeof k === 'string' && k.startsWith('create')) return () => mkNode();
          return undefined;
        },
      });
    },
  });
  return { AudioContext: proxied as unknown as typeof AudioContext, log };
}

afterEach(() => vi.unstubAllGlobals());

describe('6.19 audio lifecycle', () => {
  it('AudioBus: dispose leaves it off, and the next toggle turns it on with a fresh context', () => {
    const fa = fakeAudio();
    vi.stubGlobal('window', { AudioContext: fa.AudioContext });
    const bus = new AudioBus();
    expect(bus.toggle()).toBe(true);
    expect(bus.isEnabled).toBe(true);
    bus.dispose();
    expect(bus.isEnabled).toBe(false);
    expect(bus.toggle()).toBe(true); // used to need two clicks
    expect(fa.log.contexts).toBe(2);
    bus.setVolume(5);
    bus.setVolume(Number.NaN); // never NaN into the gain
    bus.dispose();
  });

  it('AudioBus.prepare: all there before the touch, still off; a second bus on the context works out no noise again', () => {
    const fa = fakeAudio();
    vi.stubGlobal('window', { AudioContext: fa.AudioContext });
    const ctx = new fa.AudioContext() as AudioContext, made = vi.spyOn(ctx, 'createBuffer');
    const bus = new AudioBus({ context: () => ctx });
    bus.prepare();
    expect(bus.isEnabled).toBe(false);
    expect(bus.context).toBeNull();
    expect(bus.output).not.toBeNull();
    expect(made).toHaveBeenCalledTimes(1);
    const started = fa.log.started;
    expect(bus.toggle()).toBe(true);
    // The touch itself starts and makes nothing more.
    expect(fa.log.started).toBe(started);
    const next = new AudioBus({ context: () => ctx });
    next.toggle();
    expect(made).toHaveBeenCalledTimes(1);
  });

  it('AudioBus: dispose stops its loops, on a context that goes on too', () => {
    const fa = fakeAudio();
    vi.stubGlobal('window', { AudioContext: fa.AudioContext });
    const ctx = new fa.AudioContext() as AudioContext, bus = new AudioBus({ context: () => ctx });
    bus.prepare();
    expect([fa.log.started, fa.log.stopped]).toEqual([2, 0]);
    bus.dispose();
    expect([fa.log.stopped, ctx.state]).toEqual([2, 'running']);
  });

  it('CarEngineAudio.prepare: the noise is there before the first car, once for every game on the context', () => {
    const fa = fakeAudio();
    const ctx = new fa.AudioContext() as AudioContext, made = vi.spyOn(ctx, 'createBuffer');
    const engineFor = () => new EngineModel(ENGINE_PROFILES.sedan, 40);
    const first = new CarEngineAudio(engineFor), second = new CarEngineAudio(engineFor);
    first.prepare(ctx);
    const noise = made.mock.calls.length;
    expect(noise).toBeGreaterThan(0);
    first.update(ctx, ctx.destination, createCarSound(), 1 / 60);
    second.prepare(ctx);
    second.update(ctx, ctx.destination, createCarSound(), 1 / 60);
    expect(made).toHaveBeenCalledTimes(noise);
  });

  it('suspendWhenHidden: a hidden page suspends the context, showing it resumes it (when sound is wanted)', () => {
    const fa = fakeAudio();
    const listeners = new Map<string, () => void>();
    const doc = {
      visibilityState: 'visible',
      addEventListener: (k: string, f: () => void) => listeners.set(k, f),
      removeEventListener: (k: string) => listeners.delete(k),
    };
    vi.stubGlobal('document', doc);
    const ctx = new fa.AudioContext();
    let wanted = true;
    const off = suspendWhenHidden(ctx, () => wanted);
    doc.visibilityState = 'hidden';
    listeners.get('visibilitychange')!();
    expect(fa.log.suspends).toBe(1);
    doc.visibilityState = 'visible';
    listeners.get('visibilitychange')!();
    expect(fa.log.resumes).toBe(1);
    wanted = false;
    doc.visibilityState = 'hidden'; listeners.get('visibilitychange')!();
    doc.visibilityState = 'visible'; listeners.get('visibilitychange')!();
    expect(fa.log.resumes).toBe(1); // sound is off: stays suspended
    off();
    expect(listeners.size).toBe(0);
  });

  it('CarEngineAudio: dispose stops every looping source; a new context gets new tyre voices', () => {
    const fa = fakeAudio();
    const audio = new CarEngineAudio(() => new EngineModel(ENGINE_PROFILES.sedan, 50));
    const car = { ...createCarSound(), speed: 10, forwardSpeed: 10, throttle: 0.5 };
    const ctxA = new fa.AudioContext();
    audio.update(ctxA, ctxA.destination, car, 1 / 60, 0);
    const startedA = fa.log.started;
    expect(startedA).toBeGreaterThan(0);
    // The context changes (sound toggled off and on): engine and tyres both rebuilt on the new one.
    const ctxB = new fa.AudioContext();
    audio.update(ctxB, ctxB.destination, car, 1 / 60, 10);
    const tyres = (audio as unknown as { tyres: { v: { ctx: unknown } } }).tyres;
    expect(tyres.v.ctx).toBe(ctxB);
    const stoppedBefore = fa.log.stopped;
    audio.dispose();
    // Everything started on B (and the retired A voices) gets a stop.
    expect(fa.log.stopped - stoppedBefore).toBeGreaterThan(0);
  });
});
