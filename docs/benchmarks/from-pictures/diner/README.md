# A diner in four pieces

[Design sheet](study.jpg) · [Words and credit](../../../../ASSETS_CREDITS.md#diner-pieces) · [How to reproduce](../../../roadmap/from-pictures.md)

The second sheet won for its scalloped bench, repeated chrome ribs and legible cup at small sizes. The counter uses the existing 2.4 m footprint width. I scaled its elevation from the drawing to that width so that the surface works with the 75 cm stool. The drawer, keys and crank are fixed. The sign uses luminous tubes and a translucent outer glow on High. It casts no light into a room.

| Study | Current | Same camera |
| --- | --- | --- |
| ![Study](gpu-three.jpg) | ![Current](gpu-current.jpg) | ![Comparison](gl-compare.jpg) |

| Sun | Overhead lamp | Evening |
| --- | --- | --- |
| ![Sun](gpu-sun.jpg) | ![Lamp](gl-lamp.jpg) | ![Dusk](gpu-dusk.jpg) |

| Phone | Middle | Far |
| --- | --- | --- |
| ![Phone](gl-phone.jpg) | ![Middle](gpu-middle.jpg) | ![Far](gl-far.jpg) |

The existing room generator builds a pair of benches around a table and uses a menu board. These trials show one loose bench and a wall light. They have different uses. The generator still owns room layout and clearances.

## Fitting

On the first pass I clipped the old board with the gallery camera. I pulled the camera back for both versions. The second pass showed a register set too far right, an open space behind the keys and a shallow cream roll. I centred the till against its front elevation, closed the underside and curved the back trim deeper. The chrome needs something to reflect. The sheet could not tell me how it would look under a dim light.

| Booth | Stool | Counter | Sign |
| --- | --- | --- | --- |
| ![Booth](gl-bench-three.jpg) | ![Stool](gl-stool-three.jpg) | ![Counter](gl-till-three.jpg) | ![Sign](gl-sign-three.jpg) |

![Bench](overlay-bench.png)
![Stool](overlay-stool.png)
![Till](overlay-till.png)
![Sign](overlay-sign.png)

The foot ring projects to a line in strict elevation. The study shows its top. The overlay uses the width of the stool seat to set scale. Chrome highlights and pale piping occasionally disappear from the thresholded outline.

About 0.12 hours elapsed for study, geometry and revisions, excluding shared tooling, final captures and regression runs. The 277,583-byte JPEG stays in docs. No additional runtime image files. The toe kick uses the oiled walnut shelf material at its metric scale. The other finishes are local material parameters.

## Gallery counters

Triangles and draws include the output pass. WebGL 2 and WebGPU used the same geometry in software-rendered Chromium. The Current row shows the existing asset on its near setting.

| View | Triangles | Draws |
| --- | ---: | ---: |
| Near | 31,765 | 21 |
| Phone | 11,367 | 20 |
| Middle | 8,439 | 20 |
| Far | 2,429 | 18 |
| Current | 8,873 | 15 |
