# Material ballot key

The letter in the second column is the Studio submission. The other letter is a reference from [Poly Haven, CC0](https://polyhaven.com/license). The references use their catalogue scale. They show related surfaces, so differences in dampness, age and construction can influence the vote. The original reference maps stay outside the repository.

| Set | Studio | Bytes for five maps | Relief range | Reference | Author | Reference span |
| --- | --- | ---: | ---: | --- | --- | ---: |
| [Lime](sets/plaster) | B | 679434 | 6 mm | [White Plaster Rough 02](https://polyhaven.com/a/white_plaster_rough_02) | Rob Tuytel | 1 m |
| [Stone](sets/stone) | A | 3202926 | 36 mm | [Stone Wall](https://polyhaven.com/a/stone_wall) | Dario Barresi and Charlotte Baglioni | 2 m |
| [Mud](sets/mud) | A | 1753966 | 20 mm | [Brown Mud 02](https://polyhaven.com/a/brown_mud_02) | Rob Tuytel | 1.3 m |
| [Oak](sets/oak) | B | 1212576 | 9 mm | [Brown Planks 03](https://polyhaven.com/a/brown_planks_03) | Rob Tuytel | 1 m |
| [Brick](sets/brick) | A | 1995144 | 15 mm | [Brick Wall 07](https://polyhaven.com/a/brick_wall_07) | Dimitrios Savva | 1.7 m |
| [Setts](sets/cobbles) | B | 3056682 | 21 mm | [Cobblestone Floor 08](https://polyhaven.com/a/cobblestone_floor_08) | Rob Tuytel | 2 m |

All Studio sets cover 2 × 2 m at 1024 delivered texels per metre. The [source log](prompts.md) records native resolution. After resampling, reconcile opposing edges over 12 texels, remove part of the broad luminance variation and attenuate local shadow contrast. Estimate relief from wraparound neighbourhoods at radii 2, 8 and 60, with a separate rule for lighter mortar. Central differences give +Y tangent normals. Recesses relative to the 14 px neighbourhood drive hollows. Roughness varies with relief and grain, inverted in damp mud. These are inferred maps, with residual lighting possible. Fine hoof marks and hairline cracks are subdued. The regular stone courses and moss can still betray repetition on wide spans. Review before production.

Use color.webp as sRGB. Read the other maps as data. Height goes from black low to white high. Normal RGB encodes XYZ. Roughness is white matte and hollows is white open. All 30 outputs decoded at 2048². Across the six delivered color tiles the largest mean opposing-edge red-channel jump was 3.1 levels out of 255 horizontally and 3.0 vertically. For setts the vertical jump before processing was 41. Compare the [repeat proof](repeat.webp) as well as these averages.
