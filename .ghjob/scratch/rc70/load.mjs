// node load.mjs <old dist> <new dist> <backend> <tier> <rounds>: loads each in turn, says where the time went, how long the bar stood still, and what a night drive then compiles and draws.
import { serve } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/run.mjs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [,, oldD, newD, backend, tier, rounds] = process.argv; const all = { old: [], new: [] };
for (let r = 0; r < +rounds; r++) for (const which of r % 2 ? ['new', 'old'] : ['old', 'new']) {
  const srv = await serve(which === 'old' ? oldD : newD), browser = await launchGpuBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } }); page.setDefaultTimeout(400000);
    page.on('pageerror', (e) => console.log('PAGEERROR', which, e.message.slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error') console.log('ERROR', which, m.text().slice(0, 300)); });
    await page.addInitScript(() => { window.__bar = []; let last = ''; setInterval(() => { const t = document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') ?? document.body?.innerText.match(/\d+ \/ \d+/)?.[0]; if (t && t !== last) { last = t; window.__bar.push([Math.round(performance.now()), t]); } }, 50); });
    await page.goto(`${srv.url}curbside-city/index.html?play=1&view=chase&seed=17&tier=${tier}${backend === 'webgl' ? '&backend=webgl' : ''}`);
    await page.waitForFunction(() => window.curbsideBootTimings?.length);
    const b = await page.evaluate(() => window.curbsideBootTimings[0]), at = (n) => Math.round(b.steps.find((s) => s.step.trim() === n)?.ms ?? 0);
    const night = await page.evaluate(async () => {
      const g = window.curbsideDemo, p = g.pipeline, sync = () => p.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length, c0 = sync(), m0 = { ...p.renderer.info.memory };
      g.setTime(23); g.setAutoDemo?.(true); const s = [], t = performance.now();
      while (performance.now() - t < 25000) { await new Promise((ok) => requestAnimationFrame(ok)); s.push([p.stats.draws, p.stats.triangles]); }
      const md = (k) => s.map((x) => x[k]).sort((a, b) => a - b)[s.length >> 1];
      return { textures: m0.textures, texMB: Math.round((m0.texturesSize ?? 0) / 1048576), frames: s.length, draws: md(0), tris: md(1), compiled: sync() - c0, beam: g.headlights?.shadow?.on };
    });
    const bar = await page.evaluate(() => window.__bar); let still = 0; for (let i = 1; i < bar.length; i++) still = Math.max(still, bar[i][0] - bar[i - 1][0]);
    const x = { total: Math.round(b.total), sky: at('world: sky'), prewarm: at('prewarm'), build: at('prewarm: main-thread build'), wait: at('prewarm: compile wait'), pipelines: b.notes.pipelines, barStill: still, barSteps: bar.length, ...night };
    all[which].push(x); console.log(which, JSON.stringify(x));
  } finally { await browser.close(); srv.close?.(); }
}
const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
for (const k of Object.keys(all.old[0])) if (typeof all.old[0][k] === 'number') console.log(k.padEnd(10), String(mid(all.old.map((x) => x[k]))).padStart(9), '->', mid(all.new.map((x) => x[k])));
process.exit(0);
