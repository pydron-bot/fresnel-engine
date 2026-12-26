// The low sun in chase, first person and overhead, driving toward it; and noon looked at.
const r = {}, T = `${process.argv[2]}-${process.argv[3]}-${process.argv[4]}`;
for (const [n, hour, mode] of [['low-first', 18.3, 'firstPerson'], ['low-chase', 18.3, 'chase'], ['low-over', 18.3, 'overhead'], ['noon-first', 12.5, 'firstPerson']]) {
  r[n] = await page.evaluate(async ([hour, mode]) => { const d = curbsideDemo; W.cam = null; d.loop.timeScale = 1; W.fog(0); d.setWeather('clear'); d.flares.strength = 1; d.setTime(hour); d.setCameraMode(mode); await F(3); const l = d.sky.skyState.lightDir; d.teleport(61.4, -66, Math.atan2(l[0], l[2])); d.camRig.snap(); await F(6);
    if (hour === 12.5) { const el = Math.asin(l[1]); d.setLook(d.camRig.yaw, 0.6); await F(2); }
    d.loop.timeScale = 0.02; await F(6); return { yaw: d.camRig.yaw, pitch: d.camRig.pitch, lights: await W.lights() }; }, [hour, mode]);
  await shot(`s2-${T}-${n}-on`);
  await page.evaluate(async () => { curbsideDemo.flares.strength = 0; await F(4); });
  await shot(`s2-${T}-${n}-off`);
}
return r;
