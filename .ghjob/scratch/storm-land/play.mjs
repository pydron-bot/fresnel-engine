import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const { launchGpuBrowser } = await import('/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs');
const R = process.env.SR_DIR ?? '/tmp/scratch/storm-land';
import { mkdirSync } from 'node:fs'; mkdirSync(`${R}/shots`, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (q, r) => { try { const p = new URL(q.url, 'http://x').pathname; const f = join(R, 'site', p === '/' ? 'index.html' : p); const b = await readFile(f); r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); } });
await new Promise((d) => server.listen(0, '127.0.0.1', d));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await launchGpuBrowser('vulkan');
const t0 = Date.now(); const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4), ...a);
const check = (ok, what, more = '') => say(ok ? 'ok  ' : 'FAIL', what, more);
async function open(query, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block', ...ctxOpts });
  const page = await ctx.newPage(); page.setDefaultTimeout(120000);
  const seen = new Set();
  page.on('console', (m) => { const t = m.text(); if (['error', 'warning'].includes(m.type()) && !seen.has(t.slice(0, 80))) { seen.add(t.slice(0, 80)); say('  console', m.type(), t.slice(0, 300)); } });
  page.on('pageerror', (e) => say('  PAGEERROR', e.stack?.slice(0, 600)));
  await page.goto(base + '?governor=0&' + query);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true' || document.querySelector('.panel[data-panel="stopped"].open'), null, { timeout: 240000 });
  say('ready', query);
  return page;
}
const st = (p) => p.evaluate(() => { const s = window.stormRescue.state; return { ...s }; });
const wait = (p, fn, arg, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const frames = (p, n) => p.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
const focus = (p) => p.evaluate(() => document.activeElement?.id);
const until = (p, cond, max = 500) => p.evaluate(([cond, max]) => { const g = window.stormRescue; const f = eval(cond); g.pilot(true); let t = 0; while (t < max && !f(g.state, g.game)) { g.game.fixed(1 / 60); t += 1 / 60; } g.pilot(false); return +t.toFixed(1); }, [cond, max]);

const parts = {
  /** Menus by keyboard, skip, pause, blur, settings kept, quit in a big set, sinking, results. */
  async keys() {
    const p = await open('tier=phone&backend=webgl');
    check((await focus(p)) === 'start', 'title focuses Cast off', await focus(p));
    await p.keyboard.press('ArrowRight'); await frames(p, 3);
    check((await focus(p)) === 'title-settings', 'arrow moves to Settings', await focus(p));
    await p.keyboard.press('Enter'); await frames(p, 4);
    check((await st(p)).panel === 'settings', 'Enter opens settings', (await st(p)).panel);
    await p.focus('#set-shake'); await p.keyboard.press('Space'); await frames(p, 3);
    check(!(await p.isChecked('#set-shake')), 'Space unticks camera shake once');
    await p.focus('#settings-done'); await p.keyboard.press('Enter'); await frames(p, 5);
    let s = await st(p); check(s.panel === 'title' && s.mode === 'title', 'Done by Enter goes back to the title and nothing else', JSON.stringify([s.panel, s.mode]));
    await p.focus('#start'); await p.keyboard.press('Space'); await frames(p, 4);
    s = await st(p); check(s.mode === 'play', 'Space on Cast off starts', s.mode);
    await wait(p, () => document.querySelector('#radio.on'));
    await p.keyboard.press('KeyE'); await frames(p, 2);
    const one = await p.textContent('#radio-text'); check(one.length > 60, 'E shows the whole line', one.length);
    await p.keyboard.press('KeyE'); const next = await wait(p, (one) => document.querySelector('#radio.on') && !one.startsWith(document.querySelector('#radio-text').textContent), one, 8000);
    check(next, 'E again goes to the next line', await p.textContent('#radio-text'));
    await p.keyboard.press('Escape'); await frames(p, 4); s = await st(p); check(s.panel === 'pause', 'Esc pauses', s.panel);
    const e0 = s.elapsed; await frames(p, 6); check((await st(p)).elapsed === e0, 'time stands still while paused');
    await p.focus('#pause-settings'); await p.keyboard.press('Enter'); await frames(p, 3); await p.focus('#settings-done'); await p.keyboard.press('Enter'); await frames(p, 5);
    s = await st(p); check(s.panel === 'pause', 'settings from pause come back to pause', s.panel);
    await p.keyboard.press('Escape'); await frames(p, 4); s = await st(p); check(s.panel === null, 'Esc goes on', s.panel);
    // hold W, then blur: nothing sticks
    await p.keyboard.down('KeyW'); await wait(p, () => window.stormRescue.game.boat.hull.power > 0.3); await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await frames(p, 2);
    check((await p.evaluate(() => window.stormRescue.game.controls.input.keyboard.throttle)) === 0, 'blur lets go of the throttle'); await p.keyboard.up('KeyW');
    // sinking
    await until(p, `(s)=>s.stage==='home'`); await p.evaluate(() => { window.stormRescue.game.boat.hull.health = 0; window.stormRescue.advance(0.1); });
    check((await st(p)).mode === 'ending', 'no hull left: fade'); await p.evaluate(() => window.stormRescue.advance(2)); s = await st(p);
    check(s.mode === 'play' && s.stage === 'home' && s.hull === 1 && s.aboard.length === 4, 'back at the checkpoint with everyone aboard', JSON.stringify([s.mode, s.stage, s.hull, s.aboard]));
    await until(p, `(s)=>s.panel==='choice'`); await p.keyboard.press('Escape'); await frames(p, 3); check((await st(p)).panel === 'choice', 'Esc leaves the choice open');
    await p.focus('#choose-lanterns'); await p.keyboard.press('Enter'); await frames(p, 3); check((await st(p)).stage === 'wreck', 'Enter takes the trawler', (await st(p)).stage);
    await until(p, `(s,g)=>g.story.rogueIn!==null&&g.story.rogueIn<0.5`); await p.keyboard.press('KeyP'); await frames(p, 3); await p.click('#quit'); await p.evaluate(() => window.stormRescue.advance(20)); await frames(p, 2);
    const swell = await p.evaluate(() => [window.stormRescue.game.world.sea.swell, window.stormRescue.state.mode, window.stormRescue.state.panel]); check(Math.abs(swell[0]) < 0.05 && swell[1] === 'title', 'quit in a big set: the harbour is calm', JSON.stringify(swell));
    await p.waitForTimeout(1500); check(await p.isVisible('#continue'), 'the title offers Continue'); await p.screenshot({ path: `${R}/shots/title-after-quit.png` });
    await p.click('#continue'); await frames(p, 2); s = await st(p); check(s.stage === 'choice', 'Continue takes up the checkpoint', s.stage);
    // Three people left to the Nordlys, over a retry
    await until(p, `(s)=>s.panel==='choice'`); await p.click('#choose-light'); await until(p, `(s)=>s.stage==='adrift'`);
    await p.evaluate(() => { const g = window.stormRescue.game; g.story.holds[0].cold = 0.01; g.story.holds[0].known = false; }); await until(p, `(s)=>s.stage==='return'`); s = await st(p); check(s.picked === 1, 'one pulled out by the Nordlys', s.picked);
    await p.keyboard.press('Escape'); await frames(p, 3); await p.click('#retry'); await frames(p, 2); check((await st(p)).stage === 'return', 'restart from the last checkpoint');
    await until(p, `(s)=>s.mode==='ending'`); await p.evaluate(() => window.stormRescue.advance(8)); 
    await p.evaluate(() => { const g = window.stormRescue.game; for (let i = 0; i < 60; i++) g.instruments(0.1, innerWidth, innerHeight); }); check(!(await p.$('#radio.on')), 'the radio is quiet in the morning');
    await until(p, `(s)=>s.mode==='results'`); await frames(p, 3); await p.waitForTimeout(1500);
    check((await p.textContent('#end-people')) === '7 of 8' && /Nordlys/.test(await p.evaluate(() => document.querySelector('#end-crew').textContent)), 'the results say who the Nordlys took, also after a restart', await p.textContent('#end-people'));
    await p.screenshot({ path: `${R}/shots/results-nordlys.png` });
    await p.click('#again'); await frames(p, 3); s = await st(p); check(s.stage === 'choice' && s.saved === 4, 'the other call from the same quay', JSON.stringify([s.stage, s.saved]));
    await p.reload(); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 240000 }); await p.waitForTimeout(2500);
    check(!(await p.isChecked('#set-shake')) && await p.isVisible('#continue'), 'settings and checkpoint after a reload');
    // Resize, portrait and back; then a lost renderer.
    for (const [w, h] of [[360, 640], [1000, 360], [640, 360]]) { await p.setViewportSize({ width: w, height: h }); await frames(p, 4); const a = await p.evaluate(() => { const c = document.querySelector('#game canvas'); const r = c.getBoundingClientRect(); return [r.width, r.height, c.width / c.height, window.stormRescue.game.rig.camera.aspect]; }); check(a[0] === w && a[1] === h && Math.abs(a[2] - w / h) < 0.03 && Math.abs(a[3] - w / h) < 0.03, `resize to ${w}×${h}`, JSON.stringify(a)); }
    const lose = () => p.evaluate(() => { const gl = document.querySelector('#game canvas').getContext('webgl2'); gl.getExtension('WEBGL_lose_context').loseContext(); });
    await p.click('#continue'); await frames(p, 2); await p.evaluate(() => { window.before = true; }); await lose();
    check(await wait(p, () => !window.before && document.documentElement.dataset.ready === 'true', null, 120000), 'a lost renderer: the game opens again by itself'); check(await p.isVisible('#continue'), 'and offers the checkpoint');
    await lose();
    check(await wait(p, () => document.querySelector('.panel[data-panel="stopped"].open'), null, 20000), 'a second loss says so and offers a reload', await p.textContent('#stopped-text'));
    await p.click('#reload'); check(await wait(p, () => document.documentElement.dataset.ready === 'true' && window.stormRescue, null, 120000), 'and the reload works');
    await p.context().close();
    const q = await browser.newContext({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' }); const m = await q.newPage(); await m.route('**/sea.glb*', (r) => r.abort()); await m.goto(base + '?tier=phone&backend=webgl');
    await m.waitForTimeout(15000); say('a missing file says:', await m.textContent('#load-text')); await q.close();
    const bad = await open('tier=phone&backend=webgl'); await bad.evaluate(() => { for (const k of Object.keys(localStorage)) localStorage.setItem(k, '{"broken'); localStorage.setItem('storm-rescue', '{"broken'); }); await bad.reload(); check(await wait(bad, () => document.documentElement.dataset.ready === 'true', null, 200000), 'a broken save still opens the game', await bad.evaluate(() => Object.keys(localStorage).join())); await bad.context().close();
  },
  /** A finger: pause button, pedals, stick, look, radio. */
  async touch() {
    for (const [name, size, left] of [['wide', { width: 844, height: 390 }, false], ['tall', { width: 390, height: 844 }, true]]) {
      const p = await open('tier=phone&backend=webgl', { viewport: size, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
      const c = await p.context().newCDPSession(p); const touch = (type, pts) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: q[2] ?? i })) });
      await p.screenshot({ path: `${R}/shots/${name}-title.png` });
      if (left) { await p.tap('#title-settings'); await frames(p, 2); await p.screenshot({ path: `${R}/shots/${name}-settings.png` }); await p.tap('#set-leftHanded'); await p.tap('#settings-done'); }
      await p.tap('#start'); await frames(p, 4); let s = await st(p); check(s.mode === 'play', name + ' tap starts');
      await wait(p, () => document.querySelector('#radio.on')); { const b = await p.locator('#radio').boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); } await frames(p, 2); const l = (await p.textContent('#radio-text')).length; check(l > 60, name + ' tap on the radio shows the whole line', l);
      const at = async (sel) => { const b = await p.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const gas = await at('.pedal-gas'), hand = await at('.pedal-hand'); const stick = [size.width * (left ? 0.8 : 0.2), size.height * 0.7];
      await touch('touchStart', [[...gas, 1]]); check(await wait(p, () => window.stormRescue.game.boat.hull.power > 0.5), name + ' the pedal drives');
      await touch('touchStart', [[...gas, 1], [...stick, 2]]); await touch('touchMove', [[...gas, 1], [stick[0] + 50, stick[1], 2]]);
      const y0 = await p.evaluate(() => window.stormRescue.game.boat.hull.yaw); check(await wait(p, (y0) => { const d = window.stormRescue.game.boat.hull.yaw - y0; return Math.atan2(Math.sin(d), Math.cos(d)) < -0.25; }, y0), name + ' and the stick steers to starboard at the same time');
      await frames(p, 2); await p.screenshot({ path: `${R}/shots/${name}-drive.png` });
      await touch('touchMove', [[...hand, 1], [stick[0], stick[1], 2]]); check(await wait(p, () => window.stormRescue.game.boat.sprint < 0.98), name + ' sliding to the flash pedal is full power');
      // Pause with the other thumb still down.
      const pb = await at('#pause-open'); const dn = touch('touchStart', [[...hand, 1], [stick[0], stick[1], 2], [...pb, 3]]); await new Promise((r) => setTimeout(r, 60)); await Promise.all([dn, touch('touchEnd', [[...pb, 3]])]);
      check(await wait(p, () => window.stormRescue.state.panel === 'pause', null, 5000), name + ' pause answers with both thumbs down'); await touch('touchEnd', []); await frames(p, 2); if ((await st(p)).panel === 'pause') { await p.tap('#unpause'); await frames(p, 3); }
      const look = [size.width * (left ? 0.25 : 0.72), size.height * 0.34]; const y = await p.evaluate(() => window.stormRescue.game.rig.lookYaw); await touch('touchStart', [[...look, 3]]); for (let i = 1; i < 6; i++) await touch('touchMove', [[look[0] + i * 14, look[1], 3]]); const y2 = await p.evaluate(() => window.stormRescue.game.rig.lookYaw); await touch('touchEnd', []);
      check(Math.abs(y2 - y) > 0.1, name + ' a drag looks round', (y2 - y).toFixed(2));
      await p.tap('#pause-open'); await frames(p, 3); check((await st(p)).panel === 'pause', name + ' the pause button works'); await p.screenshot({ path: `${R}/shots/${name}-pause.png` });
      await p.tap('#unpause'); await frames(p, 2); check((await st(p)).panel === null, name + ' and back'); 
      await until(p, `(s,g)=>s.stage==='teeth'&&g.story.aboard.length===3`); await frames(p, 24); await p.screenshot({ path: `${R}/shots/${name}-teeth.png` });
      await until(p, `(s)=>s.panel==='choice'`); await frames(p, 2); await p.waitForTimeout(600); await p.screenshot({ path: `${R}/shots/${name}-choice.png` });
      await p.tap('#choose-light'); await until(p, `(s)=>s.stage==='adrift'`); await p.evaluate(() => window.stormRescue.advance(9)); await frames(p, 24); await p.waitForTimeout(500); await p.screenshot({ path: `${R}/shots/${name}-adrift.png` });
      await until(p, `(s)=>s.mode==='results'`); await frames(p, 3); await p.waitForTimeout(1800); await p.screenshot({ path: `${R}/shots/${name}-results.png` });
      const fits = await p.evaluate(() => { const e = document.querySelector('.panel.open'); return [e.scrollHeight, e.clientHeight]; }); say(name, 'results height', fits.join('/')); await p.context().close();
    }
  },
  /** Draws, triangles, pipelines and memory over whole games. */
  async budget(backend = 'webgl') {
    const p = await open(`tier=phone&backend=${backend}`, { viewport: { width: 844, height: 390 }, deviceScaleFactor: 0.25 });
    await p.evaluate(() => { const g = window.stormRescue; g.loop.stop(); g.game.pipeline.perf?.markWarm(); window.frame = async () => { await new Promise((r) => requestAnimationFrame(r)); g.game.render(1 / 60, 1, 844, 390); }; });
    const mem = () => p.evaluate(() => { const i = window.stormRescue.game.pipeline.renderer.info.memory; return [i.geometries, i.textures, i.programs ?? '-', window.stormRescue.game.pipeline.perf?.sinceWarm().pipelines]; });
    say('memory', JSON.stringify(await mem()));
    for (let lap = 0; lap < 2; lap++) for (const route of ['light', 'lanterns']) {
      const out = await p.evaluate(async ([route]) => {
        const g = window.stormRescue, game = g.game; let worstT = [0], worstD = [0]; const over = {};
        game.begin(); g.pilot(true); let next = 0, n = 0;
        for (let t = 0; t < 800 && game.mode !== 'results'; t += 1 / 60) {
          game.fixed(1 / 60); if (game.mode === 'choice') game.choose(route);
          if (t < next) continue; next = t + 2.5; n++;
          game.rig.lookYaw = [0, 0, 1.5, 3.1, -1.5][n % 5]; game.rig.lookHeld = 9; for (let k = 0; k < 2; k++) await window.frame();
          const s = g.state; const at = [s.triangles, s.draws, s.stage, Math.round(s.x), Math.round(s.z), game.rig.lookYaw.toFixed(1)];
          if (s.triangles > worstT[0]) worstT = at; if (s.draws > (worstD[1] ?? 0)) worstD = at; if (s.triangles > 310000 || s.draws > 165) (over[s.stage] ??= []).push(at.join(' '));
        }
        return { frames: n, end: g.state.endings, elapsed: g.state.elapsed, worstT, worstD, over: Object.fromEntries(Object.entries(over).map(([k, v]) => [k, [v.length, ...v.slice(0, 4)]])), compiled: game.pipeline.perf?.compileLog.slice(-12).map((c) => c.label ?? c.name) };
      }, [route]);
      say(backend, lap, route, JSON.stringify(out)); say('memory', JSON.stringify(await mem()));
    }
    await p.context().close();
  },
  /** Nobody jumps: every frame of a whole game, how far each person moves; then leaving, pausing, quitting and restarting while someone boards. */
  async people() {
    for (const route of ['light', 'lanterns']) {
    const p = await open('tier=phone&backend=webgl');
    await p.evaluate(() => {
      const g = window.stormRescue; g.loop.stop(); const game = g.game; game.pipeline.render = () => {};
      window.V = new game.actors.v.constructor(); window.worst = {}; let last = new Map();
      window.reset = () => { last = new Map(); };
      window.frame = (paused) => { if (!paused) game.fixed(1 / 60); game.render(1 / 60, 1, 640, 360);
        const now = new Map(); let most = 0;
        for (const [id, f] of game.actors.figures) { if (!f.model.root.visible) continue; f.model.root.getWorldPosition(V); now.set(id, [V.x, V.y, V.z, f.pose]);
          const was = last.get(id); if (!was) continue; const d = Math.hypot(V.x - was[0], V.y - was[1], V.z - was[2]); const k = was[3] + '>' + f.pose; most = Math.max(most, d);
          if (d > (window.worst[k]?.[0] ?? 0)) window.worst[k] = [+d.toFixed(3), id, game.story.stage, +(game.story.active?.progress ?? -1).toFixed(2), Math.round(game.boat.hull.speed)]; }
        last = now; return most; };
    });
    const run = (cond, max = 700) => p.evaluate(([cond, max]) => { const g = window.stormRescue, f = eval(cond); g.pilot(true); let t = 0; while (t < max && !f(g.state, g.game)) { window.frame(); t += 1 / 60; } g.pilot(false); return +t.toFixed(1); }, [cond, max]);
    await p.evaluate(() => window.stormRescue.game.begin());
    await run(`(s,g)=>s.stage==='ida'&&g.story.active?.progress>0.7`);
    const away = await p.evaluate(() => { const g = window.stormRescue.game, h = g.boat.hull; window.worst = {}; const f = g.actors.figures.get('ida'); const from = [f.x, f.z]; for (let i = 0; i < 40; i++) { h.velocity.x = Math.sin(h.yaw) * 14; h.velocity.z = Math.cos(h.yaw) * 14; window.frame(); } return { worst: window.worst, active: g.story.active?.label ?? null, moved: Math.hypot(f.x - from[0], f.z - from[1]).toFixed(1) }; });
    say(route, 'the boat leaves in the middle of it', JSON.stringify(away)); check(Object.values(away.worst).every((w) => w[0] < 0.2), route + ' nobody jumps when the boat leaves');
    await run(`(s,g)=>s.stage==='teeth'&&g.story.active?.progress>0.4`);
    const paused = await p.evaluate(() => { const g = window.stormRescue.game; window.frame(); g.pause(true); let d = 0; window.frame(true); for (let i = 0; i < 30; i++) d = Math.max(d, window.frame(true)); g.pause(false); return d; });
    check(paused < 1e-4, route + ' nobody walks while paused', paused);
    await run(`(s,g)=>[...g.actors.figures.values()].some((f)=>f.pose==='pulling')`);
    const quit = await p.evaluate(() => { const g = window.stormRescue.game; g.toTitle(); for (let i = 0; i < 90; i++) window.frame(); return [...g.actors.figures].filter(([, f]) => f.model.root.visible && f.pose !== 'walking').map(([id, f]) => id + ':' + f.pose); });
    check(!quit.length, route + ' quit while someone is hauled in: the boat at the title is empty', quit.join());
    await p.evaluate(() => { window.worst = {}; window.reset(); window.stormRescue.game.begin(); });
    await run(`(s)=>s.panel==='choice'`); await p.evaluate((r) => window.stormRescue.game.choose(r), route); await run(`(s)=>s.mode==='results'`);
    const worst = await p.evaluate(() => window.worst); say(route, JSON.stringify(worst)); const jumps = Object.entries(worst).filter(([k, w]) => k !== 'walking>standing' && w[0] > (k.startsWith('hopping') ? 0.6 : 0.4)); check(!jumps.length, route + ' nobody jumps in a whole game', JSON.stringify(jumps)); check(await p.evaluate(() => window.stormRescue.state.saved) === 8, route + ' eight saved'); await p.context().close(); }
  },
  /** The big picture, both renderers. */
  async look(backend = 'webgpu') {
    const p = await open(`tier=high&backend=${backend}`, { viewport: { width: 1120, height: 630 } });
    await p.evaluate(() => { const g = window.stormRescue; g.loop.stop(); const pipe = g.game.pipeline, draw = pipe.render.bind(pipe);
      window.settle = async (live = 2.5) => { pipe.render = () => {}; for (let t = 0; t < live; t += 1 / 30) { g.game.fixed(1 / 60); g.game.fixed(1 / 60); g.game.render(1 / 30, 1, innerWidth, innerHeight); } pipe.render = draw; for (let i = 0; i < 3; i++) { await new Promise((r) => requestAnimationFrame(r)); g.game.fixed(1 / 60); g.game.render(1 / 60, 1, innerWidth, innerHeight); } await new Promise((r) => setTimeout(r, 300)); }; });
    const shot = async (name, live) => { await p.evaluate((l) => window.settle(l), live); await p.screenshot({ path: `${R}/shots/${backend}-${name}.png` }); const s = await st(p); say(backend, name, s.stage, s.draws, s.triangles); };
    await p.evaluate(() => window.stormRescue.game.begin()); const pilot = () => p.evaluate(() => window.stormRescue.pilot(true));
    await pilot(); await shot('start', 5);
    await until(p, `(s,g)=>s.stage==='teeth'&&g.story.elapsed>70`); await pilot(); await shot('dolphins', 9);
    await until(p, `(s)=>s.panel==='choice'`); await p.evaluate((b) => window.stormRescue.game.choose(b === 'webgpu' ? 'light' : 'lanterns'), backend);
    await pilot(); await shot('dusk', 12);
    if (backend === 'webgpu') { await until(p, `(s)=>s.stage==='adrift'`); await pilot(); await shot('beam', 9); }
    else { await until(p, `(s,g)=>g.story.rogueIn!==null&&g.story.rogueIn<0.6`); await pilot(); await shot('rogue', 1); await until(p, `(s)=>s.stage==='edda'`); await pilot(); await shot('storm', 12); }
    await until(p, `(s)=>s.stage==='return'&&Math.hypot(s.x-14,s.z-260)<110`); await pilot(); await shot('harbour', 2);
    await until(p, `(s)=>s.mode==='ending'`); await shot('end', 7); await p.context().close();
  },
  looks() { return parts.look('webgl'); },
  /** With the governor on: it gives up pixels on this slow machine, and nothing breaks. */
  async governor() {
    for (const backend of ['webgl', 'webgpu']) {
      const p = await open(`tier=phone&backend=${backend}&governor=1`.replace('&governor=1', '')); const q = p.url().replace('governor=0&', ''); await p.goto(q); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 240000 });
      await p.evaluate(() => { window.stormRescue.game.begin(); window.stormRescue.pilot(true); window.stormRescue.game.pipeline.perf?.markWarm(); }); await p.waitForTimeout(25000);
      say(backend, JSON.stringify(await p.evaluate(() => { const l = window.stormRescue.game.pipeline; return { level: l.governor.level, scale: l.governor.budget.renderScale, canvas: document.querySelector('#game canvas').width, compiled: l.perf?.sinceWarm().pipelines, rebuilds: l.perf?.sinceWarm().postRebuilds, failed: l.failed }; }))); await p.screenshot({ path: `${R}/shots/governor-${backend}.png` }); await p.context().close();
    }
  },
  webgpubudget() { return parts.budget('webgpu'); },
};
try { for (const n of process.argv.slice(2)) { say('----', n); try { await parts[n](); } catch (e) { say('FAIL', n, String(e.stack).slice(0, 900)); } } } finally { await browser.close(); server.closeAllConnections(); server.close(); }
