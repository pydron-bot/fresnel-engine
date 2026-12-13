import { describe, expect, it } from 'vitest';
import { QualityManager, type QualityTier } from '../src/index';

const desktop = { isIPad: false, isIOS: false, isPhone: false, dpr: 1 };
const run = (qm: QualityManager, ms: number, seconds: number) => {
  for (let t = 0; t < seconds * 1000; t += ms) qm.sample(ms);
};

describe('QualityManager', () => {
  it('picks the device default and notifies once initially', () => {
    const log: string[] = [];
    const qm = new QualityManager({ onChange: (t, r) => log.push(`${r}:${t}`), device: desktop });
    expect(qm.tier).toBe('high');
    expect(log).toEqual(['initial:high']);
    expect(new QualityManager({ onChange: () => {}, device: { ...desktop, isPhone: true } }).tier).toBe('phone');
  });

  it('downgrades only after sustained over-budget frames, ignoring the warm-up cooldown and hitches', () => {
    const log: QualityTier[] = [];
    const qm = new QualityManager({ onChange: (t) => log.push(t), device: desktop, notifyInitial: false });
    run(qm, 30, 3); // still in the start-up cooldown (4 s)
    expect(qm.tier).toBe('high');
    run(qm, 16, 2);
    qm.sample(5000); // one huge hitch is clamped and doesn't trigger
    run(qm, 16, 1);
    expect(log).toEqual([]);
    run(qm, 25, 4); // sustained 40 fps
    expect(log).toEqual(['medium']);
  });

  it('upgrades with headroom but never back into a tier that failed', () => {
    const log: QualityTier[] = [];
    const qm = new QualityManager({ onChange: (t) => log.push(t), device: desktop, notifyInitial: false });
    run(qm, 16, 5);
    run(qm, 30, 4); // high fails -> medium
    run(qm, 8, 30); // lots of headroom, but high already failed
    expect(qm.tier).toBe('medium');
    qm.resetCeiling();
    run(qm, 8, 14);
    expect(qm.tier).toBe('high');
    expect(log).toEqual(['medium', 'high']);
  });

  it('respects min/max tiers and manual selection, and can be non-adaptive', () => {
    const qm = new QualityManager({ onChange: () => {}, device: desktop, minTier: 'medium', maxTier: 'high', notifyInitial: false });
    run(qm, 50, 30);
    expect(qm.tier).toBe('medium');
    qm.setTier('high');
    expect(qm.tier).toBe('high');
    qm.adaptive = false;
    run(qm, 50, 30);
    expect(qm.tier).toBe('high');
    expect(() => new QualityManager({ onChange: () => {}, minTier: 'ultra', maxTier: 'low' })).toThrow();
  });

  it('defers automatic changes while canChange() is false (no tier rebuild mid-action), then applies them', () => {
    const log: QualityTier[] = [];
    let action = true;
    const qm = new QualityManager({ onChange: (t) => log.push(t), device: desktop, notifyInitial: false, canChange: () => !action });
    run(qm, 16, 5); // past the start-up cooldown
    run(qm, 25, 10); // way over budget for long enough, but in action
    expect(log).toEqual([]);
    action = false;
    qm.sample(25);
    expect(log).toEqual(['medium']);
    action = true;
    qm.setTier('ultra'); // manual changes ignore the gate
    expect(qm.tier).toBe('ultra');
  });
});
