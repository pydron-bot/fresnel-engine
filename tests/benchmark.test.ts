import { describe, expect, it } from 'vitest';
import {
  aggregateHitches,
  BenchScenarioRunner,
  computeBenchmarkStats,
  countHitches,
  describeHitch,
  FrameRing,
  frameHistogram,
  formatHistogram,
  hitchCause,
  isPausedInterval,
  percentile,
  summarizeFrames,
  type BenchHost,
  type BenchPhase,
  type BenchScenarioDef,
  type HitchRecord,
} from '../src/index';
import { benchRequestFromUrl, formatGameBenchReport, type GameBenchReport } from '../src/webgpu/game/benchmark';
import { diffPerfCounters, emptyPerfCounters, PerfProbe } from '../src/webgpu/core/perfProbe';

const hitch = (o: Partial<HitchRecord>): HitchRecord => ({
  atMs: 1000, frame: 1, intervalMs: 60, jsMs: 10, waitMs: 50, pipelines: 0, computePipelines: 0, programs: 0, nodeBuilds: 0,
  compileMs: 0, postRebuilds: 0, rebuildReasons: [], rebuildMs: 0, textures: 0, buffers: 0, uploadMs: 0, resizes: 0,
  marks: [], labels: [], longTaskMs: -1, earlier: { pipelines: 0, postRebuilds: 0, rebuildReasons: [], labels: [] }, ...o,
});

describe('frame statistics', () => {
  it('nearest-rank percentiles, summary and 1% low', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100 ms
    expect(percentile(v, 0.5)).toBe(51);
    expect(percentile(v, 0.95)).toBe(96);
    expect(percentile(v, 0.99)).toBe(100);
    expect(percentile([], 0.5)).toBe(0);
    const s = summarizeFrames(v);
    expect(s.frames).toBe(100);
    expect(s.avgMs).toBeCloseTo(50.5);
    expect(s.avgFps).toBeCloseTo(1000 / 50.5);
    expect(s.maxMs).toBe(100);
    expect(s.low1Fps).toBeCloseTo(10);
    expect(s.over33).toBe(67);
    expect(summarizeFrames([]).frames).toBe(0);
    // `count` reads a prefix of a preallocated buffer.
    expect(summarizeFrames(new Float32Array([10, 20, 0, 0]), 2).avgMs).toBe(15);
  });

  it('matches the legacy benchmark row statistics', () => {
    const row = computeBenchmarkStats('a', 'A', [10, 20, 30, 40], [100, 200]);
    expect(row.p50Ms).toBe(30);
    expect(row.maxMs).toBe(40);
    expect(row.avgMs).toBe(25);
    expect(row.avgDraws).toBe(150);
  });

  it('histogram buckets are upper-inclusive with an open last bucket', () => {
    const h = frameHistogram([5, 8.4, 16, 16.7, 17, 40, 300, 5000], undefined, [8.4, 16.7, 33.4, 1000]);
    expect(h.counts).toEqual([2, 2, 1, 2, 1]);
    expect(formatHistogram(h)).toBe('≤8.4:2 ≤16.7:2 ≤33.4:1 ≤1000:2 >1000:1');
  });

  it('hitch buckets are cumulative', () => {
    expect(countHitches([16, 51, 260, 1200, 49.9])).toEqual({ over50: 3, over250: 2, over1000: 1 });
  });

  it('a ring keeps the latest values in order without growing', () => {
    const r = new FrameRing(3);
    for (const v of [1, 2, 3, 4, 5]) r.push(v);
    expect(r.count).toBe(3);
    expect([...r.copyTo()]).toEqual([3, 4, 5]);
    expect(r.last()).toBe(5);
    expect(r.summary().maxMs).toBe(5);
  });
});

describe('pauses (tab hidden) vs freezes', () => {
  it('hidden is always a pause; a long gap is one only with no main-thread or compile work around it', () => {
    expect(isPausedInterval({ intervalMs: 80, jsMs: 5, hidden: true, work: 0 })).toBe(true);
    // The user's 20 s chase frame with the tab in the background, if visibility was missed: idle gap.
    expect(isPausedInterval({ intervalMs: 20266, jsMs: 3, hidden: false, work: 0 })).toBe(true);
    // 6.4.0's prewarm freeze: 10 s of main-thread work — a hitch.
    expect(isPausedInterval({ intervalMs: 10328, jsMs: 10326, hidden: false, work: 502 })).toBe(false);
    // …and the 11.8 s GPU wait after it (little JS, but the pipelines were created just before) — a hitch.
    expect(isPausedInterval({ intervalMs: 14883, jsMs: 310, hidden: false, work: 502 })).toBe(false);
    expect(isPausedInterval({ intervalMs: 6000, jsMs: 3, hidden: false, work: 1 })).toBe(false);
    expect(isPausedInterval({ intervalMs: 1200, jsMs: 3, hidden: false, work: 0 })).toBe(false);
  });
});

