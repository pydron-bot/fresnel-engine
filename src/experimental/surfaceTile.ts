/** Seamless material channels. Base colour is sRGB. Normal and roughness are linear. */
export type SurfaceFinish = 'granite' | 'asphalt' | 'cedar';
export function surfaceTile(finish: SurfaceFinish, size = 128) {
  if (!Number.isInteger(size) || size < 32 || size > 512 || size & (size - 1))
    throw RangeError('Use a power of two from 32 to 512');
  const pixels = size * size;
  const color = new Uint8Array(pixels * 4),
    normal = new Uint8Array(pixels * 4),
    roughness = new Uint8Array(pixels * 4);
  const height = new Float32Array(pixels);
  const frac = (n: number) => n - Math.floor(n);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  function hash(x: number, y: number) {
    let n = Math.imul(x + 71, 0x391da43b) ^ Math.imul(y + 135, 0x589965cd);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
  }
  function field(u: number, v: number, f: number) {
    const x = Math.floor(u * f),
      y = Math.floor(v * f),
      r = smooth(frac(u * f));
    const row = (j: number) => mix(hash(x, j), hash((x + 1) % f, j), r);
    return mix(row(y), row((y + 1) % f), smooth(frac(v * f)));
  }
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size,
        v = (y + 0.5) / size,
        i = y * size + x;
      const grain = hash(x, y),
        cloud = field(u, v, 4) * 0.68 + field(u, v, 8) * 0.32;
      let light = 0.74 + 0.25 * grain,
        rough = 0.45 + 0.5 * cloud,
        h = grain * 0.035;
      if (finish === 'granite') {
        const row = Math.floor(v * 8),
          column = u * 4 + (row % 2) * 0.5;
        const joint = Math.min(frac(column) * 2, (1 - frac(column)) * 2, frac(v * 8), 1 - frac(v * 8));
        const top = smooth(Math.min(1, joint * 16));
        const slab = hash(Math.floor(column) % 4, row);
        light = (0.82 + 0.09 * grain + 0.09 * slab) * (0.71 + 0.29 * top);
        rough = 0.73 + 0.24 * cloud;
        h = top * 0.35 + grain * 0.018;
      } else if (finish === 'cedar') {
        const rings = Math.sin(Math.PI * 2 * (18 * v + 1.2 * cloud));
        light = 0.87 + 0.074 * rings + 0.05 * grain;
        h = rings * 0.018 + grain * 0.016;
        rough = 0.82 + 0.13 * rings;
      } else {
        // Broader, smoother depressions hold water between exposed stones.
        const pool = smooth(Math.min(1, Math.max(0, (cloud - 0.36) * 3)));
        rough = 0.28 + 0.7 * pool;
        light *= 0.91 + 0.09 * pool;
        h *= pool + 0.3;
      }
      height[i] = h;
      color.set([byte(light), byte(light), byte(light), 255], i * 4);
      roughness.set([255, byte(rough), 255, 255], i * 4);
    }
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = at(x - 1, y) - at(x + 1, y),
        dy = at(x, y - 1) - at(x, y + 1);
      const length = Math.hypot(dx, dy, 1);
      normal.set(
        [byte(0.5 + (0.5 * dx) / length), byte(0.5 + (0.5 * dy) / length), byte(0.5 + 0.5 / length), 255],
        (y * size + x) * 4,
      );
    }
  return { color, normal, roughness, size };
}
