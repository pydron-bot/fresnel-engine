import type { WebGPURenderer } from 'three/webgpu';

/** Keep the original phone pixel limit on both axes together. Never stretch a fixed portrait buffer to landscape. */
export function fitCanvas(renderer: WebGPURenderer, phone: boolean, measuring: boolean) {
  const limit = phone ? 1.5 : 2;
  const area = phone && !measuring ? Math.sqrt((390 * 844) / (innerWidth * innerHeight)) : 1;
  const ratio = Math.min(devicePixelRatio || 1, limit) * Math.min(1, area);
  // CSS owns the displayed size. A fixed landscape width can otherwise keep
  // the mobile layout viewport wide after a second rotation into portrait.
  renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
}
