import type { RouteService, RampDef } from '../night-drive/contract';
import type { Ground } from '../../src/experimental/townPlan';

export const exit = '195-wb';

/** x is distance past the off-ramp tip along the westbound road, z is offset to its right.
 * Stay in the surveyed strip. Night Drive clamps wider queries to the last measured column. */
export function exitLand(service: RouteService) {
  const junction = service.getExit(exit)!;
  function ramp(kind: RampDef['kind']) {
    const r = junction.ramps.map((id) => service.getRamp(id)!).find((r) => r.kind === kind)!;
    const station = kind === 'off' ? r.anchorS + r.length : r.anchorS;
    const frame = service.sample({ way: 'wb', s: station, offset: 0 });
    const end = service.sample({ way: r.id, s: r.length, offset: 0 }).position;
    const offset = (end[0] - frame.position[0]) * frame.right[0] + (end[2] - frame.position[2]) * frame.right[2];
    return { station, offset, end, length: r.length };
  }
  const off = ramp('off'),
    on = ramp('on');
  const road = (x: number, z = 0) => service.sample({ way: 'wb', s: off.station + x, offset: z });
  const turn = on.station - off.station;
  // The paired ramps in RouteService flare quadratically. Reserve both, including the shoulder.
  function rampOffset(x: number) {
    const entry = x < turn;
    const r = entry ? off : on;
    const u = entry ? 1 + x / r.length : 1 - (x - turn) / r.length;
    if (u < 0 || u > 1) return undefined;
    const start = road(x).lanes * 1.83 + 1.8;
    return start + (r.offset - start) * u * u;
  }
  const ground: Ground = {
    entry: { x: 0, z: off.offset, y: off.end[1] },
    height(x, z) {
      if (Math.abs(z) > 80) throw new RangeError('Outside the route survey');
      return road(x).position[1] + service.groundOffsetY('wb', off.station + x, z);
    },
    margin(x) {
      return Math.max(14, (rampOffset(x) ?? 0) + 5);
    },
    project(x, z) {
      const p = road(x, z).position;
      return [p[0] - off.end[0], p[2] - off.end[2]];
    },
  };
  return { ground, road, rampOffset, turn, station: off.station };
}
