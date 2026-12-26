/** The drawn clouds as a late layer reads them (`LateLayer.sceneClouds`), where there are none: a clear sky. */
import * as THREE from 'three/webgpu';
import { screenUV, texture } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

let clearSky: THREE.DataTexture | null = null;
/** What `sceneClouds` reads where no clouds are drawn. */
export function clearSkyTexture(): THREE.DataTexture {
  if (!clearSky) {
    clearSky = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    clearSky.name = 'late layer: a clear sky';
    clearSky.needsUpdate = true;
  }
  return clearSky;
}

/** The `sceneClouds` node for a late layer. */
export function placeholderCloudsNode(): N {
  return texture(clearSkyTexture(), screenUV);
}
