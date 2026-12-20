import { Vector3 } from 'three';

/** An authored moon track over the northern horizon. Hours wrap through midnight.
 * Lighting and reflection users share the same unit vector in world space. */
export function moonDirection(hour: number, out = new Vector3()) {
  if (!Number.isFinite(hour)) throw RangeError('Invalid moon hour');
  const angle = ((hour % 24) * Math.PI) / 12;
  const elevation = 0.38 * Math.cos(angle) - 0.045;
  const azimuth = angle + Math.PI / 6;
  return out.set(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  );
}
