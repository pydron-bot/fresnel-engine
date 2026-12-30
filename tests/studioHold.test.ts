import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hold } from '../examples/studio/touch/hold';

/** Studio's preview on an iPhone: holding ↑ selected the arrow as text, and the walk never ended. */
function event(type: string, values: object = {}) {
  return Object.assign(new Event(type, { cancelable: true }), values);
}
class Button extends EventTarget {
  captured: number[] = [];
  setPointerCapture(id: number) {
    if (id === 99) throw new Error('InvalidPointerId');
    this.captured.push(id);
  }
}

describe('a button that is held', () => {
  let win: EventTarget, doc: EventTarget & { hidden: boolean }, b: Button, calls: boolean[], end: () => void;
  beforeEach(() => {
    win = new EventTarget();
    doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    b = new Button();
    calls = [];
    end = hold(b as unknown as HTMLElement, (down) => calls.push(down));
  });
  afterEach(() => vi.unstubAllGlobals());
  const press = (id = 1) => b.dispatchEvent(event('pointerdown', { pointerId: id, button: 0 }));

  it.each([
    ['the finger lifts', () => b.dispatchEvent(event('pointerup', { pointerId: 1 }))],
    ['the system takes the finger', () => b.dispatchEvent(event('pointercancel', { pointerId: 1 }))],
    ['the capture is lost', () => b.dispatchEvent(event('lostpointercapture', { pointerId: 1 }))],
    ['the finger lifts over something else', () => win.dispatchEvent(event('pointerup', { pointerId: 1 }))],
    ['only the touch is reported', () => b.dispatchEvent(event('touchend', { targetTouches: [] }))],
    ['the touch is taken away', () => b.dispatchEvent(event('touchcancel', { targetTouches: [] }))],
    ['the window loses the focus', () => win.dispatchEvent(event('blur'))],
    ['the page is hidden', () => ((doc.hidden = true), doc.dispatchEvent(event('visibilitychange')))],
    ['play ends', () => end()],
  ])('lets go when %s', (_, over) => {
    press();
    expect(calls).toEqual([true]);
    over();
    expect(calls).toEqual([true, false]);
  });

  it('begins no selection and no menu', () => {
    for (const type of ['touchstart', 'selectstart', 'contextmenu']) {
      const e = event(type);
      b.dispatchEvent(e);
      expect(e.defaultPrevented, type).toBe(true);
    }
  });

  it('leaves a touch alone that belongs to a scroll', () => {
    const e = new Event('touchstart', { cancelable: false });
    const cancel = vi.spyOn(e, 'preventDefault');
    b.dispatchEvent(e);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('stays down while another finger does something else', () => {
    press();
    win.dispatchEvent(event('pointerup', { pointerId: 2 }));
    b.dispatchEvent(event('touchend', { targetTouches: [{}] }));
    expect(calls).toEqual([true]);
  });

  it('tells each change once, and works by key and without a capture', () => {
    press(99);
    press(99);
    b.dispatchEvent(event('lostpointercapture', { pointerId: 99 }));
    b.dispatchEvent(event('pointerup', { pointerId: 99 }));
    b.dispatchEvent(event('keydown', { key: ' ' }));
    b.dispatchEvent(event('keydown', { key: ' ' }));
    b.dispatchEvent(event('keyup', { key: ' ' }));
    expect(calls).toEqual([true, false, true, false]);
    end();
    press();
    expect(calls).toHaveLength(4);
  });
});
