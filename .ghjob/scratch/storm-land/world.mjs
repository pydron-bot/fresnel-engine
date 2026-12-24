// world.mjs <site> <out.json> <tier> <backend>: a fingerprint of everything in the scene when the title is ready, and how the loading went
import { createServer } from 'node:http'; import { readFile, writeFile } from 'node:fs/promises'; import { extname, join } from 'node:path';
const { launchGpuBrowser } = await import('/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs');
const [site, out, tier, backend] = process.argv.slice(2);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = createServer(async (q, r) => { try { const f = join(site, new URL(q.url, 'http://x').pathname.replace(/^\/$/, '/index.html')); r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream' }).end(await readFile(f)); } catch { r.writeHead(404).end(); } });
await new Promise((d) => server.listen(0, '127.0.0.1', d));
const browser = await launchGpuBrowser('vulkan'); const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); p.setDefaultTimeout(400000);
p.on('pageerror', (e) => console.log('PAGEERROR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 300)));
await p.addInitScript(() => { let s = 1; Math.random = () => ((s = (s * 48271) % 2147483647) - 1) / 2147483646; window.tasks = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.tasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  window.bar = []; const watch = () => { const t = document.getElementById('load-text')?.textContent, b = document.querySelector('[data-panel="loading"]')?.innerText; if (b && b !== window.bar.at(-1)?.[1]) window.bar.push([Math.round(performance.now()), b]); if (!document.documentElement.dataset.ready) setTimeout(watch, 10); }; addEventListener('DOMContentLoaded', watch); });
await p.goto(`http://127.0.0.1:${server.address().port}/?governor=0&tier=${tier}&backend=${backend}`); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true');
const res = await p.evaluate(() => {
  const g = window.stormRescue; g.loop.stop(); const ready = Math.round(performance.now());
  const h = (a) => { let x = 2166136261; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) x = Math.imul(x ^ u[i], 16777619); return (x >>> 0).toString(36); };
  const list = {}, world = g.game.world, count = {}; const add = (k, v) => { count[k] = (count[k] ?? 0) + 1; list[k + '#' + count[k]] = v; };
  g.game.world.scene.traverse((o) => { const parts = [o.type]; const geo = o.geometry; if (geo) { for (const [n, a] of Object.entries(geo.attributes)) parts.push(n + ':' + (a.array ?? a.data?.array)?.length + ':' + h(a.array ?? a.data.array)); if (geo.index) parts.push('i:' + geo.index.count + ':' + h(geo.index.array)); }
    if (o.instanceMatrix) parts.push('m:' + o.count + ':' + h(o.instanceMatrix.array)); const ms = [].concat(o.material ?? []); for (const m of ms) parts.push(m.type + ':' + m.name); add(o.name || o.type, parts.join(' ')); });
  const tex = (n, t) => t?.image?.data && add('texture ' + n, h(t.image.data)); tex('coast', world.sea.coast ?? world.sea.coastTexture); for (const [k, v] of Object.entries(world.sea)) if (v?.isTexture) tex('sea.' + k, v);
  const s = []; for (let i = 0; i < 400; i++) s.push(world.sea.heightAt((i % 20) * 53 - 500, Math.floor(i / 20) * 53 - 500, 7)); add('sea heights', h(new Float64Array(s)));
  return { ready, longest: window.tasks.map((t) => t[1]).sort((a, b) => b - a).slice(0, 6), tasks: window.tasks.length, bar: window.bar.map((b) => b[0] + ' ' + b[1].replace(/\s+/g, ' ')), compiled: g.game.pipeline.perf?.compileLog?.length, children: world.scene.children.map((c) => c.name || c.type), list };
});
await writeFile(out, JSON.stringify(res)); console.log(tier, backend, 'ready', res.ready, 'ms, longest tasks', res.longest.join(' '), '; bar', res.bar.length, 'steps:', res.bar.map((b) => b.split(' ')[0]).join(' ')); await browser.close(); server.close();
