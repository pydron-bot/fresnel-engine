import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { build } from 'esbuild';
import { launchGpuBrowser } from './headless-gpu.mjs';
const work = mkdtempSync(join(tmpdir(), 'review-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview');
const cli = resolve(process.env.FRESNEL_CLI ?? 'dist/cli.mjs');
const run = (args, status = 0) => {
  const out = spawnSync(process.execPath, [cli, ...args], { cwd: work, encoding: 'utf8', maxBuffer: 16 << 20 });
  assert.equal(out.status, status, out.stderr + out.stdout.slice(0, 200));
  return out.stdout;
};
let studio, browser;
try {
  const outfile = join(work, 'fixture.mjs');
  await build({
    stdin: {
      contents: `
  export * from './tests/helpers/team';
  export * from './src/experimental/projectArchive';
  export * from './src/experimental/scene';
  export * from './examples/studio/team/review';
  export * from './examples/studio/team/library';
 `,
      resolveDir: process.cwd(),
    },
    tsconfig: 'tsconfig.examples.json',
    platform: 'node',
    target: 'node22',
    format: 'esm',
    bundle: true,
    outfile,
  });
  const { revisions, teamStore, box, snapshot, packLibrary, contents, writeProjectArchive } = await import(
    pathToFileURL(outfile)
  );
  const { base, ours, theirs, police } = await revisions();
  const write = async (name, source) => {
    const { blob } = await writeProjectArchive(source);
    writeFileSync(join(work, name), new Uint8Array(await blob.arrayBuffer()));
  };
  for (const [key, p] of Object.entries({ base, ours, theirs })) await write(key + '.zip', p.contents());
  const args = ['merge', 'base.zip', 'ours.zip', 'theirs.zip'];
  const pending = JSON.parse(run([...args, '--driver', '--json'], 1));
  assert.equal(pending.questions.length, 1);
  const choice = pending.questions[0].path + '=theirs';
  assert.match(choice, /reward=theirs/);
  await write('untouched.zip', ours.contents());
  assert.ok(readFileSync(join(work, 'ours.zip')).equals(readFileSync(join(work, 'untouched.zip'))));
  execFileSync('python3', ['-m', 'zipfile', '-e', 'ours.zip', 'ours'], { cwd: work });
  assert.deepEqual(JSON.parse(run(['diff', 'ours.zip', 'ours', '--json'])), []);
  run(['merge', 'base.zip', 'ours', 'theirs.zip', '--pick', choice, '--out', 'result.zip']);
  assert.match(run(['diff', 'ours.zip', 'result.zip']), /reward/);
  run([...args, '--pick', choice, '--driver']);
  assert.ok(readFileSync(join(work, 'ours.zip')).equals(readFileSync(join(work, 'result.zip'))));
  // A damaged or empty input, a file from elsewhere, and a question about a deleted file: the local file stays as it was.
  const intact = readFileSync(join(work, 'ours.zip'));
  const sent = readFileSync(join(work, 'theirs.zip'));
  writeFileSync(join(work, 'torn.zip'), sent.subarray(0, sent.length / 2));
  writeFileSync(join(work, 'empty.zip'), '');
  await write('elsewhere.zip', (await teamStore().create('Elsewhere')).contents());
  const nasty = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';
  await theirs.commit('Names', async (d) => {
    d.rename(police, nasty);
    d.set({ name: nasty });
    await d.add('scene', nasty, { version: 1, nodes: [{ ...box('n'), name: nasty }] });
  });
  await write('nasty.zip', theirs.contents());
  const tidy = await teamStore().add(base.contents());
  await tidy.commit('Tidy', (d) => d.remove(police));
  await write('tidy.zip', tidy.contents());
  for (const [files, status] of [
    [['base.zip', 'ours.zip', 'torn.zip'], 2],
    [['empty.zip', 'ours.zip', 'theirs.zip'], 2],
    [['base.zip', 'ours.zip', 'tidy.zip'], 1],
    [['base.zip', 'ours.zip', 'missing.zip'], 2],
  ]) {
    run(['merge', ...files, '--driver'], status);
    assert.ok(readFileSync(join(work, 'ours.zip')).equals(intact), files.join(' '));
  }
  assert.match(run(['merge', 'base.zip', 'ours.zip', 'tidy.zip'], 1), /Police variant was changed in this project and deleted/);
  // One switch for every open question, also for those that an answer leads to. Terminal codes in names stay text.
  run(['merge', 'base.zip', 'ours.zip', 'tidy.zip', '--rest', 'sideways'], 2);
  run(['merge', 'base.zip', 'untouched.zip', 'theirs.zip', '--rest', 'theirs', '--out', 'rest.zip']);
  assert.deepEqual(JSON.parse(run(['diff', 'rest.zip', 'result.zip', '--json'])), []);
  const loud = await teamStore().add(base.contents());
  await loud.commit('Loud', (d) => d.add('scene', 'Loud', { version: 1, nodes: [{ ...box('n'), name: '\u001b[2JGone\nNo changes.' }] }));
  await write('loud.zip', loud.contents());
  assert.doesNotMatch(run(['diff', 'base.zip', 'loud.zip']), /\u001b|^No changes/m);
  console.log('Git driver preserves conflicted file. Resolved folder and archive agree.');
  const big = await teamStore().create('Grove');
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ ...box('n' + i), name: 'Tree ' + i }));
  let doc = '';
  await big.commit('Plant', async (d) => {
    doc = await d.add('scene', 'Grove', { version: 1, nodes });
  });
  for (const [name, x, z] of [
    ['forest', 0, 0],
    ['east', 2, 0],
    ['north', 0, -1],
    ['west', -3, 0],
  ]) {
    await big.commit('Move', async (d) =>
      d.write(doc, { version: 1, nodes: nodes.map((n) => ({ ...n, position: [x, 0, z] })) }),
    );
    await write(name + '.zip', big.contents());
  }
  for (const [p, version] of [
    [base, '1.0.0'],
    [theirs, '2.0.0'],
  ]) {
    const pack = await packLibrary(await snapshot(p.contents()), [police], version);
    await write(version + '.zip', contents(pack, [p.contents()]));
  }
  const models = await teamStore().create('Workshop');
  const bytes = (name) => new Uint8Array(readFileSync('examples/public/studio-samples/' + name + '.glb')).buffer;
  let model;
  await models.commit('Add', async (d) => {
    model = await d.addAsset('model', 'Display', bytes('trail-windmill'), 'glb');
  });
  await write('old.zip', models.contents());
  await models.commit('Replace', (d) => d.replaceAsset(model, bytes('rally'), 'glb'));
  await write('new.zip', models.contents());
  studio = prod
    ? await preview({ configFile: 'vite.config.ts', preview: { host: '127.0.0.1', port: 0 } })
    : await createServer({
        configFile: 'vite.config.ts',
        cacheDir: 'node_modules/.vite-team',
        logLevel: 'error',
        server: { host: '127.0.0.1', port: 0, hmr: false },
      });
  if (!prod) await studio.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 760 } : { width: 1180, height: 800 },
      hasTouch: phone,
      isMobile: phone,
    });
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(40000);
    page.on('pageerror', (e) => {
      console.log(e);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 240));
    });
    const tap = (loc) => (phone ? loc.tap() : loc.click());
    const act = (name) => tap(page.getByRole('button', { name, exact: true }));
    const choose = (name) => tap(page.locator('dialog[open]').last().locator('button', { hasText: name }).first());
    const shot = async (name) => {
      if (shots)
        await page.screenshot({
          path: join(shots, 'team-' + (phone ? 'phone' : 'desktop') + '-' + name + '.png'),
        });
    };
    const upload = async (name, op) => {
      const pending = page.waitForEvent('filechooser');
      await op();
      await (await pending).setFiles(join(work, name));
    };
    const open = async (name) => {
      await page.goto(studio.resolvedUrls.local[0] + 'studio/home.html');
      await upload(name, () => tap(page.locator('#project-import')));
      await page.waitForURL('**/project.html?id=p-*');
    };
    const archive = (name) => upload(name, () => choose('Open archive'));
    const apply = async (name) => {
      await act(name);
      await page.locator('body:not(.busy) #actions button').first().waitFor();
    };
    const exported = async (name, expected) => {
      const pending = page.waitForEvent('download');
      await act('Export');
      await (await pending).saveAs(join(work, name));
      assert.deepEqual(JSON.parse(run(['diff', name, expected, '--json'])), []);
    };
    await open('untouched.zip');
    await act('Teamwork');
    await choose('Merge into');
    await archive('base.zip');
    await archive('theirs.zip');
    await page.getByText(/Which version.*reward/).waitFor();
    await shot('question');
    await act('Try theirs');
    const frame = page.frameLocator('iframe');
    const play = (name) => tap(frame.getByRole('button', { name, exact: true }));
    await choose('Relay');
    await play('Play');
    await play('Skip');
    await play('Straight to the relay');
    await frame.getByText(/\+550/).waitFor();
    await act('Back to review');
    await act('Use theirs');
    await page.getByText('Apply merge', { exact: true }).waitFor();
    await page.getByText('patrol', { exact: true }).waitFor();
    await page.getByText('amber', { exact: true }).waitFor();
    await page.getByText(/equipment.*bar changed/i).waitFor();
    await shot('review');
    await apply('Apply merge');
    await exported('merged.zip', 'result.zip');
    await act('Teamwork');
    await choose('Compare versions');
    await choose('Before Merge projects');
    await choose('Current project');
    await page.getByText(/equipment.*bar changed/i).waitFor();
    await act('Cancel');
    await tap(page.getByRole('button', { name: 'Undo: Merge projects' }));
    await exported('undo.zip', 'untouched.zip');
    console.log(phone ? 'Phone' : 'Desktop', 'trial, merge, compare restore point and undo agree with CLI');
    // Names from somebody else's project are text, and another tab's save is never overwritten.
    await act('Teamwork');
    await choose('Merge into');
    await archive('base.zip');
    await archive('nasty.zip');
    await page.getByText(/Which version.*reward/).waitFor();
    await act('Use ours');
    await page.getByText('Apply merge', { exact: true }).waitFor();
    await page.getByText('<img src=x').first().waitFor();
    await shot('names');
    const other = await context.newPage();
    await other.goto(page.url());
    await other.getByRole('button', { name: 'Redo: Merge projects' }).click();
    await other.getByRole('button', { name: 'Undo: Merge projects' }).waitFor();
    await other.close();
    await act('Apply merge');
    await page.getByText(/Another tab changed this project/).waitFor();
    await tap(page.getByRole('button', { name: 'Undo: Merge projects' }));
    await page.locator('body:not(.busy) #actions button').first().waitFor();
    await exported('undone.zip', 'untouched.zip');
    await act('Teamwork');
    await choose('Merge into');
    await archive('base.zip');
    await archive('nasty.zip');
    await act('Use ours');
    await apply('Apply merge');
    await act('Teamwork');
    await act('Cancel');
    assert.equal(await page.evaluate(() => window.pwned), undefined);
    await tap(page.getByRole('button', { name: 'Undo: Merge projects' }));
    await exported('undone.zip', 'untouched.zip');
    // A prefab the other person deleted: keep it here.
    await act('Teamwork');
    await choose('Merge into');
    await archive('base.zip');
    await archive('tidy.zip');
    await page.getByText(/deleted in the incoming one/).waitFor();
    await shot('deleted');
    await act('Use ours');
    await page.getByText('No changes.').waitFor();
    await act('Cancel');
    await act('Stop');
    if (phone) {
      await act('Teamwork');
      await choose('Compare versions');
      await archive('old.zip');
      await archive('new.zip');
      const show = page.getByRole('button', { name: 'Show model' });
      await tap(show.first());
      await tap(show.last());
      await page.waitForFunction(
        () =>
          document.querySelectorAll('.teamPair img').length === 2 &&
          [...document.querySelectorAll('.teamPair img')].every((i) => i.naturalWidth > 0),
      );
      await shot('models');
      await act('Cancel');
      await open('east.zip');
      for (const version of ['1.0.0', '2.0.0']) {
        await act('Teamwork');
        await choose('Install or update');
        await archive(version + '.zip');
        await page.getByText('Apply library', { exact: true }).waitFor();
        if (version === '2.0.0') await shot('update');
        await apply('Apply library');
      }
      await tap(page.getByRole('button', { name: 'Undo: Apply library' }));
      await page.getByText(/Radio patrol · 1.0.0/).waitFor();
      await act('Teamwork');
      await choose('Compare versions');
      await archive('forest.zip');
      await archive('east.zip');
      await page.getByText('5000 changes', { exact: true }).waitFor();
      const ms = Number(await page.locator('.teamReview').getAttribute('data-ms'));
      console.log('5000 changes in', ms, 'ms');
      assert.ok(ms > 0 && ms < 1000);
      await act('Cancel');
      await act('Teamwork');
      await choose('Merge into');
      await archive('forest.zip');
      await page.evaluate(() => {
        window.framesWhileMerging = 0;
        const tick = () => {
          if (!document.querySelector('.teamReview')) {
            window.framesWhileMerging++;
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });
      await archive('north.zip');
      await page.getByText('Apply merge', { exact: true }).waitFor();
      const frames = await page.evaluate(() => window.framesWhileMerging);
      console.log('5000-object merge, frames during review', frames);
      assert.ok(frames > 2);
      await apply('Apply merge');
      // Both moved every tree: one answer can settle all of it, and be taken back.
      await act('Teamwork');
      await choose('Merge into');
      await archive('forest.zip');
      await archive('west.zip');
      await page.getByText('Question 1 of 5000', { exact: true }).waitFor();
      await shot('many');
      await act('Use ours');
      await page.getByText('Question 2 of 5000', { exact: true }).waitFor();
      await act('Use theirs for all 4999');
      await page.getByText('4999 changes', { exact: true }).waitFor();
      await act('Previous answer');
      await page.getByText('Question 2 of 5000', { exact: true }).waitFor();
      await act('Use theirs for all 4999');
      await apply('Apply merge');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser?.close();
  await studio?.close();
  rmSync(work, { recursive: true, force: true });
}
