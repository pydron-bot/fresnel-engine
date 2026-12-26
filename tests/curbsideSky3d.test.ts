import { describe, expect, it } from 'vitest';
import {
  cloudHeapTransformFor,
  isSky3dEligible,
  mapCurbsideCloudState,
  SKY3D_CONFIG,
  wantsRichPaintedClouds,
  type CurbsideCloudInput,
} from '../examples/curbside-city/sky3d';
import { PLACE_IDS } from '../examples/curbside-city/places/index';

const base = (over: Partial<CurbsideCloudInput> = {}): CurbsideCloudInput => ({
  mapId: 'city',
  hour: 12,
  night: 0,
  rain: 0,
  snow: 0,
  stormCloud: 0,
  mode: 'auto',
  ...over,
});

describe('Curbside Sky3D gating and weather mapping', () => {
  it('enables 3D clouds strictly on WebGPU high and ultra', () => {
    expect(isSky3dEligible(true, 'high')).toBe(true);
    expect(isSky3dEligible(true, 'ultra')).toBe(true);
    expect(isSky3dEligible(true, 'medium')).toBe(false);
    expect(isSky3dEligible(true, 'low')).toBe(false);
    expect(isSky3dEligible(true, 'phone')).toBe(false);
    expect(isSky3dEligible(false, 'high')).toBe(false);
    expect(isSky3dEligible(false, 'ultra')).toBe(false);
    expect(isSky3dEligible(false, 'phone')).toBe(false);
  });

  it('enables painted-rich clouds by default on WebGL 2 desktop tiers, never on phone or WebGPU', () => {
    expect(wantsRichPaintedClouds(false, 'high', '1')).toBe(true);
    expect(wantsRichPaintedClouds(false, 'ultra', '1')).toBe(true);
    expect(wantsRichPaintedClouds(false, 'high', null)).toBe(true);
    expect(wantsRichPaintedClouds(false, 'high', '0')).toBe(false);
    expect(wantsRichPaintedClouds(false, 'phone', '1')).toBe(false);
    expect(wantsRichPaintedClouds(false, 'phone', null)).toBe(false);
    expect(wantsRichPaintedClouds(true, 'high', '1')).toBe(false);
  });

  it('maps clear, broken, overcast, rain, storm, and snow smoothly with zero step jumps', () => {
    const clear = mapCurbsideCloudState(base({ rain: 0, stormCloud: 0 }));
    const rain = mapCurbsideCloudState(base({ rain: 0.7, mode: 'rain' }));
    const storm = mapCurbsideCloudState(base({ rain: 1.0, stormCloud: 1.0, mode: 'storm' }));
    const snow = mapCurbsideCloudState(base({ mapId: 'northridge', snow: 0.9, mode: 'snow' }));

    expect(rain.coverage).toBeGreaterThan(clear.coverage);
    expect(storm.coverage).toBeGreaterThan(rain.coverage);
    expect(storm.towering).toBeGreaterThan(0.9);
    expect(snow.type).toBeLessThan(0.25); // winter stratus/nimbostratus
    expect(snow.towering).toBeLessThan(0.2);

    // Continuity check across 0 -> 1 rain/storm sweep (no sudden jumps).
    let prev = mapCurbsideCloudState(base({ rain: 0, stormCloud: 0 }));
    for (let i = 1; i <= 100; i++) {
      const f = i / 100;
      const cur = mapCurbsideCloudState(base({ rain: f, stormCloud: f }));
      expect(Math.abs(cur.coverage - prev.coverage)).toBeLessThan(0.03);
      expect(Math.abs(cur.type - prev.type)).toBeLessThan(0.03);
      expect(Math.abs(cur.density - prev.density)).toBeLessThan(0.03);
      expect(Math.abs(cur.altitude - prev.altitude)).toBeLessThan(20);
      expect(Math.abs(cur.towering - prev.towering)).toBeLessThan(0.05);
      expect(cur.mid.coverage).toBeGreaterThan(0.01); // stays on to avoid hard cuts
      prev = cur;
    }
  });

  it('thins night clouds on aurora maps so curtains show through and covers every place', () => {
    for (const mapId of PLACE_IDS) {
      const day = mapCurbsideCloudState(base({ mapId, hour: 13, night: 0 }));
      const dusk = mapCurbsideCloudState(base({ mapId, hour: 18.5, night: 0.25 }));
      const night = mapCurbsideCloudState(base({ mapId, hour: 23, night: 1 }));
      expect(day.coverage).toBeGreaterThan(0.1);
      expect(day.coverage).toBeLessThan(0.95);
      expect(dusk.silver).toBeGreaterThanOrEqual(day.silver);
      expect(night.coverage).toBeLessThanOrEqual(day.coverage);
    }
    const nrDay = mapCurbsideCloudState(base({ mapId: 'northridge', hour: 13, night: 0 }));
    const nrNight = mapCurbsideCloudState(base({ mapId: 'northridge', hour: 23, night: 1 }));
    expect(nrNight.coverage).toBeLessThan(nrDay.coverage * 0.72);
    expect(nrNight.coverage).toBeGreaterThanOrEqual(0.20);
    expect(nrNight.mid.coverage).toBeGreaterThanOrEqual(0.12);

    // Clear noon skies stay predominantly blue (never overcast), with denser upper sampling above 28 deg.
    const palmeraNoon = mapCurbsideCloudState(base({ mapId: 'palmera', hour: 12, night: 0 }));
    const lowkeyNoon = mapCurbsideCloudState(base({ mapId: 'lowkey', hour: 12, night: 0 }));
    expect(palmeraNoon.coverage).toBeLessThanOrEqual(0.42);
    expect(lowkeyNoon.coverage).toBeLessThanOrEqual(0.42);
    expect(palmeraNoon.mid.coverage).toBeLessThanOrEqual(0.10);
    expect(SKY3D_CONFIG.warpK).toBeLessThanOrEqual(2.5);
    expect(SKY3D_CONFIG.height).toBeGreaterThanOrEqual(320);
    expect(SKY3D_CONFIG.strips).toBe(24);
    expect(SKY3D_CONFIG.balanceStrips).toBe(true);
  });

  it('turns and shifts the fair-weather heap map uniquely by town and by day', () => {
    const seen = new Set<string>();
    for (const mapId of ['city', 'sterling', 'lowkey', 'palmera', 'northridge'] as const) {
      const t0 = cloudHeapTransformFor(mapId, 0);
      const t1 = cloudHeapTransformFor(mapId, 1);
      const k0 = `${t0.offsetX}:${t0.offsetZ}:${t0.angleRad}`;
      const k1 = `${t1.offsetX}:${t1.offsetZ}:${t1.angleRad}`;
      expect(seen.has(k0)).toBe(false);
      expect(k0).not.toBe(k1);
      seen.add(k0);
    }
  });
});
