import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROADMAP_SEED,
  DEFAULT_ROADMAP_WET_GRIP,
  ROADMAP_FIXED_DT,
  RoadmapWeatherController,
  RoadmapWeatherHud,
  weatherPixelRatioCaps,
  applyRoadConditionsAfterSky,
  applyRoadConditionsBeforeSky,
  isRoadmapEnabled,
  parseRoadmapWeatherOptions,
} from '../examples/curbside-city/roadmapWeather';
import {
  DEFAULT_ROADMAP_CAPTURE_CAPACITY,
  RoadmapCapture,
  isRoadmapCaptureEnabled,
  parseRoadmapCaptureCapacity,
  type RoadmapInfoSource,
} from '../examples/tethered/src/dev/roadmapCapture';
import { roadConditions } from '../src/experimental/roadConditions';
import { stepWeather } from '../src/experimental/timeline';

describe('curbside-city roadmapWeather (?roadmap=1)', () => {
  it('gates activation strictly on ?roadmap=1', () => {
    expect(isRoadmapEnabled('')).toBe(false);
    expect(isRoadmapEnabled('?roadmap=0')).toBe(false);
    expect(isRoadmapEnabled('?roadmap=true')).toBe(false);
    expect(isRoadmapEnabled('?map=downtown&roadmap=1')).toBe(true);
  });

  it('limits the phone canvas only in the opt-in weather demo and allows full resolution', () => {
    expect(weatherPixelRatioCaps('?demo=auto')).toBeUndefined();
    expect(weatherPixelRatioCaps('?roadmap=1&weatherQuality=full')).toBeUndefined();
    expect(weatherPixelRatioCaps('?roadmap=1')).toEqual({ phone: 1.2 });
  });

  it('refreshes the readout at most four times per second while weather keeps advancing', () => {
    const hud = Object.assign(Object.create(RoadmapWeatherHud.prototype), {
      line: { textContent: '' }, nextRefreshMs: 0, lastText: '',
    });
    const weather = new RoadmapWeatherController();
    hud.update(weather.snapshot(), 0);
    const initial = hud.line.textContent;
    expect(initial).toMatch(/^t1 /);
    hud.update(weather.stepTicks(120), 249);
    expect(hud.line.textContent).toBe(initial);
    hud.update(weather.snapshot(), 250);
    expect(hud.line.textContent).toMatch(/^t121 /);
  });

  it('parses optional query parameters with bounded defaults', () => {
    const defaults = parseRoadmapWeatherOptions('?roadmap=1');
    expect(defaults.seed).toBe(DEFAULT_ROADMAP_SEED);
    expect(defaults.wetGrip).toBe(DEFAULT_ROADMAP_WET_GRIP);
    expect(defaults.initialWetness).toBe(0);

    const custom = parseRoadmapWeatherOptions('?roadmap=1&seed=99&wetGrip=2&speed=200&wetness=-1');
    expect(custom.seed).toBe(99);
    expect(custom.wetGrip).toBe(1);
    expect(custom.ticksPerStep).toBe(120);
    expect(custom.initialWetness).toBe(0);
  });

  it('matches direct stepWeather + roadConditions progression deterministically', () => {
    const ctrl = new RoadmapWeatherController({ seed: 1234, wetGrip: 0.6, ticksPerStep: 1 });
    let expected = stepWeather({ seed: 1234, tick: 0, rain: 0, wetness: 0 });
    expect(ctrl.snapshot().tick).toBe(expected.tick);
    expect(ctrl.snapshot().rain).toBeCloseTo(expected.rain, 10);

    const steps = 600;
    const snap = ctrl.stepTicks(steps);
    for (let i = 0; i < steps; i++) expected = stepWeather(expected);
    const cond = roadConditions(expected, 0.6);

    expect(snap.tick).toBe(expected.tick);
    expect(snap.wetness).toBeCloseTo(expected.wetness, 10);
    expect(snap.ground.grip).toBeCloseTo(cond.ground.grip, 10);
    expect(snap.sun).toBeCloseTo(cond.sun, 10);
    expect(snap.fill).toBeCloseTo(cond.fill, 10);
    expect(snap.shadow).toBeCloseTo(cond.shadow, 10);
    expect(snap.wetness).toBeGreaterThan(0);
    expect(snap.ground.grip).toBeLessThan(1);
  });

  it('produces identical weather state across 30 Hz and 60 Hz frame rates', () => {
    const a = new RoadmapWeatherController({ seed: 1234, wetGrip: 0.5, ticksPerStep: 1 });
    const b = new RoadmapWeatherController({ seed: 1234, wetGrip: 0.5, ticksPerStep: 1 });
    for (let i = 0; i < 60; i++) a.advance(ROADMAP_FIXED_DT);
    for (let i = 0; i < 30; i++) b.advance(ROADMAP_FIXED_DT * 2);
    expect(a.snapshot()).toEqual(b.snapshot());
  });

  it('multiplies existing surface grip and applies synced lighting multipliers', () => {
    const ctrl = new RoadmapWeatherController({ seed: 1234, wetGrip: 0.5, initialWetness: 0.5 });
    const snap = ctrl.snapshot();

    const standalone = ctrl.applyGround();
    expect(standalone.grip).toBeCloseTo(snap.ground.grip, 10);
    expect(standalone.top).toBe(1);

    const combined = ctrl.applyGround({ grip: 0.8, top: 0.7 });
    expect(combined.grip).toBeCloseTo(0.8 * snap.ground.grip, 10);
    expect(combined.top).toBe(0.7);

    const sky = {
      sunIntensity: 1,
      hemiIntensity: 1,
      shadowStrength: 0.8,
      sun: { shadow: { intensity: 0.8 } },
    };
    applyRoadConditionsBeforeSky(sky, snap);
    expect(sky.sunIntensity).toBeCloseTo(snap.sun, 10);
    expect(sky.hemiIntensity).toBeCloseTo(snap.fill, 10);
    applyRoadConditionsAfterSky(sky, snap);
    expect(sky.sun.shadow.intensity).toBeCloseTo(Math.min(1, sky.shadowStrength * snap.shadow), 10);
  });
});

