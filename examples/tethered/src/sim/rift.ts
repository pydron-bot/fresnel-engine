// Rift Crossing. Three 100 m approaches to an orbital cargo sluice.
// A gate on either side of each uplink. The permanent flanks stay open to infantry.
import { mb, mx, stairs, type GameMap, type MapBox, type PickupDef } from './map.ts';
import { box, type V3 } from './math.ts';
import type { VehiclePad } from './vehicles.ts';

export function riftCrossing(): GameMap {
  const boxes: MapBox[] = [mb('floor', -1, box(-110, -1, -68, 110, 0, 68))];
  const pickups: PickupDef[] = [];
  const vehicles: VehiclePad[] = [];
  const lamps: V3[] = [];
  const shutters: NonNullable<GameMap['shutters']> = [];
  const both = (...parts: MapBox[]) => {
    for (const part of parts) boxes.push(part, mx(part));
  };
  both(
    mb('wall', -1, box(110, 0, -69, 111, 15, 69)),
    // Motor pool: two canopies above the dispersed spawn points, with a clear exit.
    mb('roof', 1, box(89, 6, -29, 110, 7, 29)),
    mb('crate', 1, box(99, 0, -3, 106, 3, 3)),
    mb('crate', 1, box(81, 0, 10, 86, 3, 16)),
    mb('crate', 1, box(81, 0, -16, 86, 3, -10)),
  );
  for (const sign of [-1, 1]) {
    const yaw = (sign * Math.PI) / 2;
    for (const [kind, z] of [
      ['hammer', 0],
      ['bike', 21],
      ['apc', -21],
    ] as const)
      vehicles.push({ kind, team: sign > 0 ? 1 : 0, pos: { x: sign * 86, y: 0, z }, yaw });
    for (const z of [0, -44, 44]) {
      const x = 24 * sign;
      shutters.push({ box: box(x - 0.4, 0, z - 5, x + 0.4, 4.5, z + 5) });
      lamps.push({ x, y: 4.4, z });
    }
    const z = 68 * sign;
    boxes.push(mb('wall', -1, box(-110, 0, z - 0.5, 110, 13, z + 0.5)));
    // Gantries span each gate. Overhead conduits connect neighbouring towers.
    const half = (z0: number, z1: number) => (sign > 0 ? [z0, z1] : [-z1, -z0]);
    const part = (
      kind: MapBox['kind'],
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      team = -1,
    ) => {
      const [a, b] = half(z, z + d);
      both(mb(kind, team, box(x, y, a, x + w, y + h, b)));
    };
    for (const x of [90, 107]) part('pillar', x, 0, 27, 2, 6, 2, 1);
    part('hauler', 78, 0, 34, 10, 4, 4);
    part('tank', 65, 0, 52, 7, 6, 8);
    part('tower', 59, 0, 9, 6, 6, 9, 1);
    part('cover', 51, 0, 29, 7, 1.15, 2);
    part('crate', 40, 0, 6, 4, 3, 4);
    part('tank', 38, 0, 34, 7, 5, 4);
    part('crate', 34, 0, 52, 6, 3, 4);
    part('pillar', 22, 0, 5, 4, 8, 7);
    part('pillar', 22, 0, 32, 4, 8, 7);
    part('pillar', 22, 0, 49, 4, 8, 7);
    part('door', 22, 4.5, 39, 4, 2, 10);
    part('catwalk', 22, 5, 12, 4, 0.6, 20);
    part('deck', 10, 0, 15, 8, 3, 11);
    part('cover', 8, 0, 8, 4, 1.1, 2);
    part('cover', 6, 0, 33, 4, 1.1, 2);
    part('crate', 7, 0, 52, 4, 3, 4);
    const [a, b] = half(18, 23);
    both(...stairs(-1, 'x', 10, -1, a, b, 5, 0.5, 0.8));
    for (const s of [-1, 1]) {
      pickups.push(
        { kind: 'armour', pos: { x: s * 14, y: 3, z: sign * 20 }, respawn: 30 },
        { kind: 'health', pos: { x: s * 34, y: 0, z: sign * 12 }, respawn: 22 },
        { kind: 'ammo', pos: { x: s * 16, y: 0, z: sign * 50 }, respawn: 20 },
        { kind: sign > 0 ? 'hydra' : 'mortar', pos: { x: s * 69, y: 0, z: sign * 7 }, respawn: 30 },
        { kind: 'mine', pos: { x: s * 47, y: 0, z: sign * 25 }, respawn: 32 },
      );
    }
    pickups.push({ kind: 'rail', pos: { x: 0, y: 0, z: sign * 61 }, respawn: 25 });
  }
  both(mb('door', -1, box(22, 4.5, -5, 26, 6.5, 5)));
  // Cover between sites breaks long lines of fire down the central north-south lane.
  for (const z of [-28, 28]) boxes.push(mb('crate', -1, box(-3, 0, z - 2, 3, 3, z + 2)));
  const spawns = [-1, 1].map((s) =>
    [0, -24, -18, -13, -9, -5, 5, 9, 13, 18, 24].map((z) => ({
      pos: { x: s * (z === 0 ? 90 : 95), y: 0, z },
      yaw: (s * Math.PI) / 2,
    })),
  );
  return {
    id: 'rift',
    name: 'Rift Crossing',
    teamSize: 10,
    scoreLimit: 90,
    killY: -20,
    roamX: 36,
    boxes,
    spawns,
    lamps,
    pads: [],
    pickups,
    vehicles,
    shutters,
    relays: [0, -44, 44].map((z) => ({ x: 0, y: 0, z })),
  };
}
