# Teal sedan

[Second fitting and updated counters](finish/README.md) · The first trial is recorded below.

[Invented design](study.jpg) · [Words and credit](../../../../ASSETS_CREDITS.md#teal-sedan) · [How to reproduce](../../../roadmap/from-pictures.md)

I chose the first of two sheets. I set the body length to 4.86 m and traced the belt, shoulder, roof and wheel centres along the side. The side panel and the rolled edge share the same circular opening. The first fit let daylight through the wheel wells. A liner and a dark backing close them. The second fit still needed the grille opening, rear plate, hood shut line and the inside of each door.

![Study, side view and overlaid outlines](overlay.png)

| Study | Current | Same camera |
| --- | --- | --- |
| ![Study](gpu-three.jpg) | ![Current](gpu-current.jpg) | ![Comparison](gl-compare.jpg) |

| Sun | Overhead lamp | Evening |
| --- | --- | --- |
| ![Sun](gpu-sun.jpg) | ![Lamp](gl-lamp.jpg) | ![Dusk](gpu-dusk.jpg) |

| Phone | Middle | Far |
| --- | --- | --- |
| ![Phone](gl-phone.jpg) | ![Middle](gpu-middle.jpg) | ![Far](gl-far.jpg) |

| Front | Back | Open doors |
| --- | --- | --- |
| ![Front](gl-front.jpg) | ![Back](gpu-back.jpg) | ![Action](gpu-action.jpg) |

Select **Sedan → Doors** and drag to inspect the seats and steering wheel. **Play** turns all four wheels. The doors pivot independently on the body. Each one carries its own glass and handle. The study gives no latch geometry or hinge clearances. The gallery shows the moving parts. It does not exercise collisions or occupant entry.

About 0.20 hours elapsed for this trial and its distance reductions, excluding shared tooling and final verification. The 293,973-byte JPEG stays in docs. The new car adds zero runtime image files and shares the studio environment. On Phone and below, paint, rubber and trim share a shader with color, roughness and metalness per vertex. Far uses opaque glazing and omits the interior. Night Drive's distant light sprites stay in the game.

## Gallery counters

Triangles and draws include the output pass. WebGL 2 and WebGPU used the same geometry in software-rendered Chromium. The Current row shows the existing asset on its near setting.

| View | Triangles | Draws |
| --- | ---: | ---: |
| Near | 62,077 | 50 |
| Phone | 23,009 | 20 |
| Middle | 9,239 | 20 |
| Far | 1,165 | 10 |
| Current | 196,308 | 66 |

The Phone unit check counts 22,172 triangles in 14 opaque and glass meshes. The renderer draws both sides of five transparent glass meshes and the output pass, bringing the counter to 23,009 triangles in 20 draws. The model still has a tall cabin and a straighter lower sill than the sheet. It uses separate wheel geometry at every gallery distance. Traffic beyond 450 m would switch to the existing light sprites.
