import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
// @ts-expect-error -- three ships no types for it
import Textures from 'three/src/renderers/common/Textures.js';
import Info from 'three/src/renderers/common/Info.js';
import { estimateTextureBytes, PerfProbe } from '../src/webgpu/core/perfProbe';

describe('Job 435 — cached texture size estimate without private three API', () => {
  it('computes accurate byte counts across formats, mips, and 3D textures', () => {
    const rgba8 = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
    expect(estimateTextureBytes(rgba8, { width: 4, height: 4, depth: 1, levels: 1 })).toBe(64);
    expect(estimateTextureBytes(rgba8, { width: 4, height: 4, depth: 1, levels: 3 })).toBe(64 + 16 + 4);

    const bone = new THREE.DataTexture(new Float32Array(8 * 8 * 4), 8, 8, THREE.RGBAFormat, THREE.FloatType);
    expect(estimateTextureBytes(bone, { width: 8, height: 8, depth: 1, levels: 1 })).toBe(1024);

    const r16f = new THREE.DataTexture(new Uint16Array(16 * 16), 16, 16, THREE.RedFormat, THREE.HalfFloatType);
    expect(estimateTextureBytes(r16f, { width: 16, height: 16, depth: 1, levels: 1 })).toBe(512);

    const tex3d = new THREE.Data3DTexture(new Uint8Array(4 * 4 * 4 * 4), 4, 4, 4);
    tex3d.format = THREE.RGBAFormat;
    tex3d.type = THREE.UnsignedByteType;
    expect(estimateTextureBytes(tex3d, { width: 4, height: 4, depth: 4, levels: 2 })).toBe(256 + 32);
  });

  it('invalidates cached size when dimensions or format change', () => {
    const tex = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
    expect(estimateTextureBytes(tex, { width: 4, height: 4, depth: 1, levels: 1 })).toBe(64);
    expect(estimateTextureBytes(tex, { width: 8, height: 4, depth: 1, levels: 1 })).toBe(128);
    tex.type = THREE.FloatType;
    expect(estimateTextureBytes(tex, { width: 8, height: 4, depth: 1, levels: 1 })).toBe(512);
  });

  it('never calls private info._getTextureMemorySize and records real uploadBytes in PerfProbe', () => {
    const spy = vi.fn(() => {
      throw new Error('should never be called');
    });
    const tex = new THREE.DataTexture(new Float32Array(3 * 254 * 4), 3, 254, THREE.RGBAFormat, THREE.FloatType);
    const backend = {
      updateTexture: (_t: THREE.Texture, _opts: { width: number; height: number; depth: number; levels: number }) => {},
    };
    const fake = { backend, _nodes: {}, info: { _getTextureMemorySize: spy } } as unknown as Parameters<typeof PerfProbe.attach>[0];
    const probe = PerfProbe.attach(fake, { autoWarmFrames: 1e9, hitchThresholdMs: 0 });
    probe.beginFrame();
    backend.updateTexture(tex, { width: 3, height: 254, depth: 1, levels: 1 });
    backend.updateTexture(tex, { width: 3, height: 254, depth: 1, levels: 1 });
    probe.endFrame();
    expect(spy).not.toHaveBeenCalled();
    expect(probe.hitches.length).toBeGreaterThanOrEqual(0);
    // Access latest uploadBytes via internal window check when hitchThresholdMs=0
    const win = (probe as unknown as { win: { uploadBytes: number } }).win;
    expect(win.uploadBytes).toBe(3 * 254 * 16 * 2);
    probe.detach();
  });
});

