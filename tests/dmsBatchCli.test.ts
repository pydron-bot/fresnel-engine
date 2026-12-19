/** Follow-up Section 2: real CLI exit-code integration tests for scripts/dms-batch.ts. */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');

function runCli(args: string[]) {
  return spawnSync('npx', ['vite-node', 'scripts/dms-batch.ts', '--', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

describe('dms-batch CLI strict contracts (Follow-up Sec 2)', () => {
  it('fails --realism --strict-zero --runs 1 with nonzero exit and flags incomplete coverage', () => {
    const r = runCli(['--realism', '--strict-zero', '--runs', '1']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('EXPLORATORY');
    expect(r.stderr).toContain('Strict-zero realism violations');
  }, 30_000);

  it('rejects --sweep combined with --strict-zero before simulation with exit 2', () => {
    const r = runCli(['--sweep', 'getUp.timeout=1,2', '--strict-zero']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--sweep cannot be combined');
  }, 30_000);

  it('rejects unknown scenario names in --subset comparison against baseline', () => {
    const r = runCli(['--scenario', 'shoveMatchedYaw', '--runs', '1', '--seed', '1', '--baseline', 'docs/dms-baseline.json', '--subset']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('unknownScenario');
  }, 30_000);

  it('fails --scenario shove --strict-zero with exit 1 on default assisted run', () => {
    const r = runCli(['--scenario', 'shove', '--runs', '1', '--seed', '1', '--strict-zero']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('Strict-zero assist violations');
  }, 30_000);
});
