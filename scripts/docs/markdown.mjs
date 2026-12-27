import { Marked } from 'marked';
import { importsOf, blocksOf, readMarks, setupNote } from './blocks.mjs';
import { escape, highlight } from './highlight.mjs';
import { apiAddress, headingId } from './links.mjs';

const lexer = new Marked({ gfm: true });

/** The words of some tokens without their marks, as a heading or a table's label shows them. */
export function plain(tokens = []) {
  return tokens
    .map((token) => (token.type === 'html' ? '' : token.type === 'br' ? ' ' : token.type === 'image' ? token.text : token.tokens ? plain(token.tokens) : unescape(token.text ?? token.raw)))
    .join('');
}
const unescape = (text) => text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[name]);

/** The headings of a Markdown file with GitHub's ids. */
export function headingsOf(source) {
  const used = new Map();
  const found = [];
  lexer.walkTokens(lexer.lexer(source), (token) => {
    if (token.type !== 'heading') return;
    const title = plain(token.tokens);
    found.push({ depth: token.depth, title, id: headingId(title, used) });
  });
  return found;
}

/** Code in a line, with places to break a long path. A name breaks on a small phone only (docs.css), a very long one anywhere. */
const breaks = (text) =>
  escape(text)
    .replace(/(?<=\w)\/(?=\w)/g, '/<wbr>')
    .replace(/\w{17,}/g, (name) => name.replace(/(?<=[a-z])(?=[A-Z])|(?<=_)(?=\w)/g, name.length > 24 ? '<wbr>' : '<wbr class="name">'));

const firstSentence = (text) => {
  const sentence = /^.*?[.!?](?=\s|$)/s.exec(text.replace(/\s+/g, ' ').trim())?.[0] ?? text;
  return sentence.length > 170 ? sentence.slice(0, 160).replace(/\s\S*$/, '') + '…' : sentence;
};
const isNumber = (text) => /^[~≈<>≤≥+−-]?\s*[\d.,]+\s*(%|ms|MB|KB|kB|m|s|×|x)?$/.test(text);
const NOTES = { NOTE: 'Note', TIP: 'Tip', IMPORTANT: 'Important', WARNING: 'Warning', CAUTION: 'Take care' };

/**
 * One Markdown file as HTML.
 * @param {string} source
 * @param {{ file: string, title: string, status?: string }} page
 * @param {{ api: object, link: Function, image: Function, card: Function, titleOf: Function }} site what the build knows: see build.mjs
 */
