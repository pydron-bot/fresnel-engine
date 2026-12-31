import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as staticServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer, preview, transformWithEsbuild } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const rules = readFileSync(new URL('../src/vite/manifest.ts', import.meta.url), 'utf8');
const { manifestProblems } = await import(
  'data:text/javascript,' + encodeURIComponent((await transformWithEsbuild(rules, 'manifest.ts', { sourcemap: false })).code)
);

const work = mkdtempSync(join(tmpdir(), 'publish-game-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cli = resolve(process.env.FRESNEL_CLI ?? 'dist/cli.mjs');
const published = process.argv.includes('--preview');
const studio = published
  ? await preview({ configFile: 'vite.config.ts', preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      configFile: 'vite.config.ts',
      cacheDir: 'node_modules/.vite-publish',
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
const types = {
  html: 'text/html',
  js: 'text/javascript',
  png: 'image/png',
  webmanifest: 'application/manifest+json',
};
const host = staticServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const match = /^\/games\/(drive|walk)\/([\w.]+)?$/.exec(url.pathname);
  if (match) {
    const file = match[2] || 'index.html';
    try {
      const data = readFileSync(join(work, match[1], file));
      res.writeHead(200, { 'Content-Type': types[file.split('.').pop()], 'Cache-Control': 'no-store' });
      res.end(data);
      return;
    } catch {}
  }
  res.writeHead(404);
  res.end();
});
let browser;
try {
  if (!published) await studio.listen();
  await new Promise((done) => host.listen(0, '127.0.0.1', done));
  browser = await launchGpuBrowser();
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('requestfailed', (req) =>
    console.log('Failed request', req.url().slice(0, 155), req.failure().errorText),
  );
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.url().slice(0, 180));
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 300));
  });
  const action = (name) => page.getByRole('button', { name, exact: true }).tap();
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: join(shots, 'publish-' + name + '.png') });
  };
  const save = async (name, button) => {
    const pending = page.waitForEvent('download');
    await button();
    await (await pending).saveAs(join(work, name));
  };
  const exportGame = (from, preset, out) =>
    execFileSync(process.execPath, [cli, 'export', from, '--preset', preset, '--out', out], {
      cwd: work,
      stdio: 'inherit',
    });
  const missing = spawnSync(process.execPath, [cli, 'export', 'nothing.zip'], { cwd: work, encoding: 'utf8' });
  assert.deepEqual([missing.status, missing.stderr.trim()], [1, 'There is no project at “nothing.zip”.']);
  // One of the names tries to leave its place in the page, in a file name and in the manifest.
  for (const [key, preset, label, name] of [
    ['drive', 'web', 'Web page', 'Sunrise'],
    ['walk', 'pwa', 'Installable web app', 'Zoë’s "Käse" </script><script>window.escaped=1</script>'],
    ['empty', 'single', 'Single file', "Ground 'zero' & more"],
  ]) {
    const suffix = key === 'empty' ? '.html' : '.zip';
    const input = key + '.fresnel.zip';
    await page.goto(studio.resolvedUrls.local[0] + 'studio/home.html');
    await page.tap('#project-new');
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption(key);
    if (key === 'drive') await shot('new');
    await action('Create');
    await page.waitForURL('**/project.html?id=p-*');
    if (key === 'drive') {
      await action('Edit in Studio');
      await page.waitForFunction(() => document.getElementById('saved')?.textContent === '✓ Saved');
      await page.tap('[data-for=tree]');
      await page.locator('#rows button', { hasText: 'Rally car' }).first().tap();
      const grip = page.getByLabel('Grip', { exact: true });
      await grip.fill('1.15');
      await grip.press('Enter');
      await page.waitForFunction(
        () =>
          document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
      );
      assert.equal(Number(await grip.inputValue()), 1.15);
      await page.tap('#play');
      await page.locator('#pad').waitFor();
      await page.keyboard.down('w');
      await page.keyboard.down('d');
      await page.waitForFunction(() => /^[1-9]/.test(document.getElementById('telemetry')?.textContent ?? ''));
      await page.keyboard.up('d');
      await page.keyboard.up('w');
      await page.tap('#play');
      await page.tap('#project');
      await page.waitForURL('**/project.html?id=p-*');
      console.log('First-game guide: edited grip, drove and returned to project files');
    }
    await save(input, () => action('Export'));
    await action('Publish game');
    await page.locator('dialog button', { hasText: label }).tap();
    await page.getByText('Included files', { exact: false }).tap();
    if (key === 'drive') await shot('review');
    await save(key + suffix, () => page.locator('dialog button.primary').tap());
    const expected = readFileSync(join(work, key + suffix));
    const check = (path) =>
      spawnSync(process.execPath, [cli, 'preflight', path, '--json'], { cwd: work, encoding: 'utf8' });
    const result = check(key + suffix);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), []);
    if (key === 'drive') {
      await action('More');
      const picker = page.waitForEvent('filechooser');
      await page.locator('dialog button', { hasText: 'Check web export' }).tap();
      await (await picker).setFiles(join(work, key + suffix));
      await page.getByText('Web files checked', { exact: true }).waitFor();
      await action('Done');
    }
    const extract = (zip, dir) => execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir], { cwd: work });
    extract(input, key + '-source');
    for (const from of [input, key + '-source']) {
      const out = 'ci-' + from + suffix;
      exportGame(from, preset, out);
      assert.ok(expected.equals(readFileSync(join(work, out))), 'different bytes from ' + from);
    }
    console.log(preset, expected.length, 'identical bytes');
    if (key !== 'empty') {
      extract(key + suffix, key);
      if (key === 'drive') assert.ok(readFileSync(join(work, key, 'index.html'), 'utf8').includes('"grip":1.15'));
      exportGame(input, preset, key + '-folder');
      const root = join(work, key + '-folder');
      assert.equal(check(root).status, 0);
      renameSync(join(root, 'player.js'), join(root, 'Moved.js'));
      const broken = check(root);
      assert.equal(broken.status, 1);
      assert.ok(JSON.parse(broken.stdout).some((f) => f.path === 'player.js'));
      renameSync(join(root, 'Moved.js'), join(root, 'player.js'));
      assert.ok(
        readFileSync(join(work, key, 'index.html')).equals(
          readFileSync(join(work, key + '-folder', 'index.html')),
        ),
      );
    }
    if (key === 'drive') {
      const pkg = resolve('external/pit-kit/pit-kit.studio.json');
      await action('Extensions');
      const picker = page.waitForEvent('filechooser');
      await page.locator('dialog button', { hasText: 'Install extension' }).tap();
      await (await picker).setFiles(pkg);
      await Promise.all([page.waitForEvent('load'), action('Install')]);
      await action('Extensions');
      await page.locator('dialog button', { hasText: 'Set up a time trial' }).tap();
      await page.getByLabel('Event name').fill('High noon');
      await page.getByLabel('Time limit').fill('35');
      await shot('extension');
      await action('Save settings');
      await page.getByRole('button', { name: 'Edit Pit Kit' }).waitFor();
      await save('trial.fresnel.zip', () => action('Export'));
      await action('Publish game');
      await page.locator('dialog button', { hasText: 'Timed challenge' }).tap();
      await save('trial.zip', () => page.locator('dialog button.primary').tap());
      execFileSync(
        process.execPath,
        [
          cli,
          'export',
          'trial.fresnel.zip',
          '--extension',
          pkg,
          '--preset',
          'extension-pit-kit',
          '--out',
          'ci-trial.zip',
        ],
        { cwd: work, stdio: 'inherit' },
      );
      assert.ok(readFileSync(join(work, 'trial.zip')).equals(readFileSync(join(work, 'ci-trial.zip'))));
      extract('trial.zip', 'trial');
      const html = readFileSync(join(work, 'trial/index.html'), 'utf8');
      assert.ok(html.includes('High noon') && html.includes('data-limit="35"'));
      await action('Extensions');
      await Promise.all([
        page.waitForEvent('load'),
        page.locator('dialog button', { hasText: 'Remove Pit Kit' }).tap(),
      ]);
      await save('without.zip', () => action('Export'));
      assert.ok(readFileSync(join(work, 'trial.fresnel.zip')).equals(readFileSync(join(work, 'without.zip'))));
      console.log('Pit Kit installed, edited and exported identically. Removing it preserved the entire project.');
    }
    if (key === 'drive') {
      await action('More for Dashboard');
      await page.locator('dialog button', { hasText: 'Remove from the project' }).tap();
      await page.locator('#broken').waitFor();
      await action('Publish game');
      await action('Repair link');
      await page.locator('dialog button', { hasText: 'Bring it back' }).tap();
      await page.locator('#broken').waitFor({ state: 'detached' });
      await action('Publish game');
      await page.locator('dialog button', { hasText: 'Web page' }).waitFor();
      await action('Cancel');
      console.log('Preflight restored the missing dashboard');
    }
    const url =
      key === 'empty'
        ? pathToFileURL(join(work, key + suffix)).href
        : 'http://127.0.0.1:' + host.address().port + '/games/' + key + '/';
    if (key === 'walk') await page.setViewportSize({ width: 760, height: 390 });
    if (key === 'empty') await page.context().setOffline(true);
    console.log('Opening', key);
    await page.goto(url + (key === 'drive' ? '?backend=webgl' : ''));
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    assert.equal(await page.title(), name);
    assert.equal(await page.locator('h1').textContent(), name);
    if (key === 'walk') {
      const read = (path) => (existsSync(join(work, key, path)) ? readFileSync(join(work, key, path)) : null);
      assert.deepEqual(manifestProblems(JSON.parse(read('game.webmanifest')), read), []);
      const stored = (p) => p.waitForFunction(() => document.documentElement.dataset.offline === 'ready');
      await stored(page);
      assert.match(await page.locator('.app').textContent(), /Ready to play offline/);
      await shot('installable');
      await page.context().setOffline(true);
      await page.reload();
      await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
      await page.context().setOffline(false);

      // A new release arrives while the game is open: this window keeps its own, the next one opens the new one.
      const next = join(work, 'next.fresnel');
      extract(input, 'next.fresnel');
      const file = join(next, 'project.fresnel');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), name: 'Second edition' }));
      exportGame('next.fresnel', preset, 'next');
      rmSync(join(work, key), { recursive: true });
      renameSync(join(work, 'next'), join(work, key));
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
      await page.waitForFunction(() => document.documentElement.dataset.update === 'ready');
      assert.match(await page.locator('.app').textContent(), /update is ready/);
      assert.equal(await page.locator('h1').textContent(), name);
      const later = await context.newPage();
      await page.context().setOffline(true);
      await later.goto(url);
      assert.equal(await later.locator('h1').textContent(), 'Second edition');
      await later.close();
      console.log('Whole app, stored, opened without a network, updated while it was open');

      // A gamepad starts it and walks to the end.
      await page.evaluate(() => {
        const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
        window.pad = pad;
        navigator.getGamepads = () => [pad];
        pad.buttons[0].pressed = true;
      });
      await page.locator('#pad').waitFor();
      await page.waitForTimeout(1100);
      await shot(key);
      await page.evaluate(() => {
        pad.buttons[0].pressed = false;
        pad.buttons[9].pressed = true;
      });
      await page.locator('#hud [data-page=menu]').waitFor();
      await page.evaluate(() => (pad.buttons[9].pressed = false));
      await page.waitForTimeout(100);
      await page.evaluate(() => (pad.buttons[1].pressed = true));
      await page.locator('#hud [data-page=hud]').waitFor();
      await page.evaluate(() => ((pad.buttons[1].pressed = false), (pad.axes[1] = -1)));
      await page.getByText(/^FINISH · \d+\.\d S$/).waitFor();
      await page.evaluate(() => (navigator.getGamepads = () => []));
      assert.equal(await page.evaluate(() => window.escaped), undefined);
      await action('Play again');
      await page.locator('#pad').waitFor();
      await page.context().setOffline(false);
      console.log('walk: started, paused and finished with a gamepad, offline');
      continue;
    }
    await action('Play');
    await page.locator('#pad').waitFor();
    await page.waitForTimeout(1100);
    await shot(key);
    if (key === 'drive') {
      await page.locator('#hud button').first().tap();
      assert.ok(await page.locator('#pad').isHidden());
      await action('Resume');
    }
    const rect = await page.getByRole('button', { name: 'Forward' }).boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rect.x + 20, y: rect.y + 20 }],
    });
    await page.getByText(/^FINISH · \d+\.\d S$/).waitFor();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await action('Play again');
    await page.locator('#pad').waitFor();
    await page.context().setOffline(false);
    console.log(key, 'touch finish and replay');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  host.close();
  await studio.close();
  rmSync(work, { recursive: true, force: true });
}
