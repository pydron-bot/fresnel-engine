import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GpuBudgetGovernor } from '../src/core/gpuGovernor';
import { GamePipeline } from '../src/webgpu/game/gamePipeline';

/** `effectsFirst`, as Curbside has it on computers: whole frames against a display that shows 60 pictures a second. */
const make = () => new GpuBudgetGovernor({ enabled: true, effectsFirst: true, targetMs: 18, lowWatermark: 0.96 });
/** `seconds` of play where a frame takes `work(scale)` ms and is shown at the next of the display's `refresh` ms. */
const play = (g: GpuBudgetGovernor, seconds: number, work: (scale: number) => number, refresh = 1000 / 60) => {
  const seen: number[] = [];
  let steps = 0, late = 0;
  for (let t = 0; t < seconds * 1000; ) {
    // What doesn't fit goes over into the next frame, as with a browser's queue of three pictures.
    late = Math.max(0, late + work(g.budget.renderScale) - refresh);
    let ms = refresh;
    while (late >= refresh) { ms += refresh; late -= refresh; }
    if (g.sample({ frameMs: ms })) steps++;
    seen.push(ms);
    t += ms;
  }
  const last = seen.slice(-120);
  return { steps, ms: last.reduce((a, b) => a + b, 0) / last.length };
};

describe('a governor that gives up effects first', () => {
  it('leaves the resolution alone until every effect is given up', () => {
    const g = make(), scales: [number, number][] = [];
    for (let i = 0; i < 600; i++) if (g.sample({ frameMs: 40 - i / 100 })) scales.push([g.budget.motionBlurScale, g.budget.renderScale]);
    expect(scales.slice(0, 2)).toEqual([[0, 1], [0, 1]]);
    expect(scales[2][1]).toBeLessThan(1);
  });

  it('turns a card too slow for the window into a smooth picture, and holds it still', () => {
    // 1080p on a small card: 25 ms, nearly all of it for its pixels.
    const g = make(), work = (scale: number) => 5 + 20 * scale * scale;
    play(g, 15, work);
    const later = play(g, 120, work);
    expect(later.ms).toBeLessThan(18);
    // It tries more again now and then, ever less often: a picture that changes its sharpness all the time is no better.
    expect(later.steps).toBeLessThan(12);
  });

  it('gives all of it back where it does nothing: a slow processor, or a display of 50 pictures a second', () => {
    for (const [work, refresh] of [[() => 26, 1000 / 60], [() => 5, 20]] as [(s: number) => number, number][]) {
      const g = make();
      play(g, 20, work, refresh);
      expect(g.level).toBe(0);
      expect(play(g, 60, work, refresh).steps).toBe(0);
    }
  });

  it('takes everything back when the work gets less', () => {
    const g = make();
    play(g, 15, (s) => 5 + 20 * s * s);
    expect(g.level).toBeGreaterThan(2);
    play(g, 120, () => 9);
    expect(g.level).toBe(0);
  });

  it('stays steady under ±25% street-to-street jitter without popping effects back on while over budget', () => {
    // Models the Job 60 Quadro P1000 1080p trace: 20–28 ms noisy street swings where L5 (60%) clearly beats L2 (100%).
    const g = make();
    let frame = 0;
    const noisyGpu = (scale: number) => {
      // Deterministic ±25% wave (~7 s period) mimicking traffic / street-to-street swings.
      const swing = 1 + 0.25 * Math.sin((frame++ * 16.7) / 1100);
      return (8 + 20 * scale * scale) * swing;
    };
    play(g, 25, noisyGpu);
    let effectPops = 0;
    let steps = 0;
    let lastUpAt = -999;
    let elapsed = 0;
    let quickRollbacks = 0;
    let prev = g.level;
    while (elapsed < 120_000) {
      const ms = Math.max(1000 / 60, noisyGpu(g.budget.renderScale));
      elapsed += ms;
      if (g.sample({ frameMs: ms })) {
        steps++;
        if (g.level < prev) lastUpAt = elapsed;
        else if (elapsed - lastUpAt < 10_000) quickRollbacks++;
        if (g.level === 0 && g.emaMs > 18 * 1.06) effectPops++;
        prev = g.level;
      }
    }
    expect(steps).toBeLessThanOrEqual(6);
    expect(effectPops).toBe(0);
    expect(quickRollbacks).toBe(0);
  });

  it('recovers smoothly after a heavy street gives way to a light street on a faster card', () => {
    const g = make();
    // Heavy street pushes governor down to floor.
    play(g, 25, (s) => 10 + 22 * s * s);
    expect(g.level).toBe(g.maxLevel);
    // Light street well under budget lets even a settled governor climb back to full quality.
    play(g, 120, () => 10);
    expect(g.level).toBe(0);
  });
});

