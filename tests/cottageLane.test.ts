import { expect, it } from 'vitest';
import { lot, plot, vergeDistance } from '../examples/features/buildings/lane';

it('faces both banks of the bend with room for the largest cottage and a walk to the lane', () => {
  const lots = Array.from({ length: 40 }, (_, i) => lot(i));
  const distance = ({ x, z }: { x: number; z: number }) => vergeDistance(x, z);
  for (const s of lots) {
    const { here, local } = plot(s);
    expect(distance(here(0, 4.5))).toBeLessThan(distance(s) - 4);
    expect(distance(here(0, 12))).toBeLessThan(2.5);
    const gate = here(1, 7.88);
    const point = local(gate.x - s.x, gate.z - s.z);
    expect(point.a).toBeCloseTo(1);
    expect(point.b).toBeCloseTo(7.88);
    for (const t of lots) if (t !== s) expect(Math.hypot(t.x - s.x, t.z - s.z)).toBeGreaterThan(16.4);
  }
});
