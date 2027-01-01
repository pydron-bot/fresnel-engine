// Use the browser's URL and HTML parsers for the Pages output under dist-demo.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { save, table } from './table.mjs';
const root = 'dist-demo';
const files = readdirSync(root, { recursive: true }).sort();
const pages = files.filter((s) => s.endsWith('.html'));
const bytes = (p) => statSync(join(root, p)).size;
const text = (p) => readFileSync(join(root, p), 'utf8');
const graph = new Map(),
  titles = new Map();
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/';
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--enable-unsafe-swiftshader'] });
function add(file, urls) {
  const links = graph.get(file) ?? new Set();
  for (const href of urls) {
    let url;
    try {
      url = new URL(href, new URL(file, base));
    } catch {
      continue;
    }
    if (url.origin !== new URL(base).origin) continue;
    const target = decodeURIComponent(url.pathname.slice(1)).replace(/\/$/, '/index.html');
    if (pages.includes(target)) links.add(target);
  }
  graph.set(file, links);
}
function reach() {
  const visited = new Set(['index.html']);
  for (const p of visited) for (const link of graph.get(p)) visited.add(link);
  return visited;
}
try {
  const page = await browser.newPage();
  for (const p of pages) {
    const [title, urls] = await page.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, 'text/html');
      return [doc.title, Array.from(doc.querySelectorAll('a[href],area[href]'), (a) => a.getAttribute('href'))];
    }, text(p));
    titles.set(p, title || p.split('/')[0]);
    add(p, urls);
  }
  const initial = reach();
  const sample = [
    'index.html',
    'features/index.html',
    'milestones/index.html',
    'studio/home.html',
    'docs/index.html',
    'learn/index.html',
    'features/explosions/index.html',
  ];
  const additions = [];
  for (const p of sample) {
    if (!reach().has(p)) continue;
    const tab = await browser.newPage({ serviceWorkers: 'block' });
    await tab.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    await tab.goto(base + p, { waitUntil: 'domcontentloaded', timeout: 90000 });
    if (p === 'features/explosions/index.html')
      await tab.locator('a[href$="vfx-sfxlab/index.html"]').waitFor({ state: 'attached', timeout: 60000 });
    else await tab.waitForTimeout(3000);
    const old = new Set(graph.get(p));
    add(p, await tab.locator('a[href],area[href]').evaluateAll((links) => links.map((a) => a.href)));
    for (const link of graph.get(p))
      if (!old.has(link)) additions.push([p, link, bytes(link), titles.get(link), 'Rendered anchor']);
    await tab.close();
  }
  const reached = reach();
  const remaining = pages.filter((p) => !reached.has(p));
  const refs = new Map();
  for (const f of files.filter((f) => f.endsWith('.js') || f.endsWith('.html'))) {
    const s = text(f);
    for (const p of remaining) {
      if (!refs.has(p) && f !== p && (s.includes(p) || (!p.endsWith('/index.html') && s.includes(p.split('/').at(-1)))))
        refs.set(p, f);
    }
  }
  save(
    'pages',
    '# Routes from the front page\n\n' +
      pages.length +
      ' built HTML files. ' +
      initial.size +
      ' reached through static anchors from index.html, ' +
      reached.size +
      ' after adding links from sampled live menus. Each page is counted once regardless of query or fragment. Relative paths and directory links resolve against the containing page. Only local anchors count. These menus were sampled three seconds after DOMContentLoaded when reachable, waiting for the link to SFX Lab on the effects page. Sampled pages include ' +
      sample.filter((p) => reached.has(p)).join(', ') +
      '.\n',
    table(
      'Additional links in the rendered menus',
      ['From', 'To', 'HTML bytes', 'Audience by title', 'Evidence'],
      additions,
    ),
    'These pages had no path in this graph. A literal path or filename in a built script or page is a clue only. Forms, scripts, interaction, redirects, private links and installed apps can open pages independently. Visibility and successful loading of the destinations are outside this check.\n',
    table(
      'No path in the sampled graph',
      ['Built page', 'HTML bytes', 'Audience by title', 'First possible text reference', 'Confidence'],
      remaining.map((p) => [p, bytes(p), titles.get(p), refs.get(p) || 'None found', 'High for graph only']),
    ),
  );
} finally {
  await browser.close();
  server.httpServer.close();
}
