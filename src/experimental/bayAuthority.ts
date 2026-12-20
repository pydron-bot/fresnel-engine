/** Planar presence limits. Time is measured by the receiver, in monotonic milliseconds. */
export const BAY_MOVEMENT_MPS = 36;
export const BAY_MOVEMENT_BURST_M = 6;

export interface BayAuthorityReceipt {
  readonly x: number;
  readonly z: number;
  /** Monotonic within one connection. */
  readonly sequence: number;
  /** True when the requested displacement exceeded the available distance. */
  readonly limited: boolean;
  /** True only for the first receipt after restoring a previous position. */
  readonly resumed: boolean;
}

/**
 * One receiver per connection. The relay validates the wire format and world bounds separately.
 * The first packet establishes time only. Disconnecting cannot bank additional distance.
 */
export function createBayAuthority(previous?: Pick<BayAuthorityReceipt, 'x' | 'z'>) {
  let x = previous?.x ?? 0,
    z = previous?.z ?? 0;
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw RangeError('Invalid starting position');
  let credit = 0,
    last: number | undefined,
    sequence = 0;
  return {
    accept(request: { x: number; z: number }, nowMs: number): BayAuthorityReceipt {
      const dx = request.x - x,
        dz = request.z - z;
      const distance = Math.hypot(dx, dz);
      if (
        !Number.isFinite(distance) ||
        !Number.isFinite(nowMs) ||
        nowMs < 0 ||
        (last !== undefined && nowMs < last)
      )
        throw RangeError('Invalid position or monotonic time');
      const resumed = !!previous && last === undefined;
      credit = Math.min(BAY_MOVEMENT_BURST_M, credit + ((nowMs - (last ?? nowMs)) * BAY_MOVEMENT_MPS) / 1000);
      last = nowMs;
      const limited = distance > credit;
      if (limited) {
        const fraction = credit / distance;
        x += fraction * dx;
        z += fraction * dz;
        credit = 0;
      } else {
        x = request.x;
        z = request.z;
        credit -= distance;
      }
      return { x, z, limited, resumed, sequence: ++sequence };
    },
  };
}
