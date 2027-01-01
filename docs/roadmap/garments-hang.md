# Fitting two garments on Chestnut

[Design study](../proof/j342/study.jpg) · [Phone fitting](../proof/j349/garments-phone.jpg) · [High fitting](../proof/j349/garments-high.jpg)

In Studio Person select **Chestnut · 31**, then **Open wool coat** or
**Pleated skirt** under Clothes. These choices bring up a fitting view.
Switch between **Front**, **Side**, **Back** and **Three quarter**.
Try **Phone** and **High** under the same light.

- `/studio-person/index.html?garment=overcoat` shows the open fronts,
  notched lapels, collar, welt pockets, cuffs and lining over jeans.
- `/studio-person/index.html?garment=pleats` shows the pullover,
  waistband, sixteen pressed folds and graphite tights.

The fitting holds the rig at rest with the [detailed hands](studio-hands.md) open, even after inspecting a grip. Wind can still move the hair.
Returning to **Day clothes** restores the usual camera and motion controls.
The coat and skirt have no cloth simulation yet. Do not use these
measurements as evidence of clearance during a stride.

## Measurements

Counts include the entire person in a single 720 × 720 view.
Spacing is the longest edge between successive rings at the same column,
including the transition onto the pinned ring and both layers of the coat.

| Outfit | Tier | Triangles | Draws | Maximum spacing |
| --- | --- | ---: | ---: | ---: |
| Coat | Phone | 11,863 | 10 | 93.4 mm |
| Skirt | Phone | 11,459 | 9 | 86.0 mm |
| Coat | High | 141,437 | 10 | 23.4 mm |
| Skirt | High | 124,225 | 9 | 21.6 mm |

The figures round spacing up to a tenth of a millimetre. The Phone
coat saves triangles on the jeans under it, including the covered
pockets. The skirt replaces the jeans. The sleeves and trim share
the garment draw. The fabric uses a 128 × 128 mipmapped weave.
These are mesh and draw counts from software rendering.

## Connecting the cloth solver

[The tailor](../../examples/studio-person/garments.ts) constructs the
garment in the original bind pose. [Street](../../examples/studio-person/street.ts)
binds it to the existing skeleton. Look for **Open wool coat** or
**Pleated skirt** on the skinned mesh. Positions in the geometry are
in metres. Each geometry has a `userData.hang` record.

| Field | What to do |
| --- | --- |
| `pin` | Hold this zero-based ring to its skinned positions. Start free motion on the next row. |
| `rows` | Stop at this exclusive row count. The hem is the last row. |
| `stride` | Use vertex index `row * stride + column`. Each column runs from the top towards the hem. |
| `closed` | Join the last and first columns only on the skirt. The gap down the front of the coat must remain open. |
| `lining` | Zero on the skirt. On the coat add this offset to the shell index for its paired lining vertex. Preserve their small rest separation. |

For Phone the coat starts at pin 9 of 16 rows, with 21 vertices per row.
The lining starts at vertex 336. The skirt starts at pin 4 of 12 rows,
with 64 vertices per row. The leg bones drive the tights independently.
Leave the pullover, sleeves and trim after these ranges on ordinary skinning.
Keep the solver and the skin transform in the same space to avoid applying
the hip transform twice.

## Check the fit

```sh
npm test -- tests/studioGarments.test.ts
node scripts/studio-person-garments.mjs
node scripts/studio-person-garments.mjs --webgl
```

Set `ROADMAP_SHOTS` to a separate folder per backend for the sixteen
captures. The checks cover skin weights, triangle area, closed or open
edges, ring spacing, knee height, the Phone budget and nonblank frames.
