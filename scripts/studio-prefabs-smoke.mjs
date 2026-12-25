/**
 * Prefabs in Studio's workspace when things go wrong: quick hands, a reload in the middle, two tabs, a deleted prefab, a
 * loop, components this Studio doesn't know, and a project taken to another browser. Every case starts from its own
 * project and leaves the others alone, so one failure doesn't hide the next. ONLY=<part of a name> runs a few.
 */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { join } from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';

const server = await createServer({
  configFile: 'vite.config.ts',
  cacheDir: 'node_modules/.vite-prefabs',
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const failed = [];
let browser, base;

/** A page with the workspace open, and the few things a person does in it. */
async function hands(context, address) {
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const me = {
    page,
    errors,
    btn,
    /** Nothing more to save. A refusal the case expects is told apart by `refused`. */
    async ready(refused = false) {
      const state = await page.waitForFunction(() => {
        const text = document.getElementById('saved').textContent;
        return !document.querySelector('dialog.sheet') && !document.body.hasAttribute('aria-busy') && ['✓ Saved', 'Check console'].includes(text) && text;
      });
      const log = await page.locator('#logs').innerText();
      assert.equal(await state.jsonValue(), refused ? 'Check console' : '✓ Saved', log);
    },
    async press(name) {
      await btn(name).click();
    },
    async open(name) {
      await page.selectOption('#docs', { label: name });
      await me.ready();
      await me.panel('inspector');
    },
    /** Bring up a panel, which on a phone is a drawer. */
    async panel(id) {
      if (!(await page.locator('#' + id).isVisible())) await page.locator(`[data-for=${id}]`).click();
    },
    async row(name, nth = 0) {
      await me.panel('tree');
      await page.locator('#rows button', { hasText: name }).nth(nth).click();
      await me.panel('inspector');
    },
    value: (name) => page.getByLabel(name, { exact: true }).inputValue(),
    async set(name, value) {
      const input = page.getByLabel(name, { exact: true });
      await input.fill(value);
      await input.press('Enter');
      await me.ready();
    },
    async choose(text) {
      await page.locator('.sheet button', { hasText: text }).first().click();
    },
    async shot(name) {
      if (shots) await page.screenshot({ path: join(shots, name + '.png') });
    },
  };
  await page.goto(address);
  await me.ready();
  return me;
}

/** Make a project through the same store the workspace uses. `make` runs in the page and returns what the case needs. */
async function project(context, make) {
  const page = await context.newPage();
  await page.goto(base + 'studio/home.html');
  const made = await page.evaluate(async (source) => {
    const [{ IndexedProjectBackend, EntityEditor, projectRef }, { workspaceStore }, { studioTypes, fleetWorkshop }] = await Promise.all([
      import('/@fs' + source.engine),
      import('/studio/project/kinds.ts'),
      import('/studio/project/components.ts'),
    ]);
    const store = workspaceStore(new IndexedProjectBackend());
    const project = await store.create('Yard');
    const editor = new EntityEditor(project, studioTypes);
    const out = await new Function('return ' + source.make)()({ project, editor, studioTypes, fleetWorkshop, projectRef });
    return { id: project.id, ...out };
  }, { engine: join(process.cwd(), 'src/experimental/index.ts'), make: make.toString() });
  await page.close();
  return { ...made, url: `${base}studio/shell.html?id=${made.id}&doc=${made.doc ?? ''}` };
}
/** A scene with one car, and a prefab of it placed twice: `Street`, `Car`. */
const yard = async ({ editor }) => {
  const ids = {};
  await editor.edit('A yard', async (edit) => {
    const car = await edit.create('Car');
    ids.car = car.id;
    ids.root = car.add('Car', { components: { vehicle: {}, paint: {}, transform: {} } });
    ids.roof = car.add('Roof box', { parent: ids.root, components: { block: { size: [1, 0.3, 1.4] }, transform: { position: [0, 1.3, 0] } } });
    const street = await edit.create('Street', 'Scenes');
    ids.one = street.place(car.id, { name: 'One' });
    ids.two = street.place(car.id, { name: 'Two' });
    street.set(ids.two, 'transform.position', [3, 0, 0]);
    ids.doc = street.id;
  });
  return ids;
};
const read = (me, id) =>
  me.page.evaluate(
    async ([engine, project, id]) => {
      const { IndexedProjectBackend } = await import('/@fs' + engine);
      const { workspaceStore } = await import('/studio/project/kinds.ts');
      return (await workspaceStore(new IndexedProjectBackend()).open(project)).project.read(id);
    },
    [join(process.cwd(), 'src/experimental/index.ts'), new URL(me.page.url()).searchParams.get('id'), id],
  );

const cases = {
  async 'every arrow key counts, also while the last one is being saved'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.row('One');
    await me.page.focus('#canvas');
    for (let i = 0; i < 9; i++) await me.page.keyboard.press('ArrowRight', { delay: 1 });
    await me.ready();
    assert.equal(await me.value('Position X'), '2.25');
  },

  async 'what is typed next is not thrown away by the save before it'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.row('One');
    await me.page.getByLabel('Position X', { exact: true }).fill('4');
    await me.page.keyboard.press('Tab');
    await me.page.keyboard.type('1.5', { delay: 40 });
    await me.page.waitForTimeout(700);
    await me.page.keyboard.press('Enter');
    await me.ready();
    assert.deepEqual([await me.value('Position X'), await me.value('Position Y')], ['4', '1.5']);
    // Two fields of one value, faster than a save.
    await me.page.evaluate(() => {
      for (const [axis, value] of [['X', '6'], ['Z', '-2']]) {
        const input = document.querySelector(`[aria-label="Position ${axis}"]`);
        input.value = value;
        input.dispatchEvent(new Event('change'));
      }
    });
    await me.ready();
    assert.deepEqual([await me.value('Position X'), await me.value('Position Y'), await me.value('Position Z')], ['6', '1.5', '-2']);
  },

  async 'what is typed goes into the document it was typed in, or says that it can’t'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url), other = await hands(context, p.url);
    await me.page.bringToFront();
    await me.row('One');
    await me.set('Body colour hex', 'FB2');
    assert.equal(await me.value('Body colour hex'), '#ffbb22');
    // On to another document while the field still has the focus.
    await me.page.getByLabel('Grip', { exact: true }).fill('1.07');
    await me.open('Car');
    assert.equal(await me.value('Grip'), '1');
    await me.open('Street');
    await me.row('One');
    assert.equal(await me.value('Grip'), '1.07');
    // The document goes away under somebody's hands.
    await me.open('Car');
    await me.page.getByLabel('Grip', { exact: true }).fill('1.2');
    await other.page.evaluate(
      async ([engine, project, id]) => {
        const { IndexedProjectBackend } = await import('/@fs' + engine);
        const { workspaceStore } = await import('/studio/project/kinds.ts');
        await (await workspaceStore(new IndexedProjectBackend()).open(project)).project.commit('Remove', (d) => d.remove(id));
      },
      [join(process.cwd(), 'src/experimental/index.ts'), p.id, p.car],
    );
    await me.page.getByText('“Car” was taken out of the project in another tab.').first().waitFor({ state: 'attached' });
    await me.page.locator('#logs').getByText('That document is not in the project.').first().waitFor({ state: 'attached' });
    await me.ready(true);
    assert.equal(await me.page.locator('#docs option:checked').innerText(), 'Street');
  },

  async 'a button pressed right after typing still answers'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.row('One');
    const { mouse } = me.page, slow = async (name) => {
      const target = me.btn(name);
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await mouse.down();
      await me.page.waitForTimeout(500); // Long enough for the save of what was typed.
      await mouse.up();
    };
    await me.page.getByLabel('Grip', { exact: true }).fill('0.95');
    await slow('Rear wing');
    await me.ready();
    assert.equal(await me.value('Grip'), '0.95');
    assert.equal(await me.btn('Rear wing').getAttribute('aria-pressed'), 'true');
  },

  async 'another tab’s change arrives under the hands of somebody typing'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url), other = await hands(context, p.url);
    await me.page.bringToFront();
    await me.row('One');
    const name = me.page.getByLabel('Local name', { exact: true });
    await name.click();
    await name.press('End');
    await me.page.keyboard.type(' of f');
    await other.row('Two');
    await other.set('Grip', '1.2');
    await me.page.waitForFunction(() => document.querySelector('#undo').title.includes('Grip'));
    await me.ready();
    await me.page.keyboard.type('our');
    assert.equal(await name.inputValue(), 'One of four');
    await me.page.keyboard.press('Enter');
    await me.ready();
    await me.page.locator('#rows button', { hasText: 'One of four' }).waitFor({ state: 'attached' });
    // The car both use, changed in the other tab, is there without a reload.
    await other.press('Open prefab');
    await other.ready();
    await other.panel('inspector');
    await other.set('Body colour hex', '#22aa55');
    await me.page.waitForFunction(() => document.querySelector('[aria-label="Body colour hex"]')?.value === '#22aa55');
    await me.row('Two');
    assert.equal(await me.value('Grip'), '1.2');
    // Undo here takes back what the other tab did last, and both see it.
    await me.press('Undo');
    await me.ready();
    assert.equal(await me.value('Body colour hex'), '#ef6235');
    await other.page.waitForFunction(() => document.querySelector('[aria-label="Body colour hex"]')?.value === '#ef6235');
  },

  async 'a prefab from a selection, placed three times, keeps its place in the scene to itself'({ context }) {
    const p = await project(context, async ({ editor }) => {
      const ids = {};
      await editor.edit('A car', async (edit) => {
        const street = await edit.create('Street', 'Scenes');
        ids.doc = street.id;
        const car = street.add('Van', { components: { vehicle: {}, paint: {}, transform: { position: [6, 0, 2], yaw: 90 } } });
        street.add('Crate', { parent: car, components: { block: {}, transform: { position: [0, 1.3, 0] } } });
      });
      return ids;
    });
    const me = await hands(context, p.url);
    await me.row('Van');
    await me.press('Make prefab');
    await me.press('Create');
    await me.ready();
    assert.deepEqual([await me.value('Position X'), await me.value('Position Z'), await me.value('Heading')], ['6', '2', '90']);
    for (let i = 0; i < 3; i++) {
      await me.panel('inspector');
      await me.press('Place prefab');
      await me.choose('Van prefab');
      await me.ready();
    }
    assert.equal(await me.page.locator('#rows button', { hasText: 'Van' }).count(), 4);
    await me.shot('prefab-three');
    await me.panel('inspector');
    await me.press('Open prefab');
    await me.ready();
    await me.panel('inspector');
    assert.deepEqual([await me.value('Position X'), await me.value('Position Z'), await me.value('Heading')], ['0', '0', '0']);
    // The base changes, and every place follows but the one that said otherwise.
    await me.open('Street');
    await me.row('Van');
    await me.set('Body colour hex', '#112233');
    await me.press('Open prefab');
    await me.ready();
    await me.panel('inspector');
    await me.set('Body colour hex', '#ffbf24');
    await me.set('Grip', '1.25');
    await me.open('Street');
    const colours = [], grips = [];
    for (let i = 0; i < 4; i++) {
      await me.row('Van', i);
      colours.push(await me.value('Body colour hex'));
      grips.push(await me.value('Grip'));
    }
    assert.deepEqual(colours.sort(), ['#112233', '#ffbf24', '#ffbf24', '#ffbf24']);
    assert.deepEqual(grips, ['1.25', '1.25', '1.25', '1.25']);
  },

  async 'a change goes up, a child comes out and back, and undo takes all of it back'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.row('One');
    await me.set('Body colour hex', '#101010');
    await me.set('Grip', '0.9');
    await me.press('Revert Grip');
    await me.ready();
    assert.equal(await me.value('Grip'), '1');
    await me.press('Apply Body colour to prefab');
    await me.press('Apply change');
    await me.ready();
    await me.row('Two');
    assert.equal(await me.value('Body colour hex'), '#101010');
    await me.press('Undo');
    await me.ready();
    await me.row('Two');
    assert.equal(await me.value('Body colour hex'), '#ef6235');
    await me.row('One');
    assert.equal(await me.value('Body colour hex'), '#101010');
    // A child that is taken out here is named, not numbered.
    await me.row('Roof box');
    await me.press('Delete');
    await me.press('Delete entity');
    await me.ready();
    await me.row('One');
    await me.page.getByText('Removed here · Roof box').waitFor();
    await me.press('Restore Roof box');
    await me.ready();
    assert.equal(await me.page.locator('#rows button', { hasText: 'Roof box' }).count(), 2);
    // A local name is a change like any other.
    await me.row('One');
    await me.set('Local name', '');
    await me.page.locator('#rows button', { hasText: 'Car' }).first().waitFor({ state: 'attached' });
    assert.equal(await me.page.getByLabel('Local name', { exact: true }).getAttribute('placeholder'), 'Car');
    // A component taken out of the prefab goes everywhere, and comes back everywhere.
    await me.open('Car');
    await me.press('Remove Paint');
    await me.press('Remove component');
    await me.ready();
    await me.open('Street');
    await me.row('Two');
    assert.equal(await me.page.getByLabel('Body colour hex', { exact: true }).count(), 0);
    await me.press('Undo');
    await me.ready();
    await me.open('Street');
    await me.row('Two');
    assert.equal(await me.value('Body colour hex'), '#ef6235');
  },

  async 'a prefab in a prefab passes changes on one level at a time'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.open('Car');
    await me.row('Roof box');
    await me.press('Make prefab');
    await me.press('Create');
    await me.ready();
    await me.panel('inspector');
    await me.press('Open prefab');
    await me.ready();
    await me.panel('inspector');
    await me.set('Size X', '0.8');
    await me.open('Street');
    for (const nth of [0, 1]) {
      await me.row('Roof box', nth);
      assert.deepEqual([await me.value('Size X'), await me.value('Position Y')], ['0.8', '1.3']);
    }
    await me.row('Roof box', 0);
    await me.set('Size Y', '0.6');
    await me.shot('prefab-nested');
    await me.press('Apply Size to prefab');
    await me.page.getByText('Update Car?').waitFor();
    await me.press('Apply change');
    await me.ready();
    await me.row('Roof box', 1);
    assert.equal(await me.value('Size Y'), '0.6');
    await me.open('Roof box prefab');
    assert.equal(await me.value('Size Y'), '0.3');
    await me.open('Car');
    await me.row('Roof box');
    await me.btn('Revert Size').waitFor();
    await me.press('Undo');
    await me.ready();
    await me.open('Car');
    await me.row('Roof box');
    assert.equal(await me.value('Size Y'), '0.3');
  },

  async 'two tabs save the same scene at once, and both versions are there'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url), other = await hands(context, p.url);
    await me.row('One');
    await other.row('Two');
    // The other tab hears of nothing until it has made its own change.
    await other.page.evaluate(() => {
      window.held = navigator.locks.request('fresnel-project:' + new URLSearchParams(location.search).get('id'), () => new Promise((go) => (window.letGo = go)));
    });
    const change = (tab, name, value) =>
      tab.page.evaluate(([name, value]) => {
        const input = document.querySelector(`[aria-label="${name}"]`);
        input.value = value;
        input.dispatchEvent(new Event('change'));
      }, [name, value]);
    await change(me, 'Grip', '1.21');
    await change(other, 'Grip', '0.81');
    await me.page.waitForTimeout(400);
    await other.page.evaluate(() => window.letGo());
    await Promise.all([me.ready(), other.ready()]);
    const warned = (await me.page.locator('#notice').innerText()) + (await other.page.locator('#notice').innerText());
    assert.match(warned, /Both versions (were )?saved/);
    const streets = await me.page.locator('#docs option').evaluateAll((all) => all.filter((o) => o.label.startsWith('Street')).map((o) => o.value));
    assert.equal(streets.length, 2);
    const grips = [];
    for (const id of streets) for (const e of Object.values((await read(me, id)).entities)) grips.push(e.changes['.']?.components?.vehicle?.grip);
    assert.deepEqual(grips.filter(Boolean).sort(), [0.81, 1.21]);
  },

  async 'a reload in the middle loses nothing that was typed'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    me.page.on('dialog', (d) => void d.accept());
    await me.row('One');
    const grip = me.page.getByLabel('Grip', { exact: true });
    await grip.click();
    await grip.fill('1.11');
    // Away to another app or tab, which on a phone may be the end of the page.
    await me.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await me.ready();
    await me.page.reload();
    await me.ready();
    await me.row('One');
    assert.equal(await me.value('Grip'), '1.11');
    // Killed in the middle of a save: the project is as before or as after, and says which.
    await grip.fill('1.22');
    await grip.press('Enter');
    await me.page.close();
    const again = await hands(context, p.url);
    await again.row('One');
    assert.ok(['1.11', '1.22'].includes(await again.value('Grip')));
    await again.set('Grip', '1.05');
    assert.deepEqual(again.errors, []);
  },

  async 'a component this Studio does not know is shown, kept and carried along'({ context }) {
    const p = await project(context, async ({ project }) => {
      const e = (n) => 'e-' + String(n).repeat(16).slice(0, 16), siren = { pattern: 'yelp', lamps: { left: 3 } };
      const doc = { format: 'fresnel-entities-v1', versions: { siren: 7, paint: 1, transform: 1, block: 1 }, entities: { [e('a')]: { name: 'Tower', parent: null, order: 1, components: { siren, paint: {}, block: {}, transform: {} } } } };
      let id;
      await project.commit('From a newer Studio', async (d) => void (id = await d.add('entities', 'Street', doc, { folder: 'Scenes' })));
      return { doc: id, siren };
    });
    const me = await hands(context, p.url);
    await me.row('Tower');
    await me.page.getByText('siren', { exact: true }).waitFor();
    await me.page.getByText('This Studio doesn’t know this component. It is kept as it is.').waitFor();
    await me.shot('prefab-unknown');
    await me.set('Body colour hex', '#445566');
    await me.press('Make prefab');
    await me.press('Create');
    await me.ready();
    await me.press('Open prefab');
    await me.ready();
    await me.panel('inspector');
    const prefab = await read(me, new URL(me.page.url()).searchParams.get('doc'));
    assert.equal(prefab.versions.siren, 7);
    assert.deepEqual(Object.values(prefab.entities)[0].components.siren, p.siren);
    await me.open('Street');
    await me.press('Unpack');
    await me.press('Unpack instance');
    await me.ready();
    assert.deepEqual(Object.values((await read(me, p.doc)).entities)[0].components.siren, p.siren);
  },

  async 'a document from a newer Studio says so, and is never mixed up with the one before'({ context }) {
    const p = await project(context, async ({ project, editor }) => {
      const ids = {};
      await editor.edit('Now', async (edit) => {
        const street = await edit.create('Street', 'Scenes');
        ids.doc = street.id;
        street.add('Van', { components: { vehicle: {}, transform: {} } });
      });
      const later = { format: 'fresnel-entities-v1', versions: { vehicle: 2 }, entities: { 'e-aaaaaaaaaaaaaaaa': { name: 'Truck', parent: null, order: 1, components: { vehicle: { axles: 3 } } } } };
      // As it comes out of an archive written by a later version: the check of this one would refuse to save it.
      const kind = project.store.kinds.documents.get('entities'), check = kind.check;
      project.store.kinds.documents.set('entities', { ...kind, check() {} });
      await project.commit('Later', async (d) => void (ids.later = await d.add('entities', 'Truck', later)));
      project.store.kinds.documents.set('entities', { ...kind, check });
      return ids;
    });
    const me = await hands(context, p.url);
    await me.row('Van');
    await me.page.selectOption('#docs', { label: 'Truck' });
    await me.page.getByRole('heading', { name: 'Truck can’t be shown' }).waitFor();
    await me.shot('prefab-later');
    assert.equal(await me.page.locator('#canvas').isVisible(), false);
    assert.equal(await me.page.locator('#rows button').count(), 0);
    assert.equal(await me.btn('▶ Play').isDisabled(), true);
    assert.match(await me.page.locator('#view').innerText(), /newer/);
    await me.open('Street');
    await me.row('Van');
    await me.set('Grip', '1.1');
    assert.deepEqual((await read(me, p.later)).entities['e-aaaaaaaaaaaaaaaa'].components.vehicle, { axles: 3 });
  },

  async 'a prefab inside itself is refused, and one that two tabs made can be mended'({ context }) {
    const p = await project(context, async ({ project, editor }) => {
      const ids = {}, tab = new editor.constructor((await project.store.open(project.id)).project, editor.types);
      await editor.edit('Two', async (edit) => {
        const a = await edit.create('Shed'), b = await edit.create('Crate');
        Object.assign(ids, { doc: a.id, b: b.id, rootA: a.add('Shed', { components: { block: {}, transform: {} } }), rootB: b.add('Crate', { components: { block: {}, transform: {} } }) });
      });
      await tab.project.refresh();
      await editor.edit('One way', (e) => void e.open(ids.doc).place(ids.b, { parent: ids.rootA }));
      await tab.edit('And back', (e) => void e.open(ids.b).place(ids.doc, { parent: ids.rootB }));
      return ids;
    });
    const me = await hands(context, p.url);
    await me.page.getByText('is inside itself').first().waitFor({ state: 'attached' });
    await me.row('Shed');
    await me.set('Size X', '2');
    await me.row('Crate');
    await me.press('Delete');
    await me.press('Delete entity');
    await me.ready();
    assert.equal(await me.page.getByText('is inside itself').count(), 0);
    // The crate holds the shed now, so the shed isn't offered the crate.
    await me.row('Shed');
    await me.press('Place prefab');
    await me.page.getByText('There is no other prefab to place here.').first().waitFor();
    await me.ready();
  },

  async 'a deleted prefab that is still in use says what is missing, and comes back whole'({ context }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.row('Two');
    await me.set('Body colour hex', '#335577');
    const files = await context.newPage();
    await files.goto(`${base}studio/project.html?id=${p.id}`);
    await files.getByRole('button', { name: 'More for Car', exact: true }).click();
    await files.getByText('“Street” will miss it').waitFor();
    await files.locator('.sheet button', { hasText: 'Remove from the project' }).click();
    await files.getByText('Something is missing').waitFor();
    await files.close();
    await me.page.bringToFront();
    await me.page.getByText('“Car” is no longer in the project').waitFor();
    await me.shot('prefab-gone');
    await me.page.getByText('Changed here · Body colour, Position').waitFor();
    assert.equal(await me.btn('Unpack').count(), 0);
    assert.equal(await me.btn('Add component').count(), 0);
    // Moving something that can't be seen would write over the place it has.
    await me.page.focus('#canvas').catch(() => {});
    await me.page.keyboard.press('ArrowRight');
    await me.press('Bring it back');
    await me.ready();
    assert.deepEqual([await me.value('Body colour hex'), await me.value('Position X')], ['#335577', '3']);
  },

  async 'a scene that is placed elsewhere keeps its one root'({ context }) {
    const p = await project(context, async ({ editor }) => {
      const ids = {};
      await editor.edit('A gate', async (edit) => {
        const gate = await edit.create('Gate', 'Scenes'), street = await edit.create('Street', 'Scenes');
        ids.doc = gate.id;
        ids.street = street.id;
        gate.add('Gate', { components: { block: {}, transform: {} } });
        street.place(gate.id);
      });
      return ids;
    });
    const me = await hands(context, p.url);
    await me.panel('tree');
    await me.press('Add entity');
    await me.choose('Block');
    await me.press('Add');
    await me.ready();
    await me.open('Street');
    assert.equal(await me.page.locator('#rows button').count(), 2);
    assert.equal(await me.page.locator('#inspector .warning').count(), 0);
    await me.open('Gate');
    await me.row('Gate');
    await me.press('Delete');
    await me.page.getByText('It is placed in Street').waitFor();
    await me.press('Cancel');
  },

  async 'out of one browser and into another'({ context, fresh }) {
    const p = await project(context, yard), me = await hands(context, p.url);
    await me.row('Two');
    await me.set('Body colour hex', '#335577');
    await me.page.goto(`${base}studio/project.html?id=${p.id}`);
    await me.page.getByRole('button', { name: 'Open Street', exact: true }).waitFor();
    const [file] = await Promise.all([me.page.waitForEvent('download'), me.page.getByRole('button', { name: 'Export', exact: true }).click()]);
    const bytes = readFileSync(await file.path());
    const there = await fresh(), page = await there.newPage();
    await page.goto(base + 'studio/home.html');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#project-import').click()]);
    await picker.setFiles({ name: file.suggestedFilename(), mimeType: 'application/zip', buffer: bytes });
    await page.waitForURL('**/project.html*');
    await page.getByRole('button', { name: 'Open Street', exact: true }).click();
    await page.waitForURL('**/shell.html*');
    const copy = await hands(there, page.url());
    await copy.row('Two');
    assert.deepEqual([await copy.value('Body colour hex'), await copy.value('Position X')], ['#335577', '3']);
    await copy.press('Open prefab');
    await copy.ready();
    await copy.panel('inspector');
    await copy.set('Grip', '1.3');
    await copy.open('Street');
    await copy.row('Two');
    assert.deepEqual([await copy.value('Grip'), await copy.value('Body colour hex')], ['1.3', '#335577']);
    assert.deepEqual(copy.errors, []);
  },
  async 'surface placement changes one instance and undoes in one step'({ context, phone }) {
    const p = await project(context, async ({ editor }) => {
      const ids = {};
      await editor.edit('Deck', async (edit) => {
        const prefab = await edit.create('Crate');
        prefab.add('Box', { components: { block: {}, transform: {} } });
        const scene = await edit.create('Wharf', 'Scenes');
        ids.doc = scene.id;
        ids.crate = scene.place(prefab.id, { name: 'Cargo' });
        scene.set(ids.crate, 'transform.position', [0, 3, 0]);
        scene.add('Deck', { components: { block: { size: [5, 1, 3] }, transform: {} } });
      });
      return ids;
    });
    const me = await hands(context, p.url);
    const before = await read(me, p.doc);
    await me.row('Cargo');
    if (phone) await me.page.locator('[data-for=inspector]').click();
    await me.press('Surface');
    if (phone) await me.btn('Drop').tap();
    else await me.page.keyboard.press('d');
    await me.ready();
    await me.row('Cargo');
    assert.equal(Number(await me.value('Position Y')), 1);
    await me.press('Undo');
    await me.ready();
    assert.deepEqual(await read(me, p.doc), before);
    assert.deepEqual(me.errors, []);
  },
};

