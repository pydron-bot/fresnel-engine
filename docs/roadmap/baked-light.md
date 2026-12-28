# Baked light

Light that bounces off walls and floors, worked out once and kept in a file. For places that daylight hardly reaches: garages, rooms, tunnels. Experimental: names and the file format may still change. No game uses it yet.

[The page](https://deeek.org/fresnel-engine/features/baked-light/index.html) takes `?view=garage|ramp|room`, `?time=noon|dusk|night`, `?baked=off`, `?blackout=1`, `?tier=phone|low|medium|high|ultra` and `?backend=webgl`. With baked light off, the same lamps are point lights without shadows and the sky light is flat.

## Bake

A scene is a JSON file of boxes, lamps, two directions of the sun and grids of probes ([the page's scene](../../examples/features/baked-light/scene.json)):

```bash
node scripts/bake-light.mjs scene.json out.fblt
```

It takes seconds to minutes on one core, and the same scene always gives the same bytes. Three things in the scene decide how good the result is:

- **A room for each closed grid.** Give a grid a `room`: the faces of its walls, floor and ceiling (`min`, `max`) and its doors and windows (`openings`, each the hole as a box as thick as the wall). Its light then stops at the walls and comes out through the openings only. A grid without a room is open to all sides, and its light would pass a wall that stands there.
- **A layer of probes in every floor.** Probes inside a box are left out, and that is what keeps the storeys of a garage apart. If no layer lies in the floor, light from below shows above it.
- **Who draws the lamps.** The lamp channel holds the light that comes straight from the lamps and what bounces, so it replaces them. With `lampDirect: false` it holds only what bounces, for lamps that stay real lights. All lamps of a file have one colour.

## Use it

```ts
import * as THREE from 'three/webgpu';
import {
  applyBakedLightEmissive, applyBakedProbeLight, createBakedAtlasTexture, createBakedLightUniforms, createBakedProbeTexture, decodeFblt,
} from 'fresnel-engine/webgpu';

const response = await fetch('garage.fblt');
const baked = decodeFblt(new Uint8Array(await response.arrayBuffer()));
const light = createBakedLightUniforms();

// Walls and floors: the lightmap, over the second set of UVs (the `faces` rects of the scene, through `insetUvRect`).
const atlas = createBakedAtlasTexture(baked);
const wall = new THREE.MeshStandardNodeMaterial({ color: 0xccc4b8 });
applyBakedLightEmissive(wall, atlas, 0xccc4b8, light);

// Everything else, moving or not: the probes.
const [grid] = baked.probeGrids;
const probes = createBakedProbeTexture(grid);
const car = new THREE.MeshStandardNodeMaterial({ color: 0xf0f2f4 });
applyBakedProbeLight(car, probes, grid, light, 0xf0f2f4, { outsideSky: 0.55 });

/** As the hour changes, with weights that change smoothly. Clouds and rain dim the first three, a blackout the last. */
function setHour(day: number, dusk: number, lamps: number) {
  light.uSkyColor.value.set(0x88b8ef).multiplyScalar(0.2 + 0.55 * day);
  light.uNoonBounceColor.value.set(0xffe9c8).multiplyScalar(day * (1 - dusk));
  light.uDuskBounceColor.value.set(0xff9b5a).multiplyScalar(dusk);
  light.uLampColor.value.set(0xffcb7b).multiplyScalar(lamps);
}
setHour(1, 0, 0);

/** When the place is left. */
function dispose() {
  atlas.dispose();
  probes.dispose();
}
```

Both functions take the material's `emissiveNode`. A material that already glows adds `createBakedProbeIrradianceNode(...)` times its colour itself. Take the flat sky light (a `HemisphereLight`) down where baked light covers, or the sky counts twice.

Something that leaves through a door loses the grid's light over `fadeMargin` metres (2.5 by default), and the side turned away from the building first. `outsideSky` is the share of the sky colour it gets there instead. For anything lit on the processor, multiply `sampleProbeGrid` by `probeGridReach`: that is the same sum as the shader's.

## When the place changes

A file keeps a number made from the scene it was baked from. Compare the two in a test or while developing, or the old light stays where a wall used to be:

```ts
import { decodeFblt, isBakedLightStale, type BakeSceneSpec } from 'fresnel-engine/webgpu';

declare const bytes: Uint8Array, scene: BakeSceneSpec;
if (isBakedLightStale(decodeFblt(bytes), scene)) console.warn('Bake this place again');
```

If the scene is made from a map, make it again from the map in that test. `decodeFblt` throws on a file that is cut short or of another version.

## What it costs

| | |
|---|---|
| The page's file, garage and room | 519 KB, 111 KB with brotli |
| On the graphics chip | 519 KB: a 512×256 lightmap and two small probe textures |
| Walls and floors | 1 texture read a pixel, 1 texture unit |
| Everything lit by probes | 16 texture reads a pixel and 1 texture unit **for each grid** in the material |
| Draw calls | none of its own |
| When the hour or the lamps change | numbers only, nothing compiled |

WebGL 2 gives a material 16 texture units, and WebGPU 16 textures in a shader stage. On a phone, light with probes what is small on the screen, one grid to a material, and give large faces the lightmap.

## Limits

- Light bounces once. Occluders are boxes that stand along the axes: a ramp or a round pillar has to be made of boxes or left out.
- The sun's bounce is known for two directions only (noon and dusk). Between them it is a mix.
- Colour that walls throw is in the probes, not in the lightmap.
- Moving things are lit by the place, but the place does not notice them: a car throws no baked shadow.
- Frame times in the reports of the trial ([first](../benchmarks/j79_baked_light.md), [garage and room](../benchmarks/j91_baked_light_garage_room.md)) are from a Quadro P1000 and from an earlier version of the page, whose lamps gave no light with baked light off.

## Not in Curbside

A trial lit Palmera's bridges, the Skyway and the pier with it. In pictures with and without it, by day and at dusk there was next to no difference, and at night the undersides turned warm from lamps that the game does not draw ([report](../benchmarks/j85_baked_light_under_bridges.md)). Open bridges get enough sky as it is, and that trial read 48 more texels a pixel. It is worth another try once a town has a garage or a hall to drive into.
