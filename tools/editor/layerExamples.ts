/** Scale checks for the four Studio presets, in metres. Used by scripts/layered-materials.mjs. */
import * as T from 'three/webgpu';
import { buildVehicle, clampVehicleMeasures } from '../../src/experimental/vehicles';
import { stackExamples } from '../../src/experimental/materialsShelf/stack';
import { DEFAULT_LAYER_SETTINGS } from '../../src/experimental/materialsShelf/recipes';
import { finishMaterial } from './coats';

export function exampleScene(i: number, phone: boolean) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(35, 4 / 3, 0.1, 50);
  scene.background = new T.Color(i === 2 ? 0xd0dfea : 0x80969e);
  const sun = new T.DirectionalLight(0xffe2b8, 2.75);
  sun.position.set(3, 6, 4);
  scene.add(sun, new T.HemisphereLight(0xe9f4ff, 0xd8c5b9, 1.7));
  const { recipe, stack, years } = stackExamples[i];
  const coat = { part: '', recipe, stack, years, layers: DEFAULT_LAYER_SETTINGS };
  const handles: ReturnType<typeof finishMaterial>[] = [];
  function material(g: T.BufferGeometry) {
    const h = finishMaterial(coat, 0, phone, g);
    handles.push(h);
    return h.material;
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, hex?: number) {
    const g = new T.BoxGeometry(w, h, d);
    const m = new T.Mesh(g, hex != null ? new T.MeshStandardNodeMaterial({ color: hex }) : material(g));
    m.position.set(x, y, z);
    scene.add(m);
  }
  box(0, -0.06, 0, 36, 0.12, 36, i === 2 ? 0xb5c6d2 : 0x566368);
  function pose(x: number, y: number, z: number, aim: number) {
    camera.position.set(x, y, z);
    camera.lookAt(0, aim, 0);
  }
  if (i === 0) {
    const car = buildVehicle('pickup', clampVehicleMeasures('pickup', {}), {
      lod: 'close',
      look: 'realistic',
    });
    if (!car.closeParts?.paint) throw Error('No separate paint');
    for (const [role, p] of Object.entries(car.closeParts)) {
      if (!p || !p.positions.length) continue;
      const g = new T.BufferGeometry();
      for (const [key, data] of [
        ['position', p.positions],
        ['normal', p.normals],
        ['color', p.colors],
      ] as const)
        g.setAttribute(key, new T.BufferAttribute(data, 3));
      g.setIndex(new T.BufferAttribute(p.indices, 1));
      const m = new T.Mesh(
        g,
        role === 'paint' ? material(g) : new T.MeshStandardNodeMaterial({ vertexColors: true }),
      );
      scene.add(m);
    }
    pose(6, 3.2, 5.5, 0.9);
  } else if (i === 1) {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 4; k++) box((k - 1.5) * 1.2 + (j % 2) * 0.6, 0.24 + 0.48 * j, 0, 1.19, 0.47, 0.6);
    }
    box(0.3, 1.5, 0, 5.5, 0.12, 0.73, 0x677070);
    for (const x of [-1, 1]) {
      box(x, 1.72, 0, 0.16, 0.34, 0.17, 0x4c3431);
      box(x, 1.92, 0, 0.29, 0.08, 0.21, 0x36292e);
    }
    box(0, 0.02, 3, 16, 0.08, 5, 0x31647a);
    pose(1.6, 1.83, 3.3, 0.95);
  } else if (i === 2) {
    for (const x of [-0.71, 0.71]) {
      for (const z of [-0.2, 0.2]) box(x, 0.2, z, 0.08, 0.4, 0.08, 0x293740);
      box(x, 0.4, 0, 0.08, 0.07, 0.52, 0x293740);
      box(x, 0.71, -0.23, 0.08, 0.64, 0.07, 0x293740);
    }
    for (let k = 0; k < 4; k++) box(0, 0.46, k * 0.135 - 0.2, 1.9, 0.06, 0.128);
    for (let k = 0; k < 3; k++) box(0, 0.625 + k * 0.17, -0.16, 1.9, 0.155, 0.06);
    pose(1.4, 1.34, 2.15, 0.5);
  } else {
    box(0, 1, -0.24, 6, 4, 0.3, 0x536363);
    box(0, 1, 0, 1, 2, 0.1);
    for (const x of [-0.56, 0.56]) box(x, 1, 0, 0.11, 2.1, 0.18, 0x463329);
    box(0, 2.08, 0, 1.23, 0.13, 0.18, 0x463329);
    for (const y of [0.48, 1.53])
      for (const x of [-0.211, 0.211]) {
        box(x, y, 0.051, 0.36, 0.75, 0.02, 0x424637);
        box(x, y, 0.065, 0.32, 0.71, 0.02);
      }
    box(0.42, 0.96, 0.09, 0.09, 0.2, 0.07, 0x343134);
    box(0.355, 1, 0.138, 0.2, 0.035, 0.04, 0xe0ad66);
    pose(0.76, 1.36, 3.76, 1);
  }
  return {
    scene,
    camera,
    dispose() {
      for (const h of handles) h.dispose();
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
    },
  };
}
