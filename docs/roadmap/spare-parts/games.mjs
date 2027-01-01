// Run after the site builds. The scratch directory is reusable for individual reruns.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from '../../../scripts/headless-gpu.mjs';
import { table, save, size } from './table.mjs';
const scratch = process.argv[2];
if (!scratch) throw new Error('Supply a new scratch directory');
mkdirSync(scratch, { recursive: true });
const games = [
  ['curbside-city', 'Curbside', '?detail=1&sport=1&vehicle=sports&hour=17.5'],
  ['tethered', 'TETHER', '?watch&map=rift&seed=1'],
  ['storm-rescue', 'Storm Rescue', '', '#start'],
  ['night-drive', 'Night Drive', ''],
  ['first-game', 'Night Round', '', '#go'],
  ['exogenesis', 'Exo Genesis', '?auto=1'],
  ['signoff', 'Sign Off', '?auto=1'],
  ['tether-arena', 'Tailings Basin', '?demo=auto'],
  ['alpine-sandbox', 'Alpine Rally', '?demo=auto'],
  ['curbside', 'Curbside standalone', '?detail=1&sport=1&vehicle=sports&hour=17.5'],
  ['tether', 'TETHER standalone', '?watch&map=rift&seed=1'],
];
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await launchGpuBrowser();
const summary = [],
  details = [];
const pathname = (url) => new URL(url).pathname.slice(1);
function measure(path, entry) {
  const body = readFileSync(join('dist-demo', path), 'utf8');
  const bytes = size(body);
  if (!entry) return [path, bytes, '—', '—', 'No page coverage record'];
  if (body !== entry.source) throw new Error('Script differs: ' + path);
  // The innermost V8 block wins. A function can be cold inside a hot module or vice versa.
  const spans = entry.functions
    .flatMap((f) => f.ranges)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const stack = [],
    hot = [];
  let cursor = 0;
  function advance(to) {
    if (to > cursor && stack.at(-1)?.count > 0) hot.push([cursor, to]);
    cursor = to;
  }
  for (const span of spans) {
    while (stack.length && stack.at(-1).endOffset <= span.startOffset) {
      advance(stack.at(-1).endOffset);
      stack.pop();
    }
    if (span.endOffset > (stack.at(-1)?.endOffset ?? body.length)) throw new Error('Overlap ' + path);
    advance(span.startOffset);
    stack.push(span);
  }
  while (stack.length) {
    advance(stack.at(-1).endOffset);
    stack.pop();
  }
  let used = 0,
    end = 0,
    biggest = 0,
    offset = 0;
  for (const [start, stop] of [...hot, [body.length, body.length]]) {
    const n = size(body.slice(end, start));
    if (n > biggest) {
      biggest = n;
      offset = end;
    }
    used += size(body.slice(start, stop));
    end = stop;
  }
  return [path, bytes, bytes - used, biggest ? biggest + ' @ ' + offset : '—', 'V8 sample'];
}
async function sample(game, query, button) {
  const url = game + '/index.html' + query;
  const context = await browser.newContext({ viewport: { width: 800, height: 450 }, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const fetched = new Set(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.ok() && r.url().startsWith(origin + '/') && pathname(r.url()).endsWith('.js'))
        fetched.add(pathname(r.url()));
    });
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await page.goto(origin + '/' + url, { waitUntil: 'load', timeout: 120000 });
    if (button) await page.locator(button).click({ timeout: 45000 });
    if (game === 'first-game') await page.locator('#card').waitFor({ state: 'hidden' });
    const ready = { 'curbside-city': '#cs-loader', curbside: '#cs-loader', 'night-drive': '#loading' }[game];
    if (ready) await page.locator(ready).waitFor({ state: 'hidden', timeout: 180000 });
    if (['tethered', 'tether'].includes(game))
      await page.locator('#spectate').waitFor({ state: 'visible', timeout: 180000 });
    await page.waitForTimeout(20000);
    await page.screenshot({ path: join(scratch, game + '.png'), timeout: 60000 });
    const entries = await page.coverage.stopJSCoverage();
    const record = new Map();
    for (const e of entries) {
      if (!e.url.startsWith(origin + '/') || !pathname(e.url).endsWith('.js')) continue;
      const k = pathname(e.url);
      if (record.has(k)) throw new Error('Repeated script ' + k);
      record.set(k, e);
    }
    if (!record.size || errors.length) throw new Error('Check ' + game + ': ' + errors.join(', '));
    const rows = [...new Set([...record.keys(), ...fetched])]
      .sort()
      .map((p) => measure(p, record.get(p)))
      .sort((a, b) => (+b[2] || 0) - (+a[2] || 0));
    return { url, version: browser.version(), rows };
  } finally {
    await context.close();
  }
}
try {
  for (const [key, label, query, button] of games) {
    const cache = join(scratch, key + '.json');
    if (!existsSync(cache)) {
      const sampleData = await sample(key, query, button);
      writeFileSync(cache, JSON.stringify(sampleData));
    }
    const { url, rows, version } = JSON.parse(readFileSync(cache));
    const tracked = rows.filter((row) => Number.isInteger(row[2]));
    const sum = (items, i) => items.reduce((n, r) => n + r[i], 0);
    summary.push([
      label,
      url + (button === '#go' ? ' then Start' : button ? ' then Cast off' : ''),
      sum(rows, 1),
      sum(tracked, 1),
      sum(tracked, 2),
      tracked.filter((r) => r[1] === r[2]).length,
      version,
    ]);
    console.log(summary.at(-1));
    details.push(
      table(
        label,
        [
          'File under dist-demo',
          'JS bytes',
          'Outside executed ranges',
          'Largest gap in bytes @ UTF-16 offset',
          'Evidence',
        ],
        rows,
      ),
    );
  }
  save(
    'games',
    '# Game startup coverage\n\nEach row belongs to the named game. Fresh Chromium context per launch, SwiftShader, 800 × 450, service workers blocked. From navigation through load (also waiting for Curbside and Night Drive loaders to hide and TETHER spectator controls to appear) plus 20 seconds, then a screenshot. Clicks start Storm Rescue and Night Round. The standalone paths use their own bundles. Ranges belong to this sample only. Loading screens, later levels, other graphics backends, worker threads and user actions can change the result.\n',
    table(
      'Sessions',
      [
        'Game',
        'Launch',
        'All local JS bytes',
        'With a coverage record',
        'Outside executed ranges',
        'Whole recorded files with zero coverage',
        'Chromium',
      ],
      summary,
    ),
    'Sizes are decoded UTF-8 source bytes, once per local .js path per session. An unrecorded response may be a preload or worker. It contributes no bytes to the outside-executed-ranges column. High confidence in the observed ranges, low in any inference about later play. A gap may contain punctuation or declarations. These counts do not measure transfer savings, parse time, GPU work or memory.\n',
    ...details,
  );
} finally {
  await browser.close();
  server.httpServer.close();
}
