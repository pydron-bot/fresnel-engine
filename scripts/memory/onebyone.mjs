import assert from 'node:assert/strict';
import { phoneContext, until, state, settled, check, start, leave } from './phone.mjs';

// WebGPU reports sizes in texels or compressed blocks. Count every mip, layer
// and sample, shrinking depth only for volumes. Canvas presentation is external.
export function textureBytes(t) {
  const f = t.format;
  let x = 1,
    y = 1,
    b;
  if (/^astc-/.test(f)) {
    [x, y] = f.split('-')[1].split('x').map(Number);
    b = 16;
  } else if (/^(bc|etc2|eac)/.test(f)) {
    x = y = 4;
    b = /^(bc1-|bc4-|etc2-rgb8a?1?unorm|eac-r11)/.test(f) ? 8 : 16;
  } else if (/^(r8|stencil8)/.test(f)) b = 1;
  else if (/^(r16|rg8|depth16)/.test(f)) b = 2;
  else if (/^(rgba32)/.test(f)) b = 16;
  else if (/^(rgba16|rg32|depth32float-stencil8)/.test(f)) b = 8;
  else if (/^(rgba8|bgra8|rg16|r32|rgb10|rg11|rgb9|depth24|depth32float)/.test(f)) b = 4;
  else throw Error('Unaccounted texture format ' + f);
  let pixels = 0;
  for (let i = 0; i < t.mipLevelCount; i++) {
    const w = Math.max(1, t.width >> i),
      h = Math.max(1, t.height >> i);
    const layers = t.dimension === '3d' ? Math.max(1, t.depthOrArrayLayers >> i) : t.depthOrArrayLayers;
    pixels += Math.ceil(w / x) * Math.ceil(h / y) * layers;
  }
  return pixels * b * t.sampleCount;
}

function track(size) {
  const usage = (window.__gpuBytes = { buffers: 0, textures: 0 });
  const registry = new FinalizationRegistry(({ kind, bytes }) => {
    usage[kind] -= bytes;
  });
  for (const [name, kind] of [
    ['createTexture', 'textures'],
    ['createBuffer', 'buffers'],
  ]) {
    const create = GPUDevice.prototype[name];
    GPUDevice.prototype[name] = function (desc) {
      const o = create.call(this, desc),
        bytes = kind === 'textures' ? size(o) : o.size;
      usage[kind] += bytes;
      registry.register(o, { kind, bytes }, o);
      const destroy = o.destroy;
      o.destroy = function () {
        if (registry.unregister(this)) usage[kind] -= bytes;
        return destroy.call(this);
      };
      return o;
    };
  }
}
const mb = (v) => (v / 1048576).toFixed(1);
async function sample(cdp) {
  // Same collection protocol as towns. Dispatch both counters together on
  // one CDP session to avoid adding a new GPU frame to a stale heap reading.
  await cdp.send('Runtime.discardConsoleEntries');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const [{ usedSize, backingStorageSize }, { result }] = await Promise.all([
    cdp.send('Runtime.getHeapUsage'),
    cdp.send('Runtime.evaluate', { expression: 'window.__gpuBytes', returnByValue: true }),
  ]);
  const { textures, buffers } = result.value;
  assert.ok(textures > 0 && buffers > 0, 'Missing WebGPU allocations');
  return {
    usedSize,
    backingStorageSize,
    textures,
    buffers,
    total: usedSize + backingStorageSize + textures + buffers,
  };
}
function print(label, m) {
  console.log(
    label,
    'MiB',
    mb(m.total),
    'heap',
    mb(m.usedSize),
    'backing',
    mb(m.backingStorageSize),
    'textures',
    mb(m.textures),
    'buffers',
    mb(m.buffers),
  );
}
async function open(browser, base, map) {
  const ctx = await phoneContext(browser);
  try {
    await ctx.addInitScript({ content: '(' + track.toString() + ')(' + textureBytes.toString() + ')' });
    const page = await ctx.newPage(),
      cdp = await ctx.newCDPSession(page),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await start(page, base, map);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
    const cold = await sample(cdp);
    print('Cold ' + map, cold);
    assert.deepEqual(errors, []);
    return { ctx, page, cdp, errors, cold };
  } catch (e) {
    await ctx.close();
    throw e;
  }
}
export async function onebyone(browser, base) {
  const route = ['city', 'sterling', 'palmera', 'sterling', 'city'];
  const cold = {};
  for (const map of ['sterling', 'palmera']) {
    const tab = await open(browser, base, map);
    cold[map] = tab.cold.total;
    await tab.ctx.close();
  }
  const { ctx, page, cdp, errors, cold: first } = await open(browser, base, route[0]);
  try {
    cold.city = first.total;
    let navigations = 0;
    // history.replaceState changes the URL during a healthy crossing. Only a document request is a reload.
    page.on('request', (req) => {
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) navigations++;
    });
    for (let i = 1; i < route.length; i++) {
      const from = route[i - 1],
        to = route[i];
      let peak,
        samples = 0,
        replacing = 0,
        both = 0;
      // The town that is left has to go before the next one is there, not with the last line of what brought it.
      await page.evaluate(() => {
        const { city, scene } = window.curbsideDemo;
        window.__left = [new WeakRef(city), new WeakRef(scene)];
      });
      await leave(page, to);
      await until(
        'arrival in ' + to,
        async () => {
          const s = await state(page);
          assert.ok(!s.next, 'Two towns on a phone');
          assert.equal(navigations, 0, 'A page reload masked the replacement');
          assert.deepEqual(errors, []);
          const reading = await sample(cdp);
          if (s.switching && s.path === to) {
            replacing++;
            both = (await page.evaluate(() => window.__left.some((ref) => ref.deref()))) ? both + 1 : 0;
          }
          if (process.env.TRACE_ROAD) print((s.switching ? 'changing' : 'driving') + ' ' + s.path, reading);
          samples++;
          if (!peak || reading.total > peak.total) peak = reading;
          return s;
        },
        (s) => settled(s, to),
        400,
      );
      await page.keyboard.up('KeyW');
      const s = await until(
        'out of the mist',
        () => state(page),
        (s) => settled(s, to) && s.phase === 'roam',
      );
      check(s);
      const arrived = await sample(cdp);
      if (arrived.total > peak.total) peak = arrived;
      const ratio = peak.total / Math.max(cold[from], cold[to]);
      print(
        from +
          ' to ' +
          to +
          ' ' +
          (ratio * 100).toFixed(1) +
          '% (' +
          samples +
          ' samples, ' +
          replacing +
          ' in replacement)',
        peak,
      );
      assert.ok(replacing > 0, 'Missed replacement');
      assert.equal(both, 0, from + ' was still in memory when ' + to + ' was ready');
      assert.ok(
        ratio < 1.15,
        from + ' to ' + to + ' peak reached ' + (ratio * 100).toFixed(2) + '% of larger town',
      );
    }
    assert.equal(navigations, 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}
