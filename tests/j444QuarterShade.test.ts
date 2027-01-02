import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULTS, GROUPS, PRESETS } from '../src/webgpu/core/features';

describe('Job 444 opt-in quarter-size AO (feat/quarter-shade)', () => {
  it('ships quarterAo off by default and does not force it on in any preset', () => {
    expect(DEFAULTS.quarterAo).toBe(false);
    for (const [name, preset] of Object.entries(PRESETS)) {
      expect(preset.quarterAo, name).toBeUndefined();
    }
    const keys = GROUPS.flatMap((g) => g.controls.map((i) => i.key));
    expect(keys).toContain('quarterAo');
  });

  it('uses a packed quarter-res depth+normal buffer for denoise and 4-tap depth-guided bilateral upsample', () => {
    const src = readFileSync(resolve('src/webgpu/post/post.ts'), 'utf8');
    expect(src).toContain('AO quarter depth+normal');
    expect(src).toContain('const scale = this.quarter ? 0.25 : 0.5;');
    expect(src).toContain('aoNode.resolutionScale = quarterAo ? 0.25 : 0.5;');
    expect(src).toContain('this.rtDN?.dispose();');
    expect(src).toContain('this.matDN?.dispose();');
    // Fallback to nearest-depth sample avoids halos across sharp depth jumps
    expect(src).toContain('select(wSum.greaterThan(1e-4), sum.div(max(wSum, 1e-4)), bestAo)');
    // Default path still returns rtV directly without extra passes
    expect(src).toContain('if (!this.quarter || !this.rtDN) return texture(this.rtV.texture, screenUV);');
  });
});
