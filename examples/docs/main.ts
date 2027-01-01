// The pages are finished HTML and read without this script. It adds the menu sheet, search, the buttons on code, and
// reading offline.
import { offlineStatus } from '../learn/offline';
import './docs.css';
import { attach } from './try/start';

type Page = [name: string, title: string, section: string, text: string, headings: [id: string, title: string, text: string][]];
type Hit = { href: string; title: string; under: string; text?: string; score: number };

const one = <T extends HTMLElement = HTMLElement>(selector: string, inside: ParentNode = document) => inside.querySelector<T>(selector)!;
const root = document.documentElement;
const phone = matchMedia('(max-width: 900px)');

/** What the reader chose, where the browser lets a page keep something. */
const choice = {
  get: (key: string): string | null => {
    try {
      return localStorage.getItem('docs-' + key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string): void => {
    try {
      localStorage.setItem('docs-' + key, value);
    } catch {
      /* Private windows: it holds for this page. */
    }
  },
};

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', style = ''): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (text) made.textContent = text;
  if (style) made.className = style;
  return made;
}

let toastTimer = 0;
function toast(text: string): void {
  const box = one('.toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box.classList.remove('on'), 4000);
}

// --- Menu ------------------------------------------------------------------------------------------------------------
const menu = one('#menu');
const menuButton = one<HTMLAnchorElement>('.menu-button');
const behind = ['.top', 'main', '.beside'].map((selector) => one(selector));
menuButton.setAttribute('role', 'button');
menuButton.setAttribute('aria-expanded', 'false');

function openMenu(open: boolean): void {
  if (root.classList.contains('menu-open') === open) return;
  root.classList.toggle('menu-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  for (const part of behind) part.inert = open;
  if (open) {
    menu.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    one('.close', menu).focus({ preventScroll: true });
  } else menuButton.focus({ preventScroll: true });
}
menuButton.addEventListener('click', (event) => {
  event.preventDefault();
  openMenu(true);
});
one('.close', menu).addEventListener('click', (event) => {
  event.preventDefault();
  openMenu(false);
});
menu.addEventListener('click', (event) => {
  // A link to a place on this page does not load another one.
  if ((event.target as Element).closest('a')?.pathname === location.pathname) openMenu(false);
});
phone.addEventListener('change', () => openMenu(false));

const light = one<HTMLSelectElement>('.light select');
light.value = root.dataset.light ?? 'auto';
/** The browser's own bars take the page's colour too. */
const colourBars = (): void => {
  for (const bar of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) bar.content = getComputedStyle(root).backgroundColor;
};
colourBars();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', colourBars);
light.addEventListener('change', () => {
  root.dataset.light = light.value;
  choice.set('light', light.value);
  colourBars();
});

// --- Code ------------------------------------------------------------------------------------------------------------
const wrapButtons: HTMLButtonElement[] = [];
function wrapCode(on: boolean): void {
  root.classList.toggle('wrap', on);
  for (const button of wrapButtons) button.setAttribute('aria-pressed', String(on));
}
for (const figure of document.querySelectorAll<HTMLElement>('figure.code')) {
  const code = one('pre', figure);
  const wrap = element('button', 'Wrap'),
    copy = element('button', 'Copy');
  wrap.title = 'Wrap long lines';
  wrap.addEventListener('click', () => {
    const on = !root.classList.contains('wrap');
    wrapCode(on);
    choice.set('wrap', on ? '1' : '');
  });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent ?? '');
      copy.textContent = 'Copied';
    } catch {
      getSelection()?.selectAllChildren(code);
      copy.textContent = 'Selected';
    }
    setTimeout(() => (copy.textContent = 'Copy'), 1700);
  });
  wrapButtons.push(wrap);
  one('figcaption', figure).append(wrap, copy);
}
wrapCode(choice.get('wrap') === '1');

// --- Where the reader is ---------------------------------------------------------------------------------------------
const title = one('h1');
new IntersectionObserver(([entry]) => root.classList.toggle('past-title', !entry.isIntersecting && entry.boundingClientRect.top < 80), { rootMargin: '-64px 0px 0px' }).observe(title);

