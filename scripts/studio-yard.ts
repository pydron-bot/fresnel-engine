import * as T from 'three/webgpu';
import { box } from '../src/experimental/scene';
import { emptyTile } from '../src/experimental/worldTiles';
import { ModelCatalog } from '../tools/editor/models';
import { WorldView } from '../tools/editor/worldView';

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
  return {
    backend: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
    empty,
    copies,
    full,
  };
}
