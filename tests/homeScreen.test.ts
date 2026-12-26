/** An iPhone's Home Screen app opened upright and turned stays a status bar short until `viewport-fit` changes. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillHomeScreen, homeScreenReport, missingHeight, withoutViewportFit } from '../src/offline';

const PAGE = readFileSync('examples/curbside-city/index.html', 'utf8');
const CONTENT = /<meta name="viewport" content="([^"]*)"/.exec(PAGE)![1];
const turned = { installed: true, width: 852, height: 334, screenWidth: 393, screenHeight: 852 };

describe('missingHeight', () => {
  it('finds the status bar taken off a turned iPhone, whichever way round iOS gives the screen', () => {
    expect(missingHeight(turned)).toBe(59);
    expect(missingHeight({ ...turned, screenWidth: 852, screenHeight: 393 })).toBe(59);
    expect(missingHeight({ ...turned, height: 393 })).toBe(0);
  });
  it('leaves upright, half-turned, keyboard, tab and iPad sizes alone', () => {
    expect(missingHeight({ ...turned, width: 393, height: 793 })).toBe(0);
    expect(missingHeight({ ...turned, width: 734 })).toBe(0);
    expect(missingHeight({ ...turned, height: 190 })).toBe(0);
    expect(missingHeight({ ...turned, installed: false })).toBe(0);
    expect(missingHeight({ installed: true, width: 1194, height: 810, screenWidth: 834, screenHeight: 1194 })).toBe(0);
  });
});

/** A phone whose page is short until the viewport tag has been without `viewport-fit` for a frame, `deaf` times over. */
function phone(opts: { standalone?: boolean; deaf?: number; scrolls?: boolean } = {}) {
  const win = new EventTarget() as EventTarget & Record<string, unknown>;
  const doc = new EventTarget() as EventTarget & Record<string, unknown>;
  const written: string[] = [];
  let content = CONTENT;
  let deaf = opts.deaf ?? 0;
  const resize = (w: number, h: number) => {
    win.innerWidth = w;
    win.innerHeight = h;
    win.dispatchEvent(new Event('resize'));
  };
  const meta = {
    get content() {
      return content;
    },
    set content(v: string) {
      content = v;
      written.push(v);
      if (v === CONTENT) resize(852, win.innerHeight as number);
      else if (deaf-- <= 0) resize(734, 393);
    },
  };
  const root = { style: { minHeight: '' }, overflowY: opts.scrolls ? 'visible' : 'hidden' };
  const sheets: { textContent: string }[] = [];
  Object.assign(doc, { hidden: false, querySelector: () => meta, documentElement: root, createElement: () => ({ textContent: '' }), head: { append: (el: (typeof sheets)[0]) => sheets.push(el) } });
  // iOS only looks at where the page is when it really scrolls, and a page has to be taller than the screen for that.
  const went: number[] = [];
  const scrollTo = (_x: number, y: number) => {
    if (y && !root.style.minHeight.includes('1px')) return;
    if (y === win.scrollY) return;
    went.push(y);
    win.scrollY = y;
    if (y === 0) win.fingerOff = 0;
  };
  Object.assign(win, {
    document: doc,
    navigator: { standalone: opts.standalone ?? true },
    screen: { width: 393, height: 852 },
    innerWidth: 393,
    innerHeight: 793,
    scrollY: 0,
    fingerOff: 0,
    scrollTo,
    getComputedStyle: (el: typeof root) => el,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  });
  const turn = (w: number, h: number) => {
    resize(w, h);
    win.dispatchEvent(new Event('orientationchange'));
  };
  fillHomeScreen(win as unknown as Window & typeof globalThis);
  /** A thumb put down on the glass at `y`; the function lifts it again. */
  const press = (y: number, others = 0) => {
    const say = (type: string, touches: number) =>
      win.dispatchEvent(Object.assign(new Event(type), { touches: { length: touches }, changedTouches: [{ screenY: y, clientY: y + (win.fingerOff as number) }] }));
    say('touchstart', others + 1);
    return () => say('touchend', others);
  };
  return { win, written, turn, meta, root, sheets, went, press };
}

