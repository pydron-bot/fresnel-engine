await page.addStyleTag({ content: '.nohud body > :not(canvas):not(#game-root) {}' });
return await page.evaluate(() => {
  const d = window.curbsideDemo, w = (window.W = { cam: null });
  const own = d.camRig.update.bind(d.camRig), lift = (x, z) => d.lift?.at(x, z) ?? 0, carry = d.lift?.carry.bind(d.lift);
  w.lift = lift;
  const place = (camera) => { if (!w.cam) return false; const [ex, ey, ez, tx, ty, tz] = w.cam(); camera.position.set(ex, lift(ex, ez) + ey, ez); camera.lookAt(tx, lift(tx, tz) + ty, tz); camera.updateMatrixWorld(); return true; };
  d.camRig.update = (...a) => { own(...a); place(d.camera); };
  if (carry) d.lift.carry = (camera, up) => { if (!place(camera)) carry(camera, up); };
  const half = (h) => { const e = (h >> 10) & 31, m = h & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024); };
  w.lights = async () => {
    const f = d.flares.lens, a = await d.pipeline.renderer.readRenderTargetPixelsAsync(f.strip, 0, 0, f.strip.width, 1);
    const seen = Array.from({ length: f.strip.width }, (_, s) => +(a instanceof Uint16Array ? half(a[s * 4]) : a[s * 4]).toFixed(3));
    w.ids ??= new Map();
    return Array.from({ length: f.drawn }, (_, i) => f.quadAt(i)).filter((q) => q.shape === 0).map((q) => { const key = f.bySlot[q.slot]; if (!w.ids.has(key)) w.ids.set(key, w.ids.size); return { id: typeof key === 'object' ? 'o' + w.ids.get(key) : String(key), slot: q.slot, x: +q.x.toFixed(3), y: +q.y.toFixed(3), h: +q.h.toFixed(3), r: +q.r.toFixed(3), seen: seen[q.slot] }; });
  };
  w.frame = async () => { await new Promise(requestAnimationFrame); };
  const L = d.sky.skyState;
  return { car: d.car.position.toArray(), heading: d.car.heading, light: L.lightDir, keys: Object.keys(d.camRig).slice(0, 40), far: d.camera.far, near: d.camera.near, fov: d.camera.fov, rev: d.pipeline.renderer.reversedDepthBuffer };
});
