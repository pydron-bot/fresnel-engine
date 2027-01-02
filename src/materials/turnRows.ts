/** The rows of a square RGBA picture in the other order, in place. */
export function turnRows(rgba: Uint8Array, size: number): void {
  const n = size * 4, keep = new Uint8Array(n);
  for (let a = 0, b = size - 1; a < b; a++, b--) {
    keep.set(rgba.subarray(a * n, (a + 1) * n));
    rgba.copyWithin(a * n, b * n, (b + 1) * n);
    rgba.set(keep, b * n);
  }
}
