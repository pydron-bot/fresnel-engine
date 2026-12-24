import { readFileSync, writeFileSync } from 'node:fs';
const p = 'scripts/external-game.mjs'; let s = readFileSync(p, 'utf8'); const a = "  await page.click(`#choose-${call}`);\n  s = await sail(page, 'results');";
if (s.split(a).length !== 2) throw new Error('changed');
s = s.replace(a, `  { const t0 = Date.now(); let shown = null; for (let i = 0; i < 120 && shown === null; i++) {
      const v = await page.evaluate((c) => { const b = document.getElementById('choose-' + c), r = b.getBoundingClientRect(); return { seen: r.width > 0 && getComputedStyle(b).visibility === 'visible', mode: window.stormRescue.state.mode, stage: window.stormRescue.state.stage, panels: [...document.querySelectorAll('[data-panel]')].map((e) => e.dataset.panel + ':' + e.className).join(' ') }; }, call);
      if (v.seen) shown = Date.now() - t0; else if (i % 10 === 0) console.log('CHOICE not shown after', Date.now() - t0, 'ms', JSON.stringify(v)); await page.waitForTimeout(500); }
    console.log('CHOICE', backend, shown === null ? 'NEVER SHOWN' : 'shown after ' + shown + ' ms'); }
` + a); writeFileSync(p, s);
