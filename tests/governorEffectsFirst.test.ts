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
