import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Job 443 depth-once guards', () => {
  it('shares prePass depth with scenePass safely (skips MSAA 4x and debug overrides, clears before dispose)', () => {
    const post = readFileSync('src/webgpu/post/post.ts', 'utf8');
    expect(post).toContain("if (prePass && s.aa !== 'MSAA 4×' && final)");
    expect(post).toContain('scenePass.renderTarget.depthTexture = prePass.renderTarget.depthTexture;');
    expect(post).toContain('scenePass.autoClearDepth = false;');
    expect(post).toContain('if (sharedDepth) scenePass.renderTarget.depthTexture = null;');
  });

  it('uses LessEqualDepth on desktop paving while preserving LessDepth on Phone/Low shader-book tiers', () => {
    const paving = readFileSync('examples/curbside-city/island/islandPaving.ts', 'utf8');
    expect(paving).toContain('mat.depthFunc = opts.painted || !opts.phone ? THREE.LessEqualDepth : THREE.LessDepth;');
  });
});
