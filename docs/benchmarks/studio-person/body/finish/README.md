# Street character · finish

The same [clothing study](../study.jpg) guides both versions. Each left view shows the previous fit. Each right view shows the changes at 8ed3a8ce. The cameras and poses are the same. The earlier pictures predate the final [skin lighting](../../roots/README.md), so differences on the face also reflect that work.

| Phone front | High back |
| --- | --- |
| ![Front on WebGL 2](gl-phone-front.jpg) | ![Back on WebGPU](gpu-high-back.jpg) |

![Hands and pockets](pockets.png)

The patch follows the surrounding wash with a shallow point at its lower edge. Raised areas around the knees and thighs fade toward blue. The sweater is darker with less sheen. The palm tapers about the wrist and the creases pick up a warmer color. The finger curl still moves with the whole hand.

![Shoes](shoes.png)

The shoes are 7% shorter and narrower. The laces follow the new toe box. One extra ring around each sole separates the leather from the rubber.

![Ends of the hair](tips.png)

The ends now taper together. The high street model groups flyaways into four wider ribbons per outer lock. Some fine highlights still break up at a distance. This keeps the hairstyle and the [clean head](../../roots/README.md) from the earlier study.

| Side | Three-quarter |
| --- | --- |
| ![Profile](gl-phone-profile.jpg) | ![Three-quarter](gpu-high-three.jpg) |
| ![Walk](gl-high-walk3.jpg) | ![Run](gpu-phone-run2.jpg) |

## Reproduce

Run `ROADMAP_SHOTS=$(mktemp -d) node scripts/studio-person.mjs --body`. The check counts submitted triangles and draws in software Chromium, including the gallery output. Both backends gave these counts. Phone selects a detail level, with no device timing claim.

| View | Previous triangles | New triangles | Draws |
| --- | ---: | ---: | ---: |
| High near | 142,981 | 130,605 | 10 |
| Phone near and 5 m | 23,985 | 24,033 | 10 |
| 15 m | 1,447 | 1,447 | 2 |
| 40 m | 1,105 | 1,105 | 2 |
