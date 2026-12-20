import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const server = await createServer({
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
  server: { hmr: false, host: '127.0.0.1', port: 0 },
});
const gpu = process.argv.includes('--webgpu');
let browser;
try {
  await server.listen();
  browser = await chromium.launch(
    gpu || process.argv.includes('--vulkan')
      ? {
          headless: false,
          args: [
            '--use-angle=vulkan',
            '--enable-features=Vulkan,VulkanFromANGLE',
            '--disable-features=Vaapi,VaapiVideoDecoder',
          ],
        }
      : { args: ['--enable-unsafe-swiftshader'] },
  );
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text());
      errors.push(m.text());
    }
  });
  page.on('dialog', (d) => d.accept());
  await page.goto(server.resolvedUrls.local[0] + '?sample=signals&fresneldev' + (gpu ? '' : '&webgl'));
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Signals'));
  const backend = await page.getAttribute('#perf', 'data-backend');
  assert.equal(backend, gpu ? 'WebGPU' : 'WebGL 2');
  const proof = process.env.STUDIO_PROOF;
  if (proof) {
    await page.waitForTimeout(700);
    await page.screenshot({ path: proof + '-gate.png' });
  }
  const before = await page.locator('canvas').screenshot();
  await page.tap('#inspectTab');
  if (proof) await page.screenshot({ path: proof + '-shader.png' });
  const field = (name) => page.getByLabel(name, { exact: true });
  await field('Stripes Scale').fill('7');
  await page.tap('#inspectTab');
  const after = await page.locator('canvas').screenshot();
  assert.ok(!before.equals(after), 'Expected live scale preview');
  await page.tap('#inspectTab');
  await field('Finish Input').selectOption('Finish');
  assert.ok(await page.isDisabled('#graphApply'));
  assert.match(await page.textContent('.shader output'), /cycle/);
  await field('Finish Input').selectOption('Stripes');
  await field('New shader node').selectOption('checker');
  await page.tap('#graphAdd');
  await field('Paint Mask').selectOption('checker1');
  const rejectOnce = () =>
    page.evaluate(() => {
      const renderer = window.__fresnelPipeline.renderer;
      const compile = renderer.compileAsync;
      renderer.compileAsync = async function () {
        this.compileAsync = compile;
        throw Error('Injected compiler failure');
      };
    });
  await rejectOnce();
  await page.tap('#graphApply');
  await page.waitForFunction(() =>
    document.querySelector('.shader output').textContent.includes('Injected compiler failure'),
  );
  assert.equal(await field('Paint Mask').inputValue(), 'checker1');
  assert.doesNotMatch(await page.textContent('#save'), /\*/);
  await page.tap('#graphApply');
  await page.waitForFunction(
    () =>
      document.querySelector('#msg').textContent.includes('Applied shader graph') ||
      document.querySelector('.shader output').classList.contains('invalid'),
  );
  assert.equal(await page.textContent('#msg'), 'Applied shader graph', await page.textContent('.shader output'));
  await page.tap('#undo');
  assert.equal(await field('Paint Mask').inputValue(), 'Stripes');
  await page.tap('#redo');
  assert.equal(await field('Paint Mask').inputValue(), 'checker1');
  const [preset] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export preset' }).tap(),
  ]);
  const file = await preset.path();
  await rejectOnce();
  await page.setInputFiles('#props input[type=file]', file);
  await page.waitForFunction(() =>
    document.querySelector('#msg').textContent.includes('Injected compiler failure'),
  );
  assert.equal(await field('Material preset').inputValue(), '');
  await page.setInputFiles('#props input[type=file]', file);
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Imported preset'));
  assert.equal(await field('Material preset').inputValue(), 'Door');
  await page.tap('#undo');
  assert.equal(await field('Material preset').inputValue(), '');
  await page.tap('#ruleAdd');
  if (proof) await page.screenshot({ path: proof + '-actions.png' });
  await page.tap('#ruleApply');
  assert.match(await page.textContent('.rule output'), /last action/);
  await page.selectOption('#ruleAction3', 'tint');
  await page.selectOption('#ruleAction4', 'open');
  await field('Wait 5 seconds').fill('0.25');
  await page.tap('#ruleApply');
  const save = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.tap('#save')]);
    return await file.path();
  };
  const path = await save();
  const scene = JSON.parse(await readFile(path, 'utf8'));
  const door = scene.nodes.find((n) => n.id === 'Door');
  assert.equal(door.surface.shader.nodes[3].mask, 'checker1');
  assert.equal(door.rule.then.at(-1).seconds, 0.25);
  await page.tap('#new');
  await page.setInputFiles('#file', path);
  await page.waitForFunction(() => document.querySelector('#msg').textContent.startsWith('Opened'));
  await page.tap('#play');
  await page.waitForFunction(() => document.querySelector('#hud').textContent.includes('Actions 8'));
  await page.tap('#stop');
  assert.deepEqual(JSON.parse(await readFile(await save(), 'utf8')), scene);
  assert.deepEqual(errors, []);
  console.log(backend, 'Signals graph edit, validation, undo, rule sequence, export, reload and Play passed');
} finally {
  await browser?.close();
  await server.close();
}
