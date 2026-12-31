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
