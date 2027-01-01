import { shortestPaths, snapshotReader } from './heap.mjs';

export function memoryRatio(now, cold) {
  const bytes = (s) => s.usedSize + s.backingStorageSize;
  if (!Number.isFinite(bytes(now) + bytes(cold)) || bytes(cold) <= 0) throw Error('Incomplete CDP heap data');
  return bytes(now) / bytes(cold);
}

// Installed afresh in each document, outside the game's closures. Remember no
// game objects in Playwright handles, console calls, or the probe itself.
function install() {
  const seen = [];
  window.__placeCheck = {
    mark(label, object) {
      if (!object || typeof object !== 'object') throw Error('Missing sample ' + label);
      const marker = '__departed_' + label;
      Object.defineProperty(object, marker, { value: true, configurable: true });
      seen.push({ marker, ref: new WeakRef(object) });
    },
    survivors() {
      return seen.filter((x) => x.ref.deref()).map((x) => x.marker);
    },
  };
}
export async function trackedPage(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 0.5 });
  await page.addInitScript(install);
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  if (process.env.TRACE_ROAD) {
    page.on('pageerror', (e) => console.error(e.stack?.slice(0, 320)));
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 120));
    });
  }
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.location().url.endsWith('/favicon.ico'))
      errors.push(msg.text().slice(0, 240));
  });
  return { page, cdp, errors };
}

async function reportPaths(cdp, markers) {
  const reader = snapshotReader();
  let failed;
  function take({ chunk }) {
    try {
      if (!failed) reader.push(chunk);
    } catch (e) {
      failed = e;
    }
  }
  cdp.on('HeapProfiler.addHeapSnapshotChunk', take);
  try {
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  } finally {
    cdp.off('HeapProfiler.addHeapSnapshotChunk', take);
  }
  if (failed) throw failed;
  const graph = reader.finish();
  for (const marker of markers) {
    const paths = shortestPaths(graph, marker);
    console.error(marker, paths.length ? '\n    ' + paths.join('\n    ') : 'no strong path at snapshot time');
  }
}

const mb = (n) => (n / 1048576).toFixed(2);
async function measure({ page, cdp }, label, cold) {
  // Release the debugger's console history, then let weak refs from the last
  // task expire before collecting wrappers and their underlying storage.
  await cdp.send('Runtime.discardConsoleEntries');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const live = await page.evaluate(() => window.__placeCheck.survivors());
  const ratio = memoryRatio(heap, cold ?? heap);
  console.log(
    label,
    mb(heap.usedSize),
    '+',
    mb(heap.backingStorageSize),
    'MiB',
    cold ? (ratio * 100).toFixed(1) + '% of cold' : 'cold',
    live.length,
    'old roots',
  );
  return { heap, live, ratio, over: live.length > 0 || ratio > 1.2 };
}

/** Until the graphics have done all they were given, 10 s at most; how long that took, ms. */
const graphicsDone = (page) =>
  page.evaluate(async () => {
    const since = performance.now();
    const queue = window.curbsideDemo?.pipeline?.renderer?.backend?.device?.queue;
    await Promise.race([queue?.onSubmittedWorkDone(), new Promise((r) => setTimeout(r, queue ? 10000 : 500))]);
    return Math.round(performance.now() - since);
  });

export async function sample(tab, label, cold) {
  const { page, cdp, errors } = tab;
  if (errors.length) throw Error(label + ' ' + errors.join(' / '));
  let now = await measure(tab, label, cold);
  // The browser holds what a town gave the graphics until they are done with it. Software graphics can still be at it
  // here: once more when they are. What stays after that is kept by the game.
  if (now.over) {
    const ms = await graphicsDone(page);
    now = await measure(tab, `${label} (again, the graphics were done ${ms} ms later)`, cold);
  }
  if (now.over) {
    if (now.live.length) await reportPaths(cdp, now.live);
    throw Error(label + ' retained ' + now.live.join(', ') + ' at ' + (now.ratio * 100).toFixed(2) + '% of cold');
  }
  return now.heap;
}
