// Usage: node repl.mjs <city|palmera|storm> <webgl|webgpu> <tier> <port> [bridge-old]  → POST a function body to it: ({page, shot, srv}) => …
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
const root = '/home/runner/work/fresnel-engine/fresnel-engine/';
process.chdir(root);
const { launchGpuBrowser } = await import(pathToFileURL(root + 'scripts/headless-gpu.mjs'));
const [what, backend, tier, port, extra] = process.argv.slice(2);
const storm = what === 'storm', phone = tier === 'phone';
const src = (f) => `${root}src/${f}`;
const old = { name: 'old', enforce: 'pre', transform(c, id) { if (extra === 'bridge-old' && id.includes('curbside-city/causeways.ts')) { const n = c.replace('DECK_Y + 0.034;', 'DECK_Y + 0.02;'); if (n === c) throw new Error('not replaced'); console.log('OLD joint height'); return n; } } };
const server = await createServer({
  configFile: storm ? false : `${root}vite.config.ts`, plugins: [old], ...(storm ? { root: `${root}external/storm-rescue` } : {}), cacheDir: `/tmp/scratch/rc80/looks/cache-${storm ? 'storm' : 'cb'}`, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } },
  ...(storm ? { define: { __VERSION__: '"0"' }, build: { target: 'es2022' }, optimizeDeps: { esbuildOptions: { target: 'es2022' } }, resolve: { alias: [
    ...['webgpu', 'offline'].map((n) => ({ find: `fresnel-engine/${n}`, replacement: src(`${n}/index.ts`) })),
    ...['vehicles', 'characters', 'combat', 'urban', 'stylized'].map((n) => ({ find: `fresnel-engine/${n}`, replacement: src(`kits/${n}/index.ts`) })),
    { find: /^fresnel-engine$/, replacement: src('index.ts') },
  ] } } : {}),
});
await server.listen();
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const size = (process.env.SIZE ?? '').split('x').map(Number);
const page = await browser.newPage(phone ? { isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' } : { viewport: size[1] ? { width: size[0], height: size[1] } : { width: 1280, height: 720 }, serviceWorkers: 'block' });
page.setDefaultTimeout(900000);
page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE', m.text().slice(0, 400)); });
const base = server.resolvedUrls.local[0], began = Date.now();
if (storm) { await page.goto(`${base}index.html?tier=${tier}&backend=${backend}&governor=0`); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true'); }
else {
  await page.goto(`${base}curbside-city/index.html?${what === 'city' ? '' : `map=${what}&`}play=1&smoke&view=chase&seed=1234&pace=fixed&tier=${tier}&backend=${backend}`);
  await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
}
await page.evaluate(() => { window.F = async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); }; });
console.log('READY', what, backend, tier, Math.round((Date.now() - began) / 1000), 's');
const shot = (n, o = {}) => page.screenshot(process.env.JPG ? { path: `/tmp/scratch/rc80/looks/pics/${n}.jpg`, type: "jpeg", quality: 85, ...o } : { path: `/tmp/scratch/rc80/looks/pics/${n}.png`, ...o });
const AF = Object.getPrototypeOf(async () => {}).constructor;
http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', async () => {
  if (b.trim() === 'QUIT') { r.end('bye\n'); await browser.close(); await server.close(); process.exit(0); }
  try { const v = await new AF('page', 'shot', b)(page, shot); r.end(JSON.stringify(v, null, 1) + '\n'); } catch (e) { r.end('ERR ' + (e.stack ?? e) + '\n'); }
}); }).listen(+port, '127.0.0.1');
