/** Where a car radio loses its station: under a hill. */

interface Prop { kind: string; x: number; z: number }

/** Metres in from the mouth the signal takes to go, and out from it where it starts to. */
const FADE = 45, REACH = 16;

const nearSegment = (x: number, z: number, ax: number, az: number, bx: number, bz: number): { off: number; in: number } => {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
  const along = Math.max(0, Math.min(len, ((x - ax) * dx + (z - az) * dz) / len));
  return { off: Math.hypot(x - ax - (dx * along) / len, z - az - (dz * along) / len), in: Math.min(along, len - along) };
};

/**
 * Signal at a point, 1 clear to 0 gone: along the line between two portals that belong together (up to 600 m apart),
 * and right in the mouth of a portal that leads off the map.
 */
export function radioSignal(map: { props?: readonly Prop[] }): (x: number, z: number) => number {
  const bores: [number, number, number, number][] = [];
  const portals = (map.props ?? []).filter((p) => p.kind === 'tunnel_portal');
  const alone = new Set(portals);
  for (const p of portals) {
    if (!alone.has(p)) continue;
    const mate = [...alone].filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 600).sort((q, r) => Math.hypot(q.x - p.x, q.z - p.z) - Math.hypot(r.x - p.x, r.z - p.z))[0];
    if (!mate) continue;
    alone.delete(p);
    alone.delete(mate);
    bores.push([p.x, p.z, mate.x, mate.z]);
  }
  if (!bores.length && !alone.size) return () => 1;
  return (x, z) => {
    let signal = 1;
    for (const [ax, az, bx, bz] of bores) {
      const n = nearSegment(x, z, ax, az, bx, bz);
      if (n.off < 9) signal = Math.min(signal, 1 - Math.min(1, n.in / FADE));
    }
    for (const p of alone) signal = Math.min(signal, 0.25 + (0.75 * Math.min(REACH, Math.hypot(p.x - x, p.z - z))) / REACH);
    return signal;
  };
}
