import { expect, test } from 'vitest';
import { roadConditions, slipForces } from '../src/experimental/roadConditions';
import { stepWeather } from '../src/experimental/timeline';
import { createVehicleState, stepVehicle, SEDAN } from '../src/physics/arcadeVehicle';
import { rainSun } from '../src/world/weatherCycle';

test('wheel patch braking, symmetry, air and mixed wet grip', () => {
  expect(slipForces(0, 0, 0, 3000, 1).map(Math.abs)).toEqual([0, 0]);
  expect(slipForces(-10, 0, 0, 3000, 1)[0]).toBe(3000);
  expect(slipForces(10, 0, 0, 3000, 0.5)[0]).toBe(-1500);
  expect(slipForces(10, 1, 8, 0, 1)).toEqual([0, 0]);
  const [x, y] = slipForces(10, 1, 8, 3000, 1);
  expect(slipForces(10, -1, 8, 3000, 1)).toEqual([x, -y]);
  expect(Math.hypot(x, y)).toBeCloseTo(3000);
});

function replay(hz: number, wetGrip?: number) {
  const s = createVehicleState(0, 0, 0);
  let weather = { seed: 1234, tick: 0, rain: 1, wetness: 1 };
  const trace = [];
  for (let frame = 1; frame <= hz * 8; frame++) {
    while (weather.tick < Math.floor((frame * 60) / hz)) {
      weather = stepWeather(weather);
      const { ground, sun } = roadConditions(weather, wetGrip);
      const t = weather.tick;
      stepVehicle(
        s,
        { throttle: t > 420 ? -1 : 1, steer: t <= 120 ? 0 : t <= 240 ? 0.6 : Math.sin(t / 20), handbrake: false },
        SEDAN,
        1 / 60,
        undefined,
        wetGrip === undefined ? undefined : ground,
      );
      if (t % 60 === 0) trace.push([s.x, s.z, s.heading, Math.hypot(s.vx, s.vz), sun]);
    }
  }
  return trace;
}
test('fixed tick sedan acceleration, steady turn, slalom and brake with opt-in weather', () => {
  const dry = replay(60),
    wet = replay(60, 0.55);
  expect(replay(60, 1)).toEqual(dry);
  expect(wet).not.toEqual(dry);
  for (const hz of [30, 120]) expect(replay(hz, 0.55)).toEqual(wet);
  expect(dry[1][3]).toBeGreaterThan(dry[0][3]);
  expect(dry[7][3]).toBeLessThan(dry[6][3]);
  console.log({ stock: dry.at(-1), wet: wet.at(-1) });
});
test('lighting follows rain while residual water reduces only opted-in grip', () => {
  const state = { tick: 20, seed: 1, rain: 0.3, wetness: 0.75 };
  expect(roadConditions(state)).toMatchObject({ sun: rainSun(0.3), ground: { grip: 1, top: 1 } });
  expect(roadConditions(state, 0.6).ground.grip).toBeCloseTo(0.7);
  expect(() => roadConditions(state, -1)).toThrow();
});
