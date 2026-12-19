import { rainFill, rainShadow, rainSun } from '../world/weatherCycle';
import { limitGrip } from './motion';
import type { WeatherState } from './timeline';

/** Lighting and optional arcade ground adapter sampled at the same fixed tick. */
export function roadConditions({ rain, wetness, tick }: WeatherState, wetGrip = 1) {
  if (![rain, wetness, wetGrip].every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
    throw RangeError('Invalid road conditions');
  return {
    tick,
    sun: rainSun(rain),
    fill: rainFill(rain),
    shadow: rainShadow(rain),
    ground: { grip: 1 - (1 - wetGrip) * wetness, top: 1 },
  };
}

/** Contact patch velocities in m/s in the wheel frame. Positive tread speed drives forward. */
export function slipForces(forward: number, lateral: number, tread: number, normal: number, mu: number) {
  if (![forward, lateral, tread, normal, mu].every(Number.isFinite)) throw RangeError('Invalid contact');
  const speed = Math.max(1, Math.abs(forward), Math.abs(tread));
  const slip = (tread - forward) / speed;
  const angle = Math.atan2(lateral, Math.max(1, Math.abs(forward)));
  return limitGrip(normal * 8 * slip, -normal * 6 * angle, normal, mu);
}
