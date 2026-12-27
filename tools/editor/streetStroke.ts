/** Use the same spacing for a tap, a freehand sample and a finger lift in both street editors. */
export function strokePoint<T extends { x: number; z: number }>(points: T[], p: T, phase: 'down' | 'move' | 'up') {
  if (points.length >= 128) return;
  const q = points.at(-1),
    d = q ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity;
  if (phase === 'down' ? d >= 1 : d > (phase === 'move' ? 7 : 3)) points.push(p);
}
