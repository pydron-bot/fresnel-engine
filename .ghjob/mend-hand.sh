mkdir -p /tmp/out; export OUT=/tmp/out; cat > /tmp/out/gh.mjs <<"EOF_MJS"
import { execSync } from 'node:child_process';
import { createServer } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
import { gpuLaunchOptions } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import pw from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/playwright/index.js';
const W = '/home/runner/work/fresnel-engine/fresnel-engine', S = '/tmp/claude-0/s/330879238384/scratchpad/rev7/faces';
process.chdir(W);
const old = execSync('git fetch -q --depth=1 origin wip/next-land && git show FETCH_HEAD:src/assets/characterBatch.ts', { encoding: 'utf8', maxBuffer: 1e8 });
const oldId = W + '/src/assets/characterBatchOld.ts';
const parts = (process.argv[2] ?? 'abcdef').split('');
const server = await createServer({ configFile: W + '/vite.config.ts', cacheDir: S + '/vite', logLevel: 'error', server: { port: 5397, host: '127.0.0.1', hmr: false, watch: null },
  plugins: [{ name: 'old', enforce: 'pre', resolveId: (id) => (id.includes('characterBatchOld') ? oldId : id.includes('probe-three') ? W + '/src/probe-three.ts' : undefined), load: (id) => (id.startsWith(oldId) ? old : id.includes('probe-three') ? "export * as THREE from 'three/webgpu'; export * as TSL from 'three/tsl';" : undefined) }] });
