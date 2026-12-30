import * as T from 'three/webgpu';
import { box } from '../src/experimental/scene';
import { emptyTile } from '../src/experimental/worldTiles';
import { ModelCatalog } from '../tools/editor/models';
import { WorldView } from '../tools/editor/worldView';
import { GamePipeline } from '../src/webgpu/game/gamePipeline';
import { copyVariation } from '../src/experimental/copyVariation';

export async function measure(backend: string) {
  const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'WebGL 2' });
  await renderer.init();
  renderer.setSize(720, 405);
  document.body.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 720 / 405, 0.1, 160);
  scene.background = new T.Color(0xc6deed);
  camera.position.set(0, 8, 11);
  camera.lookAt(0, 0, 0);
  const sun = new T.DirectionalLight(0xffdfba, 2);
  sun.position.set(3, 5, 1);
  const models = new ModelCatalog(),
    view = new WorldView(models, { animate: true });
  scene.add(view.root, sun, new T.HemisphereLight(0xffffff, 0xa7afc4, 1.2));
  const name = 'prop_barrel.glb';
  const data = await (await fetch('/examples/public/assets/tethered/' + name)).arrayBuffer();
  await models.add(name, { name, data });
  const tile = emptyTile(0, 0);
  for (let i = 0; i < 20; i++)
    tile.nodes.push({
      ...box('c' + i),
      model: name,
      position: [((i % 5) - 2) * 1.6, 0, (Math.floor(i / 5) - 1.5) * 1.6],
    });
  view.show(tile);
  function frame() {
    renderer.info.reset();
    renderer.render(scene, camera);
    const { drawCalls, triangles } = renderer.info.render;
    return { drawCalls, triangles };
  }
  await renderer.compileAsync(scene, camera);
  view.terrainMeshes()[0].visible = false;
  frame();
  view.root.visible = false;
  const empty = frame();
  view.root.visible = true;
  const copies = frame();
  copies.drawCalls -= empty.drawCalls;
  copies.triangles -= empty.triangles;
  view.terrainMeshes()[0].visible = true;
  const full = frame();
  const actual = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;
  view.dispose();
  models.dispose();
  renderer.dispose();
  return {
    backend: actual ? 'WebGPU' : 'WebGL 2',
    empty,
    copies,
    full,
  };
}

export async function yard(backend: string) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(51, 720 / 405, 0.1, 160);
  const catalog = new ModelCatalog(),
    view = new WorldView(catalog, { animate: true });
  const names = ['barrel', 'ore_cart', 'floodlight', 'sign_company', 'pipe_run', 'tether_pod_company'];
  const tile = emptyTile(0, 0);

  for (const key of names) {
    const name = 'prop_' + key + '.glb';
    const data = await (await fetch('/examples/public/assets/tethered/' + name)).arrayBuffer();
    await catalog.add(key, { name, data });
    const bounds = new T.Box3().setFromObject(catalog.instance(key));
    const size = bounds.getSize(new T.Vector3());
    const scale = 1.48 / Math.max(size.x, size.z, size.y * 0.72);

    for (let j = 0; j < 50; j++) {
      const id = key + j,
        i = names.indexOf(key) + j * 6;
      tile.nodes.push({
        ...box(id),
        model: key,
        position: [((i % 20) - 9.5) * 1.86, -bounds.min.y * scale, (Math.floor(i / 20) - 7) * 1.86],
        scale: [scale, scale, scale],
        variation: copyVariation(id, {
          seed: 213,
          amount: 0.94,
          wear: 0.55,
          palette: ['#fd9780', '#84dafe', '#ffe293', '#a8fa94', '#c0b3ff'],
        }),
      });
    }
  }
  view.show(tile);
  const sun = new T.DirectionalLight(0xfff0d4, 2.6);
  sun.position.set(30, 50, 20);
  scene.background = new T.Color(0xb5dce6);
  scene.add(view.root, sun, new T.HemisphereLight(0xeaf3ff, 0x6d7a5a, 1.5));
  const pipeline = await GamePipeline.create(scene, camera, {
    tier: 'phone',
    autoResize: false,
    container: null,
    backend: backend === 'WebGL 2' ? 'webgl' : 'auto',
  });
  const renderer = pipeline.renderer;
  pipeline.resize(720, 405);
  document.body.replaceChildren(renderer.domElement);
  function pose(t: number) {
    camera.position.set(4 * Math.sin(t), 26 + Math.cos(t), 29);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  }
  pose(0);
  const warm = await pipeline.prewarm();
  const next = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
  for (let i = 0; i < 3; i++) {
    await next();
    pipeline.render(1 / 60);
  }
  const api = renderer.backend as unknown as { createRenderPipeline: (...args: unknown[]) => unknown };
  const create = api.createRenderPipeline;
  let compiled = 0;
  api.createRenderPipeline = function (...args) {
    compiled++;
    return create.apply(this, args);
  };
  const samples: number[] = [];
  let draws = 0,
    triangles = 0;
  let prev = await next();
  for (let i = 0; i < 24; i++) {
    pose(i * 0.27);
    view.update(1 / 60);
    pipeline.render(1 / 60);
    draws = Math.max(draws, pipeline.stats.draws);
    triangles = Math.max(triangles, pipeline.stats.triangles);
    const now = await next();
    samples.push(now - prev);
    prev = now;
  }
  api.createRenderPipeline = create;
  // Keep the loaded yard alive across the post-GC memory sample and close view.
  Object.assign(window, {
    closeView: () => {
      camera.position.set(1.2, 3.7, 16);
      camera.lookAt(-2, 1, 10);
      view.update(1 / 60);
      pipeline.render(1 / 60);
    },
  });
  samples.sort((a, b) => a - b);
  return {
    backend: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
    stats: view.copyStats,
    draws,
    triangles,
    compiled,
    warmed: warm.pipelines,
    medianMs: (samples[11] + samples[12]) / 2,
    p95Ms: samples[22],
    ...renderer.info.memory,
    failed: pipeline.failed,
  };
}
