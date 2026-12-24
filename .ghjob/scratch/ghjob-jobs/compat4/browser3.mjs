import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = '/home/runner/work/fresnel-engine/fresnel-engine/';
process.chdir(W);
const { createServer } = await import(W + 'node_modules/vite/dist/node/index.js');
const { launchGpuBrowser } = await import(W + 'scripts/headless-gpu.mjs').then((m) => ({ launchGpuBrowser: m.launchGpuBrowser ?? m.launchHeadlessGpu ?? Object.values(m).find((f) => /launch/i.test(f.name)) }));
const f = (n) => readFileSync(W + 'tests/fixtures/formats/' + n, 'utf8');
const server = await createServer({ configFile: W + 'vite.config.ts', server: { host: '127.0.0.1', port: 0, hmr: false }, cacheDir: '/tmp/scratch/compat/vite', logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const errors = [];
const t0 = performance.now();
const say = (s) => console.log(((performance.now() - t0) / 1000).toFixed(0) + 's', s);
async function run(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 790 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  const seed = (o) => page.addInitScript((o) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; for (const k in o) localStorage.setItem(k, o[k]); } }, o);
  const get = (k) => page.evaluate((k) => localStorage.getItem(k), k);
  const status = (re, id = '#status') => page.waitForFunction(([re, id]) => new RegExp(re).test(document.querySelector(id)?.textContent ?? ''), [re, id]);
  try { await fn({ page, seed, get, status }); say('ok   ' + name); }
  catch (e) { errors.push(name + ': ' + e.message.slice(0, 400)); say('FAIL ' + name + ' ' + e.message.slice(0, 300)); }
  await page.screenshot({ path: '/tmp/scratch/compat/shots/' + name.replace(/\W+/g, '-') + '.png' }).catch(() => {});
  await ctx.close();
}
const only = process.argv[2];
const T = {
  async music({ page, seed, get, status }) {
    const k = 'fresnel:studio:music:1', newer = JSON.stringify({ ...JSON.parse(f('music-score-v1.json')), version: 2 });
    await seed({ [k]: newer });
    await page.goto(base + 'studio/music.html');
    await page.locator('.se-roll').waitFor();
    await status('newer Fresnel');
    assert.equal(await get(k), newer);
    await page.click('[title="Move later"]');
    await page.click('[title="Move later"]');
    await page.waitForFunction((k) => localStorage.getItem(k + '.unreadable'), k);
    assert.equal(await get(k + '.unreadable'), newer);
    await page.goto(base + 'studio/home.html');
    await page.getByLabel('Export Score').waitFor();
  },
  async streets({ page, seed, get, status }) {
    const k = 'studio:curbside:1:testlake', newer = JSON.stringify({ ...JSON.parse(f('curbside-map-v1.json')), version: 2 });
    await seed({ [k]: newer });
    await page.goto(base + 'studio/curbside.html?map=testlake');
    await status('map version 2');
    assert.equal(await get(k), newer);
    await page.fill('#search', 'streetlamp');
    await page.locator('#catalog button').first().click();
    await page.getByLabel('Model', { exact: true }).selectOption('bench');
    assert.equal(await get(k + '.unreadable'), newer);
    assert.equal(JSON.parse(await get(k)).props[0].kind, 'bench');
    await page.goto(base + 'studio/home.html');
    await page.getByText('Could not be opened here').waitFor();
  },
  async director({ page, seed, get, status }) {
    const bad = '{"version":2,"title":"Later"}';
    await page.goto(base + 'studio/director.html?map=testlake&backend=' + 'webgl');
    await page.getByLabel('Title', { exact: true }).waitFor();
    const keys = await page.evaluate(() => Object.keys(localStorage));
    await page.getByRole('button', { name: '+ New', exact: true }).click();
    const key = await page.evaluate((was) => Object.keys(localStorage).find((k) => !was.includes(k) && k.includes('testlake')), keys);
    assert.ok(key, 'draft key');
    const city = key.replace('testlake', 'city');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [city, bad]);
    await page.selectOption('#world', 'city');
    await status('newer Fresnel');
    await page.evaluate(() => { document.querySelector('#undo').disabled = false; document.querySelector('#undo').click(); document.querySelector('#redo').disabled = false; document.querySelector('#redo').click(); });
    assert.equal(await get(city), bad);
  },
  async worlds({ page }) {
    await page.goto(base + 'studio/world.html?world=sample&reset&webgl');
    await page.waitForTimeout(4000);
    const db = (await page.evaluate(() => indexedDB.databases())).map((d) => d.name);
    say('databases ' + db.join());
    await page.goto(base + 'studio/home.html');
    await page.locator('#world-projects, #scene-projects').first().waitFor({ state: 'attached' });
  },
};
for (const gpu of ['webgl', 'webgpu'])
  T['curbside ' + gpu] = async ({ page, seed, get }) => {
    const P = 'fresnel:curbside-city:';
    const saves = JSON.parse(f('curbside-saves-v1.json'));
    const wallet = JSON.parse(saves['curbside.player']);
    const save = JSON.parse(saves['curbside.save']);
    save.respect = { vipers: -30 }; // A gang the City has: the fixture's names are made up.
    delete saves['fresnel-curbside-v5']; // As after the classic game's saves are carried over.
    saves['curbside.save.northridge'] = JSON.stringify({ ...save, packages: [2], missions: ['nr1-pies'] });
    const own = { ...saves, 'curbside.player': JSON.stringify({ ...wallet, v: 2, bank: 90, unlocks: [...wallet.unlocks, 'jetpack'] }), 'curbside.save': JSON.stringify({ ...save, v: 2, boats: { tug: 1 } }), 'curbside.save.lowkey': '[1]' };
    await seed(Object.fromEntries(Object.entries(own).map(([k, v]) => [P + k, v])));
    const go = async (map) => {
      await page.goto(base + 'curbside-city/index.html?map=' + map + '&play=1&view=chase&tier=phone&backend=' + gpu + (gpu === 'webgl' ? '&webgl' : ''));
      await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2, undefined, { timeout: 150000 });
      await page.waitForFunction(() => /4,?703/.test(document.body.innerText), undefined, { timeout: 60000 });
      await page.waitForTimeout(3000);
      await page.screenshot({ path: '/tmp/scratch/compat/shots/cash-' + map + '-' + gpu + '.png' });
      await page.evaluate(() => dispatchEvent(new Event('pagehide')));
    };
    await go('city');
    const text = await get(P + 'curbside.save');
    const now = JSON.parse(await get(P + 'curbside.player')), city = JSON.parse(text);
    say(gpu + ' rewritten ' + (text !== own['curbside.save']) + ' playTime ' + save.stats.playTime + ' -> ' + city.stats.playTime + ' cash ' + now.cash + ' unlocks ' + now.unlocks);
    assert.notEqual(text, own['curbside.save'], 'the game wrote its save');
    assert.equal(now.bank, 90);
    assert.deepEqual([...now.unlocks].sort(), ['armour', 'jetpack', 'scanner']);
    assert.equal(now.cash, 4703);
    assert.deepEqual([city.packages, city.missions, city.unlocks.includes('side')], [save.packages, save.missions, true]);
    assert.deepEqual(city.respect, save.respect);
    assert.equal(now.cred.total, 900);
    assert.deepEqual(city.boats, { tug: 1 });
    assert.equal(city.v, 2);
    if (gpu === 'webgpu') return;
    // Over to another map in the same page, and away again.
    await page.evaluate(() => window.curbsidePage.switchMap('northridge'));
    await page.evaluate(() => dispatchEvent(new Event('pagehide')));
    const north = JSON.parse(await get(P + 'curbside.save.northridge'));
    say('northridge packages ' + north.packages + ' city packages ' + JSON.parse(await get(P + 'curbside.save')).packages);
    assert.deepEqual([north.packages, north.missions], [[2], ['nr1-pies']]);
    await go('lowkey');
    assert.equal(await get(P + 'curbside.save.lowkey.corrupt'), '[1]');
    assert.equal(JSON.parse(await get(P + 'curbside.player')).bank, 90);
  };
