import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const models = process.argv.includes('--models');
let host;
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const context = await browser.newContext({
  viewport: { width: 390, height: 780 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => {
  console.log(e.stack);
  errors.push(e.message);
});
page.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 240));
});
const dir = process.env.ROADMAP_SHOTS;
let taps = 0,
  seq = 0;
const shot = async (name) => {
  console.log(name, taps);
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: dir + '/' + String(++seq).padStart(2, '0') + '-' + name + '.png' });
};
async function tap(s) {
  await (typeof s === 'string' ? page.locator(s) : s).tap({ timeout: 12000 });
  taps++;
}
const text = (s) => page.getByText(s, { exact: true });
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('studio:curbside:1:town-quay')));
const plan = async (x, z) => {
  const b = await page.locator('#map').boundingBox();
  const u = 0.8 * Math.min(b.width / 270, b.height / 171);
  await page.touchscreen.tap(b.x + b.width / 2 + u * x, b.y + b.height / 2 + u * (z + 9.5));
  taps++;
};
await page.addInitScript(() => {
  if (!location.pathname.endsWith('/curbside-city/index.html')) return;
  window.cost = { draws: 0, triangles: 0, pipelines: 0 };
  for (const method of [
    'createRenderPipeline',
    'createRenderPipelineAsync',
    'createComputePipeline',
    'createComputePipelineAsync',
  ]) {
    const proto = window.GPUDevice?.prototype;
    const original = proto?.[method];
    if (original)
      proto[method] = function (...args) {
        if (window.__fresnel?.stats?.().frames >= 2) window.cost.pipelines++;
        return original.apply(this, args);
      };
  }
  function frame() {
    const s = window.__fresnel?.stats?.();
    if (s?.frames >= 2)
      for (const key of ['draws', 'triangles']) window.cost[key] = Math.max(window.cost[key], s[key]);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
});
try {
  await page.goto(base + 'studio/curbside.html?map=testlake');
  await page.waitForSelector('#catalog button');
  const started = performance.now();
  await tap('#newTown');
  await page.fill('#townName', 'Quay');
  await tap(text('Create town'));
  await tap('#build');
  await shot('coast');
  await plan(0, 0);
  await plan(0, -72);
  await tap('#applyPlan');
  assert.equal((await data()).roads.edges.length, 3);
  await shot('junction');
  await tap(text('Land'));
  await page.selectOption('#ground', 'park');
  await plan(18, -22);
  await plan(65, -22);
  await plan(61, -67);
  await plan(22, -67);
  await tap('#applyPlan');
  assert.equal((await data()).surfaces.at(-1).kind, 'park');
  await shot('park');
  await tap(text('+ Building'));
  await plan(-40, -25);
  await page.locator('#inspector select[aria-label="Wall"]').selectOption('1', { timeout: 12000 });
  await page.locator('#inspector select[aria-label="Roof"]').selectOption('2', { timeout: 12000 });
  await shot('house');
  const fill = async (label, value) => {
    const field = page.getByLabel(label, { exact: true }).filter({ visible: true });
    await field.fill(value);
    await field.blur();
  };
  if (models) {
    await tap('#assets');
    await page.getByLabel('GLB or Worlds file').setInputFiles('examples/public/studio-samples/trail-windmill.glb');
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Place trail'));
    await plan(-49, 14);
    await fill('Turn · degrees', '30');
    await fill('Scale', '2');
    await fill('Made by · license', 'Studio sample');
    await shot('model');
    await tap(text('Copy'));
    await plan(-24, 14);
    await tap(text('Solid · on'));
    const map = await data();
    assert.equal(map.modelSources.length, 1);
    assert.equal(map.modelSources[0].credit, 'Studio sample');
    assert.deepEqual(
      map.townModels.map((m) => m.solid),
      [true, false],
    );
    for (const m of map.townModels) assert(Math.abs(m.heading - Math.PI / 6) < 0.001);
    assert.deepEqual(
      map.townModels.map((m) => m.scale),
      [2, 2],
    );
    await shot('copy');
  }
  await tap('#jobs');
  await tap(text('Add job'));
  await plan(-56, 5);
  if (models) {
    await fill('Time limit · s (0 off)', '5');
    await fill('Out of time', 'Missed the ferry');
    await tap(text('Add outro line'));
    await fill('outro 1', 'Delivery confirmed.');
    for (const x of [-48, -39, -30, -21]) {
      await tap(text('Add step'));
      await plan(x, 5);
      if (x === -39) {
        await fill('Time limit · s (0 off)', '60');
        await tap(text('Add call line'));
        await shot('phone');
      }
    }
    const steps = (await data()).content.jobs[0].steps;
    assert.equal(steps.length, 5);
    assert.equal(steps[2].timer, 60);
    assert(steps[2].start.some((a) => a.do === 'say'));
  }
  await shot('job');
  await page.getByLabel('Category').selectOption({ label: 'Races · 0' });
  await tap(text('Add race'));
  await plan(-33, 5);
  if (models) {
    await tap(text('Add race'));
    await plan(-15, 5);
    await fill('Name', 'Breakwater run');
  }
  await shot('race');
  await tap('#check');
  console.log('checks', await page.innerText('#status'), await page.innerText('#findings'));
  assert.equal(await page.locator('#issues').isVisible(), false);
  // The finish into the park: Check says so in words and leads to that gate, from wherever one was.
  const gate = page.locator('#activities').getByLabel('Checkpoint');
  await gate.selectOption({ index: 2 });
  await tap(page.locator('#activities').getByText('Move on map', { exact: true }));
  // (Picking a gate went up close to it.)
  await tap('#fit');
  await plan(40, -45);
  await gate.selectOption({ index: 0 });
  await tap('#check');
  const said = page.locator('#findings button');
  assert.deepEqual(await said.allInnerTexts(), ['Seafront sprint finish · off the road, where no car can drive ↗']);
  await shot('gate-off-road');
  await tap(said);
  assert.equal(await gate.evaluate((s) => s.selectedIndex), 2);
  await shot('gate-found');
  await gate.selectOption({ index: 0 });
  await tap('#fit');
  await tap('#undo');
  await tap('#check');
  assert.equal(await page.locator('#issues').isVisible(), false);
  const download = page.waitForEvent('download');
  await tap('#export');
  const file = await download;
  const bytes = readFileSync(await file.path(), 'utf8');
  assert.equal(file.suggestedFilename(), 'town-quay.json');
  assert.deepEqual(JSON.parse(bytes), await data());
  console.log(
    'made',
    taps,
    models ? 'taps plus fields and file selection' : 'taps, 4 picker selections and one name',
    ((performance.now() - started) / 1000).toFixed(2),
    's',
  );
  await page.setViewportSize({ width: 852, height: 393 });
  await shot('ready');
  await tap('#drive');
  await page.waitForURL('**/curbside-city/index.html?map=custom**');
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 240000 });
  const report = () =>
    page.evaluate(() => ({
      cost: window.cost,
      stats: window.__fresnel.stats(),
      position: window.curbsideDemo.carPosition,
      job: window.curbsideDemo.getColdOpenState(),
      text: document.body.innerText.slice(-640),
    }));
  console.log(await report());
  const checkScene = async () => {
    await page.waitForFunction(
      () => window.curbsideDemo?.scene.getObjectByName('Studio town models')?.children.length === 2,
    );
    const info = await page.evaluate(() => {
      const g = window.curbsideDemo;
      return {
        traffic: g.traffic.density,
        crowd: g.crowd.density,
        solid: [0, 1].map((i) => !!g.collision.get('town-model-' + i)),
        turn: g.scene.getObjectByName('town-model-1').rotation.y,
      };
    });
    console.log(info);
    assert.deepEqual(info.solid, [true, false]);
    assert(Math.abs(info.turn - Math.PI / 6) < 0.001);
    // The reviewed streetLoad uses both directions of the game's road graph.
    assert.equal(info.traffic.parked, Math.ceil(262 / 15));
    assert.equal(info.crowd, Math.ceil(262 / 15));
    assert.equal(await page.locator('#town-call').count(), 1);
  };
  if (models) await checkScene();
  await shot('start');
  // 262 m of road: a person to 15 m, and the few a scene may hold on to.
  const people = await page.evaluate(() => window.curbsideDemo.crowd.density);
  console.log('people', people);
  assert(people > 0 && people <= 24, 'people in a small town ' + people);
  const cdp = await context.newCDPSession(page);
  const gas = async (condition, label, arg = null) => {
    const r = await page.locator('.pedal-gas').boundingBox();
    assert(r, 'Gas pedal');
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }],
    });
    try {
      await page.waitForFunction(condition, arg, { timeout: 180000 });
    } finally {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      console.log(label, await report());
    }
    await shot(label);
  };
  await tap('.dlg-ok');
  await page.waitForFunction(() => window.curbsideDemo.getActiveJob()?.job.id === 'job1');
  if (models) {
    await page.waitForFunction(() => document.querySelector('#town-call')?.textContent.includes(' s'));
    await page.evaluate(() => {
      const call = document.querySelector('#town-call');
      new MutationObserver(() => {
        if (call.textContent.includes('Ready for the next stop?')) window.dispatchSeen = true;
      }).observe(call, { childList: true, subtree: true });
    });
  }
  await shot('destination');
  await gas(() => window.curbsideDemo.storySave.missions.includes('job1'), 'job-done');
  if (models) {
    assert(await page.evaluate(() => window.dispatchSeen), 'The mid-job call appeared');
    assert.match(await page.innerText('body'), /Delivery confirmed/);
  }
  await tap('.dlg-ok');
  if (models) await tap(text('Start Breakwater run'));
  else {
    await tap('.hud-pause');
    await tap(text('Story & Modes').filter({ visible: true }));
    await tap(page.locator('button.pm-btn').filter({ hasText: /^Watch$/ }));
    await tap(page.locator('button.obs-chip').filter({ hasText: /^Race$/ }));
  }
  await shot('race-start');
  if (models) {
    await gas(() => window.curbsideDemo.storySave.raceTimes.race2 > 0, 'race-won');
    assert(!(await page.evaluate(() => window.curbsideDemo.storySave.raceTimes.race1)));
  } else await gas(() => window.curbsideDemo.storySave.raceTimes.race1 > 0, 'race-won');
  const result = await report();
  assert.equal(result.stats.tier, 'phone');
  assert.equal(result.stats.backend, 'WebGPU');
  assert(result.cost.draws > 0 && result.cost.draws <= 165);
  assert(result.cost.triangles > 0 && result.cost.triangles <= 310000);
  assert.equal(result.cost.pipelines, 0);
  await tap(text('‹ Edit town'));
  await page.waitForURL('**/studio/curbside.html?map=town-quay');
  await page.waitForSelector('#activities select');
  assert.equal(await page.getByLabel('Category').inputValue(), '1');
  assert.equal(await page.getByLabel('Checkpoint').inputValue(), '0');
  assert.equal(
    await page.locator('#activities').getByLabel('Name', { exact: true }).inputValue(),
    models ? 'Breakwater run' : 'Seafront sprint',
  );
  await shot('return');
  // The drive kept its progress apart, and the next one starts from the beginning.
  const saves = () =>
    page.evaluate(() => Object.keys(localStorage).filter((k) => /testdrive:|workshop:/.test(k)).map((k) => [k, localStorage.getItem(k)]));
  assert((await saves()).some(([k, v]) => k.includes(':testdrive:') && v.includes('job1')));
  assert(!(await saves()).some(([k]) => k.includes('workshop:')));
  const edit = text('‹ Edit town');
  await page.locator('#drive').tap();
  await page.waitForURL('**/curbside-city/index.html?map=custom**');
  assert(!(await saves()).some(([, v]) => v.includes('job1')));
  // The call can wait, and a race started with a job open keeps its gates and gets to its finish.
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 240000 });
  await tap('.dlg-later');
  assert.equal(await page.evaluate(() => window.curbsideDemo.getActiveJob()), null);
  await shot('turned-down');
  // The finger that turned the call down has not started the race under the card.
  assert.equal(await text(models ? 'Start Breakwater run' : 'Start Seafront sprint').count(), 1);
  await page.evaluate(() => window.curbsideDemo.triggerPayphoneJob('job1'));
  await tap('.dlg-ok');
  await page.waitForFunction(() => window.curbsideDemo.getActiveJob()?.job.id === 'job1');
  await tap(text(models ? 'Start Breakwater run' : 'Start Seafront sprint'));
  await gas((id) => window.curbsideDemo.storySave.raceTimes[id] > 0, 'race-with-job', models ? 'race2' : 'race1');
  // The way back finds the town after the game loaded itself again, and after Play in Studio home.
  await edit.waitFor();
  await page.evaluate(() => location.replace(location.href + '&tier=phone&backend=webgl'));
  await page.waitForURL('**backend=webgl');
  await edit.tap();
  await page.waitForURL('**/studio/curbside.html?map=town-quay');
  await page.goto(base + 'studio/home.html');
  await page.getByLabel('Play Quay').tap();
  await page.waitForURL('**/curbside-city/index.html?map=custom**');
  await edit.tap();
  await page.waitForURL('**/studio/curbside.html?map=town-quay');
  // Two tabs on one town: neither loses what the other saved.
  await page.waitForSelector('#catalog button');
  await page.setViewportSize({ width: 390, height: 780 });
  const other = await context.newPage();
  await other.goto(base + 'studio/curbside.html?map=town-quay');
  await other.waitForSelector('#catalog button');
  const start = async (p, x) => {
    await p.bringToFront();
    await p.locator('#spawn').tap();
    const b = await p.locator('#map').boundingBox();
    await p.touchscreen.tap(b.x + b.width / 2 + x, b.y + b.height / 2 + 5);
  };
  const props = async (p, kind) => {
    await p.bringToFront();
    await p.fill('#search', kind);
    await p.locator('#catalog button').first().tap();
    const b = await p.locator('#map').boundingBox();
    await p.touchscreen.tap(b.x + b.width / 2 + 40, b.y + b.height / 2 + 30);
  };
  await props(other, 'bench');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('another tab'));
  await start(page, 20);
  assert.equal((await data()).props.length, 1);
  assert.notEqual((await data()).places.spawn.x, -75);
  await other.close();
  // Every row of the activity panel has room for a thumb.
  await page.locator('#jobs').tap();
  await page.getByLabel('Category').selectOption('0');
  const rows = await page.evaluate(() => {
    const at = (e) => e.getBoundingClientRect();
    const all = [...document.querySelectorAll('#activities > *')].map(at);
    return Math.min(...all.flatMap((a) => all.filter((b) => b.top > a.top + 4).map((b) => b.top - a.bottom)));
  });
  assert(rows >= 5, 'gap between rows ' + rows);
  await shot('rows');
  // The two-tab editing check above uses portrait. Return to landscape for driving.
  await page.setViewportSize({ width: 852, height: 393 });
  // Serve the actual download without putting a test town in the public tree.
  if (models) {
    host = await preview({
      preview: { host: '127.0.0.1', port: 0 },
      plugins: [
        {
          name: 'test-town-download',
          configurePreviewServer(s) {
            s.middlewares.use((req, res, next) => {
              if (!req.url?.endsWith('/assets/curbside/maps/town-quay.json')) return next();
              res.setHeader('Content-Type', 'application/json');
              res.end(bytes);
            });
          },
        },
      ],
    });
    assert.notEqual(new URL(host.resolvedUrls.local[0]).origin, new URL(base).origin);
  } else
    await page.route('**/assets/curbside/maps/town-quay.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: bytes }),
    );
  await page.evaluate(() => sessionStorage.removeItem('fresnel-curbside-custom-map'));
  await page.goto((host?.resolvedUrls.local[0] ?? base) + 'studio/curbside.html?play=town-quay');
  await page.waitForURL('**/curbside-city/index.html?map=custom**');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('fresnel-curbside-custom-map')), bytes);
  if (models) {
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 240000 });
    await checkScene();
    await tap('.dlg-ok');
    await page.waitForFunction(
      () => document.querySelector('#town-call')?.textContent.includes('Missed the ferry'),
      null,
      { timeout: 180000 },
    );
    assert(!(await page.evaluate(() => window.curbsideDemo.storySave.missions.includes('job1'))));
    await shot('second-server');
    await tap('.dlg-ok');
    await page.waitForFunction(() => window.curbsideDemo.getActiveJob()?.timer < 5);
    await shot('retry');
  }
  assert.deepEqual(errors, []);
} catch (e) {
  await shot('error');
  console.log(await page.evaluate(() => document.body.innerText.slice(-680)));
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
  host?.httpServer.close();
}
