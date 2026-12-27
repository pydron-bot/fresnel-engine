import type { WebGPURenderer } from 'three/webgpu';
import { RendererRecovery, recoveryStores } from '../../src/core/rendererRecovery';

// Three ignores device.destroy(), even when a different owner destroyed the device.
// Observe that promise too. A pooled renderer may be lost between editor visits.
const observed = new WeakMap<WebGPURenderer, { lost: boolean; notify?: () => void }>();
export function observeLoss(renderer: WebGPURenderer, discard: () => void) {
  const state: { lost: boolean; notify?: () => void } = { lost: false };
  observed.set(renderer, state);
  const lost = () => {
    if (state.lost) return;
    state.lost = true;
    discard();
    state.notify?.();
  };
  renderer.onDeviceLost = lost;
  const backend = renderer.backend as { device?: { lost: Promise<unknown> } };
  void backend.device?.lost.then(lost);
}

export function restoreView(
  key: string,
  parent: HTMLElement,
  replace: (old: WebGPURenderer) => Promise<WebGPURenderer | undefined>,
) {
  let current: WebGPURenderer;
  let closed = false;
  const status = document.createElement('button');
  status.style.cssText =
    'position:absolute;left:50%;top:40%;transform:translateX(-50%);z-index:9999;padding:14px;background:#123533;color:white;border-radius:12px';
  const recovery = new RendererRecovery({
    key: 'studio-recovery-' + key,
    stores: recoveryStores(),
    stop() {
      void current.setAnimationLoop(null);
    },
    keep() {
      /* The scene, camera, orbit and edits stay in memory. */
    },
    cover() {
      status.disabled = true;
      status.textContent = 'Restoring graphics…';
      parent.append(status);
    },
    async restore() {
      if (closed) return;
      const next = await replace(current);
      if (!closed && next) {
        // A loss during setup precedes watch(), while recovery is still busy.
        // Let the retry button take over instead of swallowing a second loss.
        if (observed.get(next)?.lost) {
          current = next;
          await next.setAnimationLoop(null);
          throw Error('Graphics device lost while restoring the view.');
        }
        watch(next);
        status.remove();
      }
    },
    giveUp() {
      if (closed) return;
      status.disabled = false;
      status.textContent = 'Graphics stopped · Try again';
      status.onclick = () => recovery.retry();
      parent.append(status);
    },
  });
  function watch(renderer: WebGPURenderer) {
    current = renderer;
    const state = observed.get(renderer)!;
    state.notify = () => {
      delete state.notify;
      recovery.lost('Graphics device lost');
    };
    if (state.lost) queueMicrotask(() => state.notify?.());
  }
  return {
    watch,
    close() {
      closed = true;
      status.remove();
      delete observed.get(current)!.notify;
    },
  };
}
