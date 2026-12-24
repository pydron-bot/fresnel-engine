// Take every visible thing out of a Curbside street in turn: does the picture comparison notice?
const W = '/home/runner/work/fresnel-engine/fresnel-engine/';
const { launchGpuBrowser } = await import(W + 'scripts/headless-gpu.mjs');
const { compare, LIMITS } = await import(W + 'scripts/visual/compare.mjs');
const { approvedPath, open, serve, shoot, studio, WIDTH } = await import(W + 'scripts/visual/run.mjs');
const { PAGES } = await import(W + 'scripts/visual/scenes.mjs');
const still = await import(W + 'scripts/visual/still.mjs');
const [map, backend, minutes = '9'] = process.argv.slice(2);
const step = still.step, grab = still.grab ?? (await import(W + 'scripts/visual/run.mjs')).grab;
const scene = PAGES.find((p) => p.name === 'curbside-' + map);
const server = await serve(); const browser = await launchGpuBrowser('vulkan'); const t0 = Date.now();
const px = (r) => Math.round(r.area * WIDTH * r.difference.height);
try {
  const pictures = await studio(browser);
  const { page } = await open(browser, server.url, scene, backend);
  for (const shot of scene.shots) {
    const id = `${scene.name}-${shot.name}-${backend}`, approved = await pictures.read(approvedPath(id));
    const control = await shoot(page, shot, backend);
    const c = compare(approved, control, scene.limits);
    console.log(`${id} unbroken: ${c.same ? 'matches' : 'DIFFERS'} area ${(100 * c.area).toFixed(2)}% block ${(100 * c.block).toFixed(1)}%`);
    await step(page, 4, 0);
    const noise = compare(control, await grab(page, WIDTH));
    console.log(`  the same moment again: ${px(noise)} px, block ${(100 * noise.block).toFixed(1)}%`);
    const list = await page.evaluate(() => {
      const { scene, camera } = window.curbsideDemo; const V = camera.position.constructor; const out = []; window.__list = [];
      const seen = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
      const box = (o, m) => {
        const g = o.geometry; if (!g?.attributes?.position) return null; if (!g.boundingBox) g.computeBoundingBox();
        const b = g.boundingBox; let x0 = 9, x1 = -9, y0 = 9, y1 = -9, front = 0;
        for (let i = 0; i < 8; i++) { const v = new V(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m); const d = v.clone().applyMatrix4(camera.matrixWorldInverse).z; if (d < -0.1) front++; v.project(camera); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
        if (!front) return null; if (front === 8 && (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1)) return null;
        return { size: front < 8 ? 4 : (Math.min(1, x1) - Math.max(-1, x0)) * (Math.min(1, y1) - Math.max(-1, y0)), front };
      };
      scene.traverse((o) => {
        if (!o.isMesh || !seen(o) || !o.layers.test(camera.layers)) return;
        let name = o.name; for (let p = o.parent; !name && p; p = p.parent) name = p.name && p.name + '/…';
        name = (name || o.type) + ' ' + (o.material?.name || o.material?.type || (Array.isArray(o.material) ? 'materials' : ''));
        if (o.isInstancedMesh) {
          const M = o.matrixWorld.constructor; const around = [];
          for (let i = 0; i < o.count; i++) { const m = new M(); o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); const b = box(o, m); if (b && b.size > 0.0008) around.push([b.size, i]); }
          if (o.count) window.__list.push({ o }), out.push({ name: name + ' ×' + o.count, size: 5 });
          around.sort((a, b) => b[0] - a[0]);
          for (const [size, i] of around.slice(0, 3)) window.__list.push({ o, i }), out.push({ name: name + ' #' + i, size, one: true });
          return;
        }
        const b = box(o, o.matrixWorld); if (b && b.size > 0.0008) window.__list.push({ o }), out.push({ name, size: b.size });
      });
      return out;
    });
    const results = []; let left = 0;
    const until = t0 + Number(minutes) * 60000 * (shot === scene.shots[0] ? 0.55 : 1);
    // Evenly over the list, so a cut-off leaves a fair sample.
    const order = list.map((_, i) => i).sort((a, b) => ((a * 7919) % 1009) - ((b * 7919) % 1009));
    for (const i of order) {
      if (Date.now() > until) { left++; continue; }
      const how = (on) => page.evaluate(([i, on]) => {
        const e = window.__list[i];
        if (e.i === undefined) { if (on) { e.was = e.o.layers.mask; e.o.layers.mask = 0; } else e.o.layers.mask = e.was; return; }
        const a = e.o.instanceMatrix, at = e.i * 16; if (on) { e.was = a.array.slice(at, at + 16); a.array.fill(0, at, at + 16); } else a.array.set(e.was, at); a.needsUpdate = true;
      }, [i, on]);
      await how(true); await step(page, 3, 0);
      const now = await grab(page, WIDTH); await how(false);
      const gone = compare(control, now), seen = compare(approved, now, scene.limits);
      results.push({ name: list[i].name, px: px(gone), block: gone.block, area: seen.area, worst: seen.block, noticed: !seen.same });
    }
    await step(page, 4, 0);
    const back = compare(control, await grab(page, WIDTH));
    console.log(`  ${list.length} things in view, ${results.length} taken out, ${left} not reached; everything put back: ${px(back)} px off, block ${(100 * back.block).toFixed(1)}%`);
    const floor = Math.max(px(noise), px(back)) + 10;
    for (const [lo, hi] of [[floor, 50], [50, 150], [150, 400], [400, 1500], [1500, 1e9]]) {
      const some = results.filter((r) => r.px >= Math.max(lo, floor) && r.px < hi); if (some.length) console.log(`  SIZE ${lo}-${hi > 1e8 ? '' : hi} px: ${some.filter((r) => r.noticed).length} of ${some.length} noticed`);
    }
    for (const r of results.filter((r) => !r.noticed && r.px >= floor).sort((a, b) => b.px - a.px).slice(0, 14)) console.log(`  MISSED ${r.px} px, own block ${(100 * r.block).toFixed(0)}%, seen area ${(100 * r.area).toFixed(2)}% block ${(100 * r.worst).toFixed(0)}%: ${r.name}`);
    for (const r of results.filter((r) => r.noticed).sort((a, b) => a.px - b.px).slice(0, 4)) console.log(`  smallest noticed: ${r.px} px: ${r.name}`);
  }
  console.log('limits', JSON.stringify({ ...LIMITS, ...scene.limits }), `${Math.round((Date.now() - t0) / 1000)} s`);
} finally { await browser.close(); await server.close(); }
