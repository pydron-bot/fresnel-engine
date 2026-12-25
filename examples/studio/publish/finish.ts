type Position = { x: number; z: number };

/** A frame may cover multiple simulation ticks. Test the intersection at the gate, even if both endpoints missed. */
export function crossedFinish(
  finish: { position: number[]; scale: number[] },
  from: Position | undefined,
  to: Position,
) {
  const [x, , z] = finish.position;
  const width = finish.scale[0] / 2;
  if (Math.abs(to.z - z) <= 1 && Math.abs(to.x - x) <= width) return true;
  if (!from || to.z === from.z) return false;
  const t = (z - from.z) / (to.z - from.z);
  return t >= 0 && t <= 1 && Math.abs(from.x + (to.x - from.x) * t - x) <= width;
}
