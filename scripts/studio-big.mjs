// A real IndexedDB project. Only the fixture clock is advanced, never the measurements.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const host = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  cacheDir: 'node_modules/.vite-big',
  logLevel: 'error',
});
await host.listen();
const base = host.resolvedUrls.local[0],
  engine = '/@fs' + join(process.cwd(), 'src/experimental/index.ts');
const browser = await launchGpuBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const errors = [];
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
async function home() {
  const p = await context.newPage();
  await p.goto(base + 'studio/home.html');
  return p;
}
try {
  const fixture = await home();
  const data = await fixture.evaluate(async (engine) => {
    const { IndexedProjectBackend, box } = await import(engine);
    const { workspaceStore } = await import('/studio/project/kinds.ts');
    const store = workspaceStore(new IndexedProjectBackend());
    const project = await store.create('Five thousand');
    const nodes = Array.from({ length: 5000 }, (_, i) => ({
      ...box('item' + i),
      name: 'Parcel ' + i,
      position: [(i % 100) - 50, 0.5, Math.floor(i / 100) - 25],
      scale: [0.5, 1, 0.5],
    }));
    let doc;
    const clock = Date.now,
      start = clock() - 40 * 60000;
    try {
      Date.now = () => start;
      await project.commit('Lay out parcels', async (d) => {
        doc = await d.add('scene', 'Depot', { version: 1, nodes });
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d');
        for (let i = 0; i < 200; i++) {
          g.fillStyle = 'hsl(' + i + ' 60% 40%)';
          g.fillRect(0, 0, 256, 256);
          g.fillStyle = 'white';
          g.font = '72px sans-serif';
          g.fillText(String(i), 18, 140);
          const color = { width: 256, height: 256, data: c.toDataURL('image/png') };
          const surface = box('sample').surface;
          surface.coats = [
            {
              part: '',
              recipe: 'steel',
              layers: { dust: 0, wetness: 0, frost: 0, wear: 0 },
              finish: { images: { color } },
            },
          ];
          await d.add('material', 'Label ' + i, { format: 'fresnel-material-v1', id: 'label-' + i, surface });
        }
      });
      for (let i = 1; i <= 40; i++) {
        Date.now = () => start + i * 60000;
        nodes[i].position[1] = 1;
        await project.commit('Raise parcel ' + i, (d) => d.write(doc, { version: 1, nodes }));
      }
    } finally {
      Date.now = clock;
    }
    const history = project.restorePoints();
    return {
      id: project.id,
      doc,
      steps: history.length,
      minutes: (history[0].at - history.at(-1).at) / 60000,
      documents: Object.keys(project.manifest.documents).length,
    };
  }, engine);
  console.log('fixture', data);
  assert.equal(data.minutes, 40);
  assert.equal(data.documents, 201);
  await fixture.close();
  const page = await home(),
    cdp = await context.newCDPSession(page);
  const memory = async (name) => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
    console.log(name, 'MiB after GC', +(usedSize / 1048576).toFixed(2), +(backingStorageSize / 1048576).toFixed(2));
  };
  await memory('home');
  page.setDefaultTimeout(180000);
  await page.goto(base + 'studio/shell.html?id=' + data.id + '&doc=' + data.doc);
  await page.waitForFunction(() => document.querySelector('#saved')?.textContent === '✓ Saved');
  const open = await page.evaluate(() => ({
    ms: Math.round(performance.now()),
    afterModules: Math.round(
      performance.now() - performance.getEntriesByType('navigation')[0].domContentLoadedEventStart,
    ),
    rows: document.querySelectorAll('#rows [data-node]').length,
  }));
  console.log('shell open', open);
  assert.equal(open.rows, 5000);
  await memory('open');
  const result = await page.evaluate(
    async ({ engine, data }) => {
      const { IndexedProjectBackend, writeProjectArchive, readProjectArchive } = await import(engine);
      const { workspaceStore } = await import('/studio/project/kinds.ts');
      const store = workspaceStore(new IndexedProjectBackend());
      const now = () => performance.now(),
        ms = (t) => Math.round(now() - t);
      const start = now();
      const { project } = await store.open(data.id);
      const results = { storeOpen: ms(start), samples: [] };
      const field = () => document.querySelector('input[aria-label="Position X"]');
      const settle = async () => {
        do {
          await new Promise((resolve) => setTimeout(resolve, 10));
        } while (document.body.hasAttribute('aria-busy'));
        if (document.querySelector('#saved').textContent !== '✓ Saved')
          throw Error(document.querySelector('#logs').textContent.slice(0, 200));
      };
      const act = async (fn) => {
        const t = now();
        fn();
        await settle();
        return ms(t);
      };
      for (let i = 0; i < 3; i++) {
        let t = now();
        const row = document.querySelector('#rows [data-node="item' + i + '"]');
        row.click();
        document.body.getBoundingClientRect();
        const select = ms(t);
        const x = +field().value;

        const move = await act(() => {
          field().value = String(10 + i);
          field().dispatchEvent(new Event('input', { bubbles: true }));
          field().dispatchEvent(new Event('change', { bubbles: true }));
        });
        if (+field().value !== 10 + i)
          throw Error(
            'Move did not save ' +
              JSON.stringify([x, field()?.value, document.querySelector('#logs').textContent.slice(0, 200)]),
          );
        const undo = await act(() => document.querySelector('#undo').click());
        if (+field().value !== x) throw Error('Undo missed ' + i);
        if (!row.isConnected || row.getAttribute('aria-pressed') !== 'true')
          throw Error('Selection lost its hierarchy button during a transform');
        results.samples.push({ select, move, undo });
      }

      await project.refresh();
      const t = now();
      const { blob } = await writeProjectArchive(project.contents());
      results.export = ms(t);
      results.bytes = blob.size;
      const restored = await readProjectArchive(blob, { kinds: store.kinds });
      const scene = JSON.parse(await restored.text(data.doc));
      if (scene.nodes.length !== 5000 || Object.keys(restored.manifest.documents).length !== 201)
        throw Error('Incomplete export');
      return results;
    },
    { engine, data },
  );
  console.log(result);
  await memory('edited');
  const last = page.locator('#rows [data-node="item4999"]');
  await last.focus();
  await page.keyboard.press('Enter');
  await page.locator('#rows [data-node="item4999"][aria-pressed="true"]').waitFor();
  assert(
    await last.evaluate((row) => {
      const panel = row.closest('#tree').getBoundingClientRect(),
        r = row.getBoundingClientRect();
      return r.top >= panel.top && r.bottom <= panel.bottom + 1;
    }),
    'Keyboard access at the far end of a large hierarchy',
  );
  await page.locator('#rows [data-node="item2"]').click();
  if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: join(process.env.ROADMAP_SHOTS, 'depot.jpg') });
  await page.close();
  const interrupted = await home();
  await interrupted.evaluate(
    async ({ engine, data }) => {
      const { IndexedProjectBackend } = await import(engine);
      const { workspaceStore } = await import('/studio/project/kinds.ts');
      const store = workspaceStore(new IndexedProjectBackend());
      const { project } = await store.open(data.id);
      const sample = await project.read(data.doc);
      const times = [];
      for (let i = 0; i < 3; i++) {
        sample.nodes[i].position[0] = 33 + i;
        const t = performance.now();
        await project.commit('Record', (d) => d.write(data.doc, sample));
        times.push(Math.round(performance.now() - t));
        await project.undo();
        sample.nodes[i].position[0] = i - 50;
      }
      window.saved = times;
      store.onStep = async (step) => {
        if (step === 'commit') {
          window.inFlight = true;
          await new Promise(() => {});
        }
      };
      const scene = await project.read(data.doc);
      scene.nodes[4999].name = 'Last delivery';
      void project.commit('Rename parcel', (d) => d.write(data.doc, scene));
    },
    { engine, data },
  );
  await interrupted.waitForFunction(() => window.inFlight);
  console.log('save', await interrupted.evaluate(() => window.saved));
  await interrupted.close();
  const reopened = await context.newPage();
  await reopened.goto(base + 'studio/shell.html?id=' + data.id + '&doc=' + data.doc);
  await reopened.waitForFunction(() => document.querySelector('#saved')?.textContent === '✓ Saved', null, {
    timeout: 180000,
  });
  // Distant rows use content-visibility. Focus to lay out the group and verify
  // both the rendered row and its inspector, as a keyboard user would.
  const recovered = reopened.locator('#rows [data-node="item4999"]');
  await recovered.focus();
  await reopened.keyboard.press('Enter');
  await recovered.waitFor({ state: 'visible' });
  assert.match(await recovered.innerText(), /Last delivery/);
  assert.equal(await reopened.getByLabel('Name', { exact: true }).inputValue(), 'Last delivery');
  const after = await reopened.evaluate(
    async ({ engine, data }) => {
      const { IndexedProjectBackend } = await import(engine);
      const { workspaceStore } = await import('/studio/project/kinds.ts');
      const { project } = await workspaceStore(new IndexedProjectBackend()).open(data.id);
      const scene = await project.read(data.doc);
      const state = {
        steps: project.restorePoints().length,
        documents: Object.keys(project.manifest.documents).length,
        nodes: scene.nodes.length,
        last: project.undoLabel,
      };
      await project.undo();
      return { ...state, undone: (await project.read(data.doc)).nodes.at(-1).name };
    },
    { engine, data },
  );
  console.log('after crash', after);
  assert.deepEqual(after, { steps: 42, documents: 201, nodes: 5000, last: 'Rename parcel', undone: 'Parcel 4999' });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await host.close();
}
