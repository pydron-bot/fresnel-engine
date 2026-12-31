import assert from 'node:assert/strict';
import { phoneContext, start, leave, state, check, until, settled } from './phone.mjs';

function address(page) {
  const url = new URL(page.url());
  url.searchParams.delete('play');
  return url.href;
}

async function reopen(page) {
  const context = page.context(),
    url = address(page);
  // Reopen in a new tab with only the persistent site data. Do not supply
  // the launch shortcut that would bypass the title even without a save.
  const cdp = await context.newCDPSession(page);
  const crashed = page.waitForEvent('crash', { timeout: 30000 });
  // The target dies before the protocol can acknowledge this command.
  void cdp.send('Page.crash').catch(() => {});
  await crashed;
  await page.close().catch(() => {});
  const next = await context.newPage();
  await next.goto(url, { waitUntil: 'domcontentloaded' });
  return next;
}

async function driveToCheckpoint(page, phase) {
  if (phase === 'play' || phase === 'ordinary') {
    await until(
      'live drive saved',
      () => page.evaluate(() => JSON.parse(localStorage.getItem('curbside.playing'))?.to),
      (map) => map === 'city',
    );
    return 'city';
  }
  await leave(page, 'sterling');
  // Wait for the URL change rather than a fixed pause. Late means the new
  // session has taken the handoff and is warming, still behind the cover.
  const s = await until(
    phase + ' replacement',
    () => state(page),
    (s) => {
      if (s.path !== 'sterling') return false;
      assert.ok(s.switching, 'Missed the replacement');
      return phase === 'departure' || s.map === 'sterling';
    },
    35,
  );
  assert.equal(s.path, 'sterling');
  console.log(phase, JSON.stringify(s));
  return 'sterling';
}

async function exercise(browser, base, phase) {
  const context = await phoneContext(browser);
  try {
    const errors = [];
    context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)));
    // The recovery toast can vanish while shaders are still being compiled.
    await context.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (document.body?.textContent.includes('closed the game to free memory')) {
          window.__sawRecovery = true;
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true, characterData: true });
    });
    let page = await context.newPage();
    await start(page, base, 'city');
    const map = await driveToCheckpoint(page, phase);
    if (phase === 'ordinary') {
      // Navigate away in the same tab so a late write to either storage
      // area survives. A fresh address must go through the real title.
      const url = address(page);
      await page.goto('about:blank');
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const title = await until(
        'title after normal navigation',
        () => state(page),
        (s) => settled(s, map),
      );
      check(title, true);
      assert.equal(await page.evaluate(() => !!window.__sawRecovery), false);
      assert.deepEqual(errors, []);
      console.log('ordinary navigation from play returned to title without a recovery notice');
      return;
    }
    page = await reopen(page);
    const resumed = await until(
      'resumed ' + map,
      () => state(page),
      (s) => settled(s, map),
    );
    check(resumed);
    assert.equal(await page.evaluate(() => window.__sawRecovery), true, 'Missing recovery notice');
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/resumed-' + phase + '.png' });
    // Without a fresh playable snapshot this would reach the title for the
    // wrong reason. Check both it and the real guard interval before crashing.
    const elapsed = await until(
      'new play after recovery',
      () =>
        page.evaluate((map) => {
          const last = Number(localStorage.getItem('curbside.takenUp'));
          const play = JSON.parse(localStorage.getItem('curbside.playing'));
          return play?.to === map && last && play.at >= last ? Date.now() - last : null;
        }, map),
      (ms) => ms !== null,
    );
    assert.ok(elapsed >= 0 && elapsed < 150000, 'Missed the recovery window: ' + elapsed);
    page = await reopen(page);
    const title = await until(
      'title in ' + map,
      () => state(page),
      (s) => settled(s, map),
    );
    check(title, true);
    assert.equal(await page.evaluate(() => !!window.__sawRecovery), false);
    assert.deepEqual(errors, []);
    console.log(phase, 'resumed in', map, 'with notice, second crash after', elapsed, 'ms returned to title');
  } finally {
    await context.close();
  }
}
export async function killed(browser, base) {
  for (const phase of ['ordinary', 'play', 'departure', 'late']) await exercise(browser, base, phase);
}
