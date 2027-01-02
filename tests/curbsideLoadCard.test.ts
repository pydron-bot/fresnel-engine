import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('examples/curbside-city/index.html', 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('showLoadFail'))!;

/** The start page, as far as the script that says "Could not load the game" needs it. */
function startPage() {
  const asked: string[] = [];
  const label = () => {
    const row: { children: { id: string }[]; appendChild(b: { id: string }): void } = { children: [], appendChild: (b) => void row.children.push(b) };
    return { textContent: '', parentNode: row };
  };
  const byId: Record<string, unknown> = { 'cs-loader-label': label(), 'cs-loader': { classList: { contains: () => false } } };
  const listeners: ((ev: unknown) => void)[] = [];
  const document = {
    getElementById: (id: string) => (asked.push(id), byId[id] ?? null),
    createElement: () => ({ id: '', style: {} }),
  };
  const window = { addEventListener: (type: string, f: (ev: unknown) => void) => void (type === 'error' && listeners.push(f)) };
  new Function('document', 'window', 'location', script)(document, window, { reload() {} });
  return { asked, byId, label, fail: (tagName: string) => listeners.forEach((f) => f({ target: { tagName } })) };
}

describe("Curbside's card for a game that can't be loaded", () => {
  it('keeps nothing of the page until it is needed: the first town would stay with it', () => {
    expect(startPage().asked).toEqual([]);
  });

  it('writes on the loading screen that is there when a script fails', () => {
    const page = startPage();
    const first = page.byId['cs-loader-label'] as { textContent: string };
    const second = (page.byId['cs-loader-label'] = page.label());
    page.fail('IMG');
    expect(second.textContent).toBe('');
    page.fail('SCRIPT');
    expect(second.textContent).toMatch(/Could not load the game/);
    expect(second.parentNode.children.map((b) => b.id)).toEqual(['cs-net-reload']);
    expect(first.textContent).toBe('');
  });
});
