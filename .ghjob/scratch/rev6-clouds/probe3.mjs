// node probe.mjs <base url> <case>
import { resolve } from 'node:path';
const { launchGpuBrowser } = await import(resolve('scripts/headless-gpu.mjs'));
const [,, base, what, extra = ''] = process.argv;
const b = await launchGpuBrowser('vulkan');
const t0 = Date.now(); const say = (...a) => console.log(`[${((Date.now()-t0)/1000).toFixed(0)}s]`, ...a);
const seen = new Map();
const ctx = await b.newContext({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(400000);
const note = (k, t) => { const s = t.slice(0, 700); const n = (seen.get(s) ?? 0) + 1; seen.set(s, n); if (n <= 2) say(k, s); };
page.on('pageerror', (e) => note('PAGE ERROR', e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') note(m.type(), m.text()); else if (/left:|let go|prewarm/.test(m.text())) say('info', m.text().slice(0, 250)); });
const tier = what === 'phone' ? 'phone' : what === 'ultra' ? 'ultra' : 'high';
const q = `map=city&play=1&tier=${tier}&hour=14&rain=0&view=chase&seed=7` + (what === 'webgl' ? '&backend=webgl' : '') + extra;
await page.goto(`${base}?${q}`, { timeout: 120000 });
const up = () => page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map && !window.curbsidePage.switching, null, { timeout: 1500000, polling: 1000 });
await up(); say('up');
const wait = (s) => page.waitForTimeout(s * 1000);
// the sky's middle, read from the canvas in the frame it is drawn
const look = async (name) => {
  const r = await page.evaluate(async () => {
    const g = window.curbsideDemo;
    const c = g.pipeline.renderer.domElement;
    const px = await new Promise((done) => { requestAnimationFrame(function f() { queueMicrotask(() => { const t = document.createElement('canvas'); t.width = 64; t.height = 36; const x = t.getContext('2d'); x.drawImage(c, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; const row = (y0, y1) => { let s = [0,0,0], n = 0, lo = 999, hi = 0; for (let y = y0; y < y1; y++) for (let i = 0; i < 64; i++) { const o = (y*64+i)*4; s[0]+=d[o]; s[1]+=d[o+1]; s[2]+=d[o+2]; const l=(d[o]+d[o+1]+d[o+2])/3; lo=Math.min(lo,l); hi=Math.max(hi,l); n++; } return s.map((v)=>Math.round(v/n)).join(',')+` lo ${Math.round(lo)} hi ${Math.round(hi)}`; }; done({ top: row(0, 6), bottom: row(24, 36) }); }); }); });
    const w = g.pipeline.perf.sinceWarm();
    const s = g.sky3d?.();
    return { px, warm: w, map: window.curbsidePage.map, tier: g.pipeline.tier, hour: g.sky.hour, clouds: s && { active: s.active, loaded: s.loaded, pics: s.completedPictures, compileMs: Math.round(s.compileMs), MB: s.memoryBytes / 1048576, cycle: s.lastCycleSeconds } };
  });
  say(name, JSON.stringify(r));
};
const act = async (name, fn, arg, s = 12) => { say('>', name); await page.evaluate(fn, arg); await wait(s); await look(name); };
await page.evaluate(() => { const g = window.curbsideDemo; g.setLook?.(g.car.yaw + Math.PI, -0.35); });
await wait(15); await look('noon');
if (what === 'play' || what === 'ultra' || what === 'phone' || what === 'webgl') {
  await act('rain', () => window.curbsideDemo.setWeather('rain'));
  await act('storm', () => window.curbsideDemo.setWeather('storm'), 0, 20);
  await act('night', () => { window.curbsideDemo.setWeather('clear'); window.curbsideDemo.setTime(23); });
  await act('overhead', () => window.curbsideDemo.setCameraMode('overhead'));
  await act('chase again', () => { window.curbsideDemo.setTime(18); window.curbsideDemo.setCameraMode('chase'); });
}
if (what === 'travel') {
  const state = () => page.evaluate(() => { const p = window.curbsidePage, g = window.curbsideDemo, s = g?.sky3d?.(); return JSON.stringify({ map: p.map, switching: p.switching, going: p.going, running: g?.loop?.isRunning, hidden: document.hidden, mode: g?.mode, clouds: s && { active: s.active, pics: s.completedPictures, map: s.lastMapping?.mapId } }); });
  for (const to of ['lowkey', 'northridge', 'city']) {
    say('>', to); await page.evaluate((m) => void window.curbsidePage.switchMap(m, 'switch'), to);
    let ok = false;
    for (let i = 0; i < 24 && !ok; i++) { await wait(10); const t = await state(); if (i % 3 === 0) say(t); const o = JSON.parse(t); ok = o.map === to && !o.switching && !!o.running && !o.going; }
    say(ok ? 'arrived' : 'NOT SETTLED after 240 s', await state());
    await look(`${to} from above`);
    await page.evaluate(() => { const g = window.curbsideDemo; g.setCameraMode('chase'); }); await wait(12); await look(`${to} behind the car`);
    await page.evaluate(() => { const g = window.curbsideDemo; g.setCameraMode('overhead'); }); await wait(4);
  }
}
if (what === 'level') {
  for (const t of ['phone', 'high', 'ultra']) { say('>', t); await page.evaluate((x) => window.curbsideDemo.applyTier(x), t); await up(); await wait(10); await look(`now ${t}`); }
  say('> device lost'); await page.evaluate(() => window.curbsideDemo.pipeline.renderer.backend.device.destroy());
  await wait(20); await up().catch(() => say('never came back')); await wait(10); await look('after the loss');
}
say('messages:'); for (const [k, n] of seen) console.log(`  x${n} ${k.split('\n')[0].slice(0, 300)}`);
await b.close();
