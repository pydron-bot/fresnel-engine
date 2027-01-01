# Street character, second fitting

[Later changes to hands, shoes, fabric and hair tips](../finish/README.md)

[Original clothed adult study](../study.jpg) · [First fitting](../README.md) · [Prompt and terms](../../../../../ASSETS_CREDITS.md#full-body-study)

In each row the left figure is the reference, the middle is the new model and the right shows the two outlines. Orange marks the sheet and blue the model. The comparison uses one scale for all four angles. The game camera at 2.56 m brings the toes forward a little more than the long lens in the study.

![Front](overlay-front.png)
![Side](overlay-profile.png)
![Three quarter](overlay-three.png)
![Back](overlay-back.png)

The front comparison guided the hem width, shoe size and foot spacing. I used the diagonal creases under the sleeves and along the waist to place ridges, valleys and dye variation on the cotton. The shelf supplies the repeating knit and twill. At the fork, the front and back panels of the jeans share vertices and weights. Both legs use the same material and face outward. The pockets follow those same weights. I checked the fit in motion, then changed the wrist weights after seeing skin through the cuffs.

## One cycle in quarters

The engine walk takes one second and the run takes 625 ms. Each row starts 5% into the cycle. The ankles keep the clip's solved positions. On the run the back pitches forward an additional nine degrees split over two joints and the neck compensates. The curled fingers move with the hand.

| Motion | 5% | 30% | 55% | 80% |
| --- | --- | --- | --- | --- |
| Walk | ![Contact](gpu-high-walk1.jpg) | ![Pass](gpu-high-walk2.jpg) | ![Contact](gpu-high-walk3.jpg) | ![Pass](gpu-high-walk4.jpg) |
| Run | ![Contact](gpu-high-run1.jpg) | ![Flight](gpu-high-run2.jpg) | ![Contact](gpu-high-run3.jpg) | ![Flight](gpu-high-run4.jpg) |
| Phone run | ![Contact](gl-phone-run1.jpg) | ![Flight](gl-phone-run2.jpg) | ![Contact](gl-phone-run3.jpg) | ![Flight](gl-phone-run4.jpg) |

| Phone near | 5 m | 15 m | 40 m |
| --- | --- | --- | --- |
| ![Near](gl-phone-three.jpg) | ![Walk](gl-phone-5m.jpg) | ![Run](gl-phone-15m.jpg) | ![Walk](gl-phone-40m.jpg) |

## Reproduction

Run from the repository root. For the overlays, the four crop windows use the original 1536 × 1024 sheet. The viewer never loads that file.

```sh
npm run build:site
ROADMAP_SHOTS=/tmp/fitted node scripts/studio-person.mjs --body --preview
study=docs/benchmarks/studio-person/body/study.jpg
node scripts/studio-outline.mjs "$study" /tmp/fitted/gpu-high-front.png /tmp/fitted/overlay-front.png -283 -68 1120 1120 85 480
node scripts/studio-outline.mjs "$study" /tmp/fitted/gpu-high-profile.png /tmp/fitted/overlay-profile.png 30 -68 1120 1120 483 706
node scripts/studio-outline.mjs "$study" /tmp/fitted/gpu-high-three.png /tmp/fitted/overlay-three.png 361 -68 1120 1120 710 1106
node scripts/studio-outline.mjs "$study" /tmp/fitted/gpu-high-back.png /tmp/fitted/overlay-back.png 735 -68 1120 1120 1110 1536
npm test -- tests/studioPersonFit.test.ts
```

The repeat-frame test caught a subtle fault. Three.js can skip a channel when it sees the same sample twice. Applying a relative adjustment directly to that bone could then rotate it twice. The character now adjusts its local copy of the engine tracks once at setup.

## Limits and cost

Both production paths in Chromium software rendering gave the same counters including the output pass. The High body uses 137,909 triangles in nine draws. Phone and both 5 m views use 23,033 in nine. The 15 m and 40 m models use 1,447 and 1,105 in two each. All four phases changed visibly on both tiers. This checks geometry and playback, with device performance still unmeasured.

The bob is narrower and darker than the study, particularly in profile. At 5 m the waves break up the edge, but most individual strands are too small to see. The distant meshes keep a simplified cut. The creases are modeled into the rest garment and follow the skeleton. They do not form dynamically. The two pockets on the back are stitched patches. The waistband sits mostly under the hem.
