import * as T from 'three/webgpu';
import { finishMaterial } from '../../../tools/editor/coats';
import { MATERIAL_RECIPES, DEFAULT_LAYER_SETTINGS } from '../../../src/experimental/materialsShelf/recipes';
import type { Coat } from '../../../src/experimental/materialsShelf/coats';
import { studio } from '../designerRenderer';

// Used by scripts/studio-materials-sheet.mjs to bake the picker once, off the phone.
export async function draw() {
  const renderer = await studio(),
    size = 100,
    cols = 8,
    rows = Math.ceil(MATERIAL_RECIPES.length / cols);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(0, cols, rows, 0, 0.1, 30);
  camera.position.z = 6;
  const sun = new T.DirectionalLight(0xfff4e1, 3.6);
  sun.position.set(-3, 4, 4);
  const rim = new T.DirectionalLight(0xc5e7ff, 3);
  rim.position.set(3, 2, -2);
  scene.add(new T.HemisphereLight(0xebf5ff, 0x9d856e, 1.6), sun, rim);
  scene.background = new T.Color('#27323d');
  const sphere = new T.SphereGeometry(0.45, 36, 20);
  const handles = MATERIAL_RECIPES.map((recipe, i) => {
    const c: Coat = { part: '', recipe: recipe.id, layers: DEFAULT_LAYER_SETTINGS };
    const handle = finishMaterial(c);
    const o = new T.Mesh(sphere, handle.material);
    o.position.set((i % cols) + 0.5, rows - 0.5 - Math.floor(i / cols), 0);
    scene.add(o);
    return handle;
  });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(size * cols, size * rows, false);
    renderer.render(scene, camera);
    const bitmap = document.createElement('canvas');
    bitmap.width = size * cols;
    bitmap.height = size * rows;
    const ctx = bitmap.getContext('2d')!;
    ctx.drawImage(renderer.domElement, 0, 0);
    MATERIAL_RECIPES.forEach((r, i) => {
      const { data } = ctx.getImageData((i % cols) * size + 20, Math.floor(i / cols) * size + 15, 60, 60);
      if (!data.some((v, j) => j % 4 !== 3 && v > 85)) throw Error('Unlit material: ' + r.name);
    });
    return bitmap.toDataURL('image/webp', 0.92);
  } finally {
    handles.forEach((h) => h.dispose());
    sphere.dispose();
    renderer.setSize(1, 1, false);
  }
}
