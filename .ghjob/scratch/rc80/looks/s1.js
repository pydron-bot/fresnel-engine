const r = {};
await page.evaluate(async () => { const d = curbsideDemo; d.setAutoDemo?.(false); d.setWeather('clear'); d.setTime(22); d.loop.timeScale = 1; await F(4); });
for (const [n, wx, fog] of [['clear', 'clear', 0], ['rain', 'rain', 0], ['mist', 'clear', 1]]) {
  r[n] = await page.evaluate(async ([wx, fog]) => { const d = curbsideDemo; d.loop.timeScale = 1; d.setWeather(wx); W.fog(fog); if (wx === 'rain') d.weather.wetness = 1; d.flares.strength = 1; const c = await W.facing(16, 2.4, 1.6); await F(12); d.loop.timeScale = 0.02; await F(6); return [c, await W.lights()]; }, [wx, fog]);
  await shot(`s1-${process.argv[3]}-${process.argv[4]}-${n}-on`);
  await page.evaluate(async () => { curbsideDemo.flares.strength = 0; await F(4); });
  await shot(`s1-${process.argv[3]}-${process.argv[4]}-${n}-off`);
}
return r;
