// Run with a short stage name. Each row pairs identical trees and cameras in two lights.
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const stage = process.argv[2];
if (!/^[a-z]+$/.test(stage ?? '')) throw Error('Provide a stage name.');
const host = await createServer({
  configFile: false,
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  plugins: [
    {
      name: 'portrait-three',
      resolveId(id) {
        if (id === '/portrait-deps.js') return id;
      },
      load(id) {
        if (id === '/portrait-deps.js') return "export * from 'three/webgpu'";
      },
    },
  ],
  server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps: {
    entries: ['src/experimental/trees/grove.ts'],
    include: ['three/webgpu', 'three/tsl', 'three/examples/jsm/utils/BufferGeometryUtils.js'],
  },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    console.log(m.text().slice(0, 420));
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/portrait.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }),
  );
  await page.goto(host.resolvedUrls.local[0] + 'portrait.html');
  const framePath = process.argv[3];
  const frames = stage.startsWith('after') ? JSON.parse(readFileSync(framePath, 'utf8')) : {};
  const { jpeg, cameras } = await page.evaluate(
    async ({ stage, frames }) => {
      const T = await import('/portrait-deps.js');
      const { DesignedTree } = await import('/src/experimental/trees/grow.ts');
      const { treeMaps, grove } = await import('/src/experimental/trees/grove.ts');
      const { HYPER_SPECIES, buildHyperForest, buildHyperSpeciesGeometry } =
        await import('/src/webgpu/foliage/hyperTrees.ts');
      const { buildHyperTextureLibrary } = await import('/src/webgpu/foliage/hyperTextures.ts');
      const { buildWind } = await import('/src/webgpu/foliage/wind.ts');
      const { DesignedFoliageField } = await import('/src/experimental/trees/field.ts');
      const { FOLIAGE_BUDGETS } = await import('/src/webgpu/foliage/foliageField.ts');
      const ages = stage === 'years' || stage.endsWith('young') ? [1, 5, 15, 40, 70, 100] : null;
      const rows = ages ? DesignedTree.kinds : [...DesignedTree.kinds, ...HYPER_SPECIES.map((k) => 'Hyper ' + k)];
      const w = 126,
        h = 151,
        header = 56,
        left = 124;
      const sheet = document.createElement('canvas');
      sheet.width = left + w * 12;
      sheet.height = header + h * rows.length;
      const ctx = sheet.getContext('2d');
      ctx.fillStyle = '#13262c';
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = '#b6ebcc';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText(stage.toUpperCase(), 10, 33);
      const renderer = new T.WebGPURenderer({ forceWebGL: true, antialias: true });
      await renderer.init();
      renderer.setSize(w * 2, h * 2);
      const scene = new T.Scene(),
        sky = new T.HemisphereLight(0xe3f6ff, 0xd7bc9e, 1.45),
        sun = new T.DirectionalLight(0xfff4d9, 3.1);
      scene.add(sky, sun);
      const camera =
        stage === 'close'
          ? new T.PerspectiveCamera(55, w / h, 0.01, 200)
          : new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 200);
      const wind = buildWind(),
        lib = buildHyperTextureLibrary();
      for (const [tierIndex, tier] of ['phone', 'high'].entries()) {
        const maps = treeMaps(tierIndex === 1);
        for (const [i, name] of rows.entries()) {
          const hyper = name.startsWith('Hyper '),
            species = name.slice(6);
          for (const [index, years] of (ages ?? [undefined]).entries()) {
            const tree = hyper
              ? buildHyperSpeciesGeometry(species)
              : DesignedTree.build({ preset: name, years }, tier);
            const box = new T.Box3().setFromBufferAttribute(tree.lod[0].attributes.position);
            // Trunks begin below the ground.
            if (!hyper) box.min.y = Math.max(0, box.min.y);
            const center = box.getCenter(new T.Vector3()),
              size = box.getSize(new T.Vector3());
            const key = [name, years].join('/');
            // Save the original phone framing for a paired run. Share it across tiers.
            const shot = (frames[key] ??= {
              target: center.toArray(),
              range: Math.max((size.x * h) / w, size.y) * (stage.startsWith('before') ? 0.73 : 0.57),
              depth: 5 + size.z / 2,
            });
            if (!stage.startsWith('before') && !stage.startsWith('after')) delete frames[key];
            center.fromArray(shot.target);
            const range = shot.range;
            camera.position.copy(center).add(new T.Vector3(0, 0, shot.depth));
            if (stage === 'close') {
              center.set(0, Math.min(4, size.y * 0.58), 0);
              camera.position.set(0, 1.65, 5);
            }
            camera.lookAt(center);
            camera.top = range;
            camera.bottom = -range;
            camera.left = (-range * w) / h;
            camera.right = -camera.left;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            const field =
              stage === 'field' && !hyper
                ? new DesignedFoliageField({
                    budget: FOLIAGE_BUDGETS[tier],
                    wind,
                    plants: [{ kind: tree, x: 0, y: 0, z: 0, turn: 0, scale: 1 }],
                  })
                : null;
            const group =
              field ??
              (hyper
                ? buildHyperForest(
                    [{ x: 0, y: 0, z: 0, rotY: 0, scaleXZ: 1, scaleY: 1, species, seed: 0 }],
                    [],
                    renderer,
                    wind,
                    lib,
                  )
                : grove([{ tree, plants: [{ x: 0, y: 0, z: 0, yaw: 0, scale: 1 }] }], maps, false));
            scene.add(group.group);
            const y = header + i * h;
            ctx.font = '14px sans-serif';
            ctx.fillStyle = '#ffffff';
            if (!tierIndex && !index) ctx.fillText(name.replaceAll('_', ' '), 9, y + h / 2, left - 12);
            ctx.fillStyle = '#a9cebb';
            ctx.font = '10px monospace';
            if (!ages)
              ctx.fillText((tree.triangles ?? tree.tris).join('/'), 9, y + h / 2 + 18 + tierIndex * 14, left - 12);
            for (let col = index; col < (ages ? index + 1 : 6); col++) {
              const x = left + (tierIndex * 6 + col) * w,
                level = ages ? 0 : col % 3,
                dusk = !ages && col > 2;
              if (!i) {
                ctx.fillStyle = '#d6fff2';
                ctx.font = 'bold 14px sans-serif';
                if (ages ? col === 0 : !level)
                  ctx.fillText(tier.toUpperCase() + '   /   ' + (dusk ? 'Low sun' : 'Noon'), x + 9, 21);
                ctx.font = '13px sans-serif';
                ctx.fillText(ages ? years + ' yr' : ['Near', 'Middle', 'Far'][level], x + 9, 43);
              }
              scene.background = new T.Color(dusk ? 0xf6c793 : 0xc8e2f4);
              sky.intensity = dusk ? 0.85 : 1.6;
              sun.color.setHex(dusk ? 0xffb778 : 0xfff5dc);
              sun.position.set(-0.68, dusk ? 0.2 : 1, dusk ? -0.45 : 0.5).normalize();
              if (hyper)
                group.update(camera, {
                  season: 'Summer',
                  sunDir: sun.position,
                  sunColor: sun.color,
                  windAnim: false,
                  lodBias: 1,
                  forceLod: level,
                  smoothLod: false,
                  impostors: false,
                  culling: false,
                  debugMode: 'off',
                  snow: 0,
                  wetness: 0,
                  sssStrength: 1,
                  variability: false,
                });
              else if (field) {
                field.update(camera, h);
                field.designed.update(camera, 0, 0, 1, level);
              } else group.update(camera, 0, 0, 1, level);
              renderer.render(scene, camera);
              ctx.drawImage(renderer.domElement, x, y, w - 1, h - 1);
              if (!hyper && camera.isOrthographicCamera) {
                const above = Math.min(1, (center.y + range) / (2 * range)) * (h - 1);
                ctx.fillStyle = '#' + scene.background.getHexString();
                ctx.fillRect(x, y + above, w - 1, h - 1 - above);
              }
            }
            if (ages) {
              ctx.fillStyle = '#122b32';
              ctx.font = 'bold 11px monospace';
              ctx.fillText(tree.shape.height.toFixed(2) + 'm', left + (tierIndex * 6 + index) * w + 4, y + h - 5);
            }
            scene.remove(group.group);
            group.dispose();
            if (hyper) tree.lod.forEach((g) => g.dispose());
            else tree.dispose();
          }
        }
        maps.dispose();
      }
      wind.dispose();
      lib.dispose();
      renderer.dispose();
      return { jpeg: sheet.toDataURL('image/jpeg', 0.93).split(',')[1], cameras: frames };
    },
    { stage, frames },
  );
  if (stage.startsWith('before')) writeFileSync(framePath, JSON.stringify(cameras));
  if (errors.length) throw Error(errors[0].slice(0, 2000));
  writeFileSync('docs/roadmap/studio-proof/trees-' + stage + '.jpg', Buffer.from(jpeg, 'base64'));
} finally {
  await browser.close();
  await host.close();
}
