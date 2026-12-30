import { it, expect } from 'vitest';
import { flatPatch, segments, stride } from '../src/experimental/landscape';
import { roadGround } from '../src/experimental/worldRoads';
import { harbourTerrain, harbourTown, emptyTown, townWater } from '../src/experimental/town';
import { readTown, townFile, townBytes } from '../src/experimental/townFile';
import {
  shapeTownLand,
  paintTownLand,
  newLandShape,
  type LandTool,
  type LandShape,
  type TownLand,
} from '../src/experimental/townLand';
import { RoadProject } from '../tools/editor/roadProject';
const source = harbourTerrain().map((t) => ({ ...t, terrain: flatPatch() }));
function stroke(
  tool: LandTool,
  points = [
    [0, 0],
    [40, 40],
  ],
  id = 'A',
): LandShape {
  return { ...newLandShape(id, tool), points: points.map(([x, z]) => ({ x, z })) };
}
const shape = (...shapes: LandShape[]) => shapeTownLand(source, { shapes, rules: [] }, -1);
const tile = (tiles: typeof source, x: number, z: number) => tiles.find((t) => t.x === x && t.z === z)!.terrain;
function seams(tiles: typeof source) {
  for (const t of tiles)
    for (const k of ['heights', 'paint'] as const) {
      if (t.x < 1) {
        const east = tile(tiles, t.x + 1, t.z);
        expect(t.terrain[k].filter((_, i) => i % stride === segments)).toEqual(
          east[k].filter((_, i) => i % stride === 0),
        );
      }
      if (t.z < 1) expect(t.terrain[k].slice(-stride)).toEqual(tile(tiles, t.x, t.z + 1)[k].slice(0, stride));
    }
}
it('keeps the input untouched and writes identical elevations on all four copies at a corner', () => {
  const hill = shape(stroke('hill', [[20, 20]]));
  seams(hill);
  expect(roadGround(hill, 20, 20)).toBe(3.5);
  expect(roadGround(hill, 20, 30)).toBeLessThan(3.5);
  expect(roadGround(source, 20, 20)).toBe(-0.5);
});
it('distinguishes ridge, valley, flat bench and a river below water', () => {
  for (const [kind, y] of [
    ['ridge', 3.5],
    ['valley', -4.5],
    ['terrace', 4],
    ['river', -4],
  ] as const) {
    const tiles = shape(stroke(kind));
    seams(tiles);
    expect(roadGround(tiles, 20, 20)).toBe(y);
    expect(roadGround(tiles, -20, -20)).toBe(-0.5);
  }
});
it('keeps the coast on the right and reverses it with the path', () => {
  const coast = stroke('coast', [
      [-60, 0],
      [60, 0],
    ]),
    a = shape(coast);
  expect(roadGround(a, 0, 20)).toBe(-4);
  expect(roadGround(a, 0, -20)).toBe(-0.5);
  coast.points.reverse();
  const b = shape(coast);
  expect(roadGround(b, 0, -20)).toBe(-4);
  seams(b);
});
it('ramps from one height to another by distance through a bend', () => {
  const tiles = shape({
    ...stroke('ramp', [
      [0, 0],
      [20, 0],
      [20, 40],
    ]),
    amount: -3,
    end: 6,
  });
  expect(roadGround(tiles, 0, 0)).toBe(-3);
  expect(roadGround(tiles, 20, 0)).toBe(0);
  expect(roadGround(tiles, 20, 20)).toBe(3);
  expect(roadGround(tiles, 20, 40)).toBe(6);
  seams(tiles);
});
it('uses repeatable noise and conserves soil during local erosion across a tile border', () => {
  const a = stroke('noise'),
    b = shape(a);
  expect(JSON.stringify(shape(a))).toEqual(JSON.stringify(b));
  expect(roadGround(shape({ ...a, seed: 2 }), 20, 20)).not.toBe(roadGround(b, 20, 20));
  seams(b);
  const peak = { ...stroke('hill', [[20, 20]]), radius: 2, amount: 10 };
  const old = shape(peak),
    eroded = shape(peak, stroke('erode', [[20, 20]], 'B'));
  const mass = (tiles: typeof source) => {
    let sum = 0;
    for (const t of tiles)
      for (let y = 0; y < segments; y++)
        for (let x = 0; x < segments; x++) sum += t.terrain.heights[y * stride + x];
    return sum;
  };
  expect(mass(eroded)).toBeCloseTo(mass(old), 6);
  expect(roadGround(eroded, 20, 20)).toBeLessThan(roadGround(old, 20, 20));
  expect(roadGround(eroded, 0, 0)).toBe(-0.5);
  seams(eroded);
});
it('matches absolute altitude and slope, with hand strokes over rules and erase revealing the current rule', () => {
  const tiles = shape(stroke('hill', [[20, 20]]));
  const land: TownLand = {
    shapes: [],
    rules: [
      { low: 2, high: 12, gentle: 0, steep: 90, colour: 1 },
      { low: -12, high: 12, gentle: 15, steep: 90, colour: 2 },
    ],
  };
  const paint = () => paintTownLand(tiles, land);
  const before = paint();
  seams(before);
  const values = tile(before, 1, 1).paint;
  expect(values[0]).toBe(1);
  expect(values[10]).toBe(2);
  expect(values[30]).toBe(-1);
  land.shapes.push({ ...stroke('paint'), colour: 3 });
  land.rules[0].colour = 4;
  expect(tile(paint(), 1, 1).paint[0]).toBe(3);
  land.shapes.push(stroke('erase', [[20, 20]], 'B'));
  const erased = paint();
  seams(erased);
  expect(tile(erased, 1, 1).paint[0]).toBe(4);
});
it('rebuilds roads after changing a shape and undoes the entire grade and paint in one step', () => {
  const d = harbourTown(),
    project = new RoadProject(harbourTerrain(), d.roads, d.town);
  const bytes = () => Buffer.from(townBytes(townFile(project.source, project.document)));
  const original = bytes();
  project.edit((_, town) => {
    town.land = {
      rules: [],
      shapes: [
        stroke('river', [
          [0, 14],
          [0, 40],
        ]),
      ],
    };
  });
  expect(project.layout.roads[0].line.some((p) => Math.abs(p.x) < 1 && p.section === 'bridge')).toBe(true);
  const built = bytes();
  expect(built.equals(original)).toBe(false);
  expect(
    Buffer.from(townBytes(readTown(JSON.stringify(townFile(project.source, project.document))))).equals(built),
  ).toBe(true);
  project.undo();
  expect(bytes().equals(original)).toBe(true);
  project.redo();
  expect(bytes().equals(built)).toBe(true);
  seams(project.plan.tiles);
});
it('rejects malformed values before a project can change or enter history', () => {
  const p = new RoadProject(source, [], emptyTown());
  const h = stroke('hill');
  for (const shapes of [
    [h, h],
    [{ ...h, radius: Infinity }],
    [{ ...h, points: [] }],
    [stroke('ramp', [[0, 0]])],
    [{ ...h, colour: 1.5 }],
  ]) {
    expect(() =>
      p.edit((_, t) => {
        t.land = { shapes, rules: [] };
      }),
    ).toThrow();
    expect(p.canUndo).toBe(false);
  }
});

it('adds water on dry land only while the channel exists', () => {
  const t = emptyTown();
  expect(townWater(t)).toBeNull();
  t.land = { shapes: [stroke('river')], rules: [] };
  expect(townWater(t)).toBe(-1);
  t.land.shapes = [];
  expect(townWater(t)).toBeNull();
  expect(townWater(harbourTown().town)).toBe(-1.3);
});
