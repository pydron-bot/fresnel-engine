// Over the Skyway toward the low sun, its cables and lamp posts across the sun: how the glare goes up and down.
const T = `${process.argv[3]}-${process.argv[4]}`;
for (const [mode, speed] of [['firstPerson', 25], ['chase', 25]]) {
  const o = await page.evaluate(async ([mode, speed]) => {
    const d = curbsideDemo, l = d.loop; l.start?.(); d.setWeather('clear'); d.setTime(18.6); d.setCameraMode(mode); await F(4); d.teleport(-276.8 + 20, -561.5, -1.5885); d.camRig.snap(); await F(20);
    for (const a of d.traffic.agents) if (Math.hypot(a.x + 276, a.z + 561) < 400) { a.x += 3000; if (a.sim) a.sim.x += 3000; }
    // Held on its lane at an even speed.
    const x0 = d.car.position.x, z0 = d.car.position.z; let i = 0; const p = d.playerPhys; const out = [], pics = [];
    const cv = d.pipeline.renderer.domElement; l.stop(); let t = (W.t ??= performance.now() + 1e6); l.lastMs = t; l.timeScale = 0.0001;
    const eye = mode === 'firstPerson' ? 1.25 : 2.9;
    W.cam = () => { const s = i * speed / 60, x = -262 + Math.sin(-1.5885) * s, z = -561.5 + Math.cos(-1.5885) * s; return [x, eye, z, x + Math.sin(-1.5885) * 30, eye + 1.5, z + Math.cos(-1.5885) * 30]; };
    // (The glare's own clock runs on: it fades by the picture's time, which the held game no longer gives it.)
    const lens = d.flares.lens, up = lens.update.bind(lens); lens.update = (dt, c) => up(1 / 60, c);
    for (i = 0; i < 180; i++) { t += 1000 / 60; W.t = t; l.step(t); if (i >= 60 && i < 84 && i % 3 === 0) { const g = document.createElement('canvas'); g.width = cv.width; g.height = cv.height; g.getContext('2d').drawImage(cv, 0, 0); pics.push(g.toDataURL('image/jpeg', 0.85)); } const q = (await W.lights()).find((q) => q.id === 'sky'); out.push(q ? [Math.round(q.r * 1000), q.seen, q.x, q.y] : null); }
    l.timeScale = 1; W.cam = null; lens.update = up; l.start(); return { out, pics };
  }, [mode, speed]);
  const { writeFileSync } = await import('node:fs'); o.pics.forEach((u, k) => writeFileSync(`/tmp/scratch/rc80/looks/pics/sky-${T}-${mode}-${k}.jpg`, Buffer.from(u.split(',')[1], 'base64')));
  console.log('SKY', T, mode, 'seen', o.out.map((q) => (q ? q[1].toFixed(2) : '-')).join(' ')); console.log('SKY at', JSON.stringify(o.out[0]), JSON.stringify(o.out[179]));
}
return 1;
