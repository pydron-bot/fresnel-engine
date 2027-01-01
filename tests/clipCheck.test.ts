import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

describe('scripts/clip-check.mjs (Job 335)', () => {
  it('contains the 6-side red occlusion check, synthetic self-test, and CLI flags', () => {
    const src = readFileSync('scripts/clip-check.mjs', 'utf8');
    expect(src).toContain('--selftest');
    expect(src).toContain("'+Z front'");
    expect(src).toContain("'-Y bottom'");
    expect(src).toContain('0xff1122');
    expect(src).toContain('rayHitsTri');
  });

  it('has valid JavaScript syntax', () => {
    expect(() => execFileSync(process.execPath, ['--check', 'scripts/clip-check.mjs'])).not.toThrow();
  });
});
