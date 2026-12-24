import { readFileSync, writeFileSync } from 'node:fs';
const p = 'tools/editor/world-authoring-smoke.mjs'; let s = readFileSync(p, 'utf8');
const a = "  assert.equal(copies.length, 2);\n"; if (s.split(a).length !== 2) throw new Error('changed');
s = s.replace(a, `  if (copies.length !== 2) {
    const look = () => page.evaluate(() => ({ mills: [...window.__world.doc.tiles.values()].flatMap((t) => t.nodes.filter((n) => n.model)).map((n) => n.position.map((v) => +v.toFixed(2)).join()), selected: document.querySelector('#selected')?.textContent, status: document.querySelector('#status')?.textContent, usage: document.querySelector('#usage')?.textContent, snap: document.querySelector('#snap')?.value, active: [...document.querySelectorAll('[data-tool].active,[aria-pressed=true]')].map((e) => e.id || e.dataset.tool), library: document.querySelector('#library')?.className }));
    console.log('LOST', JSON.stringify(await look())); await page.waitForTimeout(3000); console.log('LATER', JSON.stringify(await look()));
    await point(15.8, -2.2); console.log('TAPPED AGAIN', JSON.stringify(await look()));
  }
` + a); writeFileSync(p, s);
