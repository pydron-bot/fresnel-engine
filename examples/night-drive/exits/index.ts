import { terminus } from '../ads/boards';
import type { PlaceBuilder, RouteService, QualityTier, Vec3d } from '../contract';
import { rotate, type Plan, type Place, type Packet, type Kit, type Rect } from './site';
export type { Place } from './site';

export function kitFor(number: string): Kit {
  if (['242', '240', '239', '247', '195', '208', '225', '130'].includes(number)) return 'town';
  if (['230', '218', '161', '159', '127', '100', '88'].includes(number)) return 'truck';
  const n = parseInt(number);
  if (n >= 284 || n <= 82 || [184, 185, 186].includes(n)) return 'city';
  return n >= 257 || [189, 156, 129].includes(n) ? 'suburb' : 'country';
}
export function planFor(route: RouteService, id: string, tier: QualityTier): Plan {
  const exit = route.getExit(id.includes('-') ? id : id + '-wb');
  if (!exit || !exit.number) throw new Error('No numbered exit ' + id);
  const off = exit.ramps.map((r) => route.getRamp(r)).find((r) => r?.kind === 'off');
  const end = route.sample(
    off
      ? { way: off.id, s: off.length, offset: 0 }
      : { way: exit.way, s: exit.s + (exit.way === 'wb' ? 360 : -360), offset: exit.way === 'wb' ? 40 : -40 },
  );
  const f = route.sample({ way: exit.way, s: exit.s + (exit.way === 'wb' ? 360 : -360), offset: 0 });
  return {
    exitId: exit.id,
    kit: exit.number === terminus && exit.way === 'wb' ? 'arrival' : kitFor(exit.number),
    origin: end.position,
    yaw: f.heading + Math.PI / 2,
    tier,
  };
}

export function createPlaceBuilder(
  route: RouteService,
): Omit<PlaceBuilder, 'build'> & { build(id: string, tier: QualityTier): Promise<Place> } {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let serial = 0,
    closed = false;
  const jobs = new Map<number, { resolve: (p: Place) => void; reject: (e: Error) => void }>();
  function dispose() {
    closed = true;
    worker.terminate();
    for (const job of jobs.values()) job.reject(new Error('Place builder stopped'));
    jobs.clear();
  }
  worker.onerror = dispose;
  worker.onmessage = ({ data }: { data: { id: number; packet: Packet; error?: string } }) => {
    const job = jobs.get(data.id);
    jobs.delete(data.id);
    if (!job) return;
    if (data.error) job.reject(new Error(data.error));
    else {
      const p = data.packet;
      job.resolve({
        ...p,
        dispose() {
          // No GPU ownership here. Relinquish the host-side worker buffers after view disposal.
          for (const b of p.transferables) if (b.byteLength) structuredClone(b, { transfer: [b] });
        },
      });
    }
  };
  return {
    dispose,
    supportedExits: route
      .exitsInRange(0, route.length)
      .filter((e) => e.number)
      .map((e) => e.id),
    build(id: string, tier: QualityTier) {
      return new Promise<Place>((resolve, reject) => {
        if (closed) throw new Error('Place builder stopped');
        const plan = planFor(route, id, tier),
          key = ++serial;
        jobs.set(key, { resolve, reject });
        worker.postMessage({ id: key, plan });
      });
    },
  };
}

export function lotPoint(p: Place, world: Vec3d) {
  return rotate([world[0] - p.origin[0], world[1] - p.origin[1], world[2] - p.origin[2]], -p.lot.yaw);
}
function inside(r: Rect, x: number, z: number, expand: number) {
  return Math.abs(x - r[0]) <= r[2] + expand && Math.abs(z - r[1]) <= r[3] + expand;
}
/** Test a collision disc. Long vehicles can sample several along their spine. */
export function canDrive(p: Place, world: Vec3d, radius = 1) {
  const [x, , z] = lotPoint(p, world);
  return inside(p.lot.boundary, x, z, -radius) && !p.lot.solid.some((r) => inside(r, x, z, radius));
}
/** Holding the fill control while stopped alongside a pump delivers 0.7 litres per second. */
export function refuel(p: Place, world: Vec3d, speed: number, litres: number, capacity: number, seconds: number) {
  const [x, y, z] = lotPoint(p, world);
  if (!(Math.abs(speed) < 0.2 && Math.abs(y) < 2 && seconds > 0 && capacity > litres && canDrive(p, world, 0.85)))
    return litres;
  return p.lot.pumps.some((r) => inside(r, x, z, 0)) ? Math.min(capacity, litres + seconds * 0.7) : litres;
}
