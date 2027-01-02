import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { watchGraphics } from '../examples/features/graphicsStopped';

function fakeWindow(): void {
  const g = globalThis as unknown as {
    addEventListener?: typeof window.addEventListener;
  };
  if (typeof g.addEventListener !== 'function') {
    g.addEventListener = (() => {}) as typeof window.addEventListener;
  }
}

describe('Job 378 — rough-day recovery mends', () => {
  it('watchGraphics handles device.lost with reason "destroyed" when called after init()', async () => {
    fakeWindow();
    let resolveLost!: (info: { reason: string; message: string }) => void;
    const lostPromise = new Promise<{ reason: string; message: string }>((r) => {
      resolveLost = r;
    });
    const calls: string[] = [];
    const renderer = {
      onDeviceLost: () => {},
      backend: { device: { lost: lostPromise } },
    };
    watchGraphics(renderer as never, (why) => calls.push(why));
    resolveLost({ reason: 'destroyed', message: 'Device was destroyed.' });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('destroyed');
  });

  it('watchGraphics still catches device.lost when called before init()', async () => {
    fakeWindow();
    let resolveLost!: (info: { reason: string; message: string }) => void;
    const lostPromise = new Promise<{ reason: string; message: string }>((r) => {
      resolveLost = r;
    });
    const calls: string[] = [];
    const renderer = {
      onDeviceLost: (_info?: unknown) => {},
      backend: {} as { device?: { lost?: Promise<{ reason: string; message: string }> } },
      async init() {
        this.backend.device = { lost: lostPromise };
      },
    };
    watchGraphics(renderer as never, (why) => calls.push(why));
    await renderer.init();
    // Fire both onDeviceLost and device.lost — player should only see one card.
    renderer.onDeviceLost({ api: 'WebGPU', message: 'gone', reason: 'unknown' } as never);
    resolveLost({ reason: 'destroyed', message: 'Device was destroyed.' });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('gone');
  });

  it('every feature page calling watchGraphics() invokes it after renderer.init()', () => {
    const root = path.resolve(process.cwd(), 'examples/features');
    const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
    const violations: string[] = [];
    let checked = 0;
    for (const d of dirs) {
      const main = path.join(root, d.name, 'main.ts');
      if (!fs.existsSync(main)) continue;
      const src = fs.readFileSync(main, 'utf8');
      const mWatch = src.search(/watchGraphics\s*\(/);
      const mInit = src.search(/renderer\.init\s*\(/);
      if (mWatch >= 0 && mInit >= 0) {
        checked++;
        if (mWatch < mInit) violations.push(`examples/features/${d.name}/main.ts`);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(15);
    expect(violations).toEqual([]);
  });

  it('night-drive guards step() and handles WebGPU device.lost after init()', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/night-drive/main.ts'), 'utf8');
    expect(src).toContain('showRendererLost');
    expect(src).toContain('renderer.onDeviceLost');
    expect(src).toContain('gpuDev?.lost?.then');
    expect(src).toContain('if (graphicsGone) return;');
    const initIdx = src.indexOf('await renderer.init();');
    const lostIdx = src.indexOf('gpuDev?.lost?.then');
    expect(initIdx).toBeGreaterThan(0);
    expect(lostIdx).toBeGreaterThan(initIdx);
  });

  it('curbside-city/index.html shows a plain reload fallback if module/CSS loading fails', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'examples/curbside-city/index.html'), 'utf8');
    expect(html).toContain('Could not load the game. Check your connection and reload.');
    expect(html).toContain("t.tagName === 'SCRIPT'");
    // A style sheet that fails does not stop the game, and the mist of a crossing would cover the words.
    expect(html).not.toContain("t.tagName === 'LINK'");
    expect(html).toContain('if (mist) mist.remove();');
    expect(html).toContain('location.reload()');
    vi.restoreAllMocks();
  });
});
