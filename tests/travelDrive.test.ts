import { afterEach, expect, it, vi } from 'vitest';
import { driveTo } from '../scripts/travel-drive.mjs';

// Two parallel exits, with a collision that can knock the player onto the wrong one.
// Run the very same function the probe serializes into the game window.
function start() {
  const road = (to: string, x: number) => ({ to, width: 12, xs: [x, x], zs: [-100, 400], ds: [-100, 400] });
  const player = { x: 0, z: 0, vx: 3, vz: 4, heading: 0 };
  const demo = {
    playerPhys: player,
    car: { position: { x: 0, z: 0 }, yaw: 0 },
    carHealth: 63,
    onFoot: false,
    traffic: { agents: [] },
    crossing: { phase: 'roam', roads: [road('sterling', 41), road('lowkey', 0)] },
    teleport(x: number, z: number, heading: number) {
      Object.assign(player, { x, z, heading });
    },
  };
  const log = { drive: (_t: number) => {} };
  const page = { map: 'city' };
  vi.stubGlobal('window', { curbsideDemo: demo, curbsidePage: page, __travel: log });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(driveTo({ to: 'lowkey', from: 200, mend: false })).toBe(true);
  log.drive(1);
  expect(warn).not.toHaveBeenCalled();
  return { demo, page, log, player, warn, road };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('holds the chosen exit and speed after a collision, without skipping ahead to the cut', () => {
  const { demo, player, log, warn } = start();
  player.z = 162;
  log.drive(2);
  Object.assign(player, { x: 41, z: -5, vx: 12, vz: 5 });
  log.drive(3);
  expect(player).toMatchObject({ x: 3.2, z: 162, vz: -13 });
  expect(demo.car.position).toEqual({ x: player.x, z: player.z });
  expect(demo.carHealth).toBe(63);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('city to lowkey: 41.0 m off centre'));
  log.drive(4);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('rejoins near the kerb without supplying speed to a stalled car', () => {
  const { log, player, warn } = start();
  Object.assign(player, { x: 9, z: 132, vx: 0, vz: 0 });
  log.drive(2);
  expect(player).toMatchObject({ x: 3.2, z: 132 });
  expect(Math.hypot(player.vx, player.vz)).toBe(0);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('does not repair a lost car, a bad landing, an unexpected town or a crossing in progress', () => {
  const { demo, page, player, log, warn, road } = start();
  player.x = 42;
  demo.onFoot = true;
  log.drive(2);
  expect(player.x).toBe(42);
  demo.onFoot = false;
  demo.crossing.phase = 'leaving';
  log.drive(3);
  expect(player.x).toBe(42);
  demo.crossing = { phase: 'roam', roads: [road('city', 0), road('northpass', 42)] };
  page.map = 'lowkey';
  log.drive(4);
  expect(player.x).toBe(42);
  player.x = 5;
  page.map = 'sterling';
  log.drive(5);
  expect(player.x).toBe(5);
  page.map = 'lowkey';
  log.drive(6);
  expect(player.x).toBe(-3.2);
  expect(player.vz).toBe(5);
  expect(warn).not.toHaveBeenCalled();
});
