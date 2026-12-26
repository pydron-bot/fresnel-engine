/**
 * Something heard from a whole side: a coast, a river, a road full of cars. It holds how loud it is, which way, and
 * whether it comes from one side or from all round. `SoundKit.wide` plays it with two voices, however many points it is made of.
 */
import type { Ear, SoundWalls } from './soundSpace';

/** What a straight coast at your feet leaves of the summed directions: the mean of a half circle. */
const HALF_ROUND = 0.64;
/** What comes through where a wall stands between. */
const THROUGH = 0.45;

export class WideSound {
  /** How loud, 0 … 1 for `look`; a list may go past 1. */
  level = 0;
  /** 0 from all round … 1 from one side. */
  side = 0;
  /** That side, a unit vector. */
  dirX = 0;
  dirZ = 1;
  private readonly held: Float32Array;
  private readonly hidden: Uint8Array;
  private readonly sin: Float32Array;
  private readonly cos: Float32Array;
  private next = 0;
  private asked = 0;
  private sum = 0;
  private sumX = 0;
  private sumZ = 0;

  /** For `look`: points at these distances, m, in turn round `spokes` directions, each counting its weight. Neither is needed for a list. */
  constructor(private readonly ranges: readonly number[] = [], private readonly weights: readonly number[] = [], private readonly spokes = 24) {
    this.held = new Float32Array(spokes);
    this.hidden = new Uint8Array(spokes);
    this.sin = Float32Array.from({ length: spokes }, (_, k) => Math.sin((k / spokes) * Math.PI * 2));
    this.cos = Float32Array.from({ length: spokes }, (_, k) => Math.cos((k / spokes) * Math.PI * 2));
  }

  /**
   * Look at the next `n` points round the ear: `at` is how much of it is there, 0 … 1. One point that has some is also
   * tested against `walls`, so the sea comes through the gaps between houses.
   */
  look(ear: Ear, at: (x: number, z: number) => number, walls: SoundWalls | null, n = 4): void {
    const { ranges, weights, spokes, held, hidden, sin, cos } = this;
    if (ranges.length === 0) return;
    for (let i = 0; i < n; i++) {
      const k = this.next, r = ranges[k % ranges.length];
      held[k] = at(ear.x + sin[k] * r, ear.z + cos[k] * r) * weights[k % ranges.length];
      this.next = (k + 1) % spokes;
    }
    for (let i = 0; walls && i < spokes; i++) {
      const k = (this.asked = (this.asked + 1) % spokes), r = ranges[k % ranges.length];
      if (held[k] === 0) continue;
      hidden[k] = walls.blocked(ear.x, ear.y, ear.z, ear.x + sin[k] * r, ear.y, ear.z + cos[k] * r) ? 1 : 0;
      break;
    }
    this.begin();
    for (let k = 0; k < spokes; k++) {
      const w = held[k] * (walls && hidden[k] ? THROUGH : 1);
      this.sum += w;
      this.sumX += sin[k] * w;
      this.sumZ += cos[k] * w;
    }
    this.settle();
    this.level = Math.min(1, this.sum);
  }

  /** A list in place of a field: `begin`, `add` each source with its own loudness at the ear, `end`. */
  begin(): void {
    this.sum = this.sumX = this.sumZ = 0;
  }

  add(ear: Ear, x: number, z: number, weight: number): void {
    const dx = x - ear.x, dz = z - ear.z, d = Math.sqrt(dx * dx + dz * dz) || 1, power = weight * weight;
    this.sum += power;
    this.sumX += (dx / d) * power;
    this.sumZ += (dz / d) * power;
  }

  /** Separate sources add up in power; or say yourself how loud it all is. */
  end(level = Math.sqrt(this.sum)): void {
    this.settle();
    this.level = level;
  }

  private settle(): void {
    const long = Math.sqrt(this.sumX * this.sumX + this.sumZ * this.sumZ);
    this.side = this.sum > 0 ? Math.min(1, long / this.sum / HALF_ROUND) : 0;
    if (long < 1e-6) return;
    this.dirX = this.sumX / long;
    this.dirZ = this.sumZ / long;
  }
}
