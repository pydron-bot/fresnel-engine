// Close a real tab between the morning's checkpoint and a one-step restore.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  cacheDir: 'node_modules/.vite-yesterday',
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
const base = server.resolvedUrls.local[0],
  origin = new URL(base).origin,
  engine = '/@fs' + join(process.cwd(), 'src/experimental/index.ts');
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
async function run(phone) {
  const device = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    isMobile: phone,
    hasTouch: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
  });
  const errors = [];
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  let page = await context.newPage();
  page.setDefaultTimeout(90000);
  const shot = async (label) => {
    if (out) await page.screenshot({ path: join(out, device + '-' + label + '.jpg'), quality: 92 });
  };
  const act = async (el) => (typeof el === 'string' ? page.locator(el) : el)[phone ? 'tap' : 'click']();
  const button = (name) => act(page.getByRole('button', { name, exact: true }));
  const ready = () =>
    page.waitForFunction(
      () =>
        document.querySelector('#saved')?.textContent === '✓ Saved' &&
        !document.body.hasAttribute('aria-busy') &&
        !document.querySelector('#versions')?.disabled &&
        !document.querySelector('dialog.pastVersions'),
    );
  const versions = async () => {
    await act('#versions');
    await page.getByRole('button', { name: 'Save version', exact: true }).waitFor();
  };
  const preview = async () => {
    await act(page.getByRole('button', { name: /Preview Morning/ }));
    await page.locator('.versionPreview').waitFor();
  };
  const close = async () => {
    await button('Close versions');
    await ready();
  };
  await page.goto(base + 'studio/home.html');
  const data = await page.evaluate(async (engine) => {
    const { IndexedProjectBackend, box } = await import(engine);
    const { workspaceStore } = await import('/studio/project/kinds.ts');
    const p = await workspaceStore(new IndexedProjectBackend()).create('Hillside');
    let doc;
    await p.commit('Start', async (d) => {
      const cottage = box('cottage');
      cottage.name = 'Cottage';
      cottage.position = [0, 1, 0];
      cottage.scale = [3, 2, 2];
      cottage.surface.color = '#d9985b';
      const nodes = [
        cottage,
        ...[-3, 3].map((x, i) => ({ ...box('oak' + i), name: 'Oak ' + i, prop: 'pine', position: [x, 0, -2] })),
      ];
      doc = await d.add('scene', 'South garden', { version: 1, nodes });
    });
    return { id: p.id, doc };
  }, engine);
  const workspace = base + 'studio/shell.html?id=' + data.id + '&doc=' + data.doc;
  const files = base + 'studio/project.html?id=' + data.id;
  const row = () => page.locator('#rows [data-node=cottage]');
  const inspect = async () => {
    if (phone && !(await page.locator('#tree').isVisible())) await act('[data-for=tree]');
    await act(row());
  };
  const rename = async (name) => {
    await inspect();
    const input = page.getByLabel('Name', { exact: true });
    await input.fill(name);
    await input.blur();
    await ready();
    assert((await row().textContent()).includes(name));
    if (phone && (await page.locator('#inspector').isVisible())) await act('[data-for=inspector]');
  };
  await page.goto(workspace);
  await ready();
  await act('#play');
  await page.locator('body.playing').waitFor();
  await act('#play');
  await ready();
  await versions();
  await act(page.getByRole('button', { name: /Preview Play/ }).first());
  await page.getByLabel('Version name').fill('Morning');
  await button('Name & keep');
  await page.getByRole('button', { name: /Preview Morning/ }).waitFor();
  await close();
  await rename('Mess');
  await page.close();
  page = await context.newPage();
  page.setDefaultTimeout(90000);
  await page.goto(workspace);
  await ready();
  assert.match(await row().textContent(), /Mess/);
  await versions();
  await button('Save version');
  await page.locator('.versionPreview').waitFor();
  await button('‹ All versions');
  await page.getByRole('button', { name: /Preview Morning/ }).waitFor();
  await shot('list');
  await preview();
  await page.locator('.versionPreview img').evaluate((i) => i.decode());
  assert(await page.locator('.versionBody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await shot('morning');
  assert.match(await row().textContent(), /Mess/);
  const download = page.waitForEvent('download');
  await button('Export this version');
  const archive = await download;
  assert.match(archive.suggestedFilename(), /\.fresnel\.zip$/);
  assert.equal(await archive.failure(), null);
  await button('Bring this back');
  await ready();
  assert.match(await row().textContent(), /Cottage/);
  await shot('restored');
  await act('#undo');
  await ready();
  assert.match(await row().textContent(), /Mess/);
  console.log(device, 'close, preview, download, restore, undo');
  // A second real workspace saves while the first is considering a restore.
  await versions();
  await preview();
  const first = page;
  page = await context.newPage();
  await page.goto(workspace);
  await ready();
  await rename('Other tab');
  const other = page;
  page = first;
  await page.bringToFront();
  await button('Bring this back');
  await page
    .locator('.versionNote')
    .filter({ hasText: /another tab/ })
    .waitFor();
  await shot('conflict');
  await close();
  assert.match(await row().textContent(), /Other tab/);
  await other.close();
  await page.goto(files);
  await page.locator('body.ready').waitFor();
  const exported = page.waitForEvent('download');
  await button('Export');
  await exported;
  await button('Versions');
  await page
    .getByRole('button', { name: /Preview Export/ })
    .first()
    .waitFor();
  await button('Close versions');
  console.log(device, 'two tabs, file manager export');
  // Lower the origin quota below existing usage, then prove a real write fails.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 1024 });
  // An already-open bucket may have an unexpired quota reservation. Probe
  // the same small key until Chromium asks the quota manager again.
  assert.equal((await cdp.send('Storage.getUsageAndQuota', { origin })).overrideActive, true);
  const full = await page.evaluate(async (engine) => {
    const { IndexedProjectBackend } = await import(engine);
    const writer = new IndexedProjectBackend();
    const data = new Uint8Array(65536);
    for (let i = 0; i < 20; i++) {
      try {
        crypto.getRandomValues(data);
        await writer.write({ put: [['quota-probe', data.buffer]] });
      } catch (e) {
        return e.message;
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
    return 'write succeeded for a minute';
  }, engine);
  assert.match(full, /room|quota/i);
  await button('Versions');
  await button('Save version');
  await page
    .locator('.versionNote')
    .filter({ hasText: /Storage is short/ })
    .waitFor();
  await shot('full');
  await button('Close versions');
  await cdp.send('Storage.overrideQuotaForOrigin', { origin });
  await page.goto(workspace);
  await ready();
  assert.match(await row().textContent(), /Other tab/);
  console.log(device, 'quota refused, latest project still intact');
  assert.deepEqual(errors, []);
  await context.close();
}
try {
  await run(true);
  await run(false);
} finally {
  await browser.close();
  await server.close();
}
