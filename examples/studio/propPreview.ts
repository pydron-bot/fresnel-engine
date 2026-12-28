import { AssetLibrary } from '../../src/assets/gltfLibrary';
import { decodeAsset } from '../../src/experimental/worldAssets';
import { dropLights, type TownModel } from './townModels';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ENGINE_VERSION } from '../../src/version';

const loader = new GLTFLoader();
const packs = new Map<string, Promise<T.Group>>();
async function find(kind: string) {
  const canopy = [
    'flame_tree',
    'hedge',
    'palm',
    'planter',
    'potted_plant',
    'shrub',
    'shrub_flower',
    'tree_round',
    'tree_tall',
  ];
  const files = [...(canopy.includes(kind) ? ['canopy'] : []), 'props', 'forest', 'island'];
  for (const file of files) {
    if (!packs.has(file))
      packs.set(
        file,
        loader
          .loadAsync('../assets/curbside/' + file + '.glb?v=' + ENGINE_VERSION)
          .then((a) => a.scene)
          .catch((error) => {
            packs.delete(file);
            throw error;
          }),
      );
    const asset = (await packs.get(file)!).getObjectByName(kind);
    if (asset) return asset;
  }
  throw Error('No individual mesh for this prop');
}
// A single on-demand viewport. The library keeps the loaded geometry and materials.
export function makeViewer() {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  const view = renderer.domElement;
  view.setAttribute('aria-label', 'Drag to orbit the selected prop');
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.01, 1000);
  const controls = new OrbitControls(camera, view);
  controls.enablePan = false;
  const key = new T.DirectionalLight(0xfff0ca, 2.4);
  key.position.set(3, 5, 4);
  scene.add(new T.HemisphereLight(0xe4f7ff, 0xafa6aa, 2), key);
  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  const observer = new ResizeObserver(() => {
    if (!view.clientWidth || !view.clientHeight) return;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(view.clientWidth, view.clientHeight, false);
    camera.aspect = view.clientWidth / view.clientHeight;
    camera.updateProjectionMatrix();
    render();
  });
  observer.observe(view);
  let model: T.Object3D | undefined;
  let owned: AssetLibrary | undefined;
  return async (host: HTMLElement, kind: string | TownModel) => {
    const original =
      typeof kind === 'string' ? await find(kind) : (await loader.parseAsync(decodeAsset(kind.data), '')).scene;
    const loaded = typeof kind === 'string' ? undefined : new AssetLibrary();
    if (loaded) dropLights<T.Object3D>(original);
    loaded?.register('preview', original);
    if (!host.isConnected) {
      loaded?.dispose();
      return;
    }
    owned?.dispose();
    owned = loaded;
    if (model) scene.remove(model);
    model = original.clone();
    model.position.set(0, 0, 0);
    const sphere = new T.Box3().setFromObject(model).getBoundingSphere(new T.Sphere());
    const size = Math.max(0.1, sphere.radius);
    model.position.sub(sphere.center);
    scene.add(model);
    controls.target.set(0, 0, 0);
    camera.position.set(2, 1.5, 2.6).multiplyScalar(size);
    controls.minDistance = size * 1.1;
    controls.maxDistance = size * 9;
    controls.update();
    host.replaceChildren(view);
    render();
  };
}
