import { trackedPage, sample } from './check.mjs';

// Observe the production scenes through Three's devtools event, without
// exporting probe-only world handles from the labs. Keep only weak references.
function observe() {
  window.__THREE_DEVTOOLS__ = new EventTarget();
  // Check the canvas that actually got a context, including silent adapter fallbacks.
  const contexts = new WeakMap();
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    const context = get.call(this, type, ...args);
    if (context && (type === 'webgpu' || type === 'webgl2')) contexts.set(this, type);
    return context;
  };
  window.renderBackend = () => {
    const surfaces = [...document.querySelectorAll('canvas')].filter((c) => contexts.has(c));
    const area = (c) => c.clientWidth * c.clientHeight;
    const primary = surfaces.sort((a, b) => area(b) - area(a))[0];
    return primary && area(primary) ? contexts.get(primary) : 'no visible GPU canvas';
  };
  const scenes = [];
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    if (e.detail.isScene) scenes.push(new WeakRef(e.detail));
  });
  window.watchRemoval = (name) => {
    // These labs reuse their visible geometry or pool meshes. Sample the
    // old simulation or resource owner, even if no mesh is detached.
    const owners = {
      'world-roads': () => window.__fresnel.towns.there.values().next().value.group,
      physics: () => window.__fresnel.world,
      'tree-designer': () => window.__orchard.forest,
      scans: () => window.__scans.splats,
      buildings: () => window.__cottages.sites,
    };
    const read = owners[name.split('_')[0]];
    if (read) {
      if (read === owners.scans) window.__placeCheck.mark(name + '_cloud', window.__scans.scan);
      const previous = new WeakRef(read());
      window.__placeCheck.mark(name, previous.deref());
      window.hasRemoved = () => previous.deref() !== read();
      return;
    }
    let tagged = false;
    function removed(event) {
      if (tagged) return;
      tagged = true;
      window.__placeCheck.mark(name, event.target);
    }
    for (const ref of scenes) ref.deref()?.traverse((o) => o.addEventListener('removed', removed));
    window.hasRemoved = () => tagged;
  };
}
const draw = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const options = { timeout: 120000, polling: 150 };
const settled = (p, fn, arg) => p.waitForFunction(fn, arg, options).then((handle) => handle.dispose());

const labs = {
  vehicles: {
    ready: () => window.__vehFrames > 2,
    async change(page, out) {
      await page.evaluate((lineup) => window.__vehState({ lineup }), out);
    },
  },
  buildings: {
    query: '&style=cottage&seed=17',
    ready: () => !!window.__cottages?.ready,
    async change(page, out) {
      // The control debounces for 100 ms. The previous generation is still ready then.
      const previous = await page.evaluate(
        (seed) => {
          const before = window.__cottages.built;
          const input = document.getElementById('seed');
          input.value = String(seed);
          input.dispatchEvent(new Event('change'));
          return before;
        },
        out ? 18 : 17,
      );
      await settled(page, (n) => window.__cottages.built > n && window.__cottages.ready, previous);
    },
  },
  rooms: {
    ready: () => !!document.querySelector('#motel')?.onclick,
    async change(page, out) {
      await page.evaluate((k) => document.getElementById(k).click(), out ? 'motel' : 'diner');
    },
  },
  physics: {
    query: '&solver=rapier',
    ready: () => window.__fresnel?.stats().solver === 'rapier',
    async change(page, out) {
      const solver = out ? 'builtin' : 'rapier';
      await page.evaluate((v) => window.__fresnel.lab.set('solver', v), solver);
      await settled(page, (v) => window.__fresnel.stats().solver === v, solver);
    },
  },
  'tree-designer': {
    query: '&years=75',
    ready: () => !!window.__orchard && !window.__orchard.baking,
    async change(page, out) {
      const age = out ? 5 : 75;
      await page.evaluate((year) => {
        const slider = document.querySelector('input[type="range"][max="100"][min="1"]');
        slider.value = String(year);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }, age);
      await settled(page, (year) => window.__orchard.age === year && !window.__orchard.baking, age);
    },
  },
  scans: {
    query: '&hold=1&reveal=1',
    ready: () => !!window.__scans?.scan,
    async change(page, out) {
      await page.evaluate(async (out) => {
        const api = window.__scans;
        const old = api.scan;
        if (out) {
          const url = performance.getEntriesByType('resource').find((r) => r.name.endsWith('.spz')).name;
          const file = await (await fetch(url)).blob();
          await api.open(new File([file], 'garden.spz'));
        } else await api.back();
        if (old === api.scan) throw Error('Scan did not change');
        api.step(1 / 60);
      }, out);
    },
  },
  'world-roads': {
    query: '&s=40&still=1',
    ready: () => !!window.__fresnel?.go && window.__fresnel.towns.there.has('sterling'),
    async change(page, out) {
      await page.evaluate((out) => {
        const f = window.__fresnel;
        // Still mode has no gameplay frames. Let construction use the time between explicit draws.
        f.towns.pacer.nonstop();
        f.go(out ? f.line.length - 40 : 40);
        f.run(1);
      }, out);
      await settled(
        page,
        (id) => {
          const loaded = window.__fresnel.towns.there;
          return loaded.size === 1 && loaded.get(id)?.unseen.length === 0;
        },
        out ? 'testlake' : 'sterling',
      );
      await page.evaluate(() => window.__fresnel.run(1 / 60));
    },
  },
};
export const labCases = Object.fromEntries(
  Object.entries(labs).map(([slug, lab]) => [
    slug,
    async (browser, base, backend) => {
      const tab = await trackedPage(browser),
        { page } = tab;
      try {
        await page.addInitScript(observe);
        const q =
          '?tier=phone&backend=' + backend + (backend === 'webgl' ? '&webgl=1' : '') + (lab.query ?? '');
        await page.goto(base + 'features/' + slug + '/index.html' + q, { waitUntil: 'domcontentloaded' });
        await settled(page, lab.ready);
        if (slug === 'rooms') await page.evaluate(() => document.getElementById('walk').click());
        await page.evaluate(draw);
        const label = backend + ' ' + slug;
        const actual = await page.evaluate(() => window.renderBackend());
        if (actual !== (backend === 'webgl' ? 'webgl2' : 'webgpu')) throw Error(label + ' got ' + actual);
        const cold = await sample(tab, label);
        for (const out of [true, false]) {
          await page.evaluate((name) => window.watchRemoval(name), slug + (out ? '_out' : '_back'));
          await lab.change(page, out);
          await page.evaluate(draw);
          if (!(await page.evaluate(() => window.hasRemoved())))
            throw Error(label + ' did not retire a scene object');
        }
        await sample(tab, label + ' return', cold);
      } catch (error) {
        if (tab.errors.length) console.error(slug, tab.errors.slice(0, 3));
        throw error;
      } finally {
        await page.close();
      }
    },
  ]),
);
