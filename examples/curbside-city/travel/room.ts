/**
 * Is there memory for two places at once? The next one is built while the last still plays (`nextPlace.ts`), so for a
 * minute the page holds both. A browser says roughly how much memory the device has, or nothing at all (Safari,
 * Firefox); three counts what its textures and buffers take. A device too small for both, or a place too large, goes
 * the old way: one after the other.
 *
 * What counts is the device, not the picture: an iPhone set to High once passed for a computer here, was given room for
 * two High towns, and iOS closed the game on the road between them.
 *
 * And a phone whose browser won't say (every iPhone) never holds two. What three counts is less than half of what a town
 * takes: with its shapes, code and sound, one is some 400 MB and two together 660, and an iPhone closed the page on the
 * second crossing (0.118.0, 0.118.1), with only a jump back to the title to show for it.
 */
import { detectDevice, type DeviceInfo } from '../../../src/index';
import type { GamePipeline } from '../../../src/webgpu';

const MB = 1024 * 1024;

/** What two places may take on the GPU together, MB, by the device's memory in GB (`null`: the browser won't say). */
export function mostForTwo(deviceGB: number | null, phone: boolean, tablet = false): number {
  if (deviceGB === null) return phone ? 420 : tablet ? 900 : 1600;
  if (deviceGB <= 2) return 0;
  if (deviceGB <= 4) return phone ? 420 : 900;
  return phone ? 700 : 2400;
}

/** Room for a place about as large as the one that takes `bytes` now, beside it? */
export function roomFor(bytes: number, deviceGB: number | null, phone: boolean, tablet = false): boolean {
  return (bytes * 2) / MB <= mostForTwo(deviceGB, phone, tablet);
}

/** `device`: for tests. */
export function roomForTwo(pipeline: Pick<GamePipeline, 'tier' | 'renderer'>, device: Pick<DeviceInfo, 'isPhone' | 'isIPad'> = detectDevice()): boolean {
  const said = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (device.isPhone && said === undefined) return false;
  const { total } = pipeline.renderer.info.memory as { total?: number };
  return roomFor(total ?? 0, said ?? null, device.isPhone || pipeline.tier === 'phone' || pipeline.tier === 'low', device.isIPad);
}
