/** Fixed, centered 40 m patch. Row order follows PlaneGeometry rotated -90 degrees about X. */
export const span = 40,
  segments = 64,
  stride = segments + 1,
  count = stride ** 2;
export interface Landscape {
  heights: number[];
  paint: number[];
}
export function flatPatch(): Landscape {
  return { heights: Array(count).fill(-0.5), paint: Array(count).fill(-1) };
}
export function validateLandscape(t: Landscape) {
  if (
    !t ||
    !Array.isArray(t.heights) ||
    !Array.isArray(t.paint) ||
    t.heights.length !== count ||
    t.paint.length !== count ||
    t.heights.some((v) => !Number.isFinite(v) || v < -12 || v > 12) ||
    t.paint.some((c) => !Number.isInteger(c) || c < -1 || c > 0xffffff)
  )
    throw Error('Invalid terrain patch');
}
export function groundAt(t: Landscape | undefined, x: number, z: number) {
  if (!t || Math.max(Math.abs(x), Math.abs(z)) > span / 2) return -0.5;
  const gx = (x / span + 0.5) * segments,
    gz = (z / span + 0.5) * segments;
  const ix = Math.min(segments - 1, Math.floor(gx)),
    iz = Math.min(segments - 1, Math.floor(gz));
  const dx = gx - ix,
    dz = gz - iz,
    i = iz * stride + ix;
  const a = t.heights[i],
    b = t.heights[i + stride],
    c = t.heights[i + stride + 1],
    d = t.heights[i + 1];
  // Same b-d diagonal as the rendered mesh, including sloped cells.
  return dx + dz <= 1 ? a + (d - a) * dx + (b - a) * dz : c + (b - c) * (1 - dx) + (d - c) * (1 - dz);
}
export type Brush = 'raise' | 'lower' | 'flatten' | 'smooth' | 'paint';
export function stamp(t: Landscape, mode: Brush, x: number, z: number, radius: number, target: number) {
  if (![x, z, radius, target].every(Number.isFinite) || radius < 0.5 || radius > 8) throw Error('Invalid brush');
  const step = span / segments,
    old = mode === 'smooth' ? t.heights.slice() : t.heights;
  for (let row = 0; row <= segments; row++)
    for (let col = 0; col <= segments; col++) {
      const d = Math.hypot(col * step - span / 2 - x, row * step - span / 2 - z);
      if (d > radius) continue;
      const i = row * stride + col;
      if (mode === 'paint') {
        t.paint[i] = target;
        continue;
      }
      const blend = 0.5 + 0.5 * Math.cos((Math.PI * d) / radius);
      const v = old[i];
      const delta =
        mode === 'smooth'
          ? (old[i - (col ? 1 : 0)] +
              old[i + (col < segments ? 1 : 0)] +
              old[i - (row ? stride : 0)] +
              old[i + (row < segments ? stride : 0)]) /
              4 -
            v
          : mode === 'flatten'
            ? target - v
            : mode === 'raise'
              ? 0.3
              : -0.3;
      t.heights[i] = Math.max(-12, Math.min(12, Math.round((v + delta * blend) * 1000) / 1000));
    }
}
