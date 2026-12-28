set -e
npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
cat > scripts/zz-probe.mjs <<'EOP'
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const town = {"id":"town-loop","name":"Loop","format":"curbside-map","version":1,"author":"","seed":42,"surfaces":[{"id":"shore","kind":"land","poly":[[-135,-95],[135,-95],[135,64],[40,76],[-48,57],[-135,69]]}],"areas":[{"id":"centre","name":"Loop","style":"residential","poly":[[-135,-95],[135,-95],[135,64],[40,76],[-48,57],[-135,69]]}],"roads":{"nodes":[{"id":"west","x":-95,"z":0},{"id":"east","x":95,"z":0}],"edges":[{"id":"front","style":"street","width":16,"lanes":[1,1],"a":"west","b":"east"}]},"places":{"spawn":{"x":-75,"z":5,"heading":1.5707963267948966}},"lots":[],"props":[],"parking":[],"pads":[],"piers":[],"boats":[],"slips":[],"fountains":[],"sprinklers":[],"content":{"places":[],"payphones":[{"id":"phone1","x":-75,"z":9}],"frenzies":[],"packages":[],"races":[{"id":"race1","name":"Seafront sprint","points":[[-75,5],[-7.5,5],[60,5]]}],"gangs":[],"arcs":[{"id":"main","name":"Local calls"}],"contracts":null,"jobs":[{"id":"job1","title":"Coastal delivery","phone":"phone1","arc":"main","reward":500,"steps":[{"kind":"goto","x":70,"z":5,"text":"Reach the marker","r":7,"timer":2}]}]}};
async function run(name, m, query, act) {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  await page.goto(base + 'studio/home.html');
  await page.evaluate(([k, t]) => sessionStorage.setItem(k, t), ['fresnel-curbside-custom-map', JSON.stringify(m)]);
  await page.goto(base + 'curbside-city/index.html?map=custom&play=1&view=chase&testdrive=1&studio=town-loop' + query);
  await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 5, null, { timeout: 240000 });
  try { await act(page, (s) => console.log(name, s)); } catch (e) { console.log(name, 'ERROR', String(e).slice(0, 400)); }
  await context.close();
}
const card = (page) => page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const root = [...document.querySelectorAll('.dlg-card')].find(vis);
  return root ? { buttons: [...root.querySelectorAll('button')].filter(vis).map((b) => b.textContent.trim()), text: root.innerText.slice(0, 160) } : null;
});
const call = (page) => page.evaluate(() => { const c = document.querySelector('#town-call'); return c && !c.hidden ? c.textContent : ''; });
const take = (page) => page.getByText('TAKE THE JOB', { exact: true }).or(page.locator('.dlg-ok')).first().tap({ timeout: 20000 });
await run('LOOP', town, '&job=job1', async (page, log) => {
  for (let i = 0; i < 4; i++) {
    await page.waitForFunction(() => [...document.querySelectorAll('.dlg-card')].some((e) => e.getBoundingClientRect().height > 0), null, { timeout: 120000 });
    log(i + ' card ' + JSON.stringify(await card(page)) + ' call line: ' + (await call(page)));
    if (i === 3) { await page.keyboard.press('Escape'); await page.waitForTimeout(1500); log('after Escape: active job ' + (await page.evaluate(() => window.curbsideDemo.getActiveJob()?.job.id ?? null))); break; }
    await take(page);
    await page.waitForTimeout(800);
    log(i + ' active ' + (await page.evaluate(() => window.curbsideDemo.getActiveJob()?.job.id ?? null)));
  }
});
const race = structuredClone(town); delete race.content.jobs[0].steps[0].timer; race.content.jobs[0].steps = [{ kind: 'goto', x: -60, z: 5, r: 7, text: 'First stop' }, { kind: 'goto', x: 70, z: 5, r: 7, text: 'Second stop' }];
await run('RACE', race, '&race=race1', async (page, log) => {
  await page.waitForTimeout(3000);
  log('card at the start ' + JSON.stringify(await card(page)));
  const start = page.getByText('Start ' + race.content.races[0].name, { exact: true });
  await start.waitFor({ timeout: 60000 });
  log('start button covered: ' + JSON.stringify(await start.evaluate((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === b ? false : e?.className ?? null; })));
  if (await card(page)) await take(page);
  await page.waitForTimeout(500);
  await start.tap({ timeout: 20000 });
  const st = () => page.evaluate(() => ({ job: window.curbsideDemo.getActiveJob()?.stepIdx ?? null, races: window.curbsideDemo.storySave.raceTimes, car: window.curbsideDemo.carPosition, toast: document.querySelector('.toast, #toast')?.textContent }));
  log('after start ' + JSON.stringify(await st()));
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(500); log(JSON.stringify(await st())); }
  // drive on along the street by placing the car, as a driver would pass
  const pts = race.content.races[0].points;
  for (const [x, z] of pts.slice(1)) { await page.evaluate(([x, z]) => window.curbsideDemo.warpTo(x, z), [x, z]); await page.waitForTimeout(2500); log('at gate ' + x + ',' + z + ' ' + JSON.stringify(await st())); }
});
await browser.close(); await server.close(); process.exit(0);
EOP
node scripts/zz-probe.mjs
