import { args, say, start } from './h.mjs';
const { from = 'phone', to = 'ultra', way = 'apply', map = 'city' } = args;
const s = await start();
try {
  const p = await s.open(`map=${map}&tier=${from}&play=1&hour=22&rain=1&seed=5`);
  await p.evaluate(() => window.curbsideDemo.setCameraMode('chase')); await p.frames(10);
  say('up', JSON.stringify(await p.count()));
  for (const t of to.split(',')) {
    const a = await p.count(), n = s.problems.length;
    await p.evaluate(async ([t, way]) => { window.GPUC.syncs.length = 0; const d = window.curbsideDemo; if (way === 'apply') await d.applyTier(t); else await d.pipeline.setQualityAsync(t); }, [t, way]);
    await p.frames(12);
    const b = await p.count();
    say(`${way} -> ${t}`, JSON.stringify({ sync: b.sync - a.sync, async: b.async - a.async, errors: s.problems.length - n, now: b }));
    for (const x of await p.evaluate(() => window.GPUC.syncs)) console.log('   sync', x.join(' | ').slice(0, 1500));
    const c = await p.count(); await p.frames(15); const e = await p.count();
    say('   then in play', JSON.stringify({ sync: e.sync - c.sync, async: e.async - c.async, ssr: await p.evaluate(() => ({ on: window.curbsideDemo.pipeline.settings.ssr, strength: window.curbsideDemo.pipeline.ssrStrength, wet: window.curbsideDemo.weather.wetness })) }));
  }
} catch (e) { say('STOPPED', e.stack); s.problems.push('stopped'); }
say('PROBLEMS', s.problems.length);
await s.stop(); process.exit(s.problems.length ? 1 : 0);
