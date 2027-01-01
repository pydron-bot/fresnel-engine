import type { PlacedDecalSpec } from '../../src/experimental/decals';
import { stacks } from './sterling';

type Point = { x: number; z: number; heading?: number };
export interface HarborSites {
  props?: readonly (Point & { kind: string })[];
  parking?: readonly Point[];
}

// Fixed Sterling coordinates in metres. No sampling of traffic, glass or procedurally selected shop fronts.
export function harborWear(sites: HarborSites) {
  const marks: PlacedDecalSpec[] = [];
  let seed = 519;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const ground: PlacedDecalSpec['normal'] = [0, 1, 0];
  function stamp(
    kind: string,
    x: number,
    z: number,
    w: number,
    h: number,
    angle: number,
    opacity: number,
    y = 0.072,
    normal: PlacedDecalSpec['normal'] = ground,
    wear = 0.08,
    layer = 1,
  ) {
    marks.push({
      id: 'ps_' + marks.length,
      kind,
      position: [x, y, z],
      normal,
      angle,
      size: [w, h, 0.05],
      opacity,
      wear,
      layer,
      seed: marks.length + 519,
      fadeStart: 34,
      fadeEnd: 65,
    });
  }
  for (const bank of [-1, 1]) {
    const mid = bank * 95;
    // The two 7 m lanes flank the centre stripe. Leave the last 17 m of each
    // approach clear for the pedestrian crossing and turn markings.
    for (const [i, centre] of [-235, -180, -92, -33, 46, 106, 189, 253].entries()) {
      const x = centre + (bank > 0 ? 12 * rand() - 6 : 0);
      const side = i % 2 ? -bank : bank;
      const lane = mid + side * 3.2;
      stamp(
        'road_patch',
        x,
        lane,
        4.3 + rand() * 2,
        2.6 + rand() * 1.1,
        rand() * 0.1 - 0.05,
        0.86,
        0.072,
        ground,
        0.21,
        0,
      );
      stamp('asphalt_crack', x + 2.2, mid + side * 4.8, 3.8, 2.3, -0.4 + rand() * 0.6, 0.98);
      stamp('asphalt_crack', x - 5 - rand() * 4, mid + side * 5.45, 5 + rand(), 1.7, 0.15, 0.91);
      stamp('oil_spots', x + 6, mid - side * 3.5, 2.7 + rand(), 3.4, rand() * 3, 0.97);
      if (i % 3 !== 1) {
        // Two lengths feather together across the repair. The tracks start
        // and finish well beyond the tar, on the old road.
        const drift = rand() * 0.06 - 0.03;
        for (const offset of [-3.52, 3.52])
          stamp('tire_scuff', x + offset, lane - offset * drift, 9.85, 3.15, drift, 0.79);
      }
    }
    for (const junction of [-300, -140, 0, 140, 300]) {
      for (const side of [-1, 1]) {
        if (Math.abs(junction + side * 21) > 290) continue;
        stamp('tire_scuff', junction + side * 22, mid + side * 3.3, 9.45, 3.2, -0.055 + rand() * 0.11, 0.96);
        stamp('asphalt_crack', junction + side * 18.5, mid - side * 4.9, 2.7 + rand(), 2.4, 0.18 - rand() * 0.4, 0.94);
      }
    }
    // Bolts in the raised concrete cap (quayFinish.ts). Leave the eight piers clear.
    for (const [a, b] of [
      [-282, -158],
      [-121, 121],
      [158, 282],
    ]) {
      for (let x = a + 4; x < b - 2; x += 9) {
        if ([-270, -225, 237, 274].some((p) => Math.abs(p - x) < 3.2) || rand() < 0.46) continue;
        stamp(
          'bolt_rust',
          x + (rand() < 0.5 ? -0.38 : 0.38),
          50.23 * bank,
          0.89,
          1.1,
          bank < 0 ? Math.PI : 0,
          0.98,
          0.08,
        );
        stamp('salt_bloom', x + 1.2, 50.34 * bank, 2.3, 1, 0, 0.56, 0.08);
      }
    }
  }

  // Ground-floor steel panels. Keep paste-ups between the end locking bars
  // (z ±0.83), clear of side ribs and clear of the lower sill at y=0.29.
  for (const [i, { x, z }] of stacks.entries()) {
    const bank = Math.sign(z);
    const side = i % 2 ? 1 : -1;
    const wall: PlacedDecalSpec['normal'] = [side, 0, 0];
    const end = x + side * 6;
    stamp('bolt_rust', x + side * 5.62, z - bank * 1.275, 1.25, 2.65, 0, 0.96, 1.5, [0, 0, -bank]);
    stamp('window_runoff', end, z, 1.9, 2.5, 0, 0.86, 1.48, wall);
    if (i % 3 !== 1)
      stamp(
        i % 3 ? 'peak_poster' : 'fish_poster',
        end,
        z + 0.07,
        1.32,
        1.57,
        rand() * 0.13 - 0.065,
        0.99,
        1.58,
        wall,
        0.09,
        3,
      );
    // The damp fringe follows the lower sill into the left jamb.
    stamp('moss', end, z + side * 0.18, 1.49, 0.88 + rand() * 0.08, 0, 0.92, 0.66, wall, 0.06, 2);
    stamp('oil_spots', x + side * 3.5, z - bank * 4.1, 3.4 + rand(), 3.9, rand() * 6, 0.98, 0.07);
    // A reversing lorry comes off the apron towards the loading stripe.
    const skew = bank * (rand() * 0.1 - 0.05);
    for (const run of [6, 12.3])
      stamp(
        'tire_scuff',
        x + side * 2.6 + run * skew,
        z - bank * run,
        9.2,
        3.9,
        bank * (Math.PI / 2 - skew),
        0.84,
        0.07,
      );
    stamp('hatching', x - side * 4.5, z - bank * 3.5, 3.2 + rand(), 1.9, 0, 0.8, 0.07, ground, 0.49);
  }
  // The shipped harbor has parking but no gas_pump props. Support pumps in the same map data.
  for (const { x, z, kind, heading = 0 } of sites.props ?? [])
    if (kind === 'gas_pump')
      stamp('oil_spots', x + 1.6 * Math.cos(heading), z - 1.6 * Math.sin(heading), 2.2, 2.7, heading, 0.96, 0.07);
  for (const { x, z } of sites.parking ?? [])
    if (Math.abs(Math.abs(z) - 95) === 8) {
      stamp('oil_spots', x + rand() - 0.5, z, 2.7, 1.62, rand() * 0.2 - 0.1, 0.95, 0.066);
      // The parking pockets face east. Come across from the outer lane,
      // then straighten under the parked car. Keep clear of the footway.
      const bank = Math.sign(z);
      stamp('tire_scuff', x - 5.5, z - bank * 2.05, 8.8, 2.88, -bank * 0.4, 0.78, 0.066);
      stamp('tire_scuff', x - 0.45, z - bank * 0.29, 5.4, 2.88, -bank * 0.087, 0.64, 0.066);
    }
  return marks;
}