const besideLinks = new Map([...document.querySelectorAll<HTMLAnchorElement>('.beside a')].map((link) => [decodeURIComponent(link.hash.slice(1)), link]));
if (besideLinks.size) {
  const headings = [...document.querySelectorAll<HTMLElement>('article h2, article h3')];
  let marked: HTMLAnchorElement | undefined;
  const mark = (): void => {
    const passed = headings.filter((heading) => heading.getBoundingClientRect().top < 140);
    const next = besideLinks.get(passed.at(-1)?.id ?? '');
    if (next === marked) return;
    marked?.removeAttribute('aria-current');
    next?.setAttribute('aria-current', 'true');
    marked = next;
  };
  addEventListener('scroll', mark, { passive: true });
  mark();
}

// --- Search ----------------------------------------------------------------------------------------------------------
const dialog = one<HTMLDialogElement>('#search');
const field = one<HTMLInputElement>('input', dialog);
const found = one('.found', dialog);
const count = one('.count', dialog);
type Asked = [words: string, names: string, pages: string];
type Index = { pages: Page[]; texts: string[][]; names: Record<string, [supported: string, experimental: string]>; asked: Asked[] };
let index: Promise<Index> | undefined;

const read = async (file: string) => {
  const answer = await fetch('./' + file);
  if (!answer.ok) throw new Error(file + ' answered ' + answer.status);
  return answer.json();
};
const readIndex = () =>
  (index ??= Promise.all(['search.json', 'words.json', 'names.json', 'asked.json'].map(read))
    .then(([pages, texts, names, asked]) => ({ pages, texts, names, asked }))
    .catch((error) => {
      index = undefined;
      throw error;
    }));

const FILLERS = new Set('a add an and are can create do does for from game get how i in is it make my of on or the to use what where which with you your'.split(' '));

/** The words to look for, without the small ones of a question. */
function wordsOf(asked: string): string[] {
  const all = asked
    .toLowerCase()
    .split(/[\s,?!"“”()]+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  const words = all.filter((word) => !FILLERS.has(word));
  return words.length ? words : all;
}
const single = (word: string) => word.replace(/(?<=[a-z]{2})ies$/, 'y').replace(/(?<=[a-z]{3}[^s])s$/, '');

/** How well a text answers the words: 0 when one of them is missing. */
function rate(text: string, words: string[]): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const word of words) {
    const plain = word.replace(/[^\p{L}\p{N}]/gu, '\\$&');
    // The start of a word counts. A short word must be whole, or “car” would find “card”.
    const found = new RegExp('(^|[^\\p{L}\\p{N}])' + plain + (word.length < 4 ? 's?(?![\\p{L}\\p{N}])' : ''), 'u').exec(lower);
    if (!found && (word.length < 5 || !lower.includes(word))) return 0;
    score += !found ? 1 : found.index === 0 && !found[1] ? 3 : 2;
  }
  return score / words.length + words.join(' ').length / (lower.length + 20);
}

/** What site.json knows people ask for by another name: “pathfinding” is Finding the way, and `NavMesh`. */
function known(asked: Asked[], words: string[]) {
  const pages = new Map<string, number>(),
    names = new Set<string>();
  for (const [all, itsNames, itsPages] of asked) {
    const each = all.split(' ');
    const fits = words.filter((word) => each.some((one) => (word.length > 2 ? one.startsWith(word) : one === word))).length / words.length;
    if (fits <= 0.5) continue;
    for (const [i, name] of itsPages.split(' ').entries()) pages.set(name, Math.max(pages.get(name) ?? 0, 6 - i * 0.5));
    for (const name of itsNames.split(' ')) names.add(name);
  }
  return { pages, names };
}

