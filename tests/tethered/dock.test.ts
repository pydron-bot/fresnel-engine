import { it, expect } from 'vitest';
import { nightfall } from '../../examples/tethered/src/sim/map';
import { gantries, rail, freighter, patrol } from '../../examples/tethered/src/client/gantry';
it('keeps the tug over the walls and batches the dock on the phone tier', () => {
  const arena = nightfall(),
    before = JSON.stringify(arena);
  const low = gantries(arena, false),
    high = gantries(arena, true);
  expect(low.geometry.attributes.position.count).toBeLessThan(high.geometry.attributes.position.count);
  expect(low.geometry.attributes.position.count / 3).toBeLessThan(6000);
  const ship = freighter();
  for (let t = 0; t < 66; t += 0.3) {
    patrol(ship, t);
    expect(ship.position.y).toBeGreaterThan(18);
  }
  for (const m of [ship, low, high, rail(0), rail(5)]) {
    m.geometry.computeBoundingSphere();
    expect(m.geometry.boundingSphere!.radius).toBeGreaterThan(0);
    expect(m.geometry.attributes.position.count).toEqual(m.geometry.attributes.color.count);
    m.geometry.dispose();
    m.material.dispose();
  }
  expect(JSON.stringify(arena)).toEqual(before);
});
