import { offlineStatus } from './offline';

type Row = [name: string, entry: string, status: string, kind: string, summary: string, source: string];
type Index = { rows: Row[]; pages: Record<string, string>; version: string };
type Detail = {
  description: string;
  signature: string;
  limit: string;
  fields: [string, string][];
  example?: {
    mode: 'snippet' | 'browser' | 'test';
    code: string;
    command: string;
    line?: number;
    file: string;
    alias?: string;
  };
};

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const query = get<HTMLInputElement>('query'),
  entry = get<HTMLSelectElement>('entry'),
  standing = get<HTMLSelectElement>('standing');
const matches = get('matches'),
  detail = get('detail'),
  reader = get('reader'),
  reset = get('reset');
const narrow = matchMedia('(max-width:820px)');
const icons: Record<string, string> = {
  class: 'C',
  function: 'ƒ',
  type: 'T',
  namespace: '{}',
  value: '=',
  'value+type': 'T=',
};
const kit = (s: string) => s.split('/')[1] ?? 'core';
const key = ([name, path]: Row) => '#' + kit(path) + '/' + name;
const cache = new Map<string, Promise<unknown>>();
let index: Index;
let search: string[];
let visible = 45,
  position = 0;
let active = 0;
function tag<K extends keyof HTMLElementTagNameMap>(type: K, text = '', style = '') {
  const el = document.createElement(type);
  el.className = style;
  el.textContent = text;
  return el;
}
function read<T>(file: string): Promise<T> {
  if (!cache.has(file))
    cache.set(
      file,
      fetch('./' + file)
        .then(async (response) => {
          if (!response.ok) throw Error('Could not open ' + file);
          return file.endsWith('.json') ? response.json() : response.text();
        })
        .catch((error) => {
          cache.delete(file);
          throw error;
        }),
    );
  return cache.get(file) as Promise<T>;
}
function link(text: string, to: string, style: string) {
  const a = tag('a', text, style);
  a.href = to;
  return a;
}
function words(text: string) {
  const p = tag('p');
  for (const part of text.replace(/\{@link ([^}]+)\}/g, '`$1`').split(/(\x60[^\x60]+\x60|\*\*[^*]+\*\*)/)) {
    if (part.startsWith('`')) p.append(tag('code', part.slice(1, -1)));
    else if (part.startsWith('**')) p.append(tag('strong', part.slice(2, -2)));
    else p.append(part);
  }
  return p;
}
function code(label: string, value: string) {
  const container = tag('div', '', 'snippet');
  const bar = tag('div', '', 'codebar'),
    copy = tag('button', 'Copy'),
    pre = tag('pre', value);
  pre.tabIndex = 0;
  copy.setAttribute('aria-label', 'Copy ' + label);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      copy.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(pre);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      copy.textContent = 'Selected';
    }
    setTimeout(() => {
      copy.textContent = 'Copy';
    }, 1700);
  };
  bar.append(tag('span', label), copy);
  container.append(bar, pre);
  return container;
}
function results() {
  const text = query.value.toLowerCase().trim(),
    terms = text.split(/\s+/);
  const list = index.rows.filter(
    (row, i) =>
      (!entry.value || row[1] === entry.value) &&
      (!standing.value || row[2] === standing.value) &&
      terms.every((word) => search[i].includes(word)),
  );
  if (text) {
    const joined = terms.join('');
    const rank = ([n]: Row) => {
      const lower = n.toLowerCase();
      return lower === joined
        ? 0
        : lower.startsWith(joined)
          ? 1
          : lower.includes(joined)
            ? 2
            : terms.every((word) => lower.includes(word))
              ? 3
              : 4;
    };
    list.sort((a, b) => rank(a) - rank(b));
  }
  get('count').textContent = list.length.toLocaleString() + (list.length === 1 ? ' export' : ' exports');
  reset.hidden = !(text || entry.value || standing.value);
  const items = document.createDocumentFragment();
  for (const row of list.slice(0, visible)) {
    const [name, path, status, kind] = row;
    const result = link('', key(row), 'result');
    if (result.hash === location.hash) result.setAttribute('aria-current', 'page');
    const icon = tag('i', icons[kind] ?? '·', status);
    icon.setAttribute('aria-hidden', 'true');
    const label = tag('b', name);
    label.append(tag('small', kit(path) + ' · ' + kind + (status === 'experimental' ? ' · experimental' : '')));
    result.append(icon, label);
    items.append(result);
  }
  if (list.length > visible) {
    const more = tag('button', 'Show more');
    more.id = 'more';
    more.onclick = () => {
      const next = visible;
      visible += 45;
      results();
      matches.querySelectorAll<HTMLElement>('.result')[next]?.focus();
    };
    items.append(more);
  }
  if (!list.length) items.append(tag('p', 'No matches. Try a shorter name or clear the filters.'));
  matches.replaceChildren(items);
}
function home() {
  detail.replaceChildren(get<HTMLTemplateElement>('welcome').content.cloneNode(true));
  for (const [title, path, name] of [
    ['Render a frame', 'core', 'GamePipeline'],
    ['Steer a vehicle', 'vehicles', 'stepVehicle'],
    ['Build a character', 'characters', 'buildHumanoidBody'],
    ['Set up a storm', 'webgpu', 'Tornado'],
  ]) {
    const a = link('', '#' + path + '/' + name, 'pick'),
      text = tag('div', title);
    text.append(tag('small', name));
    a.append(text, tag('span', '→'));
    get('picks').append(a);
  }
}
function tutorial(markdown: string) {
  detail.append(tag('small', 'First game   /   10 min', 'meta'));
  for (const [i, part] of markdown.split('```').entries()) {
    if (i % 2) {
      const split = part.indexOf('\n');
      detail.append(
        code(part.slice(0, split) === 'js' ? 'trail.mjs' : 'Terminal', part.slice(split + 1).trimEnd()),
      );
    } else
      for (const line of part.trim().split(/\n\s*\n/)) {
        if (line.startsWith('# ')) detail.append(tag('h2', line.slice(2), 'heading'));
        else if (line.startsWith('## ')) detail.append(tag('h2', line.slice(3)));
        else if (line) detail.append(words(line));
      }
  }
}
function describe([name, path, status, kind, , source]: Row, item: Detail, context: string) {
  const meta = tag('div', '', 'meta');
  meta.append(tag('b', status, status), tag('span', kind), tag('span', kit(path)));
  detail.append(meta, tag('h2', name, 'heading'));
  const note = item.description || (context.length < 160 ? context : '');
  if (note) detail.append(words(note));
  const statement = 'import ' + (kind === 'type' ? 'type ' : '') + '{ ' + name + " } from '" + path + "';";
  detail.append(code('Import', statement), code('Signature', item.signature));
  const hint = tag('p', '', 'hint');
  hint.append(tag('strong', 'Limits  '), item.limit);
  detail.append(hint);
  if (item.fields.length) {
    const group = tag('details');
    group.append(tag('summary', 'Members (' + item.fields.length + ')'));
    for (const [signature, comment] of item.fields) {
      group.append(tag('code', signature));
      if (comment) group.append(words(comment));
    }
    detail.append(group);
  }
  const sample = item.example;
  if (sample) {
    const isTest = sample.mode === 'test',
      snippet = sample.mode === 'snippet';
    detail.append(tag('h2', isTest ? 'In a running test' : snippet ? 'Try in TypeScript' : 'Browser example'));
    const text = snippet
      ? 'Save this as `example.mts` in a project with Fresnel, Three.js, TypeScript and `@types/three` installed.'
      : isTest
        ? 'This excerpt uses the test file’s fixtures. Run the file from a checkout after `npm ci`.'
        : 'Use this TypeScript in a browser project with Fresnel and Three.js, or run the check from a checkout after `npm ci`, `npm run build` and `npx playwright install chromium`.';
    detail.append(words(text + (sample.alias ? ' The test calls this export `' + sample.alias + '`.' : '')));
    detail.append(
      code(sample.file + (sample.line ? ' · line ' + sample.line : ''), sample.code),
      code('Terminal', sample.command),
    );
  }
  if (context && context !== note) {
    const extra = tag('details');
    extra.append(tag('summary', 'About this module'), words(context));
    detail.append(extra);
  }
  detail.append(tag('footer', 'src/' + source));
}
async function open() {
  const token = ++active;
  const hash = location.hash;
  const row = index.rows.find((r) => key(r) === hash);
  const isGuide = hash === '#guide';
  document.body.classList.toggle('reading', !!row || isGuide);
  document.title = (row?.[0] ?? (isGuide ? 'Gold Rush' : 'Engine reference')) + ' · Fresnel';
  for (const item of matches.querySelectorAll<HTMLAnchorElement>('a')) {
    if (item.hash === hash) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  if (!row && !isGuide) {
    home();
    if (narrow.matches) window.scrollTo(0, position);
    return;
  }
  reader.scrollTop = 0;
  window.scrollTo(0, 0);
  reader.focus({ preventScroll: true });
  detail.replaceChildren(tag('p', 'Opening…'));
  try {
    if (isGuide) {
      const guide = await read<string>('first-release.md');
      if (token !== active) return;
      detail.replaceChildren();
      tutorial(guide);
    } else if (row) {
      const [page, topics] = await Promise.all([
        read<Record<string, Detail>>(index.pages[row[1]] + '.json'),
        read<Record<string, string>>('topics.json'),
      ]);
      if (token !== active) return;
      detail.replaceChildren();
      describe(row, page[row[0]], topics[row[5]]);
    }
  } catch {
    if (token === active) failed(detail);
  }
}
function failed(host: HTMLElement) {
  const retry = tag('button', 'Reload');
  retry.onclick = () => location.reload();
  host.replaceChildren(tag('p', 'This page could not load. Reconnect and try again.'), retry);
}
async function start() {
  try {
    index = await read<Index>('index.json');
    index.rows.sort(([a], [b]) => a.localeCompare(b));
    search = index.rows.map((r) => r.join(' ').toLowerCase());
    get('version').textContent = 'v' + index.version;
    for (const [path, label] of Object.entries(index.pages)) entry.add(new Option(label, path));
    query.oninput =
      entry.onchange =
      standing.onchange =
        () => {
          visible = 45;
          matches.scrollTop = 0;
          results();
        };
    query.onkeydown = (e) => {
      if (e.key === 'Enter') matches.querySelector('a')?.click();
    };
    reset.onclick = () => {
      query.value = entry.value = standing.value = '';
      visible = 45;
      results();
      matches.scrollTop = 0;
      query.focus();
    };
    get('matches').parentElement!.addEventListener('click', (e) => {
      if ((e.target as Element).closest('a')) position = window.scrollY;
    });
    results();
    window.addEventListener('hashchange', open);
    await open();
    if (import.meta.env.PROD) void offlineStatus(get('network'));
  } catch {
    get('count').textContent = 'Index unavailable';
    failed(matches);
  }
}
void start();
