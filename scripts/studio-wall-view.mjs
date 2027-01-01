import * as T from 'three/webgpu';
import { finishMaterial } from '../tools/editor/coats.ts';
import { MATERIAL_RECIPES, DEFAULT_LAYER_SETTINGS } from '../src/experimental/materialsShelf/recipes.ts';
import { stackExamples } from '../src/experimental/materialsShelf/stack.ts';
export async function render(phone, joints = false) {
  const renderer = new T.WebGPURenderer({ forceWebGL: phone, antialias: true });
  await renderer.init();
  const width = 282,
    height = 212,
    step = height + 24;
  renderer.setSize(width * 2, height * 2);
  const sheet = document.createElement('canvas');
  sheet.width = width * (joints ? 3 : 5);
  sheet.height = step * (joints ? 2 : 9);
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#121c26';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.font = 'bold 13px sans-serif';
  ctx.fillStyle = '#f2f8fa';
  const scene = new T.Scene();
  const half = (6.18 * height) / width;
  const camera = new T.OrthographicCamera(-6.18, 6.18, half, -half, 0.1, 90);
  // Centre the join. A 4.6 m wall and a 12 m floor each fill about half the view.
  camera.position.set(0, 7.4, 20);
  camera.lookAt(0, 0, 0);
  const sun = new T.DirectionalLight(0xffeddb, 2.1);
  sun.position.set(-8, 6, 4);
  const wall = new T.Mesh(new T.BoxGeometry(12, 4.6, 0.12));
  const floor = new T.Mesh(new T.BoxGeometry(12, 0.12, 12));
  wall.position.set(0, 2.3, -0.06);
  floor.position.set(0, -0.06, 6);
  scene.background = new T.Color(0x41566e);
  scene.add(sun, new T.HemisphereLight(0xeef5ff, 0xe4d8bf, 1.55), wall, floor);
  const counts = {};
  const specs = [...MATERIAL_RECIPES.map((r) => ({ recipe: r.id, name: r.name })), stackExamples[1]];
  const distances = joints ? [0, 12, 4] : [0];
  const eye = new T.PerspectiveCamera(44, width / height, 0.1, 90);
  for (const [i, spec] of specs.entries()) {
    if (joints && !['brick', 'ceramic_tile'].includes(spec.recipe)) continue;
    const y = (joints ? Number(spec.recipe === 'ceramic_tile') : Math.floor(i / 5)) * step;
    const parts = [wall, floor].map((mesh) => {
      const mat = finishMaterial({ ...spec, part: '', layers: { ...DEFAULT_LAYER_SETTINGS } }, 0, phone, mesh.geometry);
      mesh.material = mat.material;
      return mat;
    });
    await renderer.compileAsync(scene, camera);
    for (const [col, distance] of distances.entries()) {
      const x = (joints ? col : i % 5) * width;
      eye.position.set(0, 1.6, distance);
      renderer.render(scene, distance ? eye : camera);
      ctx.drawImage(renderer.domElement, x + 1, y + 23, width - 2, height);
      const suffix = distance ? ' at ' + distance + ' m' : joints ? ' · wide' : '';
      ctx.fillText(String(i + 1).padStart(2, '0') + '   ' + spec.name + suffix, x + 9, y + 16);
    }
    const shader = await renderer.debug.getShaderAsync(scene, camera, wall);
    const src = shader.fragmentShader;
    if (!src) throw Error('Missing fragment shader');
    const reads = src.match(/\b(?:texture\w*|texelFetch\w*)\s*\(/g)?.length ?? 0;
    counts[spec.name] = reads;
    for (const mat of parts) mat.dispose();
  }
  const backend = renderer.coordinateSystem === T.WebGPUCoordinateSystem ? 'WebGPU' : 'WebGL';
  wall.geometry.dispose();
  floor.geometry.dispose();
  renderer.dispose();
  return { image: sheet.toDataURL('image/jpeg', 0.94), counts, backend };
}
