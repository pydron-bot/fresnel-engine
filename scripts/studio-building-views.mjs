// Identical authoring models, focal lengths and plot for both sets of frames.
// Run from the repo root with a folder for the output.
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';

const directory = process.argv[2];
if (!directory) throw Error('Give a directory for twelve pictures.');
mkdirSync(directory, { recursive: true });
const host = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
  plugins: [
    {
      name: 'street-views',
      configureServer(server) {
        server.middlewares.use('/review.html', (_, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end('<link rel="icon" href="data:,"><body style="margin:0"></body>');
        });
      },
      resolveId(id) {
        if (id === '/review.js') return id;
      },
      load(id) {
        if (id === '/review.js')
          return `import * as T from 'three/webgpu';
 import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
 import {model,preset,buildingGlb,readBuilding} from '/studio/buildings/asset.ts';
 import {plot} from '/studio/buildings/plot.ts';
 export {GLTFLoader,T,model,preset,plot,buildingGlb,readBuilding}`;
      },
    },
  ],
});
let browser;
try {
  await host.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 240));
  });
  await page.goto(host.resolvedUrls.local[0] + 'review.html');
  await page.evaluate(async () => {
    const { GLTFLoader, T, model, preset, plot, buildingGlb, readBuilding } = await import('/review.js');
    const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: true });
    renderer.setSize(960, 600);
    document.body.append(renderer.domElement);
    await renderer.init();
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(51, 1.6, 0.05, 3000);
    const site = plot(scene),
      items = [];
    window.build = async (kind) => {
      for (const i of items) i.dispose();
      items.length = 0;
      const bounds = new T.Box3();
      const names = ['CITRUS', 'SALT & PINE', 'BOOKS'];
      for (const i of kind === 'shop' ? [0, 1, 2] : [1]) {
        const recipe = preset(kind);
        if (kind === 'shop') Object.assign(recipe, { seed: 16 + i, sign: names[i], palette: i });
        const item = model({ recipe, finish: '#ffffff' });
        item.mesh.position.x = (i - 1) * 10.2;
        scene.add(item.mesh);
        items.push(item);
        bounds.expandByObject(item.mesh);
      }
      site.under(bounds);
      const plan = { recipe: preset(kind), finish: '#ffffff' };
      const bytes = await buildingGlb(plan);
      if (JSON.stringify(readBuilding(bytes)) !== JSON.stringify(plan)) throw Error('GLB recipe changed');
      const { scene: reload } = await new GLTFLoader().parseAsync(bytes, '');
      const meshes = [];
      reload.traverse((o) => {
        if (o.isMesh) meshes.push(o);
      });
      if (meshes.length !== 1 || !meshes[0].material.map?.image?.width)
        throw Error('Missing single textured mesh');
      meshes[0].material.map.dispose();
      meshes[0].material.dispose();
      meshes[0].geometry.dispose();
      for (const { mesh, canvas } of items) {
        if (mesh.geometry.index.count / 3 > 15000 || canvas.width * canvas.height > 1536 * 922)
          throw Error('Model budget exceeded');
        const uv = mesh.geometry.attributes.uv.array;
        if (!uv.every((n) => n >= 0 && n <= 1)) throw Error('UV outside atlas');
      }
      return {
        bytes: bytes.byteLength,
        bounds: bounds.getSize(new T.Vector3()).toArray(),
        tris: items.map((i) => i.mesh.geometry.index.count / 3),
      };
    };
    window.show = (kind, view) => {
      const [z, h, w] = {
        shop: [4.5, 7, 30],
        apartments: [8, 28, 24],
        factory: [12, 12, 36],
        tower: [13, 143, 32],
      }[kind];
      const dist = w * 0.81;
      if (view === 'eye') {
        camera.position.set(-5, 1.65, z + 10);
        camera.lookAt(0, kind === 'shop' ? 3.2 : 4.35, z);
      }
      if (view === 'car') {
        camera.position.set(12, 1.18, z + dist * 0.8);
        camera.lookAt(0, kind === 'shop' ? 3 : kind === 'factory' ? 5 : 8, z - 2);
      }
      if (view === 'roof') {
        camera.position.set(w * 0.62, h + w * 0.62, w * 0.71);
        camera.lookAt(0, h - (kind === 'tower' ? 8 : h * 0.27), 0);
      }
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      return renderer.info.render.calls;
    };
  });
  for (const kind of ['shop', 'apartments', 'tower', 'factory']) {
    console.log(kind, await page.evaluate((k) => window.build(k), kind));
    for (const view of ['eye', 'car', 'roof']) {
      await page.evaluate(([k, v]) => window.show(k, v), [kind, view]);
      await page.screenshot({ path: join(directory, kind + '-' + view + '.jpg'), quality: 92 });
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await host.close();
}
