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
      physics: () => window.__fresnel.world,
      'tree-designer': () => window.__orchard.forest,
      scans: () => window.__scans.splats,
      buildings: () => window.__cottages.sites,
    };
    const read = owners[name.split('_')[0]];
    if (read) {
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
      await page.evaluate(() => document.getElementById('roll').click());
      await settled(page, this.ready);
      if (!out) {
        await page.evaluate(() => document.getElementById('reset').click());
        await settled(page, this.ready);
      }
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
    ready: () => !!window.__scans?.scan,
    async change(page) {
      await page.evaluate(async () => {
        const url = performance.getEntriesByType('resource').find((r) => r.name.endsWith('.spz')).name;
        const file = await (await fetch(url)).blob();
        const old = window.__scans.scan;
        await window.__scans.open(new File([file], 'garden.spz'));
        if (old === window.__scans.scan) throw Error('Scan did not change');
      });
    },
  },
  'world-roads': {
    query: '&s=40&still=1',
    ready: () => !!window.__fresnel?.go,
    async change(page, out) {
      await page.evaluate(
        (s) => {
          window.__fresnel.go(s);
          window.__fresnel.run(1);
        },
        out ? 2500 : 40,
      );
      await settled(
        page,
        (onRoad) => {
          const f = window.__fresnel;
          return onRoad
            ? f.events.some((e) => e.includes('is let go'))
            : f.events.filter((e) => e.includes('is ready')).length >= 2;
        },
        out,
      );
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
