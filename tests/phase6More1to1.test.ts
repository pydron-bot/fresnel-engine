/**
 * 1:1 parity tests for Task 19 Phase 6 standalone modules:
 * - `src/world/lampStreaks.ts` (street-lamp pools, asymmetric wet-road streaks, 12 m spatial field)
 * - `src/world/steamVents.ts` (manhole steam vent planner & night-only wisps)
 * - `src/webgpu/water/disturbers.ts` (multi-body volume-conserving `WaterDisturbers` on `WakeField`)
 */
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/curbsidePhase6More1to1.json';
import {
  WATER_DISTURBER_CAPS,
  volumeInSphere,
  WaterDisturbers,
  type WaterSplashEvent,
} from '../src/index';
import {
  LAMP_HEIGHT,
  LAMP_ARM,
  UB_LAMP_H,
  LAMP_REACH2,
  LAMP_FIELD_CELL,
  LAMP_FIELD_SLOTS,
  LAMP_FAR,
  evalLampTermCpu,
  evalLampGlintCpu,
  evalNightDampCpu,
  bakeLampField,
  planSteamVents,
  steamPuffColor,
  steamAlphaRamp,
} from '../src/kits/urban/index';

describe('Phase 6 (more) — Street-lamp pools & wet-road streaks (1:1)', () => {
  it('matches Original Curbside lamp constants exactly', () => {
    expect(LAMP_HEIGHT).toBe(fixture.lamps.LAMP_HEIGHT);
    expect(LAMP_ARM).toBe(fixture.lamps.LAMP_ARM);
    expect(LAMP_REACH2).toBe(fixture.lamps.LAMP_REACH2);
    expect(LAMP_FIELD_CELL).toBe(fixture.lamps.LAMP_FIELD_CELL);
    expect(LAMP_FIELD_SLOTS).toBe(fixture.lamps.LAMP_FIELD_SLOTS);
    expect(UB_LAMP_H).toBeCloseTo(fixture.lamps.UB_LAMP_H, 12);
  });

  it('matches ubLampTerm (analytic lamp light pool) to 1e-9', () => {
    for (const s of fixture.lamps.lampSamples) {
      const got = evalLampTermCpu(s.wx, s.wy, s.wz, 0, 1, 0, s.lx, s.lz);
      expect(Math.abs(got - s.term)).toBeLessThan(1e-9);
    }
  });

  it('matches pGlint (asymmetric wet-road streak) to 1e-9', () => {
    for (const s of fixture.lamps.glintSamples) {
      const got = evalLampGlintCpu(s.wx, s.wz, s.camX, s.camY, s.camZ, s.lx, s.lz);
      expect(Math.abs(got - s.glint)).toBeLessThan(1e-9);
    }
  });

  it('evalNightDampCpu is 0 by day and gutter-biased at night', () => {
    expect(evalNightDampCpu(0.6, 1.0, 0.0)).toBe(0);
    const kerb = evalNightDampCpu(0.6, 0.4, 1.0, 1.0);
    const center = evalNightDampCpu(0.6, 5.0, 1.0, 1.0);
    expect(kerb).toBeGreaterThan(center);
    expect(kerb).toBeCloseTo(center * 2, 6);
  });

  it('bakeLampField packs nearest reaching heads per 12 m cell with LAMP_FAR sentinel', () => {
    const field = bakeLampField(
      [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 100, z: 100 }],
      { minX: -12, maxX: 12, minZ: -12, maxZ: 12 },
    );
    expect(field.cols).toBe(2);
    expect(field.rows).toBe(2);
    // Cell (1, 1) center is (+6, +6): nearest head is (4, 0), second is (0, 0), third is empty (LAMP_FAR)
    const texel0 = (1 * (field.cols * 4) + 1 * 4) * 4;
    expect(field.data[texel0 + 0]).toBe(4);
    expect(field.data[texel0 + 1]).toBe(0);
    expect(field.data[texel0 + 2]).toBe(0);
    expect(field.data[texel0 + 3]).toBe(0);
    expect(field.data[texel0 + 4]).toBe(LAMP_FAR);
    field.dispose();
  });
});

