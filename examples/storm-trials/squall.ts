import { WIND } from '../../external/storm-rescue/src/wind';
export { WIND };
export const survivor = { x: -16, z: 282 };
export const duration = 10;
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function route(t: number) {
  const u = clamp(t / duration);
  return { x: -22 + u * 6, z: 231 + 41 * u, y: 2.62 };
}
// A front moving at 8 m/s. Signed distances are relative to the western light.
export function arrival(x: number, z: number) {
  return 3 + ((x + 30) * WIND.x + (z - 262) * WIND.z) / 8;
}
export function gust(t: number, x: number, z: number) {
  const u = (t - arrival(x, z)) / 1.34;
  return Math.exp(-u * u * 2.6);
}
// Light a short part of the cone. Leave the line of sight to the jacket clear.
// Inputs are metres along the optical axis and squared radial distance.
export function scatter(along: number, radial2: number, range: number) {
  if (along < 1 || along >= range) return 0;
  const angular = radial2 / (along * along);
  // A smooth shoulder on either side of the lobe. Avoid a band of
  // constant brightness at a single screen radius.
  const inner = clamp((angular - 0.0004) / 0.0096);
  const edge = clamp((0.04 - angular) / 0.03);
  return inner * (2 - inner) * edge * edge * clamp((range - along) / 4) * clamp((along - 1) / 4);
}

// Distance from the lamp limits the energy in each droplet. At long
// throws the column of lit mist is longer, so reduce its contrast too.
export function attenuation(along: number, range: number) {
  return 1 / ((1 + (along / 13) ** 2) * (1 + (range / 24) ** 2));
}
