/** Interstate 44 unrolled for the engine's `HighwayTraffic`: lanes, hills, limits, ramps and slow spots as tables. */
import type { HighwayRamp, HighwayRoad } from '../../../src/ai/highway';
import type { MainWayId, RouteService } from '../contract';

const STEP = 10;
/** A lane shorter than this is a slip lane at a junction: the through traffic does not use it. */
const SHORT = 600;

export interface RoadTableOptions {
  /** Exits whose ramps are built: only there people come and go. */
  readonly exits?: readonly string[];
  readonly seed?: number;
}

/** `x` runs in the direction of travel: from St. Louis on `wb`, from Springfield on `eb`. */
export function roadTable(route: RouteService, way: MainWayId, opts: RoadTableOptions = {}): HighwayRoad {
  const { length } = route;
  const n = Math.floor(length / STEP) + 1;
  const s = (i: number): number => (way === 'wb' ? i * STEP : length - i * STEP);
  const raw = new Uint8Array(n);
  const lanes = new Uint8Array(n);
  const width = new Float32Array(n);
  const grade = new Float32Array(n);
  const limit = new Float32Array(n);
  const height = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const f = route.sample({ way, s: s(i), offset: 0 });
    raw[i] = f.lanes;
    limit[i] = f.speedLimitMps;
    [, height[i]] = f.position;
  }
  lanes.set(raw);
  for (let l = 6; l > 2; l--) {
    for (let i = 0; i < n;) {
      if (lanes[i] < l) { i++; continue; }
      let j = i;
      while (j < n && lanes[j] >= l) j++;
      if ((j - i) * STEP < SHORT) for (let q = i; q < j; q++) lanes[q] = l - 1;
      i = j;
    }
  }
  const at = (a: ArrayLike<number>, i: number): number => a[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let q = -8; q <= 8; q++) sum += at(lanes, i + q);
    width[i] = sum / 17;
    grade[i] = Math.atan((at(height, i + 6) - at(height, i - 6)) / (12 * STEP));
  }
  // How far on each lane goes: lanes are counted from the right, so the left ones end.
  const ends = new Float32Array(n * 7).fill(Infinity);
  for (let l = 0; l < 7; l++) {
    let end = Infinity;
    for (let i = n - 1; i >= 0; i--) {
      end = lanes[i] <= l ? 0 : end + STEP;
      ends[i * 7 + l] = end;
    }
  }
  const ramps: HighwayRamp[] = [];
  for (const id of opts.exits ?? []) {
    const e = route.getExit(id);
    if (!e || e.way !== way) continue;
    for (const r of e.ramps) {
      const q = route.getRamp(r);
      if (q) ramps.push({ x: way === 'wb' ? q.anchorS : length - q.anchorS, length: q.length, kind: q.kind, flare: 34 });
    }
  }
  ramps.sort((a, b) => a.x - b.x);

  // A crawl now and then: about one in thirty miles, a mile or so long, never right at a start of the route.
  const seed = opts.seed ?? 1;
  const slow = new Float32Array(n).fill(Infinity);
  for (let cell = 0; cell * 24_000 < length; cell++) {
    const h = Math.abs(Math.sin(cell * 57.3 + seed * 12.9 + (way === 'wb' ? 3.1 : 8.7)) * 43758.5453) % 1;
    if (h > 0.5) continue;
    const from = Math.floor((cell * 24_000 + 6000 + h * 24_000) / STEP);
    const to = from + 70 + Math.floor(h * 200);
    // It is seen coming: brake lights and signs over the last half mile.
    for (let i = Math.max(0, from - 80); i < Math.min(n, to); i++) slow[i] = 5 + h * 14 + Math.max(0, from - i) * 0.32;
  }

  const cell = (x: number): number => Math.max(0, Math.min(n - 1, Math.floor(x / STEP)));
  const mix = (a: Float32Array, x: number): number => {
    const f = Math.max(0, Math.min(n - 1.001, x / STEP));
    const i = Math.floor(f);
    return a[i] + (a[i + 1] - a[i]) * (f - i);
  };
  return {
    length,
    laneWidth: 3.66,
    ramps,
    lanes: (x) => lanes[cell(x)],
    width: (x) => mix(width, x),
    laneEnd: (x, l) => (l < 0 ? Infinity : ends[cell(x) * 7 + Math.min(6, l)] - (x - cell(x) * STEP)),
    grade: (x) => mix(grade, x),
    limit: (x) => limit[cell(x)],
    slow: (x) => slow[cell(x)],
    // Night: thin out in the country, thicker toward the two cities.
    density: (x) => {
      const west = way === 'wb' ? x : length - x;
      const city = Math.max(0, 1 - west / 60_000) * 9 + Math.max(0, 1 - (length - west) / 25_000) * 3;
      return 11.5 + city + Math.max(0, lanes[cell(x)] - 2) * 2;
    },
  };
}
