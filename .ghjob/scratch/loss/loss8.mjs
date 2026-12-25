// loss.mjs <repo dir> <dist> <bench|loss>: the phone bench on WebGPU, with every console line and page load; loss: the device goes in scenario N
import { spawn } from 'node:child_process'; import path from 'node:path';
const [repo, dist, mode, tag] = process.argv.slice(2); const { launchGpuBrowser } = await import(path.join(repo, 'scripts/headless-gpu.mjs'));
const port = 4700 + Math.floor(Math.random() * 200), sv = spawn('npx', ['vite', 'preview', '--port', port, '--strictPort', '--outDir', dist], { cwd: repo, stdio: 'ignore', detached: true });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
const b = await launchGpuBrowser('vulkan'), pg = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage(), t0 = Date.now();
const say = (s) => console.log(tag, ((Date.now() - t0) / 1000).toFixed(1), s);
pg.on('console', (m) => ['error', 'warning'].includes(m.type()) || /lost|recover|GPU/i.test(m.text()) ? say(`${m.type()}: ${m.text().slice(0, 400)}`) : 0); pg.on('pageerror', (e) => say('pageerror ' + e.message.slice(0, 300)));
let loads = 0; pg.on('framenavigated', (f) => { if (f === pg.mainFrame()) say(`LOAD ${++loads} ${f.url().slice(-90)}`); }); pg.on('crash', () => say('page crashed'));
await pg.goto(`http://localhost:${port}/curbside-city/index.html?bench=idle,combat,chase,fpview,hoodview,chaseview,fpboom,eventview&tier=phone&benchQuick`, { waitUntil: 'load', timeout: 120000 });
let done = false, killed = false, last = '';
while (!done && Date.now() - t0 < 900000) {
  const s = await pg.evaluate(() => { const f = globalThis.__fresnel, b = f?.bench, p = f?.pipeline ?? globalThis.curbsideDemo?.pipeline; return b ? { d: b.done, x: `${b.index}/${b.total} ${b.scenario} ${b.phase}`, i: b.index, ph: b.phase, draws: p?.stats?.drawCalls ?? p?.stats?.draws, failed: p?.failed, scene: document.body.dataset.scene, cam: p?.camera?.position?.toArray().map(Math.round), kids: p?.scene?.children.filter((c) => c.visible).length, layers: p?.camera?.layers?.mask, near: p?.camera?.near, far: p?.camera?.far, tris: p?.stats?.triangles, cover: !document.getElementById('cs-loader')?.classList.contains('done') } : null; }).catch(() => null);
  if (s && s.x !== last) { last = s.x; say(JSON.stringify(s)); }
  if (mode === 'loss' && !killed && s?.i === +(process.argv[6] ?? 3) && s.ph === 'measure') { killed = true; say('KILL ' + await pg.evaluate(() => { const p = globalThis.__fresnel?.pipeline ?? globalThis.curbsideDemo?.pipeline, d = p?.renderer?.backend?.device; d?.destroy(); return !!d; })); }
  done = !!s?.d; await new Promise((r) => setTimeout(r, 500));
}
const rep = await pg.evaluate(() => globalThis.__fresnel?.bench?.report ?? null).catch(() => null);
for (const s of rep?.scenarios ?? []) say(`${s.name} frames ${s.frames} draws ${Math.round(s.draws.avg)} peak ${s.draws.max} pipes ${s.afterWarmup.pipelines}`);
const zero = !rep || rep.scenarios.some((s) => !(s.draws.max > 5)); say(`RESULT loads ${loads} ${zero ? 'NOTHING DRAWN' : 'drawn'}`);
await b.close(); try { process.kill(-sv.pid); } catch {}
process.exit(zero ? 1 : 0);
