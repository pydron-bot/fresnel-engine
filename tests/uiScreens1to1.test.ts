import { describe, it, expect } from 'vitest';
import fixture from './fixtures/curbsideUiScreens1to1.json';
import {
  FULL_MAP_SCALE_MAX,
  OPEN_SPAN,
  OPEN_SCALE_MIN,
  RADAR_LEGEND,
  mapScaleLimits,
  mapOpenView,
  mapToScreen,
  mapToWorld,
  mapZoomView,
  mapPanView,
  mapZoomStep,
  projectRadarBlip,
  WANTED_LEVEL_NAMES,
  WANTED_POP_SECONDS,
  WantedHudModel,
} from '../src/index';

const EPS = 1e-9;

describe('Task 13: UI Kit Phase 2 — Full Map, Radar Projection & Wanted HUD 1:1', () => {
  it('matches fullMapModel scaleLimits, openView, toScreen, toWorld, zoomView, panView, zoomStep to 1e-9', () => {
    expect(FULL_MAP_SCALE_MAX).toBe(fixture.constants.FULL_MAP_SCALE_MAX);
    expect(OPEN_SPAN).toBe(fixture.constants.OPEN_SPAN);
    expect(OPEN_SCALE_MIN).toBe(fixture.constants.OPEN_SCALE_MIN);

    const b = fixture.bounds;
    const lim = mapScaleLimits(640, 380, b);
    expect(Math.abs(lim.min - fixture.lim.min)).toBeLessThan(EPS);
    expect(Math.abs(lim.max - fixture.lim.max)).toBeLessThan(EPS);

    const v0 = mapOpenView(640, 380, b, 9.5, 9.5);
    expect(Math.abs(v0.cx - fixture.v0.cx)).toBeLessThan(EPS);
    expect(Math.abs(v0.cz - fixture.v0.cz)).toBeLessThan(EPS);
    expect(Math.abs(v0.scale - fixture.v0.scale)).toBeLessThan(EPS);

    const sPt = mapToScreen(v0, 50, -30);
    expect(Math.abs(sPt.sx - fixture.screenPt.sx)).toBeLessThan(EPS);
    expect(Math.abs(sPt.sy - fixture.screenPt.sy)).toBeLessThan(EPS);

    const wPt = mapToWorld(v0, 200, 120);
    expect(Math.abs(wPt.x - fixture.worldPt.x)).toBeLessThan(EPS);
    expect(Math.abs(wPt.z - fixture.worldPt.z)).toBeLessThan(EPS);

    const vZoom = mapZoomView({ ...v0 }, 400, 220, 2.0, b);
    expect(Math.abs(vZoom.cx - fixture.vZoom.cx)).toBeLessThan(EPS);
    expect(Math.abs(vZoom.cz - fixture.vZoom.cz)).toBeLessThan(EPS);
    expect(Math.abs(vZoom.scale - fixture.vZoom.scale)).toBeLessThan(EPS);

    const vPan = mapPanView({ ...vZoom }, -60, 40, b);
    expect(Math.abs(vPan.cx - fixture.vPan.cx)).toBeLessThan(EPS);
    expect(Math.abs(vPan.cz - fixture.vPan.cz)).toBeLessThan(EPS);

    const vStep1 = mapZoomStep({ ...v0 }, b);
    expect(Math.abs(vStep1.scale - fixture.vStep1.scale)).toBeLessThan(EPS);

    const vStepReset = mapZoomStep({ ...v0, scale: FULL_MAP_SCALE_MAX }, b);
    expect(Math.abs(vStepReset.scale - fixture.vStepReset.scale)).toBeLessThan(EPS);
    expect(Math.abs(vStepReset.cx - fixture.vStepReset.cx)).toBeLessThan(EPS);
    expect(Math.abs(vStepReset.cz - fixture.vStepReset.cz)).toBeLessThan(EPS);
  });

  it('projects radar blips with heading rotation, edge clamping and legend entries', () => {
    expect(RADAR_LEGEND.length).toBeGreaterThanOrEqual(6);
    // North-up: blip 50 m east at 100 m range -> +30 px on 60 px radius radar
    const p1 = projectRadarBlip(0, 0, 0, 50, 0, 100, 60, false);
    expect(Math.abs(p1.x - 30)).toBeLessThan(EPS);
    expect(Math.abs(p1.y - 0)).toBeLessThan(EPS);
    expect(p1.clamped).toBe(false);

    // Far blip clamped to circle radius 60 px
    const pFar = projectRadarBlip(0, 0, 0, 300, 400, 100, 60, false);
    expect(pFar.clamped).toBe(true);
    expect(Math.abs(Math.hypot(pFar.x, pFar.y) - 60)).toBeLessThan(EPS);

    // Rotated by 90° (PI/2)
    const pRot = projectRadarBlip(0, 0, Math.PI / 2, 50, 0, 100, 60, true);
    expect(Math.abs(pRot.x - 0)).toBeLessThan(EPS);
    expect(Math.abs(pRot.y - 30)).toBeLessThan(EPS);
  });

  it('matches WantedHudModel level names, popups, EVADED linger, and clear timing', () => {
    expect(WANTED_LEVEL_NAMES).toEqual(['', 'WANTED', 'HOT PURSUIT', 'ROADBLOCKS', 'SWAT', 'CHOPPER']);
    const w = new WantedHudModel();
    expect(w.visible).toBe(false);

    w.onEvent({ type: 'wanted', level: 3, prev: 2 });
    w.step(0.1, { level: 3, searching: false, arrest: 0.4, spray: 0 });
    expect(w.visible).toBe(true);
    expect(w.popText).toBe('ROADBLOCKS');
    expect(w.arrestPct).toBe(40);

    // Evaded drops level to 0 but lingers for WANTED_POP_SECONDS (2.2 s)
    w.onEvent({ type: 'wanted', level: 0, prev: 1, reason: 'evaded' });
    w.step(0.5, { level: 0, searching: false, arrest: 0, spray: 0 });
    expect(w.popText).toBe('EVADED');
    expect(w.visible).toBe(true);
    w.step(WANTED_POP_SECONDS, { level: 0, searching: false, arrest: 0, spray: 0 });
    expect(w.visible).toBe(false);

    // Clear (WASTED/BUSTED) immediately cancels linger & pop
    w.onEvent({ type: 'wanted', level: 4, prev: 3 });
    w.onEvent({ type: 'clear' });
    w.step(0.016, { level: 0, searching: false, arrest: 0, spray: 0 });
    expect(w.visible).toBe(false);
  });
});
