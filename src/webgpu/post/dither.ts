/**
 * Fresnel Engine — `dither8Bit` (`src/webgpu/post/dither.ts`): triangular-PDF Interleaved Gradient Noise (IGN)
 * dithering to eliminate 8-bit quantization banding in dark skies, night fog, and smooth display gradients.
 *
 * Pure arithmetic (zero texture reads, zero extra passes, ~3 ALU ops), temporally static (no shimmer), and exact
 * `±lsb/255` zero-mean range applied in display-encoded space before 8-bit quantization.
 */
import { clamp, dot, float, floor, fract, screenCoordinate, vec2, vec3 } from 'three/tsl';

/** TSL graphs mix node types; typed loosely, verified on both WebGPU and WebGL 2. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** CPU reference for Jimenez Interleaved Gradient Noise in `[0, 1)`. */
export function ignCpu(x: number, y: number): number {
  const frac = (v: number) => v - Math.floor(v);
  return frac(52.9829189 * frac(Math.floor(x) * 0.06711056 + Math.floor(y) * 0.00583715));
}

/** CPU reference for zero-mean triangular-PDF dither offset in `[-lsb/255, +lsb/255]`. */
export function tpdfDitherCpu(x: number, y: number, lsb = 1): number {
  return (ignCpu(x, y) + ignCpu(x + 47, y + 17) - 1) * (lsb / 255);
}

/** Interleaved Gradient Noise (Jimenez 2014) in `[0, 1)`, evaluated per screen pixel. */
export function interleavedGradientNoise(pixelCoord: N = screenCoordinate.xy): N {
  return fract(float(52.9829189).mul(fract(dot(floor(pixelCoord) as N, vec2(0.06711056, 0.00583715)))));
}

/** Triangular-PDF dither offset in `[-lsb/255, +lsb/255]`, zero-mean and free of temporal shimmer. */
export function tpdfDitherOffset(pixelCoord: N = screenCoordinate.xy, lsb = 1): N {
  const n1 = interleavedGradientNoise(pixelCoord);
  const n2 = interleavedGradientNoise(pixelCoord.add(vec2(47.0, 17.0)));
  return n1.add(n2).sub(1.0).mul(lsb / 255.0);
}

/**
 * Apply subtle triangular-PDF 8-bit dithering to a display-encoded RGB node (`[0, 1]`).
 * Apply after tone mapping & sRGB output encoding, before `UnsignedByteType` AA copies or swapchain write.
 */
export function dither8Bit(rgb: N, pixelCoord: N = screenCoordinate.xy, lsb = 1): N {
  return clamp(rgb.add(vec3(tpdfDitherOffset(pixelCoord, lsb))), 0, 1);
}
