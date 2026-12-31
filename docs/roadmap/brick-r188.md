# Why the offline brick looks a little paler

Three r188 gives the hemisphere light a specular contribution. Its
[HemisphereLightNode](https://github.com/mrdoob/three.js/blob/r188/src/nodes/lighting/HemisphereLightNode.js#L82-L102)
filters the sky and ground reflection by roughness and calls `indirectRadiance`.
In r186.1 this light contributed diffuse irradiance alone. Keep the new light.
The cool reflection is easiest to see in dark mortar and on the grass.

![Offline Phone, from left to right, r186.1, r188, r188 with only hemisphere reflections muted](../proof/j333/brick.png)

Each panel is the same 168 × 184 pixels from (111,481) at 4× nearest-neighbor.
From left to right, release 117, release 118 candidate, candidate with just
that new call suppressed. RGB samples are from the 390 × 844 originals.

| Pixel (x,y) | 117 | 118 | 118 without that reflection |
|---|---|---|---|
| Lit top (188,503) | 124 100 87 | 135 115 106 | 125 101 87 |
| Face in shade (209,530) | 45 30 24 | 50 37 33 | 46 30 24 |
| Outer edge (121,599) | 92 75 49 | 96 80 58 | 92 75 49 |
| Grass beside it (120,599) | 89 116 69 | 96 122 81 | 89 116 69 |

## Isolating the light

Published the map test's single file on ca85f660d and kept its embedded data.
Rebuilt only the inline player with each Three version. For each light control
set the intensity of all lights of that type to zero just before the active
scene rendered, including lights in the playing world. For the last row an
esbuild load hook omitted only the hemisphere node's call in three.webgpu.js.
These are temporary diagnostic builds. No renderer or game changes ship.

| Phone WebGPU, software | Middle mean RGB | Old whole-screen count |
|---|---|---:|
| r186.1 (also matches the original 117 run) | 77.75 58.82 49.38 | 3,201 |
| r188 | 80.83 63.40 55.80 | 1,939 |
| r186.1, no hemisphere | 58.51 43.84 36.47 | 947 |
| r188, no hemisphere | 58.51 43.84 36.47 | 947 |
| r186.1, no directional | 48.53 35.43 29.05 | 64 |
| r188, no directional | 53.49 42.68 38.93 | 16 |
| r188, diffuse hemisphere only | 77.92 58.88 49.40 | 3,223 |

With the sky off the difference vanishes. With the sun off it remains.
Suppressing the reflection alone restores the earlier mean to within 0.2
per channel with the same geometry, sRGB flags, mip selection, roughness,
tone mapping and camera. The reflection raises green more than red.
Many warm pixels fall just below the old R/G > 1.5 cutoff.

## Checking a visible, textured red brick

Run `node scripts/studio-pbr.mjs` and repeat with `--webgl`. The check
looks inside the face at 62–75% of viewport height and ±7% of height from
the horizontal center. It excludes the grass, sky, controls and top. The
384 × 384 brick_Color.webp supplied to Studio averages 99.74 73.89 59.37
in sRGB with a red standard deviation of 25.3. The lit face must retain
92–104% of that red/green ratio, mean red between 70 and 90, green over
blue by more than 5, and red deviation between 17 and 27. Over 45% of the
middle must show the warm brick color (R−G > 15 and G−B > 2).

The old whole-screen count could pass a flat red panel anywhere. The new
check rejects solid paint even at the measured face color, a gray version
of this same texture, half the face covered by grass, and all four
missing-light controls above. Recheck the crop if the start camera moves.
