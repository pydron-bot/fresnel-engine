// Is the click there once page.tap() has returned?
import { chromium } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/playwright/index.mjs';
const b = await chromium.launch(); const c = await b.newContext({ hasTouch: true, isMobile: true, viewport: { width: 800, height: 390 } });
const p = await c.newPage(); await p.setContent('<button id=s style="width:200px;height:80px">s</button><div id=d style="height:200px;touch-action:none"></div>');
await p.evaluate(() => { window.n = 0; s.onclick = () => n++; });
for (const load of [0, 15, 60]) {
  await p.evaluate((ms) => { window.load = ms; const f = () => { const t = performance.now(); while (performance.now() - t < window.load); requestAnimationFrame(f); }; if (!window.on) (window.on = 1), f(); }, load);
  let late = 0, lost = 0;
  for (let i = 0; i < 60; i++) { const a = await p.evaluate(() => n); await p.tap('#s'); if ((await p.evaluate(() => n)) === a) { late++; await p.waitForTimeout(300); if ((await p.evaluate(() => n)) === a) lost++; } }
  console.log(`load ${load} ms: click late ${late}, lost ${lost} of 60`);
}
await b.close();
