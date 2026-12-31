import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('document', { getElementById: () => null });
vi.stubGlobal('window', {});
const { LOAD_STEPS, loadDone, loadStep, stepSpan } = await import('../examples/night-drive/loadingBar');

describe('night drive: loading bar', () => {
  it('only ever moves forward, and is full at the last step', () => {
    let before = 0;
    for (const [id] of LOAD_STEPS) {
      const s = stepSpan(id);
      expect(s.from).toBeGreaterThan(before);
      expect(s.done).toBeGreaterThan(s.from);
      before = s.from;
    }
    expect(stepSpan('view').done).toBe(1);
  });

  it('never shows a step as done before it is', () => {
    for (const [id] of LOAD_STEPS) {
      const s = stepSpan(id);
      expect(s.toward).toBeGreaterThan(s.from);
      expect(s.toward).toBeLessThan(s.done);
    }
  });

  it('does nothing on a page without a loading screen', async () => {
    await loadStep('signs');
    expect(() => loadDone()).not.toThrow();
  });
});
