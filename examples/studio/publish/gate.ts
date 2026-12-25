/** The goal of a published game: an object named Finish, as a line across the way. */
export interface Spot {
  x: number;
  z: number;
}
/** Close enough to the line counts, so a gate may stand against a wall. Metres. */
const NEAR = 1.5;

/**
 * Has somebody who went from `from` to `to` reached the gate? The way between counts, too: on a slow device a fast car
 * is on one side in one picture and well past it in the next.
 */
export function reached(
  gate: { position: readonly number[]; scale: readonly number[]; rotation: readonly number[] },
  from: Spot,
  to: Spot,
): boolean {
  const half = gate.scale[0] / 2;
  const turn = 2 * Math.atan2(gate.rotation[1], gate.rotation[3]);
  const cos = Math.cos(turn),
    sin = Math.sin(turn);
  /** Along the gate, and through it. */
  const local = (p: Spot) => {
    const x = p.x - gate.position[0],
      z = p.z - gate.position[2];
    return [x * cos - z * sin, x * sin + z * cos];
  };
  const [ax, az] = local(from),
    [bx, bz] = local(to);
  if (Math.abs(bz) <= NEAR && Math.abs(bx) <= half) return true;
  if (az * bz >= 0) return false;
  return Math.abs(ax + ((bx - ax) * az) / (az - bz)) <= half;
}
