npx vite build --config tools/editor/vite.config.ts >/dev/null 2>&1
cat > tools/editor/max.mjs <<'X'
import { preview } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
const server = await preview({ configFile: 'tools/editor/vite.config.ts', preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 393 }, hasTouch: true });
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto(server.resolvedUrls.local[0] + 'world.html?webgl&probe&world=blank');
  const ready = () => page.waitForFunction(() => window.__roads?.view.metrics.ready && __roads.view.metrics.draws > 0, null, { timeout: 180000 });
  await ready();
  for (const kinds of [['keys', 'shop'], ['brick'], ['cottage'], ['factory', 'warehouse']]) {
    console.log(kinds.join(), await page.evaluate((kinds) => {
      const { project, view } = __roads; const t = performance.now();
      const style = { width: 7, lanes: 2, sidewalk: 1.5, curb: true, rails: false, threshold: 1.5 };
      project.edit((ds, town) => {
        ds.length = 0; town.fronts = []; town.cars = 32; town.people = 48;
        const add = (id, points) => { ds.push({ id, style, points }); town.fronts.push({ road: id, side: 0, kinds, setback: 2, lamps: 8, signs: 12, trees: 6 }); };
        for (let i = 0; i < 5; i++) { const c = -52 + 26 * i; add('a' + i, [{ x: -58, y: 0, z: c }, { x: 58, y: 0, z: c }]); }
        for (let i = 0; i < 12; i++) { const c = -55 + 10 * i; add('b' + i, [{ x: c, y: i % 2 ? 7 : 0, z: -58 }, { x: c, y: i % 2 ? 7 : 0, z: 58 }]); }
        town.woods = Array.from({ length: 16 }, (_, i) => ({ x: -45 + 30 * (i % 4), z: -45 + 30 * (i >> 2), radius: 20, spacing: 3 }));
      });
      const planned = performance.now() - t; view.rebuild(); const built = performance.now() - t; view.play('above');
      return { planned, built, houses: project.plan.houses.length, props: project.plan.props.length };
    }, kinds).catch((e) => e.message));
    await page.waitForTimeout(300); await ready();
    for (const v of ['above', 'street', 'car']) { await page.evaluate((v) => __roads.view.play(v), v); await page.waitForTimeout(700); console.log(v, JSON.stringify(await page.evaluate(() => { const m = __roads.view.metrics; return [m.draws, m.triangles, m.pipelines, m.failed]; }))); }
  }
} finally { await browser.close(); await server.close(); }
X
timeout 900 node tools/editor/max.mjs
