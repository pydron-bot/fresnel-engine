import { expect, it } from 'vitest';
import { RoadGraph } from '../src/ai/roadGraph';
import { SceneRuntime } from '../src/experimental/runtime';
import { harbourTerrain, harbourTown, planTown } from '../src/experimental/town';
import { TownTraffic } from '../src/experimental/townTraffic';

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

import { RoadProject } from '../tools/editor/roadProject';
import { TownPlay, townFloor } from '../tools/editor/townPlay';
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
