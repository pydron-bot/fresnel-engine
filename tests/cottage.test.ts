import { it, expect } from 'vitest';
import { allAtOnce, inSteps } from '../src/core/steps';
import { timberPlan, cottageRecipe, roofProfile, sample } from '../src/experimental/buildings/layout';

function settings(i: number) {
  const u = (slot: number) => (i === 0 ? 0 : i === 1 ? 1 : sample(i, slot));
  return cottageRecipe({
    seed: i,
    width: 6 + 6 * u(1),
    depth: 4.8 + 4.2 * u(2),
    floors: i % 2 ? 2 : 1,
    bays: 3 + (i % 3),
    floorHeight: 2.6 + 0.9 * u(3),
    rise: 1.5 + 2.7 * u(4),
    overhang: 0.24 + 0.41 * u(5),
    chimney: i % 4 !== 2,
    pattern: (['plain', 'braces', 'cross'] as const)[Math.floor(i / 3) % 3],
    wear: u(6),
  });
}
it('reserves a clear passage through a complete ring of walls for 360 lots', async () => {
  for (let i = 0; i < 360; i++) {
    const r = settings(i),
      p = allAtOnce(timberPlan(r));
    expect(p).toEqual(await inSteps(timberPlan(r), () => {}));
    expect(p.walls).toHaveLength(5);
    const doors = p.openings.filter((o) => o.door);
    expect(doors).toHaveLength(1);
    const door = doors[0],
      x = (door.left + door.right) / 2;
    expect(door.bottom).toBe(p.floor.max[1]);
    expect(door.top).toBeGreaterThanOrEqual(2);
    expect(door.right - door.left).toBeGreaterThanOrEqual(0.9);
    for (const box of p.walls)
      expect(box.max[0] <= x - 0.45 || box.min[0] >= x + 0.45 || box.max[2] < 0).toBe(true);
    for (const o of p.openings) {
      const s = p.sides[o.side],
        a = o.bay * s.pitch - s.length / 2;
      if (
        o.left < a + 0.109 ||
        o.right > a + s.pitch - 0.109 ||
        o.bottom < r.floorHeight * o.floor ||
        o.top > (o.floor + 1) * r.floorHeight - 0.4
      )
        throw Error('frame conflict ' + i);
    }
    const roof = roofProfile(r),
      c = roof.stack;
    if (c) {
      expect(Math.abs(c.x) + c.half).toBeLessThan(r.width / 2);
      expect(c.z + c.half).toBeLessThan(0);
      expect(c.z - c.half).toBeGreaterThan(-r.depth / 2);
      expect(c.top).toBeGreaterThan(roof.y(c.z + c.half) + 0.24);
    }
  }
});
it('refuses settings outside buildable limits', () => {
  for (const bad of [{ bays: 6 }, { rise: NaN }, { seed: 2.3 }, { width: 5 }, { floors: 0 }, { floorHeight: 2 }])
    expect(() => cottageRecipe(bad as never)).toThrow();
});
