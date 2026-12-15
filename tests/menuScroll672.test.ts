import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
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
    const rule = html.slice(html.indexOf('.pm-box {'), html.indexOf('}', html.indexOf('.pm-box {')));
    expect(rule).toContain('overflow-y: auto');
    expect(rule).toContain('touch-action: pan-y');
  });
  it('every other element that scrolls in the page opts in too', () => {
    const scrollers = html.match(/^\s*\.[\w-]+ \{[^}]*overflow-y: (auto|scroll)[^}]*\}/gm) ?? [];
    for (const r of scrollers) expect(r).toContain('touch-action: pan-y');
  });
});