describe('tethered roadmapCapture (?roadmap=1)', () => {
  it('gates activation strictly on ?roadmap=1', () => {
    expect(isRoadmapCaptureEnabled('')).toBe(false);
    expect(isRoadmapCaptureEnabled('?roadmap=0')).toBe(false);
    expect(isRoadmapCaptureEnabled('?autoplay=1&roadmap=1')).toBe(true);
  });

  it('parses bounded capture capacity', () => {
    expect(parseRoadmapCaptureCapacity('?roadmap=1')).toBe(DEFAULT_ROADMAP_CAPTURE_CAPACITY);
    expect(parseRoadmapCaptureCapacity('?roadmap=1&captureSize=120')).toBe(120);
    expect(parseRoadmapCaptureCapacity('?roadmap=1&captureSize=4')).toBe(DEFAULT_ROADMAP_CAPTURE_CAPACITY);
  });

  it('records bounded ScopeCapture rings and real draw stats', () => {
    const cap = new RoadmapCapture(4);
    for (let i = 1; i <= 10; i++) {
      cap.recordFrame(i);
      cap.recordSim(i * 0.1);
      cap.recordRender(i * 0.5);
    }

    const source: RoadmapInfoSource = {
      gl: {
        info: {
          render: { calls: 2048, triangles: 34567, lines: 8 },
          memory: { geometries: 17, textures: 9 },
        },
      },
      pipeline: { info: { isWebGPU: true }, stats: {draws:42,triangles:12345} },
    };
    cap.captureDrawStats(source);

    const rep = cap.report();
    expect(rep.capacity).toBe(4);
    expect(rep.frame.count).toBe(4);
    expect(cap.trace('frame')).toEqual([7, 8, 9, 10]);
    expect(rep.frame.p50).toBeGreaterThanOrEqual(7);
    expect(rep.frame.p95).toBeGreaterThanOrEqual(rep.frame.p50);
    expect(rep.frame.p99).toBeGreaterThanOrEqual(rep.frame.p95);
    expect(rep.draw).toEqual({
      calls: 42,
      triangles: 12345,
      lines: 8,
      geometries: 17,
      textures: 9,
      backend: 'webgpu',
    });

    cap.dispose();
    cap.recordFrame(99);
    expect(cap.trace('frame')).toEqual([7, 8, 9, 10]);
    cap.dispose();
  });
});
