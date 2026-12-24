import { readFileSync, writeFileSync } from 'node:fs';
const p = 'scripts/external-game.mjs'; let s = readFileSync(p, 'utf8');
const sub = (a, b) => { if (s.split(a).length !== 2) throw new Error('script changed: ' + a); s = s.replace(a, b); };
sub("  await sail(page, 'teeth');\n  await page.waitForTimeout(1500);\n", `  const peak = {};
  const voyage = async (until) => {
    for (let i = 0; i < 260; i++) {
      const s = await page.evaluate(async () => {
        const play = window.stormRescue; play.pilot(true); play.advance(3); play.pilot(false);
        let draws = 0, triangles = 0;
        for (let f = 0; f < 3; f++) { await new Promise((r) => requestAnimationFrame(r)); draws = Math.max(draws, play.state.draws); triangles = Math.max(triangles, play.state.triangles); }
        return { ...play.state, draws, triangles };
      });
      const m = (peak[s.stage] ??= { seen: 0, draws: 0, triangles: 0, at: 0 }); m.seen++; m.draws = Math.max(m.draws, s.draws);
      if (s.triangles > m.triangles) { m.triangles = s.triangles; m.at = Math.round(s.elapsed); m.x = Math.round(s.x); m.z = Math.round(s.z); }
      if (s.stage === until || s.mode === until) return s;
    }
    throw new Error('never got to ' + until);
  };
  await voyage('choice'); await page.click('#choose-' + call); await voyage('results');
  for (const k in peak) console.log('PEAK', backend, call, k, JSON.stringify(peak[k]), peak[k].draws > 165 || peak[k].triangles > 310000 ? 'OVER' : 'ok');
  await context.close(); return;
`);
writeFileSync(p, s);
{ let t = readFileSync(p, 'utf8'); const [w, h] = process.argv[2].split('x').map(Number); const a = "async function wholeGame(browser, url, backend, call, ending) {\n  const context = await browser.newContext({ viewport: { width: 640, height: 360 } });";
  if (t.split(a).length !== 2) throw new Error('viewport line changed'); t = t.replace(a, a.replace('width: 640, height: 360', `width: ${w}, height: ${h}`)); writeFileSync(p, t); }
