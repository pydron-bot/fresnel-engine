/** An iPhone's Home Screen app opened upright and turned stays a status bar short until `viewport-fit` changes. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillHomeScreen, missingHeight, withoutViewportFit } from '../src/offline';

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
function phone(opts: { standalone?: boolean; deaf?: number } = {}) {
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
  const root = { style: {} as { minHeight?: string } };
  Object.assign(doc, { hidden: false, querySelector: () => meta, documentElement: root });
  Object.assign(win, {
    document: doc,
    navigator: { standalone: opts.standalone ?? true },
    screen: { width: 393, height: 852 },
    innerWidth: 393,
    innerHeight: 793,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  });
  const turn = (w: number, h: number) => {
    resize(w, h);
    win.dispatchEvent(new Event('orientationchange'));
  };
  fillHomeScreen(win as unknown as Window & typeof globalThis);
  return { win, written, turn, meta, root };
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
    expect(phone().root.style.minHeight).toContain('env(safe-area-inset-top)');
  });

  it('does nothing in a browser tab', () => {
    const p = phone({ standalone: false });
    expect(p.root.style).toEqual({});
    p.turn(852, 334);
    vi.advanceTimersByTime(5000);
    expect(p.written).toEqual([]);
  });
});
