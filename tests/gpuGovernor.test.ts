import { describe, expect, it } from 'vitest';
import { cappedPixelRatio, GpuBudgetGovernor } from '../src/core/gpuGovernor';

describe('GpuBudgetGovernor (Item 6: GPU budget governor)', () => {
  it('applies reductions beneath a mobile pixel cap, preserving fixed and temporal output', () => {
    expect(cappedPixelRatio(1.443, 1.2, .78, .78, false)).toBe(1.2);
    expect(cappedPixelRatio(1.295, 1.2, .78, .70, false)).toBeCloseTo(1.077, 3);
    expect(cappedPixelRatio(.7, 1.2, .78, .70, false)).toBe(.7);
    expect(cappedPixelRatio(1.5, 1.2, .78, .70, true)).toBe(1.2);
    expect(cappedPixelRatio(1.295, undefined, .78, .70, false)).toBe(1.295);
  });
  it('recovers at 60Hz on the Bay frame-time fallback without reacting to background pauses', () => {
    const gov=new GpuBudgetGovernor({enabled:true,targetMs:18,lowWatermark:.96,minScale:.52});
    gov.setBaseRenderScale(.78);
    for(let i=0;i<90;i++)gov.sample({frameMs:1000});
    expect(gov.emaMs).toBe(0);
    for(let i=0;i<240;i++)gov.sample({frameMs:38});
    expect(gov.budget.renderScale).toBeLessThan(.78);
    for(let i=0;i<2000;i++)gov.sample({frameMs:1000/60});
    expect(gov.level).toBe(0);
    gov.setBaseRenderScale(.72);
    expect(gov.budget.renderScale).toBe(.72);
  });
  it('prefers GPU timer samples over wall-clock frameMs and falls back cleanly', () => {
    const gov = new GpuBudgetGovernor({ enabled: true, targetMs: 16.67, degradeWindowSec: 0.5, cooldownSec: 0.1 });
    gov.sample({ gpuMs: 12.0, frameMs: 16.67 });
    expect(gov.source).toBe('gpu');
    expect(gov.emaMs).toBeCloseTo(12.0, 4);

    gov.sample({ gpuMs: null, frameMs: 20.0 });
    expect(gov.source).toBe('frame');
    expect(gov.emaMs).toBeGreaterThan(12.0);
  });

  it('degrades progressively through resolution, motion blur, SSR and LOD bias when over budget', () => {
    const events: Array<{ level: number; reason: string; scale: number; ssr: number; mb: number; lod: number }> = [];
    const gov = new GpuBudgetGovernor({
      enabled: true,
      targetMs: 10,
      degradeWindowSec: 0.4,
      recoverWindowSec: 1.0,
      cooldownSec: 0.2,
      minScale: 0.6,
      maxScale: 1.0,
      onChange: (b, level, reason) => events.push({
        level, reason, scale: b.renderScale, ssr: b.ssrScale, mb: b.motionBlurScale, lod: b.lodBias,
      }),
    });

    // Feed 5 seconds of 14 ms GPU frames (well above 10 * 1.06 = 10.6 ms)
    for (let i = 0; i < 300; i++) gov.sample({ gpuMs: 14, frameMs: 16.67 });

    expect(gov.level).toBe(gov.maxLevel);
    expect(gov.budget.renderScale).toBeCloseTo(0.6, 3);
    expect(gov.budget.motionBlurScale).toBe(0);
    expect(gov.budget.ssrScale).toBe(0);
    expect(gov.budget.lodBias).toBeGreaterThan(1.5);
    expect(gov.budget.distantShadingBias).toBe(1);
    expect(events.length).toBe(gov.maxLevel);
    expect(events.every((e) => e.reason === 'degrade')).toBe(true);
    // Verify monotonic scale drop and lodBias rise
    for (let i = 1; i < events.length; i++) {
      expect(events[i].scale).toBeLessThanOrEqual(events[i - 1].scale);
      expect(events[i].lod).toBeGreaterThanOrEqual(events[i - 1].lod);
    }
  });

  it('recovers smoothly when GPU time drops below lowWatermark and ignores >250ms hitches', () => {
    const gov = new GpuBudgetGovernor({
      enabled: true,
      targetMs: 16,
      degradeWindowSec: 0.3,
      recoverWindowSec: 0.6,
      cooldownSec: 0.15,
    });
    // Single 1500 ms hitch should not trigger downgrade
    gov.sample({ gpuMs: 12, frameMs: 16 });
    gov.sample({ gpuMs: 12, frameMs: 1500 });
    expect(gov.level).toBe(0);

    // Push up to level 2
    for (let i = 0; i < 120; i++) gov.sample({ gpuMs: 22, frameMs: 22 });
    expect(gov.level).toBeGreaterThanOrEqual(2);
    const degradedLevel = gov.level;

    // Now drop GPU time to 8 ms (< 16 * 0.78 = 12.48 ms) -> should recover back to 0
    for (let i = 0; i < 400; i++) gov.sample({ gpuMs: 8, frameMs: 16.67 });
    expect(gov.level).toBe(0);
    expect(gov.stats.recovers).toBe(degradedLevel);
    expect(gov.budget.renderScale).toBe(1);
    expect(gov.budget.ssrScale).toBe(1);
  });

  it('does not change budget while disabled and respects setBaseRenderScale', () => {
    const gov = new GpuBudgetGovernor({ enabled: false, targetMs: 8, degradeWindowSec: 0.1, cooldownSec: 0.1 });
    for (let i = 0; i < 100; i++) gov.sample({ gpuMs: 25, frameMs: 25 });
    expect(gov.level).toBe(0);
    expect(gov.budget.renderScale).toBe(1);

    gov.setBaseRenderScale(0.78);
    expect(gov.budget.renderScale).toBeCloseTo(0.78, 3);
  });
});