describe('texture sizes beside three\u2019s own count', () => {
  type Options = { width: number; height: number; depth: number; levels: number };
  const info = new Info() as unknown as { _getTextureMemorySize(t: THREE.Texture, o: Options): number };
  /** What three's `Textures.updateTexture` hands the backend for this texture. */
  const optionsOf = (t: THREE.Texture): Options => {
    const own = Textures.prototype;
    const { width, height, depth } = own.getSize(t, {});
    let levels = own.needsMipmaps(t) ? own.getMipLevels.call(own, t, width, height) : 1;
    if ((t as THREE.CubeTexture).isCubeTexture && t.mipmaps!.length > 0 && !t.isRenderTargetTexture) levels++;
    return { width, height, depth, levels };
  };
  const set = <T extends THREE.Texture>(t: T, values: Partial<THREE.Texture>): T => Object.assign(t, values);
  /** Levels of a block format with 4\u00d74 blocks. */
  const blocks = (size: number, levels: number, perBlock: number, layers = 1) => Array.from({ length: levels }, (_, i) => {
    const side = Math.max(1, size >> i), n = Math.ceil(side / 4);
    return { data: new Uint8Array(n * n * perBlock * layers), width: side, height: side };
  });
  const faces = <T>(make: () => T): T[] => Array.from({ length: 6 }, make);
  const compressedCube = (size: number, levels: number, format: THREE.CompressedPixelFormat, perBlock: number) =>
    new THREE.CompressedCubeTexture(
      faces(() => ({ width: size, height: size, mipmaps: blocks(size, levels, perBlock) })) as never, format, THREE.UnsignedByteType,
    );
  const picture = (width: number, height: number) => ({ width, height }) as never;
  const plainCube = (values: Partial<THREE.Texture>) => set(new THREE.CubeTexture(faces(() => picture(256, 256))), values);

  const cases: [string, () => THREE.Texture, number][] = [
    ['2D', () => set(new THREE.Texture(picture(256, 128)), { generateMipmaps: false }), 131_072],
    ['2D with generated mipmaps', () => new THREE.Texture(picture(256, 256)), 349_524],
    ['2D, not square, with generated mipmaps', () => new THREE.Texture(picture(300, 7)), 10_784],
    ['2D with its own mipmaps', () => set(new THREE.DataTexture(new Uint8Array(64), 4, 4), { mipmaps: blocks(4, 3, 4) as never }), 84],
    ['half float', () => new THREE.DataTexture(new Uint16Array(64 * 64 * 4), 64, 64, THREE.RGBAFormat, THREE.HalfFloatType), 32_768],
    ['R11G11B10', () => new THREE.DataTexture(new Uint32Array(64), 8, 8, THREE.RGBFormat, THREE.UnsignedInt101111Type), 256],
    ['depth, 16 bits', () => new THREE.DepthTexture(128, 64, THREE.UnsignedShortType), 16_384],
    ['depth, 32 bits', () => new THREE.DepthTexture(128, 64, THREE.FloatType), 32_768],
    ['depth with stencil', () => new THREE.DepthTexture(128, 64, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat), 32_768],
    ['depth in layers', () => new THREE.DepthTexture(64, 64, THREE.FloatType, undefined, undefined, undefined, undefined, undefined, undefined, undefined, 3), 49_152],
    ['depth cube', () => new THREE.CubeDepthTexture(64, THREE.FloatType), 98_304],
    ['cube', () => plainCube({ generateMipmaps: false }), 1_572_864],
    ['cube with generated mipmaps', () => plainCube({}), 2_097_144],
    ['cube with its own mipmaps', () => plainCube({ mipmaps: [{}, {}] as never }), 2_064_384],
    ['cube of data textures', () => set(new THREE.CubeTexture(faces(() => new THREE.DataTexture(new Uint16Array(64), 4, 4, THREE.RGBAFormat, THREE.HalfFloatType)) as never), { type: THREE.HalfFloatType, generateMipmaps: false }), 768],
    ['cube render target', () => new THREE.CubeRenderTarget(32, { type: THREE.HalfFloatType }).texture, 49_152],
    ['3D', () => new THREE.Data3DTexture(new Uint8Array(16 * 8 * 4 * 4), 16, 8, 4), 2_048],
    ['3D with generated mipmaps', () => set(new THREE.Data3DTexture(new Uint8Array(16 ** 3 * 4), 16, 16, 16), { format: THREE.RGBAFormat, generateMipmaps: true }), 18_724],
    ['array', () => set(new THREE.DataArrayTexture(new Uint8Array(16 * 16 * 5 * 4), 16, 16, 5), { format: THREE.RGBAFormat }), 5_120],
    ['array with generated mipmaps', () => set(new THREE.DataArrayTexture(new Uint8Array(16 * 16 * 5 * 4), 16, 16, 5), { format: THREE.RGBAFormat, generateMipmaps: true }), 6_820],
    ['compressed 2D, BC7', () => new THREE.CompressedTexture(blocks(256, 9, 16) as never, 256, 256, THREE.RGBA_BPTC_Format), 87_408],
    ['compressed 2D, BC1', () => new THREE.CompressedTexture(blocks(256, 9, 8) as never, 256, 256, THREE.RGB_S3TC_DXT1_Format), 43_704],
    ['compressed 2D, its data let go', () => new THREE.CompressedTexture([{ width: 256, height: 256, data: null }] as never, 256, 256, THREE.RGBA_BPTC_Format), 65_536],
    ['compressed 2D, no mipmap entries', () => new THREE.CompressedTexture([], 256, 256, THREE.RGBA_ASTC_6x6_Format), 29_584],
    ['compressed array', () => new THREE.CompressedArrayTexture(blocks(64, 3, 16, 4) as never, 64, 64, 4, THREE.RGBA_BPTC_Format), 21_504],
    ['compressed cube, BC7', () => compressedCube(256, 3, THREE.RGBA_BPTC_Format, 16), 516_096],
    ['compressed cube, BC1', () => compressedCube(256, 3, THREE.RGB_S3TC_DXT1_Format, 8), 258_048],
    ['compressed cube, ETC1', () => compressedCube(256, 3, THREE.RGB_ETC1_Format, 8), 258_048],
  ];

  it.each(cases)('%s', (_name, make, bytes) => {
    const options = optionsOf(make());
    expect(info._getTextureMemorySize(make(), options)).toBe(bytes);
    // With the options of an upload, and with nothing but the texture.
    expect(estimateTextureBytes(make(), options)).toBe(bytes);
    expect(estimateTextureBytes(make())).toBe(bytes);
  });

  it('a compressed texture counts the bytes it really uploads', () => {
    const cube = compressedCube(256, 3, THREE.RGBA_BPTC_Format, 16);
    const held = (cube.image as unknown as { mipmaps: { data: Uint8Array }[] }[]).flatMap((face) => face.mipmaps).reduce((n, m) => n + m.data.byteLength, 0);
    expect(estimateTextureBytes(cube)).toBe(held);
  });

  it('a compressed cube does not make a hitch report too large', () => {
    const backend = { updateTexture: (_t: THREE.Texture, _o: Options) => {} };
    const probe = PerfProbe.attach({ backend, _nodes: {} } as unknown as Parameters<typeof PerfProbe.attach>[0], { autoWarmFrames: 1e9 });
    const cube = compressedCube(256, 3, THREE.RGBA_BPTC_Format, 16);
    probe.beginFrame();
    backend.updateTexture(cube, optionsOf(cube));
    expect((probe as unknown as { win: { uploadBytes: number } }).win.uploadBytes).toBe(516_096);
    probe.detach();
  });

  it('a format three does not know counts as the data it holds', () => {
    const odd = 987_654 as THREE.CompressedPixelFormat;
    expect(estimateTextureBytes(new THREE.CompressedTexture(blocks(16, 2, 16) as never, 16, 16, odd))).toBe(256 + 64);
    expect(estimateTextureBytes(compressedCube(16, 2, odd, 16))).toBe(6 * (256 + 64));
  });

  it('counts a video by its picture, follows a change, and gives 0 for what has no size yet', () => {
    const video = { videoWidth: 64, videoHeight: 32, width: 0, height: 0 };
    expect(estimateTextureBytes({ image: video })).toBe(64 * 32 * 4);
    const t = new THREE.Texture(picture(8, 8));
    expect(estimateTextureBytes(t)).toBe(340);
    t.generateMipmaps = false;
    expect(estimateTextureBytes(t)).toBe(256);
    for (const empty of [null, undefined, 7, new THREE.Texture(), new THREE.CubeTexture()]) expect(estimateTextureBytes(empty)).toBe(0);
  });
});
