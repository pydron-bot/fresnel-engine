import { expect, it } from 'vitest';
import { townRoutes, townNavigation, TownTraffic } from '../src/experimental/townTraffic';
import { layoutRoads, roadStyles } from '../src/experimental/worldRoads';
import { sampleWorld } from '../tools/editor/worldSamples';

const { tiles } = sampleWorld();
const cross = (height = 0) =>
  layoutRoads(tiles, [
    {
      id: 'street',
      style: roadStyles.Street,
      points: [
        { x: -50, y: 0, z: 0 },
        { x: 50, y: 0, z: 0 },
      ],
    },
    {
      id: 'avenue',
      style: roadStyles.Avenue,
      points: [
        { x: 0, y: height, z: -50 },
        { x: 0, y: height, z: 50 },
      ],
    },
  ]);
it('routes cars and people through a level crossing, never between stacked streets', () => {
  for (const y of [0, 7]) {
    const { streets, paths, signals } = townRoutes(cross(y));
    expect(signals.length).toBe(y ? 0 : 1);
    for (const g of [streets, paths]) expect(g.findPath(g.nodes[0].id, g.nodes.at(-1)!.id).length > 0).toBe(!y);
  }
});
it('builds navigation on both decks, either side of a seam and on the sidewalk', () => {
  const nav = townNavigation(cross(7));
  for (const [x, y, z] of [
    [0, 7, 0],
    [0, 0, 0],
    [19, 0, 4.2],
    [21, 0, -4.2],
  ])
    expect(nav.nearest(x, y, z, 0.4)).toBeTruthy();
  expect(nav.nearest(32, 0, 14, 1)).toBeNull();
});
it('brakes on red, waits before the line, resumes on green and walks the pavement', () => {
  const traffic = new TownTraffic(cross(), 1, 1);
  const car = traffic.cars[0],
    person = traffic.people[0];
  car.s = 30;
  traffic.time = 7;
  for (let i = 0; i < 90; i++) traffic.advance(1 / 30);
  expect(car.stopped).toBe(true);
  expect(50 - car.s).toBeCloseTo(traffic.layout.crossings[0].arms[0].reach + 3.25, 1);
  expect(traffic.pose(person, true).z).toBeCloseTo(4.25);
  for (let i = 0; i < 270; i++) traffic.advance(1 / 30);
  expect(car.s).toBeGreaterThan(50);
  expect(new TownTraffic(cross(), 0, 0).cars).toHaveLength(0);
});
