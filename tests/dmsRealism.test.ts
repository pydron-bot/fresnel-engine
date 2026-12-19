import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  compareDmsRealism,
  DMS_REALISM_REFERENCES,
  dmsLyingPosture,
  formatDmsRealism,
  runDmsPushProbe,
  runDmsQuietProbe,
  runDmsRealism,
  runDmsRiseProbe,
  separatingThreshold,
  type DmsRealismReport,
} from '../src/kits/characters/index';

describe('DMS realism score', () => {
  it('finds the threshold that best separates misses from hits', () => {
    const s = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((dv) => ({ dv, hit: dv > 0.35 }));
    expect(separatingThreshold(s)).toBeCloseTo(0.35);
    // One outlier on each side still leaves the cut where most samples agree.
    const noisy = [...s, { dv: 0.15, hit: true }, { dv: 0.55, hit: false }];
    expect(separatingThreshold(noisy)).toBeCloseTo(0.35);
    expect(separatingThreshold(s.map((x) => ({ ...x, hit: false })))).toBeNull();
    expect(separatingThreshold(s.slice(0, 3))).toBeNull();
  });

  it('probes are deterministic per seed', () => {
    expect(runDmsPushProbe(4)).toEqual(runDmsPushProbe(4));
    const q = runDmsQuietProbe(2);
    expect(q).toEqual(runDmsQuietProbe(2));
    expect(q.swayRms).toBeGreaterThan(0);
    expect(q.swayRms).toBeLessThan(50);
  });

  it('postural sway keeps quiet standing in the human range and different per seed; sense.sway=0 stands still', () => {
    const [lo, hi] = DMS_REALISM_REFERENCES.swayRms.range!;
    const swayed = [1, 2, 3, 4, 5, 6].map((seed) => runDmsQuietProbe(seed));
    const med = [...swayed].map((q) => q.swayRms).sort((x, y) => x - y)[3];
    expect(med).toBeGreaterThan(lo);
    expect(med).toBeLessThan(hi);
    expect(new Set(swayed.map((q) => q.swayRms.toFixed(3))).size).toBeGreaterThan(3);
    for (const seed of [1, 2, 3]) {
      const still = runDmsQuietProbe(seed, { tune: { 'sense.sway': 0 } });
      expect(still.swayRms).toBeLessThan(lo);
    }
  });

  it('a large push makes the character step', () => {
    let big = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const p = runDmsPushProbe(seed);
      if (p.dv > 0.8) {
        big++;
        expect(p.stepped || p.fell).toBe(true);
      }
      if (p.stepped) expect(p.stepOnset).toBeGreaterThanOrEqual(0);
    }
    expect(big).toBeGreaterThan(0);
  });

  it('reports every metric with a score over the ranged ones', () => {
    const r = runDmsRealism({ runs: 2, seed: 3 });
    expect(r.metrics.map((m) => m.id)).toEqual(Object.keys(DMS_REALISM_REFERENCES));
    for (const m of r.metrics) {
      if (m.range === null) expect(m.inRange).toBeNull();
      if (m.inRange !== null && m.value !== null && m.range) expect(m.inRange).toBe(m.value >= m.range[0] && m.value <= m.range[1]);
    }
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(1);
    expect(formatDmsRealism(r)).toMatch(/Realism score: \d+%/);
  });

  it('classifies lying posture by the pelvis forward axis', () => {
    const rig = new ArticulatedHumanoid();
    const pelvis = rig.bodies[ARTICULATED_BODY.PELVIS];
    // Standing upright: forward is horizontal → not supine.
    pelvis.quat.identity();
    expect(dmsLyingPosture(rig)).toBe('prone');
    // Pitched back 90° about +X: forward (local +Z) points up → supine.
    pelvis.quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(pelvis.quat).y).toBeCloseTo(1);
    expect(dmsLyingPosture(rig)).toBe('supine');
    // Pitched forward: face down → prone.
    pelvis.quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    expect(dmsLyingPosture(rig)).toBe('prone');
  });

  it('rise probe tags each successful get-up with its starting posture; the split adds up to riseTime', () => {
    for (const seed of [1, 2, 3]) {
      const r = runDmsRiseProbe(seed);
      expect(r).toEqual(runDmsRiseProbe(seed));
      if (r.riseTime === null) expect(r.posture).toBeNull();
      else expect(['supine', 'prone']).toContain(r.posture);
    }
    const rep = runDmsRealism({ runs: 3, seed: 1 });
    const n = (id: string) => rep.metrics.find((m) => m.id === id)!.samples;
    expect(n('riseTimeSupine') + n('riseTimeProne')).toBe(n('riseTime'));
  });

  it('flags a lower score and metrics that left their range', () => {
    const base: DmsRealismReport = {
      runs: 24,
      seed: 1,
      score: 0.5,
      scored: 2,
      tune: {},
      metrics: [
        { id: 'riseTime', value: 3, samples: 24, range: [3, 4.5], inRange: true },
        { id: 'stepOnset', value: 0.05, samples: 30, range: [0.2, 0.4], inRange: false },
      ],
    };
    expect(compareDmsRealism(base, base)).toEqual([]);
    const better = { ...base, score: 1, metrics: [base.metrics[0], { ...base.metrics[1], value: 0.3, inRange: true }] };
    expect(compareDmsRealism(better, base)).toEqual([]);
    const worse = { ...base, score: 0, metrics: [{ ...base.metrics[0], value: 4.2, inRange: false }, base.metrics[1]] };
    expect(compareDmsRealism(worse, base).map((r) => r.what).sort()).toEqual(['riseTime', 'score']);
  });

  it('M2b/M2c: catches passing-to-null metrics, insufficient samples, and incomplete coverage while reporting rise failures and diagnostic distances', () => {
    const full = runDmsRealism({ runs: 2, seed: 3 });
    expect(full.diagnostic?.schemaVersion).toBe(1);
    expect(full.diagnostic?.tickResolutionS).toBeCloseTo(1 / 60, 6);
    expect(full.riseAttempts).toBe(2);
    expect(typeof full.riseFailures).toBe('number');
    expect(full.complete).toBe(false); // runs=2 is below minSamples=4/8
    expect(formatDmsRealism(full)).toContain('Coverage: INCOMPLETE');
    expect(formatDmsRealism(full)).toContain('Rise attempts:');

    const base: DmsRealismReport = {
      runs: 24,
      seed: 1,
      score: 1,
      scored: 2,
      complete: true,
      tune: {},
      metrics: [
        { id: 'riseTime', value: 3.4, samples: 24, range: [3, 4.5], inRange: true, status: 'measured', distanceToRange: 0 },
        { id: 'fallDuration', value: 0.7, samples: 10, range: [0.55, 0.88], inRange: true, status: 'measured', distanceToRange: 0 },
      ],
    };
    // Passing metric becomes null (e.g. no falls)
    const noFalls: DmsRealismReport = {
      ...base,
      complete: false,
      diagnostic: { schemaVersion: 1, tickResolutionS: 1 / 60, requiredMetrics: 2, coveredMetrics: 1, missingMetrics: ['fallDuration'], trialWeights: {} },
      metrics: [
        base.metrics[0],
        { id: 'fallDuration', value: null, samples: 0, range: [0.55, 0.88], inRange: null, status: 'inapplicable', distanceToRange: null },
      ],
    };
    const noFallReg = compareDmsRealism(noFalls, base);
    expect(noFallReg.map((r) => r.what)).toContain('fallDuration');
    expect(noFallReg.map((r) => r.what)).toContain('coverage');

    // Fewer samples on required metric
    const fewer: DmsRealismReport = {
      ...base,
      complete: false,
      metrics: [
        { id: 'riseTime', value: 3.4, samples: 2, range: [3, 4.5], inRange: true, status: 'insufficient_samples', distanceToRange: 0 },
        base.metrics[1],
      ],
    };
    expect(compareDmsRealism(fewer, base).map((r) => r.what)).toContain('riseTime');

    // All rises failed (null riseTime)
    const allRisesFailed: DmsRealismReport = {
      ...base,
      score: 1,
      scored: 1,
      complete: false,
      riseAttempts: 24,
      riseFailures: 24,
      metrics: [
        { id: 'riseTime', value: null, samples: 0, range: [3, 4.5], inRange: null, status: 'inapplicable', distanceToRange: null },
        base.metrics[1],
      ],
    };
    expect(compareDmsRealism(allRisesFailed, base).map((r) => r.what)).toContain('riseTime');
  });

  it('APA weight-shift unloading (balance.apaDuration) delays step onset vs instant lift', () => {
    let checked = 0;
    for (let seed = 1; seed <= 12 && checked === 0; seed++) {
      const noApa = runDmsPushProbe(seed, { tune: { 'balance.apaDuration': 0 } });
      if (noApa.stepOnset === null) continue;
      const withApa = runDmsPushProbe(seed, { tune: { 'balance.apaDuration': 0.21 } });
      if (withApa.stepOnset === null) continue;
      expect(withApa.stepOnset).toBeGreaterThan(noApa.stepOnset + 0.05);
      checked++;
    }
    expect(checked).toBe(1);
  });
});