try {
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await launchGpuBrowser();
  const only = process.env.ONLY ?? '';
  let n = 0;
  for (const [name, run] of Object.entries(cases)) {
    if (!name.includes(only)) continue;
    // In turn on a computer with WebGPU and on a phone with WebGL 2.
    const phone = process.env.VIEW ? process.env.VIEW === 'phone' : n++ % 2 === 1;
    const contexts = [], fresh = async () => {
      const c = await browser.newContext({ deviceScaleFactor: checkScale, acceptDownloads: true, ...(phone ? { viewport: { width: 393, height: 760 }, hasTouch: true } : { viewport: { width: 1400, height: 920 } }) });
      if (phone) await c.addInitScript(() => {
        // The workspace takes its renderer from the address, and the address changes from page to page.
        const url = new URL(location.href);
        if (url.pathname.endsWith('/shell.html') && !url.searchParams.has('backend')) {
          url.searchParams.set('backend', 'webgl');
          history.replaceState(null, '', url);
        }
      });
      contexts.push(c);
      return c;
    };
    const start = Date.now(), context = await fresh();
    try {
      await run({ context, fresh, phone });
      console.log(`ok   ${name} (${phone ? 'phone' : 'computer'}, ${((Date.now() - start) / 1000).toFixed(1)} s)`);
    } catch (e) {
      failed.push(name);
      console.error(`FAIL ${name} (${phone ? 'phone' : 'computer'})\n${e.stack}`);
      for (const [i, page] of contexts.flatMap((c) => c.pages()).entries()) if (process.env.CHECK_RESULTS || shots) await page.screenshot({ path: join(process.env.CHECK_RESULTS ?? shots, `prefabs-${failed.length}-${i}.png`) }).catch(() => {});
    }
    for (const c of contexts) await c.close();
  }
  assert.deepEqual(failed, [], `${failed.length} failed`);
  console.log('Prefabs hold: quick hands, reloads, two tabs, missing, looping and unknown parts, and a trip to another browser.');
} finally {
  await browser?.close();
  await server.close();
}
