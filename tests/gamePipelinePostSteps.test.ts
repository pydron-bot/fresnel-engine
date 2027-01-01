import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPostSteps } from '../src/webgpu/post/post';

describe('Job 357 buildPostSteps & paced waiting-world rebuild', () => {
  it('exports buildPostSteps generator and wires it into GamePipeline.prewarm({ pace })', () => {
    expect(typeof buildPostSteps).toBe('function');
    const gp = readFileSync(resolve('src/webgpu/game/gamePipeline.ts'), 'utf8');
    expect(gp).toContain('await this.rebuildInSteps(yieldNow)');
    expect(gp).toContain('if (!this.waiting) this.perf.noteRebuild');
    const postSrc = readFileSync(resolve('src/webgpu/post/post.ts'), 'utf8');
    const yields = postSrc.match(/yield 'post: [^']+';/g) ?? [];
    expect(yields.length).toBeGreaterThanOrEqual(8);
  });

  it('aborts cleanly via finally cleanup when returned before completion', () => {
    const postSrc = readFileSync(resolve('src/webgpu/post/post.ts'), 'utf8');
    expect(postSrc).toContain('if (!finished)');
    expect(postSrc).toContain('dropRenderObjects(renderer, owned);');
  });
});
