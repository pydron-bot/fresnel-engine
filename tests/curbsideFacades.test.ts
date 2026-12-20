import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mesh } from 'three/webgpu';
import { breached, frontage } from '../examples/curbside-city/facades';
import { bayDamage } from '../examples/curbside-city/facadeDamage';
import type { PlanBuilding } from '../examples/curbside-city/cityPlan';
import type { Breach } from '../src/world/breaches';

const lot: PlanBuilding = {
  minX: -11,
  maxX: 11,
  minZ: -5.5,
  maxZ: 5.5,
  lot: 1,
  tint: 0,
  street: 15,
  height: 12,
  district: 'downtown',
};
describe('Street Detail', () => {
  it('faces the street on every side and leaves civic buildings and short lots clear', () => {
    const bays = frontage(lot);
    expect(bays).toHaveLength(12);
    for (const b of bays) {
      expect(b.w).toBe(5.5);
      const x = b.x + Math.sin(b.yaw),
        z = b.z + Math.cos(b.yaw);
      expect(Math.abs(x) > 11 || Math.abs(z) > 5.5).toBe(true);
    }
    expect(bays.some((b) => b.counter)).toBe(true);
    expect(bays.some((b) => b.sign >= 0)).toBe(true);
    for (const change of [{ street: 0 }, { height: 3 }, { civic: 'hospital' as const }])
      expect(frontage({ ...lot, ...change })).toEqual([]);
  });
  it('keeps the exposed wall visible after impact without affecting the opposite side', () => {
    const bays = frontage(lot);
    const hit = { x: bays[1].x, z: bays[1].z, radius: 1.5 } as Breach;
    expect(bays.filter((b) => breached(b, [null, hit]))).toEqual([bays[1]]);
    expect(breached(bays[1], [null])).toBe(false);
  });
  it('holds the sign on either post, drops the balcony on one hit, and heals recycled slots', () => {
    const b = frontage(lot)[1];
    const left = { x: b.x + 1.45, z: b.z, nx: 0, nz: -1, radius: 0.75 } as Breach;
    const right = { ...left, x: b.x - 1.45 };
    const intact = { balcony: false, sign: false, cornice: false };
    const fallen = { balcony: true, sign: true, cornice: true };
    expect(bayDamage(b, [left])).toEqual({ ...intact, balcony: true });
    expect(bayDamage(b, [right, left])).toEqual(fallen);
    expect(bayDamage(b, [left, left])).toEqual({ ...intact, balcony: true });
    expect(bayDamage(b, [{ ...left, x: b.x, radius: 1.8 }])).toEqual(fallen);
    expect(bayDamage(b, [{ ...left, nz: 1 }])).toEqual(intact);
    expect(bayDamage(b, [null])).toEqual(intact);
    expect(breached(b, [{ ...left, nz: 1 }])).toBe(false);
  });
  it('ships one vertex-coloured mesh per module within the mobile budget', async () => {
    const bytes = readFileSync('examples/public/assets/curbside/facades.glb');
    expect(bytes.length).toBeLessThan(80000);
    const { scene } = await new GLTFLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      '',
    );
    const triangles = (name: string) => {
      const g = (scene.getObjectByName(name) as Mesh).geometry;
      expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
      return g.index!.count / 3;
    };
    const worst =
      Math.max(triangles('Arcade'), triangles('Counter')) +
      triangles('Loggia') +
      triangles('Cornice') +
      triangles('Blade') +
      4;
    expect(worst * 64).toBeLessThan(40000);
  });
});
