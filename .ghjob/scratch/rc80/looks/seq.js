// Minutes of play at 60 and 30 pictures a second: does any glare jump?
const T = `${process.argv[2]}-${process.argv[3]}-${process.argv[4]}`, sum = {};
const short = process.argv[4] === 'high';
const note = (n, o) => { const by = {}; for (const j of o.jumps) by[j.cause] = (by[j.cause] ?? 0) + 1; console.log('SEQ', T, n, JSON.stringify(by), 'strongest', JSON.stringify(o.tops[0] ?? null)); for (const j of o.jumps.filter((j) => j.cause === 'strength' || j.cause === 'came' || j.cause === 'gone').slice(0, 8)) console.log('  JUMP', JSON.stringify(j)); };
const night = async (weather, hour, mode) => page.evaluate(async ([weather, hour, mode]) => { const d = curbsideDemo; W.cam = null; d.loop.start?.(); d.setWeather(weather); d.setTime(hour); d.setCameraMode(mode); d.setAutoDemo(true); await F(5); await W.run(60, { read: 999 }); }, [weather, hour, mode]);
for (const [w, h, mode, fps] of [['clear', 22, 'chase', 60], ['clear', 22, 'chase', 30], ['rain', 22, 'firstPerson', 60], ['clear', 18.3, 'firstPerson', 60], ['clear', 7, 'chase', 60]]) {
  await night(w, h, mode);
  for (let k = 0; k < (short ? 1 : 5); k++) { const o = await page.evaluate((fps) => W.run2(120, { fps }), fps); note(`${w} ${h} ${mode} ${fps}/s #${k}`, o); if (k % 3 === 0) await shot(`seq-${T}-${w}-${h}-${mode}-${fps}-${k}`); }
}
return 1;
