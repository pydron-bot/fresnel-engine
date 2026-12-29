# Sable shepherd

[Compare the revised head with the second fitting](head/README.md).

[See the second fitting, including the phone coat and walking paws](fit/README.md). The pictures and counts below are from the first pass.

[Design sheet](study.jpg) · [Words and credit](../../../../ASSETS_CREDITS.md#walking-shepherd) · [How to reproduce](../../../roadmap/from-pictures.md)

I used the second of two studies. The withers are about 63 cm high. Chest width, leg spacing, muzzle and the slope of the neck come from the two elevations. The movement comes from the engine's existing animal skeleton and walker. Select **Shepherd → Play** to see one gait cycle per second. The turn sheet by itself says little about how weight shifts onto a paw.

![Study, model and overlap](overlay.png)

| Study | Current | Same camera |
| --- | --- | --- |
| ![Study](gpu-three.jpg) | ![Current](gpu-current.jpg) | ![Comparison](gl-compare.jpg) |

| Sun | Overhead lamp | Evening |
| --- | --- | --- |
| ![Sun](gpu-sun.jpg) | ![Lamp](gl-lamp.jpg) | ![Dusk](gpu-dusk.jpg) |

| Phone | Middle | Far |
| --- | --- | --- |
| ![Phone](gl-phone.jpg) | ![Middle](gpu-middle.jpg) | ![Far](gl-far.jpg) |

| Front | Back | Walking |
| --- | --- | --- |
| ![Front](gpu-front.jpg) | ![Back](gpu-back.jpg) | ![Walk](gl-action.jpg) |

The first fit buried the eyes. I cast rays against the generated rest mesh and attached the eye and nose details to its head bone. The second still showed dark, spotted skin through sparse guard hairs. I gave the skin more of the coat pigment, added a fine grain that moves with the surface and grouped the head details into one draw. A third fit broke up the square edge of the dark saddle. The front paws stand farther back than in the drawing. At a distance the sparse coat loses its outline.

About 0.17 hours elapsed for the character trial, excluding the return to the human fitting, shared tooling and final captures. The 255,946-byte sheet is documentation only. No new runtime image files. The coat uses the engine's generated buffers. Near uses 16,900 guard strands and 3,600 fine hairs. Phone uses 4,600 guards. Far keeps the coat color on the skin.

## Gallery counters

Triangles and draws include the output pass. WebGL 2 and WebGPU used the same geometry in software-rendered Chromium. The Current row shows the existing asset on its near setting.

| View | Triangles | Draws |
| --- | ---: | ---: |
| Near | 123,761 | 5 |
| Phone | 21,029 | 4 |
| Middle | 10,829 | 4 |
| Far | 6,973 | 3 |
| Current | 705,049 | 7 |