await server.listen();
const base = 'http://127.0.0.1:5397';
const page0 = base + (server.config.root.endsWith('examples') ? '' : '/examples') + '/features/faces/index.html';
const browser = await pw.chromium.launch(gpuLaunchOptions('vulkan', { extraArgs: ['--autoplay-policy=document-user-activation-required'] }));
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
async function open(q, w, h, touch = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => log('PAGEERROR', e.message)); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log('console', m.type(), m.text().slice(0, 200)); });
  await page.addInitScript(() => { const A = window.AudioContext; window.__ctx = []; window.AudioContext = class extends A { constructor(...a) { super(...a); window.__ctx.push(this); } }; });
  await page.goto(page0 + '?' + q); await page.waitForFunction(() => globalThis.__fresnel, null, { polling: 500 });
  return page;
}
const shot = (p, n) => p.screenshot({ path: `${S}/${n}.jpg`, type: 'jpeg', quality: 80 }).then(() => log('shot', n));
const sizes = (p) => p.evaluate(() => [...document.querySelectorAll('button,select,a,input,.ctl.toggle')].filter((e) => e.offsetParent || e.closest('.lab-bar')).map((e) => { const r = e.getBoundingClientRect(); return `${e.tagName} ${(e.textContent || e.id).slice(0, 14)} ${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`; }));
const steps = {
  async k() { for (const [w, h] of [[390, 844], [852, 393]]) { const p = await open('tier=phone&still=1&backend=webgl&view=crowd&mood=happy', w, h, true); await p.click('.lab-bar button.pill'); await p.evaluate(() => __fresnel.run(0.05)); log(w + ' x ' + h, await sizes(p), 'camera', await p.evaluate(() => [__fresnel.camera.position.toArray(), __fresnel.stats().mood, location.search, document.querySelector('.lab-panel').getBoundingClientRect().toJSON(), document.documentElement.scrollWidth])); await p.context().close(); } },

  async a() { const p = await open('tier=phone&still=1&backend=webgl', 390, 844, true); log(await p.evaluate(() => __fresnel.stats())); await p.evaluate(() => __fresnel.run(0.5)); await shot(p, 'a-390');
    await p.click('.lab-bar button.pill'); await p.evaluate(() => __fresnel.run(0.1)); await shot(p, 'a-390-panel');
    log('sizes', await p.evaluate(() => [...document.querySelectorAll('button,select,a,input')].filter((e) => e.offsetParent).map((e) => `${e.tagName} ${(e.textContent || e.id).slice(0, 14)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`)));
    await p.evaluate(() => { __fresnel.set({ mood: 'happy' }); document.querySelector('.lab-bar button.pill').click(); __fresnel.setView('crowd'); __fresnel.run(0.6); }); await shot(p, 'a-390-crowd'); await p.context().close(); },
  async b() { const p = await open('tier=phone&still=1&view=crowd&backend=webgl', 852, 393, true); log('view=crowd camera', await p.evaluate(() => { __fresnel.run(0.1); return __fresnel.camera.position.toArray(); }), 'after the button', await p.evaluate(() => { __fresnel.setView('crowd'); __fresnel.run(0.05); return __fresnel.camera.position.toArray(); }));
    await p.evaluate(() => { __fresnel.setView('face'); __fresnel.run(0.05); }); await shot(p, 'b-852'); await p.context().close(); },
  async c() { const p = await open('tier=phone&still=1&talk=1&backend=webgl', 390, 844, false); const st = () => p.evaluate(() => window.__ctx.map((c) => c.state)); log('?talk=1 after load', await st());
    await p.mouse.click(200, 300); await p.keyboard.press('KeyT'); await p.waitForTimeout(300); log('T (off)', await st()); await p.keyboard.press('KeyT'); await p.waitForTimeout(800); log('T (on again)', await st(), 'activation', await p.evaluate(() => navigator.userActivation.hasBeenActive));
    log('meter', await p.evaluate(async (W) => { const { SpeechMeter } = await import('/@fs' + W + '/src/audio/speechMeter.ts'); const ctx = window.__ctx[0]; await ctx.resume(); const g = ctx.createGain(), o = ctx.createOscillator(); o.frequency.value = 180; o.connect(g); g.gain.value = 0.3; g.connect(ctx.destination); o.start(); const m = new SpeechMeter(g); await new Promise((r) => setTimeout(r, 400)); const on = m.read(); await ctx.suspend(); await new Promise((r) => setTimeout(r, 1500)); const held = m.read(); let twice = 'fine'; try { g.disconnect(); m.dispose(); } catch (e) { twice = e.name + ': ' + e.message; } return { on, 'a second and a half after suspend': held, 'dispose after voice.disconnect()': twice }; }, W)); await p.context().close(); },
  async d() { const p = await open('tier=phone&still=1&backend=webgl', 900, 700);
    log(await p.evaluate(async () => { const { crowd, camera } = __fresnel; __fresnel.set({ lively: true }); __fresnel.setView('crowd'); const near = crowd.people.slice(0, 6); near.forEach(({ model }, i) => { model.setOutfit({ ...model.outfit, look: { hair: i % 6, hat: i, back: 0, pattern: 0, face: i % 2 } }); model.root.position.set((i - 2.5) * 0.62, 0, 1.5); model.root.rotation.y = 0; }); __fresnel.one.face.visible = false; crowd.bodies.faces.faces.length; return { hats: near.length }; }));
    for (const [n, x] of [['l', -0.9], ['r', 0.9]]) for (const lively of [true, false]) { await p.evaluate(([x, lively]) => { const f = __fresnel; f.set({ lively }); f.run(0.4); const c = f.camera; c.clearViewOffset(); c.position.set(x, 1.62, 3.0); c.lookAt(x, 1.6, 1.5); c.updateMatrixWorld(); if (lively) { for (let i = 0; i < 30; i++) f.crowd.update(1 / 60, i / 60, c.position, f.one, true); } f.renderer.render(f.scene, c); }, [x, lively]); await shot(p, `d-${n}-${lively ? 'lively' : 'still'}`); }
    await p.context().close(); },
  async t() { const p = await open('tier=phone&still=1&talk=1&backend=webgl', 390, 844, false); const st = () => p.evaluate(() => window.__ctx.map((c) => c.state)); await p.evaluate(() => window.__ctx[0].suspend()); const was = await st(); await p.mouse.click(200, 300); await p.waitForTimeout(500); log('voice stopped, then a click', was, await st()); await p.context().close(); },
  async e() { for (const q of ['&backend=webgl', '']) { const p = await open('tier=phone&still=1' + q, 400, 300);
    log('without the option, old and new', await p.evaluate(async (W) => {
      const f = __fresnel, C = f.crowd.bodies.constructor, { CharacterBodies: Old } = await import('/@fs' + W + '/src/assets/characterBatchOld.ts');
      const T = await import('/@fs' + W + '/src/webgpu/index.ts').catch(() => null);
      const Scene = f.scene.constructor, out = [], w = 640, h = 480;
      const make = async (K) => { let n = 0, s = 5; const rng = () => { n++; return (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff; }; const scene = new Scene(); const kinds = ['player', 'player_f', 'ped_slim', 'ped_stocky', 'ped_coat']; const b = new K(scene, '../../assets/curbside', { bodies: kinds, lod: { distance: 6, split: true, near: 10 }, rng });
        const people = []; for (let i = 0; i < 30; i++) { const m = b.create(kinds[i % 5], { skin: 0xc68e66, hair: 0x5a3a20, shirt: 0x3d6f8c, look: { hair: i % 6, hat: i % 7, back: i % 3, pattern: i % 4, face: i % 2 } }); m.root.position.set((i % 6 - 2.5) * 0.8, 0, -Math.floor(i / 6) * 1.6); scene.add(m.root); people.push(m); }
        const light = f.scene.children.find((c) => c.isHemisphereLight).clone(); scene.add(light); while (!b.batchList.every((x) => x.loaded)) await new Promise((r) => setTimeout(r, 50)); return { scene, b, people, n: () => n }; };
      const cam = f.camera.clone(); cam.clearViewOffset(); cam.fov = 50; cam.position.set(0, 1.6, 3.2); cam.lookAt(0, 1.2, -2); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      const cv = f.renderer.domElement, pic = async ({ scene, b, people }) => { for (let i = 0; i < 20; i++) { people.forEach((m) => m.update(1 / 30, 0)); b.flushAll(undefined, undefined, cam.position); } await f.renderer.renderAsync?.(scene, cam) ?? f.renderer.render(scene, cam); const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const a = await make(Old), b = await make(C), pa = await pic(a), pb = await pic(b); let diff = 0, lit = 0; for (let i = 0; i < pa.length; i++) { if (pa[i] !== pb[i]) diff++; if (i % 4 < 3 && pa[i] > 0) lit++; }
      return { diff, lit, size: [cv.width, cv.height], random: [a.n(), b.n()], same: Old === C };
    }, W)); await shot(p, 'e'); await p.context().close(); } },
  async g() { const p = await open('tier=phone&still=1&backend=webgl', 400, 300);
    log('motion vectors', await p.evaluate(async (W) => {
      const { THREE, TSL } = await import('/@fs' + W + '/src/probe-three.ts'), f = __fresnel, C = f.crowd.bodies.constructor, out = {};
      for (const [name, faces, shaped] of [['without', null, false], ['plain faces', {}, false], ['strong faces', {}, true]]) {
        const scene = new THREE.Scene(), b = new C(scene, '../../assets/curbside', { bodies: ['player'], lod: { distance: 14, split: true, near: 10 }, rng: () => 0.5, faces });
        for (let i = 0; i < 5; i++) { const m = b.create('player', { look: { hair: 0, hat: 0, back: 0, pattern: 0 } }); m.root.position.set((i - 2) * 0.6, 0, 0); scene.add(m.root); m.update(0.03, 0); if (shaped) { m.faceLook = { slim: 1, nose: 1, lips: 1, jaw: 1 }; m.face.mood = 'afraid'; m.face.loudness = 1; } }
        while (!b.batchList.every((x) => x.loaded)) await new Promise((r) => setTimeout(r, 50));
        b.batchList[0].models.forEach((m) => m.update(0.03, 0)); scene.add(new THREE.HemisphereLight());
        const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 50); cam.position.set(0, 1.65, 4); cam.lookAt(0, 1.62, 0); cam.updateMatrixWorld();
        const rt = new THREE.RenderTarget(256, 256, { count: 2, type: THREE.FloatType }); rt.textures[0].name = 'output'; rt.textures[1].name = 'velocity';
        const seen = []; f.renderer.setMRT(TSL.mrt({ output: TSL.output, velocity: TSL.vec4(TSL.velocity, 0, 1) })); f.renderer.setRenderTarget(rt);
        for (let i = 0; i < 30; i++) b.flushAll(undefined, undefined, { x: -0.6, y: 1.6, z: 4 }, undefined, 1 / 30);
        const ms = b.batchList[0].models; for (const x of [0, 1, 2, 3, 4, 5, 6, 7]) { if (x === 2) ms[1].root.visible = false; if (x === 4) { ms[1].root.visible = true; ms[0].root.visible = false; } if (x === 6) ms.forEach((m) => { m.root.position.x += 0.02; }); b.flushAll(undefined, undefined, { x: 0, y: 1.6, z: 4 }, undefined, 0); if (faces) b.batchList[0].mesh.visible = false; f.renderer.render(scene, cam); const px = await f.renderer.readRenderTargetPixelsAsync(rt, 0, 0, 256, 256, 1); let max = 0, n = 0, few = 0; for (let i = 0; i < px.length; i += 4) { const v = Math.hypot(px[i], px[i + 1]); if (v > 0.05) n++; if (v > 0.003) few++; max = Math.max(max, v); } seen.push([x, +max.toFixed(4), n, few, b.batchList[0].models.map((m) => (m.lively ? 1 : 0)).join('')].join(' ')); }
        f.renderer.setRenderTarget(null); f.renderer.setMRT(null); out[name] = seen; b.dispose();
      }
      return out;
    }, W)); await p.context().close(); },
  async f() { const p = await open('tier=phone&still=1', 600, 500); log('webgpu', await p.evaluate(() => { __fresnel.set({ mood: 'happy', talk: true }); __fresnel.run(1); return __fresnel.stats(); })); await shot(p, 'f-webgpu'); await p.context().close(); },
};
for (const k of parts) { const t = Date.now(); try { await steps[k](); } catch (e) { log('FAILED', k, String(e).slice(0, 600)); } log(k, (Date.now() - t) / 1000 + ' s'); }
await browser.close(); await server.close(); process.exit(0);

EOF_MJS
timeout 1800 node /tmp/out/gh.mjs g | tee /tmp/out/o.txt; ! grep -q "FAILED\|PAGEERROR" /tmp/out/o.txt
