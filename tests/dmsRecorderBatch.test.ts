/** DMS history recorder and batch runner (`dmsRecorder.ts`, `dmsBatch.ts`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  compareDmsBaseline,
  DMS_SCENARIOS,
  DmsRecorder,
  DmsSupervisor,
  formatDmsSummaries,
  runDmsBatch,
  runDmsScenario,
  sweepDmsTunable,
  type DmsBatchSummary,
} from '../src/kits/characters/index';

const DT = 1 / 60;

describe('DmsRecorder', () => {
  it('records one sample per fixed step, behavior spans, joint error and load', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    const rec = new DmsRecorder(600).attach(dms);
    for (let f = 0; f < 30; f++) dms.step(DT);
    dms.send('pointArm', { right: new THREE.Vector3(-0.4, 1.4, 2), duration: 1 });
    dms.step(DT * 3); // three fixed steps in one call: three samples
    for (let f = 0; f < 90; f++) dms.step(DT);
    expect(rec.length).toBe(30 + 3 + 90);
    expect(rec.value('time', 1) - rec.value('time', 0)).toBeCloseTo(DT, 5);

    const spans = rec.spans();
    const point = spans.find((s) => s.behavior === 'pointArm');
    expect(point).toBeDefined();
    expect((point!.end - point!.start) * DT).toBeCloseTo(1, 1);
    expect(spans.find((s) => s.behavior === 'balance')).toMatchObject({ start: 0, end: rec.length });

    // Hanging at rest the shoulder is close to its target; pointing, it lags (and sags under gravity).
    let peak = 0;
    for (let k = point!.start; k < point!.end; k++) peak = Math.max(peak, rec.jointError(k, J.SHOULDER_R));
    expect(peak).toBeGreaterThan(0.1);
    expect(rec.jointError(point!.start - 1, J.SHOULDER_R)).toBeLessThan(peak * 0.5);
    for (let k = 0; k < rec.length; k++) {
      for (let j = 0; j < rec.joints; j++) expect(rec.jointLoad(k, j)).toBeGreaterThanOrEqual(0);
    }
    expect(rec.value('balanceState', rec.length - 1)).toBe(0);
    expect(rec.isActive('balance', 0)).toBe(true);
    rec.detach();
    dms.step(DT);
    expect(rec.length).toBe(123);
  });

  it('wraps around and exports', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    const rec = new DmsRecorder(50).attach(dms);
    for (let f = 0; f < 80; f++) dms.step(DT);
    expect(rec.length).toBe(50);
    expect(rec.value('time', 0)).toBeCloseTo(31 * DT, 5);
    const json = rec.toJSON();
    expect(json.series.time).toHaveLength(50);
    expect(json.jointError[0]).toHaveLength(rig.motors.length);
    const csv = rec.toCSV().split('\n');
    expect(csv).toHaveLength(51);
    expect(csv[0].startsWith('time,balanceState,')).toBe(true);
    expect(csv[1]).toContain('balance');
  });

  it('the rig reports torque saturation when a motor is asked for more than its cap', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    for (let f = 0; f < 20; f++) dms.step(DT);
    rig.motors[J.ELBOW_R].maxTorque = 0.5;
    dms.send('pointArm', { right: new THREE.Vector3(0, 3, 1), duration: 1 });
    let peak = 0;
    for (let f = 0; f < 30; f++) {
      dms.step(DT);
      peak = Math.max(peak, rig.motorLoad[J.SHOULDER_R], rig.motorLoad[J.ELBOW_R]);
    }
    expect(peak).toBeGreaterThanOrEqual(1);
  });
});

describe('DMS batch runner', () => {
  it('is deterministic per seed and varies across seeds', () => {
    const a = runDmsScenario('shove', 3);
    const b = runDmsScenario('shove', 3);
    expect(a).toEqual(b);
    const many = runDmsBatch({ scenario: 'shove', runs: 6, seed: 1 }).results;
    expect(new Set(many.map((r) => r.maxIcp.toFixed(4))).size).toBeGreaterThan(3);
  });

  it.each([...Object.keys(DMS_SCENARIOS), 'preset:bodyBalance'])('scores %s', (id) => {
    const { summary, results } = runDmsBatch({ scenario: id, runs: 2, seed: 5 });
    expect(summary.runs).toBe(2);
    expect(summary.successRate).toBeGreaterThanOrEqual(0);
    for (const r of results) {
      expect(Number.isFinite(r.endJitter)).toBe(true);
      if (!r.success) expect(r.failure).toBeTruthy();
    }
  });

  it('refuses a scenario or tunable it does not know', () => {
    expect(() => runDmsBatch({ scenario: 'nope', runs: 1 })).toThrow(/Unknown DMS scenario/);
    expect(() => runDmsBatch({ scenario: 'shove', runs: 1, tune: { 'not.a.key': 1 } })).toThrow(/Unknown tunable/);
  });

  it('sweeps a tunable and applies it', () => {
    const rows = sweepDmsTunable({ scenario: 'knockdown', runs: 2, seed: 1, seconds: 8 }, 'getUp.timeout', [1, 4]);
    expect(rows.map((r) => r.value)).toEqual([1, 4]);
    expect(rows[0].summary.tune).toEqual({ 'getUp.timeout': 1 });
    // The setting reaches the runs: a 1 s get-up plays out differently from a 4 s one.
    expect(JSON.stringify({ ...rows[0].summary, tune: 0 })).not.toBe(JSON.stringify({ ...rows[1].summary, tune: 0 }));
    expect(formatDmsSummaries(rows.map((r) => ({ ...r.summary, label: `t=${r.value}` })))).toContain('t=1');
  });

  it('flags regressions against a baseline', () => {
    const base = { scenario: 'x', runs: 24, successRate: 0.9, refallRate: 0.05, gaveUpRate: 0, timeToStandMedian: 5, endJitterMean: 0.1 } as DmsBatchSummary;
    const same = compareDmsBaseline([{ ...base, successRate: 0.9 - 1 / 24 }], [base]);
    expect(same).toEqual([]);
    const worse = compareDmsBaseline([{ ...base, successRate: 0.75, timeToStandMedian: 6.5 }], [base]);
    expect(worse.map((r) => r.metric).sort()).toEqual(['successRate', 'timeToStandMedian']);
  });

  it('M2a: budgets assist work/impulse/angular impulse separately, enforces strictZero, and detects missing scenarios', () => {
    const base = {
      scenario: 'shove',
      runs: 24,
      seed: 1,
      successRate: 1,
      fellRate: 0,
      refallRate: 0,
      timeToStandMedian: null,
      timeToStandP90: null,
      getUpTimeoutRate: null,
      gaveUpRate: 0,
      maxIcpMean: 0.3,
      endJitterMean: 0.02,
      legSaturationMean: 0.05,
      assistWorkMean: 500,
      assistImpulseMean: 100,
      assistAngularImpulseMean: 300,
      tune: {},
    } as DmsBatchSummary;
    const base2 = { ...base, scenario: 'knockdown' };

    // Unchanged baseline passes
    expect(compareDmsBaseline([base, base2], [base, base2])).toEqual([]);
    // Unchanged success but increased assist work fails
    const higherWork = compareDmsBaseline([{ ...base, assistWorkMean: 620 }], [base]);
    expect(higherWork.map((r) => r.metric)).toEqual(['assistWorkMean']);
    // Zero work with nonzero impulse in strictZero mode fails on impulse only
    const strictZeroFail = compareDmsBaseline(
      [{ ...base, assistWorkMean: 0, assistImpulseMean: 0.5, assistAngularImpulseMean: 0 }],
      [base],
      { strictZero: true },
    );
    expect(strictZeroFail.map((r) => r.metric)).toEqual(['assistImpulseMean']);
    // Missing scenario fails full comparison, passes explicit subset
    const missing = compareDmsBaseline([base], [base, base2]);
    expect(missing.map((r) => `${r.scenario}:${r.metric}`)).toEqual(['knockdown:missingScenario']);
    expect(compareDmsBaseline([base], [base, base2], { allowSubset: true })).toEqual([]);
  });

  it('Follow-up Sec 2: rejects missing/NaN/Infinity/negative counters, per-run hiding, unknown subsets, empty compares, and protocol mismatches', () => {
    const base = {
      scenario: 'shove',
      runs: 2,
      seed: 1,
      successRate: 1,
      fellRate: 0,
      refallRate: 0,
      timeToStandMedian: null,
      timeToStandP90: null,
      getUpTimeoutRate: null,
      gaveUpRate: 0,
      maxIcpMean: 0.2,
      endJitterMean: 0.01,
      legSaturationMean: 0,
      assistWorkMean: 0,
      assistImpulseMean: 0,
      assistAngularImpulseMean: 0,
      tune: {},
      protocol: { version: 2 as const, seed: 1, runs: 2, seconds: 8, mode: 'procedural', tuneFingerprint: '[]' },
    };

    // Missing, NaN, Infinity, negative counters must NEVER pass strictZero
    expect(compareDmsBaseline([{ ...base, assistWorkMean: undefined as unknown as number }], [base], { strictZero: true }).map((r) => r.metric)).toContain('invalidCounter');
    expect(compareDmsBaseline([{ ...base, assistImpulseMean: Number.NaN }], [base], { strictZero: true }).map((r) => r.metric)).toContain('invalidCounter');
    expect(compareDmsBaseline([{ ...base, assistAngularImpulseMean: Number.POSITIVE_INFINITY }], [base], { strictZero: true }).map((r) => r.metric)).toContain('invalidCounter');
    expect(compareDmsBaseline([{ ...base, assistWorkMean: -1 }], [base], { strictZero: true }).map((r) => r.metric)).toContain('invalidCounter');

    // Per-run violation hidden behind zero mean still fails strictZero
    const hidden = compareDmsBaseline([base], [base], {
      strictZero: true,
      perRunByScenario: {
        shove: [
          { ...runDmsScenario('shove', 1, { seconds: 1, tune: { 'balance.assist': 0 }, config: { getUpAssist: 0 } }), assistWork: 0, assistImpulse: 0, assistAngularImpulse: 0 },
          { ...runDmsScenario('shove', 2, { seconds: 1, tune: { 'balance.assist': 0 }, config: { getUpAssist: 0 } }), assistWork: 12, assistImpulse: 0, assistAngularImpulse: 0 },
        ],
      },
    });
    expect(hidden.some((r) => r.detail?.includes('seed 2') && r.metric === 'assistWorkMean')).toBe(true);

    // Unknown scenario in subset fails; empty comparison fails
    const unk = compareDmsBaseline([{ ...base, scenario: 'bogus' }], [base], { allowSubset: true });
    expect(unk.map((r) => r.metric)).toContain('unknownScenario');
    const empty = compareDmsBaseline([], [base], { allowSubset: true });
    expect(empty.map((r) => r.metric)).toContain('missingScenario');

    // Protocol mismatch fails when strictProtocol is set
    const mm = compareDmsBaseline(
      [{ ...base, protocol: { ...base.protocol, seed: 99 } }],
      [base],
      { strictProtocol: true },
    );
    expect(mm.map((r) => r.metric)).toContain('protocolMismatch');
  });

  it('tracks external assist work and impulse per run and reports zero when assists are disabled', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const pelvis = rig.bodies[0];
    // Exact linear work & impulse check: Δv = 2 m/s from rest → J = m·2, W = 0.5·m·4 = 2m
    pelvis.vel.set(0, 2, 0);
    rig.recordAssistVelocityChange(0, 0, 0, 0, 0, 0, 0);
    expect(rig.assistStats.linearImpulse).toBeCloseTo(pelvis.mass * 2, 6);
    expect(rig.assistStats.work).toBeCloseTo(0.5 * pelvis.mass * 4, 6);
    expect(rig.assistStats.angularImpulse).toBe(0);
    rig.resetAssistStats();
    expect(rig.assistStats).toEqual({ work: 0, linearImpulse: 0, angularImpulse: 0 });

    const withAssist = runDmsScenario('knockdown', 1, { seconds: 8 });
    expect(withAssist.assistWork).toBeGreaterThan(50);
    expect(withAssist.assistImpulse).toBeGreaterThan(50);

    const noAssist = runDmsScenario('knockdown', 1, {
      seconds: 8,
      tune: { 'balance.assist': 0 },
      config: { getUpAssist: 0 },
    });
    expect(noAssist.assistWork).toBe(0);
    expect(noAssist.assistImpulse).toBe(0);
    expect(noAssist.assistAngularImpulse).toBe(0);

    const table = formatDmsSummaries([runDmsBatch({ scenario: 'shove', runs: 2, seed: 1, seconds: 3 }).summary]);
    expect(table).toContain('assist (J)');
    expect(table).toContain('assist (N·s)');
  });

  it('provides matched-yaw shove and quietStanding diagnostic scenarios without mutating legacy shove', () => {
    const q = runDmsScenario('quietStanding', 8101);
    expect(q.success).toBe(true);
    expect(q.fell).toBe(false);
    const matched = runDmsScenario('shoveMatchedYaw', 8101);
    expect(matched.success).toBe(true);
    const legacy = runDmsScenario('shove', 8101);
    expect(legacy.success).toBe(true);
  });
});
