import { describe, expect, it, vi } from 'vitest';
import { showNotLoaded } from '../examples/curbside-city/notLoaded';
import { NO_FLOAT_RT_MESSAGE } from '../src/core/rendererRecovery';

/** As much of a page as the card touches. */
function page(onLine = true) {
  const there: Any[] = [], on: Record<string, () => void> = {};
  const element = (): Any => ({ style: {}, children: [] as Any[], textContent: '', setAttribute() {}, addEventListener() {}, append(...c: Any[]) { this.children.push(...c); }, appendChild(c: Any) { this.children.push(c); }, remove() {} });
  const document = { body: { appendChild: (e: Any) => void there.push(e) }, createElement: element, getElementById: (id: string) => there.find((e) => e.id === id) ?? null };
  const words = () => JSON.stringify(there, (k, v) => (k === 'style' ? undefined : v));
  return { there, on, words, document, navigator: { onLine }, addEventListener: (n: string, fn: () => void) => void (on[n] = fn) };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

describe('a town that cannot start', () => {
  it('says which, and why in small print, once', () => {
    const p = page(), again = vi.fn();
    showNotLoaded(p as Any, 'The City', Error('maps/city.json: 503'), again);
    showNotLoaded(p as Any, 'The City', Error('another'), again);
    expect(p.there).toHaveLength(1);
    expect(p.words()).toMatch(/THE CITY DIDN’T LOAD.*maps\/city\.json: 503.*TRY AGAIN/);
    expect(p.on.online).toBeUndefined();
  });

  it('goes on by itself when the connection is back', () => {
    const p = page(false), again = vi.fn();
    showNotLoaded(p as Any, 'Palmera', 'Failed to fetch', again);
    expect(p.words()).toContain('no internet connection');
    p.on.online();
    expect(again).toHaveBeenCalledOnce();
  });

  it('offers no second try to a browser that can never draw it', () => {
    const p = page(false);
    showNotLoaded(p as Any, 'Palmera', Error(NO_FLOAT_RT_MESSAGE), vi.fn());
    expect(p.words()).toContain('Graphics not supported');
    expect(p.words()).not.toMatch(/TRY AGAIN|connection/);
    expect(p.on.online).toBeUndefined();
  });

  it('leaves the word to the card of lost graphics', () => {
    const p = page();
    p.there.push({ id: 'curbside-gpu-lost' });
    showNotLoaded(p as Any, 'Palmera', 'device lost', vi.fn());
    expect(p.there).toHaveLength(1);
  });
});
