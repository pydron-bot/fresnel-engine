import { buildCottage, houseSteps, timberCottage } from '../src/experimental/buildings/cottage';
import { buildingBudgets } from '../src/experimental/buildings/surface';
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

it('keeps all meshes within budget, without collapsed faces, through 360 lots', () => {
  const maximum = [0, 0, 0, 0];
  for (let i = 0; i < 360; i++) {
    const r = settings(i),
      house = buildCottage(r);
    for (const [level, m] of house.levels.entries()) {
      maximum[level] = Math.max(maximum[level], m.triangles);
      const count = m.panels.reduce((n, f) => n + f.corners.length - 2, 0);
      if (count !== m.triangles || count > buildingBudgets[level]) throw Error('budget ' + i);
      for (const face of m.panels) {
        const [a, b, c] = face.corners;
        const u = b.map((v, j) => v - a[j]),
          v = c.map((t, j) => t - a[j]);
        if (
          !(
            Math.abs(u[0] * v[1] - u[1] * v[0]) +
              Math.abs(u[1] * v[2] - u[2] * v[1]) +
              Math.abs(u[2] * v[0] - u[0] * v[2]) >
            1e-10
          )
        )
          throw Error('collapsed ' + i + JSON.stringify(face));
      }
    }
  }
  console.log('maximum', maximum);
}, 30000);
it('matches whole and incremental output exactly and never closes the entrance', async () => {
  const house = buildCottage();
  expect(JSON.stringify(await inSteps(houseSteps(timberCottage), () => {}))).toBe(JSON.stringify(house));
  console.log(
    'default',
    house.levels.map((m) => m.triangles),
  );
  for (let i = 0; i < 360; i++) {
    const h = buildCottage(settings(i)),
      door = h.plan.openings.find((o) => o.door)!;
    const x = (door.left + door.right) / 2;
    for (const m of h.levels.slice(0, 2))
      for (const { corners, paint } of m.panels) {
        if (
          corners.every((p) => p[1] <= 0) ||
          corners.every((p) => p[1] >= 2) ||
          corners.every((p) => p[2] <= 0) ||
          corners.every((p) => p[0] <= x - 0.45) ||
          corners.every((p) => p[0] >= x + 0.45)
        )
          continue;
        throw Error('blocked ' + i + paint);
      }
  }
}, 30000);