function guides({ pages, texts }: Index, words: string[], also: Map<string, number>): Hit[] {
  const hits: Hit[] = [];
  for (const [i, [name, pageTitle, section, text, headings]] of pages.entries()) {
    const own = Math.max(rate(pageTitle, words) * 4, rate(pageTitle + ' ' + text, words) * 1.5, also.get(name) ?? 0);
    if (own) hits.push({ href: `./${name}.html`, title: pageTitle, under: section, text, score: own });
    const inside = headings
      .map(([id, heading, sentence]) => ({
        href: `./${name}.html#${id}`,
        title: heading,
        under: pageTitle,
        text: sentence,
        score: Math.max(
          rate(heading, words) * 2,
          rate(heading + ' ' + sentence, words),
          // “joints limits” is the part Limits of the page on joints.
          words.some((word) => rate(heading, [word])) ? rate(`${heading} ${pageTitle}`, words) * 1.2 : 0,
        ),
      }))
      .filter((hit) => hit.score)
      .sort((a, b) => b.score - a.score);
    hits.push(...inside.slice(0, 3));
    if (inside.length) continue;
    // Somewhere in the text: the first part that has every word, and the browser goes to the first word itself.
    const wordIn = (part: string, word: string) =>
      (' ' + part)
        .split(' ' + word)
        .slice(1)
        .map((rest) => rest.split(' ')[0])
        .find((rest) => word.length > 3 || /^s?$/.test(rest));
    const parts = texts[i].map((part, at) => ({ at, rest: words.map((word) => wordIn(part, word)) })).filter(({ rest }) => rest.every((one) => one !== undefined));
    if (!parts.length) {
      if (own || !words.every((word) => texts[i].some((part) => wordIn(part, word) !== undefined))) continue;
      hits.push({ href: `./${name}.html`, title: pageTitle, under: section, text, score: 0.1 });
      continue;
    }
    const [{ at, rest }] = parts;
    const heading = headings[at - 1];
    if (own && !heading) continue;
    const full = words.map((word, n) => word + rest[n]);
    hits.push({
      href: `./${name}.html#${heading?.[0] ?? ''}:~:text=${encodeURIComponent(full[0])}`,
      title: heading?.[1] ?? pageTitle,
      under: heading ? pageTitle : section,
      text: 'In the text: ' + full.join(', '),
      score: 0.2 + parts.length / 10,
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12);
}

function exports({ names }: Index, words: string[], also: Set<string>): Hit[] {
  const hits = new Map<string, Hit>();
  // `GamePipeline.render()` is looked up as GamePipeline.
  const joined = words.join('').split('.')[0];
  if (!joined) return [];
  // A capital starts a word inside a name: “tree” is in TreeRecipe and not in StreetRgb.
  const starts = words.map((word) => new RegExp(`^${word.replace(/[^a-z\d]/g, '\\$&')}|${word[0].toUpperCase()}${word.slice(1).replace(/[^a-z\d]/g, '\\$&')}`));
  for (const [entry, standings] of Object.entries(names))
    standings.forEach((all, experimental) => {
      for (const name of all ? all.split(' ') : []) {
        const lower = name.toLowerCase();
        const whole = starts.every((start) => start.test(name));
        const score = lower === joined ? 9 : also.has(name) ? 5 : lower.startsWith(joined) ? 4 : whole ? 2 : lower.includes(joined) ? 0.5 : 0;
        if (!score) continue;
        const same = hits.get(name + experimental);
        // The same thing from two paths is one answer.
        if (same) same.under = same.under.replace(/(?= · |$)/, ', ' + entry);
        else
          hits.set(name + experimental, {
            href: '../learn/index.html#' + (entry.split('/')[1] ?? 'core') + '/' + name,
            title: name,
            under: entry + (experimental ? ' · experimental' : ''),
            score: score + 1 / lower.length,
          });
      }
    });
  return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, 20);
}

/** The number of letters to change, leave out, add or swap to make one word of the other, or 3 when it is more than 2. */
function apart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let before: number[] = [],
    row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    [before, row] = [row, next];
  }
  return Math.min(3, row[b.length]);
}

/** The nearest word the documentation has, for one typed wrong. */
function nearest({ pages, texts, names, asked }: Index, word: string): string | undefined {
  if (word.length < 4) return undefined;
  const far = word.length < 6 ? 1 : 2;
  let best: string | undefined,
    least = far + 1;
  const plain = [...asked.map(([all]) => all), ...pages.map(([, title]) => title.toLowerCase()), ...texts.flat()];
  for (const one of [...plain, ...Object.values(names).flat().map((all) => all.toLowerCase())].join(' ').split(' ')) {
    const distance = apart(word, one);
    if (distance < least) [best, least] = [one, distance];
  }
  return best;
}

