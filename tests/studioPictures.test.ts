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
  ['oak_BaseColor.png', 'color'],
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
