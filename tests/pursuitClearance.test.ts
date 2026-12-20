import { expect, it, describe } from 'vitest';
import { RoadGraph } from '../src/kits/urban/index';
import {
  CurbsidePursuitAI,
  createPhysicsCar,
  stepCurbsideCar,
  carsTouching,
} from '../examples/curbside-city/curbsidePhysics';
const graph = RoadGraph.createGrid({ cols: 5, rows: 5, spacing: 64 });
describe.each(['sedan', 'bus', 'firetruck', 'tow_truck', 'logging_truck'] as const)(
  'pursuit clearance · %s',
  (type) => {
    const q = createPhysicsCar(type, 0, 0, 0);
    const rear = q.body!.radius - q.body!.offsets[0];
    it.each([1, 2])('approaches and follows without bumper contact at %i stars', (stars) => {
      const cop = createPhysicsCar('police', 0, -22, 0);
      const ai = new CurbsidePursuitAI();
      let closest = Infinity;
      for (let frame = 0; frame < 600; frame++) {
        const quarry = { x: 0, z: frame / 10, heading: 0, vx: 0, vz: 6, body: q.body, inCar: true, seen: true };
        const ctrl = ai.step(cop, quarry, stars, 0, 1 / 60, graph, []);
        stepCurbsideCar(cop, ctrl, 1 / 60);
        closest = Math.min(closest, quarry.z - cop.z - rear - cop.body!.reach);
      }
      expect(closest).toBeGreaterThan(0.5);
      expect(closest).toBeLessThan(6);
    });
    it('releases the bumper after a high-heat ram', () => {
      const cop = createPhysicsCar('police', 0, -rear - 2.36, 0);
      const ai = new CurbsidePursuitAI();
      cop.vz = 10;
      const quarry = { ...q, inCar: true, seen: true, vz: 10 };
      expect(carsTouching(q, cop)).toBe(true);
      const ctrl = ai.step(cop, quarry, 4, 0, 1 / 60, graph, []);
      expect(ai.ramCooldown).toBeGreaterThan(2);
      expect(ctrl.throttle).toBeLessThanOrEqual(0);
      expect(ai.step(cop, quarry, 4, 0, 1 / 60, graph, []).throttle).toBeLessThanOrEqual(0);
    });
  },
);
