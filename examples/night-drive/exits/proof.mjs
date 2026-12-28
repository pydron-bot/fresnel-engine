import { createServer } from 'vite';
import { launchGpuBrowser } from '../../../scripts/headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const out = process.argv[2] ?? '/tmp/exit-proof';
mkdirSync(out, { recursive: true });
const server = await createServer({
  configFile: false,
  server: { host: '127.0.0.1' },
  optimizeDeps: {
    entries: ['examples/night-drive/index.html'],
    include: ['three/webgpu', 'three/examples/jsm/utils/BufferGeometryUtils.js'],
  },
  plugins: [
    {
      name: 'place-proof',
      resolveId(id) {
        if (id === '/night-three.js') return id;
      },
      load(id) {
        if (id === '/night-three.js') return "export * from 'three/webgpu'";
      },
      transformIndexHtml(html) {
        return html.replace(/<body>[\s\S]*<\/body>/, '<body style="margin:0"></body>');
      },
    },
  ],
});
await server.listen();
const browser = await launchGpuBrowser();
const gpu = process.argv.includes('--webgpu');
try {
  const page = await browser.newPage({ viewport: { width: 1190, height: 670 } });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.error(e);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200));
  });
  await page.goto(server.resolvedUrls.local[0] + 'examples/night-drive/');
  const stats = await page.evaluate(async (gpu) => {
    const src = '/examples/night-drive/';
    const load = (path) => import(src + path);
    const { loadI44Route } = await load('route/routeData.ts');
    const { service } = await loadI44Route({
      binUrl: src + 'route/data/route.bin.gz',
      manifest: (await load('route/data/route.json?import')).default,
      rawExits: (await load('route/data/exits.json?import')).default,
    });
    const { createPlaceBuilder, canDrive, refuel, planFor } = await load('exits/index.ts');
    const { rotate } = await load('exits/site.ts');
    const { placeView } = await load('exits/view.ts');
    const { signPainter } = await load('ads/index.ts');
    const { createHeroSedan } = await load('vehicles/heroSedan.ts');
    const T = await import('/night-three.js');
    const painter = signPainter(true),
      builder = createPlaceBuilder(service);
    const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: !gpu });
    await renderer.init();
    if (gpu && !renderer.backend.isWebGPUBackend) throw Error('No WebGPU device');
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = T.AgXToneMapping;
    document.body.append(renderer.domElement);
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(62, innerWidth / innerHeight, 0.12, 2800);
    scene.background = new T.Color(0x101c32);
    const car = createHeroSedan({ phone: true, showroom: false });
    car.setTelemetry(0, 870, 0, false, false, '240', false, false);
    const stats = {};
    let current, view;
    const check = (b, m) => {
      if (!b) throw Error(m);
    };
    function clear() {
      view?.dispose();
      current?.dispose();
      view = null;
      current = null;
    }
    window.show = async (id, x, z, tx, tz, ty = 1.55) => {
      if (id !== current?.exitId) {
        clear();
        current = await builder.build(id, 'phone');
        view = await placeView(current, painter);
        view.update(current.origin);
        view.group.rotation.y = -current.lot.yaw;
        scene.add(view.group);
      }
      scene.remove(car.root);
      const yaw = Math.atan2(tx - x, tz - z);
      car.root.rotation.y = yaw;
      car.root.position.set(x, 0, z);
      car.root.updateMatrixWorld();
      camera.position.copy(car.eyeLocal).applyMatrix4(car.root.matrixWorld);
      camera.lookAt(tx, ty, tz);
      renderer.render(scene, camera);
      const { drawCalls: calls, triangles } = renderer.info.render;
      check(
        calls > 0 && calls <= 40 && triangles > 100 && triangles <= 70000,
        'render budget ' + calls + ' ' + triangles,
      );
      scene.add(car.root);
      renderer.render(scene, camera);
      return { calls, triangles };
    };
    window.shutdown = () => {
      clear();
      builder.dispose();
      painter.dispose();
      renderer.dispose();
    };
    for (const id of builder.supportedExits)
      check(planFor(service, id, 'phone').origin.every(Number.isFinite), 'anchor ' + id);
    for (const id of ['242', '240', '247', '230', '150', '269', '264', '285', '84']) {
      const p = await builder.build(id, 'phone');
      const at = (x, z) => rotate([x, 0, z], p.lot.yaw).map((v, i) => v + p.origin[i]);
      const tris =
          p.lights.length * 4 + p.signs.length * 2 + p.meshes.reduce((a, m) => a + m.indices.length / 3, 0),
        calls = p.meshes.length + p.signs.length + Number(p.lights.length > 0);
      stats[id] = [p.lot.kit, tris, calls, p.lot.pumps.length, p.windows.length, p.lights.length];
      if (id === '84') {
        check(p.lot.pumps.length === 100, 'pump count');
        for (let z = 0; z >= -158; z--) check(canDrive(p, at(0, z)), 'aisle ' + z);
      }
      check(tris <= 70000 && calls <= 40, 'budget ' + JSON.stringify(stats));
      for (const m of p.meshes) {
        check(
          m.positions.every(Number.isFinite) &&
            m.colors.every(Number.isFinite) &&
            m.indices.every((i) => i < m.positions.length / 3),
          'buffers ' + id,
        );
      }
      check(
        canDrive(p, at(0, 0)) && !canDrive(p, at(p.lot.boundary[0], p.lot.boundary[1] - p.lot.boundary[3] + 0.8)),
        'end ' + id,
      );
      for (const [x, z] of p.lot.pumps) {
        check(!canDrive(p, at(x, z)), 'pump collision');
        const pos = at(x + 2.2, z);
        check(
          refuel(p, pos, 0, 7, 60, 100) === 60 &&
            refuel(p, pos, 1, 7, 60, 100) === 7 &&
            refuel(p, at(0, 0), 0, 7, 60, 100) === 7,
          'fill ' + id,
        );
      }
      if (id === '240' || id === '242') {
        const x = id === '240' ? 17 : -36;
        for (let j = -16; j <= 16; j += 0.5)
          for (const a of [-1, 1]) {
            check(
              canDrive(p, at(x + j, -34 + a * 11)) && canDrive(p, at(x + a * 16, -34 + j * 0.69)),
              'diner loop ' + j,
            );
          }
      }
      p.dispose();
      check(!p.meshes[0].positions.byteLength, 'release');
    }
    return stats;
  }, gpu);
  console.log(stats);
  for (const [name, ...pose] of [
    ['fuel', '242-wb', 1, 0, 15, -22],
    ['breakfast', '242-wb', -41, -5, -36, -28],
    ['motel', '240-wb', -57, -20, -75, -53],
    ['steak', '240-wb', 10, -7, 17, -28],
    ['island', '240-wb', -28.7, -12, -31, -23],
    ['chapel', '242-wb', -34, -56, -28, -83],
    ['parking', '240-wb', -86, 0, -89, -18],
    ['approach', '84-wb', 0, 0, 0, -160],
    ['pumps', '84-wb', -2, -39, -68, -75],
    ['plaza', '84-wb', 0, -111, 0, -167],
    ['windows', '84-wb', -20, -155, -19, -168],
    ['families', '84-wb', -3, -141, -8, -149],
    ['bikes', '84-wb', 11, -127, 13, -137],
    ['lantern', '84-wb', 235, 15, 85, -6, 32],
    ['mile', '84-wb', 1694, 45, 85, -6],
  ]) {
    const count = await page.evaluate((p) => window.show(...p), pose);
    console.log(name, count);
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 94 });
  }
  await page.evaluate(() => window.shutdown());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
