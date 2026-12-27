// What is compiled in play when it starts to rain, dries, and turns night; and after coming from another town.
import { args, say, start, travel } from './h.mjs';
const { map = 'city', tier = 'ultra', then = '' } = args;
const s = await start();
let bad = 0;
async function turn(p, name) {
  const steps = [['day rain', 14, 'rain'], ['day drying', 14, 'clear'], ['night dry', 22, 'clear'], ['night rain', 22, 'rain'], ['night snow', 22, 'snow'], ['dusk rain', 19, 'rain'], ['storm', 12, 'storm'], ['dry', 12, 'clear']];
  for (const [label, hour, w] of steps) {
    const a = await p.count();
    await p.evaluate(([hour, w]) => { window.GPUC.syncs.length = 0; const d = window.curbsideDemo; d.setTime(hour); d.setWeather(w); d.setCameraMode('chase'); d.setLook(d.camRig.yaw + 0.8, 0.1); }, [hour, w]);
    await p.frames(8);
    const b = await p.count(), x = await p.evaluate(() => ({ l: window.GPUC.syncs, wet: +window.curbsideDemo.weather.wetness.toFixed(2), k: window.curbsideDemo.pipeline.ssrStrength, snow: window.curbsideDemo.weather.snowCover }));
    if (b.sync - a.sync || b.async - a.async) bad++;
    say(name, label, JSON.stringify({ wet: x.wet, ssr: x.k, snow: x.snow, sync: b.sync - a.sync, async: b.async - a.async, errors: s.problems.length, over: await p.evaluate(() => window.curbsideDemo.pipeline.settings.ssr) }));
    for (const l of x.l) console.log('   sync', l.join(' | ').slice(0, 900));
  }
}
try {
  let p = await s.open(`map=${map}&tier=${tier}&play=1&hour=12&rain=0&seed=5&fresneldev=1`);
  await p.frames(12); say('up', map, JSON.stringify(await p.count()));
  await turn(p, map);
  for (const to of then.split(',').filter(Boolean)) {
    await travel(p, to); await p.frames(12); say('there', to, JSON.stringify(await p.count()));
    if (!args.quick) await turn(p, to); else { await p.evaluate(() => { const d = window.curbsideDemo; d.setCameraMode('chase'); d.setTime(22); d.setWeather('rain'); }); let q = null; for (let i = 0; i < 12; i++) { await p.frames(40); const c = await p.count(); if (q && q.tex === c.tex && q.buf === c.buf) break; q = c; } say('settled', to, JSON.stringify(await p.count()), JSON.stringify(await p.evaluate(() => ({ ...window.curbsideDemo.pipeline.renderer.info.memory, heap: Math.round(performance.memory?.usedJSHeapSize / 1048576) })))); }
  }
} catch (e) { say('STOPPED', e.stack); s.problems.push('stopped'); }
say('PROBLEMS', s.problems.length, 'COMPILED IN PLAY', bad);
await s.stop(); process.exit(s.problems.length || bad ? 1 : 0);
