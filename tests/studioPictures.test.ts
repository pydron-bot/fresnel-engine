import { it, expect } from 'vitest';
import { canonicalFinish, matchMap, textureBytes } from '../src/experimental/materialsShelf/pictures';
import { box, encodeScene, decodeScene } from '../src/experimental/scene';
import { cloneSurface, encodeMaterialPreset, decodeMaterialPreset } from '../src/experimental/materials';
import { DEFAULT_LAYER_SETTINGS } from '../src/experimental/materialsShelf/recipes';
import { writeZip } from '../src/experimental/zipWriter';
import { pictures } from '../examples/studio/shell/pictureImport';
const data =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvYqwAAAABJRU5ErkJggg==';
const tile = { data, width: 1, height: 1 };

it.each([
  ['slab_Color.jpg', 'color'],
  ['brick_arm_1k.jpg', 'orm'],
  ['brick_nor_gl_1k.jpg', 'normal'],
  ['wood_diff_1k.jpg', 'color'],
  ['oak_BaseColor.png', 'color'],
  ['rusty_metal_BaseColor.jpg', 'color'],
  ['dirty_metal_AmbientOcclusion.jpg', 'occlusion'],
  ['metal_brushed_Emission.jpg', 'glow'],
  ['wood_albedo.jpeg', 'color'],
  ['wall_NormalGL_2K.png', 'normal'],
  ['wall_NormalDX.png', 'normal'],
  ['wall_Roughness.png', 'roughness'],
  ['metal_ORM.png', 'orm'],
  ['pavers_AO.png', 'occlusion'],
  ['grass_mask.png', 'opacity'],
  ['metal_Metallic.png', 'metalness'],
  ['brick_Displacement.webp', 'height'],
  ['lamps_Emissive.png', 'glow'],
])('routes %s', (file, slot) => expect(matchMap(file)).toEqual({ slot, directX: file.includes('DX') }));

it('preserves edited layers on a model part and inside a material file', () => {
  const n = box('Finish');
  n.surface.coats = [
    {
      part: '0.1:2',
      recipe: 'steel',
      layers: { ...DEFAULT_LAYER_SETTINGS },
      finish: { roughness: 0.4, images: { orm: tile }, rotation: 45, directX: true },
    },
  ];
  const s = decodeScene(encodeScene({ version: 1, nodes: [n] })).nodes[0].surface;
  expect(s).toEqual(n.surface);
  const copy = cloneSurface(s);
  const preset = decodeMaterialPreset(
    encodeMaterialPreset({ format: 'fresnel-material-v1', id: 'Steel', surface: copy }),
  );
  expect(preset.surface).toEqual(s);
  copy.coats![0].finish!.images!.orm!.width = 2;
  expect(s.coats![0].finish!.images!.orm!.width).toBe(1);
});

it('rejects unsupported, oversized and external data', () => {
  for (const bad of [
    { metalness: 1.1 },
    { ior: Infinity },
    { color: 'red' },
    { foo: true },
    { images: { uv: tile } },
    { images: { normal: { ...tile, width: 4096 } } },
    { images: { height: { ...tile, data: 'https://invalid.invalid' } } },
  ])
    expect(() => canonicalFinish(bad)).toThrow();
});
it('counts mipmaps, shared linear images and the absent phone height', () => {
  const f = {
    images: { orm: tile, roughness: tile, color: tile, height: { ...tile, data: 'other', width: 4, height: 2 } },
  };
  expect(textureBytes(f, true)).toBe(8);
  expect(textureBytes(f, false)).toBe(52);
});
it('reads nested images from a set and ignores documentation', async () => {
  const zip = await writeZip(
    [
      ['textures/test_NormalDX.png', async () => new Uint8Array([1, 2, 3]).buffer],
      ['license.txt', async () => 'test'],
    ],
    true,
  );
  const list = await pictures([new File([zip], 'test.zip')]);
  expect(list.map((p) => p.name)).toEqual(['textures/test_NormalDX.png']);
  expect((await list[0].read()).size).toBe(3);
});
it('stops before decoding a set over budget', async () => {
  await expect(pictures(Array.from({ length: 25 }, () => new File(['abc'], 'test.png')))).rejects.toThrow(
    '24 pictures',
  );
});

