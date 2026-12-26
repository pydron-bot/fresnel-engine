import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockBrowserGestures } from '../src/input/gestures';

/** A page of boxes: `[height, content's height]`, the first the `[data-scroll]` one. */
class Box {
  parentElement: Box | null = null;
  scrollWidth = 100;
  clientWidth = 100;
  constructor(readonly clientHeight: number, readonly scrollHeight: number, readonly tag = 'div', readonly scrolls = false) {}
  in(b: Box): this { this.parentElement = b; return this; }
  matches(sel: string) { return sel.split(', ').includes(this.tag); }
  closest(): Box | null { return this.scrolls ? this : this.parentElement?.closest() ?? null; }
}

describe('blockBrowserGestures', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Is one finger's move over `target` kept from the browser? */
  const kept = (target: Box, touches = 1): boolean => {
    const page = new EventTarget();
    vi.stubGlobal('document', page);
    vi.stubGlobal('Element', Box);
    const off = blockBrowserGestures([]);
    const e = Object.assign(new Event('touchmove', { cancelable: true }), { touches: { length: touches } });
    Object.defineProperty(e, 'target', { value: target });
    page.dispatchEvent(e);
    off();
    return e.defaultPrevented;
  };

  it('leaves a list that is longer than its box to scroll, also from a button in it', () => {
    const list = new Box(200, 500, 'div', true);
    expect(kept(list)).toBe(false);
    expect(kept(new Box(44, 44, 'button').in(list))).toBe(false);
    expect(kept(list, 2)).toBe(true);
    // The part inside that scrolls.
    expect(kept(new Box(44, 44, 'button').in(new Box(100, 300).in(new Box(200, 200, 'div', true))))).toBe(false);
  });

  it('keeps the finger where nothing scrolls, so that a button there keeps its press', () => {
    const card = new Box(200, 201, 'div', true);
    expect(kept(new Box(44, 44, 'button').in(card))).toBe(true);
    expect(kept(new Box(44, 44, 'input').in(card))).toBe(false);
    expect(kept(new Box(44, 44, 'button'))).toBe(true);
  });
});
