// Execute the guide as printed, including its preview server (choose a spare port).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const guide = readFileSync('docs/roadmap/first-release.md', 'utf8');
const folder = mkdtempSync(join(tmpdir(), 'gold-rush-'));
let server, browser;
try {
  const [pkg] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', folder]),
  );
  renameSync(join(folder, pkg.filename), join(folder, 'engine.tgz'));
  const options = {
    cwd: folder,
    env: {
      ...process.env,
      npm_config_ignore_scripts: 'true',
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_prefer_offline: 'true',
    },
  };
  for (const [, language, body] of guide.matchAll(/^```(sh|js)\n([\s\S]*?)\n```$/gm)) {
    if (language === 'js') {
      writeFileSync(join(folder, 'trail.mjs'), body, { flag: 'wx' });
      continue;
    }
    for (const line of body.split('\n')) {
      console.log(line);
      const [program, ...args] = line.split(' ');
      if (program === 'python3') {
        assert.equal(args[2], '8000');
        args[2] = '0';
        server = spawn(program, ['-u', ...args], { ...options, stdio: ['ignore', 'pipe', 'inherit'] });
      } else {
        execFileSync(program, args, { ...options, timeout: 90000, stdio: 'inherit' });
      }
    }
  }
  const [banner] = await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Preview failed to start');
    }),
  ]);
  const port = String(banner).match(/port (\d+)/)?.[1];
  assert.ok(port);
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 390, height: 765 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + port + '/trail/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();
  const tap = (name) => page.getByRole('button', { name, exact: true }).tap();
  await tap('Play');
  await page.locator('#pad').waitFor();
  const forward = page.getByRole('button', { name: 'Forward' });
  await forward.waitFor();
  if (process.env.ROADMAP_SHOTS)
    await page.screenshot({ path: join(process.env.ROADMAP_SHOTS, 'learn-trail.png') });
  const { x, y, width, height } = await forward.boundingBox();
  const input = await page.context().newCDPSession(page);
  await input.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
  });
  await page.getByText(/^FINISH · /).waitFor();
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await tap('Play again');
  await page.locator('#pad').waitFor();
  assert.deepEqual(errors, []);
  console.log('Gold Rush finished and restarted by touch offline.');
} finally {
  server?.kill();
  await browser?.close();
  rmSync(folder, { recursive: true, force: true });
}
