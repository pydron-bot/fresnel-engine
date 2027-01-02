import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { pictureLoader } from '../src/core/pictureLoader';
import { loadStreetTiles } from '../examples/curbside-city/streetMaterials';

const image = { width: 4, height: 2, close() {} };
const browser = (answer = async () => new Response('x')) => {
  const unpack = vi.fn(async (_blob: Blob, _o?: ImageBitmapOptions) => image as ImageBitmap), img = vi.spyOn(THREE.TextureLoader.prototype, 'load');
  vi.stubGlobal('createImageBitmap', unpack);
  vi.stubGlobal('fetch', vi.fn(answer));
  return { unpack, img };
};
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('pictures unpacked beside the page', () => {
  it('turns the rows while unpacking and never uses an <img>', async () => {
    const { unpack, img } = browser();
    const map = await pictureLoader().loadAsync('http://x/a/brick.webp?v=3');
    expect(unpack.mock.calls[0][1]).toMatchObject({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });
    expect([map.image, map.flipY, map.name, map.version]).toEqual([image, false, 'brick.webp', 1]);
    await pictureLoader({ flipY: false }).loadAsync('http://x/model.webp');
    expect(unpack.mock.calls[1][1]!.imageOrientation).toBe('from-image');
    expect(img).not.toHaveBeenCalled();
  });

  it('says so when a picture cannot be had', async () => {
    browser(async () => { throw new TypeError('Failed to fetch'); });
    await expect(pictureLoader().loadAsync('http://x/none.webp')).rejects.toThrow('Failed to fetch');
  });

  it('is a TextureLoader where nothing else can unpack', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => new THREE.Texture());
    expect((await pictureLoader().loadAsync('a')).flipY).toBe(true);
    expect((await pictureLoader({ flipY: false }).loadAsync('a')).flipY).toBe(false);
  });

  it("loads Curbside's streets this way", async () => {
    const { unpack, img } = browser();
    const { tiles } = await loadStreetTiles('http://x/', 1024, 'v');
    expect(Object.values(tiles).map((t) => t!.image)).toEqual(Array(4).fill(image));
    expect(unpack).toHaveBeenCalledTimes(4);
    expect(img).not.toHaveBeenCalled();
  });
});
