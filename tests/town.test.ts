import { RoadGraph } from '../src/ai/roadGraph';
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
    const { streets, paths, signals } = townRoutes(cross(y), RoadGraph);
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
  const traffic = new TownTraffic(cross(), 1, 1, RoadGraph);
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
  expect(new TownTraffic(cross(), 0, 0, RoadGraph).cars).toHaveLength(0);
});

import { harbourTerrain, harbourTown, planTown, housesOverlap } from '../src/experimental/town';

it('fills both sides, leaves clear crossings and makes the same channel, bridge and wood each time', () => {
  const d = harbourTown(),
    a = planTown(harbourTerrain(), d);
  expect(a.layout.crossings.length).toBe(2);
  expect(a.layout.roads[0].line.some((p) => p.section === 'bridge')).toBe(true);
  expect(a.houses.length).toBeGreaterThan(15);
  expect(a.props.filter((p) => p.kind === 'tree').length).toBeGreaterThan(30);
  for (const h of a.houses) {
    expect(h.y).toBeGreaterThan(d.town.water!);
    expect(a.houses.some((b) => b !== h && housesOverlap(h, b))).toBe(false);
  }
  expect(JSON.stringify(planTown(harbourTerrain(), JSON.parse(JSON.stringify(d))))).toEqual(JSON.stringify(a));
});
it('moves a whole street across tiles but reserves a hand-edited lot until released', () => {
  const d = harbourTown(),
    source = harbourTerrain();
  const [fixed, other] = planTown(source, d).houses;
  d.town.pinned.push({ ...fixed, palette: 2 });
  for (const p of d.roads[0].points) p.z += 2;
  const next = planTown(source, d);
  expect(next.houses.find((h) => h.id === fixed.id)).toEqual({ ...fixed, palette: 2 });
  expect(next.houses.find((h) => h.id === other.id)?.z).toBeCloseTo(other.z + 2);
  d.town.pinned[0].z = 54;
  expect(() => planTown(source, d)).toThrow(/pinned/);
});

import { readTown, townBytes, townFile } from '../src/experimental/townFile';
import { RoadProject } from '../tools/editor/roadProject';
it('undoes a multi-tile move and exports the exact same game bytes from a saved sketch', () => {
  const original = harbourTown(),
    source = harbourTerrain(),
    project = new RoadProject(source, original.roads, original.town);
  const bytes = () => Buffer.from(townBytes(townFile(source, project.document)));
  const before = bytes();
  project.edit((roads, town) => {
    roads[0].points[1].x = -17;
    town.fronts[0].kinds = ['cottage', 'shop'];
    town.cars = 0;
  });
  const after = bytes();
  expect(after.equals(before)).toBe(false);
  project.undo();
  expect(before.equals(bytes())).toBe(true);
  project.redo();
  expect(after.equals(bytes())).toBe(true);
  const fromDisk = readTown(JSON.stringify(townFile(source, project.document)));
  expect(Buffer.from(townBytes(fromDisk)).equals(after)).toBe(true);
  expect(() => readTown('{"format":"fresnel-town","version":2}')).toThrow();
});

it('rejects fractional palette indices and invalid pins before a bad edit can be saved', () => {
  const source = harbourTerrain(),
    d = harbourTown(),
    project = new RoadProject(source, d.roads, d.town);
  const house = project.plan.houses[0];
  for (const bad of [{ palette: 2.5 }, { seed: 1.25 }, { x: NaN }, { z: Infinity }]) {
    expect(() =>
      project.edit((_, t) => {
        t.pinned = [{ ...house, ...bad }];
      }),
    ).toThrow();
    expect(project.town.pinned).toEqual([]);
    expect(project.canUndo).toBe(false);
  }
});

it('keeps hand drawn woodland inside its outline and preserves older round woods', () => {
  const d = harbourTown(),
    source = harbourTerrain();
  d.roads = [];
  d.town.fronts = [];
  const [wood] = d.town.woods;
  const original = planTown(source, d).props;
  wood.boundary = [
    { x: 11, z: -58 },
    { x: 45, z: -58 },
    { x: 11, z: -24 },
  ];
  const drawn = planTown(source, d).props;
  expect(drawn.length).toBeGreaterThan(8);
  expect(drawn.length).toBeLessThan(original.length);
  for (const p of drawn) expect(p.x + p.z).toBeLessThan(-13 + 1e-6);
  expect(planTown(source, readTown(JSON.stringify(townFile(source, d))).document).props).toEqual(drawn);
});

it('uses connected turns and returns along the opposite lane without a position jump', () => {
  const a = new TownTraffic(cross(), 6, 0, RoadGraph);
  let turns = 0,
    caps = 0;
  for (let step = 0; step < 1800; step++) {
    const before = a.cars.map((m) => ({ pose: a.pose(m, false), road: m.road, d: m.direction }));
    a.advance(1 / 30);
    a.cars.forEach((m, i) => {
      const p = a.pose(m, false),
        q = before[i];
      if (m.road !== q.road) turns++;
      else if (m.direction !== q.d) caps++;
      if (Math.hypot(p.x - q.pose.x, p.z - q.pose.z) > 0.31) throw Error('Jumped on frame ' + step);
      if (p.dx * q.pose.dx + p.dz * q.pose.dz < 0.95) throw Error('Snapped heading on frame ' + step);
    });
  }
  expect(turns).toBeGreaterThan(1);
  expect(caps).toBeGreaterThan(1);
});

import { docksideTown } from '../src/experimental/town';
import { dockBuilding } from '../tools/editor/dockBuildings';
it('lays out a mill and separate warehouse lots on the two Dockside streets', () => {
  const { houses } = planTown(harbourTerrain(), docksideTown());
  expect(houses.some((h) => h.kind === 'factory')).toBe(true);
  expect(houses.filter((h) => h.kind === 'warehouse').length).toBeGreaterThan(1);
  for (const h of houses) expect(dockBuilding(h).levels).toHaveLength(3);
});
