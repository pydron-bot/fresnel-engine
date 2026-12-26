const T = `storm-${process.argv[3]}-${process.argv[4]}`, short = process.argv[4] === 'high';
await page.addStyleTag({ content: 'body > :not(#game) { visibility: hidden !important }' });
await page.evaluate(() => {
  const { game: g, loop: l } = stormRescue, w = (window.W = {}), f = g.glare.lens, p = g.pipeline;
  const half = (h) => { const e = (h >> 10) & 31, m = h & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024); };
  w.lights = async () => { const a = await p.renderer.readRenderTargetPixelsAsync(f.strip, 0, 0, f.strip.width, 1); const seen = Array.from({ length: f.strip.width }, (_, s) => a instanceof Uint16Array ? half(a[s * 4]) : a[s * 4]); w.ids ??= new Map();
    return Array.from({ length: f.drawn }, (_, i) => f.quadAt(i)).filter((q) => q.shape === 0).map((q) => { const k = f.bySlot[q.slot]; if (!w.ids.has(k)) w.ids.set(k, w.ids.size); return { id: typeof k === 'string' ? k : 'o' + w.ids.get(k), x: +q.x.toFixed(3), y: +q.y.toFixed(3), h: +q.h.toFixed(3), r: +q.r.toFixed(3), seen: +seen[q.slot].toFixed(3) }; }); };
  const own = g.rig.update.bind(g.rig); g.rig.update = (...a) => { own(...a); if (w.cam) { w.cam(g.rig.camera); g.rig.camera.updateMatrixWorld(); } };
  w.run = async (n, fps, each) => { l.stop(); let t = (w.t ??= performance.now() + 1e6); l.lastMs = t; const tr = {}; for (let i = 0; i < n; i++) { t += 1000 / fps; w.t = t; each?.(i); l.step(t); for (const q of await w.lights()) (tr[q.id] ??= []).push([i, +(q.r * 1000).toFixed(0), q.seen, q.x, q.y]); } return tr; };
});
const say = (n, tr) => { for (const [id, a] of Object.entries(tr)) { let worst = [0]; for (let k = 1; k < a.length; k++) if (a[k][0] === a[k - 1][0] + 1) { const d = Math.abs(a[k][1] * a[k][2] - a[k - 1][1] * a[k - 1][2]); if (d > worst[0]) worst = [+d.toFixed(1), a[k - 1], a[k]]; } const top = Math.max(...a.map((q) => q[1] * q[2])); if (top > 8) console.log('STORM', T, n, id, 'frames', a.length, 'top', top.toFixed(0), 'worst step', JSON.stringify(worst), 'curve', a.filter((_, k) => k % 6 === 0).map((q) => Math.round(q[1] * q[2])).join(' ')); } };
const mood = (m) => page.evaluate((m) => { const g = stormRescue.game; W.cam = null; g.world.jump({ lightning: 0, ...m }); g.advance(0.05); for (let i = 0; i < 100; i++) g.world.present(0.1, g.rig.camera); }, m);
const N = short ? 60 : 180;
// The sun low over the sea, swell under the camera.
for (const [n, h, sea] of [['sun-calm', 16.6, 0.16], ['sun-swell', 16.6, 0.3], ['sun-set', 17.9, 0.16]]) {
  await mood({ hour: h, sea, rain: 0 });
  await page.evaluate(() => { const g = stormRescue.game, s = g.world.sky.sunDir; W.cam = (c) => c.lookAt(c.position.x + s.x * 50, c.position.y + Math.max(1, s.y * 30), c.position.z + s.z * 50); });
  say(n, await page.evaluate((N) => W.run(N, 60), N)); await shot(`${T}-${n}`);
}
// The lighthouse going round by itself, and the own searchlight from astern, abeam and ahead.
await mood({ hour: 19, sea: 0.4, rain: 0.1 });
await page.evaluate(() => { const g = stormRescue.game, top = g.world.lightAt; W.cam = (c) => { c.position.set(60, 4.5, 260); c.lookAt(top.x, top.y * 0.45, top.z); }; });
say('lighthouse', await page.evaluate((N) => W.run(N * 2, 30), N));
for (const [n, k, up] of [['astern', -9, 1.5], ['ahead', 9, 0]]) { await page.evaluate(([k, up]) => { const g = stormRescue.game, b = g.boat.searchlight; W.cam = (c) => { c.position.copy(b.at).addScaledVector(b.dir, k); c.position.y = Math.max(c.position.y + up, 2.4); c.position.x += b.dir.z; c.position.z -= b.dir.x; c.lookAt(b.at.x, b.at.y, b.at.z); }; }, [k, up]); say('searchlight ' + n, await page.evaluate((N) => W.run(N / 2, 60), N)); await shot(`${T}-searchlight-${n}`); }
// By day everything off: noon, looked at from the wheel.
await mood({ hour: 12, sea: 0.2, rain: 0 }); say('noon', await page.evaluate(() => W.run(30, 60))); await shot(`${T}-noon`);
return 'done';
