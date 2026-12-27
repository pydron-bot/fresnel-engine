import type { Texture } from 'three/webgpu';
import { max, texture } from 'three/tsl';

/** A texture as it is, without smaller copies: the planet's have none. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const read = (t: Texture, uv: any): any => (texture(t, uv) as any).level(0);

/**
 * Whole powers by multiplying. A chip's own `pow` works by the logarithm and gives no number at all for a base below
 * nought, be it only by a rounding error; a software renderer hides that.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export const square = (x: any): any => {
  const a = x.toVar();
  return a.mul(a);
};
export const fifth = (x: any): any => {
  const a = max(x, 0).toVar(), b = a.mul(a).toVar();
  return b.mul(b).mul(a);
};
