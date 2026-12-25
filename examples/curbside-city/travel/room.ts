/**
 * Is there memory for two places at once? The next one is built while the last still plays (`nextPlace.ts`), so for a
 * minute the page holds both. A browser says roughly how much memory the device has, or nothing at all (Safari,
 * Firefox); three counts what its textures and buffers take. A device too small for both, or a place too large, goes
 * the old way: one after the other.
 */
import type { GamePipeline } from '../../../src/webgpu';

const MB = 1024 * 1024;

/** What two places may take on the GPU together, MB, by the device's memory in GB (`null`: the browser won't say). */
export function mostForTwo(deviceGB: number | null, phone: boolean): number {
  if (deviceGB === null) return phone ? 420 : 1600;
  if (deviceGB <= 2) return 0;
  if (deviceGB <= 4) return phone ? 420 : 900;
  return phone ? 700 : 2400;
}

/** Room for a place about as large as the one that takes `bytes` now, beside it? */
export function roomFor(bytes: number, deviceGB: number | null, phone: boolean): boolean {
  return (bytes * 2) / MB <= mostForTwo(deviceGB, phone);
}

export function roomForTwo(pipeline: GamePipeline): boolean {
  const said = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const { total } = pipeline.renderer.info.memory as { total?: number };
  return roomFor(total ?? 0, said ?? null, pipeline.tier === 'phone' || pipeline.tier === 'low');
}
