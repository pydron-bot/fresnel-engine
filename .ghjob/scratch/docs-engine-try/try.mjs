// Runs the guides' own code blocks in a browser: node try.mjs, from the checkout.
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { blocksOf } from '../blocks.mjs';
const dir = 'examples/zz-try'; mkdirSync(dir, { recursive: true });
const blocks = (f) => blocksOf(readFileSync(f, 'utf8'), f).map((b) => b.code);
const b = blocks('docs/roadmap/buildings.md'), s = blocks('docs/roadmap/scans.md');
const head = `import * as THREE from 'three/webgpu'; import { GamePipeline } from 'fresnel-engine/webgpu';
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x88aacc);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 500); camera.position.set(AT); camera.lookAt(LOOK); scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 3));
const pipeline = await GamePipeline.create(scene, camera, { tier: 'phone', backend: 'webgl' }); const renderer = pipeline.renderer; const dt = 1/60, time = 0;\n`;
const tail = `\nfor (let i = 0; i < 6; i++) { frame(); await new Promise(requestAnimationFrame); }`;
const draw = `\nframe(); const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d')!; g.drawImage(renderer.domElement, 0, 0, 64, 48); const d = g.getImageData(0, 0, 64, 48).data; const set = new Set<number>(); for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 3) << 10 | (d[i+1] >> 3) << 5 | d[i+2] >> 3); (window as any).done = { colors: set.size, tris: renderer.info.render.triangles, draws: renderer.info.render.drawCalls };`;
const at = (h, a, l) => h.replace('AT', a).replace('LOOK', l);
const street = at(head, '10,12,42', '10,6,0') + b[0] + tail + draw;
const cottage = at(head, '8,6,16', '0,2,0') + b[2].replace('village.update(camera); // before you draw', 'village.update(camera); pipeline.render(dt);') + tail + draw;
const design = `import * as THREE from 'three/webgpu';\n` + b[1] + `\n(window as any).done = { row: row.map((r) => [r.recipe.width, r.recipe.floors, r.recipe.seed]) };`;
const strip = (code, name) => { const at = new RegExp('declare const ' + name + '[^;]*;.*'); if (!at.test(code)) throw Error('no ' + name); return code.replace(at, ''); };
const scan = `import * as THREE from 'three/webgpu';
const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 200); camera.position.set(0.5, 1.6, 9); camera.lookAt(0, 1.2, 0); scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 3)); scene.background = new THREE.Color(0xff00ff);
const renderer = new THREE.WebGPURenderer({ forceWebGL: true }); await renderer.init(); renderer.setSize(1280, 720); document.body.append(renderer.domElement);
const answer = await fetch('/examples/features/scans/garden.spz'); const file = new File([await answer.blob()], 'garden.spz');
` + strip(s[0], 'file') + `\nconst car = new THREE.MeshStandardNodeMaterial({ color: 0xff0000 }); scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), car));\n` +
  strip(s[1], 'splats').replace(', type Splats', '') + `\n splats.update(camera, -1); for (let i = 0; i < 300 && !splats.sorter.sorts; i++) await new Promise((r) => setTimeout(r, 50));` + tail + draw;
for (const [n, code] of Object.entries({ street, cottage, design, scan })) { writeFileSync(`${dir}/${n}.ts`, code); writeFileSync(`${dir}/${n}.html`, `<!doctype html><body style="margin:0"><script type="module" src="./${n}.ts"></script>`); }
const server = await createServer({ configFile: 'vite.config.ts', root: '.', server: { host: '127.0.0.1', port: 5333, strictPort: false }, logLevel: 'error', build: { target: 'es2022' }, optimizeDeps: { include: ['three/webgpu', 'three/tsl'] } });
await server.listen(); const url = server.resolvedUrls.local[0]; const root = server.config.root;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0;
for (const n of ['design', 'street', 'cottage', 'scan']) {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } }); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url()));
  const place = root.endsWith('/examples') ? `${url}zz-try/${n}.html` : `${url}examples/zz-try/${n}.html`;
  await page.goto(place).catch((e) => errors.push(e.message));
  await page.waitForFunction(() => window.done, null, { timeout: 150000 }).catch(() => errors.push('never done'));
  console.log(n, JSON.stringify(await page.evaluate(() => window.done ?? null)), errors.slice(0, 5)); if (errors.length) bad++;
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/try-${n}.png` });
  await page.close();
}
await browser.close(); await server.close(); rmSync(dir, { recursive: true }); process.exit(bad ? 1 : 0);
