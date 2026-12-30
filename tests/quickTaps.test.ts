import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBrowserClick } from '../src/core/browserClick';
import { stopQuickTapZoom } from '../src/input/gestures';

class Click extends Event { constructor(type: string, readonly init: Record<string, unknown>) { super(type, init); } }
beforeEach(() => void vi.stubGlobal('MouseEvent', Click));
afterEach(() => void vi.unstubAllGlobals());

/** A page with one element, touched by hand. */
function page(writing = false) {
  const doc = new EventTarget() as unknown as Document;
  const el = Object.assign(new EventTarget(), { closest: () => (writing ? {} : null) });
  const clicks: Event[] = [], doubles: Event[] = [];
  el.addEventListener('dblclick', (e) => void doubles.push(e));
  el.addEventListener('click', (e) => void clicks.push(e));
  stopQuickTapZoom(doc);
  const send = (type: string, at: number, x: number, y: number, fingers = 1): boolean => {
    const e = new Event(type, { cancelable: true });
    const t = { identifier: 1, clientX: x, clientY: y, screenX: x, screenY: y };
    const over: Record<string, unknown> = { timeStamp: at, changedTouches: [t], touches: Array.from({ length: type === 'touchend' ? fingers - 1 : fingers }), target: el };
    for (const [k, value] of Object.entries(over)) Object.defineProperty(e, k, { value });
    doc.dispatchEvent(e);
    return e.defaultPrevented;
  };
  /** Whether the browser's own answer (its click, and perhaps a zoom) was taken away. */
  const tap = (at: number, x = 50, y = 50, o: { to?: number; held?: number; fingers?: number } = {}): boolean => {
    send('touchstart', at, x, y, o.fingers);
    return send('touchend', at + (o.held ?? 40), o.to ?? x, y, o.fingers);
  };
  return { doc, tap, clicks, doubles };
}

describe('stopQuickTapZoom', () => {
  it('keeps the zoom from every quick tap after the first, and gives each its click', () => {
    const { tap, clicks, doubles } = page();
    expect([0, 150, 300, 450].map((at) => tap(at))).toEqual([false, true, true, true]);
    expect(clicks).toHaveLength(3); // the first one's comes from the browser
    expect(doubles).toHaveLength(2);
    expect((clicks[0] as Click).init).toMatchObject({ clientX: 50, clientY: 50, bubbles: true, cancelable: true });
  });

  it('sends clicks that a button pressed on touch knows for the same press', () => {
    const { tap, clicks } = page();
    tap(0);
    tap(150);
    expect(clicks.map(isBrowserClick)).toEqual([true]);
    expect(isBrowserClick(new Event('click'))).toBe(false); // from a script
  });

  it('leaves slow taps, taps elsewhere, drags, long presses and two fingers to the browser', () => {
    const { tap, clicks } = page();
    tap(0);
    expect(tap(900)).toBe(false);
    expect(tap(1000, 200)).toBe(false);
    tap(3000);
    expect(tap(3100, 50, 50, { to: 90 })).toBe(false);
    expect(tap(3200)).toBe(false); // after a drag it is a first tap again
    expect(tap(3300, 50, 50, { held: 900 })).toBe(false);
    tap(6000);
    expect(tap(6100, 50, 50, { fingers: 2 })).toBe(false);
    expect(clicks).toHaveLength(0);
  });

  it('leaves text fields alone: a second tap marks a word there', () => {
    const { tap, clicks } = page(true);
    expect([tap(0), tap(150)]).toEqual([false, false]);
    expect(clicks).toHaveLength(0);
  });

  it('adds no click where a game took the touch for itself', () => {
    const { doc, tap, clicks } = page();
    doc.addEventListener('touchstart', (e) => e.preventDefault());
    tap(0);
    tap(150);
    expect(clicks).toHaveLength(0);
  });

  it('listens once, however often it is asked', () => {
    const { doc, tap, clicks } = page();
    stopQuickTapZoom(doc);
    tap(0);
    tap(150);
    expect(clicks).toHaveLength(1);
    expect(() => stopQuickTapZoom(undefined)).not.toThrow();
  });
});
