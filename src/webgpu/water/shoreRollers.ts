/**
 * Waves that roll up a beach. In shallow water a wave slows down with the root of the depth, so its crests turn to lie
 * along the shore, stand closer together and grow, and where the water is about as deep as the wave is high they break.
 * All of it follows from the depth at a place, so it needs no simulation, and the processor (`shoreRollerAt`) and the
 * picture (`shoreRollerNode`) agree.
 */
import { clamp, float, floor, fract, If, length, max, mix, sin, smoothstep, sqrt, vec2 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Crests between the beach and a depth of 1 m; seconds from one to the next. */
const CRESTS = 1.45, EVERY = 7.2;
const sm = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface ShoreRoller {
  /** How far the wave stands over the still water, m. */
  height: number;
  /** 0 … 1: white water. */
  foam: number;
}

/** The roller at a place with `depth` metres of water, `state` 0 calm … 1 storm. Pass `out` to make no new object. */
export function shoreRollerAt(x: number, z: number, depth: number, time: number, state: number, out: ShoreRoller = { height: 0, foam: 0 }): ShoreRoller {
  out.height = out.foam = 0;
  if (!(depth > 0.02 && depth < 9)) return out;
  const s = Math.max(0, Math.min(1, state)), warp = Math.sin(x * 0.021 + z * 0.017) * 0.14 + Math.sin(z * 0.037 - x * 0.043 + 1.3) * 0.07;
  const q = Math.sqrt(depth) * CRESTS + time / EVERY + warp, id = Math.floor(q), p = q - id;
  const some = 0.62 + 0.38 * Math.sin(id * 2.4 + x * 0.031 - z * 0.027), w = 0.1 + 0.24 * sm(0.6, 5, depth);
  const front = sm(0, w, p), back = 1 - sm(w, 1, p), high = (0.3 + 0.85 * s) * sm(0.1, 1.3, depth) * (1 - sm(4.5, 9, depth)) * some;
  out.height = high * front * back * back;
  const tall = (0.3 + 0.85 * s) * some, broken = 1 - sm(tall * 1.1, tall * 2.4, depth);
  out.foam = broken * some * Math.min(1, sm(0, w * 0.5, p) * (1 - sm(w, w + 0.16, p)) + front * (1 - sm(w, 0.95, p)) * 0.4);
  return out;
}

/** The same in a shader. */
export function shoreRollerNode(xz: N, depth: N, time: N, state: N): { height: N; foam: N } {
  const x: N = xz.x, z: N = xz.y, d: N = max(depth, 0.0001);
  const warp: N = sin(x.mul(0.021).add(z.mul(0.017))).mul(0.14).add(sin(z.mul(0.037).sub(x.mul(0.043)).add(1.3)).mul(0.07));
  const q: N = sqrt(d).mul(CRESTS).add(time.div(EVERY)).add(warp).toVar(), p: N = fract(q).toVar();
  const some: N = sin(floor(q).mul(2.4).add(x.mul(0.031)).sub(z.mul(0.027))).mul(0.38).add(0.62).toVar();
  const w: N = smoothstep(0.6, 5, d).mul(0.24).add(0.1).toVar();
  const front: N = smoothstep(0, w, p).toVar(), back: N = smoothstep(w, 1, p).oneMinus();
  const swell: N = state.mul(0.85).add(0.3), tall: N = swell.mul(some).toVar();
  const height: N = tall.mul(smoothstep(0.1, 1.3, d)).mul(smoothstep(4.5, 9, d).oneMinus()).mul(front).mul(back).mul(back);
  const broken: N = smoothstep(tall.mul(1.1), tall.mul(2.4), d).oneMinus();
  const lip: N = smoothstep(0, w.mul(0.5), p).mul(smoothstep(w, w.add(0.16), p).oneMinus()), trail: N = front.mul(smoothstep(w, 0.95, p).oneMinus()).mul(0.4);
  return { height, foam: broken.mul(some).mul(clamp(lip.add(trail), 0, 1)).mul(smoothstep(0.02, 0.2, d)) };
}

/** Adds the rollers' slope and foam to a pixel of the sea (`StormSeaProExtension.fragmentSurface`). */
export function applyShoreRollers(ctx: { coastTex: N; coastUv: N; coastInside: N; coastSize: number; world: N; g: N; depth: N; open: N; time: N; state: N; slope: N; foam: N; eyeDist: N; shoreNormal: N }): void {
  const { coastTex, coastUv, coastSize, depth, time, state } = ctx;
  If(ctx.coastInside.greaterThan(0.002).and(depth.lessThan(9)).and(depth.greaterThan(0.02)), () => {
    const reach = 2, e = reach / coastSize;
    const at = (dx: number, dz: number): N => coastTex.sample(coastUv.add(vec2(dx * e, dz * e))).level(float(0)).r;
    // How the bed falls away, m per m: towards the sea.
    const fall: N = vec2(at(1, 0).sub(at(-1, 0)), at(0, 1).sub(at(0, -1))).div(reach * 2).toVar();
    ctx.shoreNormal.assign(fall.div(max(length(fall), 0.0005)));
    const here: N = shoreRollerNode(ctx.g, depth, time, state), out: N = shoreRollerNode(ctx.g, depth.add(0.05), time, state);
    const shown: N = ctx.coastInside.mul(ctx.open.mul(0.8).add(0.2)).mul(smoothstep(500, 160, ctx.eyeDist));
    const steep: N = clamp(out.height.sub(here.height).div(0.05), -14, 14);
    ctx.slope.addAssign(fall.mul(steep).mul(shown).clamp(-1.1, 1.1));
    ctx.foam.addAssign(here.foam.mul(mix(float(0.95), float(1.25), state)).mul(shown));
  });
}
