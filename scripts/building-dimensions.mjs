import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const dir = process.argv[2];
const backend = process.argv.includes('--webgpu') ? 'webgpu' : 'webgl';
mkdirSync(dir, { recursive: true });
const host = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
  plugins: [
    {
      name: 'dimensions',
      configureServer(server) {
        server.middlewares.use('/review.html', (_, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end('<link rel="icon" href="data:,"><body></body>');
        });
      },
      resolveId(id) {
        if (id === '/review.js') return id;
      },
      load(id) {
        if (id === '/review.js')
          return `import * as T from 'three/webgpu';
 import {model,preset,styles} from '/studio/buildings/asset.ts';
 import {plot} from '/studio/buildings/plot.ts';
 import {measured,metricLimits} from '/@fs/${process.cwd()}/src/experimental/buildings/metric.ts';
 export {T,model,preset,styles,plot,measured,metricLimits}`;
      },
    },
  ],
});
await host.listen();
const url = host.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().startsWith('size ')) console.log(m.text().slice(0, 250));
  });
  if (!process.argv.includes('--touch')) {
    await page.goto(url + 'review.html');
    const sheet = await page.evaluate(async (only) => {
      const { T, model, preset, styles, plot, measured, metricLimits } = await import('/review.js');
      const rows = Object.entries(styles).filter(([kind])=>!only || only.includes(kind));
      if (!rows.length) throw Error('Unknown building styles');
      const w = 320,
        h = 220,
        canvas = document.createElement('canvas');
      canvas.width = w * 6;
      canvas.height = 52 + (h + 38) * rows.length;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#142c36';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#a9eadf';
      ctx.font = 'bold 20px sans-serif';
      for (let i = 0; i < 6; i++)
        ctx.fillText(
          ['Minimum', 'Middle', 'Maximum'][i >> 1] + '   /   ' + (i % 2 ? 'Side' : 'Front'),
          w * i + 16,
          34,
        );
      const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: true });
      renderer.setSize(w * 2, h * 2);
      await renderer.init();
      const scene = new T.Scene(),
        site = plot(scene),
        camera = new T.PerspectiveCamera(35, w / h, 0.05, 4000);
      let row = 0;
      for (const [kind, label] of rows) {
        const range = metricLimits(kind),
          base = preset(kind);
        for (let i = 0; i < 3; i++) {
          const choose = ([a, b, step]) => Number((a + step * Math.round(((b - a) * i) / (2 * step))).toFixed(2));
          const recipe = measured({ ...base, width: choose(range.width), depth: choose(range.depth) });
          const item = model({ recipe, finish: '#ffffff' });
          const box = item.mesh.geometry.boundingBox,
            center = box.getCenter(new T.Vector3());
          const triangles = item.mesh.geometry.index.count / 3;
          if (!triangles || triangles > 15000) throw Error(kind + ' ' + triangles);
          console.log('size ' + [kind, recipe.width, recipe.depth, recipe.bays, triangles].join(' '));
          site.under(box);
          scene.add(item.mesh);
          const y = row * (h + 38) + 52;
          ctx.font = 'bold 17px sans-serif';
          ctx.fillStyle = '#fbf7ee';
          ctx.fillText(label + '    ' + recipe.width + ' × ' + recipe.depth + ' m', 2 * i * w + 16, y + 24);
          ctx.fillStyle = '#9fbcc3';
          ctx.font = '15px sans-serif';
          ctx.fillText(triangles.toLocaleString('en') + ' triangles', (2 * i + 1) * w + 16, y + 24);
          for (const side of [0, 1]) {
            const dir = new T.Vector3(side ? 1 : 0.19, 0.18, side ? -0.19 : 1).normalize();
            camera.position.copy(center).add(dir);
            camera.lookAt(center);
            camera.updateMatrixWorld();
            let distance = 0;
            const scale = 1.075 / Math.tan((camera.fov * Math.PI) / 360);
            for (const x of [box.min.x, box.max.x])
              for (const y of [box.min.y, box.max.y])
                for (const z of [box.min.z, box.max.z]) {
                  const q = new T.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
                  distance = Math.max(
                    distance,
                    1 + q.z + scale * Math.max(Math.abs(q.x) / camera.aspect, Math.abs(q.y)),
                  );
                }
            camera.position.copy(center).addScaledVector(dir, distance);
            renderer.render(scene, camera);
            ctx.drawImage(renderer.domElement, (2 * i + side) * w + 3, y + 38, w - 6, h);
          }
          item.dispose();
        }
        row++;
      }
      site.dispose();
      renderer.dispose();
      return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
    }, process.env.BUILDING_STYLES?.split(','));
    writeFileSync(join(dir, 'sizes.jpg'), Buffer.from(sheet, 'base64'));
  }
  if (!process.argv.includes('--sheet')) {
    await page.addInitScript((backend) => {
      if (location.pathname.startsWith('/studio/')) {
        const url = new URL(location.href);
        url.searchParams.set('backend', backend);
        history.replaceState(history.state, '', url);
      }
    }, backend);
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const btn = (name) => page.getByRole('button', { name, exact: true });
    for (const studio of [false, true]) {
      const source = studio ? 'studio' : 'page';
      const grown = async () => {
        if (studio) return page.locator('.buildShop:not([aria-busy])').waitFor();
        await page.waitForTimeout(240);
        await page.waitForFunction(() => window.__district?.ready);
      };
      if (studio) {
        await page.goto(url + 'studio/home.html');
        await page.tap('#project-new');
        await page.getByLabel('Name', { exact: true }).fill('Overlook');
        await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
        await btn('Create').tap();
        await btn('Edit in Studio').tap();
        const ready = () =>
          page.waitForFunction(
            () =>
              document.getElementById('saved')?.textContent === '✓ Saved' &&
              !document.body.hasAttribute('aria-busy'),
          );
        await ready();
        await page.tap('#new');
        await page.locator('dialog button', { hasText: 'Trail valley' }).tap();
        await btn('Create').tap();
        await ready();
        await page.locator('#tree [data-node]').first().waitFor({ state: 'attached' });
        await ready();
        await page.tap('#new');
        await page.locator('dialog button', { hasText: 'Building designer' }).tap();
        await grown();
        await page.tap('.buildShop [data-kind="brick"]');
      } else {
        await page.goto(url + 'features/buildings/index.html?style=brick&backend=' + backend + '&tier=phone');
        await grown();
        await page.tap('#shape');
      }
      await grown();
      const actual = await page.evaluate(async (studio) => {
        const renderer = studio ? await (await import('/studio/designerRenderer.ts')).studio() : window.__district.renderer;
        return renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl';
      }, studio);
      assert.equal(actual, backend, source + ' renderer');
      const read = () =>
        page.evaluate((studio) => {
          const val = (key) =>
            studio
              ? Number(document.querySelector('.buildShop [data-key="' + key + '"]').value)
              : window.__district.recipe[key];
          return {
            width: val('width'),
            depth: val('depth'),
            bays: val('bays'),
            eye: studio ? null : window.__district.camera.position.toArray().map((n) => n.toFixed(4)),
          };
        }, studio);
      for (const key of ['width', 'depth']) {
        const grip = btn('Drag ' + key);
        await grip.locator('svg').waitFor();
        const from = await grip.evaluate((b) => {
          const box = b.getBoundingClientRect();
          const m = new DOMMatrix(getComputedStyle(b.querySelector('svg')).transform);
          return { x: box.left + box.width / 2, y: box.top + box.height / 2, u: m.a, v: m.b };
        });
        const before = await read();
        const length = Math.min(studio ? 34 : 54, (from.u > 0 ? 383 - from.x : from.x - 7) / Math.abs(from.u));
        const point = (t) => [{ x: from.x + t * length * from.u, y: from.y + t * length * from.v }];
        await send('touchStart', point(0));
        for (const t of [0.25, 0.5, 0.75, 1]) await send('touchMove', point(t));
        await grown();
        // Chromium can deliver the final coalesced touchmove on the next frame.
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        await grown();
        const after = await read();
        console.log(source, key, from, before, after);
        assert.ok(after[key] > before[key]);
        assert.equal(after[key === 'width' ? 'depth' : 'width'], before[key === 'width' ? 'depth' : 'width']);
        assert.deepEqual(after.eye, before.eye);
        if (key === 'width') assert.ok(after.bays > before.bays);
        else assert.equal(after.bays, before.bays);
        await page.locator('output.dimensions').waitFor();
        await page.screenshot({ path: join(dir, source + '-' + key + '.jpg'), quality: 93 });
        await send('touchEnd', []);
        await grown();
        await page.waitForTimeout(250);
      }
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await host.close();
}
