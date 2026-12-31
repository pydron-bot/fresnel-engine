import { trackedPage, sample } from './check.mjs';

// Keep the lab's own world intact. Each replacement below is owned solely by
// the pipeline. No objects escape through evaluate() or the console.
function replace(tier) {
  const pipe = window.__fresnel.pipeline;
  const camera = new pipe.camera.constructor(50, 16 / 9, 0.1, 500);
  camera.position.z = 4;
  const scene = new pipe.scene.constructor();
  const old = pipe.scene;
  if (old.name.startsWith('probe-')) {
    window.__placeCheck.mark(old.name, old);
    window.__placeCheck.mark(old.name + '-camera', pipe.camera);
  }
  scene.name = 'probe-' + tier;
  const registered = pipe.resetWorld(scene, camera);
  if (old.name.startsWith('probe-')) {
    if (!registered.includes(old)) throw Error('Lost a registered prewarm root');
    window.__fresnel.freeWorld(pipe.renderer, [old, ...registered.filter((r) => r !== old)]);
  }
  pipe.registerPrewarm(scene);
  pipe.setQuality(tier);
  for (let i = 0; i < 3; i++) pipe.render(1 / 60);
  if (pipe.tier !== tier || pipe.scene !== scene || pipe.camera !== camera)
    throw Error('World did not switch');
}
export async function reset(browser, base, backend) {
  const tab = await trackedPage(browser),
    { page } = tab;
  try {
    await page.goto(base + 'features/sky-day-night/index.html?tier=phone&backend=' + backend);
    await page.waitForFunction(() => window.__fresnel?.pipeline?.renderer.info.frame > 0, null, {
      timeout: 60000,
    });
    const name = await page.evaluate(() => window.__fresnel.pipeline.backendName);
    if (name !== (backend === 'webgl' ? 'WebGL 2' : 'WebGPU')) throw Error('Unexpected renderer ' + name);
    await page.evaluate(() => window.__fresnel.loop.stop());
    await page.evaluate(replace, 'phone');
    const cold = await sample(tab, backend + ' phone world');
    await page.evaluate(replace, 'low');
    await page.evaluate(replace, 'phone');
    await sample(tab, backend + ' resetWorld', cold);
  } finally {
    await page.close();
  }
}
