/** Targeted unit tests for DMS Workbench eval mapping, strict-zero gating, and docs parity. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkRealismStrictZero,
  evaluateBatchOutcome,
  evaluateRealismOutcome,
  formatRegressionItem,
  normalizeEvalParams,
  parseScenarioSelection,
  summarizeBatchAssistance,
  summarizeRealismCoverage,
  unwrapBaselineSummaries,
} from '../scripts/dms-workbench/eval-helpers.mjs';

const ROOT = resolve(__dirname, '..');

describe('dms-workbench eval-helpers mapping & gating', () => {
  it('parses optional scenario selection from array or comma-separated string', () => {
    expect(parseScenarioSelection(undefined)).toBeNull();
    expect(parseScenarioSelection('')).toBeNull();
    expect(parseScenarioSelection('  ,  ')).toBeNull();
    expect(parseScenarioSelection('shove, knockdown, shove')).toEqual(['shove', 'knockdown']);
    expect(parseScenarioSelection(['ledge', ' dropped ', 'ledge'])).toEqual(['ledge', 'dropped']);
  });

  it('normalizes batch and realism eval payloads matching CLI flags', () => {
    expect(normalizeEvalParams({}, 'batch')).toEqual({
      scenarios: null,
      runs: 16,
      seed: 1,
      seconds: undefined,
      strictZero: false,
      allowSubset: false,
      tune: undefined,
    });
    expect(
      normalizeEvalParams(
        {
          scenarios: 'shove,ledge',
          runs: 24,
          seed: 7,
          seconds: 5.5,
          'strict-zero': true,
          subset: true,
          tune: { tunables: { 'balance.ankleGain': 120, bad: 'ignored' } },
        },
        'batch',
      ),
    ).toEqual({
      scenarios: ['shove', 'ledge'],
      runs: 24,
      seed: 7,
      seconds: 5.5,
      strictZero: true,
      allowSubset: true,
      tune: { 'balance.ankleGain': 120 },
    });
    expect(normalizeEvalParams({ runs: 999, seed: 3, strictZero: true }, 'realism')).toEqual({
      runs: 96,
      seed: 3,
      strictZero: true,
      tune: undefined,
    });
  });

  it('unwraps both wrapped baseline objects and bare summary arrays', () => {
    const row = { scenario: 'shove', runs: 24 };
    expect(unwrapBaselineSummaries([row])).toEqual([row]);
    expect(unwrapBaselineSummaries({ protocolVersion: 2, runs: 24, seed: 1, summaries: [row] })).toEqual([row]);
    expect(unwrapBaselineSummaries({ runs: 24 })).toBeNull();
    expect(unwrapBaselineSummaries(null)).toBeNull();
  });

  it('reports strict-zero realism violations for missing, invalid, or nonzero counters', () => {
    expect(checkRealismStrictZero(undefined).passed).toBe(false);
    expect(
      checkRealismStrictZero({
        work: 0,
        linearImpulse: 0,
        angularImpulse: 0,
        maxRunWork: 0,
        maxRunImpulse: 0,
        maxRunAngularImpulse: 0,
        invalidRuns: 0,
      }),
    ).toEqual({ passed: true, violations: [] });
    const bad = checkRealismStrictZero({
      work: 12.5,
      linearImpulse: 0,
      angularImpulse: 0,
      maxRunWork: 4.2,
      maxRunImpulse: 0,
      maxRunAngularImpulse: 0,
      invalidRuns: 1,
    });
    expect(bad.passed).toBe(false);
    expect(bad.violations.some((v: string) => v.includes('invalidRuns') || v.includes('probe run'))).toBe(true);
    expect(bad.violations.some((v: string) => v.includes('work total=12.5000 J'))).toBe(true);
  });

  it('aggregates batch assistance from per-run data and flags invalid counters', () => {
    const summary = summarizeBatchAssistance(
      [{ scenario: 'shove', runs: 2, assistWorkMean: 0, assistImpulseMean: 0, assistAngularImpulseMean: 0 }],
      {
        shove: [
          { assistWork: 10, assistImpulse: 2, assistAngularImpulse: 4 },
          { assistWork: -1, assistImpulse: 1, assistAngularImpulse: 1 },
        ],
      },
    );
    expect(summary.totalRuns).toBe(2);
    expect(summary.invalidRuns).toBe(1);
    expect(summary.maxRunWork).toBe(10);
    expect(summary.workTotal).toBe(10);
    expect(summary.linearImpulseTotal).toBe(2);
    expect(summary.angularImpulseTotal).toBe(4);
  });

  it('classifies batch failure status for unknown scenarios, strict-zero violations, and regressions', () => {
    const failed = evaluateBatchOutcome({
      summaries: [{ scenario: 'shove', runs: 1 }],
      unknownScenarios: ['nonexistent'],
      strictZero: true,
      regressions: [
        { scenario: 'shove', metric: 'assistWorkMean', baseline: 0, current: 5, detail: 'seed 1 strictZero violation (J)' },
      ],
    });
    expect(failed.status).toBe('failed');
    expect(failed.passed).toBe(false);
    expect(failed.strictZeroViolations).toHaveLength(1);
    expect(failed.reasons.some((r: string) => r.includes('Unknown scenario'))).toBe(true);

    const passed = evaluateBatchOutcome({
      summaries: [{ scenario: 'shove', runs: 1 }],
      unknownScenarios: [],
      strictZero: true,
      regressions: [],
    });
    expect(passed.status).toBe('passed');
    expect(passed.passed).toBe(true);
  });

  it('summarizes realism coverage and marks incomplete coverage exploratory', () => {
    const report = {
      complete: false,
      metrics: [
        { id: 'swayRms', range: [1, 2], status: 'measured' },
        { id: 'fallDuration', range: [0.5, 1.5], status: 'insufficient_samples' },
        { id: 'assistPower', range: null, status: 'measured' },
      ],
      diagnostic: {
        requiredMetrics: 2,
        coveredMetrics: 1,
        missingMetrics: ['fallDuration'],
      },
      assistCounters: {
        work: 0,
        linearImpulse: 0,
        angularImpulse: 0,
        maxRunWork: 0,
        maxRunImpulse: 0,
        maxRunAngularImpulse: 0,
        invalidRuns: 0,
      },
    };
    const cov = summarizeRealismCoverage(report);
    expect(cov).toEqual({
      complete: false,
      coveredMetrics: 1,
      requiredMetrics: 2,
      missingMetrics: ['fallDuration'],
      label: 'exploratory',
    });

    const exploratory = evaluateRealismOutcome({ report, regressions: [], strictZero: true });
    expect(exploratory.status).toBe('exploratory');
    expect(exploratory.passed).toBe(false);

    const failed = evaluateRealismOutcome({
      report: { ...report, assistCounters: { ...report.assistCounters, work: 1, maxRunWork: 1 } },
      regressions: [],
      strictZero: true,
    });
    expect(failed.status).toBe('failed');
    expect(failed.strictZeroViolations.length).toBeGreaterThan(0);
  });

  it('formats batch and realism regression objects cleanly', () => {
    expect(
      formatRegressionItem({ scenario: 'shove', metric: 'successRate', baseline: 1, current: 0.75 }),
    ).toBe('shove successRate: 1 → 0.75');
    expect(
      formatRegressionItem({ what: 'coverage', baseline: 10, current: 8, detail: 'incomplete coverage: fallDuration' }),
    ).toBe('coverage: 10 → 8 (incomplete coverage: fallDuration)');
  });
});

describe('docs/roadmap/workbench.md', () => {
  it('documents CLI parity options, API endpoints, strict-zero, and limitations', () => {
    const doc = readFileSync(resolve(ROOT, 'docs/roadmap/workbench.md'), 'utf8');
    expect(doc).toContain('/api/eval/batch');
    expect(doc).toContain('/api/eval/realism');
    expect(doc).toContain('strictZero');
    expect(doc).toContain('scripts/dms-batch.ts');
    expect(doc).toContain('Limitations');
  });
});
