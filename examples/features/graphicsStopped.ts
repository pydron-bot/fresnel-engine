/**
 * What a feature page says when its graphics stop after it has started: the browser took the device back (memory, a
 * driver reset, a page long in the background). Until now the picture froze without a word. The settings are in the
 * address, so loading again comes back to the same setup.
 */
import type { WebGPURenderer } from 'three/webgpu';
import { showRendererLost } from '../../src/core/rendererRecovery';

/** The card, with one way on. Any number of calls show one card. */
export function graphicsStopped(why: string): void {
  showRendererLost(document, {
    title: 'The graphics stopped',
    text: 'The browser took the graphics back from this page. Load it again to go on. Your settings stay as they are.',
    why,
    actions: [{ label: 'Load again', run: () => location.reload() }],
  });
}

/** For a page that makes its own `WebGPURenderer`: call it once `init()` is done (also attaches safely if called before `init()`). */
export function watchGraphics(
  renderer: Pick<WebGPURenderer, 'onDeviceLost' | 'backend'> & { init?: () => Promise<unknown> },
  stopped: (why: string) => void = graphicsStopped,
): void {
  let leaving = false, told = false, attached = false;
  addEventListener('pagehide', () => (leaving = true));
  addEventListener('pageshow', () => (leaving = false));
  const lost = (why: string) => {
    if (leaving || told) return;
    told = true;
    stopped(why);
  };
  const before = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    before?.call(renderer, info);
    lost(`${info.api} device lost: ${info.message || info.reason || 'no reason given'}`);
  };
  const attachDevice = () => {
    if (attached) return;
    // three says nothing of a device whose reason is "destroyed", which is what Safari gives when its graphics process ends.
    const { device } = (renderer.backend as unknown as { device?: { lost?: Promise<{ message?: string; reason?: string }> } }) ?? {};
    if (!device?.lost) return;
    attached = true;
    void device.lost.then((info) => lost(`WebGPU device lost (${info.reason ?? 'unknown'}): ${info.message ?? ''}`));
  };
  attachDevice();
  if (!attached && typeof renderer.init === 'function') {
    const origInit = renderer.init.bind(renderer);
    renderer.init = async () => {
      const out = await origInit();
      attachDevice();
      return out;
    };
  }
}
