import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { createServer } from 'node:http'; import { execFile } from 'node:child_process';
const which = process.argv[2], cache = new Map(), bad = new Set(), errs = [];
const get = (u) => new Promise((ok) => execFile('curl', ['-sL', '-w', '\n%{http_code} %{content_type}', 'https://deeek.org' + u], { maxBuffer: 2e8, encoding: 'buffer' }, (e, o) => { const i = o.lastIndexOf(10); const [c, ...t] = o.subarray(i + 1).toString().split(' '); ok({ code: +c || 502, type: t.join(' '), body: o.subarray(0, Math.max(0, i)) }); }));
const sv = createServer(async (q, r) => { const u = q.url; if (!cache.has(u)) cache.set(u, get(u)); const a = await cache.get(u); if (a.code >= 400) bad.add(a.code + ' ' + u); r.writeHead(a.code, { 'content-type': a.type }).end(a.body); });
await new Promise((d) => sv.listen(0, '127.0.0.1', d));
const b = await launchGpuBrowser('vulkan'), c = await b.newContext({ viewport: { width: 852, height: 393 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), page = await c.newPage();
page.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
const B = `http://127.0.0.1:${sv.address().port}/fresnel-engine/`, t0 = Date.now(), at = () => Math.round((Date.now() - t0) / 1000) + 's';
if (which === 'curbside') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=city', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length, null, { timeout: 240000 }); console.log('booted', at());
  await page.evaluate(() => { window.curbsideDemo.setAutoDemo?.(true); }); const p0 = await page.evaluate(() => ({ x: curbsideDemo.car?.x, z: curbsideDemo.car?.z })); await page.waitForTimeout(8000);
  console.log(at(), JSON.stringify(p0), JSON.stringify(await page.evaluate(() => { const p = curbsideDemo.pipeline; return { x: curbsideDemo.car?.x, z: curbsideDemo.car?.z, draws: p.stats.draws, tris: p.stats.triangles, compiledInPlay: p.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length }; })));
} else { await page.goto(B + which, { waitUntil: 'load', timeout: 60000 }); await page.waitForTimeout(5000); console.log(at(), await page.title(), '|', (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 400)); }
await page.screenshot({ path: which.replace(/\W+/g, '_') + '.png', timeout: 60000 }); console.log(which, 'errors', errs, 'missing', [...bad]); await b.close(); process.exit(0);
