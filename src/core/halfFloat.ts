/** A number as a 16-bit float, bit for bit as three.js' `DataUtils.toHalfFloat` packs it, for code that runs without three.js. */
const base = new Uint16Array(512), shift = new Uint8Array(512), float = new Float32Array(1), bits = new Uint32Array(float.buffer);
for (let i = 0; i < 256; i++) {
  const e = i - 127;
  // Too small, a small one without a leading 1, an ordinary one, too large, and not a number.
  const [b, s] = e < -27 ? [0, 24] : e < -14 ? [0x400 >> (-e - 14), -e - 1] : e <= 15 ? [(e + 15) << 10, 13] : e < 128 ? [0x7c00, 24] : [0x7c00, 13];
  base[i] = b;
  base[i | 256] = b | 0x8000;
  shift[i] = shift[i | 256] = s;
}
/** What lies outside ±65504 becomes that. */
export function toHalfFloat(value: number): number {
  float[0] = Math.min(65504, Math.max(-65504, value));
  const f = bits[0], e = f >>> 23;
  return base[e] + ((f & 0x7fffff) >> shift[e]);
}
