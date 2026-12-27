// The pages are finished HTML and read without this script. It adds the menu sheet, search, the buttons on code, and
// reading offline.
import { offlineStatus } from '../learn/offline';
import './docs.css';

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
light.addEventListener('change', () => {
  root.dataset.light = light.value;
  choice.set('light', light.value);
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
let index: Promise<{ pages: Page[]; texts: string[]; names: Record<string, [supported: string, experimental: string]> }> | undefined;

const read = async (file: string) => {
  const answer = await fetch('./' + file);
  if (!answer.ok) throw new Error(file + ' answered ' + answer.status);
  return answer.json();
};
const readIndex = () =>
  (index ??= Promise.all(['search.json', 'words.json', 'names.json'].map(read))
    .then(([pages, texts, names]) => ({ pages, texts, names }))
    .catch((error) => {
      index = undefined;
      throw error;
    }));

/** How well a text answers the words: 0 when one of them is missing. */
function rate(text: string, words: string[]): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const word of words) {
    const at = lower.indexOf(word);
    if (at < 0) return 0;
    score += at === 0 ? 3 : /[\s(“"'·/-]/.test(lower[at - 1]) ? 2 : 1;
  }
  return score / words.length + words.join(' ').length / (lower.length + 20);
}

function guides(pages: Page[], texts: string[], words: string[]): Hit[] {
  const hits: Hit[] = [];
  for (const [i, [name, pageTitle, section, text, headings]] of pages.entries()) {
    const own = Math.max(rate(pageTitle, words) * 4, rate(pageTitle + ' ' + text, words) * 1.5);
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
    if (own || inside.length) continue;
    // Somewhere in its text: the browser goes to the word itself.
    const there = words.map((word) => (' ' + texts[i]).split(' ' + word)[1]?.split(' ')[0]);
    if (there.some((rest) => rest === undefined)) continue;
    const word = words[0] + there[0];
    hits.push({ href: `./${name}.html#:~:text=${encodeURIComponent(word)}`, title: pageTitle, under: section, text: `In the text: ${word}`, score: 0.1 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12);
}

function exports(names: Record<string, [string, string]>, words: string[]): Hit[] {
  const hits: Hit[] = [];
  const joined = words.join('');
  for (const [entry, standings] of Object.entries(names))
    standings.forEach((all, experimental) => {
      for (const name of all ? all.split(' ') : []) {
        const lower = name.toLowerCase();
        const at = lower.indexOf(joined);
        const score = lower === joined ? 9 : at === 0 ? 4 : at > 0 ? 2 : words.every((word) => lower.includes(word)) ? 1 : 0;
        if (score)
          hits.push({
            href: '../learn/index.html#' + (entry.split('/')[1] ?? 'core') + '/' + name,
            title: name,
            under: entry + (experimental ? ' · experimental' : ''),
            score: score + 1 / lower.length,
          });
      }
    });
  return hits.sort((a, b) => b.score - a.score).slice(0, 20);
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

async function search(): Promise<void> {
  const asked = field.value;
  const words = asked.toLowerCase().trim().split(/\s+/).filter(Boolean);
  try {
    const { pages, texts, names } = await readIndex();
    if (field.value !== asked) return;
    if (!words.length) {
      count.textContent = '';
      found.replaceChildren(element('p', 'Finds guides, the parts of a guide, and every name of the API.', 'hint'));
      return;
    }
    const [text, api] = [guides(pages, texts, words), exports(names, words)];
    count.textContent = text.length + api.length ? `${text.length} in the guides, ${api.length === 20 ? 'the first 20' : api.length} in the API` : `Nothing for “${asked.trim()}”. Try a shorter word.`;
    const boxes = [text.length ? list('Guides', text, words) : '', api.length ? list('API names', api, words, true) : ''];
    // A name typed whole is what is looked for.
    if ((api[0]?.score ?? 0) >= 9 && (text[0]?.score ?? 0) < 9) boxes.reverse();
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
  // Beside the sheet, or an answer on this very page.
  if (target === dialog || target.closest('a')?.pathname === location.pathname) dialog.close();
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
