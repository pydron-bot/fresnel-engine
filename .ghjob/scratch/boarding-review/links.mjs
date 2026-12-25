// real.mjs <tier> <backend> <route> <prefix> <jobs json>   a job: {name, id|'', doing, stage, n, dt, cam:'game'|[side x,y,z, tx,ty,tz], wait, dark}
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { mkdirSync } from 'node:fs'; import { extname, join } from 'node:path';
const { launchGpuBrowser } = await import('/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs');
const [tier, backend, route] = process.argv.slice(2);
const site = '/tmp/scratch/boarding-review/real/site', S = '/tmp/scratch/boarding-review/real/shots'; mkdirSync(S, { recursive: true });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = createServer(async (q, r) => { try { const f = join(site, new URL(q.url, 'http://x').pathname.replace(/^\/$/, '/index.html')); r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream' }).end(await readFile(f)); } catch { r.writeHead(404).end(); } });
await new Promise((d) => server.listen(0, '127.0.0.1', d));
const t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4), ...a);
const browser = await launchGpuBrowser('vulkan'); const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); p.setDefaultTimeout(400000);
const seen = new Set(); p.on('pageerror', (e) => say('PAGEERROR', e.message, e.stack?.slice(0, 400))); p.on('console', (m) => { const t = m.text(); if (['error', 'warning'].includes(m.type()) && !seen.has(t.slice(0, 80))) { seen.add(t.slice(0, 80)); say('console', t.slice(0, 300)); } });
await p.addInitScript(() => { window.links = 0; const h = (P, n) => { if (!P?.prototype?.[n]) return; const f = P.prototype[n]; P.prototype[n] = function (...a) { window.links++; return f.apply(this, a); }; };
  h(window.WebGL2RenderingContext, 'linkProgram'); for (const n of ['createRenderPipeline','createRenderPipelineAsync','createComputePipeline','createComputePipelineAsync']) h(window.GPUDevice, n); });
await p.goto(`http://127.0.0.1:${server.address().port}/?governor=0&tier=${tier}&backend=${backend}`); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true'); say('ready');
const r = await p.evaluate(async (route) => { const g = window.stormRescue, game = g.game, pipe = game.pipeline; g.loop.stop(); const draw = pipe.render.bind(pipe); const out = [`title: ${window.links}`]; game.begin(); g.pilot(true); let frames = 0, last = window.links, t = 0, seen = new Set();
  while (g.state.panel !== 'results' && t < 900) { const busy = [...game.actors.boarding.people.values()].some((q) => q.doing === 'move' || q.doing === 'hang'); const near = game.story.active || busy, every = near ? 12 : 60;
    for (let i = 0; i < every; i++) { game.fixed(1 / 60); t += 1 / 60; } pipe.render = draw; game.render(Math.min(.2, every / 60), 1, innerWidth, innerHeight); frames++; if (frames % 200 === 0) console.warn(`frame ${frames} t ${t.toFixed(0)} ${g.state.stage} links ${window.links}`);
await new Promise((d) => requestAnimationFrame(d)); if (g.state.panel === 'choice') game.choose(route); if (busy) seen.add([...game.actors.boarding.people.values()].filter((q) => q.doing === 'move').map((q) => q.id).join('+'));
    if (window.links !== last) { out.push(`+${window.links - last} at ${t.toFixed(1)} s, ${g.state.stage}${busy ? ', boarding' : ''}`); last = window.links; } }
  out.push(`end: ${g.state.stage} ${g.state.panel} at ${t.toFixed(0)} s, moving groups drawn: ${seen.size}`); return out; }, route);
say(tier, backend, route); console.log(r.join('\n')); await browser.close(); server.close();
