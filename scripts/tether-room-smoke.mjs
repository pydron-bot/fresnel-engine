// Real TETHER clients, production build, two independent browser contexts and
// the authoritative room process on an ephemeral loopback port.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  configFile: false,
  appType: 'mpa',
  build: { outDir: resolve(process.env.TETHER_DIST ?? 'dist-tether') },
  preview: { host: '127.0.0.1', port: 0 },
});
const base = server.resolvedUrls.local[0];
const child = spawn(
  process.execPath,
  ['scripts/tether-room.mjs', '--port', '0', '--origin', new URL(base).origin],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);
let stdout = '';
child.stdout.on('data', (chunk) => (stdout += chunk));
let browser;
const errors = [];
try {
  const started = performance.now();
  while (!stdout.includes('\n')) {
    if (performance.now() - started > 10000 || child.exitCode !== null) throw Error('Room server did not start');
    await delay(20);
  }
  const url = stdout.match(/ws:\/\/127\.0\.0\.1:\d+/)[0];
  const gpu = process.env.TETHER_GPU === '1';
  browser = await chromium.launch({
    headless: !gpu,
    args: gpu
      ? [
          '--use-angle=vulkan',
          '--enable-features=Vulkan,VulkanFromANGLE',
          '--disable-features=Vaapi,VaapiVideoDecoder',
        ]
      : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });

  async function open(i) {
    const page = await browser.newPage({ viewport: { width: 850, height: 490 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(90000);
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text().slice(0, 180));
      }
    });
    page.on('websocket', (ws) => {
      ws.on('close', () => console.log('Pilot socket closed', i));
    });
    await page.goto(base + '?tier=phone&backend=webgl&seed=9');
    await page.waitForFunction(() => window.__tether && !document.querySelector('#deploy').disabled);
    await page.evaluate(() =>
      new MutationObserver(() => {
        console.log('Room:', document.querySelector('#room-status').textContent);
      }).observe(document.querySelector('#room-status'), { childList: true }),
    );
    page.on('console', (m) => {
      if (m.text().startsWith('Room:')) console.log(i, m.text());
    });
    if (i === 0) await page.locator('#set-map').selectOption('nightfall');
    await page.click('#settings-open');
    await page.click('#link summary');
    await page.fill('#room-server', url);
    await page.fill('#room-name', 'test-pilots');
    return page;
  }
  const pages = await Promise.all([open(0), open(1)]);
  console.log('Joining room', url);
  await pages[0].click('#join-room');
  await pages[0].waitForFunction(() => document.querySelector('#room-status').textContent.includes('Waiting'));
  await pages[1].click('#join-room');
  const snapshot = (page) =>
    page.evaluate(() => {
      const { match, room } = window.__tether;
      return {
        room,
        map: match.world.map.id,
        human: match.human,
        bots: match.bots.length,
        players: match.world.players.slice(0, 2).map((p) => [p.pos.x, p.pos.z, p.ammo[p.weapon]]),
        status: document.querySelector('#room-status')?.textContent,
      };
    });
  for (const [i, page] of pages.entries()) {
    await page.waitForFunction(() => window.__tether.room?.active);
    const state = await snapshot(page);
    console.log('Joined', state);
    assert.equal(state.room.team, i);
    assert.equal(state.map, 'nightfall');
    assert.equal(state.human, i);
    assert(state.bots > 0);
  }
  // Take control in turn. Pausing one tab must leave the other one moving.
  for (const [i, player] of pages.entries()) {
    await player.bringToFront();
    await player.click('#btn-resume');
    const [x, z, ammo] = (await snapshot(player)).players[i];
    await player.keyboard.down('KeyW');
    await player.mouse.down();
    await pages[1 - i].waitForFunction(
      ({ i, x, z, ammo }) => {
        const { match, room } = window.__tether;
        if (!room?.active) throw Error(document.querySelector('#room-status').textContent || 'Room ended');
        const p = match.world.players[i];
        return Math.hypot(p.pos.x - x, p.pos.z - z) > 0.4 && p.ammo[p.weapon] < ammo;
      },
      { i, x, z, ammo },
    );
    await player.mouse.up();
    await player.keyboard.up('KeyW');
    console.log('Remote movement and fire confirmed for team', i);
  }
  for (const page of pages) {
    await page.waitForFunction(() => {
      const room = window.__tether.room;
      if (!room?.active) throw Error(document.querySelector('#room-status').textContent || 'Room ended');
      return room.tick >= 120;
    });
    console.log('Checkpoint', await snapshot(page));
  }
  await pages[1].close();
  await pages[0].waitForFunction(
    () => !window.__tether.room && document.querySelector('#room-status').textContent.includes('Partner left'),
  );
  await pages[0].locator('#options').waitFor({ state: 'visible' });
  assert.deepEqual(errors, []);
  console.log(
    'TETHER browser pair passed · Nightfall Array, both teams, bot match, ordered checkpoints and disconnect',
  );
} finally {
  await browser?.close();
  if (child.exitCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
  server.httpServer.closeAllConnections();
  server.httpServer.close();
}
