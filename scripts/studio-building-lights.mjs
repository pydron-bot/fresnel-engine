import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
  plugins: [
    {
      name: 'three-for-check',
      resolveId(id) {
        if (id === '/check-three.js') return id;
      },
      load(id) {
        if (id === '/check-three.js') return "export * from 'three/webgpu'";
      },
    },
  ],
});
const browser = await launchGpuBrowser();
try {
  await server.listen();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 250));
    if (m.text().startsWith('LOD ')) console.log(m.text());
  });
  await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
  const jpg = await page.evaluate(
    async ({ root, gl }) => {
      const { styles, preset, buildingGlb, readBuilding } = await import('/studio/buildings/asset.ts');
      const { ModelCatalog } = await import('/@fs/' + root + '/tools/editor/models.ts');
      const { weather } = await import('/studio/shell/weather.ts');
      const { studio } = await import('/studio/designerRenderer.ts');
      if (gl) history.replaceState({}, '', '?backend=webgl');
      const renderer = await studio();
      const T = await import('/check-three.js');
      const sheet = document.createElement('canvas'),
        w = 310,
        h = 206;
      const c = sheet.getContext('2d', { willReadFrequently: true });
      sheet.width = w * 4;
      sheet.height = (h + 25) * Math.ceil(Object.keys(styles).length / 2);
      c.fillStyle = '#10222c';
      c.fillRect(0, 0, sheet.width, sheet.height);
      c.fillStyle = 'white';
      c.font = 'bold 14px sans-serif';
      renderer.setPixelRatio(1);
      renderer.setSize(w, h);
      let index = 0;
      for (const [kind, label] of Object.entries(styles)) {
        const plan = { recipe: preset(kind), finish: '#ffffff' };
        const data = await buildingGlb(plan);
        if (readBuilding(data).recipe.kind !== kind) throw Error('Changed ' + kind);
        const catalog = new ModelCatalog();
        await catalog.add(kind, { name: label, data });
        const group = catalog.instance(kind);
        let lod;
        group.traverse((o) => {
          if (o.isLOD) lod = o;
        });
        if (!lod || lod.levels.length !== 2) throw Error('Missing LOD on ' + kind);
        const [near, far] = lod.levels.map((l) => l.object);
        const tris = (m) => m.geometry.index.count / 3;
        if (tris(far) >= tris(near) || tris(near) > 15000 || tris(far) > 3000)
          throw Error('Triangle count ' + kind);
        const scene = new T.Scene(),
          camera = new T.PerspectiveCamera(36, w / h, 0.1, 5000);
        const light = new T.DirectionalLight(0xffefdc, 2.7);
        light.position.set(-4, 8, 6);
        scene.background = new T.Color('#c1dded');
        scene.add(group, light, new T.HemisphereLight(0xffffff, 0xc4c6c1, 1.5));
        const bounds = new T.Box3().setFromObject(group),
          center = bounds.getCenter(new T.Vector3());
        const x = (index % 2) * w * 2,
          y = Math.floor(index / 2) * (h + 25);
        c.fillText(label + '    ' + tris(near) + ' → ' + tris(far) + ' triangles', x + 9, y + 18);
        const dir = new T.Vector3(-0.39, 0.21, 1).normalize();
        const size = bounds.getSize(new T.Vector3());
        const radius = Math.max(size.x * 1.13 + size.z * 0.93, size.y * 1.97 + size.z * 0.78);
        const frame = (dist) => {
          camera.position.copy(center).addScaledVector(dir, dist);
          camera.lookAt(center);
          renderer.render(scene, camera);
        };
        frame(radius);
        if (!near.visible || far.visible) throw Error('Missing near ' + kind);
        c.drawImage(renderer.domElement, x, y + 25);
        catalog.setEvening(true);
        const dusk = weather(scene, { evening: true });
        frame(radius);
        c.drawImage(renderer.domElement, x + w, y + 25);
        const pixels = c.getImageData(x + w, y + 25, w, h).data;
        let lights = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] > 180 && pixels[i + 1] > 92 && pixels[i + 2] < pixels[i] * 0.86) lights++;
        if (kind !== 'garage' && lights < 4) throw Error('Unlit ' + kind + ' ' + lights);
        frame(lod.levels[1].distance * 1.5);
        if (!far.visible || near.visible) throw Error('Missing far ' + kind);
        frame(radius);
        if (!near.visible || far.visible) throw Error('Missing return ' + kind);
        console.log(
          'LOD ' + kind + ' ' + tris(near) + ' ' + tris(far) + ' lights ' + lights + ' bytes ' + data.byteLength,
        );
        dusk.dispose();
        catalog.dispose();
        index++;
      }
      return sheet.toDataURL('image/jpeg', 0.92).split(',')[1];
    },
    { root: process.cwd(), gl: process.argv.includes('--webgl') },
  );
  if (process.env.BUILDING_PROOF) writeFileSync(process.env.BUILDING_PROOF, Buffer.from(jpg, 'base64'));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
