import * as T from 'three/webgpu';
import { applyCoats, materialSlots, releaseCoats } from '../tools/editor/coats';
import { waitForPictures } from '../tools/editor/finishMaps';
import { readSet } from '../examples/studio/shell/pictureImport';
import { DEFAULT_LAYER_SETTINGS } from '../src/experimental/materialsShelf/recipes';
import { textureBytes, type Finish } from '../src/experimental/materialsShelf/pictures';
import { ModelCatalog } from '../tools/editor/models';
import { writeZip } from '../src/experimental/zipWriter';

export async function room(backend: string, phone: boolean) {
  const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'WebGL 2', antialias: true });
  await renderer.init();
  const actual = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  if (actual !== backend) throw Error('Wrong renderer ' + actual);
  renderer.setSize(860, 480);
  document.body.replaceChildren(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(35, 860 / 480, 0.1, 80);
  camera.position.set(0, 0.66, 5.25);
  camera.lookAt(0, 0, 0);
  const key = new T.DirectionalLight(0xfff4da, 2.7),
    fill = new T.HemisphereLight(0xe5edff, 0xc6b9a2, 1.5),
    lamp = new T.PointLight(0xffc68a, 0, 8);
  key.position.set(3, 4, 3);
  lamp.position.set(0, 1.2, 1.9);
  scene.add(key, fill, lamp);
  const paths = ['Color.webp', 'NormalGL.png', 'ORM.png', 'Height.png'];
  const blob = await writeZip(
    paths.map((k) => [
      'brick_' + k,
      async () => (await fetch('/examples/studio/shell/sets/brick_' + k)).arrayBuffer(),
    ]),
    true,
  );
  const files = await readSet([new File([blob], 'Brick.zip')]);
  const finish: Finish = {
    images: Object.fromEntries(files.map((r) => [r.slot, r.image])),
    tileMeters: 2,
    plain: true,
    relief: 0.16,
  };
  const layers = { ...DEFAULT_LAYER_SETTINGS };
  const boxes = [-1.06, 1.06].map((x, i) => {
    const mesh = new T.Mesh(new T.BoxGeometry(1.9, 1.9, 1.4), new T.MeshStandardMaterial());
    mesh.position.x = x;
    mesh.rotation.y = i ? -0.21 : 0.21;
    scene.add(mesh);
    applyCoats(mesh, [{ recipe: 'brick', part: '', layers, ...(i ? { finish } : {}) }]);
    return mesh;
  });
  await waitForPictures();
  const render = () => {
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.drawCalls;
  };
  const light = (mode: string) => {
    const sun = mode === 'sun',
      night = mode === 'lamp';
    scene.background = new T.Color(night ? 0x17202d : sun ? 0xb5d6ec : 0x8396ab);
    key.intensity = sun ? 3.4 : 0;
    fill.intensity = sun ? 1.5 : night ? 0.24 : 1.35;
    lamp.intensity = night ? 13 : 0;
    render();
  };
  // Measure the renderer's own resolve pass separately from the two samples.
  boxes.forEach((mesh) => (mesh.visible = false));
  light('sun');
  const resolveDraws = render();
  // The first lit object also installs Three's shared lighting resources.
  boxes[0].visible = true;
  const shelfDraws = render() - resolveDraws;
  const overhead = renderer.info.memory.textures;
  boxes.forEach((mesh) => (mesh.visible = true));
  await renderer.compileAsync(scene, camera);
  render();
  const api = renderer.backend as unknown as { createRenderPipeline: (...args: unknown[]) => unknown };
  const create = api.createRenderPipeline;
  let compiled = 0,
    draws = 0;
  api.createRenderPipeline = function (...args) {
    compiled++;
    return create.apply(this, args);
  };
  for (let frame = 0; frame < 18; frame++) {
    camera.position.x = Math.sin((frame * Math.PI) / 9) * 0.24;
    camera.lookAt(0, 0, 0);
    draws = Math.max(draws, render());
  }
  camera.position.x = 0;
  camera.lookAt(0, 0, 0);
  api.createRenderPipeline = create;
  const maps = renderer.info.memory.textures;
  async function model() {
    for (const mesh of boxes) {
      releaseCoats(mesh);
      scene.remove(mesh);
    }
    const catalog = new ModelCatalog();
    const data = await (await fetch('/examples/public/studio-samples/trail-windmill.glb')).arrayBuffer();
    await catalog.add('mill', { name: 'Windmill', data });
    const model = catalog.instance('mill');
    scene.add(model);
    const slots = materialSlots(model);
    const target = slots.reduce((largest, slot) => {
      const size = (mesh: T.Mesh) => new T.Box3().setFromObject(mesh).getSize(new T.Vector3()).length();
      return size(slot.mesh) > size(largest.mesh) ? slot : largest;
    });
    const old = target.mesh.material;
    const edit = { recipe: 'brick', part: target.part, layers, finish };
    applyCoats(model, [edit]);
    if (target.mesh.material === old) throw Error('Slot did not change');
    const bounds = new T.Box3().setFromObject(model);
    const center = bounds.getCenter(new T.Vector3());
    camera.position
      .copy(center)
      .addScaledVector(new T.Vector3(0.44, 0.18, 1.8), bounds.getSize(new T.Vector3()).length());
    camera.lookAt(center);
    await waitForPictures();
    light('sun');
    releaseCoats(model);
    if (target.mesh.material !== old) throw Error('Original did not return');
    applyCoats(model, [
      {
        ...edit,
        part: '',
        finish: {
          ...finish,
          rotation: 45,
          clearcoat: 0.2,
          sheen: 0.3,
          anisotropy: 0.25,
          iridescence: 0.12,
          sssMm: 1,
          glow: 0.04,
        },
      },
    ]);
    await waitForPictures();
    render();
    // Exercise the transmission pass separately. The fixture above tests an
    // intentionally exaggerated mix of advanced lobes on every mesh.
    applyCoats(model, [{ ...edit, finish: { ...finish, transmission: 0.25, thickness: 0.1, ior: 1.38 } }]);
    await waitForPictures();
    render();
    applyCoats(model, [edit]);
    await waitForPictures();
    render();
    return slots.length;
  }
  Object.assign(window, { light, model });
  return {
    backend: actual,
    phone,
    bytes: textureBytes(finish, phone),
    maps,
    overhead,
    shelfDraws,
    frameDraws: draws,
    resolveDraws,
    draws: draws - resolveDraws,
    compiled,
  };
}
