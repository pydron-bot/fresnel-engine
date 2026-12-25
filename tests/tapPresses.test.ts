import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { TAP_BUTTON, TAP_HUD, TAP_IN_LIST, TAP_PRESSED_CLASS, TapTracker, onTap, tapCounts, type TapCount, type TapRule } from '../src/ui/tap';
import { pressLines } from '../src/ui/debugDiagnostics';

/**
 * What a person would call a press. Curbside's owner: "I am still having ui press detection issues related to the pause,
 * map, view and menu buttons" (0.101.2, iPhone). A press that rolled 15 px, lasted 1.6 s or was taken away by the phone
 * did nothing.
 */

const box = { left: 100, top: 100, right: 144, bottom: 144 };

/** A press on the middle of the box, `[dx, dy]` further at `ms`, then up (or taken away). */
function press(rule: Readonly<TapRule> | undefined, moves: [number, number][], ms: number, { cancel = false, list = null as string | null } = {}) {
  const t = new TapTracker<string, string>();
  t.down('b', 1, 122, 122, 1000, box, list, 0, rule);
  for (const [dx, dy] of moves) t.move(1, 122 + dx, 122 + dy);
  const [dx, dy] = moves.at(-1) ?? [0, 0];
  const hit = cancel ? t.cancel(1, 1000 + ms) : t.up(1, 122 + dx, 122 + dy, 1000 + ms);
  return hit ? 'pressed' : t.loss;
}

describe('a button on the display', () => {
  it('fires however the thumb rolls near it and however long it stays', () => {
    for (const to of [[16, 0], [0, 30], [21, 21], [-30, 0], [0, -40]] as [number, number][]) expect(press(TAP_HUD, [to], 120), String(to)).toBe('pressed');
    expect(press(TAP_HUD, [], 30_000)).toBe('pressed');
    expect(press(TAP_HUD, [[12, 8]], 2500)).toBe('pressed');
    // Away and back again, as on the phone's own buttons.
    expect(press(TAP_HUD, [[80, 0], [10, 0]], 300)).toBe('pressed');
  });

  it('does not when the finger ends well away, or was a thumb that steers', () => {
    expect(press(TAP_HUD, [[60, 0]], 120)).toBe('travel');
    expect(press(TAP_HUD, [[30, 20]], 900)).toBe('travel');
  });

  it('counts a press the phone took away if it was short and still, not a swipe or a hold', () => {
    expect(press(TAP_HUD, [[2, 3]], 90, { cancel: true })).toBe('pressed');
    expect(press(TAP_HUD, [[0, 12]], 90, { cancel: true })).toBe('cancelled');
    expect(press(TAP_HUD, [], 900, { cancel: true })).toBe('cancelled');
  });

  it('fires once: a finger taken away has no release left, and one on another button is spent', () => {
    const t = new TapTracker<string>();
    t.down('pause', 1, 122, 122, 0, box, null, 0, TAP_HUD);
    t.down('map', 2, 122, 122, 10, box, null, 0, TAP_HUD);
    expect(t.cancel(1, 80)).toBe('pause');
    expect(t.up(1, 122, 122, 90)).toBeNull();
    expect(t.up(2, 122, 122, 100)).toBeNull();
    expect(t.loss).toBe('other');
  });
});

describe('a button in a menu', () => {
  it('fires near it, however long; taken away it does not', () => {
    expect(press(TAP_BUTTON, [[40, 0]], 3000)).toBe('pressed');
    expect(press(TAP_BUTTON, [[60, 0]], 100)).toBe('travel');
    expect(press(TAP_BUTTON, [], 90, { cancel: true })).toBe('cancelled');
  });

  it('in a list takes a roll along the row, but no push up or down', () => {
    expect(press(TAP_IN_LIST, [[30, 4]], 100, { list: 'l' })).toBe('pressed');
    expect(press(TAP_IN_LIST, [[0, 16]], 2000, { list: 'l' })).toBe('pressed');
    expect(press(TAP_IN_LIST, [[0, 22]], 100, { list: 'l' })).toBe('travel');
    // Pushed and brought back: still a push.
    expect(press(TAP_IN_LIST, [[0, 40], [0, 2]], 100, { list: 'l' })).toBe('travel');
    expect(press(TAP_IN_LIST, [], 90, { cancel: true, list: 'l' })).toBe('scrolled');
  });

  it('anything else, a map to drag, keeps the narrow rule', () => {
    expect(press(undefined, [[16, 0]], 100)).toBe('travel');
    expect(press(undefined, [], 1600)).toBe('time');
  });

  it('eats the browser’s click where the finger went down as well as where it ended', () => {
    const t = new TapTracker<string>();
    const rolled = (): void => {
      t.down('b', 1, 122, 122, 1000, box, null, 0, TAP_BUTTON);
      expect(t.up(1, 154, 122, 1100)).toBe('b');
    };
    rolled();
    expect(t.trailingClick(122, 122, 1150)).toBe(true);
    expect(t.trailingClick(154, 122, 1160)).toBe(false);
    rolled();
    expect(t.trailingClick(154, 122, 1150)).toBe(true);
  });
});

