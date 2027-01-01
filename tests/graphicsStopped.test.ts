import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { watchGraphics } from '../examples/features/graphicsStopped';

const root = new URL('../examples/features/', import.meta.url);

afterEach(() => vi.unstubAllGlobals());

function rig(device?: { lost: Promise<{ message?: string; reason?: string }> }) {
  const on: Record<string, () => void> = {};
  vi.stubGlobal('addEventListener', (name: string, fn: () => void) => void (on[name] = fn));
  const before = vi.fn(), stopped = vi.fn(), renderer = { onDeviceLost: before as (info: { api: string }) => void, backend: { device } };
  watchGraphics(renderer as unknown as WebGPURenderer, stopped);
  return { on, before, stopped, renderer };
}

describe('graphics that stop on a feature page', () => {
  it('are told once, also when the device was "destroyed", of which three says nothing', async () => {
    let lose = (_: { reason: string }) => {};
    const { before, stopped, renderer } = rig({ lost: new Promise((r) => (lose = r)) });
    lose({ reason: 'destroyed' });
    await vi.waitFor(() => expect(stopped).toHaveBeenCalledOnce());
    expect(stopped.mock.calls[0][0]).toContain('destroyed');
    renderer.onDeviceLost({ api: 'WebGPU' });
    expect(before).toHaveBeenCalledOnce();
    expect(stopped).toHaveBeenCalledOnce();
  });

  it('are not told while the page is being left, and are after it is shown again', () => {
    const { on, stopped, renderer } = rig();
    on.pagehide();
    renderer.onDeviceLost({ api: 'WebGL' });
    expect(stopped).not.toHaveBeenCalled();
    on.pageshow();
    renderer.onDeviceLost({ api: 'WebGL' });
    expect(stopped).toHaveBeenCalledOnce();
  });

  it('are said by every page, one way or another', () => {
    // These have words of their own for it.
    const own = ['buildings', 'liquids', 'roadmap', 'sound-studio'];
    const pages = readdirSync(root).filter((d) => existsSync(new URL(`${d}/main.ts`, root)));
    expect(pages.length).toBeGreaterThan(40);
    const silent = pages.filter((d) => {
      const code = readFileSync(new URL(`${d}/main.ts`, root), 'utf8');
      const tells = /onFatal: (\(m\) => )?(load|loading|loader)\.fail|onLost|restoreView\(|watchGraphics\(renderer\)/.test(code);
      // A page that asks for silence must start its graphics again itself.
      return !(own.includes(d) || (tells && (!/recovers: true/.test(code) || /onLost|restoreView\(/.test(code))));
    });
    expect(silent).toEqual([]);
  });
});
