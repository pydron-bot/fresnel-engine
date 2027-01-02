import * as THREE from 'three/webgpu';

/** What loads a picture into a texture: three's `TextureLoader`, {@link pictureLoader}, or a stand-in of a test. */
export interface PictureLoader {
  loadAsync(url: string): Promise<THREE.Texture>;
}

/**
 * Loads pictures (WebP, PNG, JPEG) into textures like three's `TextureLoader`, unpacked beside the page. An `<img>` is
 * unpacked by the browser when the texture first goes to the GPU, and the page stands still for it, also after
 * `img.decode()`: 125 ms for a 2048 picture on a desktop, 3 ms with this. The pixels are the same.
 *
 *   const map = await pictureLoader().loadAsync('brick.webp');
 *   map.colorSpace = THREE.SRGBColorSpace;
 *
 * The rows are turned over while unpacking, so the texture has `flipY` false and still lies as one of a `TextureLoader`:
 * leave its `flipY` alone. For a picture that belongs to a glTF model (a `TextureLoader` with `flipY = false`) pass
 * `{ flipY: false }`. The download goes through `fetch`, so `retryFetch` covers it. Without `createImageBitmap` (tests,
 * old browsers) it is a `TextureLoader`.
 */
export function pictureLoader(options: { flipY?: boolean; manager?: THREE.LoadingManager } = {}): PictureLoader {
  const { flipY = true, manager } = options;
  if (typeof createImageBitmap === 'undefined' || typeof fetch === 'undefined') {
    const plain = new THREE.TextureLoader(manager);
    return {
      async loadAsync(url) {
        const map = await plain.loadAsync(url);
        map.flipY = flipY;
        return map;
      },
    };
  }
  const loader = new THREE.ImageBitmapLoader(manager).setOptions({ premultiplyAlpha: 'none', imageOrientation: flipY ? 'flipY' : 'from-image' });
  return {
    async loadAsync(url) {
      const map = new THREE.Texture(await loader.loadAsync(url));
      map.name = url.split(/[?#]/)[0].split('/').pop()!.slice(0, 80);
      map.flipY = false;
      map.needsUpdate = true;
      return map;
    },
  };
}
