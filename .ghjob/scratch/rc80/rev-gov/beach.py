import re,sys
s=open('scripts/curbside-beach.mjs').read()
s=s.replace("await page.addInitScript(takeOver);","await page.addInitScript(takeOver);\n  if (args.gov) await page.addInitScript(() => localStorage.setItem('curbside.quality', JSON.stringify({ choice: 'high' })));",1)
a="await window.__beach.hold(); window.curbsideDemo.setCameraMode(view); }, view);"
assert a in s
s=s.replace(a,a+"""
  if (args.gov) console.log('governor', JSON.stringify(await page.evaluate((mode) => { const p = window.curbsideDemo.pipeline, g = p.governor; g.enabled = true; const go = (l) => l !== g.level && g.applyLevel(l, true, 'degrade'); let n = 0;
    window.__events = [];
    if (mode === 'free') { const f = g.sample.bind(g); g.sample = (x) => { const c = f(x); if (c) window.__events.push([Math.round(performance.now()), g.level]); return c; }; }
    else if (mode === 'swing') { g.sample = () => { if (++n % 120 === 0) { go(g.level === 5 ? 2 : 5); return true; } return false; }; }
    else { g.sample = () => false; go(Number(mode)); }
    return { tier: p.tier, level: g.level, enabled: g.enabled, pr: p.renderer.getPixelRatio() }; }, args.gov)));""",1)
a="    const after = await metrics();"
assert a in s
s=s.replace(a,a+"\n    if (args.gov) console.log('at the end', JSON.stringify(await page.evaluate(() => ({ events: window.__events, stats: window.curbsideDemo.pipeline.governor.stats }))));",1)
s=s.replace("const params = new URLSearchParams({ map: args.map ?? 'city', play: '1', tier,","const params = new URLSearchParams({ map: args.map ?? 'city', play: '1', ...(args.gov ? {} : { tier }),",1)
s=s.replace("isMobile: true, hasTouch: true,","...(args.gov ? {} : { isMobile: true, hasTouch: true }),",1)
open('scripts/rev-beach.mjs','w').write(s)
