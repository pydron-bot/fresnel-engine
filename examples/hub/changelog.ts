/**
 * The landing page's "What's new": the engine's `CHANGELOG.md`, read at build time (Vite's `?raw`, its own chunk,
 * loaded after the page has painted) so it is never out of date. The newest release is open; the next few are
 * collapsed to their headlines; the rest come with "Show all".
 *
 * The changelog's markdown is small: `## <version>`, `### <headline>`, bullets (`- `, nested by two spaces, wrapped
 * lines indented under them), paragraphs, `code`, **bold** and [links](docs/…). Everything is escaped before those are
 * applied.
 */

/** One release: its version and its `###` sections, as markdown. */
export interface ChangelogRelease {
  version: string;
  /** The `###` headlines, in order (empty when the release has none). */
  headlines: string[];
  /** The release's markdown below its `## ` line. */
  body: string;
}

/** The releases in `markdown`, newest first (as written). A `## Unreleased` section with nothing in it is skipped. */
export function parseChangelog(markdown: string): ChangelogRelease[] {
  const out: ChangelogRelease[] = [];
  let cur: { version: string; lines: string[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const body = cur.lines.join('\n').trim();
    if (body || !/^unreleased$/i.test(cur.version)) {
      const headlines = cur.lines.filter((l) => l.startsWith('### ')).map((l) => l.slice(4).trim());
      out.push({ version: cur.version, headlines, body });
    }
    cur = null;
  };
  for (const line of markdown.split(/\r?\n/)) {
    const h2 = /^## +(.+?)\s*$/.exec(line);
    if (h2) {
      flush();
      cur = { version: h2[1], lines: [] };
    } else if (cur) cur.lines.push(line);
  }
  flush();
  return out;
}

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Where the changelog's relative links (`docs/roadmap/…`) lead: the site has no copy of the documents. */
const REPOSITORY = 'https://github.com/pydron-bot/fresnel-engine/blob/main/';

/** `[text](docs/….md)` or `[text](https://…)`, on escaped text. Any other kind of address stays as it is written. */
const links = (escaped: string): string =>
  escaped.replace(/\[([^\]]+)\]\((https:\/\/[^\s()]+|[\w-][\w./#-]*)\)/g, (_, text: string, to: string) => {
    const href = to.startsWith('https://') ? to : REPOSITORY + to;
    return `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  });

/** `code`, **bold** and links, on escaped text (a backtick span is left as it is inside). */
export function inlineMarkdown(text: string): string {
  return escapeHtml(text)
    .split(/(`[^`]+`)/)
    .map((part) =>
      part.length > 2 && part.startsWith('`') && part.endsWith('`')
        ? `<code>${part.slice(1, -1)}</code>`
        : links(part).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'),
    )
    .join('');
}

/** A release's markdown body as HTML: `###` headings, nested bullet lists and paragraphs. */
export function renderMarkdown(body: string): string {
  const html: string[] = [];
  /** Open lists' item indents (0, 2, 4 … spaces), innermost last. */
  const lists: number[] = [];
  let item: string[] | null = null;
  let para: string[] | null = null;
  const endItem = () => {
    if (item) html.push(inlineMarkdown(item.join(' ')));
    item = null;
  };
  const endPara = () => {
    if (para) html.push(`<p>${inlineMarkdown(para.join(' '))}</p>`);
    para = null;
  };
  const closeListsTo = (indent: number) => {
    while (lists.length && lists[lists.length - 1] > indent) {
      endItem();
      html.push('</li></ul>');
      lists.pop();
    }
  };
  const closeAll = () => {
    closeListsTo(-1);
    endPara();
  };
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line) {
      endPara();
      continue;
    }
    const h3 = /^### +(.+)$/.exec(line);
    if (h3) {
      closeAll();
      html.push(`<h4>${inlineMarkdown(h3[1])}</h4>`);
      continue;
    }
    const li = /^( *)[-*] +(.*)$/.exec(line);
    if (li) {
      endPara();
      const indent = li[1].length;
      closeListsTo(indent);
      if (lists.length && lists[lists.length - 1] === indent) {
        endItem();
        html.push('</li><li>');
      } else {
        endItem();
        html.push('<ul><li>');
        lists.push(indent);
      }
      item = [li[2]];
      continue;
    }
    // A wrapped line: more of the open item, or of the paragraph.
    if (item && /^ /.test(line)) {
      item.push(line.trim());
      continue;
    }
    closeListsTo(-1);
    (para ??= []).push(line.trim());
  }
  closeAll();
  return html.join('');
}

/** Releases open on arrival (the newest) and collapsed below it before "Show all". */
const OPEN = 1;
const SHOWN = 5;

function releaseEl(r: ChangelogRelease, open: boolean): HTMLDetailsElement {
  const d = document.createElement('details');
  d.className = 'rel';
  d.open = open;
  const sum = document.createElement('summary');
  const heads = r.headlines.length ? r.headlines : [];
  sum.innerHTML =
    `<span class="rel-ver">${escapeHtml(r.version)}</span>` +
    (heads.length ? `<span class="rel-heads">${heads.map((h) => `<span>${inlineMarkdown(h)}</span>`).join('')}</span>` : '');
  d.append(sum);
  // The body is rendered when first opened (the whole changelog is ~200 KB of markdown).
  const body = document.createElement('div');
  body.className = 'rel-body';
  d.append(body);
  const fill = () => {
    if (!body.childElementCount) body.innerHTML = renderMarkdown(r.body);
  };
  if (open) fill();
  d.addEventListener('toggle', () => d.open && fill());
  return d;
}

/** Fill `root` with the releases. */
export function mountChangelog(root: HTMLElement, releases: ChangelogRelease[]): void {
  root.textContent = '';
  const list = document.createElement('div');
  list.className = 'rels';
  releases.slice(0, SHOWN).forEach((r, i) => list.append(releaseEl(r, i < OPEN)));
  root.append(list);
  if (releases.length > SHOWN) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn more';
    more.textContent = `Show all ${releases.length} releases`;
    more.addEventListener('click', () => {
      for (const r of releases.slice(SHOWN)) list.append(releaseEl(r, false));
      more.remove();
    });
    root.append(more);
  }
}

const root = typeof document !== 'undefined' ? document.getElementById('changelog') : null;
if (root) {
  // After the cards have painted: the changelog is its own chunk.
  requestAnimationFrame(() =>
    setTimeout(() => {
      import('../../CHANGELOG.md?raw')
        .then((m) => mountChangelog(root, parseChangelog(m.default)))
        .catch(() => {
          root.innerHTML = '<p class="rel-err">Couldn’t load the changelog. It’s in <code>CHANGELOG.md</code> in the repository.</p>';
        });
    }, 0),
  );
}
