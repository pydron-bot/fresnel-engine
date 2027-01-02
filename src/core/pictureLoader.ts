import * as THREE from 'three/webgpu';

/** What loads a picture into a texture: three's `TextureLoader`, {@link pictureLoader}, or a stand-in of a test. */
export interface PictureLoader {
  loadAsync(url: string): Promise<THREE.Texture>;
}

/** How {@link pictureLoader} loads. */
export interface PictureLoaderOptions {
  /** Turn the rows over, as a `TextureLoader` does (default true). False for a picture that belongs to a glTF model. */
  flipY?: boolean;
  /**
   * Let go of the unpacked picture (4 bytes a pixel: 16 MB for one of 2048) as soon as it is on the GPU. For pictures
   * that are sent there once: one renderer, no `needsUpdate` later, no copy of the texture. Of its `image` only `width`
   * and `height` stay. After the GPU was lost, load it again (default false).
   */
  once?: boolean;
  manager?: THREE.LoadingManager;
}

/** Browsers whose picture bitmaps three's `GLTFLoader` doesn't use either: Safari before 17, Firefox before 98. */
function unpacks(): boolean {
  if (typeof createImageBitmap === 'undefined' || typeof fetch === 'undefined') return false;
  const agent = typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? '');
  const safari = /^((?!chrome|android).)*safari/i.test(agent) ? /Version\/(\d+)/.exec(agent) : null, firefox = /Firefox\/(\d+)/.exec(agent);
  return !(safari && +safari[1] < 17) && !(firefox && +firefox[1] < 98);
}

/** The memory of a texture's picture goes now and not when the browser gets round to it. Its size stays, for whoever asks. */
function letGo(map: THREE.Texture, picture: ImageBitmap): void {
  // (Somebody may have put a smaller one in its place, drawn on a canvas.)
  const now = map.image as ImageBitmap | HTMLCanvasElement;
  map.image = { width: now.width, height: now.height };
  if ('getContext' in now) now.width = now.height = 0;
  picture.close();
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
 * `{ flipY: false }`. The download goes through `fetch`, so `retryFetch` covers it. Where the browser can't unpack this
 * way, or won't, it is a `TextureLoader`.
 *
 * The unpacked picture stays in memory until the texture's `dispose`; with `{ once: true }` only until it is on the GPU.
 */
export function pictureLoader(options: PictureLoaderOptions = {}): PictureLoader {
  const { flipY = true, once = false, manager } = options;
  const plain = async (url: string): Promise<THREE.Texture> => {
    const map = await new THREE.TextureLoader(manager).loadAsync(url);
    map.flipY = flipY;
    return map;
  };
  if (!unpacks()) return { loadAsync: plain };
  // (Nothing is said where nothing is turned: that is how it is anyway, and browsers that don't know the word for it,
  // Safari before 17.2 among them, refuse the picture for it.)
  const loader = new THREE.ImageBitmapLoader(manager).setOptions({ premultiplyAlpha: 'none', ...(flipY ? { imageOrientation: 'flipY' } : {}) });
  return {
    async loadAsync(url) {
      let picture: ImageBitmap;
      try {
        picture = await loader.loadAsync(url);
      } catch (e) {
        // Refused, or not to be had. An `<img>` knows; if it can't either, the first reason is the better one.
        return plain(url).catch(() => { throw e; });
      }
      const map = new THREE.Texture(picture);
      map.name = url.split(/[?#]/)[0].split('/').pop()!.slice(0, 80);
      map.flipY = false;
      map.needsUpdate = true;
      const gone = (): void => {
        map.removeEventListener('dispose', gone);
        map.onUpdate = null;
        letGo(map, picture);
      };
      map.addEventListener('dispose', gone);
      if (once) map.onUpdate = gone;
      return map;
    },
  };
}
