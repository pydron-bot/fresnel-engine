import { expect, it } from 'vitest';
import { RoadGraph } from '../src/ai/roadGraph';
import { SceneRuntime } from '../src/experimental/runtime';
import { harbourTerrain, harbourTown, planTown } from '../src/experimental/town';
import { TownTraffic } from '../src/experimental/townTraffic';
import { RoadProject } from '../tools/editor/roadProject';
import { TownPlay, townFloor } from '../tools/editor/townPlay';
import { packTown, townSource, unpackTown } from '../tools/editor/townSite';
import { readTown, townFile, townBytes } from '../src/experimental/townFile';
import { emptyTown } from '../src/experimental/town';

const sample = harbourTown();
const plan = planTown(harbourTerrain(), sample);
const stream = () => new TownTraffic(plan.layout, 11, 16, RoadGraph);

it('lets the Studio player follow analog input over a raised deck', () => {
  const stick = { forward: 0.5, right: 0 };
  const world = new SceneRuntime({ version: 1, nodes: [] }, { stick, ground: () => 3 });
  for (let i = 0; i < 60; i++) world.step();
  expect(world.player.z).toBeCloseTo(3);
  expect(world.player.y).toBe(3);
  world.dispose();
});
it('holds cars and walkers for a hazard and leaves a claimed car out of the route solver', () => {
  const traffic = stream();
  const [claimed, other] = traffic.cars;
  traffic.detached.add(claimed);
  const s = claimed.s;
  traffic.yieldDistance = () => 0;
  traffic.advance(0.1);
  expect([...traffic.people, ...traffic.cars.slice(1)].every((m) => m.stopped)).toBe(true);
  traffic.yieldDistance = undefined;
  traffic.advance(0.2);
  expect(claimed.s).toBe(s);
  expect(other.speed).toBeGreaterThan(0);
  expect(traffic.people[0].stopped).toBe(false);
});

const town = () => new RoadProject(harbourTerrain(), sample.roads, sample.town);
const tick = (s: TownPlay, n: number) => {
  for (let i = 0; i < n; i++) s.advance(1 / 60);
};

it('spawns within reach, waits, drives the same car, leaves it parked and can get back in', () => {
  const s = new TownPlay(town(), stream());
  expect(s.start()).toBe(true);
  const i = s.nearby;
  expect(i).toBeGreaterThanOrEqual(0);
  tick(s, 180);
  expect(s.nearby).toBe(i);
  expect(s.interact()).toBe(true);
  const p = { ...s.player };
  s.controls.throttle = 1;
  tick(s, 45);
  expect(Math.hypot(p.x - s.player.x, p.z - s.player.z)).toBeGreaterThan(2);
  expect(s.interact()).toBe(false);
  s.controls.throttle = 0;
  tick(s, 600);
  expect(s.interact()).toBe(true);
  const at = { ...s.car(i) };
  tick(s, 60);
  expect(s.car(i)).toEqual(at);
  expect(s.interact()).toBe(true);
  expect(s.slot).toBe(i);
  s.dispose();
});
it('finds the bridge deck over water and refuses open water', () => {
  const project = town();
  const p = project.layout.roads[0].line.find((t) => t.section === 'bridge')!;
  expect(townFloor(project, p.x, p.z, p.y)).toBeCloseTo(p.y + 0.055);
  expect(townFloor(project, 44, 54, 0)).toBeNaN();
});
it('stops a walker at houses and lamp posts', () => {
  const project = town();
  const s = new TownPlay(project, stream());
  const h = project.plan.houses[0],
    lamp = project.plan.props.find((p) => p.kind === 'lamp')!;
  for (const p of [h, lamp]) expect(s.walk.collision.resolveCircle(p.x, p.z, 0.28).hit).toBe(true);
  s.dispose();
});
it('supports a town without traffic, with just a parked car', () => {
  const project = town(),
    t = new TownTraffic(project.layout, 0, 0, RoadGraph);
  const parked = { ...project.layout.roads[0].line[12], paint: 0 };
  const s = new TownPlay(project, t, [parked]);
  expect(s.start()).toBe(true);
  expect(s.interact()).toBe(true);
  s.controls.throttle = 1;
  tick(s, 45);
  expect(s.player.x).toBeGreaterThan(parked.x + 1);
  s.dispose();
});

