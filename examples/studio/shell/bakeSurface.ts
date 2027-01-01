import * as T from 'three/webgpu';
import { vec4, vec3, float, pow, max } from 'three/tsl';
import { chart } from '../../../src/experimental/materialsShelf/blend';
import type { Coat } from '../../../src/experimental/materialsShelf/coats';
import { finishMaterial } from '../../../tools/editor/coats';
import { waitForPictures, phonePictures, chartMeters } from '../../../tools/editor/finishMaps';

/** Bake only the material channels. The common weather controls remain live after baking. */
export async function bakeSurface(
  renderer: T.WebGPURenderer,
  mesh: T.Mesh,
  c: Coat,
  phone = phonePictures(),
): Promise<Coat> {
  const geom = mesh.geometry;
  const box = geom instanceof T.BoxGeometry;
  if (!box && (!geom.attributes.uv || !chartMeters(geom)))
    throw Error('Bake needs a box or one non-overlapping UV chart.');
  if (mesh.isObject3D && ('isSkinnedMesh' in mesh || 'isInstancedMesh' in mesh))
    throw Error('Choose a static mesh.');
  const kind = box ? 'box' : 'uv';
  const side = phone ? 256 : 512;
  const target = new T.RenderTarget(side, side, { depthBuffer: false });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  const handle = finishMaterial(c, chartMeters(geom), phone, geom);
  const { col, rough, metal, height } = handle.surface;
  const uv = chart(kind);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(side, side);
  mesh.updateWorldMatrix(true, false);
  const obj = new T.Mesh(geom, new T.MeshBasicNodeMaterial());
  obj.material.dispose();
  obj.frustumCulled = false;
  obj.matrixAutoUpdate = false;
  obj.matrix.copy(mesh.matrixWorld);
  scene.add(obj);
  camera.position.setFromMatrixPosition(mesh.matrixWorld).add(new T.Vector3(1, 2, 5));
  const capture = async (channels: any) => {
    const mat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide, depthTest: false, depthWrite: false });
    obj.material = mat;
    mat.vertexNode = vec4(uv.mul(2).sub(1), 0, 1);
    mat.fragmentNode = vec4(channels, 1);
    const prior = renderer.getRenderTarget();
    let buffer;
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      // Return the renderer to the editor before yielding to the next viewport frame.
      buffer = renderer.readRenderTargetPixelsAsync(target, 0, 0, side, side);
    } finally {
      renderer.setRenderTarget(prior);
      mat.dispose();
    }
    const pixels = await buffer;
    const flip = renderer.coordinateSystem === T.WebGLCoordinateSystem;
    for (let y = 0; y < side; y++) {
      const offset = (flip ? side - y - 1 : y) * side * 4;
      image.data.set(pixels.subarray(offset, offset + side * 4), y * side * 4);
    }
    ctx.putImageData(image, 0, 0);
    return { width: side, height: side, data: canvas.toDataURL('image/png') };
  };
  try {
    await waitForPictures();
    const color = await capture(pow(max(col, vec3(0)), vec3(1 / 2.2)));
    const orm = await capture(vec3(float(1), rough, metal));
    const relief = await capture(vec3(height));
    return {
      part: c.part,
      recipe: c.recipe,
      ...(c.rim ? { rim: { ...c.rim } } : {}),
      layers: { ...c.layers },
      ...(c.years ? { years: c.years } : {}),
      baked: kind,
      finish: { plain: true, relief: handle.recipe.relief, images: { color, orm, height: relief } },
    };
  } finally {
    handle.dispose();
    target.dispose();
  }
}
