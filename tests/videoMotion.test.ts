import { describe, expect, it } from 'vitest';
import { checkMotion } from '../examples/studio/motion/document';
import { convertSitMotion, type MediaPipeClipJSON, type MediaPipePointFrame } from '../scripts/video-motion/convert';

/** Synthetic standing -> seated -> standing MediaPipe-format sequence (no real clip data). */
function syntheticSit(noiseMm = 12, leanDeg = 14): MediaPipeClipJSON {
  const n = 96;
  const fps = 24;
  const frames: MediaPipePointFrame[] = [];
  const lRad = (leanDeg * Math.PI) / 180;
  let s = 1337;
  const jitter = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return ((s / 0xffffffff) - 0.5) * 2 * (noiseMm / 1000);
  };
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const drop = t < 0.2 ? 0 : t < 0.4 ? (t - 0.2) / 0.2 : t < 0.65 ? 1 : t < 0.85 ? 1 - (t - 0.65) / 0.2 : 0;
    const pts: [number, number, number, number][] = Array.from({ length: 33 }, () => [0, 0, 0, 0.98]);
    // MediaPipe coords: +x forward (facing right), +y DOWN, +z away (left side far = +0.12, right side near = -0.12).
    const hipY = 0;
    const legDown = 0.80 - 0.36 * drop;
    const kneeX = 0.04 + 0.32 * drop;
    const ankleX = 0.02 + 0.28 * drop;
    const shX = 0.14 * Math.sin(drop * Math.PI);
    const shY = -0.50;
    pts[23] = [0, hipY, 0.10, 0.95]; pts[24] = [0, hipY, -0.10, 0.99];
    pts[25] = [kneeX, 0.40 * (1 - drop) + 0.02 * drop, 0.11, 0.92]; pts[26] = [kneeX, 0.40 * (1 - drop) + 0.02 * drop, -0.11, 0.99];
    pts[27] = [ankleX, legDown, 0.11, 0.62]; pts[28] = [ankleX, legDown, -0.11, 0.98];
    pts[29] = [ankleX - 0.03, legDown + 0.05, 0.11, 0.6]; pts[30] = [ankleX - 0.03, legDown + 0.05, -0.11, 0.98];
    pts[31] = [ankleX + 0.12, legDown + 0.05, 0.11, 0.6]; pts[32] = [ankleX + 0.12, legDown + 0.05, -0.11, 0.98];
    pts[11] = [shX, shY, 0.18, 0.95]; pts[12] = [shX, shY, -0.18, 0.99];
    pts[13] = [shX + 0.06, shY + 0.26, 0.21, 0.9]; pts[14] = [shX + 0.06, shY + 0.26, -0.21, 0.98];
    pts[15] = [shX + kneeX * drop * 0.72, shY + 0.50, 0.15, 0.85]; pts[16] = [shX + kneeX * drop * 0.72, shY + 0.50, -0.15, 0.98];
    pts[0] = [shX + 0.08, shY - 0.18, 0, 0.99]; pts[7] = [shX, shY - 0.19, 0.07, 0.99]; pts[8] = [shX, shY - 0.19, -0.07, 0.99];
    // Inject synthetic monocular depth lean (z/y plane) + tremor.
    const c = Math.cos(lRad), sL = Math.sin(lRad);
    for (let k = 0; k < 33; k++) {
      const y = pts[k][1], z = pts[k][2];
      pts[k] = [pts[k][0] + jitter(), y * c - z * sL + jitter(), z * c + y * sL + jitter(), pts[k][3]];
    }
    frames.push({ meters: pts });
  }
  return { fps, size: [1280, 720], frames };
}

describe('video-motion sit converter (Job 336)', () => {
  it('removes monocular depth lean, crushes jitter, keeps feet on floor and bones rigid', () => {
    const res = convertSitMotion(syntheticSit(12, 14), { seatHeight: 0.45 });
    expect(() => checkMotion(res.motion)).not.toThrow();
    expect(Math.abs(Math.abs(res.metrics.deLeanDeg) - 14)).toBeLessThan(3.5);
    expect(res.metrics.jitterMmAfter.wrists).toBeLessThan(res.metrics.jitterMmBefore.wrists * 0.35);
    expect(res.metrics.farFootBelowFloorMm).toBeLessThan(0.5);
    expect(res.metrics.maxFootSlideStandingCm).toBeLessThan(0.2);
    expect(res.metrics.boneLengthErrorMm).toBeLessThan(0.5);
    expect(res.metrics.maxHandToKneeMmSeated).toBeLessThan(35);
  });

  it('adapts cleanly to requested seatHeight while keeping both feet planted on y=0', () => {
    const low = convertSitMotion(syntheticSit(0, 0), { seatHeight: 0.38 });
    const high = convertSitMotion(syntheticSit(0, 0), { seatHeight: 0.54 });
    expect(high.metrics.seatedHipCm - low.metrics.seatedHipCm).toBeCloseTo(16, 0);
    expect(low.metrics.farFootBelowFloorMm).toBe(0);
    expect(high.metrics.farFootBelowFloorMm).toBe(0);
  });
});
