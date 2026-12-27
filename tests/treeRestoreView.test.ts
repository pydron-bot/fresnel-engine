import { expect, it, vi } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { observeLoss, restoreView } from '../examples/features/restoreView';

it('stops a replacement lost before watch and lets Try again replace that canvas', async () => {
  const button = { disabled: false, textContent: '', onclick: () => {}, remove: vi.fn() };
  const parent = { append: vi.fn() } as unknown as HTMLElement;
  vi.stubGlobal('document', { createElement: () => Object.assign(button, { style: {} }) });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const make = () => {
    const r = { backend: {}, setAnimationLoop: vi.fn() } as unknown as WebGPURenderer;
    observeLoss(r, () => {});
    return r;
  };
  const first = make(),
    failed = make(),
    last = make();
  const replace = vi.fn(async (old: WebGPURenderer) => {
    if (old === first) {
      failed.onDeviceLost({} as never);
      return failed;
    }
    return last;
  });
  const session = restoreView('twice', parent, replace);
  try {
    session.watch(first);
    first.onDeviceLost({} as never);
    await vi.waitFor(() => expect(button.textContent).toMatch(/Try again/));
    expect(error).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(false);
    expect(failed.setAnimationLoop).toHaveBeenCalledWith(null);
    button.onclick();
    await vi.waitFor(() => expect(button.remove).toHaveBeenCalledOnce());
    expect(replace).toHaveBeenNthCalledWith(2, failed);
    expect(last.setAnimationLoop).not.toHaveBeenCalled();
  } finally {
    session.close();
    error.mockRestore();
    vi.unstubAllGlobals();
  }
});
