return await page.evaluate(() => {
  const w = W, d = curbsideDemo, fl = d.flares, car = fl.car.bind(fl); w.cars = new Map();
  fl.car = (c) => { const eye = d.camera.position, a = c.key.sim ?? c.key; car(c); const k = fl.lamps.get(c.key); if (k) for (const [n, o] of k.entries()) if (w.ids?.has(o)) { const ex = eye.x - c.x, ez = eye.z - c.z, f = Math.hypot(ex, ez) || 1; w.cars.set('o' + w.ids.get(o), { which: n, on: +c.on.toFixed(3), mask: c.mask, x: +c.x.toFixed(2), z: +c.z.toFixed(2), h: +Math.atan2(c.sin, c.cos).toFixed(3), cos: +((ex * c.sin + ez * c.cos) / f).toFixed(3), far: +f.toFixed(1), type: a.archetype ?? c.key.archetype, parked: c.key.parked }); } };
  const run = w.run; 
  w.run2 = async (n, o = {}) => { const hist = []; const each = o.each; const r = await run(n, { ...o, each: (i) => { each?.(i); hist[i] = null; if (i > 0) hist[i - 1] = Object.fromEntries(w.cars); w.cars.clear(); } }); hist[n - 1] = Object.fromEntries(w.cars);
    for (const j of r.jumps) { j.was = hist[j.i - 1]?.[j.id]; j.now = hist[j.i]?.[j.id]; const sr = j.a && j.b ? j.b[3] / j.a[3] : 0; j.cause = !j.b ? 'gone' : !j.a ? 'came' : Math.max(Math.abs(j.b[0]), Math.abs(j.b[1]), Math.abs(j.a[0]), Math.abs(j.a[1])) > 0.93 ? 'edge' : Math.abs(j.b[2] - j.a[2]) > 0.25 ? 'hidden' : 'strength'; }
    return r; };
  return 1;
});
