import { exampleScene } from './layerExamples';
import { bakeSurface } from '../../examples/studio/shell/bakeSurface';
import { waitForPictures } from './finishMaps';
import * as T from 'three/webgpu';
import { stackExamples } from '../../src/experimental/materialsShelf/stack';
import { DEFAULT_LAYER_SETTINGS } from '../../src/experimental/materialsShelf/recipes';
import { finishMaterial } from './coats';
export async function probe(phone: boolean, make: typeof finishMaterial = finishMaterial) {
  const renderer = new T.WebGPURenderer({ forceWebGL: phone, antialias: true });
  await renderer.init();
  renderer.setSize(480, 360);
  document.body.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 4 / 3, 0.1, 50);
  camera.position.set(2, 1.7, 3.3);
  camera.lookAt(0, 0, 0);
  scene.background = new T.Color(0x475666);
  const sun = new T.DirectionalLight(0xfff1db, 2.6);
  sun.position.set(5, 8, 4);
  scene.add(sun, new T.HemisphereLight(0xeef8ff, 0xddeefa, 1.6));
  const mesh = new T.Mesh(new T.BoxGeometry(1.8, 1.6, 1.3), new T.MeshStandardNodeMaterial());
  scene.add(mesh);
  let last: ReturnType<typeof make> | undefined;
  return async (i: number) => {
    if (i >= 6) {
      const sample = exampleScene(i - 6, phone);
      await renderer.compileAsync(sample.scene, sample.camera);
      renderer.render(sample.scene, sample.camera);
      sample.dispose();
      return;
    }
    const spec =
      i === 4
        ? { ...stackExamples[0], stack: [...stackExamples[0].stack, stackExamples[2].stack[0]] }
        : (stackExamples[i === 5 ? 3 : i] ?? { recipe: 'paint_plain' });
    const source = { ...spec, layers: { ...DEFAULT_LAYER_SETTINGS }, part: '' };
    const before = performance.now();
    const coat = i === 5 ? await bakeSurface(renderer, mesh, source, phone) : source;
    const start = performance.now();
    const h = make(coat, 0, phone, mesh.geometry);
    await waitForPictures();
    mesh.material = h.material;
    last?.dispose();
    last = h;
    await renderer.compileAsync(scene, camera);
    const ms = performance.now() - start;
    renderer.render(scene, camera);
    const shader = await renderer.debug.getShaderAsync(scene, camera, mesh);
    if (!shader.fragmentShader || !shader.vertexShader) throw Error('Missing material shader');
    return {
      ms,
      bake: start - before,
      backend: renderer.coordinateSystem === T.WebGPUCoordinateSystem ? 'WebGPU' : 'WebGL',
      chars: shader.fragmentShader.length + shader.vertexShader.length,
    };
  };
}
