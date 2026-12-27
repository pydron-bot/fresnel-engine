import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { evalKelvinWake, insideHullFootprint, KelvinWakeField } from '../src/webgpu/water/kelvinWake';

describe('kelvinWake', () => {
  const boat = { x: 0, z: 0, yaw: 0, speed: 12, length: 9, beam: 3.4 };

  it('raises the water along the 19.5° Kelvin V-wake arms and at the bow', () => {
    const bow = evalKelvinWake(0, 4.0, boat, 1.0);
    expect(bow.height).toBeGreaterThan(0.15);
    expect(bow.foam).toBeGreaterThan(0.3);

    // 25 m astern along yaw=0 (+Z forward => astern is z = -25). V-arm sits at |x| ≈ 1.22 + astern*0.3536.
    let peakArmH = -Infinity;
    let peakArmFoam = 0;
    for (let z = -18; z >= -32; z -= 0.5) {
      const astern = boat.length * 0.3 - z;
      const x = boat.beam * 0.36 + astern * 0.3536;
      const s = evalKelvinWake(x, z, boat, 1.0);
      if (s.height > peakArmH) peakArmH = s.height;
      if (s.foam > peakArmFoam) peakArmFoam = s.foam;
    }
    const outside = evalKelvinWake(30, -25, boat, 1.0);
    expect(peakArmFoam).toBeGreaterThan(outside.foam + 0.25);
    expect(peakArmH).toBeGreaterThan(outside.height + 0.12);

    const idle = evalKelvinWake(0, 4.0, { ...boat, speed: 0 }, 1.0);
    expect(idle.height).toBe(0);
    expect(idle.foam).toBe(0);
  });

  it('scales cleanly from 5 kt displacement ripples to 15 kt and 30 kt breaking V-wakes', () => {
    const asternZ = -24;
    const astern = boat.length * 0.44 - asternZ;
    const armX = astern * 0.3536 + boat.beam * 0.18;
    const k5 = evalKelvinWake(armX, asternZ, { ...boat, speed: 5 * 0.5144 }, 1.0);
    const k15 = evalKelvinWake(armX, asternZ, { ...boat, speed: 15 * 0.5144 }, 1.0);
    const k30 = evalKelvinWake(armX, asternZ, { ...boat, speed: 30 * 0.5144 }, 1.0);
    expect(k15.height).toBeGreaterThan(k5.height * 1.8);
    expect(k30.height).toBeGreaterThan(k15.height * 1.3);
    expect(k30.foam).toBeGreaterThan(k15.foam);
    expect(k15.foam).toBeGreaterThan(k5.foam);
    // Clear dark gap between centerline prop ribbon and outer V-arm
    const gap = evalKelvinWake(armX * 0.52, asternZ, { ...boat, speed: 15 * 0.5144 }, 1.0);
    expect(k15.foam).toBeGreaterThan(gap.foam + 0.18);
  });

  it('keeps hull cutout strictly inside the tapered boat footprint', () => {
    expect(insideHullFootprint(0, 0, boat)).toBe(true);
    expect(insideHullFootprint(0, 3.2, boat)).toBe(true);
    expect(insideHullFootprint(0, 5.0, boat)).toBe(false);
    expect(insideHullFootprint(2.2, 0, boat)).toBe(false);
    // Pointed bow tapers inward: (1.2, 4.1) is outside the bow stem even though within halfBeam.
    expect(insideHullFootprint(1.2, 4.1, boat)).toBe(false);
  });
});

describe('without a boat', () => {
  const boat = { x: 0, z: 0, yaw: 0, speed: 12, length: 9, beam: 3.4 };

  it('the wake dies down instead of standing still, and comes back', () => {
    const wake = new KelvinWakeField(120, 64);
    wake.update(boat, 1);
    const at = (): number => wake.sampleHeight(0, 4), whole = at();
    expect(whole).toBeGreaterThan(0.1);
    wake.rest(1);
    expect(at()).toBeCloseTo(whole / 2, 5);
    for (let i = 0; i < 90; i++) wake.rest(1 / 60);
    expect([at(), wake.uActive.value]).toEqual([0, 0]);
    wake.update(boat, 1);
    expect(at()).toBe(whole);
    wake.dispose();
  });

  it('its slope is the rise of its height', () => {
    const wake = new KelvinWakeField(120, 64), half = wake.texture.image.data as Uint16Array;
    wake.update(boat, 1);
    const read = (i: number, j: number, k: number): number => THREE.DataUtils.fromHalfFloat(half[(j * 64 + i) * 4 + k]);
    let same = 0, other = 0;
    for (let j = 1; j < 63; j++) for (let i = 1; i < 63; i++) {
      const rise = read(i + 1, j, 0) - read(i - 1, j, 0);
      if (Math.abs(rise) > 0.02) rise * read(i, j, 1) > 0 ? same++ : other++;
    }
    expect(same).toBeGreaterThan(50);
    expect(other).toBe(0);
    wake.dispose();
  });
});
