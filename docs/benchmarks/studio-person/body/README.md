# Fitting the street character

[See the second fitting, comparisons and current costs](fit/README.md). The first fitting below is preserved for comparison.

Open **Full body**, pick a motion, then press **Animate**. The distance selector switches between a near view at 2.56 m, 5 m, 15 m and 40 m, all with a 31 mm lens. **Rest** shows the study pose. **Turn** follows the engine's curved walking route with the camera tracking the actor. Idle, walk and run use the standard clips. The same 18 bones drive the wrists, fingers and fitted sleeves. The fingers follow the hands as a group. High adds a small sway at the ends of the hair.

I chose one of two [sheets](study.jpg) and traced the contours in metres using 1.70 m from soles to crown. [Prompt and terms](../../../../ASSETS_CREDITS.md#full-body-study). My first fit exposed a gap above each hand when turning. I extended the ribbed cuffs to the wrist joints. A second comparison showed the hem riding high and the arms too close. I lowered the hem, widened the rest pose and reduced the shelf weave scale to avoid visible checks. The original portrait still determines the head shape.

The comparison below shows the reference, the model and both outlines on the render. Orange follows the study, blue the model. The game rig sets the wrist and hip positions. The cut of the bob and the soles differ a little.

![Outline comparison](overlay.png)

| Front | Profile | Back |
| --- | --- | --- |
| ![Front](gpu-high-front.jpg) | ![Side](gpu-high-profile.jpg) | ![Back](gpu-high-back.jpg) |
| Idle | Walk | Run |
| ![Idle](gl-high-idle.jpg) | ![Walk](gpu-phone-walk.jpg) | ![Run](gpu-high-run.jpg) |
| Turning | 5 m | 15 m |
| ![Turn](gpu-phone-turn.jpg) | ![5 metres](gl-phone-5m.jpg) | ![15 metres](gpu-phone-15m.jpg) |

![40 m](gpu-phone-40m.jpg)

Reproduce from the repository root after `npm run build:site`.

```sh
ROADMAP_SHOTS=/tmp/body node scripts/studio-person.mjs --body --preview
node scripts/studio-outline.mjs docs/benchmarks/studio-person/body/study.jpg /tmp/body/gpu-high-front.png /tmp/body/overlay.png -283 -68 1120 1120 85 480
```

The 5 m model reuses Phone. At 15 m and 40 m the garment, facial features, shoes and hair share a colored mesh. The distant hands have a mitten silhouette. These distances are explicit viewer choices. No game or existing street crowd changes here.

## Production counters

Both WebGPU and WebGL 2 under Chromium software rendering gave these per-frame counts, including the output pass. These are single-character checks.

| View | Triangles | Draws |
| --- | ---: | ---: |
| High near | 111,093 | 9 |
| Phone near and both at 5 m | 19,593 | 9 |
| 15 m | 1,447 | 2 |
| 40 m | 1,105 | 2 |
