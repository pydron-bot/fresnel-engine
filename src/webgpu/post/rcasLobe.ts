/** The arithmetic {@link rcasLobe} needs, on numbers or on shader nodes. */
export interface RcasMath<T> {
  min(a: T, b: T): T;
  max(a: T, b: T): T;
  add(a: T, b: T): T;
  mul(a: T, b: T): T;
  div(a: T, b: T): T;
  of(v: number): T;
}
/**
 * How far (≤ 0) one channel of a pixel `e` can be sharpened against its four neighbours before the result would leave
 * 0 … 1: `(e + w·(b + d + f + h)) / (1 + 4w)` stays inside for any w from here up to 0.
 */
export function rcasLobe<T>(m: RcasMath<T>, e: T, b: T, d: T, f: T, h: T): T {
  const least = m.min(m.min(b, d), m.min(f, h)), most = m.max(m.max(b, d), m.max(f, h));
  const minus = m.of(-1);
  const toBlack = m.div(m.min(least, e), m.max(m.mul(most, m.of(4)), m.of(1e-4)));
  // Below 0 by its nature: the bound keeps it off 0, on its own side.
  const toWhite = m.div(m.add(m.of(1), m.mul(m.max(most, e), minus)), m.min(m.add(m.mul(least, m.of(4)), m.of(-4)), m.of(-1e-4)));
  return m.max(m.mul(toBlack, minus), toWhite);
}
