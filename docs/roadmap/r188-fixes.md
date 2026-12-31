# r188 shadow and grass fixes

Follow-up to the [original comparison](r188-pictures.md). The release branch still says 115, but the release number moved to 116.

## Why the palm cast a solid wedge

In r188 the shadow override can leave out an opaque material's colour node. Discarding the space between leaves inside that node still works for the camera. The shadow map sees the uncut rectangle. Keep one visibility expression for both passes, including the same cutoffs and complementary fades. The shader tests build the real three shadow override in GLSL and WGSL.

| Where | What the shadow sees |
| --- | --- |
| [Hyper trees](../../src/webgpu/foliage/hyperTrees.ts), [seasonal trees](../../src/webgpu/foliage/trees.ts) | Leaf atlas or procedural needles, seasonal loss and level fades where used. Wood still casts. |
| [Biomes](../../src/webgpu/foliage/hyperBiomes.ts), [undergrowth](../../src/webgpu/foliage/hyperUndergrowth.ts), [fields](../../src/webgpu/foliage/foliageField.ts) | Tree, shrub and hedge cutouts. Field casters also follow the two fade edges. |
| [Wall openings](../../src/render/seeThrough.ts), [construction](../../src/webgpu/stylized/printedConstruction.ts) | The shared shadow mask combines the existing cut with each opening or moving edge. Removing the effect restores the earlier mask. |

The other discards have different roles. Foliage atlas bakes, distant billboards, ferns, Render Lab hair cards and scan window effects do not cast. The same holds for the highway verge, wake spray, particles, ground ribbons, decals, sea, mud patch, relief mesh and the parallax surface examples. In the mud example only the wheel casts. Standing planet renders its own sun map with a separate leaf cut. The canopy opening is deliberately camera-only so that a passing camera does not switch off the shade.

## Why Test Lake sparkled

The blades are opaque triangles. There is no alpha hash to tune. The strip between the lanes was a rough Standard surface, while each blade used Lambert lighting and an estimate of the sky reflection. The normal was supplied in world space where three expected view space. The projection also bypassed the normal position path. The two lighting models diverged further in r188.

To isolate the change, hide just the blades at the same camera pose. The exposed median's average RGB moved from about (128, 193, 96) to (139, 200, 108) by day and from (7, 136, 69) to (27, 137, 94) at night. The old blade material barely changed. Changing just its material class left the orientation and position errors in place.

[Blade grass](../../examples/curbside-city/foliage/bladeGrass.ts) now uses the ground's roughness, metalness, sky texture and sky gain. Three computes view position from the bent blade position. The normal follows the floor more closely on short lawns and is rotated into view space. Wind, flattening and backlighting through the tips remain. The four layers and their density are unchanged. The reflection and physical lighting cost more fragment work. Software captures cannot establish a phone frame budget.

## Reproduce

Run on the Linux visual-test setup with DejaVu Sans and the same Chromium and SwiftShader versions. For the grass check keep the original PNGs. A compressed reference or a block average can lose the isolated highlights.

```sh
npm test -- tests/foliageShadows.test.ts tests/foliageField.test.ts tests/shadowMask.test.ts tests/curbsideBladeGrass.test.ts
npm run build:site
npm run test:visual -- --only=foliage
npm run test:visual -- --only=curbside-testlake --keep=/tmp/median
node scripts/visual/testlake-lawn.mjs /tmp/median
```

The last command samples 43 × 53 pixels on the lower left. For each colour channel it subtracts the mean of four neighbours two pixels away. A bright pixel exceeds its neighbours by more than 10 in any channel. The test checks both the count and the 99th percentile, independently of the regular image limits.

| Capture | Bright before | Bright after | 99th percentile before → after |
| --- | ---: | ---: | ---: |
| Day on WebGPU | 88 | 0 | 13.5 → 3.5 |
| Night on WebGPU | 267 | 0 | 22 → 4.75 |
| Day on WebGL 2 | 0 | 0 | 3.75 → 2.25 |
| Night on WebGL 2 | 6 | 0 | 7.5 → 2.25 |

![The same strip at four times its size with previous and shared lighting](r188-review/testlake-after.png)

## Lighting references for review

All four mountain and tropical foliage images passed against the old files on both runs. The complete second run matched 26 original images, including all twelve High diagnostic passes. The other 42 files below are the lighting candidates in [the visual reference directory](../../scripts/visual/approved/). They were captured on Linux after the foliage check and compared with the lossless frames using the existing limits. Each row is one view on the two renderers. No foliage file or threshold changed.

| WebGPU | WebGL 2 |
| --- | --- |
| `curbside-city-day-webgpu.webp` | `curbside-city-day-webgl.webp` |
| `curbside-city-high-drive-webgpu.webp` | `curbside-city-high-drive-webgl.webp` |
| `curbside-city-high-wet-night-webgpu.webp` | `curbside-city-high-wet-night-webgl.webp` |
| `curbside-city-night-webgpu.webp` | `curbside-city-night-webgl.webp` |
| `curbside-lowkey-day-webgpu.webp` | `curbside-lowkey-day-webgl.webp` |
| `curbside-lowkey-night-webgpu.webp` | `curbside-lowkey-night-webgl.webp` |
| `curbside-northpass-day-webgpu.webp` | `curbside-northpass-day-webgl.webp` |
| `curbside-northpass-night-webgpu.webp` | `curbside-northpass-night-webgl.webp` |
| `curbside-northridge-day-webgpu.webp` | `curbside-northridge-day-webgl.webp` |
| `curbside-northridge-high-drive-webgpu.webp` | `curbside-northridge-high-drive-webgl.webp` |
| `curbside-northridge-high-wet-night-webgpu.webp` | `curbside-northridge-high-wet-night-webgl.webp` |
| `curbside-northridge-night-webgpu.webp` | `curbside-northridge-night-webgl.webp` |
| `curbside-palmera-day-webgpu.webp` | `curbside-palmera-day-webgl.webp` |
| `curbside-palmera-night-webgpu.webp` | `curbside-palmera-night-webgl.webp` |
| `curbside-sterling-day-webgpu.webp` | `curbside-sterling-day-webgl.webp` |
| `curbside-sterling-night-webgpu.webp` | `curbside-sterling-night-webgl.webp` |
| `curbside-testlake-day-webgpu.webp` | `curbside-testlake-day-webgl.webp` |
| `curbside-testlake-night-webgpu.webp` | `curbside-testlake-night-webgl.webp` |
| `render-lab-plaza-webgpu.webp` | `render-lab-plaza-webgl.webp` |
| `studio-director-take-1.6s-webgpu.webp` | `studio-director-take-1.6s-webgl.webp` |
| `studio-scene-viewport-webgpu.webp` | `studio-scene-viewport-webgl.webp` |
