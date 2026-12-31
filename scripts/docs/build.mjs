/** Makes the documentation reader from the repository's Markdown. docs/site.json says what is in it and in what order. */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import { FEATURES } from '../../examples/features/catalog.ts';
import { pictureSize } from '../../src/vite/manifest.ts';
import { SITE } from './blocks.mjs';
import { escape } from './highlight.mjs';
import { apiAddress, pagesOf, resolveLink, siteAddress } from './links.mjs';
import { headingsOf, render } from './markdown.mjs';

export const KINDS = { lesson: 'Lesson', 'how-to': 'How-to', explanation: 'How it works', reference: 'Reference' };
export const STANDING = {
  supported: ['Supported', 'The engine names on this page follow the compatibility rules.'],
  experimental: ['Experimental', 'Engine names on this page may change in any release.'],
};
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
export const readSite = () => json(SITE);

/** One example of site.json: a feature page takes its words from the catalog. */
export function exampleOf(site, id) {
  const one = site.examples[id];
  if (!one) throw new Error(`${SITE} has no example "${id}"`);
  if (!one.feature) return one;
  const { title, summary, cost } = FEATURES.find((feature) => feature.slug === one.feature);
  const price = cost.find(([label]) => label === one.cost);
  return { ...one, path: `examples/features/${one.feature}/index.html`, title, text: summary, cost: price?.join(': ') };
}

const address = (path) => (path.startsWith('http') ? path : '../' + siteAddress(path));
/** Where an example opens: its page, with the `query` it may have (one game shown at several steps). */
const addressOf = ({ path, query = '' }) => address(path) + query;

/**
 * Every page, before it goes into its frame.
 * @param {object} site as docs/site.json
 * @param {(path: string) => string} [read] so that a test can bring its own files
 */
