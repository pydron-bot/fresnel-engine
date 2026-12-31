import { expect, it } from 'vitest';
import { Street } from '../examples/features/street-minds/street';

function run(s: Street, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) s.tick(1 / 60);
}
it('a horn reaches nearby listeners first and does not turn everyone at once', () => {
  const s = new Street();
  s.honk();
  run(s, 0.55);
  const reacting = () => s.people.filter((w) => w.signal.includes('horn'));
  expect(reacting().length).toBeGreaterThan(0);
  expect(reacting().length).toBeLessThan(10);
  run(s, 2);
  expect(reacting()).toHaveLength(24);
});
it('a real bump provokes the walker and space allows the argument to cool', () => {
  const s = new Street();
  s.bump();
  run(s, 1);
  const w = s.people.find((w) => w.anger.level > 0)!;
  expect(w.signal).toContain('bump');
  s.walk(10, -4);
  run(s, 12);
  expect(w.anger.level).toBe(0);
});
it('staggered shelter and scheduled spots have one owner each', () => {
  const s = new Street();
  s.setRain(true);
  run(s, 2);
  expect(s.people.filter((w) => w.rain)).toHaveLength(8);
  run(s, 12);
  expect(s.people.every((w) => w.rain)).toBe(true);
  const busy = s.places.points.filter((p) => p.occupantId >= 0);
  expect(busy.length).toBeGreaterThan(0);
  expect(busy.every((p) => p.allowInRain)).toBe(true);
  expect(new Set(busy.map((p) => p.occupantId)).size).toBe(busy.length);
  s.hour = 5;
  run(s, 1);
  expect(s.places.points.every((p) => p.occupantId < 0)).toBe(true);
});
it('impact waits for the crate and the driver can leave or surrender the seat', () => {
  const s = new Street();
  s.fall();
  run(s, 0.7);
  expect(s.wave).toBeNull();
  run(s, 3);
  expect(s.people.some((w) => w.signal.includes('crate'))).toBe(true);
  s.park();
  run(s, 4);
  expect(s.car.state).toBe('parked');
  s.door();
  expect(s.car.state === 'leaving' || s.driverVisible).toBe(true);
  for (let i = 0; i < 24; i++) {
    if (i % 4 === 0) s.fall();
    s.honk();
    run(s, 3);
    expect(s.people.every((w) => Math.abs(w.x) < 50 && Math.abs(w.z) < 5)).toBe(true);
  }
});
it('switches off the decision loop without stopping the visitor or queuing new alarms', () => {
  const s = new Street();
  s.thinking = false;
  const positions = () => s.people.map((w) => [w.x, w.z]);
  const start = positions(),
    x = s.player.x;
  s.walk(x + 1, s.player.z);
  s.honk();
  run(s, 1);
  expect(s.player.x).not.toBe(x);
  expect(positions()).toEqual(start);
  s.thinking = true;
  run(s, 2);
  expect(s.people.some((w) => w.signal.includes('horn'))).toBe(false);
  expect(positions()).not.toEqual(start);
});
