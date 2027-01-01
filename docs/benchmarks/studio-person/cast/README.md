# Four adults on one rig

Run `npm run dev` and open `studio-person/index.html`. **Person** selects a fit. It reloads the viewer to release the previous model and textures. Quality, light, camera and motion follow the selection. The default is still Chestnut. Try **Skin only**, **Smile**, then **Animate**. In **Full body** select **Run**, then move to **5 m** or **15 m**.

All three new sheets came from original text alone. [Asset credits](../../../../ASSETS_CREDITS.md) has the OpenAI ImageGen prompts, date and terms. The sheets stay in the guide. The browser fetches the selected diffuse map. The eyes, lashes, brows and hair remain independent of skin. Each study wears the same knit, jeans and shoes to make changes in build easier to judge.

| Study | Registered pair | WebGPU front | Phone three-quarter | WebGPU profile |
| --- | --- | --- | --- | --- |
| Brick · 46 | ![Sheet](brick.jpg) | ![Front](brick-high-front.jpg) | ![Three-quarter](brick-phone-three.jpg) | ![Side](brick-high-side.jpg) |
| Sage · 71 | ![Sheet](sage.jpg) | ![Front](sage-high-front.jpg) | ![Three-quarter](sage-phone-three.jpg) | ![Side](sage-high-side.jpg) |
| Indigo · 26 | ![Sheet](indigo.jpg) | ![Front](indigo-high-front.jpg) | ![Three-quarter](indigo-phone-three.jpg) | ![Side](indigo-high-side.jpg) |

## How the fit works

- Brick has a wider jaw, broader nose, heavier brow and a cropped hair mesh. A straight knit profile and wider shoulders change the shape of the torso.
- Sage has narrower temples, longer chin, more prominent bridge, hollow cheeks, a shorter silver cut and a shorter stature. The High skin shader uses variations in the study to adjust surface relief. Phone keeps the cheaper normal path.
- Indigo has a shorter chin, lower bridge, prominent cheeks, longer dark waves and a taller frame. The hair still shares the original wave guides.

The registration script maps horizontal rows through the pupils, nose, lips and chin. It then aligns the profile at the nose, eye, ear and skull. Illumination removal uses a separate reference luminance per person. The most useful check is to look at both projections under side light. Moving a landmark to correct one view can put a stripe on the cheek in the other.

The shape parameters in `examples/studio-person/cast.ts` work on the same points for each mesh. A closed eyelid has a different displacement from an open one. Fit each endpoint separately, including the combined smiling blink. Measure the head attachment before scaling the actor. Keep hands with the sleeve instead of letting trouser width move the wrists.

## Hairline and posture revision

The overlapping front locks on Indigo and Sage now pass over the roots. Removing the hairstyle also removes its soft shadow. Brick has a narrower temple and rounder crown. Fine strips meet a short fade that follows the sideburn and nape. His UV bake matches the cheek’s cool reflected light to the adjacent skin tones before exposure correction.

The full-body study uses a larger head about the same eye anchor. Brick keeps a broad chest and lets both hands hang. Sage leans a little forward with bent elbows. Indigo turns one shoulder forward and relaxes the opposite arm. The shoulders and elbows change on copies of the animation tracks. The legs keep the original samples.

| Detail | Before · 6d4cdc93 | Now |
| --- | --- | --- |
| Brick in profile | ![Previous side](old-brick-high-side.jpg) | ![Side](brick-high-side.jpg) |
| Brick in daylight | ![Previous cheek](old-brick-phone-three.jpg) | ![Cheek](brick-phone-three.jpg) |
| Sage at 50 cm | ![Previous silver part](old-sage-high-brow.jpg) | ![Silver part](sage-high-brow.jpg) |
| Indigo at 50 cm | ![Previous dark part](old-indigo-high-brow.jpg) | ![Dark part](indigo-high-brow.jpg) |
| Brick at rest | ![Previous build](old-brick-phone-body.jpg) | ![Build](brick-phone-body.jpg) |
| Sage at rest | ![Previous build](old-sage-phone-body.jpg) | ![Build](sage-phone-body.jpg) |
| Indigo at rest | ![Previous build](old-indigo-phone-body.jpg) | ![Build](indigo-phone-body.jpg) |

## Brick’s crown

The revision at `31bfa787` pushed the crown too high. The new fit lowers the peak by about 20 mm, keeps some width above the ears and brings the fade down at the temples. The cap follows the same fit as the scalp. The triangle counts are unchanged.

| View | Previous | Lower crown |
| --- | --- | --- |
| Front | ![Peak](peak-brick-high-front.jpg) | ![Lower](brick-high-front.jpg) |
| Three-quarter | ![Peak](peak-brick-phone-three.jpg) | ![Lower](brick-phone-three.jpg) |
| Side | ![Peak](peak-brick-high-side.jpg) | ![Lower](brick-high-side.jpg) |

## Reproduce

```sh
for person in brick sage indigo
do
  node scripts/studio-skin.mjs "$person"
done
npm test -- tests/studioCast.test.ts tests/studioPersonFit.test.ts tests/studioPersonSkin.test.ts
ROADMAP_SHOTS=$(mktemp -d) node scripts/studio-cast-views.mjs
```

