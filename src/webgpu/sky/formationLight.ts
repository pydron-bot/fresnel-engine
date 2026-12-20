/**
 * A light field in formation space. All distances are fractions of the cube width.
 * R = sculpted density, G = sun visibility (soft extinction), B = overhead visibility,
 * A = neighbourhood of directly illuminated droplets. Independent of the eye.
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
        const transmission = Math.exp(-(v + 0.5 * d) * tau);
        out[4 * i] = Math.round(255 * density[i]);
        out[4 * i + 1] = Math.round(255 * transmission);
        lit[i] = transmission * d;
      }
    }
  }
  for (let y = n - 1; y >= 0; y--)
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const i = x + y * n + z * n * n;
        const column = (prev[x + z * n] += Math.max(0, density[i] - 0.2));
        out[4 * i + 2] = Math.round(255 * Math.exp((-column * 9) / n));
      }
  // Diffuse the exposed surface energy along all three axes. Separable
  // exponential kernels approximate a broad scatter lobe at linear cost.
  const f = 1 - Math.exp(-24 / n);
  for (const stride of step) {
    const span = stride * n;
    for (let base = 0; base < lit.length; base += span)
      for (let line = base; line < base + stride; line++) {
        let avg = 0;
        for (let i = line; i < line + span; i += stride) lit[i] = avg += f * (lit[i] - avg);
        avg = 0;
        for (let i = line + span - stride; i >= line; i -= stride) lit[i] = avg += f * (lit[i] - avg);
      }
  }
  for (let i = 0; i < lit.length; i++) out[4 * i + 3] = Math.min(255, Math.round(lit[i] * 610));
}
