s=open('tools/editor/touch-smoke.mjs').read()
a="  await saved();\n\n  step('worlds: a damaged model"
assert s.count(a)==1
s=s.replace(a,"""  await page.evaluate(() => { window.__n = 0; document.getElementById('save').addEventListener('click', () => window.__n++); });
  let late = 0, lost = 0, dirty = 0, unsaved = 0; const N = 150;
  for (let i = 0; i < N; i++) {
    await hand.drag(...(i % 2 ? [from, target] : [target, from]));
    if (i % 3 === 2) await page.waitForTimeout(1450);
    const n = await page.evaluate(() => window.__n);
    await page.tap('#save');
    const seen = await page.evaluate(() => window.__n) > n;
    await page.evaluate(() => window.__world.saving());
    if ((await page.evaluate(() => window.__world.doc.dirtyKeys())).length) dirty++;
    if (!seen) {
      late++;
      await page.waitForTimeout(400);
      if ((await page.evaluate(() => window.__n)) === n) lost++;
    }
    await page.evaluate(() => window.__world.saving());
    if ((await page.evaluate(() => window.__world.doc.dirtyKeys())).length) unsaved++;
  }
  console.log(`PROBE of ${N}: click late ${late}, of these never ${lost}; dirty at once ${dirty}, dirty in the end ${unsaved}`);
  process.exit(0);

  step('worlds: a damaged model""")
import re
s=re.sub(r"await sceneStudio\(","0 && await sceneStudio(",s)
open('tools/editor/zz-probe.mjs','w').write(s)
