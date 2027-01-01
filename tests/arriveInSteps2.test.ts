/**
 * Job 381: verify that finer row/column stepping for `the lake`, `grass: mapping lawns & verges`,
 * and `the sea: its coast` yields frequently AND writes bit-identical output arrays to the last digit.
 */
import { describe, expect, it } from 'vitest';
import { bakeLakeShoreGridSteps } from '../examples/curbside-city/seaField';
import { bakeBladeGrassMask } from '../examples/curbside-city/foliage/bladeGrassMask';
import { bakeSeaCoastGridSteps, type SeaCoastGridSource } from '../examples/curbside-city/curbsideSea';
type FoliageSite = Parameters<typeof bakeBladeGrassMask>[0];

function drain<T>(gen: Generator<string, T, void>): { value: T; yields: number } {
  let yields = 0;
  while (true) {
    const step = gen.next();
    if (step.done) return { value: step.value, yields };
    yields++;
  }
}

function assertExactTypedArray(a: ArrayLike<number>, b: ArrayLike<number>): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) {
      throw new Error(`Mismatch at index ${i}: ${a[i]} !== ${b[i]}`);
    }
  }
}

describe('Job 381 — stepped grid baking with bit-exact parity', () => {
  it('bakeLakeShoreGridSteps yields frequently and matches unchunked Float32Array bit-for-bit', () => {
    const poly: [number, number][] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 120 + 28 * Math.sin(a * 3) + 12 * Math.cos(a * 5);
      poly.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const whole = drain(bakeLakeShoreGridSteps(poly, 1e9));
    const stepped = drain(bakeLakeShoreGridSteps(poly));
    expect(whole.yields).toBe(0);
    expect(stepped.yields).toBeGreaterThan(20);
    expect(stepped.value.cols).toBe(whole.value.cols);
    expect(stepped.value.rows).toBe(whole.value.rows);
    assertExactTypedArray(stepped.value.grid, whole.value.grid);
  });

  it('bakeBladeGrassMask yields every 2 rows and matches 64-row stepping byte-for-byte', () => {
    const cols = 48, rows = 48, cell = 4;
    const coast = new Float32Array(cols * rows).fill(30);
    const sand = new Float32Array(cols * rows).fill(-20);
    const field = {
      minX: -96, minZ: -96, cols, rows, cell,
      coast, sand,
      urban: null,
    };
    const site = {
      field,
      map: {
        lots: [
          { x: -16, z: -8, w: 14, d: 10, rot: 0.25, kind: 'house' },
          { x: 24, z: 18, w: 20, d: 12, rot: -0.1, kind: 'shop' },
        ],
        pads: [{ x: 0, z: -30, w: 12, d: 8, rot: 0 }],
        parking: [{ x: 18, z: -18, heading: 0.5 }],
        surfaces: [
          { kind: 'grass', poly: [[-90, -90], [90, -90], [90, 90], [-90, 90]] },
        ],
      },
      graph: {
        nodes: [
          { x: -60, z: 0, radius: 8, edges: [0] },
          { x: 60, z: 0, radius: 8, edges: [0] },
        ],
        edges: [
          {
            a: 0, b: 1, width: 12, median: 3, length: 120,
            xs: [-60, 0, 60], zs: [0, 0, 0], cum: [0, 60, 120],
            deck: null,
          },
        ],
        centre(e: number, d: number, out: { x: number; z: number; tx: number; tz: number }) {
          void e;
          out.x = -60 + d; out.z = 0; out.tx = 1; out.tz = 0;
        },
      },
      own: null,
    } as unknown as FoliageSite;

    const spec = { inset: 0.45, lawnMargin: 10, shoreInset: 2.2, medianGrass: true } as never;
    const coarse = drain(bakeBladeGrassMask(site, spec, 64, 64));
    const fine = drain(bakeBladeGrassMask(site, spec, 64, 2));
    expect(coarse.yields).toBe(1);
    expect(fine.yields).toBe(32);
    assertExactTypedArray(fine.value.data, coarse.value.data);
    fine.value.dispose();
    coarse.value.dispose();
  });

  it('bakeSeaCoastGridSteps yields per row/mid-row and matches unchunked Float64/Float32/Uint16 arrays bit-for-bit', () => {
    const src: SeaCoastGridSource = {
      coastSize: 960,
      depthAt: (x, z) => 8 + 14 * Math.sin(x * 0.011) * Math.cos(z * 0.013),
      shelterAt: (x, z) => 0.5 + 0.5 * Math.sin(x * 0.007 + z * 0.009),
      collarAt: (x, z) => Math.max(0, 1 - Math.hypot(x - 40, z + 30) / 18),
      deckMaskAt: (x, z) => (Math.abs(x) < 12 && z > 0 ? 0.25 : 1),
    };
    const whole = drain(bakeSeaCoastGridSteps(src, 256, 256, 256));
    const stepped = drain(bakeSeaCoastGridSteps(src, 256));
    expect(whole.yields).toBe(0);
    // 256 rows × (1 mid-row yield + 1 end-of-row yield) - 1 at final cell = 511 yields.
    expect(stepped.yields).toBe(511);
    assertExactTypedArray(stepped.value.samples, whole.value.samples);
    assertExactTypedArray(stepped.value.bakedCoast, whole.value.bakedCoast);
    assertExactTypedArray(stepped.value.bakedHalf, whole.value.bakedHalf);
  });
});
