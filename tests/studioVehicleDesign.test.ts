import { describe, it, expect } from 'vitest';
import { parseGlb } from '../src/experimental/glb';
import { VEHICLE_PRESETS } from '../src/experimental/vehicles';
import { start, levels, vehicleGlb, readVehicle, roll, view } from '../examples/studio/vehicles/asset';
describe('vehicle designer', () => {
  it('offers close detail for the ten sculpted bodies', () => {
    expect(
      VEHICLE_PRESETS.filter(({ kind }) => levels(kind).includes('close'))
        .map(({ kind }) => kind)
        .sort(),
    ).toEqual(['compact', 'coupe', 'crossover', 'day_cab', 'delivery_van', 'minivan', 'pickup', 'police', 'sedan', 'suv']);
  });
  for (const { kind } of VEHICLE_PRESETS)
    it('round trips ' + kind + ' and lists only built levels', () => {
      const d = { ...start(kind), dirt: 0.7, trimHex: 0xeac674 };
      const bytes = vehicleGlb(d);
      expect(readVehicle(bytes)).toEqual(d);
      const doc = parseGlb(bytes).doc as any;
      expect(doc.scenes[0].nodes).toEqual([0]);
      expect(doc.nodes.map((n: any) => n.extras.lod)).toEqual(levels(kind));
      expect(doc.nodes[0].extensions.MSFT_lod.ids).toEqual(
        doc.nodes.slice(1).map((_: unknown, i: number) => i + 1),
      );
      for (const n of doc.nodes) {
        expect(n.extras.collisionBox.halfExtents.every((n: number) => n > 0)).toBe(true);
        expect(n.extras.lamps.headLamps.length).toBeGreaterThan(0);
        const prim = doc.meshes[n.mesh].primitives[0];
        const a = doc.accessors[prim.attributes.POSITION];
        expect(a.min.every(Number.isFinite) && a.max.every(Number.isFinite)).toBe(true);
        expect(doc.accessors[prim.indices].count).toBeGreaterThan(0);
      }
    });
  it('keeps locks and independently colours trim', () => {
    const d = start('sedan');
    const m = roll(d, new Set(['length', 'paintHex']), 45).measures;
    expect(m.seed).toBe(45);
    expect(m.length).toBe(d.measures.length);
    expect(m.paintHex).toBe(d.measures.paintHex);
    for (const lod of levels(d.kind)) {
      const a = view(d, lod).combined,
        b = view({ ...d, trimHex: 0xff00ff }, lod).combined;
      expect(
        b.colors.some((v, i) => v !== a.colors[i]),
        lod,
      ).toBe(true);
    }
  });
  it('refuses broken data', () => expect(() => readVehicle(new ArrayBuffer(32))).toThrow());
});
