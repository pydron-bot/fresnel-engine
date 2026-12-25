/**
 * 6.18.1: the landing page's "What's new" reads `CHANGELOG.md` (examples/hub/changelog.ts): every release, newest
 * first, its `###` headlines, and its notes rendered from the changelog's small markdown.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inlineMarkdown, parseChangelog, renderMarkdown } from '../examples/hub/changelog';

describe('hub changelog', () => {
  it('reads every release of the real CHANGELOG.md, newest first, the top one this version', () => {
    const md = readFileSync(resolve(__dirname, '../CHANGELOG.md'), 'utf8');
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as { version: string };
    const releases = parseChangelog(md);
    expect(releases.length).toBe((md.match(/^## /gm) ?? []).length);
    const top = releases[0].version === 'Unreleased' ? releases[1] : releases[0];
    expect(top?.version).toBe(pkg.version);
    expect(releases[0].headlines.length).toBeGreaterThan(0);
    // Every release renders, with no markdown markers left over in its headings or bullets.
    for (const r of releases) {
      const html = renderMarkdown(r.body);
      expect(html).not.toMatch(/(^|>)#{2,} /);
      expect(html).not.toMatch(/<li>- /);
    }
  });

  it('skips an empty Unreleased section, keeps one with notes', () => {
    expect(parseChangelog('# Changelog\n\n## Unreleased\n\n## 1.0.0\n\n### A\n- a').map((r) => r.version)).toEqual(['1.0.0']);
    expect(parseChangelog('## Unreleased\n### Soon\n- b\n## 1.0.0\n- a').map((r) => r.version)).toEqual(['Unreleased', '1.0.0']);
  });

  it('renders headings, nested bullets with wrapped lines, and paragraphs', () => {
    const html = renderMarkdown(['### Title', '- one', '  wrapped', '  - nested', '    more', '- two', '', 'After.'].join('\n'));
    expect(html).toBe('<h4>Title</h4><ul><li>one wrapped<ul><li>nested more</li></ul></li><li>two</li></ul><p>After.</p>');
  });

  it('escapes HTML, then applies `code` and **bold** (not inside code)', () => {
    expect(inlineMarkdown('a <b> & `x < **y**` **z**')).toBe('a &lt;b&gt; &amp; <code>x &lt; **y**</code> <b>z</b>');
  });

  it('turns links to documents and secure pages into links, and leaves any other address as text', () => {
    expect(inlineMarkdown('See [the **plan**](docs/roadmap/plan.md#a).')).toBe(
      'See <a href="https://github.com/pydron-bot/fresnel-engine/blob/main/docs/roadmap/plan.md#a" target="_blank" rel="noopener">the <b>plan</b></a>.',
    );
    expect(inlineMarkdown('[x](https://example.com/a?b=1&c="d")')).toBe(
      '<a href="https://example.com/a?b=1&amp;c=&quot;d&quot;" target="_blank" rel="noopener">x</a>',
    );
    for (const text of ['[x](javascript:alert)', '[x](//example.com)', '[x](http://example.com)', '`[x](docs/a.md)`']) {
      expect(inlineMarkdown(text)).not.toContain('<a ');
    }
  });
});
