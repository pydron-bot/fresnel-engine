// two.mjs <repo> <dist> <tag>: does a second benchmark start in the town got ready behind the game?
import { spawn } from 'node:child_process'; import path from 'node:path';
const [repo, dist, tag] = process.argv.slice(2); const { launchGpuBrowser } = await import(path.join(repo, 'scripts/headless-gpu.mjs'));
const port = 4700 + Math.floor(Math.random() * 200), sv = spawn('npx', ['vite', 'preview', '--port', port, '--strictPort', '--outDir', dist], { cwd: repo, stdio: 'ignore', detached: true });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
const b = await launchGpuBrowser('vulkan'), pg = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage(), t0 = Date.now();
const say = (s) => console.log(tag, ((Date.now() - t0) / 1000).toFixed(1), s);
pg.on('pageerror', (e) => say('pageerror ' + e.message.slice(0, 300)));
await pg.goto(`http://localhost:${port}/curbside-city/index.html?bench=idle&tier=phone&benchQuick`, { waitUntil: 'load', timeout: 120000 });
let last = '', first = null, again = 0, readyAt = 0, over = false;
while (Date.now() - t0 < 700000) {
  const s = await pg.evaluate(() => { const b = globalThis.__fresnel?.bench; const n = window.curbsidePage?.next; return b ? { x: `${b.index}/${b.total} ${b.scenario} ${b.phase}`, done: b.done, draws: b.report?.scenarios?.[0]?.draws?.max ?? null, next: n && { map: n.map, state: n.state, progress: n.progress } } : null; }).catch((e) => ({ x: 'x ' + e.message.slice(0, 80) }));
  if (s) {
    const k = s.x + (s.next?.map ?? '') + (s.next?.state ?? ''); if (k !== last) { last = k; say(JSON.stringify(s)); }
    if (first !== null && (!s.done || s.draws !== first)) { if (!over) say(`OVERWRITTEN ${s.x} draws ${s.draws}, was ${first}`); over = true; again++; }
    if (first === null && s.done) { first = s.draws; say(`first report, draws ${first}`); }
    if (first !== null) {
      await pg.evaluate(() => { const d = window.curbsideDemo, r = d.crossing.roads[0], at = 200; let k = 0; while (k + 2 < r.xs.length && r.ds[k + 1] < at) k++; d.teleport(r.xs[k], r.zs[k], 0); }).catch((e) => say('teleport ' + e.message.slice(0, 120)));
      if (s.next?.state === 'ready') readyAt ||= Date.now();
      if (over && again > 20) break;
      if (readyAt && Date.now() - readyAt > 90000) break;
    }
  }
  await new Promise((r) => setTimeout(r, 500));
}
say(`RESULT next ready ${readyAt ? 'yes' : 'no'}, first draws ${first}, second benchmark ${over ? 'YES' : 'no'}`);
await b.close(); try { process.kill(-sv.pid); } catch {}
process.exit(0);
