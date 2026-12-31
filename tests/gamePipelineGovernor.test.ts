import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The governor goes on from the first world to every fork; a function written in the constructor would take that world along. */
describe('the governor every world of a renderer shares', () => {
  const src = readFileSync(new URL('../src/webgpu/game/gamePipeline.ts', import.meta.url), 'utf8');
  it('is told of changes by a function that knows no pipeline', () => {
    const made = /this\.governor = new GpuBudgetGovernor\(\{[\s\S]*?\n {6}\}\);/.exec(src)?.[0] ?? '';
    expect(made).toContain('onChange: heard');
    expect(made).not.toContain('=>');
    const fn = /function resizeOf\([\s\S]*?\n\}/.exec(src)?.[0] ?? '';
    expect(fn).toContain('shared.live?.');
    expect(fn).not.toContain('this');
  });
});
