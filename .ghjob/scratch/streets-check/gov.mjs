import { say, start } from './h.mjs';
const s = await start(); let bad = 0;
const p = await s.open('map=city&tier=ultra&play=1&hour=22&rain=1&seed=5');
await p.evaluate(() => { const g = window.curbsideDemo; g.setCameraMode('chase'); g.setWeather('rain'); }); await p.frames(12);
// Hold the ladder at each step by hand, and see what the chain is fed and whether it traces: passes drawn, pipelines made.
await p.evaluate(() => { const pl = window.curbsideDemo.pipeline, u = pl.governor.update.bind(pl.governor); window.HOLD = 0; pl.governor.enabled = true; const G = pl.governor; const hold = () => { G._level = window.HOLD; (G._applyLevel ?? G.applyLevel ?? G._apply)?.call(G); }; G.update = (...a) => { const r = u(...a); return r; }; window.G = G; });
say('members', await p.evaluate(() => Object.getOwnPropertyNames(Object.getPrototypeOf(window.G)).join(' ')));
for (const [scale, name] of [[1, 'full'], [0, 'step 2'], [1, 'back']]) {
  const a = await p.count();
  await p.evaluate((k) => { const b = window.G.budget; Object.defineProperty(b, 'ssrScale', { get: () => k, set() {}, configurable: true }); }, scale);
  await p.frames(12);
  const b = await p.count(), st = await p.evaluate(() => ({ ssr: window.curbsideDemo.pipeline.ssrStrength, gov: window.G.enabled, scale: window.G.budget.ssrScale, draws: window.curbsideDemo.pipeline.stats.draws, calls: window.curbsideDemo.pipeline.renderer.info.render.calls ?? window.curbsideDemo.pipeline.renderer.info.render.drawCalls }));
  if (b.sync - a.sync || b.async - a.async) bad++;
  say(name, JSON.stringify({ sync: b.sync - a.sync, async: b.async - a.async, ...st }));
}
say('PROBLEMS', s.problems.length); await s.stop(); process.exit(bad || s.problems.length ? 1 : 0);