describe('a governor on a card that is just too slow, in streets that change', () => {
  /** A place that takes `cpu` ms whatever the size, and `gpu` ms for its pixels. */
  const place = (cpu: number, gpu: number) => (scale: number) => cpu + gpu * scale * scale;
  /** 33 ms at full size and 19.5 at 60 %: Northridge at 1080p behind the car, on a Quadro P1000. */
  const HEAVY = place(11.9, 21.1);

  it.each([
    ['20 ms, then 33 with 19.5 to be had', place(20, 0), HEAVY, 21],
    ['21 ms, then 45 with 20.7 to be had', place(10, 11), place(7, 38), 22.5],
    ['24 ms, then 55 with 24.9 to be had', place(14, 10), place(8, 47), 27],
    ['a slow processor, then pixels', place(26, 0), place(5, 33), 18],
  ])('keeps the small picture where it helps: %s', (_, light, heavy, most) => {
    for (const trip of [false, true]) for (const before of [8, 12, 30, 60]) {
      const g = make();
      play(g, before, light);
      if (trip) g.pause();
      play(g, 20, heavy);
      let sum = 0;
      for (let i = 0; i < 20; i++) sum += play(g, 5, heavy).ms;
      expect(sum / 20, `trip ${trip}, after ${before} s`).toBeLessThan(most);
    }
  });

  it('does not settle for frames that come late now and then', () => {
    // 31.5 ms is the City on a rainy night at 1080p. At 70 % the average is within limits, and every tenth frame late.
    for (const work of [place(6.3, 25.2), place(5.8, 25.2), place(4, 15), place(3, 14.6)]) {
      const g = make();
      play(g, 25, work);
      let late = 0;
      const seen = 60;
      for (let i = 0; i < seen; i++) late += (play(g, 2, work).ms - 1000 / 60) / (1000 / 60);
      // (It tries more again now and then, which costs a few.)
      expect(late / seen).toBeLessThan(0.05);
    }
  });

  it('gives back what does nothing for the frames that come late', () => {
    // The processor takes a frame's time twice in every ten.
    const g = make();
    let i = 0;
    const spikes = () => (i++ % 10 === 0 ? 33.5 : 12);
    const levels: number[] = [];
    for (let t = 0; t < 90; t++) { play(g, 1, spikes); levels.push(g.level); }
    expect(levels.slice(-50).every((l) => l === 0)).toBe(true);
  });

  it('goes back to the picture it had when a trip begins in the middle of a trial', () => {
    const g = make();
    let from = -1;
    for (let i = 0; i < 4000 && from < 0; i++) {
      const at = g.level;
      if (g.sample({ frameMs: 28 }) && g.level < at) from = at;
    }
    expect(from).toBe(g.maxLevel);
    g.pause();
    expect(g.level).toBe(g.maxLevel);
  });
});

