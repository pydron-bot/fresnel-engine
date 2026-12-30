import { centimeters, west, north, step } from './exit195.json';
import type { exitLand } from './land';

// Local registration of the route's metre grid to the 3DEP tile near the ramp.
// Fitted to the route's existing heights along km 150–162. Not a global projection.
export function elevation(east: number, northing: number) {
  const scale = 1.00021183,
    skew = -0.00103427968;
  const lon = -91.61180753718128 + (scale * east - skew * northing) / 87834;
  const lat = 38.00833701403873 + (scale * northing + skew * east) / 111000;
  const x = (lon - west) / step - 0.5,
    z = (north - lat) / step - 0.5;
  const i = Math.floor(x),
    j = Math.floor(z);
  if (!(i >= 0 && j >= 0 && i + 1 < centimeters[0].length && j + 1 < centimeters.length))
    throw new RangeError('Outside Exit 195 survey');
  const row = (r: number[]) => r[i] + (r[i + 1] - r[i]) * (x - i);
  const a = row(centimeters[j]);
  return (a + (row(centimeters[j + 1]) - a) * (z - j)) / 100;
}

/** Metres along and away from the road. +x is eastbound, +z is into town. */
export function survey(land: ReturnType<typeof exitLand>) {
  const { position, right } = land.road(0);
  const c = -right[2],
    s = -right[0];
  function local(p: readonly number[]) {
    const e = p[0] - position[0],
      n = position[2] - p[2];
    return { x: c * e + s * n, z: c * n - s * e, y: p[1] };
  }
  return {
    local,
    height: (x: number, z: number) => elevation(c * x - s * z, s * x + c * z),
    entry: { ...land.ground.entry },
  };
}
