set -e
W=/tmp/boards; mkdir -p $W; git fetch -q --depth=1 origin 73aba16a1f047c96ffe85dc5898d9d48c4f7c3b6 2>/dev/null || true
cat > $W/boards.config.mjs <<'EOFILE'
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { mergeConfig } from 'vite';
const root = process.cwd();
const base = (await (await import('vite')).loadConfigFromFile({ command: 'build', mode: 'production' }, resolve(root, 'vite.config.ts'))).config;
base.build.rollupOptions.input = { curbside: resolve(root, 'examples/curbside-city/index.html') };
const old = process.env.OLD, files = ['examples/curbside-city/cityNeon.ts', 'examples/curbside-city/island/islandBuildings.ts', 'examples/curbside-city/island/ubTsl.ts'];
export default mergeConfig(base, {
  configFile: false, publicDir: resolve(root, 'examples/public'),
  plugins: [{ name: 'as-it-was', enforce: 'pre', load(id) { const f = old && files.find((p) => id.split('?')[0].endsWith(p)); return f ? execSync(`git show ${old}:${f}`, { cwd: root, encoding: 'utf8' }) : null; } }],
  build: { outDir: process.env.OUT, emptyOutDir: true, copyPublicDir: false, reportCompressedSize: false },
});
EOFILE
cat > $W/build.sh <<'EOFILE'
# in the checkout: build.sh <before|after> <config> <outdir>
set -e
[ "$1" = before ] && export OLD=$(git rev-parse 73aba16a)
OUT="$3" npx vite build --config "$2" --logLevel error
cp -rln examples/public/. "$3"/ 2>/dev/null || cp -rn examples/public/. "$3"/
ls "$3"
EOFILE
cat > $W/game.mjs <<'EOFILE'
// The same boards in the game, held still. node game.mjs <root> <dist> <label> <webgl,webgpu> <towns> [picture dir]
import { mkdirSync } from 'node:fs';
const [root, dist, label, backends, towns, pics] = process.argv.slice(2);
const { preview } = await import(root + '/node_modules/vite/dist/node/index.js');
const { launchGpuBrowser } = await import(root + '/scripts/headless-gpu.mjs');
const { grab, reseed, step } = await import(root + '/scripts/visual/still.mjs');
const { open, studio } = await import(root + '/scripts/visual/run.mjs');
const { PAGES } = await import(root + '/scripts/visual/scenes.mjs');
const VIEWS = {
  sterling: [['row', [-222, 25, -90], [-222, 9, -124], [-222, -92]], ['night-bait', [-240, 17, -104], [-240, 9, -121], [-240, -92]], ['tide-cafe', [85, 19, -102], [85, 9, -121], [85, -92]]],
  northridge: [['street', [-164, 20, 72], [-164, 6, 47], [-164, 60]], ['timber-diner', [-164, 14, 62], [-164, 6, 47], [-164, 60]]],
  city: [['awning-south', 0], ['awning-north', 1], ['street', 2]],
};
const server = await preview({ configFile: false, root, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 } });
if (pics) mkdirSync(pics, { recursive: true });
try {
  for (const backend of backends.split(',')) for (const town of towns.split(',')) {
    const browser = await launchGpuBrowser('vulkan');
    try {
      const book = await studio(browser), scene = { ...PAGES.find((p) => p.name === `curbside-${town}`), context: { viewport: { width: 800, height: 450 } } };
      const { page, errors } = await open(browser, server.resolvedUrls.local[0], scene, backend);
      for (const [name, eye, at, home] of VIEWS[town]) {
        const where = await page.evaluate(async ([eye, at, home]) => {
          const g = window.curbsideDemo;
          g.setAutoDemo(false); g.setHeat(0); g.setWeather('clear'); g.setTime(13);
          if (g.onFoot) g.toggleOnFoot();
          g.setCameraMode('chase');
          const [x, z] = home ?? [-4, 48];
          g.teleport(x, z, 0); g.camRig.snap();
          const own = (g.__own ??= g.camRig.update.bind(g.camRig));
          let view = eye === 2 ? null : [eye, at];
          if (eye === 0 || eye === 1) {
            g.camRig.update = own;
            await window.__still.step(4, 1000 / 60);
            const m = g.scene.getObjectByName('curbside-awnings'), a = m.instanceMatrix.array, f = m.geometry.getAttribute('aNeon');
            let best = null;
            for (let i = 0; i < m.count; i++) {
              if (f.getX(i) < 0 || (f.getY(i) > 1.5) !== (eye === 1)) continue;
              const p = [a[i * 16 + 12], a[i * 16 + 13], a[i * 16 + 14]], out = a[i * 16 + 10];
              if (!eye && out < 0.5) continue;
              const d = Math.hypot(p[0] - x, p[2] - z);
              if (!best || d < best.d) best = { d, p, word: f.getX(i) };
            }
            const p = best.p;
            view = eye ? [[p[0], p[1] + 6, p[2] + 0.4], p] : [[p[0], p[1] + 2.6, p[2] + 4], p];
          }
          g.camRig.update = !view ? own : () => { g.camera.position.set(...view[0]); g.camera.lookAt(...view[1]); g.camera.updateMatrixWorld(); };
          return view;
        }, [eye, at, home]);
        await reseed(page);
        await step(page, 20);
        await step(page, 4, 0);
        const shot = await grab(page, 800);
        const s = await page.evaluate(() => { const g = window.curbsideDemo, s = window.__fresnel.stats(), p = g.pipeline.renderer._pipelines; return { draws: s.draws, triangles: s.triangles, pipelines: p.caches.size, programs: p.programs.fragment.size }; });
        console.log(label, shot.backend, town, name, JSON.stringify(s), JSON.stringify(where));
        if (pics) await book.write(`${pics}/${town}-${name}-${label}-${backend}.png`, shot);
      }
      if (errors.length) { console.log('page errors', errors); process.exitCode = 1; }
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
EOFILE
cp $W/boards.config.mjs ./boards.config.mjs
for v in before after; do bash $W/build.sh $v ./boards.config.mjs /tmp/boards/dist-$v; done
for v in before after; do node $W/game.mjs $PWD /tmp/boards/dist-$v $v webgpu sterling,northridge,city; done