/** What answers these words, and the words it answers: others when one was typed wrong or not all are to be found. */
function answer(all: Index, asked: string): { words: string[]; text: Hit[]; api: Hit[]; instead?: string } {
  const find = (words: string[]) => {
    const also = known(all.asked, words);
    return { words, text: guides(all, words, also.pages), api: exports(all, words, also.names) };
  };
  const words = wordsOf(asked);
  if (!words.length) return { words, text: [], api: [] };
  let exact = find(words);
  // “animations” is also looked up as “animation”.
  if (words.some((word) => single(word) !== word)) {
    const other = find(words.map(single));
    if ((other.text[0]?.score ?? 0) > (exact.text[0]?.score ?? 0) || (!exact.api.length && !exact.text.length)) exact = other;
  }
  if (exact.text.length || exact.api.length) return exact;
  const has = (word: string) => {
    const { text, api } = find([word]);
    return text.length + api.length > 0;
  };
  const mended = words.map((word) => (has(word) ? word : nearest(all, word))).filter((word) => word !== undefined);
  if (!mended.length) return exact;
  const other = find(mended);
  if (other.text.length || other.api.length) return { ...other, instead: mended.join(' ') };
  // Not all of them together: the longest word says most.
  const longest = mended.reduce((a, b) => (b.length > a.length ? b : a));
  return { ...find([longest]), instead: longest };
}

/** The words of the search set in bold. */
function strong(text: string, words: string[]): DocumentFragment {
  const out = document.createDocumentFragment();
  const parts = text.split(new RegExp('(' + words.map((word) => word.replace(/[^\p{L}\p{N}]/gu, '\\$&')).join('|') + ')', 'iu'));
  parts.forEach((part, i) => out.append(i % 2 ? element('mark', part) : part));
  return out;
}

function list(heading: string, hits: Hit[], words: string[], code = false): HTMLElement {
  const box = element('section');
  const items = element('ul');
  for (const hit of hits) {
    const link = element('a');
    link.href = hit.href;
    const name = element(code ? 'code' : 'b');
    name.append(strong(hit.title, words));
    link.append(name, element('small', hit.under));
    if (hit.text) {
      const text = element('span');
      text.append(strong(hit.text, words));
      link.append(text);
    }
    const item = element('li');
    item.append(link);
    items.append(item);
  }
  box.append(element('h2', heading), items);
  return box;
}

/** Where to look when nothing answers. */
function elsewhere(): HTMLElement {
  const line = element('p', '', 'hint');
  const guide = element('a', 'Developer Guide on GitHub');
  guide.href = one<HTMLAnchorElement>('.menu-foot .guide').href;
  const pages = element('a', 'list of all pages');
  pages.href = './index.html';
  line.append('Look through the ', pages, ', or in the ', guide, ', which covers systems that have no page here yet.');
  return line;
}

