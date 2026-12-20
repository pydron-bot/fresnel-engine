import { SeededRandom } from '../../core/random';

/** Position and lengths are relative to the mature central cloud's cube edge. Y points up. */
export interface StormCellState {
  /** Centre at full growth. The renderer anchors the base as the updraft grows. */
  x: number;
  y: number;
  z: number;
  size: number;
  /** Fraction of the current life cycle. */
  phase: number;
  /** Neighbouring gust-front lift and moisture draw, each in [0, 1]. */
  lift: number;
  depletion: number;
  /** Relative cloud development, precipitation and intracloud illumination in [0, 1]. */
  growth: number;
  rain: number;
  flash: number;
  /** Wind-displaced centre and outer radius of the rain shaft at ground level. */
  rainX: number;
  rainZ: number;
  rainRadius: number;
}

function ramp(lo: number, hi: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/**
 * A looping three-cell convective front. Each cell draws moisture from the same
 * neighbourhood. Rain-cooled air spreading from a mature cell lifts the next
 * updraft when the gust front reaches it. The advancing boundary is modelled
 * from the source's condensation history, before neighbour corrections. This
 * keeps cell order immaterial and makes seeking as cheap as a normal frame.
 */
export class StormModel {
  static readonly period = 90;
  private readonly cells: StormCellState[] = [];
  private readonly offsets: number[] = [];
  private readonly distances: number[] = [];
  private readonly strikes: number[][] = [];

  constructor(seed: number) {
    const random = new SeededRandom(seed);
    for (let i = 0; i < 3; i++) {
      const side = i === 0 ? 0 : i === 1 ? -1 : 1;
      const size = side === 0 ? 1 : 0.66;
      this.cells.push({
        x: 0,
        y: -0.09 * Math.abs(side),
        z: 0,
        size,
        phase: 0,
        lift: 0,
        depletion: 0,
        growth: 0,
        rain: 0,
        rainX: 0,
        rainZ: 0,
        rainRadius: 0,
        flash: 0,
      });
      this.offsets.push(0.45 - side / 3 + random.range(-0.012, 0.012));
      this.distances.push(side * random.range(0.42, 0.48));
      // Seconds after birth. A single smooth pulse per discharge avoids a
      // strobe. Stagger the cells so there is a quiet interval between strikes.
      this.strikes.push([36, 43.5, 51, 58.5].map((t) => t + random.range(-1.2, 1.2)));
    }
    this.sample(0);
  }

  /** Seconds can be scrubbed in either direction. Returned cells are reused on the next call. */
  sample(seconds: number, humidity = 0.8, wind = 1): readonly StormCellState[] {
    const time = Number.isFinite(seconds) ? (seconds % StormModel.period) / StormModel.period : 0;
    const speed = Number.isFinite(wind) ? Math.min(3, Math.max(0, wind)) : 0;
    const moisture = ramp(0, 0.9, Number.isFinite(humidity) ? humidity : 0);
    const condensate = ramp(0.3, 0.92, Number.isFinite(humidity) ? humidity : 0);

    // Renew each cell upwind during its dormant phase. Position is periodic
    // even while the cloud is invisible, so nearby moisture draw stays smooth.
    for (let i = 0; i < this.cells.length; i++) {
      const cell = this.cells[i];
      const age = time + this.offsets[i];
      cell.phase = age - Math.floor(age);
      const drift = -Math.sin(cell.phase * Math.PI * 2) * speed;
      cell.x = this.distances[i] + drift * 0.043;
      cell.z = this.distances[i] * 0.275 + drift * 0.014;
      cell.rainX = cell.x + speed * 0.047;
      cell.rainZ = cell.z + speed * 0.016;
    }

    for (let i = 0; i < this.cells.length; i++) {
      const cell = this.cells[i];
      const p = cell.phase;
      let lift = 0,
        depletion = 0;
      for (let j = 0; j < this.cells.length; j++) {
        if (i === j) continue;
        const source = this.cells[j];
        const age = source.phase;
        // Competing towers draw from the shared moisture as they grow.
        const spacing = Math.hypot(cell.x - source.x, cell.z - source.z);
        const demand = ramp(0.04, 0.33, age) * (1 - ramp(0.48, 0.76, age));
        depletion += demand * source.size * (1 - ramp(0.22, 0.83, spacing));
        // A spreading ring reaches near neighbours sooner than distant ones.
        const distance = Math.hypot(cell.x - source.rainX, cell.z - source.rainZ);
        const radius = (age - 0.32) * 1.52;
        const front = 1 - ramp(0.035, 0.24, Math.abs(distance - radius));
        lift += front * source.size * ramp(0.32, 0.49, age) * (1 - ramp(0.76, 0.95, age));
      }

      cell.lift = Math.min(1, lift * condensate);
      cell.depletion = Math.min(1, depletion * moisture);
      const build = ramp(0.015, 0.4, p);
      const decay = 1 - ramp(0.58, 0.96, p);
      const boost = cell.lift * 0.32 * ramp(0.02, 0.2, p) * (1 - build);
      cell.growth = moisture * (build + boost) * decay * (1 - 0.17 * cell.depletion);

      // Rain lags growth and can continue as the tower collapses.
      const rain = ramp(0.3, 0.49, p) * (1 - ramp(0.65, 0.92, p));
      cell.rain = rain * condensate * ramp(0.06, 0.85, cell.growth);
      cell.rainRadius = cell.size * (0.13 + 0.15 * cell.rain);
      cell.flash = 0;
      for (const strike of this.strikes[i]) {
        const elapsed = p * StormModel.period - strike;
        if (elapsed >= 0 && elapsed < 0.76) {
          cell.flash = cell.rain * ramp(0, 0.09, elapsed) * (1 - ramp(0.09, 0.76, elapsed));
        }
      }
    }
    return this.cells;
  }

  /** Ground precipitation under the most recently sampled front, including overlapping shafts. */
  rainAt(x: number, z: number): number {
    let dry = 1;
    for (const cell of this.cells) {
      const radius = Math.hypot(x - cell.rainX, z - cell.rainZ) / cell.rainRadius;
      dry *= 1 - cell.rain * (1 - ramp(0.15, 1, radius));
    }
    return 1 - dry;
  }
}
