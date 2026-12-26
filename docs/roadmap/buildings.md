# One timber cottage at four distances

The [1500 cottage](https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500) is the first home in the [gallery](https://files.threepipe.org/s/meadow-eras-01/designs.html?r=11). From above its front left corner, the chimney breaks the left end of a rope-bound, honey-coloured ridge. Deep eaves cast shade over pale plaster, dark diagonal braces and a centred door. The flowers, lantern and stacked firewood give the front a human scale. Our first house should read from that angle and from the threshold.

## What to spend

The default scene (seed 7, 8.40 × 6.48 m) reported **432,135 triangles** including planting, site and contents. In a live browser I traversed visible meshes after Ready, divided the index count (or position count) by three and multiplied by instance count. These are named batches, not draw counts or an estimate from the pictures. The rows are a subset. Unnamed meshes and shared materials like oak cannot reliably be assigned to a part.

| Part | Original triangles | Close ≤15,000 | Middle ≤3,000 | Far ≤300 |
| --- | ---: | --- | --- | --- |
| Plinth, steps | 16,710 + 216 | Stone courses, level approach | Painted stone | Wall base |
| Infill, timber, paired braces | 2,260 + 4,320 + 1,296 | Posts, rails, braces | Flat beams | Painted elevation |
| Door, trim | 660 + 1,404 | Clear doorway, deep jambs | Same passage | Dark inset |
| Window frames, glass, lead | 7,560 + 120 + 1,440 | Recesses, shutters, room shader | Flat panes and frames | Painted panes |
| Thatch, cut ends, ridge | 55,104 + 2,926 + 1,176 | Uneven straw hem, bound ridge | Same pitch and edge | Textured planes |
| Chimney stones, cap | 3,702 + 108 | Masonry and coping | Same outline | Simple stack |
| Woven hazel, wildflowers | 40,800 + 36,278 | Small doorstep planting only | Colour accents | In the wall paint |

**Horizon** uses a two-triangle picture of the same house. Keep the footprint, roof pitch, eave line, chimney, palette and light direction together as the camera retreats. Compare at 5, 25, 80 and 300 m. Batch the walls and window glass across a village and warm the pipelines before walking.

## Rules

Use plain TypeScript functions. A style owns its openings, joinery and roof. Shared code handles seeded variation, surfaces, collision data, distance selection and rendering. Another style can supply its own builder through the same interface. A grammar parser and interpreter would add a second authoring system before we have a second style.

Build in resumable steps with no scene. Bound each opening by its own bay, reserve a clear approach before ornament, and cut the stack into one slope. Keep the door at floor level and expose collision separately from visible detail. The rules and painted surfaces are original. The reference source was inspected for scale and composition only. No reference code, art, images or run-time package ships with the cottage.