describe('hitch attribution', () => {
  it('names the most specific cause, including compiles in the frames before (pipelined GPU work)', () => {
    expect(hitchCause(hitch({ postRebuilds: 1, pipelines: 40 }))).toBe('post rebuild');
    expect(hitchCause(hitch({ pipelines: 3 }))).toBe('pipeline compile');
    expect(hitchCause(hitch({ earlier: { pipelines: 2, postRebuilds: 0, rebuildReasons: [], labels: ['Fire@fx'] } }))).toBe('pipeline compile');
    expect(hitchCause(hitch({ nodeBuilds: 2 }))).toBe('shader build');
    expect(hitchCause(hitch({ textures: 1, uploadMs: 12 }))).toBe('upload');
    expect(hitchCause(hitch({ resizes: 1 }))).toBe('resize');
    expect(hitchCause(hitch({ marks: ['explosion'] }))).toBe('mark:explosion');
    expect(hitchCause(hitch({ jsMs: 50, intervalMs: 60 }))).toBe('js');
    expect(hitchCause(hitch({}))).toBe('wait (gpu/os)');
    // The next level built between two frames of this one is no wait for the GPU.
    const built = hitch({ intervalMs: 279, jsMs: 8, waitMs: 271, behindMs: 260, behind: 'lowkey: world: sky' });
    expect(hitchCause(built)).toBe('built behind');
    expect(describeHitch(built)).toContain('built behind 260ms (lowkey: world: sky)');
    expect(hitchCause(hitch({ intervalMs: 400, longTaskMs: 300 }))).toBe('long task');
    expect(hitchCause(hitch({ intervalMs: 400, longTaskMs: 0.1 }))).toBe('wait (gpu/os)');
    expect(describeHitch(hitch({ postRebuilds: 1, rebuildReasons: ['motionBlur:enable'], rebuildMs: 40 }))).toContain('motionBlur:enable');
  });

  it('a frame made long by work behind the scenes carries it, the longest piece by name, and the next frame does not', () => {
    const probe = PerfProbe.attach({ backend: {}, _nodes: {} } as unknown as Parameters<typeof PerfProbe.attach>[0], { autoWarmFrames: 1e9 });
    const hitches: HitchRecord[] = [];
    probe.onHitch((h) => hitches.push(h));
    const at = (t: number) => (probe.beginFrame(t), probe.endFrame(t + 5));
    at(1000);
    probe.noteBehind(20, 'lowkey: roads');
    probe.noteBehind(150, 'lowkey: houses');
    probe.noteBehind(30, 'lowkey: trees');
    at(1210);
    at(1420);
    expect(hitches).toHaveLength(2);
    expect(hitches[0]).toMatchObject({ behindMs: 200, behind: 'lowkey: houses' });
    expect(hitchCause(hitches[0])).toBe('built behind');
    expect(hitches[1].behindMs).toBeUndefined();
    probe.detach();
  });

  it('tells a page that is held up from a wait for the GPU, and names what was compiled beside the game', async () => {
    const backend = {
      createRenderPipeline: (_: unknown, promises: Promise<unknown>[] | null) => void promises?.push(new Promise((done) => { ready = () => done(undefined); })),
      createTexture() {}, updateTexture() {}, createAttribute() {},
    };
    let ready = () => {};
    const info = {};
    const tex4mb = { isRenderTargetTexture: true, image: { width: 1000, height: 1000 } };
    const plainTex4mb = { image: { width: 1000, height: 1000 } };
    const probe = PerfProbe.attach({ backend, info, _nodes: {} } as unknown as Parameters<typeof PerfProbe.attach>[0], { autoWarmFrames: 1e9 });
    const hitches: HitchRecord[] = [];
    probe.onHitch((h) => hitches.push(h));
    const { tick } = probe as unknown as { tick(t: number): void };
    const frame = (t: number) => (probe.beginFrame(t), probe.endFrame(t + 5));
    const start = performance.now();
    const at = (t: number) => start + t;
    tick.call(probe, at(1));
    frame(at(10));
    // The timer beside the game goes on: nothing on the page is in the way.
    for (let t = 20; t < 1000; t += 20) tick.call(probe, at(t));
    probe.background(() => {
      backend.createRenderPipeline({ material: { name: 'Comets' }, object: { name: 'sky' } }, []);
      backend.createTexture(...([tex4mb] as unknown as []));
      backend.createTexture(...([plainTex4mb] as unknown as []));
      backend.updateTexture(...([plainTex4mb] as unknown as []));
      backend.createAttribute(...([{ array: new Float32Array(250_000) }] as unknown as []));
    });
    frame(at(1000));
    // Now it doesn't get a turn for a second.
    tick.call(probe, at(1010));
    tick.call(probe, at(2100));
    frame(at(2110));
    expect(hitchCause(hitches[0])).toBe('wait (gpu/os)');
    expect(hitches[0]).toMatchObject({ behindGpu: { pipelines: 1, textures: 3, buffers: 1, bytes: 9e6 }, compiling: { count: 1, label: 'Comets@sky' }, uploadBytes: 0 });
    expect(hitches[0].heldMs).toBeUndefined();
    expect(describeHitch(hitches[0])).toMatch(/given to the GPU for it: 1 pipelines, 3 tex \/ 1 buf 9MB; 1 compiling, longest 9\d\d(\.\d)?ms \(Comets@sky\)/);
    expect(hitchCause(hitches[1])).toBe('page held');
    expect(hitches[1].heldMs).toBeCloseTo(1090, 0);
    expect(hitches[1].behindGpu).toBeUndefined();
    ready();
    await new Promise((r) => setTimeout(r, 5));
    expect(probe.slowCompiles.map((c) => c.label)).toEqual(['Comets@sky']);
    // Ready: the next long frame says nothing of it (the one it got ready in still does).
    frame(at(2300));
    frame(at(2500));
    expect(hitches.at(-1)!.compiling).toBeUndefined();
    probe.detach();
  });

  it('a piece of work beside the game is no wait', () => {
    const probe = PerfProbe.attach({ backend: {}, _nodes: {} } as unknown as Parameters<typeof PerfProbe.attach>[0], { autoWarmFrames: 1e9 });
    const hitches: HitchRecord[] = [];
    probe.onHitch((h) => hitches.push(h));
    probe.beginFrame(1000);
    probe.endFrame(1008);
    probe.noteBehind(124, 'sterling: shaders: storm-sea');
    probe.beginFrame(1134);
    expect(hitches[0]).toMatchObject({ jsMs: 8, behindMs: 124, waitMs: 2 });
    probe.detach();
  });

  it('aggregates by bucket and cause and keeps the worst first', () => {
    const agg = aggregateHitches([
      hitch({ intervalMs: 70, pipelines: 2 }),
      hitch({ intervalMs: 2400, postRebuilds: 1 }),
      hitch({ intervalMs: 300, pipelines: 5 }),
      hitch({ intervalMs: 40 }), // below threshold: ignored
    ], 2);
    expect(agg.counts).toEqual({ over50: 3, over250: 2, over1000: 1 });
    expect(agg.byCause['pipeline compile']).toEqual({ count: 2, totalMs: 370, maxMs: 300 });
    expect(agg.byCause['post rebuild'].count).toBe(1);
    expect(agg.worst.map((h) => h.intervalMs)).toEqual([2400, 300]);
    expect(agg.pipelinesInHitches).toBe(7);
    expect(agg.rebuildsInHitches).toBe(1);
  });

  it('diffs probe counters field by field', () => {
    const a = emptyPerfCounters();
    const b = emptyPerfCounters();
    b.pipelines = 5;
    b.postRebuilds = 1;
    b.hitches.over50 = 2;
    a.pipelines = 2;
    const d = diffPerfCounters(b, a);
    expect(d.pipelines).toBe(3);
    expect(d.postRebuilds).toBe(1);
    expect(d.hitches.over50).toBe(2);
  });
});

