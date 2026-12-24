import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// 6.7.2: Curbside's menu (Settings & Save, Jobs & Modes, …) couldn't be scrolled on a phone. The page sets
// `touch-action: none` and `blockBrowserGestures` cancels every one-finger touchmove outside `[data-scroll]`,
// so a scrolling panel must carry `data-scroll` and `touch-action: pan-y`.
describe('Curbside menu scrolls on touch', () => {
  const html = readFileSync(resolve(__dirname, '../examples/curbside-city/index.html'), 'utf8');
  it('the scrolling menu box opts into the gesture guard', () => {
    expect(html).toMatch(/<div class="pm-box"[^>]*\bdata-scroll\b/);
  });
  it('the scrolling menu box allows vertical touch panning', () => {
    const css = readFileSync(resolve(__dirname, '../examples/curbside-city/ui/hub.css'), 'utf8');
    const rule = css.slice(css.indexOf('.pm-box {'), css.indexOf('}', css.indexOf('.pm-box {')));
    expect(rule).toContain('overflow-y: auto');
    expect(rule).toContain('touch-action: pan-y');
  });
  // The menus' rules moved from the page into ui/*.css: every one of those sheets is held to it now.
  it('every other element that scrolls, in the page or in any style sheet of the interface, opts in too', () => {
    const dir = resolve(__dirname, '../examples/curbside-city/ui');
    const sheets = [html, ...readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => readFileSync(resolve(dir, f), 'utf8'))];
    const scrollers = sheets.flatMap((css) => css.match(/^\s*[.#][^{}]*\{[^}]*overflow-y: (auto|scroll)[^}]*\}/gm) ?? []);
    expect(scrollers.length).toBeGreaterThan(5);
    for (const r of scrollers) expect(r).toContain('touch-action: pan-y');
  });
});
