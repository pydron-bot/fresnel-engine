import { open, opt } from './lib.mjs';
const t = await open(opt('dist', 'dist-tether'), process.argv.includes('--desk') ? { viewport: { width: 844, height: 390 } } : { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const { page } = t;
await page.goto(`${t.url}index.html?seed=7&map=${opt('map', 'yard')}&tier=phone&backend=webgl`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
await page.evaluate(() => document.getElementById('deploy').click());
await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 20);
for (const wait of [0, 1500, 5000]) {
  await page.waitForTimeout(wait);
  const r = await page.evaluate(() => {
    const t = window.__tether, r = t.renderer, w = t.match.world, cam = r.camera, me = w.players[t.match.human];
    cam.updateMatrixWorld(); const eye = cam.getWorldPosition(cam.position.clone());
    const near = [];
    r.scene.updateMatrixWorld();
    const each = (o) => { if (!o.visible) return; if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), c = eye;
      const d = Math.hypot(Math.max(b.min.x - c.x, 0, c.x - b.max.x), Math.max(b.min.y - c.y, 0, c.y - b.max.y), Math.max(b.min.z - c.z, 0, c.z - b.max.z));
      const size = b.max.clone().sub(b.min); if (d < 2.5 && size.length() < 8) { let p = o, path = []; while (p && p !== r.scene) { path.unshift(p.name || p.type); p = p.parent; } near.push(`${d.toFixed(2)} ${path.join('/')} [${[].concat(o.material).map((m) => m.name).join('|')}] ${size.toArray().map((v) => v.toFixed(2))}`); } }
      for (const c of o.children) each(c); };
    each(r.scene); near.sort();
    return { tick: w.tick, me: [me.pos.x, me.pos.y, me.pos.z, me.yaw].map((v) => +v.toFixed(2)), mates: w.players.filter((p) => p !== me && p.alive).map((p) => ({ id: p.id, team: p.team, d: +Math.hypot(p.pos.x - me.pos.x, p.pos.z - me.pos.z).toFixed(2), dx: +(p.pos.x - me.pos.x).toFixed(1), dz: +(p.pos.z - me.pos.z).toFixed(1) })).filter((p) => p.d < 4), near: near.slice(0, 24) };
  });
  console.log(JSON.stringify(r, null, 1));
}
await t.end();
