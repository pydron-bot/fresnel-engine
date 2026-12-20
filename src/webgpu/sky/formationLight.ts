/**
 * A light field in formation space. All distances are fractions of the cube width.
 * R = sculpted density, G = sun visibility (soft extinction), B = overhead visibility,
 * A = indirect radiance from two orders of angular transport. Independent of the eye.
 */
export function bakeFormationLight(
  density: Float32Array,
  n: number,
  sun: readonly number[],
  out: Uint8Array,
): void {
  // Sweep from the sun-facing side along the dominant axis. For every point, the
  // previous slice already contains the full remaining integral toward the sun.
  const step = [1, n, n * n];
  const ax = Math.abs(sun[0]) > Math.abs(sun[1]) ? 0 : 1;
  const a = Math.abs(sun[ax]) > Math.abs(sun[2]) ? ax : 2,
    b = (a + 1) % 3,
    c = (a + 2) % 3;
  const k = Math.max(1e-6, Math.abs(sun[a]));
  const db = sun[b] / k,
    dc = sun[c] / k;
  const fb = Math.abs(db),
    fc = Math.abs(dc);
  const sb = step[b] * Math.sign(db),
    sc = step[c] * Math.sign(dc);
  const prev = new Float32Array(n * n),
    lit = new Float32Array(n ** 3);
  const scratch = new Float32Array(n ** 3);
  const tau = 11 / (k * n);
  for (let slice = 0; slice < n; slice++) {
    const ia = (sun[a] > 0 ? n - 1 - slice : slice) * step[a];
    for (let z = 0; z < n; z++) {
      const row = ia + z * step[c];
      const hasZ = z + Math.sign(dc) >= 0 && z + Math.sign(dc) < n;
      for (let x = 0; x < n; x++) {
        const i = row + x * step[b];
        const hasX = x + Math.sign(db) >= 0 && x + Math.sign(db) < n;
        const p = i + step[a] * Math.sign(sun[a]);
        const v =
          slice === 0
            ? 0
            : (scratch[p] * (1 - fb) + (hasX ? scratch[p + sb] * fb : 0)) * (1 - fc) +
              (hasZ ? (scratch[p + sc] * (1 - fb) + (hasX ? scratch[p + sc + sb] * fb : 0)) * fc : 0);
        // Approximate the mean remaining density after edge erosion.
        const d = Math.max(0, density[i] - 0.22) * 1.28;
        scratch[i] = v + d;
        const transmission = v + d === 0 ? 1 : Math.exp(-(v + 0.5 * d) * tau);
        out[4 * i] = Math.round(255 * density[i]);
        out[4 * i + 1] = Math.round(255 * transmission);
        lit[i] = transmission;
      }
    }
  }
  for (let y = n - 1; y >= 0; y--)
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const i = x + y * n + z * n * n;
        const column = (prev[x + z * n] += Math.max(0, density[i] - 0.2));
        out[4 * i + 2] = column === 0 ? 255 : Math.round(255 * Math.exp((-column * 9) / n));
      }
  // Integrate incoming energy along the six principal directions. Dense
  // droplets exchange more light, thin edges scatter less. Use the byte
  // density as a LUT index so each order needs no per-voxel exponentials.
  const alpha = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const mass = Math.max(0, i / 255 - 0.22) * 1.28;
    alpha[i] = 1 - Math.exp((-17 * mass) / n);
  }
  const row = new Float32Array(n);
  const spread = Math.exp(-7 / n);
  // After a first, sun-biased order, scatter again with a broader lobe.
  for (let order = 0; order < 2; order++) {
    const source = order === 0 ? lit : scratch;
    const dest = order === 0 ? scratch : lit;
    for (const sign of [1, -1]) {
      // March all three axes simultaneously. Sliding flux buffers store only
      // the previous row and slice. The two passes visit opposite octants.
      const bias = sign * (order === 0 ? 0.55 : 0.13);
      const wx = (1 - bias * sun[0]) / 6;
      const wy = (1 - bias * sun[1]) / 6;
      const wz = (1 - bias * sun[2]) / 6;
      prev.fill(0);
      let i = sign === 1 ? 0 : source.length - 1;
      for (let z = 0; z < n; z++) {
        row.fill(0);
        let j = 0;
        for (let y = 0; y < n; y++) {
          let fx = 0;
          for (let x = 0; x < n; x++, i += sign, j++) {
            const fy = row[x],
              fz = prev[j];
            const incoming = fx * wx + fy * wy + fz * wz;
            const a = alpha[out[4 * i]],
              emitted = a * source[i];
            const carry = (1 - a) * spread;
            fx = fx * carry + emitted;
            row[x] = fy * carry + emitted;
            prev[j] = fz * carry + emitted;
            const value = incoming * (1 - 0.5 * a) + 0.5 * emitted * (wx + wy + wz);
            dest[i] = sign === 1 ? value : dest[i] + value;
          }
        }
      }
    }
  }
  for (let i = 0; i < lit.length; i++) out[4 * i + 3] = Math.min(255, Math.round(400 * scratch[i] + 220 * lit[i]));
}
