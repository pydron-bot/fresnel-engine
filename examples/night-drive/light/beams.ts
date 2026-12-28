/**
 * What a headlamp sends in every direction, in candela: one small table (low beam in r, high beam in g, kcd) read by the
 * road, by everything the lamp falls on, and by the lamp itself when it is looked into. So a low beam's cut-off, its
 * hot spot down and to the right, and the glare in an oncoming driver's eye are one and the same thing.
 * The numbers are a made-up but typical US pattern (visual aim on the right), not any one lamp's.
 */
import * as THREE from 'three/webgpu';
import { abs, float, sign, sqrt, texture, vec2 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const W = 256, H = 128, H_MAX = 60, V_MAX = 20;
const bell = (x: number, s: number) => Math.exp(-0.5 * (x / s) ** 2);
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** One lamp, `h` degrees to its right, `v` degrees up. */
export function lowBeam(h: number, v: number): number {
  const cut = -0.62 + 0.55 * step(-0.8, 1.2, h);
  const lit = 25000 * bell(h - 1.6, h < 1.6 ? 4 : 6) * bell(v + 1.3, 1.15) + 7000 * bell(h, 15) * bell(v + 2.4, 2.2) + 1900 * bell(h, 26) * bell(v + 7, 5);
  const above = 520 * bell(h - 1, 12) * bell(v, 2.2) + 110 * bell(h, 24) * bell(v, 9) + 6;
  return lit * step(cut + 0.28, cut - 0.22, v) + above;
}
export function highBeam(h: number, v: number): number {
  return 48000 * bell(h, 3.2) * bell(v, 1.7) + 14000 * bell(h, 11) * bell(v + 0.8, 3.2) + 1900 * bell(h, 26) * bell(v + 7, 5) + 10;
}

/** The table's cells are finest round the axis: u = 0.5 +- 0.5 sqrt(|angle| / max). */
export function beamTable(): THREE.DataTexture {
  const data = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat;
  const angle = (i: number, n: number, most: number) => { const k = ((i + 0.5) / n) * 2 - 1; return Math.sign(k) * k * k * most; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = angle(x, W, H_MAX), v = angle(y, H, V_MAX), o = (y * W + x) * 4;
    data[o] = half(lowBeam(h, v) / 1000);
    data[o + 1] = half(highBeam(h, v) / 1000);
    data[o + 3] = half(1);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  t.name = 'headlamp beams, kcd';
  return t;
}
const table = beamTable();

/** (low, high) in candela toward `h`, `v` degrees. `level(0)`: also from a vertex shader. */
export function beamCandela(h: N, v: N): N {
  const at = (a: N, most: number) => sign(a).mul(sqrt(abs(a).div(most).min(1))).mul(0.5).add(0.5);
  return (texture(table, vec2(at(h, H_MAX), at(v, V_MAX))).level(float(0)) as N).rg.mul(1000);
}
