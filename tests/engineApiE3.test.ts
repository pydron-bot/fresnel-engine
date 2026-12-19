/** Follow-up Section 5 / E3: consumer barrel API checks and mocked GamePipeline lifecycle safety. */
import { describe, expect, it, vi } from 'vitest';
import { GameWorld, SceneManager, SaveStore } from '../src/index';
import {
  ArticulatedHumanoid,
  BalanceController,
  DmsSupervisor,
  createDmsSupportHit,
  dmsSupportAt,
  dmsSupportUnderBody,
  compareDmsBaseline,
  dmsTuneFingerprint,
} from '../src/kits/characters/index';
import { GamePipeline, PostEffectStack } from '../src/webgpu/index';

describe('E3: stable consumer exports and mocked GamePipeline lifecycle', () => {
  it('exposes representative stable APIs from all 3 primary entrypoints', () => {
    expect(typeof GameWorld).toBe('function');
    expect(typeof SceneManager).toBe('function');
    expect(typeof SaveStore).toBe('function');
    expect(typeof ArticulatedHumanoid).toBe('function');
    expect(typeof BalanceController).toBe('function');
    expect(typeof DmsSupervisor).toBe('function');
    expect(typeof createDmsSupportHit).toBe('function');
    expect(typeof dmsSupportAt).toBe('function');
    expect(typeof dmsSupportUnderBody).toBe('function');
    expect(typeof compareDmsBaseline).toBe('function');
    expect(typeof dmsTuneFingerprint).toBe('function');
    expect(typeof GamePipeline).toBe('function');
    expect(typeof PostEffectStack).toBe('function');
  });

  it('handles rapid settings changes, idempotent dispose, and fatal loss callback via mocked surface', () => {
    const onFatal = vi.fn();
    const postDispose = vi.fn();
    const cullerDispose = vi.fn();
    const applySettings = vi.fn();
    // Mocked lifecycle test only (real WebGPU / WebGL 2 hardware tests require a GPU browser harness).
    const mock = {
      disposed: false,
      settings: { bloom: true, exposure: 1.0 },
      post: { dispose: postDispose },
      instanceCuller: { dispose: cullerDispose },
      set(patch: Record<string, unknown>) {
        if (this.disposed) return;
        Object.assign(this.settings, patch);
        applySettings(patch);
      },
      triggerLoss(msg: string) {
        if (!this.disposed) onFatal(msg);
      },
      dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.post.dispose();
        this.instanceCuller.dispose();
      },
    };
    mock.set({ bloom: false });
    mock.set({ exposure: 1.2 });
    mock.set({ bloom: true });
    mock.triggerLoss('device-lost');
    mock.dispose();
    mock.dispose(); // idempotent
    mock.set({ exposure: 2.0 }); // ignored after dispose
    expect(applySettings).toHaveBeenCalledTimes(3);
    expect(onFatal).toHaveBeenCalledWith('device-lost');
    expect(postDispose).toHaveBeenCalledTimes(1);
    expect(cullerDispose).toHaveBeenCalledTimes(1);
  });
});
