import { expect, it } from 'vitest';
import { closeFaces, detailed } from '../examples/studio/buildings/details';
import { controls } from '../examples/studio/buildings/controls';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { design, limits } from '../src/experimental/buildings/parcel';
import { buildingBudgets } from '../src/experimental/buildings/surface';

for (const kind of ['shop', 'apartments', 'tower', 'factory'] as const) {
  it('keeps the ' + kind + ' export inside the near mesh and index budgets', () => {
    expect(detailed(kind)).toBe(true);
    expect(controls(design({ kind })).some((f) => f.key === 'wear')).toBe(true);
    const range = limits(kind);
    for (const end of [0, 1]) {
      const fields = Object.fromEntries(Object.entries(range).map(([key, v]) => [key, v[end]]));
      for (const footprint of ['straight', 'L', 'corner'] as const) {
        const p = buildStreetHouse({ kind, ...fields, footprint });
        const original = JSON.stringify(p);
        const faces = closeFaces(p);
        expect(JSON.stringify(p)).toBe(original);
        expect(faces.reduce((n, f) => n + f.p.length - 2, 0)).toBeLessThanOrEqual(buildingBudgets[0]);
        expect(faces.reduce((n, f) => n + f.p.length, 0)).toBeLessThanOrEqual(65535);
        expect(faces.every((f) => f.p.every((pt) => pt.every(Number.isFinite)))).toBe(true);
        expect(JSON.stringify(faces)).toBe(JSON.stringify(closeFaces(p)));
      }
    }
  });
}
it('leaves the other designers on their existing rendering paths', () => {
  for (const kind of ['cottage', 'brick', 'keys', 'stone', 'garage']) expect(detailed(kind)).toBe(false);
});