it('packs only the sketch for each built-in site, with a literal fallback for custom terrain', () => {
  for (const site of ['coast', 'valley', 'flat'] as const) {
    // A saved .town file uses JSON numbers, including 0 for negative zero.
    const generated = townFile(townSource(site), structuredClone(sample));
    const file = readTown(JSON.stringify(generated));
    expect(
      Buffer.from(townBytes(generated)).equals(Buffer.from(townBytes(unpackTown(packTown(file, site, 13)).file))),
    ).toBe(true);
    file.document.roads[0].id = '</script>';
    const packed = packTown(file, site, 18.25);
    expect(packed).not.toContain('<');
    expect(packed.length).toBeLessThan(5000);
    expect(unpackTown(packed)).toEqual({ file, hour: 18.25 });
    file.source[0].terrain.heights[20] += 0.25;
    expect(unpackTown(packTown(file, site, 13)).file).toEqual(file);
  }
});
it('can walk on an empty site without a car or a road', () => {
  const project = new RoadProject(townSource('flat'), [], emptyTown());
  const s = new TownPlay(project, new TownTraffic(project.layout, 0, 0, RoadGraph));
  expect(s.start()).toBe(true);
  expect(s.nearby).toBe(-1);
  expect(s.interact()).toBe(false);
  s.stick.forward = 1;
  tick(s, 60);
  expect(s.player.z).toBeCloseTo(-4);
  s.dispose();
});
it('stops the sedan before its nose meets a lamp and lets the driver back out', () => {
  const project = new RoadProject(townSource('flat'), [], emptyTown());
  project.plan.props.push({ ...plan.props.find((p) => p.kind === 'lamp')!, x: 0, y: 0, z: 6 });
  const parked = { x: 0, z: 0, y: 0, dx: 0, dz: 1, paint: 0, s: 0, section: 'cut' as const };
  const s = new TownPlay(project, new TownTraffic(project.layout, 0, 0, RoadGraph), [parked]);
  expect(s.start() && s.interact()).toBe(true);
  s.controls.throttle = 1;
  tick(s, 120);
  expect(s.player.z).toBeGreaterThan(3.5);
  expect(s.player.z).toBeLessThan(4);
  s.controls.throttle = -1;
  tick(s, 60);
  expect(s.player.z).toBeLessThan(2);
  s.dispose();
});
it('a walker and a car both wait and then continue after the player moves', () => {
  for (const foot of [true, false]) {
    const project = town(),
      traffic = new TownTraffic(project.layout, foot ? 0 : 1, foot ? 1 : 0, RoadGraph);
    const s = new TownPlay(project, traffic),
      m = (foot ? traffic.people : traffic.cars)[0];
    expect(s.start()).toBe(true);
    const p = traffic.pose(m, foot),
      d = foot ? 1 : 3;
    Object.assign(s.walk.player, { x: p.x + p.dx * d, z: p.z + p.dz * d, y: p.y });
    tick(s, 60);
    expect(m.stopped).toBe(true);
    Object.assign(s.walk.player, { x: 0, y: 0, z: 0 });
    tick(s, 60);
    expect(m.speed).toBeGreaterThan(0);
    s.dispose();
  }
});

it('holds a stop across slow input frames, then reverses if the brake is still down', () => {
  const project = new RoadProject(townSource('flat'), [], emptyTown());
  const p = { x: 0, z: 0, y: 0, dx: 0, dz: 1, paint: 0, s: 0, section: 'cut' as const };
  const s = new TownPlay(project, new TownTraffic(project.layout, 0, 0, RoadGraph), [p]);
  expect(s.start() && s.interact()).toBe(true);
  s.controls.throttle = 1;
  tick(s, 35);
  s.controls.throttle = -1;
  tick(s, 24);
  const stop = s.player.z;
  expect(s.driving!.vz).toBe(0);
  tick(s, 12);
  expect(s.player.z).toBe(stop);
  tick(s, 35);
  expect(s.player.z).toBeLessThan(stop);
  s.dispose();
});
