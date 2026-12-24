import { describe, it, expect, beforeAll } from 'vitest';
import { onTap } from '../src/ui/tap';

/**
 * `onTap` with many controls bound (6.15.4). Each control used to add its own window `pointerup` listener over one shared
 * tracker: the first listener took the press and dropped it when the hit wasn't its own control, so on touch only the
 * first control ever bound fired (Curbside's title buttons were dead on phones; the Settings sheet is built first).
 */

class FakeEl extends EventTarget {
  parentElement = null;
  constructor(private readonly r: { left: number; top: number; right: number; bottom: number }) {
    super();
  }
  contains(el: unknown) {
    return el === this;
  }
  getBoundingClientRect() {
    return { ...this.r, x: this.r.left, y: this.r.top, width: this.r.right - this.r.left, height: this.r.bottom - this.r.top };
  }
}

function pointer(type: string, x: number, y: number, id = 2): Event {
  return Object.assign(new Event(type), { pointerType: 'touch', pointerId: id, clientX: x, clientY: y });
}

function tap(target: EventTarget, x: number, y: number): void {
  target.dispatchEvent(pointer('pointerdown', x, y));
  (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(pointer('pointerup', x, y));
}

describe('onTap with many controls', () => {
  beforeAll(() => {
    (globalThis as unknown as { window: EventTarget }).window = new EventTarget();
  });

  it('ignores disabled buttons including a control disabled during its press', () => {
    const el = Object.assign(new FakeEl({ left: 0, top: 0, right: 44, bottom: 44 }), { disabled: true });
    let count = 0;
    onTap(el as unknown as HTMLElement, () => count++);
    tap(el, 10, 10);
    el.disabled = false;
    el.dispatchEvent(pointer('pointerdown', 10, 10));
    el.disabled = true;
    window.dispatchEvent(pointer('pointerup', 10, 10));
    expect(count).toBe(0);
  });

  it('keeps the mouse press a browser sends after a tap from what the tap has just opened there', () => {
    const button = new FakeEl({ left: 0, top: 0, right: 100, bottom: 40 });
    onTap(button as unknown as HTMLElement, () => {});
    const press = (x = 50, y = 20) => {
      const e = Object.assign(new Event('mousedown', { cancelable: true }), { clientX: x, clientY: y });
      window.dispatchEvent(e); // its target is not the button
      return e.defaultPrevented;
    };
    expect(press()).toBe(false);
    tap(button, 50, 20);
    expect(press()).toBe(true);
    expect(press(300, 300)).toBe(false);
    // A finger put on the slider itself moves it, however soon.
    window.dispatchEvent(pointer('pointerdown', 50, 20, 3));
    expect(press()).toBe(false);
  });

  it('a touch tap fires the control pressed, whichever was bound first', () => {
    const first = new FakeEl({ left: 0, top: 0, right: 100, bottom: 40 });
    const second = new FakeEl({ left: 0, top: 100, right: 100, bottom: 140 });
    const third = new FakeEl({ left: 0, top: 200, right: 100, bottom: 240 });
    const fired: string[] = [];
    onTap(first as unknown as HTMLElement, () => fired.push('first'));
    onTap(second as unknown as HTMLElement, () => fired.push('second'));
    const offThird = onTap(third as unknown as HTMLElement, () => fired.push('third'));

    tap(second, 50, 120);
    tap(third, 50, 220);
    tap(first, 50, 20);
    expect(fired).toEqual(['second', 'third', 'first']);

    offThird();
    tap(third, 50, 220);
    expect(fired).toEqual(['second', 'third', 'first']);
  });

  it('two handlers on one control both fire; a drag fires none', () => {
    const el = new FakeEl({ left: 0, top: 300, right: 100, bottom: 340 });
    let a = 0, b = 0;
    onTap(el as unknown as HTMLElement, () => a++);
    onTap(el as unknown as HTMLElement, () => b++);
    tap(el, 50, 320);
    expect([a, b]).toEqual([1, 1]);
    el.dispatchEvent(pointer('pointerdown', 50, 320));
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(pointer('pointermove', 90, 320));
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(pointer('pointerup', 90, 320));
    expect([a, b]).toEqual([1, 1]);
  });
});
