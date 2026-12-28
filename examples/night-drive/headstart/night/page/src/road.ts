/** Where the road runs: `s` metres ahead, `t` metres right of our carriageway's middle. A bend and a long climb. */
import { float, smoothstep, vec2 } from 'three/tsl';
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const step = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const BENDS = [[-150, 230, 1900], [420, 1500, 4600]] as const;
const HILLS = [[-7, 120, 620], [34, 620, 3000]] as const;
export const roadX = (s: number) => BENDS.reduce((x, [d, a, b]) => x + d * step(a, b, s), 0);
export const roadY = (s: number) => HILLS.reduce((y, [d, a, b]) => y + d * step(a, b, s), 0);
/** 1 up to `a`, 0 from `b` on. (A `smoothstep` with its edges the wrong way round is not defined in GLSL or WGSL.) */
export const fall = (a: N, b: N, x: N): N => float(1).sub(smoothstep(a, b, x));
/** World position to (s, t, height over the road). */
export function roadSpace(wp: N): { s: N; t: N; up: N } {
  const s = wp.z.negate().toVar();
  let x: N = float(0), y: N = float(0);
  for (const [d, a, b] of BENDS) x = x.add(smoothstep(a, b, s).mul(d));
  for (const [d, a, b] of HILLS) y = y.add(smoothstep(a, b, s).mul(d));
  const st = vec2(wp.x.sub(x), wp.y.sub(y)).toVar();
  return { s, t: st.x, up: st.y };
}
/** Lanes of 12 ft, two each way; the other carriageway's middle. */
export const LANE = 3.66, OTHER = -21;
