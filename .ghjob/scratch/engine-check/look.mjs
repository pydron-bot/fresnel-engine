// node look.mjs <project> [webgl|webgpu] [names] : opens each built page, waits for pictures, says what it sees.
import { readdirSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
const [, , dir, backend = 'webgpu', only] = process.argv;
const names = only ? only.split(',') : readdirSync(dir + '/dist').filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
const server = await preview({ root: dir, configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
let bad = 0;
for (const name of names) {
  const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
  const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
  const wrong = [];
  page.on('pageerror', (e) => wrong.push('error: ' + e.message.slice(0, 300)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.type() + ': ' + m.text().slice(0, 300)); });
  const started = Date.now();
  let told = '';
  try {
    await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204 })); await page.goto(`${url}${name}.html?tier=phone${backend === 'webgl' ? '&backend=webgl' : ''}`);
    await page.waitForFunction(() => globalThis.ready, null, { timeout: 170_000 });
    await page.waitForTimeout(6000);
    const png = (await page.screenshot({ timeout: 90_000, animations: 'disabled' })).toString('base64');
    told = JSON.stringify(await page.evaluate(async (data) => {
      const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
      const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
      const x = c.getContext('2d'); x.drawImage(image, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data; let sum = 0, two = 0, n = 0; const colors = new Set();
      for (let i = 0; i < d.length; i += 16) { const l = 0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2]; sum += l; two += l * l; n++; colors.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); }
      return { light: Math.round(sum / n), spread: Math.round(Math.sqrt(two / n - (sum / n) ** 2)), colors: colors.size, frames: globalThis.frames, told: globalThis.told, canvases: document.querySelectorAll('canvas').length };
    }, png));
    if (await page.evaluate(() => typeof globalThis.end === 'function')) {
      await page.evaluate(() => globalThis.end()); await page.waitForTimeout(500);
      told += ' after end(): canvases ' + (await page.evaluate(() => document.querySelectorAll('canvas').length));
    }
  } catch (e) { wrong.push('FAILED: ' + e.message.slice(0, 300)); bad++; }
  if (wrong.some((x) => x.startsWith('error'))) bad++;
  console.log(`${name} ${backend} ${Math.round((Date.now() - started) / 1000)} s ${told}\n   ${[...new Set(wrong)].slice(0, 6).join('\n   ')}`);
  await browser.close();
}
await server.close();
process.exit(bad ? 1 : 0);
