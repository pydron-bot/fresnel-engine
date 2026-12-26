s=open('scripts/travel-probe.mjs').read()
arm = r'''
/** Runs in the page: who uploads the next place's pictures, and what is built while a render object is let go. */
function armReview() {
  const d = window.curbsideDemo, r = d.pipeline.renderer, perf = d.pipeline.perf;
  if (r.__rv) return;
  r.__rv = true;
  const played = r._objects;
  const rv = (window.__rv = { ups: [], late: [], round: 0 });
  const init = r.initTexture;
  r.initTexture = function (t) {
    const im = t.image ?? {};
    const was = perf.totals.textures;
    init.call(this, t);
    rv.ups.push({ t: new WeakRef(t), round: rv.round, inPlayed: r._objects === played, countedAsPlay: perf.totals.textures - was, bytes: (im.width ?? 0) * (im.height ?? 0) * 4 });
  };
  const b = r._bindings, del = b.deleteForRender;
  b.deleteForRender = function (ro) {
    const had = r._nodes.get(ro).nodeBuilderState !== undefined;
    const t0 = performance.now();
    const x = del.call(this, ro);
    if (!had) rv.late.push({ round: rv.round, ms: Math.round(performance.now() - t0), what: ro.material?.name || ro.object?.name || ro.material?.type });
    return x;
  };
}
const reviewNow = () => {
  const r = window.curbsideDemo.pipeline.renderer, rv = window.__rv;
  const mine = rv.ups.filter((u) => u.round === rv.round);
  const there = mine.filter((u) => { const t = u.t.deref(); return t && r._textures.has(t); });
  const sum = (l) => +(l.reduce((n, u) => n + u.bytes, 0) / 1048576).toFixed(1);
  const m = r.info.memory;
  return { round: rv.round, initTexture: mine.length, mb: sum(mine), inThePlayedWorld: mine.filter((u) => u.inPlayed).length, countedAsPlay: mine.reduce((n, u) => n + u.countedAsPlay, 0),
    stillOnTheGpu: there.length, stillMB: sum(there), textures: m.textures, texturesMB: +((m.texturesSize ?? 0) / 1048576).toFixed(1), totalMB: +((m.total ?? 0) / 1048576).toFixed(1),
    builtWhileLetGo: rv.late.filter((l) => l.round === rv.round) };
};
'''
a="const browser = await launchGpuBrowser("
assert a in s
s=s.replace(a, arm+a,1)
# own turnback
i=s.index("        for (const far of args.turnback ?"); j=s.index("        if (!(await page.evaluate(driveTo, { to, from: Number(args.from ?? 330)")
s=s[:i]+r'''        if (args.review) {
          await page.evaluate(armReview);
          console.log('REVIEW before', JSON.stringify(await page.evaluate(reviewNow)));
          for (const far of args.review.split(',')) {
            await page.evaluate(() => void window.__rv.round++);
            await page.evaluate(driveTo, { to, from: 200, mend: true });
            await page.waitForFunction(([m, p]) => { const n = window.curbsidePage.next; if (n?.map !== m) return false; return p === 'pics' ? window.__rv.ups.filter((u) => u.round === window.__rv.round).length >= 12 : n.progress >= Number(p); }, [to, far], { timeout: TIMEOUT, polling: 20 });
            const at = await page.evaluate(() => { const p = window.curbsidePage.next.progress; window.__travel.drive = null; window.curbsideDemo.teleport(0, 0); window.curbsidePage.letGo(); return p; });
            say(`${leg}: turned back at ${far} (${at.toFixed(3)})`);
            await sleep(12000);
            console.log('REVIEW let go', JSON.stringify(await page.evaluate(reviewNow)));
            await cdp.send('HeapProfiler.collectGarbage'); await sleep(1500);
            console.log('REVIEW after collecting', JSON.stringify(await page.evaluate(reviewNow)));
          }
          if (args.only) throw new Error('that was all');
        }
        if (args.losemid) {
          await page.evaluate(driveTo, { to, from: 200, mend: true });
          await page.waitForFunction(([m, p]) => window.curbsidePage.next?.map === m && window.curbsidePage.next.progress >= p, [to, Number(args.losemid)], { timeout: TIMEOUT, polling: 20 });
          await page.evaluate(() => { window.__travel.drive = null; const p = window.curbsideDemo.playerPhys; p.vx = p.vz = 0; });
          await page.evaluate(`window.__before = true; (${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
          await page.waitForFunction(() => !window.__before && window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: TIMEOUT, polling: 250 });
          await sleep(3000);
          console.log('LOST on the way, back:', JSON.stringify(await state(page)).slice(0, 400));
        }
'''+s[j:]
c="      await snap(`${from}-${to}-over`);\n"
assert c in s
s=s.replace(c,c+r'''      if (args.loseover) {
        await page.evaluate(`window.__before = true; (${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
        await page.waitForFunction(() => !window.__before && window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: TIMEOUT, polling: 250 });
        await sleep(5000);
        console.log('LOST just after arriving, back:', JSON.stringify(await state(page)).slice(0, 400));
        throw new Error('that was all');
      }
''')
open('scripts/review-probe.mjs','w').write(s)
