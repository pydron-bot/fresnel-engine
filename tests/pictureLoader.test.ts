import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { pictureLoader } from '../src/core/pictureLoader';
import { loadStreetTiles } from '../examples/curbside-city/streetMaterials';

const image = { width: 4, height: 2, close() {} };
/** What an `<img>` would have given. */
const byImg = () => vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => Object.assign(new THREE.Texture<HTMLImageElement>(), { name: 'img' }));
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
    // Safari 17.0, Chrome 111 and Firefox 110 refuse a picture for a word they don't know: so none.
    expect(unpack.mock.calls[1][1]).not.toHaveProperty('imageOrientation');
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

  it.each([
    ['Safari 16', 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1', true],
    ['Safari 17', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', false],
    ['Firefox 97', 'Mozilla/5.0 (X11; Linux x86_64; rv:97.0) Gecko/20100101 Firefox/97.0', true],
    ['Firefox 110', 'Mozilla/5.0 (X11; Linux x86_64; rv:110.0) Gecko/20100101 Firefox/110.0', false],
    ['Chrome 111', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Safari/537.36', false],
  ])('in %s', async (_name, userAgent, plain) => {
    const { unpack } = browser();
    vi.stubGlobal('navigator', { userAgent });
    byImg();
    expect((await pictureLoader({ flipY: false }).loadAsync('http://x/a.webp')).name).toBe(plain ? 'img' : 'a.webp');
    expect(unpack).toHaveBeenCalledTimes(plain ? 0 : 1);
  });

  it('has an <img> do it where the browser refuses a picture', async () => {
    const { unpack } = browser();
    unpack.mockRejectedValue(new TypeError('The provided value is not a valid enum value'));
    const img = byImg();
    const map = await pictureLoader({ flipY: false }).loadAsync('http://x/a.webp');
    expect([map.name, map.flipY, img.mock.calls.length]).toEqual(['img', false, 1]);
  });

  it('lets go of the unpacked picture with its texture, or once it is on the GPU', async () => {
    const { unpack } = browser(), closed: number[] = [];
    unpack.mockImplementation(async () => { const n = unpack.mock.calls.length; return { width: 4, height: 2, close: () => closed.push(n) } as unknown as ImageBitmap; });
    const kept = await pictureLoader().loadAsync('http://x/kept.webp'), sent = await pictureLoader({ once: true }).loadAsync('http://x/sent.webp');
    for (const map of [kept, sent]) (map.onUpdate as ((t: THREE.Texture) => void) | null)?.(map);
    expect(closed).toEqual([2]);
    expect(sent.image).toEqual({ width: 4, height: 2 });
    kept.dispose();
    sent.dispose();
    expect(closed).toEqual([2, 1]);
    // A smaller copy on a canvas took its place: that goes too.
    const small = await pictureLoader({ once: true }).loadAsync('http://x/small.webp'), canvas = { width: 2, height: 1, getContext() {} };
    small.image = canvas;
    (small.onUpdate as unknown as (t: THREE.Texture) => void)(small);
    expect([small.image, canvas.width, closed]).toEqual([{ width: 2, height: 1 }, 0, [2, 1, 3]]);
  });

  it("loads Curbside's streets this way", async () => {
    const { unpack, img } = browser();
    const { tiles } = await loadStreetTiles('http://x/', 1024, 'v');
    expect(Object.values(tiles).map((t) => t!.image)).toEqual(Array(4).fill(image));
    expect(unpack).toHaveBeenCalledTimes(4);
    expect(img).not.toHaveBeenCalled();
  });
});
