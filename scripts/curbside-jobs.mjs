import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const city = process.argv.includes('--city');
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
const fill = async (label, value) => {
  const field = page.getByLabel(label, { exact: true }).filter({ visible: true });
  await field.fill(value);
  await field.blur();
};
const select = (name, label) => page.getByLabel(name, { exact: true }).selectOption({ label });
const type = (kind) => select('Step type', kind);
const id = city ? 'm1-audition' : 'job1';
try {
  await page.goto(base + 'studio/curbside.html?map=' + (city ? 'city' : 'testlake'));
  await page.waitForSelector('#catalog button');
  if (city) {
    await tap('#jobs');
    await tap(text('Field help'));
    await page.getByLabel('Activity', { exact: true }).selectOption('12');
    await fill('Reward', '817');
    await fill('intro 3', 'Bring the sedan up the street. No scratches.');
    await page.getByLabel('Step', { exact: true }).selectOption('1');
    await fill('Destination x', '3.5');
    await fill('Destination z', '38');
    await fill('Instruction', 'Deliver the sedan up the street');
    await fill('outro 1', 'Sedan received. Welcome aboard.');
    await page.getByLabel('Instruction', { exact: true }).scrollIntoViewIfNeeded();
    await shot('audition');
    // Centre on the destination before placing the start. Fit includes distant islands.
    await tap(text('Locate'));
    await tap('#spawn');
    const box = await page.locator('#map').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2 - 22);
    taps++;
    const spawn = await page.evaluate(
      () => JSON.parse(localStorage.getItem('studio:curbside:1:city')).places.spawn,
    );
    console.log('start', spawn);
    assert(Math.abs(spawn.x - 3.5) < 1 && spawn.z >= 5 && spawn.z <= 16);
    await tap('#jobs');
    const draft = await page.evaluate(
      () => JSON.parse(localStorage.getItem('studio:curbside:1:city')).content.jobs[12],
    );
    assert.equal(draft.id, id);
    assert.equal(draft.reward, 817);
    assert.equal(draft.steps[1].z, 38);
    assert.equal(draft.steps[1].at, undefined);
  } else {
    await tap('#newTown');
    await page.fill('#townName', 'Quay');
    await tap(text('Create town'));
    await tap('#jobs');
    await tap(text('Add job'));
    await plan(-62, 5);
    await type('enter');
    await fill('Title', 'Harbour circuit');
    await tap(text('Add intro line'));
    await select('intro voice 1', 'Driver');
    await fill('intro 1', 'Collect the crew and take the east road.');
    await tap(text('Add outro line'));
    await fill('outro 1', 'Crew and cargo delivered.');
    const step = async (kind, x, z = 5) => {
      await tap(text('Add step'));
      await plan(x, z);
      if (kind !== 'goto') await type(kind);
    };
    await step('loseHeat', -64);
    await step('survive', -62);
    await fill('Seconds', '1');
    await step('pickup', -56, 10);
    await select('Add done action', 'Get in');
    await shot('passenger');
    await step('collect', -40);
    await tap(text('Add parcel'));
    await plan(-28, 5);
    await fill('Reach · m', '6');
    await shot('parcels');
    await step('race', -12);
    await tap(text('Add gate'));
    await plan(5, 5);
    await step('goto', 19);
    await select('Travel', 'Drive only');
    await step('deliver', 34);
    await select('Add done action', 'Get out');
    await fill('Car health · %', '25');
    const job = (await data()).content.jobs[0];
    console.log(JSON.stringify(job));
    assert.deepEqual(
      job.steps.map((s) => s.kind),
      ['enter', 'loseHeat', 'survive', 'pickup', 'collect', 'race', 'goto', 'deliver'],
    );
    assert.equal(job.steps[3].done[0].tag, job.steps[3].tag);
    assert.equal(job.steps[7].done[0].tag, job.steps[3].tag);
    assert.equal(job.intro[0].who, 'Driver');
    assert.equal(job.steps[4].points.length, 2);
    assert.equal(job.steps[5].points.length, 2);
    await shot('delivery');
  }
  await tap('#check');
  console.log(await page.innerText('#status'), await page.innerText('#findings'));
  assert.equal(await page.locator('#issues').isVisible(), false);
  await page.setViewportSize({ width: 852, height: 393 });
  await tap('#drive');
  await page.waitForURL('**/curbside-city/index.html?map=custom**');
  assert.equal(new URL(page.url()).searchParams.get('job'), id);
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 240000 });
  await page.locator('.dlg-ok').waitFor({ state: 'visible' });
  await shot('briefing');
  const report = () =>
    page.evaluate(() => ({
      cost: window.cost,
      position: window.curbsideDemo.carPosition,
      step: window.curbsideDemo.getActiveJob()?.stepIdx,
      text: document.body.innerText.slice(-550),
    }));
  const cdp = await context.newCDPSession(page);
  const gas = async (condition, label) => {
    const r = await page.locator('.pedal-gas').boundingBox();
    assert(r, 'Gas pedal');
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }],
    });
    try {
      await page.waitForFunction(condition, null, { timeout: 180000 });
    } finally {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      console.log('Gas released', await report());
    }
    await shot(label);
  };
  await tap('.dlg-ok');
  await page.waitForFunction((n) => window.curbsideDemo.getActiveJob()?.stepIdx === n, city ? 1 : 3, {
    timeout: 150000,
  });
  await shot('on-route');
  await gas(() => window.curbsideDemo.storySave.missions.length > 0, 'paid');
  const result = await report();
  assert.deepEqual(await page.evaluate(() => window.curbsideDemo.storySave.missions), [id]);
  assert.match(result.text, city ? /Sedan received/ : /Crew and cargo delivered/);
  if (city) assert.match(result.text, /817/);
  assert.equal(result.cost.pipelines, 0);
  if (!city) {
    assert(result.cost.draws > 0 && result.cost.draws <= 165);
    assert(result.cost.triangles > 0 && result.cost.triangles <= 310000);
  }
  await tap('.dlg-ok');
  await tap(text('‹ Edit town'));
  await page.waitForSelector('#activities select');
  assert.equal(await page.getByLabel('Activity', { exact: true }).inputValue(), city ? '12' : '0');
  assert.equal(await page.getByLabel('Step', { exact: true }).inputValue(), city ? '1' : '7');
  await shot('return');
  assert.deepEqual(errors, []);
} catch (e) {
  await shot('error');
  console.log(await page.evaluate(() => document.body.innerText.slice(-800)));
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