/** A host that records the runner's calls; results are the measured interval lists. */
function fakeHost(log: string[]): BenchHost<{ acts: string[] }, { name: string; tier: string | null; frames: number[] }> {
  let frames: number[] = [];
  return {
    ctx: { acts: [] },
    applyTier: (tier) => { log.push(`tier:${tier}`); },
    warmup: async (run) => { log.push(`warmup:${run.scenario.name}`); await Promise.resolve(); },
    beginMeasure: (run) => { frames = []; log.push(`begin:${run.scenario.name}`); },
    frame: (ms) => { frames.push(ms); },
    endMeasure: (run) => { log.push(`end:${run.scenario.name}`); return { name: run.scenario.name, tier: run.tier, frames }; },
    onStep: (step) => log.push(`step:${step.label}`),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('benchmark scenario runner', () => {
  const scenarios: BenchScenarioDef<{ acts: string[] }>[] = [
    {
      name: 'a',
      duration: 0.5,
      setup: (c) => { c.acts.push('setup-a'); },
      steps: [
        { at: 0, label: 'go', run: (c) => { c.acts.push('go'); } },
        { at: 0.25, label: 'boom', run: (c) => { c.acts.push('boom'); } },
      ],
      teardown: (c) => { c.acts.push('teardown-a'); },
    },
    { name: 'b', duration: 0.2, update: (c, t) => { c.acts.push(`u${t.toFixed(1)}`); } },
  ];

  it('walks tier → setup → warm-up → settle → measure → teardown per run, tier-major', async () => {
    const log: string[] = [];
    const host = fakeHost(log);
    const phases: BenchPhase[] = [];
    host.progress = (p) => { if (phases[phases.length - 1] !== p) phases.push(p); };
    const runner = new BenchScenarioRunner(host, { settleFrames: 2, maxStepMs: 100 });
    const done = runner.start(scenarios, ['phone', 'high']);
    await flush();
    expect(runner.phase).toBe('settle');
    // Frames during async phases and settle are not measured.
    for (let i = 0; i < 60 && runner.running; i++) {
      runner.tick(100);
      await flush();
    }
    const results = await done;
    expect(runner.phase).toBe('done');
    expect(results.map((r) => `${r.name}@${r.tier}`)).toEqual(['a@phone', 'b@phone', 'a@high', 'b@high']);
    // 0.5 s at 100 ms per frame: five measured frames; 0.2 s: two.
    expect(results[0].frames).toEqual([100, 100, 100, 100, 100]);
    expect(results[1].frames.length).toBe(2);
    // The tier is switched once per tier, not per scenario.
    expect(log.filter((l) => l.startsWith('tier:'))).toEqual(['tier:phone', 'tier:high']);
    expect(log.slice(0, 6)).toEqual(['tier:phone', 'warmup:a', 'begin:a', 'step:go', 'step:boom', 'end:a']);
    expect(host.ctx.acts.slice(0, 4)).toEqual(['setup-a', 'go', 'boom', 'teardown-a']);
    expect(phases.slice(0, 6)).toEqual(['tier', 'setup', 'warmup', 'settle', 'measure', 'teardown']);
  });

  it('caps the scenario clock per frame, so a 2 s freeze advances it by at most maxStepMs', async () => {
    const log: string[] = [];
    const runner = new BenchScenarioRunner(fakeHost(log), { settleFrames: 0, maxStepMs: 100 });
    const done = runner.start([scenarios[0]]);
    await flush();
    expect(runner.phase).toBe('measure');
    runner.tick(2000);
    expect(runner.t).toBeCloseTo(0.1);
    expect(log).not.toContain('step:boom');
    runner.tick(16);
    runner.tick(200); // t = 0.216: not yet
    expect(log).not.toContain('step:boom');
    runner.tick(200); // t = 0.316
    expect(log).toContain('step:boom');
    for (let i = 0; i < 10 && runner.running; i++) { runner.tick(100); await flush(); }
    const [r] = await done;
    expect(r.frames[0]).toBe(2000);
  });

  it('time scale shortens durations and step times; errors are captured, not thrown', async () => {
    const log: string[] = [];
    const host = fakeHost(log);
    const runner = new BenchScenarioRunner(host, { settleFrames: 0, timeScale: 0.5 });
    const bad: BenchScenarioDef<{ acts: string[] }> = { name: 'bad', duration: 1, steps: [{ at: 0.2, label: 'explode', run: () => { throw new Error('kaboom'); } }] };
    const done = runner.start([bad]);
    await flush();
    let n = 0;
    while (runner.running && n < 50) { runner.tick(100); n++; await flush(); }
    const [r] = await done;
    expect(r.frames.length).toBe(5);
    expect(runner.current).toBeNull();
    void r;
  });

  it('a paused interval (tab hidden) is not measured, not a settle frame and does not advance the scenario clock', async () => {
    const log: string[] = [];
    const host = fakeHost(log);
    const seen: boolean[] = [];
    const frame = host.frame;
    host.frame = (ms, run, paused) => { seen.push(!!paused); if (!paused) frame(ms, run); };
    const runner = new BenchScenarioRunner(host, { settleFrames: 1, maxStepMs: 100 });
    const done = runner.start([{ name: 'p', duration: 0.3 }]);
    await flush();
    expect(runner.phase).toBe('settle');
    runner.tick(20266, true); // hidden during settle: still settling
    expect(runner.phase).toBe('settle');
    runner.tick(16);
    expect(runner.phase).toBe('measure');
    runner.tick(100);
    runner.tick(20266, true);
    expect(runner.t).toBeCloseTo(0.1);
    for (let i = 0; i < 10 && runner.running; i++) { runner.tick(100); await flush(); }
    const [r] = await done;
    expect(r.frames).toEqual([100, 100, 100]);
    expect(seen).toContain(true);
    const run = (runner as unknown as { plan: { pauses: number; pausedMs: number }[] }).plan[0];
    expect(run).toMatchObject({ pauses: 1, pausedMs: 20266 });
  });

  it('cancel resolves with the results so far', async () => {
    const runner = new BenchScenarioRunner(fakeHost([]), { settleFrames: 0 });
    const done = runner.start(scenarios);
    await flush();
    runner.cancel();
    expect(runner.phase).toBe('cancelled');
    expect(await done).toEqual([]);
    runner.tick(100); // ignored
  });
});

describe('benchmark URL and report', () => {
  it('parses ?bench switches', () => {
    expect(benchRequestFromUrl('')).toBeNull();
    expect(benchRequestFromUrl('?bench')).toEqual({ names: 'all', tiers: null, quick: false, noWarm: false });
    expect(benchRequestFromUrl('?bench=drive,combat&benchTiers=phone,bogus,high&benchQuick')).toEqual({ names: ['drive', 'combat'], tiers: ['phone', 'high'], quick: true, noWarm: false });
    expect(benchRequestFromUrl('?bench=all&benchNoWarm=1')?.noWarm).toBe(true);
  });

  it('formats a report with pass/fail, the table and the compiled labels', () => {
    const scenario = {
      name: 'drive', label: 'Drive', tier: 'phone', backend: 'WebGPU', frames: 100, wallMs: 2000, scenarioSeconds: 10,
      fps: summarizeFrames([16, 17, 18, 400]), histogram: frameHistogram([16, 17, 18, 400]), hitches: { over50: 1, over250: 1, over1000: 0 },
      hitchCauses: { 'pipeline compile': { count: 1, totalMs: 400, maxMs: 400 } },
      worstHitches: [{ ms: 400, cause: 'pipeline compile', text: describeHitch(hitch({ intervalMs: 400, pipelines: 2, labels: ['Smoke@fx'] })) }],
      afterWarmup: { pipelines: 2, computePipelines: 0, programs: 2, nodeBuilds: 1, postRebuilds: 0, rebuildReasons: [], textures: 0, buffers: 0, compiled: [{ label: 'Smoke@fx', kind: 'render', count: 2 }] },
      warmup: { ms: 3000, pipelines: 150, postRebuilds: 1 }, jsMs: 4, draws: { avg: 120, max: 130 }, triangles: { avg: 250000, max: 260000 },
      paused: { count: 1, ms: 20266 }, trustworthy: false, errors: [],
    };
    const report: GameBenchReport = {
      app: 'Test', version: '1', engine: '1', timestamp: 't', url: '', env: { backend: 'WebGPU', ua: 'x' }, pass: false, pipelineBudget: 0, load: { nodeBuilds: 501, pipelines: 325 },
      totals: { pipelinesAfterWarmup: 2, postRebuilds: 0, hitches: { over50: 1, over250: 1, over1000: 0 }, scenarios: 1 }, scenarios: [scenario],
    };
    const text = formatGameBenchReport(report);
    expect(text).toContain('FAIL: pipelines compiled after warm-up 2');
    expect(text).toContain('501 shaders written, 325 pipelines');
    expect(text).toContain('drive');
    expect(text).toContain('compiled after warm-up: Smoke@fx ×2');
    // 6.5.1: a hidden-tab pause is reported on its own, on the row and in the detail.
    expect(text).toContain('paused (tab hidden) 20.3 s');
    expect(text).toContain('mid-measurement');
  });
});
