import { launchGpuBrowser } from './headless-gpu.mjs';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'decal-play-'));
const server = await createServer({ cacheDir: 'node_modules/.vite-stamps', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await launchGpuBrowser();
async function run(phone) {
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 },
    hasTouch: phone, isMobile: phone });
  page.setDefaultTimeout(90000);
  const errors = [];
  if (process.argv.includes('--webgl')) await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', {value: undefined}));
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', m => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
      errors.push(m.text().slice(0,300)); console.error(errors.at(-1));
    }
  });
  const device = phone ? 'phone' : 'desktop';
  const shot = async (key) => {
    if (shots) await page.screenshot({ path: join(shots,device + '-' + key + '.png') });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  };
  const act = target => (typeof target === 'string' ? page.locator(target) : target)[phone ? 'tap' : 'click']();
  const btn = name => act(page.getByRole('button', { name, exact: true }));
  const field = name => page.getByLabel(name, { exact: true });
  const ready = () => page.waitForFunction(() =>
    document.querySelector('#saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'));
  const seen = async (n) => {
    await ready();
    await page.waitForFunction(n => Number(document.querySelector('canvas').dataset.decals || 0) === n, n);
    console.log(device, n, 'projected');
  };
  const place = async (x, y) => {
    const box = await page.locator('#canvas').boundingBox();
    const point = [box.x + box.width * x, box.y + box.height * y];
    if (phone) await page.touchscreen.tap(...point);
    else await page.mouse.click(...point);
  };
  try {
    await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
    await act('#project-new');
    await field('Name').fill('Stone and paper');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
    await btn('Create');
    await btn('Edit in Studio');
    await ready();
    await act('#new');
    await btn('Trail valley');
    await btn('Create');
    await ready();
    await act('#decals');
    await btn('Choose decal picture');
    await shot('shelf');
    await btn('Chalk rocket');
    await shot('tool');
    await place(0.44,0.43);
    await seen(1);
    await shot('stamp');
    for (const [key, value] of [['Size','3.8'],['Turn','40'],['Wear','23'],['Tint','#ffdb86']]) {
      await field(key).evaluate((el,v) => {
        el.value = v;
        el.dispatchEvent(new Event('input'));
        el.dispatchEvent(new Event('change'));
      },value);
      await ready();
    }
    await act(page.getByRole('region', {name: 'Decal brush'}).getByRole('button', { name: 'Copy', exact: true }));
    await place(0.40,0.48);
    await seen(2);
    await btn('Send decal back');
    await ready();
    await btn('Bring decal forward');
    await ready();
    await btn('Delete decal');
    await seen(1);
    await btn('Scatter');
    await field('Seed').fill('230');
    await place(0.42,0.42);
    await ready();
    await page.waitForFunction(() => +document.querySelector('#canvas').dataset.decals > 1);
    await shot('scatter');
    const count = Number(await page.locator('#canvas').getAttribute('data-decals'));
    await act('#undo');
    await seen(1);
    await act('#redo');
    await seen(count);
    await btn('Choose decal picture');
    await page.locator('.decalShelf input').setInputFiles('examples/studio/shell/sets/brick_Color.webp');
    await page.locator('.decalShelf').waitFor({state:'hidden'});
    await place(0.49,0.48);
    await seen(count+1);
    await page.reload();
    await seen(count+1);
    await act('#decals');
    await field('Placed decals').selectOption({ index:1 });
    assert.equal(await field('Tint').inputValue(),'#ffdb86');
    assert.equal(await field('Wear').inputValue(),'23');
    await act('.decalTool header button:last-child');
    await btn('▶ Play');
    await page.waitForFunction(() => +document.querySelector('#canvas').dataset.decals > 0);
    await btn('■ Stop');
    await seen(count+1);
    await act('#project');
    await btn('Publish game');
    await act(page.locator('dialog button', { hasText: 'Single file' }));
    const pending = page.waitForEvent('download');
    await act('dialog button.primary');
    const path = join(work, device+'.html');
    await (await pending).saveAs(path);
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(path).href);
    await act('#start');
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.decals > 0);
    await page.waitForTimeout(1200);
    await shot('offline');
    assert.deepEqual(errors, []);
    console.log(device,'saved, reloaded and published offline');
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(-580));
    await shot('failure');
    throw e;
  } finally { await page.close(); }
}
try {
  await run(true);
  if (!process.argv.includes('--phone')) await run(false);
} finally {
  await browser.close();
  await server.close();
  rmSync(work,{recursive:true,force:true});
}
