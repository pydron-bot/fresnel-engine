import { SeededRandom } from '../../core/random';

export type CloudShape = 'cumulus' | 'anvil' | 'supercell' | 'lenticular';

const TAU = 2 * Math.PI;

/**
 * A local formation in a unit cube. X is contiguous, +Y is up, the default viewing side is +Z.
 * Sample at voxel centres. A soft transition across the boundary leaves room for erosion in the
 * ray marcher. All random decisions happen in formation space, independent of voxel resolution.
 */
export function sculptCloud(shape: CloudShape, seed: number, n: number): Float32Array {
  if (!Number.isInteger(n) || n < 4 || n > 256)
    throw new RangeError('Cloud resolution must be an integer from 4 to 256');
  const rng = new SeededRandom(seed);
  const range = (a: number, b: number) => rng.range(a, b);
  // Select the large-scale composition separately from the smaller billows. Mirroring
  // changes the prevailing shear without consuming another number from the puff stream.
  const layout = rng.fork(4);
  const variant = layout.int(4);
  const mirror = layout.int(2) === 0 && (shape === 'cumulus' || shape === 'anvil');
  const density = new Float32Array(n ** 3);
  const stride = n * n;
  // Leave a collar of vacuum even when an outlying wisp strays beyond the main silhouette.
  // Compress the outer 10% smoothly rather than cutting those wisps off at the box.
  const axes = Float64Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n - 0.5;
    return t + 0.5 + Math.sign(t) * Math.pow(Math.max(0, Math.abs(t) - 0.4) * 10, 4) * 0.23;
  });
  function deposit(i: number, t: number): void {
    if (t > 0) {
      const f = t >= 1 ? 1 : t * t * (3 - 2 * t);
      density[i] = Math.max(density[i], f);
    }
  }
  // Only visit the bounding box of a puff. Radius is measured halfway through the transition.
  function puff(cx: number, cy: number, cz: number, rx: number, ry = rx, rz = rx): void {
    if (mirror) cx = 1 - cx;
    const shell = Math.min(0.036, Math.min(rx, ry, rz) * 0.85);
    const ax = 1 / (rx + shell),
      ay = 1 / (ry + shell),
      az = 1 / (rz + shell);
    const slope = (Math.min(rx, ry, rz) + shell) / (2 * shell);
    const lo = (v: number) => Math.max(1, Math.floor(Math.min(0.9, v - shell) * n));
    const hi = (v: number) => Math.min(n - 2, Math.floor(Math.max(0.1, v + shell) * n));
    const x0 = lo(cx - rx),
      x1 = hi(cx + rx),
      y0 = lo(cy - ry),
      y1 = hi(cy + ry),
      z1 = hi(cz + rz);
    for (let z = lo(cz - rz); z <= z1; z++) {
      const dz = (axes[z] - cz) * az;
      for (let y = y0; y <= y1; y++) {
        const dy = (axes[y] - cy) * ay;
        const d = dy * dy + dz * dz;
        if (d >= 1) continue;
        const base = z * stride + y * n;
        for (let x = x0; x <= x1; x++) {
          const dx = (axes[x] - cx) * ax;
          deposit(base + x, (1 - Math.sqrt(d + dx * dx)) * slope);
        }
      }
    }
  }
  // Successive generations of smaller bubbles grow on the flanks and crown of an updraft.
  function plume(x: number, y: number, z: number, r: number, h = r): void {
    puff(x, y, z, r, h, r * 0.94);
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4 + range(-0.55, 0.55),
        v = range(-0.7, 1),
        u = Math.sqrt(1 - v * v);
      const dx = Math.cos(a) * u,
        dz = Math.sin(a) * u;
      const s = range(0.26, 0.53) * r;
      const px = x + dx * r * 0.925,
        py = y + v * h * 0.93,
        pz = z + dz * r * 0.925;
      puff(px, py, pz, s, s * range(0.78, 1.34), s);
      for (let j = 0; j < 4; j++) {
        const b = a + range(-1.45, 1.45);
        puff(
          px + s * 0.85 * Math.cos(b),
          py + s * range(-0.67, 1),
          pz + s * 0.85 * Math.sin(b),
          s * range(0.25, 0.55),
        );
      }
    }
  }
  const phase = range(0, TAU);
  if (shape === 'cumulus' || shape === 'anvil') {
    const tall = shape === 'anvil';
    const isolated = variant === 0,
      broad = variant === 1,
      split = variant === 2;
    const x = range(0.36, 0.46) + (broad ? 0.065 : split ? -0.082 : 0),
      z = range(0.39, 0.53);
    const lean = range(-0.055, 0.08) + (isolated ? 0.079 : 0);
    const width = isolated ? 0.84 : broad ? 1.17 : split ? 0.89 : 1;
    // The condensation level ties an uneven band of feeder cells together at the base.
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      if ((isolated && i > 8 && i < 14) || (split && i > 6 && i < 10)) continue;
      puff(
        0.13 + 0.74 * t,
        range(0.208, 0.26),
        0.5 + Math.sin(phase + t * 7) * 0.119 + range(-0.055, 0.055),
        range(0.05, 0.105) * width,
        range(0.033, 0.077),
        range(0.063, 0.137),
      );
    }
    plume(x, 0.318, z, (tall ? 0.157 : 0.103) * width, 0.118);
    plume(
      x + lean * 0.5 - (!tall && variant === 3 ? 0.077 : 0),
      0.455,
      z,
      (tall ? 0.137 : variant === 3 ? 0.084 : 0.1) * width,
      0.139,
    );
    if (tall) {
      plume(x + lean, 0.6, z, 0.135 * width, 0.121);
      // The wind spreads an overshooting tower sideways along the tropopause.
      const cap = isolated ? 0.777 : broad ? 0.698 : 0.735;
      const thickness = broad ? 1.5 : isolated ? 0.72 : 1;
      const tilt = split ? 0.056 : isolated ? -0.032 : 0;
      puff(0.525, cap, z, 0.363, 0.049 * thickness, 0.203);
      for (let i = 0; i < 31; i++) {
        const a = i * 2.4;
        puff(
          0.53 + Math.cos(a) * 0.317,
          range(0.711, 0.751) + (cap - 0.735) + Math.cos(a) * tilt,
          z + Math.sin(a) * 0.163,
          range(0.062, 0.108),
          range(0.018, 0.049) * thickness,
          range(0.05, 0.094),
        );
      }
      if (isolated) plume(x + lean, 0.722, z, 0.074, 0.08);
      else plume(x + lean, 0.789, z, 0.072, 0.081);
      if (split) {
        // Adjacent updrafts feeding the same outflow.
        plume(0.702, 0.324, z + 0.08, 0.093, 0.123);
        plume(0.651, 0.516, z + 0.053, 0.092, 0.151);
      } else if (broad) {
        plume(0.296, 0.366, z + 0.06, 0.107, 0.137);
        plume(0.34, 0.552, z + 0.112, 0.126, 0.136);
      } else if (!isolated) {
        for (let i = 0; i < 4; i++) plume(0.78 - i * 0.033, 0.26 + i * 0.055, z + 0.16, range(0.045, 0.07));
      }
    } else {
      plume(x + lean, 0.591, z, 0.105 * width, 0.101);
      plume(x + lean + range(-0.057, 0.036), 0.711, z, 0.079, range(0.073, 0.119));
      if (broad) {
        for (const side of [-1, 1]) {
          const cx = x + side * range(0.149, 0.19);
          plume(cx, 0.383, z + 0.093, 0.123, 0.123);
          plume(cx + lean, 0.508, z + 0.024, 0.099, range(0.072, 0.156));
        }
        plume(x, 0.504, z + 0.173, 0.132, 0.152);
      } else if (split) {
        plume(0.702, 0.337, z + 0.185, 0.117, 0.105);
        plume(0.652, 0.469, z + 0.201, 0.094, range(0.11, 0.17));
        plume(0.81, 0.284, z + 0.057, 0.062, 0.073);
      } else if (!isolated) {
        plume(0.213, 0.346, z + 0.047, 0.087, range(0.082, 0.151));
        plume(0.683, 0.37, 0.584, 0.091, 0.09);
        plume(range(0.65, 0.746), range(0.421, 0.499), 0.572, 0.079, 0.105);
        plume(0.804, 0.292, 0.492, 0.066, 0.064);
        plume(x + lean + 0.125, 0.601, z + 0.026, 0.077, 0.069);
        plume(x + lean + 0.197, 0.637, z - 0.023, 0.047, 0.069);
        plume(0.541, 0.351, 0.633, 0.078, 0.065);
      }
    }
    if (isolated) {
      plume(0.237, 0.372, z + 0.098, 0.075, 0.106);
      plume(0.824, 0.27, z - 0.092, 0.062, 0.059);
      plume(0.727, range(0.344, 0.475), z + 0.12, 0.038, 0.035);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6 + phase;
      plume(
        x + Math.cos(a) * 0.178 * width,
        range(0.232, 0.321),
        z + Math.sin(a) * 0.205,
        range(0.057, 0.083),
        range(0.045, 0.089),
      );
    }
  } else {
    // Evaluate flared shelves by vertical column. A spiral corrugation curls up around the
    // supercell's wall cloud, whereas stacked mountain waves arch across the prevailing wind.
    const storm = shape === 'supercell';
    const layers = storm ? [4, 6, 4, 5][variant] : [3, 5, 4, 4][variant];
    const deck = [0.369, 0.259, 0.322, 0.298][variant];
    const inner = [0.158, 0.204, 0.249, 0.188][variant];
    const curl = [0.13, 0.076, 0.11, 0.086][variant];
    const skew = range(-0.075, 0.075);
    const depth = storm ? 0.95 : range(0.55, 0.82);
    const spacing = storm ? [0.111, 0.089, 0.102, 0.095][variant] : range(0.08, 0.108);
    for (let j = 0; j < layers; j++) {
      const radius = storm
        ? inner + j * ((0.42 - inner) / (layers - 1))
        : 0.425 - j * 0.067 + range(-0.019, 0.019);
      const centre = (storm ? deck : 0.365) + j * spacing;
      // Wind shear offsets successive layers. Bound its reach so a wide rim
      // never reaches a face of the volume even on a coarse phone grid.
      const cx = 0.5 + Math.max(-0.041, Math.min(0.041, skew * (j - 1.5) * 0.43));
      for (let z = 1; z < n - 1; z++) {
        const dz = (axes[z] - 0.5) / depth;
        for (let x = 1; x < n - 1; x++) {
          const dx = axes[x] - cx;
          const r = Math.sqrt(dx * dx + dz * dz);
          const a = Math.atan2(dz, dx);
          const wave = storm ? Math.sin(3 * a + phase - 10 * r + j * 0.82) : Math.sin(dx * 11 + dz * 7 + phase);
          const u = r / radius;
          const rim = 1 + wave * (storm ? curl : 0.038);
          if ((u - rim) * radius >= 0.03) continue;
          const y0 =
            centre +
            wave * (storm ? 0.022 : 0.011) * Math.min(1, u * 2) +
            (storm ? 0.032 * u : -0.052 * u * u) +
            dx * skew;
          const h = (storm ? 0.068 : 0.041) * Math.sqrt(Math.max(0, 1 - (u / rim) ** 2));
          const bevel = ((rim - u) * radius) / 0.06;
          const base = z * stride + x;
          for (
            let y = Math.max(1, Math.floor((y0 - h - 0.034) * n));
            y <= Math.min(n - 2, (y0 + h + 0.034) * n);
            y++
          ) {
            deposit(base + y * n, 0.5 + Math.min(bevel, (h - Math.abs(axes[y] - y0)) / 0.06));
          }
        }
      }
    }
    if (storm) {
      if (variant === 0) {
        // A narrow pendant funnel descends from the wall cloud.
        for (let i = 0; i < 10; i++) {
          const t = i / 9;
          puff(
            0.5 + Math.cos(phase + 2 * t) * t * 0.099,
            0.316 - 0.215 * t,
            0.5 + Math.sin(phase + 2 * t) * t * 0.099,
            0.12 - 0.097 * t,
            0.05,
          );
        }
      } else {
        for (let i = 0; i < 11; i++) {
          const a = (i * TAU) / 11;
          plume(0.5 + Math.cos(a) * 0.131, range(0.22, 0.293), 0.5 + Math.sin(a) * 0.136, range(0.037, 0.058));
        }
        plume(0.481, 0.222, 0.5, 0.089, 0.072);
      }
      if (variant === 2) {
        plume(0.654, 0.679, 0.512, 0.112, 0.099);
        plume(0.577, 0.741, 0.54, 0.091, 0.123);
      } else {
        plume(0.443, 0.709, 0.489, 0.083, 0.076);
      }
    }
  }
  return density;
}
