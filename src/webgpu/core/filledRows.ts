/**
 * A data texture used as a table, filled from its first row, sends only the rows that are in use: say how many in
 * `texture.userData.filledRows` before each `needsUpdate`. three r186 sends a 2D texture whole or not at all, and a
 * crowd's table has room for far more people than are in view (Curbside on `phone`: 41 KB each time, for a few people).
 *
 * What is below those rows on the GPU is left as it was: only for a texture no shader reads past them. Without
 * `filledRows`, or with mipmaps, everything is sent as before. Install once per renderer (`GamePipeline` does).
 */
import type * as THREE from 'three/webgpu';

interface Options {
  width?: number;
  height?: number;
  image?: { data?: ArrayBufferView; width: number; height: number };
}
interface Backend {
  updateTexture?(texture: THREE.Texture, options: Options): void;
}

export function sendFilledRows(renderer: THREE.WebGPURenderer): void {
  const backend = renderer.backend as unknown as Backend, { updateTexture } = backend;
  if (typeof updateTexture !== 'function') return;
  backend.updateTexture = function (texture, options) {
    const rows = texture.userData.filledRows as number | undefined, { image } = options;
    if (rows === undefined || !(texture as THREE.DataTexture).isDataTexture || !image || texture.mipmaps?.length || texture.flipY || !(rows < image.height)) {
      return updateTexture.call(this, texture, options);
    }
    if (rows > 0) updateTexture.call(this, texture, { ...options, height: rows, image: { data: image.data, width: image.width, height: rows } });
  };
}