export function readPages(site = readSite(), read = (path) => readFileSync(path, 'utf8')) {
  const api = json('scripts/api/api.json');
  const files = new Map();
  const cache = new Map();
  const anchors = (file) => {
    if (!cache.has(file)) cache.set(file, new Set(headingsOf(read(file)).map((heading) => heading.id)));
    return cache.get(file);
  };
  const titles = new Map(pagesOf(site).map((page) => [page.file, page.title]));
  const titleOf = (path) => titles.get(path) ?? headingsOf(read(path))[0]?.title;
  const link = (href, from) => resolveLink(href, from, { site, anchors });
  /** Pictures go beside the pages under a flat name, with their size in the page, so that nothing jumps when they come. */
  const picture = (path) => {
    const name = 'img/' + path.replace(/^docs\//, '').replaceAll('/', '-');
    const file = files.get(name) ?? readFileSync(path);
    files.set(name, file);
    return { src: './' + name, ...pictureSize(file) };
  };
  const image = (href, from) => {
    const path = posix.join(dirname(from), decodeURIComponent(href));
    if (!existsSync(path)) return { problem: `${path} does not exist` };
    return path.endsWith('.svg') ? { svg: readFileSync(path, 'utf8') } : picture(path);
  };
  const exampleCard = (id) => {
    const example = exampleOf(site, id);
    const { title, text, cost, picture: file, alt } = example;
    const { src, width, height } = picture(file);
    const scene = example.feature || ['starter','frame-lab','courtyard','from-three'].includes(id) || id.startsWith('night-round');
    return (
      `<a class="card" href="${escape(addressOf(example))}"${scene ? ' data-scene' : ''}><img src="${src}" alt="${escape(alt)}" width="${width}" height="${height}" loading="lazy" decoding="async">` +
      `<span><b>${escape(title)}</b><span>${escape(text)}</span>${cost ? `<small>${escape(cost)}</small>` : ''}<i>Open live</i></span></a>\n`
    );
  };
  // Several examples may open the same page: the first one is its card in a text.
  const live = new Map(
    Object.keys(site.examples)
      .reverse()
      .map((id) => [addressOf(exampleOf(site, id)), id]),
  );
  const card = (to) => (to.kind === 'site' && live.has(to.href) ? exampleCard(live.get(to.href)) : undefined);
  const pages = pagesOf(site).map((page) => ({ ...page, ...render(read(page.file), page, { api, link, image, card, titleOf }) }));
  return { site, pages, files, exampleCard, picture };
}

const version = () => json('package.json').version;
const kindLine = (page) => KINDS[page.kind] + (page.status ? ` · <span class="${page.status}">${STANDING[page.status][0]}</span>` : '');

function menu(site, current) {
  const item = (page) =>
    `<li><a href="${page.name}.html"${page.name === current?.name ? ' aria-current="page"' : ''}>${escape(page.title)}${page.status === 'experimental' ? '<small title="Experimental">Experimental</small>' : ''}</a></li>`;
  return site.sections
    .filter((section) => pagesOf({ sections: [section] }).length)
    .map((section) => {
      const open = !current || section.id === current.section.id;
      const groups = section.groups
        .map((group) => ({ ...group, pages: group.pages.filter((page) => page.status !== 'waiting') }))
        .filter((group) => group.pages.length)
        .map((group) => `${group.title ? `<h3>${escape(group.title)}</h3>` : ''}<ul>${group.pages.map(item).join('')}</ul>`);
      return `<details${open ? ' open' : ''}><summary>${escape(section.title)}</summary>${groups.join('')}</details>`;
    })
    .join('\n');
}

const contents = (page) =>
  page.sections
    .filter((section) => section.depth === 2 || section.depth === 3)
    .map((section) => `<li${section.depth === 3 ? ' class="deep"' : ''}><a href="#${section.id}">${escape(section.title)}</a></li>`)
    .join('');

function article(page, { site, pages, exampleCard }) {
  const at = pages.indexOf(page);
  const step = (to, word, style) => (to ? `<a class="${style}" href="${to.name}.html"><small>${word}</small><b>${escape(to.title)}</b></a>` : '<span></span>');
  const list = contents(page);
  const [badge, meaning] = STANDING[page.status] ?? [];
  const studio = page.studio && exampleOf(site, page.studio);
  const head =
    `<p class="meta"><span>${KINDS[page.kind]}</span>${badge ? `<span class="${page.status}" title="${meaning}">${badge}</span>` : ''}<span>Version ${version()}</span></p>\n` +
    (page.status === 'experimental' ? `<p class="standing">${meaning}</p>\n` : '') +
    (page.exercise
      ? `<section class="try" aria-label="Interactive example" data-exercise="${escape(page.exercise)}" hidden><button type="button" aria-expanded="false">Run on this page</button></section>\n`
      : '') +
    (page.live?.length ? `<div class="cards">${page.live.map(exampleCard).join('')}</div>\n` : '') +
    (list ? `<details class="contents"><summary>On this page</summary><ul>${list}</ul></details>\n` : '');
  const names = [...page.imports].sort(([a], [b]) => a.localeCompare(b));
  return (
    `<p class="where"><a href="./index.html#${page.section.id}">${escape(page.section.title)}</a></p>\n` +
    page.html.replace('<!--head-->', () => head) +
    '<footer>\n' +
    (names.length ? `<details class="uses"><summary>Exports used here</summary><p>${names.map(([name, entry]) => `<a href="${apiAddress(name, entry)}"><code>${name}</code></a>`).join(' ')}</p></details>\n` : '') +
    `<p class="tools">${studio ? `<a href="${addressOf(studio)}">Open in Studio</a>` : ''}<a href="${site.repository}/edit/main/${page.file}" rel="noopener">Edit this page</a></p>\n` +
    `<nav class="steps" aria-label="Previous and next page">${step(pages[at - 1], 'Previous', 'back')}${step(pages[at + 1], 'Next', 'next')}</nav>\n</footer>`
  );
}

function home({ site, pages, picture }) {
  const { title, lead, doors, more } = site.home;
  /** A door leads to the first page to read. */
  const door = (one) => {
    if (!pages.some((page) => page.name === one.page)) throw new Error(`${SITE}: the door "${one.title}" leads to "${one.page}", which is no page`);
    const { src, width, height } = picture(one.picture);
    return `<a class="door" href="${one.page}.html"><img src="${src}" alt="" width="${width}" height="${height}" decoding="async"><b>${escape(one.title)}</b><span>${escape(one.text)}</span></a>`;
  };
  const item = (page) => `<li><a href="${page.name}.html"><b>${escape(page.title)}</b><span>${escape(page.text)}</span><small>${kindLine(page)}</small></a></li>`;
  const section = (one) => {
    const inside = pages.filter((page) => page.section.id === one.id);
    if (!inside.length) return '';
    const groups = one.groups.map((group) => ({ title: group.title, pages: inside.filter((page) => group.pages.some(({ file }) => file === page.file)) }));
    return (
      `<section><h2 id="${one.id}">${escape(one.title)}</h2><p>${escape(one.text)}</p>` +
      groups.filter((group) => group.pages.length).map((group) => `${group.title ? `<h3>${escape(group.title)}</h3>` : ''}<ul class="list">${group.pages.map(item).join('')}</ul>`).join('') +
      '</section>'
    );
  };
  return (
    `<h1 id="top">${escape(title)}</h1>\n<p class="lead">${escape(lead)}</p>\n<nav class="doors" aria-label="Where to begin">${doors.map(door).join('')}</nav>\n` +
    `<p class="standing"><b>Experimental</b> pages use engine names that may change in any release. <b>Supported</b> names stay until they have been deprecated first.</p>\n` +
    site.sections.map(section).join('\n') +
    `<section><h2 id="more">${escape(more.title)}</h2><ul class="list">${more.links.map((one) => `<li><a href="${escape(one.href)}"${one.href.startsWith('http') ? ' rel="noopener"' : ''}><b>${escape(one.title)}</b><span>${escape(one.text)}</span></a></li>`).join('')}</ul></section>\n` +
    `<footer><p class="tools"><span>Version ${version()}</span></p></footer>`
  );
}

/** What search reads: each page with its headings, and the first sentence under each. */
const searchIndex = (pages) =>
  pages.map((page) => [page.name, page.title, page.section.title, page.text, page.sections.slice(1).map(({ id, title, text }) => [id, title, text])]);

/**
 * The words under each heading of each page, with the names in its code, for search. A word on many pages finds nothing,
 * so it is left out.
 */
function pageWords(pages) {
  const words = pages.map(({ html }) =>
    html.split(/(?=<h[1-6] id=)/).map((part) => {
      const text = part.replace(/<h[1-6] [^]*?<\/h[1-6]>|<svg[^]*?<\/svg>/g, ' ').replace(/<[^>]+>|&#?\w+;/g, ' ');
      return new Set(text.toLowerCase().match(/\p{L}[\p{L}\d-]{2,}/gu));
    }),
  );
  const uses = new Map();
  for (const page of words) for (const word of new Set(page.flatMap((part) => [...part]))) uses.set(word, (uses.get(word) ?? 0) + 1);
  return words.map((page) => page.map((part) => [...part].filter((word) => uses.get(word) <= pages.length / 3).sort().join(' ')));
}

/** Every export's name by import path, supported and experimental, for searching without the API reference. */
function apiNames() {
  const { entries } = json('scripts/api/api.json');
  return Object.fromEntries(Object.entries(entries).map(([entry, names]) => [entry, [names.supported, names.experimental].map((all) => Object.keys(all).join(' '))]));
}

/** Every file of the reader but its style and script, by its address in `docs/`. */
export function docsFiles() {
  const all = readPages();
  const problems = all.pages.flatMap((page) => page.problems);
  if (problems.length) throw new Error('The documentation has mistakes:\n' + problems.join('\n'));
  const { files } = all;
  const frame = readFileSync('examples/docs/page.html', 'utf8');
  const guide = `${all.site.repository}/blob/main/docs/GUIDE.md`;
  const put = (name, fields) => files.set(name, frame.replace(/\{\{(\w+)\}\}/g, (_, key) => ({ guide, ...fields })[key]));
  for (const page of all.pages)
    put(page.name + '.html', {
      title: escape(page.title) + ' · Fresnel documentation',
      name: escape(page.title),
      description: escape(page.text),
      kind: 'page',
      menu: menu(all.site, page),
      main: article(page, all),
      contents: contents(page) && `<h2>On this page</h2><ul>${contents(page)}</ul>`,
    });
  put('index.html', { title: 'Fresnel documentation', name: 'Documentation', description: escape(all.site.home.lead), kind: 'home', menu: menu(all.site), main: home(all), contents: '' });
  files.set('search.json', JSON.stringify(searchIndex(all.pages)));
  files.set('words.json', JSON.stringify(pageWords(all.pages)));
  files.set('names.json', JSON.stringify(apiNames()));
  files.set('asked.json', JSON.stringify(all.site.words.map((one) => [one.ask, one.names, one.pages])));
  return files;
}