async function search(): Promise<void> {
  const asked = field.value;
  try {
    const all = await readIndex();
    if (field.value !== asked) return;
    found.scrollTop = 0;
    if (!asked.trim()) {
      count.textContent = '';
      found.replaceChildren(element('p', 'Finds guides, the parts of a guide, and every name of the API.', 'hint'));
      return;
    }
    const { words, text, api, instead } = answer(all, asked);
    const numbers = `${text.length} in the guides, ${api.length === 20 ? 'the first 20' : api.length} in the API`;
    count.textContent = text.length + api.length ? (instead ? `Nothing for “${asked.trim()}”. For “${instead}”: ` : '') + numbers : `Nothing for “${asked.trim()}”.`;
    const boxes: (HTMLElement | '')[] = [text.length ? list('Guides', text, words) : '', api.length ? list('API names', api, words, true) : ''];
    // A name typed whole is what is looked for.
    if ((api[0]?.score ?? 0) >= 9 && (text[0]?.score ?? 0) < 9) boxes.reverse();
    if (!text.length) boxes.push(elsewhere());
    found.replaceChildren(...boxes.filter(Boolean));
  } catch {
    count.textContent = 'Search could not load. Connect once, then try again.';
  }
}
function openSearch(): void {
  if (dialog.open) return;
  openMenu(false);
  dialog.showModal();
  field.focus();
  field.select();
  void search();
}
one('.search-button').addEventListener('click', (event) => {
  event.preventDefault();
  openSearch();
});
field.addEventListener('input', () => void search());
one('form', dialog).addEventListener('submit', (event) => {
  // Enter in the field, or Go on a phone's keyboard, opens the first answer.
  event.preventDefault();
  found.querySelector('a')?.click();
});
one('form button', dialog).addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  const target = event.target as Element;
  if (target === dialog) dialog.close();
  // An answer on this very page: the keyboard goes on from there, and not from where it was before.
  const link = target.closest('a');
  if (link?.pathname !== location.pathname) return;
  dialog.close();
  const place = document.getElementById(decodeURIComponent(link.hash.slice(1).split(':~:')[0])) ?? one('h1');
  place.tabIndex = -1;
  place.focus({ preventScroll: true });
});
dialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    // One press closes; a search field would first take one to empty itself.
    event.preventDefault();
    dialog.close();
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const stops = [field, ...found.querySelectorAll<HTMLElement>('a')];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  event.preventDefault();
  stops[Math.max(0, Math.min(stops.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
});
addEventListener('keydown', (event) => {
  if (event.key === 'Escape') openMenu(false);
  const typing = (event.target as Element).closest?.('input, select, textarea');
  if ((event.key === '/' && !typing && !event.metaKey && !event.ctrlKey) || (event.key === 'k' && (event.metaKey || event.ctrlKey))) {
    event.preventDefault();
    openSearch();
  }
});

// --- Offline ---------------------------------------------------------------------------------------------------------
document.addEventListener('click', async (event) => {
  const link = (event.target as Element).closest('a');
  if (!link || navigator.onLine || event.defaultPrevented) return;
  const inside = link.href.startsWith(new URL('./', location.href).href);
  const reference = link.pathname.includes('/learn/');
  if (inside) return;
  event.preventDefault();
  // The reference and the live pages keep their own files, under their own address.
  const kept = 'caches' in window && (await caches.match(link.href.split(/[?#]/)[0], { ignoreSearch: true }));
  if (kept) location.href = link.href;
  else toast(reference ? 'You are offline. Open the API reference once online first.' : 'You are offline. This link needs a connection.');
});
if ('serviceWorker' in navigator && isSecureContext) void offlineStatus(one('#network')).catch(() => {});

// Keep one scene at a time. Reading never starts an engine or requests an adapter.
// Studio exercises run only on request, including at phone widths.
const exercise = document.querySelector<HTMLElement>('[data-exercise]');
if (exercise) attach(exercise);

let stopScene: (() => void) | undefined;
for (const link of document.querySelectorAll<HTMLAnchorElement>('article a[data-scene]')) {
  if (link.origin !== location.origin) continue;
  const button = document.createElement('button');
  const title = one('b', link).textContent ?? 'Live example';
  const box = document.createElement('div');
  box.className = 'inline-scene';
  const label = (open: boolean) => {
    button.textContent = open ? 'Stop scene' : exercise ? 'Run full scene' : 'Run on this page';
    button.setAttribute('aria-label', button.textContent + ' · ' + title);
    button.setAttribute('aria-expanded', String(open));
  };
  label(false);
  button.onclick = () => {
    const close = !!box.querySelector('iframe');
    stopScene?.();
    if (close) return;
    if (!navigator.onLine) {
      toast('Reconnect to run this scene.');
      return;
    }
    const frame = document.createElement('iframe');
    frame.title = title;
    frame.allowFullscreen = true;
    frame.src = link.href;
    box.append(frame);
    label(true);
    stopScene = () => {
      frame.remove();
      label(false);
      stopScene = undefined;
    };
    box.scrollIntoView({ block: 'nearest' });
  };
  box.append(button);
  link.after(box);
}
phone.addEventListener('change', () => {
  if (phone.matches) stopScene?.();
});
window.addEventListener('pagehide', () => stopScene?.());
