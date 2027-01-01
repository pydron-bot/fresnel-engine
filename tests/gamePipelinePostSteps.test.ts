import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildPost, buildPostSteps } from '../src/webgpu/post/post';

/** What a post chain is built with, and a renderer that draws nothing. */
function chain() {
  const size = new THREE.Vector2(960, 540);
  const renderer = {
    toneMapping: 0, toneMappingExposure: 1, outputColorSpace: 'srgb', autoClear: true,
    getDrawingBufferSize: (out: THREE.Vector2) => out.copy(size), getSize: (out: THREE.Vector2) => out.copy(size),
    getPixelRatio: () => 1, getMRT: () => null, shadowMap: { enabled: false }, backend: { isWebGPUBackend: true },
  };
  return [
    { groundHeight: () => 0, waterLevel: () => -10 } as never, renderer as never, new THREE.Scene(),
    new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 60000), { view: 'final' } as never,
  ] as const;
}

describe('a post chain built in steps', () => {
  it('is the same as one built at once', () => {
    const steps = buildPostSteps(...chain()), names: string[] = [];
    let step = steps.next();
    for (; !step.done; step = steps.next()) names.push(step.value);
    expect(names.length).toBeGreaterThanOrEqual(7);
    const whole = buildPost(...chain());
    expect(Object.keys(step.value)).toEqual(Object.keys(whole));
    expect(Object.keys(step.value.nodes)).toEqual(Object.keys(whole.nodes));
    step.value.dispose();
    whole.dispose();
  });

  it('gives back what it has made if it is ended early, and nothing once it is done', () => {
    const gone = vi.spyOn(THREE.PassNode.prototype, 'dispose');
    try {
      const steps = buildPostSteps(...chain());
      for (let i = 0; i < 3; i++) expect(steps.next().done).toBe(false);
      expect(gone).not.toHaveBeenCalled();
      steps.return(undefined as never);
      expect(gone).toHaveBeenCalled();
      gone.mockClear();
      const post = buildPost(...chain());
      expect(gone).not.toHaveBeenCalled();
      post.dispose();
    } finally {
      gone.mockRestore();
    }
  });

  it('is how a waiting world gets its chain', () => {
    const pipeline = readFileSync(resolve('src/webgpu/game/gamePipeline.ts'), 'utf8');
    expect(pipeline).toContain('await this.rebuildInSteps(yieldNow)');
    expect(pipeline).toContain('if (!this.waiting) this.perf.noteRebuild');
  });
});
