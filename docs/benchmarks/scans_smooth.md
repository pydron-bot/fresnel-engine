# The garden of splats on a Quadro P1000

Measured on a Quadro P1000 at 1920 × 1080 on WebGPU with `garden.spz` (633,640 splats), from `0fef976b` on. "Closed surfaces" is the pass that draws them into the depth buffer first (`splats.solid.visible`).

| Tier | Samples | Closed surfaces | Before | After |
|---|---|---|---|---|
| High | 0, unchanged | on | 17.6 ms | 15.9 ms |
| High | 0, unchanged | off | 18.0 ms | 15.9 ms |
| Ultra | 4, now 0 | on | 51.3 ms | 15.8 ms |
| Ultra | 4, now 0 | off | 59.9 ms | 15.6 ms |

Nothing on High was made cheaper, so its 1.7 to 2.1 ms are how far two runs lie apart.

## Ultra took three times as long as High

The page gave its target four samples on Ultra. Many splats lie over each other in every pixel, and each was blended four times. The last pass smooths the edges of solid things already, on every tier, so the page now uses one sample everywhere.

With and without the four samples the splats look the same: at 800 × 450 in three views, at most 0.22 % of the pixels differ by more than 16 of 255. Those are the rims of the car, the lantern and the glass ball, and single drifting motes. No halo appears. What is lost: from farther away the thin wire of the lantern's handle breaks into dots, as it always did on High.

## A brown smear on a quick move

![Left: the order of the old place, with the soil showing through the flagstones. Right: the order of the new place.](scans_smooth_proof/scans_stale_vs_after.webp)

The left picture was made on purpose: the eye went from the gate (1.95, 1.6, 11.1) into the garden (0.8, 0.9, 4.2) and the order stayed the one for the gate. Soil from under the flagstones is then blended over them. The closed surfaces have no part in it: the smear is the same without them.

`SplatSorter.look()` forgot where the eye went while the worker was busy. A page that draws all the time asks again in its next frame, so there the right order came a frame late; a page that stops drawing when the camera stops kept the smear. The sorter now keeps the newest place and sorts for it as soon as the worker is back.

While the eye is moving quickly, the order is still older than the picture by one sort and one frame. At 16 ms a frame instead of 51 that is much shorter.

## Tried and taken back

Sorting by the square of the distance saves the root of each splat. With Node on a processor that is 0.3 of 6.7 ms for 633,640 splats and 0.9 of 10.2 ms for a million, in a worker. But the 65,536 steps of the order then grow with the cube of the distance instead of its square: in the garden, splats of the background came out in the wrong order by up to 5.2 m. The sorter takes the root. The times above were taken with the square, which changes the work of the worker only.
