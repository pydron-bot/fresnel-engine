import { SeededRandom } from '../core/random';

export type CopyVariation = { tint: string; brightness: number; wear: number };
export type VariationSettings = { palette: string[]; amount: number; seed: number; wear: number };
const unit = (x: number) => Number.isFinite(x) && x >= 0 && x <= 1;
const color = (v: string) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export function validateCopy(v: CopyVariation) {
  if (
    !v ||
    !color(v.tint) ||
    !Number.isFinite(v.brightness) ||
    v.brightness < 0 ||
    v.brightness > 2 ||
    !unit(v.wear)
  )
    throw Error('Invalid copy finish');
}

/** Stable per ID and independent of selection order, tile residency or camera. */
export function copyVariation(id: string, s: VariationSettings): CopyVariation {
  if (
    !Number.isInteger(s.seed) ||
    s.seed < 0 ||
    s.seed > 0xffffffff ||
    !unit(s.amount) ||
    !unit(s.wear) ||
    !Array.isArray(s.palette) ||
    !s.palette.length ||
    !s.palette.every(color)
  )
    throw Error('Invalid variation settings');
  let state = s.seed;
  for (let i = 0; i < id.length; i++) state = Math.imul(state ^ id.charCodeAt(i), 16777619);
  const random = new SeededRandom(state);
  const hex = s.palette[Math.floor(random.next() * s.palette.length)];
  const tint = hex.replace(/[\da-f]{2}/gi, (p) =>
    Math.round(255 + (parseInt(p, 16) - 255) * s.amount)
      .toString(16)
      .padStart(2, '0'),
  );
  return { tint, brightness: 1 + s.amount * random.range(-0.28, 0.28), wear: s.wear * random.next() };
}
