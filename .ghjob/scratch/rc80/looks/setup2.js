return await page.evaluate(() => {
  const w = W, d = curbsideDemo, l = d.loop;
  /** n frames of 1/fps s; each: every light, its strength times what the strip says is seen. */
  w.run = async (n, { fps = 60, read = 1, each = null } = {}) => {
    l.stop(); let t = (w.t ??= performance.now() + 1e6); const last = new Map(), jumps = [], tops = [], track = [];
    l.lastMs = t;
    for (let i = 0; i < n; i++) {
      t += 1000 / fps; w.t = t; if (each) each(i); l.step(t);
      if (i % read === 0) {
        const L = await w.lights(); const now = new Map();
        let sum = 0; for (const q of L) { const v = q.r * q.seen * q.h * q.h; now.set(q.id, { v, ...q }); sum += v; }
        track.push(+(sum * 1000).toFixed(2));
        for (const [id, a] of last) { const b = now.get(id); const dv = (b?.v ?? 0) - a.v; if (Math.abs(dv) > 0.0022 && Math.abs(dv) > 0.4 * Math.max(a.v, b?.v ?? 0)) jumps.push({ i, id, from: +(a.v * 1000).toFixed(2), to: +((b?.v ?? 0) * 1000).toFixed(2), a: [a.x, a.y, a.seen, a.r], b: b && [b.x, b.y, b.seen, b.r] }); }
        for (const [id, b] of now) if (!last.has(id) && i > 0 && b.v > 0.0022) jumps.push({ i, id, from: 0, to: +(b.v * 1000).toFixed(2), b: [b.x, b.y, b.seen, b.r] });
        last.clear(); for (const [k, v] of now) last.set(k, v);
        const top = [...now.values()].sort((a, b) => b.v - a.v)[0]; if (top) tops.push([i, top.id, +(top.v * 1000).toFixed(1), top.x, top.y, top.seen]);
      }
      if (i % 10 === 0) await new Promise((r) => setTimeout(r));
    }
    return { jumps, track, tops: tops.sort((a, b) => b[2] - a[2]).slice(0, 5) };
  };
  return 1;
});