import { vi } from 'vitest';
import * as T from 'three/webgpu';
import { chartMeters, useMaps } from '../tools/editor/finishMaps';
import { finishMaterial } from '../tools/editor/coats';
import { MATERIAL_RECIPES } from '../src/experimental/materialsShelf/recipes';

const basic = {
  recipe: 'brick',
  part: '',
  layers: DEFAULT_LAYER_SETTINGS,
  finish: { plain: true, ior: 1.5, clearcoat: 0 },
};
it('uses a standard material until physical settings are needed and never edits the shelf', () => {
  const standard = finishMaterial(basic);
  expect(standard.material).not.toBeInstanceOf(T.MeshPhysicalNodeMaterial);
  standard.dispose();
  for (const r of MATERIAL_RECIPES) {
    const h = finishMaterial({
      ...basic,
      recipe: r.id,
      finish: {
        rotation: 80,
        roughness: 0.127,
        clearcoat: 0.5,
        transmission: 0.7,
        thickness: 0.23,
        sheen: 0.21,
        anisotropy: 0.9,
        iridescence: 0.4,
        sssMm: 1,
      },
    });
    expect(h.material).toBeInstanceOf(T.MeshPhysicalNodeMaterial);
    expect(h.material).toMatchObject({
      transmission: 0.7,
      thickness: 0.23,
      sheen: 0.21,
      anisotropy: 0.9,
      iridescence: 0.4,
      clearcoat: 0.5,
    });
    expect(h.recipe.roughness).toBe(0.127);
    expect(h.recipe.sssMm).toEqual([1, 1, 1]);
    expect(r.roughness).not.toBe(0.127);
    h.dispose();
  }
});
it('shares maps by data and color space, skips dormant channels and releases at last use', () => {
  const loader = vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation(() => new T.Texture());
  try {
    const finish = {
      images: {
        color: tile,
        orm: tile,
        normal: tile,
        height: { ...tile, data: 'height' },
        glow: { ...tile, data: 'glow' },
      },
      glow: 0,
      normalStrength: 0,
    };
    const a = useMaps(finish, true),
      b = useMaps(finish, false);
    expect(loader).toHaveBeenCalledTimes(3);
    expect(Object.keys(a.textures)).toEqual(['color', 'orm']);
    expect(a.textures.color?.colorSpace).toBe(T.SRGBColorSpace);
    expect(a.textures.orm?.colorSpace).toBe(T.NoColorSpace);
    expect(a.textures.orm).toBe(b.textures.orm);
    const dispose = vi.spyOn(a.textures.orm!, 'dispose');
    a.dispose();
    expect(dispose).not.toHaveBeenCalled();
    b.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  } finally {
    loader.mockRestore();
  }
});
it('measures indexed and unindexed charts and projects boxes and unusable UVs', () => {
  const g = new T.PlaneGeometry(2, 2);
  expect(chartMeters(g)).toBeCloseTo(2);
  expect(chartMeters(g.toNonIndexed())).toBeCloseTo(2);
  expect(chartMeters(new T.BoxGeometry())).toBe(0);
  const empty = g.clone();
  empty.attributes.uv.array.fill(0);
  expect(chartMeters(empty)).toBe(0);
  expect(chartMeters(g.clone().deleteAttribute('uv'))).toBe(0);
});

import { coatChange } from '../src/experimental/materialsShelf/coats';
it('restores one inherited slot without duplicating all the other images', () => {
  const before = coatChange([], '', basic);
  const restored = coatChange(before, '0.1:0');
  expect(restored).toHaveLength(1);
  expect(restored![0].original).toEqual(['0.1:0']);
  expect(before![0].original).toBeUndefined();
  expect(coatChange(restored, '0.1:0', basic)![0]).toEqual(before![0]);
  expect(
    encodeScene({
      version: 1,
      nodes: [{ ...box('parts'), surface: { ...box('parts').surface, coats: restored } }],
    }),
  ).toContain('0.1:0');
});
