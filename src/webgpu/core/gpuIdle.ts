import type * as THREE from 'three/webgpu';

interface Backend {
  device?: { queue?: { onSubmittedWorkDone?(): Promise<void> } };
  gl?: WebGL2RenderingContext;
}
/** How often a WebGL fence is looked at, ms, and for how long at most. */
const LOOK_EVERY = 4;
const LOOK_FOR = 60_000;

/** Resolves when the GPU has finished what was submitted so far, on either renderer; at once where it can't tell. */
export async function gpuIdle(renderer: THREE.WebGPURenderer): Promise<void> {
  const { device, gl } = renderer.backend as unknown as Backend;
  if (device) {
    // (Rejected: the device is lost, and there is nothing to wait for.)
    await device.queue?.onSubmittedWorkDone?.().catch(() => undefined);
    return;
  }
  const fence = gl?.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!gl || !fence) return;
  gl.flush();
  const until = performance.now() + LOOK_FOR;
  // (A browser lets a page see a fence passed only in a later task.)
  do await new Promise<void>((r) => setTimeout(r, LOOK_EVERY));
  while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < until);
  gl.deleteSync(fence);
}
