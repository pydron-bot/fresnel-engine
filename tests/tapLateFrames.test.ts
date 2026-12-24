import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventTime } from '../src/core/eventTime';
import { delegateTaps, onTap } from '../src/ui/tap';

/**
 * Taps handled late, in the order a slow frame hands them over: the press waits behind one frame and the release behind
 * the next, over a second and a half apart by the handlers' clock and 60 ms apart by the finger's. That read as a long
 * hold, so a second thumb's tap on Curbside's camera button did nothing while the first held a pedal (a lone finger was
 * saved by the browser's own click).
 */

const win = new EventTarget();
/** `performance.now()` in the handlers. */
let clock = 100_000;

class El {
  parentElement: El | null = null;
  disabled = false;
  clicks = 0;
  private readonly fns = new Map<string, Set<(e: unknown) => void>>();
  constructor(readonly tag: string, private readonly top = 0) {}
  addEventListener(type: string, fn: (e: unknown) => void) {
    let set = this.fns.get(type);
    if (!set) this.fns.set(type, (set = new Set()));
    set.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.fns.get(type)?.delete(fn);
  }
  listeners() {
    return [...this.fns.values()].reduce((n, s) => n + s.size, 0);
  }
  send(type: string, e: object) {
    for (const f of [...(this.fns.get(type) ?? [])]) f(e);
  }
  closest(sel: string): El | null {
    return this.tag === sel ? this : (this.parentElement?.closest(sel) ?? null);
  }
  contains(o: El): boolean {
    for (let n: El | null = o; n; n = n.parentElement) if (n === this) return true;
    return false;
  }
  getBoundingClientRect() {
    return { left: 0, right: 48, top: this.top, bottom: this.top + 48 };
  }
  click() {
    this.clicks++;
  }
}

beforeEach(() => {
  vi.stubGlobal('window', win);
  vi.stubGlobal('Element', El);
  vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'visible' }));
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  clock += 10_000;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = (y: number, id: number, stamp: number, target?: El) => ({ pointerType: 'touch', pointerId: id, clientX: 20, clientY: y, timeStamp: stamp, target });
function release(e: object) {
  const up = new Event('pointerup');
  for (const [k, v] of Object.entries(e)) Object.defineProperty(up, k, { value: v });
  win.dispatchEvent(up);
}
/** A tap `held` ms long whose release is handled `late` ms after its press. */
function lateTap(root: El, target: El, y: number, held: number, late: number) {
  const pressed = clock;
  clock += 10;
  root.send('pointerdown', at(y, 2, pressed, target));
  clock += late;
  release(at(y, 2, pressed + held));
}
const html = (el: El) => el as unknown as HTMLElement;

describe('taps in slow frames', () => {
  it('onTap: a quick tap counts however late its events are handled; a real hold still does not', () => {
    const btn = new El('button');
    const fn = vi.fn();
    const off = onTap(html(btn), fn);
    lateTap(btn, btn, 20, 60, 1900);
    expect(fn).toHaveBeenCalledTimes(1);
    lateTap(btn, btn, 20, 1800, 1900);
    expect(fn).toHaveBeenCalledTimes(1);
    off();
  });

  it('eventTime: stamps from another clock, or none, fall back to the handler’s own time', () => {
    expect(eventTime({ timeStamp: 900 }, 1000)).toBe(900);
    expect(eventTime({ timeStamp: 0 }, 1000)).toBe(1000);
    expect(eventTime({ timeStamp: 1.7e12 }, 1000)).toBe(1000);
    expect(eventTime({} as Event, 1000)).toBe(1000);
  });
});

describe('delegateTaps', () => {
  function panel() {
    const root = new El('div');
    const btn = new El('button', 100);
    const icon = new El('svg', 100);
    btn.parentElement = root;
    icon.parentElement = btn;
    return { root, btn, icon, off: delegateTaps(html(root)) };
  }
  const click = (target: El, trusted = true) => ({ isTrusted: trusted, clientX: 20, clientY: 120, timeStamp: clock, target, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() });

  it('clicks the button under a second finger, from its icon too, and nothing outside one', () => {
    const { root, btn, icon } = panel();
    lateTap(root, icon, 120, 60, 1900);
    expect(btn.clicks).toBe(1);
    lateTap(root, root, 120, 60, 20);
    expect(btn.clicks).toBe(1);
  });

  it('eats the browser’s own click after the tap once, and no scripted one', () => {
    const { root, btn } = panel();
    lateTap(root, btn, 120, 60, 20);
    const scripted = click(btn, false);
    root.send('click', scripted);
    expect(scripted.stopImmediatePropagation).not.toHaveBeenCalled();
    const first = click(btn);
    root.send('click', first);
    expect(first.stopImmediatePropagation).toHaveBeenCalled();
    const second = click(btn);
    root.send('click', second);
    expect(second.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  it('leaves disabled buttons and onTap’s own alone, and takes its listeners off', () => {
    const { root, btn, off } = panel();
    btn.disabled = true;
    lateTap(root, btn, 120, 60, 20);
    expect(btn.clicks).toBe(0);
    btn.disabled = false;
    const fn = vi.fn();
    onTap(html(btn), fn);
    // Bubbles: the button's own listener, then the panel's.
    const pressed = clock;
    btn.send('pointerdown', at(120, 3, pressed, btn));
    root.send('pointerdown', at(120, 3, pressed, btn));
    release(at(120, 3, pressed + 50));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(btn.clicks).toBe(0);
    off();
    expect(root.listeners()).toBe(0);
  });
});