describe('fillHomeScreen', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gets the whole height back after a turn, and puts the viewport tag back as it was', () => {
    const p = phone();
    vi.advanceTimersByTime(2000);
    expect(p.written).toEqual([]);
    p.turn(852, 334);
    vi.advanceTimersByTime(2000);
    expect([p.win.innerWidth, p.win.innerHeight]).toEqual([852, 393]);
    expect(p.written).toEqual([withoutViewportFit(CONTENT), CONTENT]);
    expect(p.written[0]).not.toContain('viewport-fit');
    expect(p.written[0]).toContain('user-scalable=no');
  });

  it('sees the height go after a game was opened sideways, though the page is not told', () => {
    const p = phone();
    p.turn(852, 393);
    vi.advanceTimersByTime(1500);
    p.win.innerHeight = 334;
    vi.advanceTimersByTime(10_000);
    expect(p.win.innerHeight).toBe(393);
    expect(p.written).toEqual([withoutViewportFit(CONTENT), CONTENT]);
  });

  it('tries again when iOS was not listening, but not for ever', () => {
    const late = phone({ deaf: 2 });
    late.turn(852, 334);
    vi.advanceTimersByTime(5000);
    expect(late.win.innerHeight).toBe(393);
    const never = phone({ deaf: 1000 });
    never.turn(852, 334);
    vi.advanceTimersByTime(60_000);
    const tried = never.written.length;
    expect(tried).toBe(8);
    expect(never.meta.content).toBe(CONTENT);
    never.turn(852, 334);
    vi.advanceTimersByTime(60_000);
    expect(never.written.length).toBe(tried * 2);
  });

  it('makes an upright page as tall as the screen under a see-through status bar', () => {
    const p = phone();
    expect(p.sheets[0].textContent).toContain('min-height: calc(100% + env(safe-area-inset-top))');
    // Sideways a page taller than the screen can be left scrolled.
    expect(p.sheets[0].textContent).toMatch(/^@media \(orientation: portrait\)/);
  });

  it('does nothing in a browser tab', () => {
    const p = phone({ standalone: false });
    expect(p.root.style).toEqual({ minHeight: '' });
    p.turn(852, 334);
    vi.advanceTimersByTime(5000);
    expect(p.written).toEqual([]);
    expect(p.sheets).toEqual([]);
    expect(p.went).toEqual([]);
  });

  it('lines the touches up again after every turn, and leaves the page as it was', () => {
    const p = phone();
    vi.advanceTimersByTime(20_000);
    for (let i = 0; i < 3; i++) {
      p.turn(393, 793);
      vi.advanceTimersByTime(3000);
      p.turn(852, 393);
      p.win.fingerOff = 59;
      p.went.length = 0;
      vi.advanceTimersByTime(400);
      expect(p.win.fingerOff).toBe(0);
      expect(p.went).toEqual([1, 0]);
      expect(p.root.style.minHeight).toBe('');
    }
    expect(p.written).toEqual([]);
    // iOS may still be busy with the turn at the first look, so again within a second, and a few times more.
    p.win.fingerOff = 59;
    vi.advanceTimersByTime(700);
    expect(p.win.fingerOff).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(p.went).toEqual([1, 0, 1, 0, 1, 0, 1, 0, 1, 0]);
    // And then never again.
    vi.advanceTimersByTime(600_000);
    expect(p.went).toHaveLength(10);
  });

  it('lines them up after a return from the background, and after the height has been given back', () => {
    const p = phone();
    p.turn(852, 334);
    vi.advanceTimersByTime(2000);
    expect(p.win.innerHeight).toBe(393);
    expect(p.went.slice(0, 2)).toEqual([1, 0]);
    vi.advanceTimersByTime(60_000);
    p.went.length = 0;
    p.win.fingerOff = 59;
    (p.win.document as EventTarget).dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(400);
    expect(p.win.fingerOff).toBe(0);
  });

  it('never moves the page under a finger, and does it when the last one is lifted', () => {
    const p = phone();
    p.turn(852, 393);
    p.win.fingerOff = 59;
    const lift = p.press(300);
    vi.advanceTimersByTime(60_000);
    expect(p.went).toEqual([]);
    p.press(200, 1)();
    vi.advanceTimersByTime(100);
    expect(p.went).toEqual([]);
    lift();
    vi.advanceTimersByTime(100);
    expect(p.went).toEqual([1, 0]);
  });

  it.each([59, -59])('puts it right when a touch comes in %i px from the finger, twice at most', (off) => {
    const p = phone();
    p.turn(852, 393);
    vi.advanceTimersByTime(60_000);
    for (const tries of [2, 4, 4]) {
      p.win.fingerOff = off;
      if (tries === 2) p.went.length = 0;
      p.press(30)();
      vi.advanceTimersByTime(100);
      expect(p.went.length).toBe(tries);
    }
    expect(homeScreenReport(p.win as unknown as Window & typeof globalThis)).toContain(`finger off by ${-off}`);
  });

  it('leaves alone a page that people scroll, and one moved for the keyboard', () => {
    const p = phone({ scrolls: true });
    p.turn(852, 393);
    vi.advanceTimersByTime(60_000);
    expect(p.went).toEqual([]);
    const q = phone();
    Object.assign(q.win, { visualViewport: Object.assign(new EventTarget(), { height: 190, scale: 1, offsetTop: 120, pageTop: 120 }) });
    q.turn(852, 393);
    vi.advanceTimersByTime(60_000);
    expect(q.went).toEqual([]);
  });

  it('says in one line what happened, and nothing in a browser tab', () => {
    const p = phone();
    p.turn(852, 334);
    vi.advanceTimersByTime(3000);
    const said = homeScreenReport(p.win as unknown as Window & typeof globalThis);
    expect(said).toMatch(/page 852x393, screen 393x852, scrolled 0, .*1 turns, height given back 1x, touches lined up 3x/);
    const tab = phone({ standalone: false });
    expect(homeScreenReport(tab.win as unknown as Window & typeof globalThis)).toBe('');
  });
});
