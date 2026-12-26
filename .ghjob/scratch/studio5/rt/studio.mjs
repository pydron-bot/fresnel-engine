import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
const { launchGpuBrowser } = await import(pathToFileURL(process.cwd() + '/scripts/headless-gpu.mjs').href);
import { counters, alive, heap } from './lib.mjs';
const host = await createServer({ cacheDir: process.env.VC ?? 'node_modules/.vite-rt', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await host.listen(); const browser = await launchGpuBrowser(); const base = host.resolvedUrls.local[0]; const backend = process.env.BACK;
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }); const page = await context.newPage(); page.setDefaultTimeout(120000);
const errors = new Map(); const err = (m) => errors.set(m.slice(0, 260), (errors.get(m.slice(0, 260)) ?? 0) + 1);
page.on('pageerror', (e) => err('PAGE ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') err(m.type() + ' ' + m.text()); });
await page.addInitScript(counters);
const btn = (name) => page.getByRole('button', { name, exact: true });
const ready = () => page.waitForFunction(() => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'));
try {
await page.goto(base + 'studio/home.html'); await page.click('#project-new'); await page.getByLabel('Name', { exact: true }).fill('Overlook'); await page.getByLabel('Template', { exact: true }).selectOption(''); await btn('Create').click(); await btn('Edit in Studio').click(); await ready();
await page.click('#new'); await page.locator('dialog button', { hasText: 'Three trees' }).click(); await page.locator('#tree [data-node]').nth(2).waitFor({ state: 'attached' }); await ready();
const u = new URL(page.url()); u.searchParams.set('tier', 'phone'); if (backend === 'webgl') u.searchParams.set('backend', 'webgl'); await page.goto(u.href); await ready();
console.log(backend, await page.locator('#backend').textContent());
const cdp = await context.newCDPSession(page); const say = async (w) => { for (let i = 0; i < 3; i++) { await heap(cdp); await page.waitForTimeout(300); } console.log(backend, w, JSON.stringify(await page.evaluate(alive)), 'heap MB', await heap(cdp)); };
const cycle = (n, early) => page.evaluate(async ([n, early]) => { const play = document.getElementById('play'), canvas = document.getElementById('canvas'); const wait = async (f) => { const s = performance.now(); while (!f()) { if (performance.now() - s > 60000) throw Error('stuck: ' + f); await new Promise((d) => setTimeout(d, 10)); } };
  let slowest = 0; for (let i = 0; i < n; i++) { const s = performance.now(); play.click(); if (early) await new Promise((d) => setTimeout(d, (i % 12) * 30)); else { await wait(() => canvas.dataset.forest); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); } slowest = Math.max(slowest, performance.now() - s); play.click(); await wait(() => /Play/.test(play.textContent)); await new Promise(requestAnimationFrame); } return Math.round(slowest); }, [n, early]);
await say('opened'); let done = 0;
for (const n of [2, 10]) { const ms = await cycle(n, false); done += n; await say('Play and Stop x' + done + ', slowest start ms ' + ms); }
await cycle(40, true); await page.waitForTimeout(2000); await say('Stop while trees grow, 40 more');
// The designer: open, move sliders, undo, close.
await page.locator('#files').getByRole('button', { name: 'Summer oak', exact: true }).click();
for (let i = 1; i <= 20; i++) {
  await btn('Edit tree').click(); await page.locator('.treeShop button[data-save]:enabled').waitFor();
  await page.evaluate(async () => { const h = document.querySelector('.treeShop [aria-label="Height"]'); for (let k = 0; k < 8; k++) { h.value = String(4 + k); h.dispatchEvent(new Event('input')); await new Promise((d) => setTimeout(d, 60)); } h.dispatchEvent(new Event('change')); document.querySelector('.treeShop [data-undo]').click(); });
  await page.locator('.treeShop button[data-save]:enabled').waitFor(); await page.locator('.treeShop [data-exit]').click(); await page.locator('.treeShop').waitFor({ state: 'detached' });
  if ([1, 5, 10, 16, 20].includes(i)) await say('designer opened ' + i + ' times');
}
await cycle(1, false); await say('Play after that');
// Lose the device in Play.
await page.click('#play'); await page.waitForFunction(() => document.getElementById('canvas').dataset.forest);
const before = await page.locator('#console').innerText();
await page.evaluate(() => { const c = document.getElementById('canvas'); const gl = c.getContext('webgl2'); if (gl) gl.getExtension('WEBGL_lose_context').loseContext(); });
await page.waitForTimeout(1500); console.log(backend, 'after loss, console says:', (await page.locator('#console').innerText()).slice(before.length).slice(-300));
await page.click('#play').catch((e) => console.log('stop failed', String(e).slice(0, 100))); await page.waitForTimeout(500); console.log(backend, 'button reads', await page.locator('#play').innerText());
} catch (e) { console.log('FAILED', String(e).slice(0, 700), (await page.locator('body').innerText()).slice(-500)); }
console.log(backend, 'messages', JSON.stringify([...errors])); await browser.close(); await host.close();