export function render(source, page, { api, link, image, card, titleOf }) {
  const problems = [];
  const lineOf = (raw) => source.slice(0, Math.max(0, source.indexOf(raw))).split('\n').length;
  const wrong = (raw, text) => (problems.push(`${page.file}:${lineOf(raw)} ${text}`), '');
  const used = new Map();
  const sections = [];
  const blocks = blocksOf(source, page.file);
  const imports = importsOf(blocks);
  // `tank.setMaterial(id)` in the page's code: here `setMaterial` is not the export of that name.
  const methods = new Set(blocks.flatMap((block) => [...block.code.matchAll(/\.(\w+)\(/g)].map(([, name]) => name)));
  // Each name is a link once a section.
  let linked = new Set();
  let quiet = false;

  function apiLink(text) {
    const name = /^([A-Za-z_$][\w$]*)(?:$|[.(<])/.exec(text)?.[1];
    if (!name || quiet || linked.has(name) || (methods.has(name) && !imports.has(name))) return undefined;
    const found = Object.entries(api.entries).filter(([, names]) => name in names.supported || name in names.experimental);
    // A plain lower-case word is an export only when the page imports it: `layer` or `fixed` is usually an option.
    if (!found.length || (!imports.has(name) && !/^[A-Z]|[a-z][A-Z]/.test(name))) return undefined;
    const [entry, names] = found.find(([path]) => path === imports.get(name)) ?? found.find(([, all]) => name in all.supported) ?? found[0];
    linked.add(name);
    const isNew = name in names.experimental && page.status !== 'experimental';
    return `<a class="api${isNew ? ' new' : ''}" href="${apiAddress(name, entry)}"${isNew ? ' title="Experimental: may change in any release"' : ''}><code>${breaks(text)}</code></a>`;
  }

  const row = (tokens, separator) => tokens.length > 1 && tokens.every((token, i) => (i % 2 ? token.type === 'text' && separator.test(token.raw) : token.type === 'link'));
  const renderer = {
    html(token) {
      return /^\s*(<!--[\s\S]*?-->\s*)+$/.test(token.raw) ? '' : wrong(token.raw, `raw HTML: ${token.raw.trim().slice(0, 60)}`);
    },
    heading({ tokens, depth }) {
      const title = plain(tokens);
      const id = headingId(title, used);
      quiet = true;
      const text = this.parser.parseInline(tokens);
      quiet = false;
      if (depth < 3) linked = new Set();
      sections.push({ id, title, depth, text: '' });
      // The menu's name stands at the top of the page. The file keeps its own on GitHub.
      if (sections.length === 1 && depth === 1) return `<h1 id="${id}">${escape(page.title)}</h1>\n<!--head-->`;
      const level = Math.max(2, depth);
      return `<h${level} id="${id}">${text}<a class="anchor" href="#${id}" aria-label="Link to ${escape(title)}">#</a></h${level}>\n`;
    },
    paragraph({ tokens, raw }) {
      const only = tokens.length === 1 ? tokens[0] : undefined;
      const example = only?.type === 'link' && card(link(only.href, page.file));
      if (example) return example;
      const section = sections.at(-1);
      if (row(tokens, /^\s*·\s*$/)) return `<p class="links">${tokens.filter((_, i) => !(i % 2)).map((token) => this.parser.parseInline([token])).join('')}</p>\n`;
      if (section && !section.text) section.text = firstSentence(plain(tokens));
      const text = this.parser.parseInline(tokens);
      if (tokens.every((token) => token.type === 'image' || !token.raw.trim())) return `<div class="shots">${text}</div>\n`;
      return raw.trim() ? `<p>${text}</p>\n` : '';
    },
    blockquote({ tokens }) {
      const first = tokens[0]?.tokens?.[0];
      const kind = /^\[!(\w+)\]\s*/.exec(first?.text ?? '');
      if (kind && NOTES[kind[1]]) {
        first.text = first.raw = first.text.slice(kind[0].length);
        if (first.tokens) first.tokens = [{ type: 'text', raw: first.text, text: first.text }];
        return `<aside class="note ${kind[1].toLowerCase()}"><strong>${NOTES[kind[1]]}</strong>${this.parser.parse(tokens)}</aside>\n`;
      }
      return `<aside class="note">${this.parser.parse(tokens)}</aside>\n`;
    },
    code({ raw, text, lang = '' }) {
      let marks, colours;
      try {
        marks = readMarks(lang);
        if (marks.language === 'mermaid') return wrong(raw, 'a mermaid drawing: use an SVG in docs/diagrams');
        colours = highlight(marks.language, text);
      } catch (error) {
        return wrong(raw, error.message);
      }
      const note = marks.with ? setupNote(marks.with) : marks.nocheck !== undefined ? 'Not compiled by our checks: ' + marks.nocheck + '.' : '';
      // On a phone the folders make way for the file's own name.
      const [, folders, name] = /^(.*\/)?(.*)$/.exec(marks.file?.split('#')[0] ?? colours.name);
      return (
        `<figure class="code"><figcaption><span>${folders ? `<i>${escape(folders)}</i>` : ''}${escape(name)}</span></figcaption>` +
        `<pre tabindex="0"><code>${colours.html}</code></pre>${note && `<p>${escape(note).replace(/`([^`]+)`/g, '<code>$1</code>')}</p>`}</figure>\n`
      );
    },
    table({ header, rows }) {
      // On a phone a wide table is a card for each row: with more than three columns, or three with much to read.
      const longest = Math.max(...rows.map((cells) => plain(cells.flatMap((cell) => cell.tokens)).length));
      // Rows without a first cell go on with the thing named above them: on a phone its name stands over its rows.
      const sets = header.length > 2 && rows.filter((cells) => !plain(cells[0].tokens).trim()).length > rows.length / 3;
      const wide = !sets && (header.length > 3 || (header.length === 3 && longest > 120));
      const labels = header.map((cell) => plain(cell.tokens).trim());
      const figures = header.map((_, i) => rows.every((cells) => isNumber(plain(cells[i].tokens).trim())));
      const cell = (tag, role) => (one, i) => {
        const style = [figures[i] && 'num', one.align && 'to-' + one.align].filter(Boolean).join(' ');
        const inside = this.parser.parseInline(one.tokens);
        // One box for the value, beside its label.
        const text = tag === 'td' && wide ? `<div>${inside}</div>` : inside;
        return `<${tag} role="${role}"${style && ` class="${style}"`}${tag === 'td' && wide && labels[i] ? ` data-label="${escape(labels[i])}"` : ''}>${text}</${tag}>`;
      };
      const head = labels.some(Boolean) ? `<thead role="rowgroup"><tr role="row">${header.map(cell('th', 'columnheader')).join('')}</tr></thead>` : '';
      const body = rows.map((cells) => `<tr role="row">${cells.map(cell('td', 'cell')).join('')}</tr>`).join('\n');
      return `<div class="table${wide ? ' wide' : sets ? ' sets' : ''}"${sets ? ` style="--rest: ${header.length - 2}"` : ''}><table role="table">${head}<tbody role="rowgroup">${body}</tbody></table></div>\n`;
    },
    codespan({ text }) {
      return apiLink(text) ?? `<code>${breaks(text)}</code>`;
    },
    link({ href, tokens, raw }) {
      const to = link(href, page.file);
      if (to.problem) wrong(raw, to.problem);
      const before = quiet;
      quiet = true;
      // A file's name says little where its page has one.
      const text = (/^`?[\w./-]+\.md`?$/.test(plain(tokens)) && to.path && !to.problem && escape(titleOf(to.path))) || this.parser.parseInline(tokens);
      quiet = before;
      const out = to.kind === 'github' || to.kind === 'web';
      return `<a href="${escape(to.href)}"${out ? ` class="out" rel="noopener"${to.kind === 'github' ? ' title="On GitHub"' : ''}` : ''}>${text}</a>${to.log ? ' <small class="log">work log</small>' : ''}`;
    },
    image({ href, text, raw }) {
      const { src, width, height, svg, problem } = image(href, page.file);
      if (problem) return wrong(raw, problem);
      if (!text) wrong(raw, 'a picture without alt text');
      // A drawing stands in the page itself, so that it takes the page's colours.
      if (svg) return svg.trim().replace('<svg ', `<svg class="drawing" role="img" aria-label="${escape(text)}" `);
      return `<img src="${escape(src)}" alt="${escape(text)}" width="${width}" height="${height}" loading="lazy" decoding="async">`;
    },
  };
  const marked = new Marked({ gfm: true, renderer });
  const html = marked.parse(source);
  if (sections[0]?.depth !== 1) problems.push(`${page.file}:1 a page starts with its "# " title`);
  return { html, sections, imports, problems };
}
