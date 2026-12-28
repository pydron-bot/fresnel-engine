import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildVehicle,
  rollVehicleMeasures,
  VEHICLE_PRESETS,
  type VehicleKind,
} from '../src/experimental/vehicles';

const TRAFFIC_14: VehicleKind[] = [
  'compact', 'coupe', 'crossover', 'suv', 'minivan', 'pickup_trailer', 'delivery_van',
  'box_truck', 'coach', 'rv', 'day_cab', 'tanker', 'flatbed', 'police',
];

describe('src/experimental/vehicles (Job 144: rule-based parametric vehicles)', () => {
  it('contains zero Three.js or DOM imports', () => {
    const dir = resolve(process.cwd(), 'src/experimental/vehicles');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts')) continue;
      const src = readFileSync(resolve(dir, f), 'utf8');
      expect(src, f).not.toMatch(/from\s+['"]three/);
      expect(src, f).not.toMatch(/\b(document|window|HTMLElement|CanvasRenderingContext2D)\b/);
    }
  });

  it('builds all 18 classes cleanly with valid bounds, normals, metadata, lamps, and far < near tris', () => {
    expect(VEHICLE_PRESETS.length).toBe(18);
    for (const preset of VEHICLE_PRESETS) {
      const near = buildVehicle(preset.kind, {}, { look: 'realistic', lod: 'near' });
      const far = buildVehicle(preset.kind, {}, { look: 'realistic', lod: 'far' });
      const curb = buildVehicle(preset.kind, {}, { look: 'curbside', lod: 'near' });

      expect(near.combined.triangleCount, `${preset.kind} near tris`).toBeGreaterThan(200);
      expect(far.combined.triangleCount, `${preset.kind} far tris`).toBeGreaterThan(100);
      expect(far.combined.triangleCount, `${preset.kind} far < near`).toBeLessThan(near.combined.triangleCount);
      expect(curb.combined.triangleCount, `${preset.kind} curbside matches topology`).toBe(near.combined.triangleCount);

      expect(near.metadata.wheelClearanceOk, `${preset.kind} wheel clearance`).toBe(true);
      expect(near.metadata.massKg).toBeGreaterThan(100);
      expect(near.metadata.axles.length).toBeGreaterThanOrEqual(2);
      expect(near.metadata.seats.length).toBeGreaterThanOrEqual(1);
      expect(near.lamps.headLamps.length).toBeGreaterThanOrEqual(1);
      expect(near.lamps.tailLamps.length).toBeGreaterThanOrEqual(1);

      // Zero NaNs in positions, normals, or colors (count first so Vitest stays sub-second!)
      let nonFinite = 0;
      for (const arr of [near.combined.positions, near.combined.normals, near.combined.colors, far.combined.positions]) {
        for (let i = 0; i < arr.length; i++) {
          if (!Number.isFinite(arr[i])) nonFinite++;
        }
      }
      expect(nonFinite, `${preset.kind} finite`).toBe(0);
      // Every traffic class has distinct glass mesh except optionally fallback
      if (TRAFFIC_14.includes(preset.kind)) {
        expect(near.glass.triangleCount, `${preset.kind} glass`).toBeGreaterThan(0);
      }
    }
  });

  it('produces identical geometry deterministically from the same seed and responds to dragged measures', () => {
    const m = rollVehicleMeasures('suv', 4242, 'realistic');
    const a = buildVehicle('suv', m, { look: 'realistic', lod: 'near' });
    const b = buildVehicle('suv', m, { look: 'realistic', lod: 'near' });
    expect(a.combined.positions).toEqual(b.combined.positions);
    expect(a.combined.indices).toEqual(b.combined.indices);

    const shortV = buildVehicle('sedan', { length: 4.2, wheelRadius: 0.29 }, { look: 'realistic', lod: 'near' });
    const longV = buildVehicle('sedan', { length: 5.4, wheelRadius: 0.39 }, { look: 'realistic', lod: 'near' });
    expect(longV.metadata.collisionBox.halfExtents[2]).toBeGreaterThan(shortV.metadata.collisionBox.halfExtents[2]);
    expect(longV.metadata.axles[0].radius).toBeGreaterThan(shortV.metadata.axles[0].radius);
    expect(longV.metadata.massKg).toBeGreaterThan(shortV.metadata.massKg);
  });

  it('keeps Curbside palette distinct from Realistic while sharing identical dimensions and axles', () => {
    const r = buildVehicle('coupe', {}, { look: 'realistic', lod: 'near' });
    const c = buildVehicle('coupe', {}, { look: 'curbside', lod: 'near' });
    expect(r.measures.length).toBe(c.measures.length);
    expect(r.metadata.axles).toEqual(c.metadata.axles);
    expect(Array.from(r.body.colors.slice(0, 12))).not.toEqual(Array.from(c.body.colors.slice(0, 12)));
  });
});
