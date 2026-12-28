/** A made-up road of 320 km: doubles, a station every 10 m. Curves down to about 1.6 km radius, grades to about 3 %. */
export const ROAD_LENGTH = 320_000;
export const STEP = 10;
export const N = ROAD_LENGTH / STEP + 1;
export interface Road { x: Float64Array; y: Float64Array; z: Float64Array; h: Float64Array }
const curvature = (s: number) => (0.6 / 9000) * Math.cos(s / 9000) + (0.35 / 2300) * Math.cos(s / 2300 + 1) + (0.2 / 500) * Math.cos(s / 500) * (Math.sin(s / 21000) > 0 ? 1 : 0.3);
export const elevation = (s: number) => 200 + 40 * Math.sin(s / 3100) + 12 * Math.sin(s / 700);
export const grade = (s: number) => (40 / 3100) * Math.cos(s / 3100) + (12 / 700) * Math.cos(s / 700);
export function makeRoad(): Road {
  const x = new Float64Array(N), y = new Float64Array(N), z = new Float64Array(N), h = new Float64Array(N);
  let a = 0.4;
  for (let i = 0; i < N; i++) {
    const s = i * STEP;
    if (i) { a += curvature(s - STEP / 2) * STEP; const m = (h[i - 1] + a) / 2; x[i] = x[i - 1] + Math.sin(m) * STEP; z[i] = z[i - 1] + Math.cos(m) * STEP; }
    h[i] = a; y[i] = elevation(s);
  }
  return { x, y, z, h };
}
/** Pose at s, written into out: x, y, z, heading. */
export function pose(r: Road, s: number, out: Float64Array): void {
  const f = Math.max(0, Math.min(N - 1.0001, s / STEP)), i = Math.floor(f), t = f - i, j = i + 1;
  out[0] = r.x[i] + (r.x[j] - r.x[i]) * t; out[1] = r.y[i] + (r.y[j] - r.y[i]) * t;
  out[2] = r.z[i] + (r.z[j] - r.z[i]) * t; out[3] = r.h[i] + (r.h[j] - r.h[i]) * t;
}
