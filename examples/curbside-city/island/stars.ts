/**
 * The stars on the sky dome: small round points, a couple of thousand over the whole sky, most of them faint, each its
 * own size and tint and twinkling a little.
 *
 * The sky is cut into cells of equal area (Lambert's projection from straight up), at most one star in each, so they
 * are as thick low down as overhead. How far a pixel is from the cell's star is measured on the screen, so a star is
 * round wherever it stands in the view and never thinner than a pixel can show. Its middle is flat over about a pixel
 * and a half: the phone's edge smoothing (FXAA) moves a lone bright pixel's light onto its neighbours, which left the
 * faint stars as small rings with a dark middle.
 */
import * as TSL from 'three/tsl';
import { ubHash, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cameraProjectionMatrix, cameraViewMatrix, clamp, dot, float, floor, fract, If, max, mix, screenSize, sin, smoothstep, sqrt, vec2, vec3, vec4 } = TSL as any;

/** Cells from straight up to the horizon, the share of them with a star, and how far from its middle a star may be. */
export const STARS = { cells: 40, share: 0.46, stray: 0.62 } as const;

/** The cell a direction falls in (before `floor`): equal areas everywhere, straight up at 0. */
export function starCell(x: number, y: number, z: number): [number, number] {
  const k = STARS.cells / Math.sqrt(1 + Math.max(0, y));
  return [x * k, z * k];
}

/** The direction at a place among the cells: `starCell` undone. */
export function starDirection(u: number, v: number): [number, number, number] {
  const a = u / STARS.cells, b = v / STARS.cells, flat = a * a + b * b, k = Math.sqrt(Math.max(0, 2 - flat));
  return [a * k, 1 - flat, b * k];
}

/** The stars' light (linear) toward `d`, a unit direction in the world. */
export function starlight(d: N, time: N): N {
  const cell = floor(d.xz.mul(float(STARS.cells).div(sqrt(max(d.y, 0).add(1))))).toVar();
  const roll = ubHash(cell).toVar();
  const light = vec3(0).toVar();
  If(roll.lessThan(STARS.share), () => {
    // One throw of the dice says whether there is a star; its further digits say where, how bright and what colour.
    const at = cell.add(0.5).add(fract(vec2(roll.mul(173), roll.mul(2971))).sub(0.5).mul(STARS.stray)).div(STARS.cells).toVar();
    const flat = dot(at, at).toVar();
    const star = vec3(at.x, 0, at.y).mul(sqrt(max(float(2).sub(flat), 0))).add(vec3(0, flat.oneMinus(), 0));
    const here = cameraViewMatrix.mul(vec4(d, 0)).xyz.toVar(), there = cameraViewMatrix.mul(vec4(star, 0)).xyz.toVar();
    const apart = here.xy.div(here.z).sub(there.xy.div(there.z)).mul(cameraProjectionMatrix.element(1).y.mul(screenSize.y).mul(0.5));
    const rank = roll.div(STARS.share).toVar();
    const big = rank.mul(rank).mul(rank).toVar();
    const size = big.mul(0.65).add(1.8).mul(clamp(screenSize.y.div(900), 1, 2.4));
    const disc = max(float(1).sub(dot(apart, apart).div(size.mul(size))), 0).toVar();
    If(disc.greaterThan(0), () => {
      const bright = big.mul(big).mul(big).mul(1.1).add(big.mul(0.45)).add(0.13);
      const tint = fract(roll.mul(37)).toVar();
      const twinkle = sin(time.mul(tint.mul(2.2).add(1.3)).add(roll.mul(900))).mul(0.2).add(0.8);
      const colour = mix(vec3(0.68, 0.81, 1), vec3(1, 0.8, 0.56), smoothstep(0.5, 1, tint));
      // On a screen of few pixels a star can't be smaller than one, so it is dimmer.
      light.assign(colour.mul(disc.mul(1.25).min(1)).mul(bright).mul(twinkle).mul(clamp(screenSize.y.div(600), 0.35, 1)));
    });
  });
  return light;
}
