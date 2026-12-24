import { preview } from 'vite';
import { pathToFileURL } from 'node:url';
const { launchGpuBrowser } = await import(pathToFileURL(process.cwd() + '/scripts/headless-gpu.mjs'));
const backend = process.argv[2];
const maps = ['yard','terminal','range','railhead','nightfall','smelter','deepcut','basin','rift'];
const server = await preview({ configFile: false, logLevel: 'error', build: { outDir: 'dist-tether' }, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser('vulkan');
for (const map of maps) {
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, serviceWorkers: 'block' });
    page.setDefaultTimeout(170000);
    await page.goto(`${base}index.html?seed=1&tier=phone&backend=${backend}&map=${map}`);
    await page.waitForFunction(() => window.__tether);
    if (await page.evaluate(() => document.body.dataset.screen) === 'menu') await page.tap('#deploy');
    await page.waitForFunction(() => document.body.dataset.screen === 'playing');
    await page.waitForFunction(() => { const t = window.__tether; return !t.recovery.active && !t.renderer.busy && t.renderer.pipeline.renderer.info.frame > 2; });
    const read = () => page.evaluate(() => { const p = window.__tether.renderer.pipeline; const i = p.renderer.info.render; return [i.drawCalls, p.lastDraws, p.lastTriangles, i.frame]; });
    const first = await read();
    const rows = [];
    for (let k = 0; k < 24; k++) { await page.waitForTimeout(250); rows.push(await read()); }
    const name = await page.evaluate(() => window.__tether.match.world.map.id);
    const col = (j) => rows.map((r) => r[j]);
    const range = (a) => `${Math.min(...a)}..${Math.max(...a)}`;
    console.log(`${backend} ${name.padEnd(10)} first raw ${first[0]} snap ${first[1]} | raw ${range(col(0))} | snap ${range(col(1))} | tris ${range(col(2))} | frames ${rows[0][3]}..${rows.at(-1)[3]}`);
    await page.close();
  } catch (e) { console.log(`${backend} ${map} FAILED ${e.message.slice(0, 200)}`); }
}
await browser.close(); await server.close();
