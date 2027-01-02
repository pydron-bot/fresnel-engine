import { expect, it, vi } from 'vitest';
import { town } from './helpers/curbsideTown';

/** Where a car goes that is put down again near the player, and how often the cars up a road that ends are counted for it. */
function respawns(map: 'palmera' | 'city') {
  const { traffic } = town(map, 5);
  const counted = vi.spyOn(traffic as unknown as { carsUp(): number }, 'carsUp');
  const at: string[] = [];
  let most = 0;
  for (const a of traffic.agents.slice(0, 40)) {
    const was = counted.mock.calls.length;
    const found = traffic.recycleAgentNear(a, -160, -544, 54, 126);
    most = Math.max(most, counted.mock.calls.length - was);
    at.push(found ? `${a.x.toFixed(1)},${a.z.toFixed(1)}` : 'none');
  }
  return { at, most };
}

it('asks about the cars up a road only where a car could appear at all', () => {
  const { at, most } = respawns('palmera');
  // (Most of the town is too far off: it used to be asked of every road, up to 10 times for one car.)
  expect(most).toBeLessThanOrEqual(3);
  // The cars go where they went before.
  expect(at).toMatchInlineSnapshot(`
    [
      "-270.5,-556.8",
      "-234.2,-556.2",
      "-41.3,-547.8",
      "-70.3,-502.9",
      "-75.4,-491.5",
      "-80.8,-480.9",
      "none",
      "-90.4,-441.2",
      "-95.9,-546.7",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "-284.6,-556.9",
      "none",
      "-243.8,-556.4",
      "-223.0,-556.0",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "-134.0,-422.6",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
    ]
  `);
});