describe('a governor where the processor or the display sets the pace', () => {
  /** Frames never take quite the same time. */
  const about = (work: (scale: number) => number) => {
    let i = 0;
    return (scale: number) => work(scale) * (1 + 0.05 * Math.sin(i++ * 2.4));
  };
  /** Seconds from now until the picture is whole again. */
  const wholeAfter = (g: GpuBudgetGovernor, most: number, work: (s: number) => number, refresh: number) => {
    let t = 0;
    while (g.budget.renderScale < 1 && t < most) { play(g, 1, work, refresh); t++; }
    return t;
  };

  it('never asks a display of 50 a second for more: nothing changes, all evening', () => {
    for (const work of [() => 5, (s: number) => 3 + 11 * s * s]) {
      const g = make();
      expect(play(g, 1800, about(work), 20).steps).toBe(0);
      expect(g.level).toBe(0);
    }
  });

  it('and still makes the picture smaller there for a card that is too slow, and whole again after', () => {
    const g = make();
    play(g, 60, about(() => 6), 20);
    expect(play(g, 40, about((s) => 5 + 29 * s * s), 20).ms).toBeLessThan(21);
    expect(g.budget.renderScale).toBeLessThan(1);
    expect(wholeAfter(g, 300, about(() => 6), 20)).toBeLessThan(60);
  });

  it('knows such a display at half its pace too, and again at the whole', () => {
    const g = make();
    g.targetMs = 36; // the battery saver: every second picture
    expect(play(g, 60, () => 5, 40).steps).toBe(0);
    g.targetMs = 18;
    expect(play(g, 300, () => 5, 20).steps).toBe(0);
  });

  it('does not take a slow card for a slow display', () => {
    for (const [work, hz] of [[(s: number) => 5 + 15.5 * s * s, 60], [(s: number) => 4 + 15.5 * s * s, 144]] as [(s: number) => number, number][]) {
      const g = make();
      play(g, 30, about(work), 1000 / hz);
      expect(g.level, `${hz} Hz`).toBeGreaterThan(0);
      expect(play(g, 60, about(work), 1000 / hz).ms, `${hz} Hz`).toBeLessThan(18.5);
    }
  });

  it('leaves the picture alone once a smaller one was no use twice', () => {
    for (const ms of [19.7, 22, 26]) {
      const g = make(), work = about(() => ms);
      play(g, 200, work);
      expect(g.level, `${ms} ms`).toBe(0);
      expect(play(g, 1500, work).steps, `${ms} ms`).toBe(0);
    }
  });

  it('gives the whole picture back soon after a slow stretch, however slow the processor is', () => {
    for (const hz of [60, 120]) for (const cpu of [17.5, 18.5, 19.7, 24]) for (const before of [30, 300, 900]) {
      const g = make();
      play(g, before, about(() => cpu), 1000 / hz);
      play(g, 40, about((s) => Math.max(cpu, 6 + 36 * s * s)), 1000 / hz);
      expect(g.budget.renderScale).toBeLessThan(1);
      expect(wholeAfter(g, 900, about(() => cpu), 1000 / hz), `${hz} Hz, ${cpu} ms, after ${before} s`).toBeLessThan(200);
    }
  });

  it.each([[19.7, 13, 14], [24, 10, 23]])('makes the picture smaller in the first street where that helps: %s ms, then %s and %s for the pixels', (light, cpu, gpu) => {
    for (const before of [30, 700]) {
      const g = make();
      play(g, before, about(() => light));
      let sum = 0;
      const heavy = about((s) => cpu + gpu * s * s);
      for (let i = 0; i < 60; i++) sum += play(g, 5, heavy).ms;
      expect(sum / 60, `after ${before} s`).toBeLessThan(19.2);
    }
  });
});

describe('a governor over a trip to another town', () => {
  const world = () => [new THREE.Scene(), new THREE.PerspectiveCamera()] as const;
  it('is the same one, at the level it was, and does not hear of what the waiting town sets for itself', () => {
    const renderer = new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {}, removeEventListener() {}, remove() {} } as never });
    const Pipeline = GamePipeline as unknown as new (...a: unknown[]) => GamePipeline;
    const onScreen = { live: null as GamePipeline | null, early: null };
    const here = (onScreen.live = new Pipeline({ renderer, backendName: 'WebGPU', isWebGPU: true }, ...world(), { tier: 'high', container: null, autoResize: false, governor: { enabled: true, effectsFirst: true } }, () => {}, onScreen));
    for (let i = 0; i < 160; i++) here.governor.sample({ frameMs: 40 - i / 100 });
    const { level, budget } = here.governor.stats;
    expect(budget.renderScale).toBeLessThan(1);
    const there = here.fork(...world());
    there.set('renderScale', 0.5);
    there.setQuality('high', { bloom: 'off' });
    expect(there.governor).toBe(here.governor);
    expect(here.governor.stats).toMatchObject({ enabled: true, level, budget });
  });
});
