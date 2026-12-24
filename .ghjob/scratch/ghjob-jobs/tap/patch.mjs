import { readFileSync, writeFileSync } from 'node:fs';
const p = 'tools/editor/world-authoring-smoke.mjs'; let s = readFileSync(p, 'utf8');
const sub = (a, b) => { if (s.split(a).length !== 2) throw new Error('changed: ' + a); s = s.replace(a, b); };
sub("    await page.touchscreen.tap(p.x, p.y);\n", `    if (globalThis.watching) globalThis.seen = await page.evaluate((p) => {
      const name = (e) => e && e.tagName + '#' + e.id + '.' + String(e.className?.baseVal ?? e.className).slice(0, 40), c = document.querySelector('canvas'), r = c.getBoundingClientRect();
      window.__ev = []; const t0 = performance.now();
      for (const n of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'click']) window.addEventListener(n, (e) => window.__ev.push([Math.round(performance.now() - t0), n, name(e.target), e.pointerId, Math.round(e.clientX ?? -1), Math.round(e.clientY ?? -1)].join(' ')), { capture: true });
      return { p, under: document.elementsFromPoint(p.x, p.y).slice(0, 4).map(name), rect: [r.x, r.y, r.width, r.height].map(Math.round), buffer: [c.width, c.height], scroll: [scrollX, scrollY], view: visualViewport && [visualViewport.offsetTop, visualViewport.scale, visualViewport.height], moving: document.getAnimations().map((a) => name(a.effect?.target)).slice(0, 5), focus: name(document.activeElement) };
    }, p);
    await page.touchscreen.tap(p.x, p.y);
`);
sub("  await page.selectOption('#snap', '1');\n  await point(15.8, -2.2);\n", "  await page.selectOption('#snap', '1');\n  globalThis.watching = true;\n  await point(15.8, -2.2);\n  globalThis.watching = false;\n");
sub("  assert.equal(copies.length, 2);\n", `  { const ev = await page.evaluate(() => { const p = window.__world.project(15.8, window.__world.ground(15.8, -2.2), -2.2); return { ev: window.__ev, now: p, under: document.elementsFromPoint(p.x, p.y).slice(0, 2).map((e) => e.tagName + '#' + e.id), status: document.querySelector('#status')?.textContent }; });
    console.log(copies.length === 2 ? 'FINE' : 'LOST', JSON.stringify({ ...globalThis.seen, after: ev })); }
` + "  assert.equal(copies.length, 2);\n");
writeFileSync(p, s);
