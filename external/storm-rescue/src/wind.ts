/** Out of the south-west all night: the direction it blows toward, degrees from +x to +z. */
export const WIND_ANGLE = -38;
const a = (WIND_ANGLE * Math.PI) / 180;
export const WIND = { x: Math.cos(a), z: Math.sin(a) };

/** Speed at which each squall front travels along {@link WIND}, m/s. */
export const GUST_SPEED = 8;
/** Half-width of each Gaussian squall pulse, s (shape adapted from `examples/storm-trials/squall.ts`). */
export const GUST_WIDTH = 1.6;
/** Quiet lead-in before the first squall reaches the origin, s. */
export const GUST_LEAD = 12;
/** Non-metronomic intervals between consecutive fronts, s (each strictly within 20..40 s). */
export const GUST_PERIODS: readonly number[] = [26, 33, 23, 37, 29, 35, 21, 31];
const GUST_CYCLE = GUST_PERIODS.reduce((s, d) => s + d, 0);
const GUST_PEAKS: readonly number[] = (() => {
  const out: number[] = [];
  let t = GUST_LEAD;
  for (const gap of GUST_PERIODS) {
    out.push(t);
    t += gap;
  }
  return out;
})();

/**
 * Pure deterministic squall front strength `[0..1]` at `(time, x, z)` (enabled behind `?squall=1`).
 * Travels at `8 m/s` along {@link WIND}, stays quiet (`0`) before each front, spaces fronts every `20..40 s`,
 * and gates smoothly above `sea > 0.4` (defaults to `sea = 1` when called with 3 args).
 */
export function gust(time: number, x: number, z: number, sea = 1): number {
  if (sea <= 0.4) return 0;
  const t = Math.max(0, Math.min(1, (sea - 0.4) / 0.25));
  const gate = t * t * (3 - 2 * t);
  const s = time - (x * WIND.x + z * WIND.z) / GUST_SPEED;
  const wrapped = ((s % GUST_CYCLE) + GUST_CYCLE) % GUST_CYCLE;
  let peak = 0;
  for (let i = 0; i < GUST_PEAKS.length; i++) {
    let dt = wrapped - GUST_PEAKS[i];
    if (dt > GUST_CYCLE * 0.5) dt -= GUST_CYCLE;
    else if (dt < -GUST_CYCLE * 0.5) dt += GUST_CYCLE;
    const u = dt / GUST_WIDTH;
    const v = Math.exp(-u * u * 2.6);
    if (v > peak) peak = v;
  }
  // Keep the quiet phase before and after each front cleanly at zero.
  if (peak < 1e-3) return 0;
  return peak * gate;
}
