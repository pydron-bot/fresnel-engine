/**
 * The sea close by: a handful of plane waves through all of space, cut by the ball's surface wherever one stands, so they
 * need no map and have no seam. Their phases under the camera are worked out in doubles; the shader adds the way from
 * there. What is too fine for a pixel is left out and makes the sun's path wider instead.
 */
import * as THREE from 'three/webgpu';
import { abs, clamp, dot, exp, float, If, max, sin, smoothstep, uniformArray, vec3 } from 'three/tsl';
import { PLANET_RADIUS } from './shape';
import { noiseAt } from './shapeNodes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const WAVES = 15;
/** The first few also move the mesh. */
const SWELL = 5;
/** How far the uneven sea bends the crests of one wave and the next, radians. */
const BEND = [2.6, -3.4, 4.3, -1.7, -5.1] as const;

export class PlanetWaves {
  private readonly phases = Array.from({ length: WAVES }, () => new THREE.Vector4());
  private readonly node: N = uniformArray(this.phases, 'vec4');
  private readonly ways: [number, number, number][] = [];
  private readonly long: number[] = [];
  private readonly high: number[] = [];

  constructor() {
    for (let i = 0; i < WAVES; i++) {
      // Even over all directions, by the golden angle.
      const y = 1 - ((i * 7) % WAVES) * (2 / (WAVES - 1)), a = i * 2.39996 + 0.7, r = Math.sqrt(1 - y * y);
      const long = 46 * 0.705 ** i;
      this.ways.push([Math.cos(a) * r, y, Math.sin(a) * r]);
      this.long.push(long);
      this.high.push(long * (i < SWELL ? 0.0062 : 0.0095));
    }
  }

  /** Under the camera (unit direction), at a time in seconds. */
  set(x: number, y: number, z: number, time: number): void {
    for (let i = 0; i < WAVES; i++) {
      const [a, b, c] = this.ways[i], k = (2 * Math.PI) / this.long[i], turns = ((a * x + b * y + c * z) * PLANET_RADIUS) / this.long[i];
      this.phases[i].set(a * k, b * k, c * k, ((turns - Math.floor(turns)) * 2 * Math.PI + time * Math.sqrt(9.81 * k)) % (2 * Math.PI));
    }
  }

  private wave(i: number, rel: N, uneven: N): { rise: N; run: N; k: N } {
    const w = this.node.element(i), p = dot(w.xyz, rel).add(w.w).add(uneven.mul(BEND[i % 5])), s = exp(sin(p).sub(1)), group = uneven.mul(3.3).add(i * 2.1).sin().mul(0.55).add(1);
    // Sharper at the crest than in the trough.
    return { rise: s.sub(0.46).mul(group), run: s.mul(p.cos()).mul(group), k: w.xyz };
  }

  /** `uneven`, a slow noise of about -1 to 1, bends the crests and gathers them in groups, so that they make no pattern.
   * Metres the swell lifts the sea at `rel`; `fine` is the way between two corners of the mesh there. */
  lift(rel: N, fine: N, uneven: N): N {
    let sum: N = float(0);
    for (let i = 0; i < SWELL; i++) sum = sum.add(this.wave(i, rel, uneven).rise.mul(this.high[i] * 2).mul(smoothstep(this.long[i] * 0.28, this.long[i] * 0.12, fine)));
    return sum;
  }

  /** The way out of the water, and how uneven it is below what a pixel holds. */
  normal(rel: N, unit: N, pixel: N, calm: N, uneven: N): { normal: N; rough: N } {
    const slope = vec3(0).toVar(), rest = float(0.0022).toVar();
    for (let i = 0; i < WAVES; i++) {
      const steep = this.high[i] * 2, roughAdd = (((2 * Math.PI) / this.long[i]) * steep) ** 2 * 0.1;
      const farFade = this.long[i] * 0.3;
      If(pixel.lessThan(farFade), () => {
        const { run, k } = this.wave(i, rel, uneven), seen = smoothstep(farFade, this.long[i] * 0.06, pixel);
        slope.addAssign(k.mul(run.mul(seen).mul(steep)));
        rest.addAssign(seen.oneMinus().mul(roughAdd));
      }).Else(() => {
        rest.addAssign(roughAdd);
      });
    }
    const flat = slope.sub(unit.mul(dot(slope, unit))).mul(calm);
    return { normal: unit.sub(flat).normalize(), rough: rest };
  }
}

/** Froth: a net of bubbles that thins out as `amount` falls. `rel` in metres, `parts` the lattice it hangs on. */
export function froth(cell: N, part: N, rel: N, amount: N, time: N): N {
  const at = (size: number, shift: N): N => {
    const q = part.add(rel.div(size)).add(shift).toVar(), whole = q.floor();
    return noiseAt(cell.add(whole), q.sub(whole)).w;
  };
  // Two nets of thin threads, wide and fine, and bubbles between them.
  const a = at(0.62, vec3(time.mul(0.05), 0, 0)), b = at(0.62 / 2.7, vec3(0, time.mul(0.09), 0)), c = at(0.62 / 9, vec3(time.mul(0.06), 0, 0));
  const threads = max(abs(a.add(b.mul(0.35))).mul(-5.5).add(1), abs(b.add(c.mul(0.4))).mul(-4.5).add(0.85)), net = clamp(threads.mul(0.75).add(c.mul(0.35)).add(0.18), 0, 1);
  return smoothstep(amount.oneMinus(), amount.oneMinus().add(0.45), net).mul(clamp(amount.mul(1.7), 0, 1)).mul(c.mul(0.4).add(0.85));
}