for (const gpu of ['webgl', 'webgpu'])
  T['tether ' + gpu] = async ({ page, seed, get }) => {
    const saves = JSON.parse(f('tether-saves-v1.json'));
    const pilot = 'tether.pilot.1.wss://play.example.org';
    const p = JSON.parse(saves[pilot]);
    saves[pilot] = JSON.stringify({ ...p, profile: { ...p.profile, callsign: 'New Style 7' } });
    await seed(saves);
    await page.goto(base + 'tethered/index.html?tier=phone&map=custom:relay-yard&' + gpu + '=1&backend=' + gpu);
    await page.waitForFunction(() => !!window.__tether);
    await page.waitForTimeout(3000);
    await page.evaluate(() => { const i = document.querySelector('#quick-server'); i.value = 'wss://play.example.org'; i.dispatchEvent(new Event('input')); });
    assert.match(await page.locator('#quick-record').textContent(), /Your pilot is saved/);
    assert.equal(await get(pilot), saves[pilot]);
    assert.deepEqual(JSON.parse(await get('tethered.maps')), JSON.parse(saves['tethered.maps']));
  };
try {
  for (const [name, fn] of Object.entries(T)) if (!only || only.split(',').some((o) => name.startsWith(o))) await run(name, fn);
  console.log(errors.length ? 'ERRORS\n' + [...new Set(errors)].join('\n') : 'ALL PASSED');
} finally {
  await browser.close();
  await server.close();
}
