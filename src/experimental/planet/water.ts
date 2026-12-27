/**
 * The sea close by: a handful of plane waves through all of space, cut by the ball's surface wherever one stands, so they
 * need no map and have no seam. Their phases under the camera are worked out in doubles; the shader adds the way from
 * there. What is too fine for a pixel is left out and makes the sun's path wider instead.
 */
import * as THREE from 'three/webgpu';
import { abs, clamp, dot, exp, float, sin, smoothstep, uniformArray, vec3 } from 'three/tsl';
import { PLANET_RADIUS } from './shape';
import { noiseAt } from './shapeNodes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const WAVES = 15;
/** The first few also move the mesh. */
const SWELL = 5;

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
    const w = this.node.element(i), p = dot(w.xyz, rel).add(w.w).add(uneven.mul(i % 2 ? 2.6 : -2.2)), s = exp(sin(p).sub(1));
    // Sharper at the crest than in the trough.
    return { rise: s.sub(0.46), run: s.mul(p.cos()), k: w.xyz };
  }

  /** `uneven`, a slow noise of about -1 to 1, bends the crests, so that they do not cross in a pattern.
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
      const { run, k } = this.wave(i, rel, uneven), seen = smoothstep(this.long[i] * 0.42, this.long[i] * 0.1, pixel), steep = this.high[i] * 2;
      slope.addAssign(k.mul(run.mul(seen).mul(steep)));
      rest.addAssign(seen.oneMinus().mul((((2 * Math.PI) / this.long[i]) * steep) ** 2 * 0.1));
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
  const a = at(0.62, vec3(time.mul(0.05), 0, 0)), b = at(0.62 / 3.1, vec3(0, time.mul(0.09), 0));
  const net = abs(a.mul(0.65).add(b.mul(0.5))).mul(2.4).oneMinus();
  return smoothstep(amount.oneMinus(), amount.oneMinus().add(0.35), clamp(net, 0, 1)).mul(clamp(amount.mul(1.6), 0, 1));
}