On a memory-constrained machine, run the same capture command with `--shard=1` through `--shard=8` in sequence. The first four are Phone and the last four High, each ordered Brick, Sage, Indigo, Chestnut. Together they produce the same 160 views.

## Skin and brows

| Person | Front | Side | Back | Brow at 50 cm |
| --- | --- | --- | --- | --- |
| brick | ![Front](brick-phone-skin.jpg) | ![Side](brick-high-ear.jpg) | ![Back](brick-high-nape.jpg) | ![Brow at 50 cm](brick-high-brow.jpg) |
| sage | ![Front](sage-phone-skin.jpg) | ![Side](sage-high-ear.jpg) | ![Back](sage-high-nape.jpg) | ![Brow at 50 cm](sage-high-brow.jpg) |
| indigo | ![Front](indigo-phone-skin.jpg) | ![Side](indigo-high-ear.jpg) | ![Back](indigo-high-nape.jpg) | ![Brow at 50 cm](indigo-high-brow.jpg) |

## Light

| Person | Sun | Lamp | Evening | Headlights |
| --- | --- | --- | --- | --- |
| brick | ![Sun](brick-high-sun.jpg) | ![Lamp](brick-high-lamp.jpg) | ![Evening](brick-phone-evening.jpg) | ![Headlights](brick-phone-light.jpg) |
| sage | ![Sun](sage-high-sun.jpg) | ![Lamp](sage-high-lamp.jpg) | ![Evening](sage-phone-evening.jpg) | ![Headlights](sage-phone-light.jpg) |
| indigo | ![Sun](indigo-high-sun.jpg) | ![Lamp](indigo-high-lamp.jpg) | ![Evening](indigo-phone-evening.jpg) | ![Headlights](indigo-phone-light.jpg) |

## Motion

| Person | Smile | Blink | Idle | Walk | Run | Turn |
| --- | --- | --- | --- | --- | --- | --- |
| brick | ![Smile](brick-high-smile.jpg) | ![Blink](brick-phone-blink.jpg) | ![Idle](brick-phone-body.jpg) | ![Walk](brick-phone-walk.jpg) | ![Run](brick-high-run.jpg) | ![Turn](brick-high-turn.jpg) |
| sage | ![Smile](sage-high-smile.jpg) | ![Blink](sage-phone-blink.jpg) | ![Idle](sage-phone-body.jpg) | ![Walk](sage-phone-walk.jpg) | ![Run](sage-high-run.jpg) | ![Turn](sage-high-turn.jpg) |
| indigo | ![Smile](indigo-high-smile.jpg) | ![Blink](indigo-phone-blink.jpg) | ![Idle](indigo-phone-body.jpg) | ![Walk](indigo-phone-walk.jpg) | ![Run](indigo-high-run.jpg) | ![Turn](indigo-high-turn.jpg) |

## Street

| Person | 5 m | 15 m | 40 m |
| --- | --- | --- | --- |
| brick | ![5 m](brick-high-mid.jpg) | ![15 m](brick-phone-far.jpg) | ![40 m](brick-phone-tiny.jpg) |
| sage | ![5 m](sage-high-mid.jpg) | ![15 m](sage-phone-far.jpg) | ![40 m](sage-phone-tiny.jpg) |
| indigo | ![5 m](indigo-high-mid.jpg) | ![15 m](indigo-phone-far.jpg) | ![40 m](indigo-phone-tiny.jpg) |

## Hair part at 50 cm

| Renderer | Accepted 70 E | Swept hairs |
| --- | --- | --- |
| WebGL 2 | ![Previous phone](before-phone-brow.jpg) | ![Phone](chestnut-phone-brow.jpg) |
| WebGPU | ![Previous high](before-high-brow.jpg) | ![High](chestnut-high-brow.jpg) |

I adapted the crossing strand path from the wardrobe study at `9c3ab3fe` to the removable root material. The first pass crossed too far and left a dark zigzag. These shorter fibres sweep up into the locks. The crop omits the part entirely.

## Costs and limits

Software WebGL 2 on Phone and software WebGPU on High, with 720 × 720 captures. Counts include the output pass. These are geometry budgets, with no physical phone timings.

| Fit | Diffuse JPEG bytes | Phone portrait | High portrait | Phone full | High full |
| --- | ---: | ---: | ---: | ---: | ---: |
| Brick | 411,297 | 19,577 | 71,293 | 22,161 | 103,197 |
| Sage | 385,228 | 24,945 | 111,477 | 24,085 | 130,869 |
| Indigo | 309,246 | 24,945 | 111,477 | 24,085 | 130,869 |

Eight draws in the portrait and ten for the near body. At 5 m both tiers use the Phone body. All three use 1,447 triangles at 15 m and 1,105 at 40 m, two draws each. The distance models carry the build and colors and lose facial features.

The bald pair gives no direct view of the nape. Repeated pigment still shows at the back of the head. The far silhouettes simplify the hairstyles. The close cut still shows individual strips at 50 cm. The fitting code takes measurements chosen by hand. There is no authoring UI for the measurements yet.
