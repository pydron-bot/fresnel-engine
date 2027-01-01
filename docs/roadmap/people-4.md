# Three more people in Studio Person

Open `/studio-person/index.html`, choose a person and leave the outfit at
its default. Switch between portrait and the 2 m street view to see the
same face on the walking rig. The selector still offers the earlier cast.
Each sheet pairs the [approved drawing](../proof/j304/prompts.md) with
the day views on High and Phone, including front, three quarters and
profile at three distances. The fourth column shows a stride and the
complete 2 m and 5 m frames.

| Study | Link suffix | Distinguishing details | 2 m High / Phone triangles |
|---|---|---|---:|
| [Sienna, 40](../proof/j304/sienna.jpg) | `?person=sienna` | Broad jaw and shoulders, exposed ear rims, short salt-and-pepper crop, work jacket and dark jeans | 105,789 / 11,929 |
| [Petrol, 60](../proof/j304/petrol.jpg) | `?person=petrol` | Shorter build, full cheeks, fine lines and age spots, swept silver waves and a buttoned cardigan | 144,021 / 11,977 |
| [Cornflower, 23](../proof/j304/cornflower.jpg) | `?person=cornflower` | Tall frame, narrower chin, raised nose bridge, loose dark curls, sweatshirt and olive trousers | 146,069 / 11,949 |

The silhouettes share the walking skeleton. Each face has a separate
[atlas and source study](../../ASSETS_CREDITS.md), proportions and
expression fit. The sleeve and trouser patterns add room below the shared
seams. The 2 m camera widens slightly for tall figures. At 5 m both tiers
use the lighter mesh. These are character studies, with no game replacements.
The source portraits are synthetic and still contain some lighting. Buttons,
pockets and seams are surface details. Cloth follows the rig.

## Wind

[Rear view in the same gust](../proof/j304/gust.png), left before and
right after, High above Phone. The specks were reflections from narrow
segments of the original bob. The street version now uses diffuse hair
shading. The close view keeps the strand highlights. In the interior
38 × 46 pixel patch at (337,72) of the 720 px WebGPU frame, pixels with
blue above 65 fell from 57 to zero on High and 65 to zero on Phone.

## Reproduce

Run these commands from the repository root. The browser check asserts
the selected renderer, nonblank frames, fewer than 12,000 triangles on
Phone and 150,000 on High, at most 12 draws, wind response on long hair
and return to the original rest pose. These counts describe the study
canvas, not a frame-time budget on physical phones.

```sh
npm test -- tests/studioCast.test.ts tests/studioPersonFit.test.ts tests/studioPersonSkin.test.ts
ROADMAP_SHOTS=/tmp/day node scripts/studio-walk.mjs sienna petrol cornflower
ROADMAP_SHOTS=/tmp/day-gl node scripts/studio-walk.mjs --webgl sienna petrol cornflower
ROADMAP_SHOTS=/tmp/hair node scripts/studio-walk.mjs
```

## Fit and fabric

[Compare each pattern at identical scale](../proof/j304/cuts.jpg).
The first row shows High from the front. The second shows Phone in
profile. The third shows the weave at half length. Sienna has wider
shoulders and jeans that fold over the boot. Petrol has a more tapered
leg and shorter hem. Cornflower has more room in the ankle. Only the
back of a bent knee has compression folds. A generated yarn pattern adds
corduroy, knit, fleece, twill and canvas, with mip filtering at distance.
The curls spend fewer triangles inside the hair and use the savings for
thin, tapered tips along the outside.