/** Just enough of a page for `onTap(…, { hud: true })`. */
class El extends EventTarget {
  readonly tagName: string = 'BUTTON';
  parentElement = null;
  readonly on = new Set<string>();
  readonly classList = { add: (c: string) => void this.on.add(c), remove: (c: string) => void this.on.delete(c), contains: (c: string) => this.on.has(c) };
  constructor(readonly id: string, readonly left = 0, readonly top = 0) {
    super();
  }
  matches() { return true; }
  contains(o: unknown) { return o === this; }
  closest(sel: string): El | null { return sel.includes('tap-hud') || sel.includes('button') ? this : null; }
  getBoundingClientRect() { return { left: this.left, top: this.top, right: this.left + 44, bottom: this.top + 44 }; }
}
class Zone extends El {
  override readonly tagName = 'DIV';
  readonly heard: string[] = [];
  override closest() { return null; }
}
class Pointer extends Event {
  pointerId = 0; clientX = 0; clientY = 0; pointerType = 'touch';
  constructor(type: string, { pointerId = 0, clientX = 0, clientY = 0 }: { pointerId?: number; clientX?: number; clientY?: number }) {
    super(type, { bubbles: true, cancelable: true });
    Object.assign(this, { pointerId, clientX, clientY });
  }
}

describe('onTap on the display', () => {
  const win = new EventTarget();
  const view = new El('view', 200, 16), map = new El('map', 252, 16), stick = new Zone('stick');
  const pressed: string[] = [], ticks: string[] = [];
  let clock = 50_000;

  beforeAll(async () => {
    vi.stubGlobal('window', win);
    vi.stubGlobal('Element', El);
    vi.stubGlobal('PointerEvent', Pointer);
    vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'visible' }));
    vi.stubGlobal('document', { hidden: false, head: { append: () => {} }, createElement: () => ({}), getElementsByClassName: () => [view, map], elementsFromPoint: () => [map, stick] });
    for (const el of [view, map]) onTap(el as unknown as HTMLElement, () => pressed.push(el.id), { hud: true, press: () => ticks.push(el.id) });
    for (const type of ['pointerdown', 'pointermove']) stick.addEventListener(type, (e) => stick.heard.push(`${type} ${(e as Pointer).clientX},${(e as Pointer).clientY}`));
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    clock += 5000;
    pressed.length = ticks.length = stick.heard.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  const send = (type: string, x: number, y: number, on: EventTarget = win) => {
    const e = new Pointer(type, { pointerId: 7, clientX: x, clientY: y });
    Object.defineProperty(e, 'timeStamp', { value: clock });
    on.dispatchEvent(e);
  };

  it('the nearer of two is pressed, with one tick, wherever the browser says the finger landed', () => {
    send('pointerdown', 246, 30, map); // in the gap, 2 px from `view`, 6 from `map`
    expect(ticks).toEqual(['view']);
    send('pointerup', 246, 30);
    expect(pressed).toEqual(['view']);
  });

  it('shows the press at once, also when down and up come together, and takes it off again', () => {
    send('pointerdown', 222, 38, view);
    send('pointerup', 222, 38);
    expect(view.on.has(TAP_PRESSED_CLASS)).toBe(true);
    vi.advanceTimersByTime(150);
    expect(view.on.has(TAP_PRESSED_CLASS)).toBe(false);
  });

  it('shows no press while the finger is too far away, and one again when it is back', () => {
    send('pointerdown', 222, 38, view);
    clock += 500;
    send('pointermove', 222, 120);
    expect(view.on.has(TAP_PRESSED_CLASS)).toBe(false);
    send('pointermove', 222, 44);
    expect(view.on.has(TAP_PRESSED_CLASS)).toBe(true);
    send('pointercancel', 222, 44);
    expect(pressed).toEqual([]);
  });

  it('gives a thumb that went down beside a button and pushes away to the stick below, from where it went down', () => {
    send('pointerdown', 270, 70, map); // 10 px under `map`
    send('pointermove', 270, 84);
    expect(stick.heard).toEqual([]);
    send('pointermove', 270, 95);
    expect(stick.heard).toEqual(['pointerdown 270,70', 'pointermove 270,95']);
    send('pointerup', 270, 95);
    expect(pressed).toEqual([]);
    // On the button itself it stays the button's.
    send('pointerdown', 270, 50, map);
    send('pointermove', 270, 95);
    expect(stick.heard).toHaveLength(2);
    send('pointerup', 270, 140);
  });

  it('a finger that lands beside a button and rolls on to it presses it, whatever the way', () => {
    for (const [x, y, dx, dy] of [[270, 70, 0, -22], [270, 70, 6, -34], [306, 38, -26, 0], [304, 68, -24, -24]]) {
      send('pointerdown', x, y, map);
      for (const k of [0.4, 0.7, 1]) send('pointermove', x + dx * k, y + dy * k);
      clock += 90;
      send('pointerup', x + dx, y + dy);
      expect(pressed.splice(0), `${x},${y} by ${dx},${dy}`).toEqual(['map']);
    }
    expect(stick.heard).toEqual([]);
  });

  it('a thumb that stays beside a button has what lies there after a moment, and presses nothing', () => {
    const lost = () => tapCounts().find((c) => c.control === 'map')?.lost.passed ?? 0;
    const before = lost();
    for (const dy of [0, 12, -14]) {
      send('pointerdown', 270, 70, map);
      if (dy) send('pointermove', 270, 70 + dy);
      clock += 400;
      vi.advanceTimersByTime(400);
      expect(stick.heard).toEqual([]);
      clock += 200;
      vi.advanceTimersByTime(200);
      expect(stick.heard.splice(0)).toEqual(['pointerdown 270,70', ...(dy ? [`pointermove 270,${70 + dy}`] : [])]);
      expect(map.on.has(TAP_PRESSED_CLASS)).toBe(false);
      clock += 900;
      send('pointerup', 270, 70 + dy);
    }
    expect(pressed).toEqual([]);
    // Lifted at the button, 0 and 14 px towards it: perhaps a press after all, so the report has it.
    expect(lost()).toBe(before + 2);
  });

  it('a quick tap beside a button is no hold because the frame was slow', () => {
    send('pointerdown', 270, 70, map);
    const down = clock;
    clock += 900;
    vi.advanceTimersByTime(600); // the timer runs, late, before the release that waits behind it
    const e = new Pointer('pointerup', { pointerId: 7, clientX: 270, clientY: 70 });
    Object.defineProperty(e, 'timeStamp', { value: down + 80 });
    win.dispatchEvent(e);
    expect(pressed).toEqual(['map']);
    vi.advanceTimersByTime(1000);
    expect(stick.heard).toEqual([]);
  });

  it('a finger the phone takes away between the button and the edge pressed nothing', () => {
    send('pointerdown', 270, 8, map);
    clock += 70;
    send('pointercancel', 270, 12);
    expect(pressed).toEqual([]);
    send('pointerdown', 270, 30, map);
    clock += 70;
    send('pointercancel', 270, 34);
    expect(pressed).toEqual(['map']);
  });

  it('a button that has gone from the display under the finger presses nothing', () => {
    const el = map as El & { checkVisibility?: () => boolean };
    send('pointerdown', 270, 38, map);
    el.checkVisibility = () => false;
    send('pointerup', 270, 38);
    delete el.checkVisibility;
    expect(pressed).toEqual([]);
  });

  it('a finger that leaves without a word doesn’t leave its button lit', () => {
    const touch = (type: string, on: [number, number, number][]) => {
      const list = on.map(([identifier, clientX, clientY]) => ({ identifier, clientX, clientY }));
      win.dispatchEvent(Object.assign(new Event(type), { touches: list, changedTouches: list }));
    };
    const down = new Pointer('pointerdown', { pointerId: 7, clientX: 270, clientY: 38 });
    Object.defineProperty(down, 'target', { value: map });
    Object.defineProperty(down, 'timeStamp', { value: clock });
    win.dispatchEvent(down);
    send('pointerdown', 270, 38, map);
    touch('touchstart', [[1, 270, 38]]);
    expect(map.on.has(TAP_PRESSED_CLASS)).toBe(true);
    clock += 3000;
    touch('touchstart', [[2, 600, 300]]);
    vi.advanceTimersByTime(300);
    expect(map.on.has(TAP_PRESSED_CLASS)).toBe(false);
    send('pointerup', 270, 38);
    expect(pressed).toEqual([]);
  });

  it('the report has every button of the display, however much was scrolled, and where near misses fell', () => {
    const of = (control: string, display: boolean, lost: TapCount['lost']): TapCount => ({ control, pressed: 1, lost, offX: 0, offY: 1, missX: 2, missY: 47, display });
    const lines = pressLines([
      ...Array.from({ length: 20 }, (_, i) => of(`row ${i}`, false, { scrolled: 4 })),
      of('sheet', false, { travel: 1 }), of('map-btn', true, {}), of('view-btn', true, { beside: 3 }),
    ]);
    expect(lines[1]).toBe('  view-btn: 1, lost beside 3 at 2,47 (0,1)');
    expect(lines[2]).toBe('  map-btn: 1 (0,1)');
    expect(lines[3]).toContain('sheet');
    expect(lines).toHaveLength(15);
  });

  it('counts what was lost, a tap that just missed too', () => {
    const of = (id: string) => tapCounts().find((c) => c.control === id);
    const before = of('map')?.lost.beside ?? 0;
    // On the page, 20 px under the button.
    const e = new Pointer('pointerdown', { pointerId: 7, clientX: 270, clientY: 80 });
    Object.defineProperty(e, 'target', { value: stick });
    Object.defineProperty(e, 'timeStamp', { value: clock });
    win.dispatchEvent(e);
    clock += 90;
    send('pointerup', 271, 81);
    expect(of('map')!.lost.beside).toBe(before + 1);
    expect(of('map')).toMatchObject({ display: true, missX: -4, missY: 42 });
    expect(of('view')!.pressed).toBeGreaterThanOrEqual(2);
    expect(of('view')!.lost.cancelled).toBe(1);
  });
});