describe('Phase 6 (more) — Ground steam vents & manhole steam (1:1)', () => {
  it('matches Original Curbside planSteamVents(42) count and first 20 sites', () => {
    const sites = planSteamVents(fixture.steam.seed);
    expect(sites.length).toBe(fixture.steam.count);
    for (let i = 0; i < fixture.steam.first20.length; i++) {
      const exp = fixture.steam.first20[i];
      const got = sites[i];
      expect(Math.abs(got.x - exp.x)).toBeLessThan(1e-5);
      expect(Math.abs(got.z - exp.z)).toBeLessThan(1e-5);
      expect(got.district).toBe(exp.district);
    }
  });

  it('produces district-tinted night colours and smooth fade-in/out alpha ramp', () => {
    const dt = steamPuffColor('downtown', 0);
    const artsCyan = steamPuffColor('arts', 0);
    const artsPink = steamPuffColor('arts', 1);
    expect(artsPink[0]).toBeGreaterThan(dt[0]); // arts odd vents are pink-tinted
    expect(artsCyan[2]).toBeCloseTo(dt[2], 6);  // arts even vents share cyan tint with downtown
    expect(steamAlphaRamp(0)).toBe(0);
    expect(steamAlphaRamp(0.25)).toBeGreaterThan(0.3);
    expect(steamAlphaRamp(1)).toBe(0);
  });
});

describe('Phase 6 (more) — WaterDisturbers (WakeField & OceanWakeSource)', () => {
  it('volumeInSphere computes exact submerged chord length', () => {
    // Sphere centered at water surface (y = 0), radius 2, sampled at center (0, 0): submerged from -2 to 0 => 2
    expect(volumeInSphere(0, 0, 0, 0, 0, 2, 0)).toBeCloseTo(2, 9);
    // Sphere fully above water (y = 3, r = 2) => 0
    expect(volumeInSphere(0, 0, 0, 3, 0, 2, 0)).toBe(0);
    // Sphere fully below water (y = -5, r = 2) at center => full diameter 4
    expect(volumeInSphere(0, 0, 0, -5, 0, 2, 0)).toBeCloseTo(4, 9);
    // Outside radius => 0
    expect(volumeInSphere(3, 0, 0, 0, 0, 2, 0)).toBe(0);
  });

  it('displaces water on entry, propagates ripples, and fires entry + wake hooks', () => {
    const events: WaterSplashEvent[] = [];
    const dist = new WaterDisturbers({ tier: 'high', span: 32, waterY: 0 });
    dist.onSplash((ev) => events.push(ev));

    // Frame 1: sphere hovering above water
    dist.step(1 / 60, 0, 0, [{ id: 'ball', x: 0, y: 2.5, z: 0, radius: 1.0 }]);
    expect(events.length).toBe(0);
    expect(Math.abs(dist.sampleHeight(0, 0))).toBeLessThan(1e-5);

    // Frame 2: sphere plunges into water -> entry splash + negative displacement at center
    dist.step(1 / 60, 0, 0, [{ id: 'ball', x: 0, y: 0.0, z: 0, radius: 1.0 }]);
    expect(events.some((e) => e.kind === 'entry' && e.id === 'ball')).toBe(true);
    expect(dist.sampleHeight(0, 0)).toBeLessThan(0);

    // Move horizontally at speed for several frames -> wake event + positive/negative wake trail
    for (let i = 1; i <= 12; i++) {
      dist.step(1 / 60, 0, 0, [{ id: 'ball', x: i * 0.35, y: 0.0, z: 0, radius: 1.0 }]);
    }
    expect(events.some((e) => e.kind === 'wake' && e.id === 'ball')).toBe(true);
    expect(dist.sampleFoam(2.0, 0)).toBeGreaterThan(0);

    // Exposes both lake (`wake`) and ocean (`asOceanWakeSource()`) interfaces
    expect(dist.wake.span).toBe(32);
    const oceanSrc = dist.asOceanWakeSource();
    expect(oceanSrc.worldSize).toBe(32);
    expect(oceanSrc.texture).toBe(dist.texture);

    dist.dispose();
  });

  it('enforces tier body cap (phone = 4)', () => {
    const dist = new WaterDisturbers({ tier: 'phone', span: 32 });
    expect(dist.maxBodies).toBe(WATER_DISTURBER_CAPS.phone);
    expect(dist.maxBodies).toBe(4);
    const bodies = Array.from({ length: 12 }, (_, i) => ({
      id: `b${i}`, x: i * 1.5 - 8, y: 0, z: 0, radius: 0.8,
    }));
    dist.step(1 / 60, 0, 0, bodies);
    expect(dist.activeBodyCount).toBe(4);
    dist.dispose();
  });
});
