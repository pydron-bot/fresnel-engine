/**
 * Radio stations along a road: how well one comes in at a place. Clear near its mast, then hills begin to take it, then
 * it comes and goes with every few meters, then it is gone. Pure and the same every time at the same place: driving
 * back brings it back.
 */
export interface Transmitter {
  /** Where along the road its mast is, m. */
  at: number;
  /** How far it is heard at all, m. */
  range: number;
}

const hash = (n: number): number => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Smooth noise 0..1 along a line. */
function noise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const k = f * f * (3 - 2 * f);
  return hash(i) + (hash(i + 1) - hash(i)) * k;
}

/** 1 clear, 0 nothing but static. */
export function reception(mast: Transmitter, at: number): number {
  const d = Math.abs(at - mast.at) / mast.range;
  if (d >= 1.05) return 0;
  // Full to 60% of the way out, then down to nothing at the edge.
  const base = 1 - Math.max(0, d - 0.6) / 0.4;
  const fringe = Math.max(0, Math.min(1, (d - 0.5) / 0.35));
  const seed = mast.at * 0.0137;
  // Hills and valleys half a mile long, and the flutter of a weak signal, a few meters long.
  const hills = (noise(at / 700 + seed) - 0.6) * 0.75;
  const flutter = (noise(at / 9 + seed) - 0.6) * 0.45 * fringe;
  return Math.max(0, Math.min(1, base + (hills + flutter) * fringe));
}

/** The one that comes in best at `at`: its index, or -1 with nothing there. */
export function clearest(masts: readonly Transmitter[], at: number): number {
  let best = -1;
  let most = 0.02;
  for (let i = 0; i < masts.length; i++) {
    const r = reception(masts[i], at) + Math.max(0, 1 - Math.abs(at - masts[i].at) / masts[i].range) * 0.01;
    if (r > most) {
      most = r;
      best = i;
    }
  }
  return best;
}
