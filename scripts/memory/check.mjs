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
export async function sample({ page, cdp, errors }, label, cold) {
  if (errors.length) throw Error(label + ' ' + errors.join(' / '));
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
  if (live.length || ratio > 1.2) {
    if (live.length) await reportPaths(cdp, live);
    throw Error(label + ' retained ' + live.join(', ') + ' at ' + (ratio * 100).toFixed(2) + '% of cold');
  }
  return heap;
}
