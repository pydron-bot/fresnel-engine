import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BeamLitRain, sampleBeamStreakLocal } from '../src/vfx/beamLitRain';

describe('BeamLitRain (Job 296)', () => {
  it('stays within 150-250 streaks, 2-16 m range, >=1.5 px width, and hides when off', () => {
    const scene = new THREE.Scene();
    const rain = new BeamLitRain(scene, { streaks: 200, minRange: 2, maxRange: 16, halfAngleDeg: 13.5, minWidthPx: 1.8 });
    expect(rain.count).toBe(200);
    expect(rain.minRange).toBe(2);
    expect(rain.maxRange).toBe(16);
    expect(rain.minWidthPx).toBeGreaterThanOrEqual(1.5);
    expect(rain.mesh.visible).toBe(false);

    rain.update(0.016, { x: 0, y: 0.72, z: 0, dx: 0, dy: -0.04, dz: -1 }, { rain: 0, night: 1 });
    expect(rain.mesh.visible).toBe(false);

    rain.update(0.016, { x: 0, y: 0.72, z: 0, dx: 0, dy: -0.04, dz: -1 }, { rain: 0.8, night: 1 });
    expect(rain.mesh.visible).toBe(true);

    rain.update(0.016, null);
    expect(rain.mesh.visible).toBe(false);

    rain.dispose();
    expect(scene.children.length).toBe(0);
  });

  it('places every streak strictly inside the 2-16 m cone radius', () => {
    for (let u = 0; u <= 1; u += 0.25) {
      for (let lat = -1; lat <= 1; lat += 0.5) {
        for (let ph = 0; ph < 1; ph += 0.25) {
          const s = sampleBeamStreakLocal(u, lat, ph, { minRange: 2, maxRange: 16, halfAngleDeg: 13.5 });
          expect(s.dist).toBeGreaterThanOrEqual(2);
          expect(s.dist).toBeLessThanOrEqual(16);
          expect(s.rFrac).toBeLessThanOrEqual(1.0);
        }
      }
    }
  });
});
