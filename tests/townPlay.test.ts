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
