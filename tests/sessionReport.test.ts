import { afterEach, describe, expect, it, vi } from 'vitest';
import { DebugDiagnostics, SaveStore, SessionRecorder, type SessionReport, type SessionSource, type StorageLike } from '../src/index';
import { review } from '../scripts/session-report.mjs';

class Memory implements StorageLike {
  readonly map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

function device() {
  let now = 900;
  let frame: (ms: number, now: number, paused: boolean) => void = () => {};
  let hitch: (h: never) => void = () => {};
  const source = {
    tier: 'phone', backendName: 'WebGL 2', stats: { draws: 120, triangles: 250_000 }, gpuTimer: null as SessionSource['gpuTimer'],
    renderer: { domElement: { width: 1200, height: 600 }, info: { memory: { geometries: 40, textures: 60 } } },
    perf: {
      warm: false, warmAtMs: 0, lastJsMs: 6,
      onFrame: (fn: typeof frame) => ((frame = fn), () => { frame = () => {}; }),
      onHitch: (fn: typeof hitch) => ((hitch = fn), () => {}),
      textureMemory: () => ({ bytes: 64 * 2 ** 20 }),
    },
  };
  return {
    source: source as typeof source & SessionSource,
    run(seconds: number, ms: number, paused = false) {
      for (let t = 0; t < seconds * 1000; t += ms) frame(ms, (now += ms), paused);
    },
    hitch: (intervalMs: number) => hitch({ atMs: now, frame: 1, intervalMs, jsMs: 2, waitMs: intervalMs - 2, pipelines: 3, computePipelines: 0, programs: 0, nodeBuilds: 0, compileMs: 0, postRebuilds: 0, rebuildReasons: [], rebuildMs: 0, textures: 0, buffers: 0, uploadMs: 0, resizes: 0, marks: [], labels: ['road'], longTaskMs: -1, earlier: { pipelines: 0, postRebuilds: 0, rebuildReasons: [], labels: [] } } as never),
  };
}

describe('SessionRecorder', () => {
  it('says where the loading time went, when the game times it', () => {
    const d = device();
    const rec = SessionRecorder.start('Test', '1.0', d.source, { renderer: 'Some GPU' }, new Memory())!;
    expect(rec.report().load).not.toHaveProperty('steps');
    rec.loading = () => ({ steps: [{ step: 'prewarm', ms: 61234.5, at: 70000.2 }, { step: '  compile wait', ms: 50000, at: 70000, parallel: true }], notes: { pipelines: 126 } });
    const r = rec.report();
    expect(r.load.steps).toEqual([{ step: 'prewarm', ms: 61235, at: 70000 }, { step: '  compile wait', ms: 50000, at: 70000, parallel: true }]);
    const text = review(r).lines.join('\n');
    expect(text).toContain('61.2 s  prewarm');
    expect(text).toContain('50.0 s  | compile wait');
    expect(text).toContain('pipelines 126');
  });

  it('keeps loading and pauses apart from play, and says what it could not measure', () => {
    const d = device();
    const rec = SessionRecorder.start('Test', '1.0', d.source, { renderer: 'Some GPU' }, new Memory())!;
    d.run(3, 100);
    Object.assign(d.source.perf, { warm: true, warmAtMs: 3900 });
    d.run(70, 16);
    d.run(20, 1000, true);
    d.hitch(180);
    d.source.tier = 'medium';
    d.run(10, 16);
    const r = rec.report();
    expect(r.total.p95).toBeLessThan(17);
    expect(r.total.paused).toBe(20);
    expect(r.total.seconds).toBeCloseTo(80, 0);
    expect(r.segments).toHaveLength(3);
    expect(r.segments[0]).toMatchObject({ tier: 'phone', buffer: '1200×600', cpuP95: 6, textureMB: 64, gpu: { unavailable: expect.any(String) } });
    expect(r.causes).toEqual({ 'pipeline compile': { count: 1, totalMs: 180, maxMs: 180 } });
    expect(r.slowest[0]).toContain('road');
    expect(r.events).toContainEqual(expect.objectContaining({ kind: 'quality', detail: 'phone → medium' }));
    expect(r.load.ready).toBe(3900);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
    rec.dispose();
  });

  it('says where it was slow: the squares of the map with the most time in slow frames, and each long frame’s place', () => {
    const d = device();
    d.source.perf.warm = true;
    const rec = SessionRecorder.start('Test', '1.0', d.source, { renderer: '' }, null)!;
    d.run(5, 16);
    expect(rec.report()).not.toHaveProperty('spots');
    const at = { map: 'city', x: 10, z: 10, by: 'driving', 'km/h': 84.26, weather: 'rain' };
    let asked = 0;
    rec.where = () => (asked++, { ...at });
    d.run(10, 16);
    // Once a second, not once a frame.
    expect(asked).toBeLessThanOrEqual(11);
    // At the beach every tenth frame takes 60 ms.
    Object.assign(at, { x: 1000, z: -500 });
    for (let i = 0; i < 40; i++) {
      d.run(0.144, 16);
      d.hitch(60);
      d.run(0.06, 60);
    }
    d.source.stats.draws = 150;
    d.run(2, 16);
    Object.assign(at, { x: 10, z: 10 });
    d.run(3, 16);
    const { spots, slowest } = rec.report();
    expect(spots).toHaveLength(1);
    expect(spots![0]).toMatchObject({ map: 'city', x: 992, z: -480, slow: 40, slowMs: 2400, max: 60, draws: 150, causes: { 'pipeline compile': 40 } });
    expect(spots![0].frames).toBeGreaterThan(400);
    expect(slowest[0]).toContain('city 1000,-500 · driving · km/h 84.3 · rain');
    const text = review(rec.report()).lines.join('\n');
    expect(text).toContain('city 992,-480: 40 of');
    expect(text).toContain('pipeline compile 40×');
  });

  it('finds the session that was cut short, and not the one that was closed', () => {
    const kept = new Memory();
    const play = (close: boolean): SessionReport => {
      const d = device();
      d.source.perf.warm = true;
      const rec = SessionRecorder.start('Test', '1.0', d.source, { renderer: '' }, kept)!;
      const r = rec.report();
      d.run(65, 20);
      if (close) rec.dispose();
      return r;
    };
    expect(play(false).cutShort).toBeNull();
    expect(play(true).cutShort?.total.seconds).toBeCloseTo(60, 0);
    expect(play(true).cutShort).toBeNull();
  });

  it('is not there without frames to read', () => {
    const { perf: _, ...bare } = device().source;
    expect(SessionRecorder.start('Test', '1.0', bare as SessionSource, { renderer: '' })).toBeNull();
  });

  it('the reader misses a phone that slows down as it warms, though most of the session was fine', () => {
    const d = device();
    d.source.perf.warm = true;
    const rec = SessionRecorder.start('Test', '1.0', d.source, { renderer: '' }, null)!;
    d.run(60 * 60, 20);
    expect(review(rec.report(), { fps: 30, minutes: 15 }).misses).toEqual([]);
    expect(review(rec.report(), { fps: 60 }).misses[0]).toContain('60 fps');
    // Not enough of it to reach the whole session's 95th percentile.
    d.run(130, 45);
    d.run(5, 20);
    expect(review(rec.report(), { fps: 30 }).misses).toEqual([]);
    d.run(180, 45);
    const { lines, misses } = review(rec.report(), { fps: 30 });
    expect(rec.report().total.p95).toBeLessThan(33);
    expect(misses).toEqual([expect.stringContaining("doesn't hold 30 fps")]);
    expect(lines.join('\n')).toMatch(/last 5 min/);
  });
});

/** Two towns on one renderer, as Curbside has them: one frame probe, a world and a `DebugDiagnostics` for each. */
describe('one session for a page that goes from town to town', () => {
  const kept = new Memory();
  afterEach(() => {
    vi.unstubAllGlobals();
    kept.map.clear();
  });

  function road() {
    // (The kept record is the browser's.)
    vi.stubGlobal('window', { localStorage: kept, addEventListener() {}, removeEventListener() {} });
    let now = 1000;
    const frames: ((ms: number, now: number, paused: boolean) => void)[] = [], hitches: ((h: never) => void)[] = [];
    const on = <T>(list: T[]) => (fn: T) => (list.push(fn), () => void list.splice(list.indexOf(fn), 1));
    const perf = {
      ...device().source.perf, warm: true, warmAtMs: 900, onFrame: on(frames), onHitch: on(hitches),
      totals: { hitches: {} }, sinceWarm: () => ({ hitches: {} }), hitches: [], intervals: { count: 0 },
    };
    const page: { session: SessionRecorder | null } = { session: null };
    const at = { x: 10, z: 10 };
    const town = (map: string, draws: number, whenLive?: (fn: () => void) => void) => {
      const where = vi.fn(() => ({ map, ...at }));
      const pipeline = { ...device().source, stats: { draws, triangles: 1000 }, perf };
      const diag = new DebugDiagnostics({ appName: 'Test', version: '1.0', pipeline: pipeline as never, where, page, whenLive });
      return { diag, where };
    };
    const run = (count: number, ms: number) => {
      for (let i = 0; i < count; i++) {
        now += ms;
        if (ms > 50) for (const fn of [...hitches]) fn({ atMs: now, frame: 1, intervalMs: ms, jsMs: ms, waitMs: 0, pipelines: 0, computePipelines: 0, programs: 0, nodeBuilds: 0, compileMs: 0, postRebuilds: 0, rebuildReasons: [], rebuildMs: 0, textures: 0, buffers: 0, uploadMs: 0, resizes: 0, marks: [], labels: [], longTaskMs: -1, earlier: { pipelines: 0, postRebuilds: 0, rebuildReasons: [], labels: [] } } as never);
        for (const fn of [...frames]) fn(ms, now, false);
      }
    };
    return { town, run, page, at, frames };
  }
  const inKept = () => JSON.parse(kept.getItem('fresnel.session:Test')!) as { closed: boolean; report: SessionReport };

  it('a town built behind another counts none of its frames, and once on screen goes on with its session', () => {
    const { town, run, at, frames } = road();
    const city = town('city', 120);
    let live = () => {};
    const sterling = town('sterling', 0, (fn) => (live = fn));
    expect(frames).toHaveLength(1);
    expect(sterling.diag.session).toBeNull();
    city.diag.session!.event('next place', 'sterling: getting ready');
    sterling.diag.log('error', 'test', 'a sign without its picture');
    run(2000, 16);
    run(20, 80);
    expect(sterling.where).not.toHaveBeenCalled();
    expect(inKept()).toMatchObject({ closed: false, report: { spots: [] } });

    // Over there, and only then does the City go.
    Object.assign(at, { x: -500, z: 300 });
    city.where.mockReturnValue({ map: 'city', x: 900, z: 10 });
    live();
    city.where.mockClear();
    city.diag.dispose();
    run(300, 16);
    expect(frames).toHaveLength(1);
    expect(city.where).not.toHaveBeenCalled();
    const r = sterling.diag.session!.report();
    expect(r.spots!.map((s) => s.map)).toEqual(expect.arrayContaining(['city']));
    expect(r.spots!.filter((s) => s.map === 'sterling' || !s.draws)).toEqual([]);
    expect(r.spots!.reduce((n, s) => n + s.slow, 0)).toBe(20);
    expect(r.slowest.every((s) => s.includes('city '))).toBe(true);
    expect(r.segments.every((s, i) => (i + 1 < r.segments.length ? s.draws === 120 : s.draws === 0))).toBe(true);
    expect(r.total.frames).toBe(2320);
    expect(r.events.map((e) => `${e.kind} ${e.detail}`)).toEqual(['next place sterling: getting ready', 'error test: a sign without its picture', 'map city → sterling']);
    expect(r.cutShort).toBeNull();
    expect(sterling.diag.buildReport()).toMatch(/slow places in play, the worst first:\n {2}city around/);
    // A tab lost now leaves the whole of it.
    run(2000, 16);
    expect(inKept()).toMatchObject({ closed: false, report: { total: { over50: 20 }, cutShort: null } });
    sterling.diag.dispose();
    expect(inKept().closed).toBe(true);
    expect(frames).toHaveLength(0);
  });

  it('a town let go before it was on screen leaves no listener and no record', () => {
    const { town, run, frames, page } = road();
    const city = town('city', 120);
    run(2000, 16);
    const before = kept.getItem('fresnel.session:Test');
    let live = () => {};
    const sterling = town('sterling', 0, (fn) => (live = fn));
    sterling.diag.dispose();
    live();
    expect([frames.length, sterling.diag.session, page.session]).toEqual([1, null, city.diag.session]);
    expect(kept.getItem('fresnel.session:Test')).toBe(before);
    city.diag.dispose();
  });

  it('one town after the other, where there is no room for two: the first one is let go of, and still in the report', () => {
    const { town, run, page, frames } = road();
    const city = town('city', 120);
    run(100, 60);
    city.diag.dispose();
    expect(frames).toHaveLength(0);
    expect(page.session!.where).toBeNull();
    expect(page.session!.report().total.frames).toBe(100);
    // (The loading screen between the two is no stutter, and nobody can say where the player is yet.)
    let play = () => {};
    const sterling = town('sterling', 90, (fn) => (play = fn));
    run(1, 9000);
    play();
    expect(sterling.where).not.toHaveBeenCalled();
    run(100, 70);
    const r = sterling.diag.session!.report();
    // (The last look is up to a second old.)
    expect(r.spots!.map((s) => [s.map, s.frames, s.draws])).toEqual([['sterling', 99, 90], ['city', 100, 120]]);
    expect(r.total).toMatchObject({ frames: 200, over1000: 0 });
    expect(r.load.ready).toBe(900);
    expect(r.cutShort).toBeNull();
    sterling.diag.dispose();
  });

  it('the town they left takes only its own ear off the console', () => {
    const { town } = road();
    const heard = vi.spyOn(console, 'warn').mockImplementation(() => {}), clean = console.warn;
    const city = town('city', 120), sterling = town('sterling', 90);
    city.diag.dispose();
    console.warn('a lamp is missing');
    expect(sterling.diag.entries.at(-1)).toMatchObject({ level: 'warn', message: 'a lamp is missing' });
    sterling.diag.dispose();
    expect(heard).toHaveBeenCalledWith('a lamp is missing');
    console.warn = clean;
    heard.mockRestore();
  });
});

describe('SaveStore: a rollback, and the update after it', () => {
  const defaults = { cash: 0, name: 'new' };
  it('costs nobody their progress', () => {
    const storage = new Memory();
    new SaveStore('game', 2, defaults, storage).save({ cash: 5000 });

    const back = new SaveStore('game', 1, defaults, storage);
    expect(back.data.cash).toBe(0);
    back.save({ cash: 12 });
    expect(new SaveStore('game', 1, defaults, storage).data.cash).toBe(12);

    const again = new SaveStore('game', 2, defaults, { storage, migrate: (d) => d });
    expect(again.data.cash).toBe(5000);
    again.save({ cash: 5001 });
    expect(new SaveStore('game', 2, defaults, storage).data.cash).toBe(5001);
    expect(new SaveStore('game', 1, defaults, storage).data.cash).toBe(12);
  });

  it('keeps the original of what it upgrades, and of what it can’t read', () => {
    const storage = new Memory();
    const old = JSON.stringify({ v: 1, data: { cash: 7 } });
    storage.setItem('game', old);
    expect(new SaveStore('game', 2, defaults, { storage, migrate: (d) => ({ cash: Number(d.cash) * 100 }) }).data.cash).toBe(700);
    expect(storage.getItem('game.v1')).toBe(old);
    storage.setItem('game', '{"v":2,"da');
    new SaveStore('game', 2, defaults, storage).save({ cash: 1 });
    expect(storage.getItem('game.corrupt')).toBe('{"v":2,"da');
  });

  it('writes nothing over a save there is no room to keep', () => {
    const storage = new Memory();
    storage.setItem('game', JSON.stringify({ v: 3, data: { cash: 9 } }));
    const full = { getItem: (k: string) => storage.getItem(k), removeItem() {}, setItem(k: string, v: string) { if (k !== 'game') throw Error('quota'); storage.setItem(k, v); } };
    const s = new SaveStore('game', 2, defaults, full);
    s.save({ cash: 1 });
    expect(s.persisted).toBe(false);
    expect(JSON.parse(storage.getItem('game')!).data.cash).toBe(9);
  });
});
