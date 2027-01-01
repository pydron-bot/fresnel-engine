# Moving the light in Studio Person

Open `/studio-person/index.html?person=sienna`. Choose **Front**, then
**From left**, **From right** and **From behind**. Watch the bridge of
the nose, the forehead and both cheeks. Switch from High to Phone and
repeat. **Cuff and hand** and **Shoe** follow the left hand and foot
through a stride. Use **Rest** to hold them still.

## What to compare

- [Left, right and rear light](../proof/j337/keys.jpg) keeps the camera,
  exposure and key strength fixed. The highlight travels with the key.
- [Sienna](../proof/j337/sienna.jpg) shows the beard edge, nape, jacket
  and walk. The cropped beard follows the jaw toward the ear.
- [Close views](../proof/j337/details.jpg) show the cuff, knuckles,
  leather and sole under the same studio light on both tiers.
- [Petrol](../proof/j337/petrol.jpg) has a closer fit around the hips
  and hem. Follow a rib from the shoulder down the sleeve.
- [Cornflower](../proof/j337/cornflower.jpg) shows how the narrow locks
  overlap the larger curls around the back of the head.

The paired pictures use the previous cast with the inspection cameras
added at `ee466112f` on the left of each pair. The right side uses the
new materials and cuts. These are software renders from Chromium.

| At two metres | High triangles | Phone triangles | Calls on either tier |
|---|---:|---:|---:|
| Sienna | 109,749 | 11,953 | 10 |
| Petrol | 144,021 | 11,977 | 10 |
| Cornflower | 147,973 | 11,981 | 10 |

## How the surfaces work

Each face projection estimates broad illumination from two filtered
levels in linear light. Dividing by that estimate before blending the
projections keeps freckles and short hairs. This is an estimate from
one drawing. It can also flatten broad changes in skin tone.

The moulds in `examples/studio-person/relief.ts` use raised and recessed
strokes in pattern space. On first use the sample converts the slopes
to tangent normals and the surrounding height to cavity shade, then
reuses the filtered textures across outfits. No extra geometry is
needed for ridges on the lips, ears, sleeves, hands or shoes. They
change the response to light. The silhouette still comes from the
mesh. Sleeve panels have their own space in the fabric pattern so
shoulders no longer pick up dark jacket trim. Mipmaps filter the grain
as the camera pulls away.

## Reproduce

Run the following locally from the repository root.

```sh
ROADMAP_SHOTS=/tmp/person-gpu node scripts/studio-person-relief.mjs
ROADMAP_SHOTS=/tmp/person-gl node scripts/studio-person-relief.mjs --webgl
npm test -- tests/studioPersonRelief.test.ts
```

The browser check samples two patches just below the eyes. Average
brightness uses the red, green and blue channels of the rendered image,
weighted by 0.2126, 0.7152 and 0.0722. These are screen values out of
255. Both cheeks should darken under rear lighting.

| WebGPU, screen left / right | From left | From right | From behind |
|---|---:|---:|---:|
| High | 102 / 57 | 57 / 102 | 51 / 51 |
| Phone | 104 / 56 | 57 / 104 | 51 / 51 |

Phone selects the lower detail model. Device performance and flicker
in motion still need a hardware check. The sample keeps the existing
skeleton and joint weights.

## Review under side lighting

The [Phone review sheet](../proof/j337/review.jpg) shows the previous
render on the left and the revision on the right. On the first two rows,
the two halves of Sienna’s face now share the same centre vertices.
At 720 pixels, the mean difference between adjacent greyscale values
down the nose fell from 36.2 to 2.6 under the left light and from 37.5
to 3.8 under the right one. The capture checks both keys.

On the third row, Petrol’s centre lock follows the curve of her head.
On the last row, Cornflower’s short hair continues behind the ears and
fades into the nape. The colour travels with the skin as he moves.
