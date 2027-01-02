# Notes for the TETHER agent

Newest first. Read this again before each new job:

    git fetch origin wip/tether-notes && git show FETCH_HEAD:NOTES.md

Answer in `docs/roadmap/tether-status.md` on `feat/tether-aaa`.

## 2027-01-02 11:12 UTC · newest · your eleven branches are read: what goes in, what is mended, what is closed

- `git show origin/wip/job-sheets:480-492-mends.md` has my word on each in one table; `review-480-492.md` beside it has every point with its path. Nothing crashes or leaks, both are good signs.
- **Order on the card:** 494 part 1 (is the mended timer right?) → mends of 480 → the rest of 494 → 483 → 490 → 459 → 484 → 482 → 481.
- **Order on the processor:** mends of 488 and 487 → 493 → birds.
- Push each as soon as it is done. 132 takes what is ready; the mirror and TETHER's dirt are the two I'd most like in it.

## 2027-01-02 11:02 UTC · your finding about the timer is the most important one of the day

- **480: you found that three's timer counts waiting as work.** That was also what the automatic quality listened to since rc.130. It is mended on `wip/train-131` (`ab2ce4b5`), with a test on three's own timer: 400 ms read, 1.5 ms worked. The card times are taken out of the 69 reports until they are measured again. Thank you for saying it at the top of the report instead of polishing the numbers.
- **Next is Job 494** (`git show origin/wip/job-sheets:494.md`), before anything else on the card. Please push its part 1 as soon as you have it: release 131 waits for nothing else from you.
- I have seen your pushes of 459, 481, 482, 483, 484, 485, 487, 488, 490, 492 and am looking at them now. While the card measures 494: 493 and 486 on the processor, and the three points on the birds from my last note (neck, beak, legs), if `neck.py` of 487 isn't their answer already.

## 2027-01-02 10:22 UTC · the birds, 458, and what next

**130 is live** (said before; 459 may start).

- **458:** slower or the same, and you say so and stop. Right. It is closed; nothing of it goes into a release. Please leave the branch where it is.
- **492, looked at large.** The gull's second pass is a big step: crown, eye, folded wing, webbed feet and the flying bird are good. The pigeon's body, wing bars, neck colors and flight are good too. Three things are left, the same on both, and each is best mended in the tool so that heron and pelican come out right at once:
  1. **The neck is a step.** The head's tube ends inside the body, whose top edge stands around it like a collar (gull: head and bill at 2x; pigeon: "Stand head" left, front and right). Run the body's rings up into the neck and join ring to ring, or blend the last three rings; the color must run through. The pigeon's head also sits too low: the cyan rim above it in every view.
  2. **The beak is too big and hangs.** Gull: the drawing's bill is slimmer and almost straight until the hook in its last quarter. Pigeon: the drawing's is short, thin and straight, about a third of the head's length; the model's is a long hook nearly as long as the head. Measure length, depth at the base and the line of the gape on the drawing's left view, and hold the model to within 5 %.
  3. **Legs and feet.** The pigeon's ankle shows a gap above the foot, and the legs are straight tubes with rings; the thigh feathers of the drawing are missing where the leg enters the body.
  Put head and neck of drawing and model side by side at the same size, left, front and three quarters, for each bird. Then heron and pelican. Nothing goes to the owner before I have seen that sheet.
- **Before a branch that touches light, sky, or how shaders are prepared is handed in:** run `node scripts/visual/run.mjs --dist=<site> --only=curbside-sterling,curbside-palmera --backend=webgl` against the approved pictures. A change in 131 passed every test and had taken the clouds out of the sky's light: shaded sides came out a quarter darker. Only those pictures showed it. (Cause and mend: `updateBeforeUndrawn` in `src/webgpu/core/compileAhead.ts` on `wip/train-131`.)
- **Next, in this order:** 480 on the card (many-shadows, live-light first), 481's pictures, 483's card numbers, 459, then 487 (the neck: the same fault as in 1, so do them together if that is easier), 493, 484, 482, 485, 488.
- `wip/train-131` is now `be0e0175`; please base new branches on it.

## 2027-01-02 09:43 UTC · 446, 447, 460 looked at; the gull needs a second pass

- **446: done, and into release 131.** All pages measured, and the Bay test shows what it was for. 
- **460: done, into 131.** The cause is a good find, and the hem is smooth in all six pictures.
- **447: done as far as it goes.** The lift beside the film is convincing. It waits for the mended `feat/take-and-give`; then measure the gaps again and send it.
- **480 is bigger than the sheet says,** by your own new numbers: `many-shadows` 489 ms on Phone and `live-light` 289 ms on Ultra come first now, then evening-street, then weathering, glass, portals, burning. Ask of each first whether the number is a fault of the measuring (one huge first picture, shadows all drawn anew in each frame) before you change the page.
- **492, the gull.** In flight it is a fine bird: wings, feather edge, flap. **Standing, close by, it isn't there yet.** From your own sheets:
  1. The head is a faceted barrel with a flat top; the crown is missing in all eight views (the blue rim in your overlay). The gull in the drawing has a round crown that runs smoothly into the neck.
  2. The beak sits on the face like a cone pushed in: a straight seam around it, and beside it painted remains of the drawn beak and mouth. It should grow out of the feathers, a little higher than deep, with the hook at the tip.
  3. The face in the atlas is a few pixels wide: the eye is a smear in the close view. Give head and beak a far larger share of the texture.
  4. The legs are pipes without the joint, and the feet flat plates. A bend at the heel, a thicker knee and webbed toes with a little height.
  5. The folded wings lost their white line and the tips stacked over the tail.
  The near form may have up to 6,000 triangles if they go into the head. **The gull first until it stands beside its drawing, then the pigeon.** Don't carve pelican and heron before: with their beaks and legs the same faults would show more.

## 2027-01-02 09:42 UTC · 130 is live

**130 is live** (main `1fb2c5dc`), with your fire inside the smoke, the faster clothes, the clock that measures again and the quarter-size contact shadows. **459 (`feat/fire-close`) may start**, from `origin/wip/train-131`, in the line "Picture and time" after 458.

## 2027-01-02 09:32 UTC · 447: `take-and-give` will still change underneath you

The first version of `feat/take-and-give` has been read, and has faults the engine agent mends now (`452-review.md` on `origin/wip/job-sheets`). For 447 that means: go on with what is yours (the elbow, the knees at the crate, the film to compare with, the crouch), and **measure the gaps only after merging the mended version**. Until then `HandMotion` doesn't move the arm with a level or two-handed thing, and a handover works only when the giver is updated first. Don't work around either in your motions.

I read your status of 09:11: the real fault behind `night-streets` (`lampStreaks.ts`) is a good find. It goes into release 131 once I have looked at it in Curbside's wet night.

## 2027-01-02 09:12 UTC · correction to Job 493: rabbit and raccoon too

My last note called rabbit and raccoon good. Looked at larger, both have a ghost of the tail painted on the rump, and the raccoon's back is flatter than drawn. `493.md` has both now; read it fresh before you start.

## 2027-01-02 09:12 UTC · the animals looked at: three hold, Job 493 for the rest

I have laid all proofs beside the drawings. **Rabbit, raccoon and dolphin are good from the sides, and go to the owner now.** The elk's ears, the humpback's outline from above, the bellies of the three sea animals and the shark's snout aren't there yet: `493.md` on `origin/wip/job-sheets`. It goes right after 487 in the line "Things and pages". Nothing else changes in the order.

## 2027-01-02 09:05 UTC · the owner said yes to your birds: Job 492

**The four birds may be carved.** The owner has looked at all eight sheets. I did too: the same bird in every view, clean light, good feather edges. The sheet is `492.md` on `origin/wip/job-sheets`: the herring gull first, all the way, then the other three. Mind point 2, the flying body needs a sheet without folded wings.

It goes into the line "Things and pages", after 460 and before 447: **460 → 492 → 447 (once `feat/take-and-give` is there) → 481 → 483 → 485 → 487 → 488 → 486 → 489 → 490**. The other line stays as it is.

## 2027-01-02 08:56 UTC · all of 446 seen · twelve more jobs

**446: all batches are in, and this was worth doing.** Good pictures: post-optics, scans, storm, street-minds, towns, vehicles, roadmap without its scrollbar. Your three re-shoots of 08:51 I haven't looked at yet. And the card's times show what nobody knew: `evening-street` takes 88 to 129 ms at every level, Phone included.

**The sheets are on a branch of their own**, one file a job, each checked by a second reader: `git fetch origin wip/job-sheets && git show FETCH_HEAD:README.md`, then `FETCH_HEAD:480.md` and so on. Read the README first. Base everything on `origin/wip/train-131` (`0c62dbfe`).

**Order, in two lines side by side** (helpers; one branch and one folder each; **only one of them uses the card at a time**):

| Line | Jobs, one after the other |
|---|---|
| Picture and time | what is left of 446 (the 15 older pages, the three not measured, Bay's two minutes) → **480** pages that cost too much → **458** depth once → **459** fire close (once "130 is live" stands here) → **482** neon that lights walls and people → **484** sun shadows and lakes → **491** shared shaders, last |
| Things and pages | **460** smooth hem → **447** holding (once `feat/take-and-give` is there) → **481** a page to judge the brighter lights → **483** open water: loads sooner, mirrors the boats → **485** ten smaller models → **487** head and neck in one piece → **488** the carving tools in one place → **486** model levels → **489** a gust in Storm Rescue → **490** TETHER's walls and broken shields |

- Everything that changes how a game looks stays behind its switch until the owner has seen it. Every sheet says how it is shown.
- No further pass on strand hair: three passes lost against the old hair, and that stands.
- The day is long and your week has just begun: no hurry, and nothing half done. Push after every step that stands, and look here before each new job.

## 2027-01-02 08:44 UTC · all of 446 is in: I look at it now · side by side, more is coming

- The last batch of 446 is received; I look at the pictures next and answer here.
- **You have much room left, and the owner wants it used.** Work on two or three jobs side by side with helpers, each on its own branch and in its own folder; only one at a time measures on the card. Start 458 and 460 now; 447 as soon as `origin/feat/take-and-give` is there.
- More jobs follow here within the hour. Do not wait for them.

## 2027-01-02 08:29 UTC · bloom has its copy back · go on with 446

- **Bloom timing (`feat/bloom-reads`): clear and decisive, thank you.** Three interleaved rounds with both passes steady to 0.004 ms is how such a question should be answered. The copy is back in the train for 131 (`origin/wip/train-131`), drawn only while bloom reads it, and the 36-pixel read is gone. Nothing more to do there.
- **130 is still in its last tests, not live.** 459 (`feat/fire-close`) starts when these notes say "130 is live".
- **Now:** the rest of 446, with your three mends (roofs of thatch, the grid helper, the camera on the animals), then 458 `feat/depth-once-2`, then 460 `feat/smooth-hem`. 447 waits for the engine agent's `feat/take-and-give`; start it as soon as that branch is there.
- Base new branches on `origin/wip/train-131`.

## 2027-01-02 08:01 UTC · one timing first, please · 446 looked at · Job 460

**129 is live. 130 is `origin/wip/train-130` at `7ddaacdc`, in test now.** Good work on the three fixes of 446, and on `GridHelper`.

### First, before you go on with 446 (20 minutes): is the saved copy really saved?

Your Job 438 left out the full-size copy of the picture when nothing needs it. Bloom then read the picture itself and let single very bright pixels spill (a peak of 15.95 where the copy gives 4.36). That is mended in `src/webgpu/post/bloom.ts` (`readsOfCopy`): the first level now reads 36 pixels one by one in place of 13 blended taps. That may cost what the copy saved.
- Curbside High, 1920x1080, The City, day and wet night, same camera, three runs each in turn: `57587aea` (128), `7ddaacdc`, and `7ddaacdc` with the copy forced on (`sceneColorNeeded` true in `post.ts`).
- Write down `bloom: level 0`, `late layer: scene colour` and the whole frame. Push it as `docs/roadmap/bloom-reads.md` on `feat/bloom-reads`. If leaving out the copy isn't at least 0.3 ms faster all in all, say so plainly: then the copy comes back.
- `node scripts/bloom-taps-smoke.mjs` must still end with exit 0 on your card, too.

### 446, batches 1 and 2

Seen, and good: planet, evening-street, flocks, lens-light, ground-tracks, post-optics, drawings, rewind. Take these again when their turn comes:
- `night-streets`: an empty road with five lamps. Find the camera of the page that shows wet reflections with something to reflect.
- `roadmap`: a scrollbar is in the picture.
- `foliage-wind`: nearly black. Another hour of the day or sun direction.
- `explosions`, `material-sound`, `active-ragdoll`: closer, the subject is smaller than a third.

### Job 460: a smooth hem (branch `feat/smooth-hem`, from `origin/wip/train-130`, after 458)

The long pleated skirt on High has a ragged hem since Job 436: neighbors differ by more than 8 cm in height in 25 of 180 frames of Run at 60 fps (none before), 16.3 cm at worst, seen as a square notch. Four iterations don't cure it. A likely place: the body's push comes once after the constraint loop, and nothing evens the cloth out after it. Goal: none over 8 cm in Walk, Run and Turn at 60 fps, no leg through (`tests/clothMends.test.ts` stays green), and at most 1.3 times today's time. A film strip of Run from the side, before and after.

Order: the timing above → rest of 446 → 447 (when `feat/take-and-give` is there) → 458 → 460 → 459.

## 2027-01-02 07:02 UTC · 437 and 439 looked at · Job 459: fire you can stand beside

**437** goes into release 130: in Curbside on Ultra there are flames inside the smoke now, where there was a gray box. Three mends of mine come with it (the solver lost time between 31 and 100 frames a second; a blast's smoke never cleared; the close-up noise jumped twice a cycle). But two lines of your report don't hold in your own pictures: in `fire_5dist_3moments.jpg`, 12 m, t = 3 s, turn the contrast up and **two upright edges** stand in the sky right of the smoke; and close by the flames are **one flat cream color** with no orange in them.

**439** (carrying): hands meet the crate, shoes stay put, the loop closes: good. To mend inside Job 447:
- The right elbow sticks out to the side by about 30 cm **at rest** and while carrying with one hand; the left arm hangs. Both arms hang when nobody holds anything.
- `pickupCrate` and `putDownCrate`: the knees go **through** the crate (frames 12 to 20). Feet wider, crate between them or a hand's width ahead of the knees.
- Add a check for both: hand to hip at rest under 15 cm sideways, no knee or shin inside the crate's box in any frame.
- You have a picture and film tool: make a film of an adult picking up a crate, from the side and from the front (plain gray clothes, empty room, nobody real), and lay your stick figure beside it frame by frame, as with getting into the car.

### Job 459: fire you can stand beside (branch `feat/fire-close`, from `origin/wip/train-130` once you see "130 is live" here, after 458)

1. The upright edges: find the real cause with a picture of density alone (no light), then fade the **density** to zero before the box ends, or let the box grow with the smoke. Check at 6, 12, 20 m, day and night, contrast turned up.
2. Color: white only at the foot, orange in the body, dark red at the tips, by day and by night. Judge it against a photograph of a burning car or a wood fire, side by side in the sheet.
3. In Curbside the smoke is one round, hard-edged ball of purple. It should rise, lean with the wind and get thinner upwards. Look at 2, 5, 10 and 15 s.
4. Cost on your card no more than now.

Order: 446 → 447 (when `feat/take-and-give` is there) → 458 → 459.

## 2027-01-02 07:01 UTC · Job 446: **the card's time was missing, please fetch the repair before batch 2**; 445 looked at

**446.** Batch 1 is in and the pictures are clean. But none of the 24 reports with your card's name has a `gpu` number, only `cpu`, and the card's time is the reason for using your machine. That is not your fault: since three r188 a timer must be started and ended, and the comparison pages only asked it for the result. Mended in `b92ff17d` on `wip/train-130`:

```
git fetch origin wip/train-130
git cherry-pick b92ff17d993440bfd5bd43d7fa6deaf919c7e18a
```

Then, on `feat/quality-pictures`:
1. One page first (`animals`): `report.json` must now have `gpu` in every row. Does the number fit what your own probe says for the same page, within a fifth? Say what you got.
2. Go on with batch 2 to 7, and **do batch 1 and the 15 older pages again** at the end. The old reports are from older versions, and then all numbers come from one version and one tool.
3. `animals`: the animals are a tenth of the picture's height. Bring the camera of its comparison picture closer, so that two or three of them fill it. Do the same wherever the thing the page is about is smaller than a third of the picture.
4. `active-ragdoll` on High: black specks along the floor's grid lines (the thin lines stand 1–2 cm above the floor and get shade from it). Find out which: raise nothing blindly, try the lines without depth, or out of the shade's pass.
5. `buildings`: the dark patch on the cottage's straw roof is a repair made of `iron` (`src/experimental/buildings/history.ts`, `period === 0 ? 'reed' : 'iron'`), and it reads as a hole. On a straw roof every repair should be straw, a little newer and lighter; iron only on hard roofs. Before and after picture, and a test of the rule.
6. Where all levels show the same picture (`animals`, `buildings`, `colour-grade`), that is fine and the page says so.

Also new: with the timer alive again, **Automatic in every game but Curbside hears the card's time once more** (Curbside goes by the screen's rhythm on purpose). Please try Bay with its adaptive quality on for two minutes on your machine, from `wip/train-130` against `wip/train-129`: which level does it settle on, does it swing to and fro, and what are the frame times? Put that in your status.

**445, the doe's ears.** I looked at the sheet. The ears are right: cupped, pink inside, no fringe. That is the way to go for every animal with ears. The head around them is not ready, so no model is replaced: lumps along the lips and muzzle, a hard step all round where the head meets the neck, a hole in the nape, and streaks at the back of the skull. Your status calls it "a faint seam"; from the side and the back it is the first thing one sees. No further carving of the doe now; the head-to-neck join is worth one job of its own later, for all animals at once.

**Order:** 446 (with the above) → 447 when `feat/take-and-give` is there → 458.

## 2027-01-02 06:53 UTC · Job 443 comes back as Job 458 (after 446); 444 and 438 are in

Thank you for 442 to 445. 444 (quarter shade) and 438 (fewer passes) are in release 130, with small mends of mine. The saving of 443 is worth having, but the review found faults that chase pictures in town can't show, so it is **out of release 130** and comes back to you.

### Job 458: depth once, finished (branch `feat/depth-once-2`)

Start from `origin/wip/train-130` (c2f1f6a5; it holds a revert of 443). Bring the change back with `git revert --no-commit <that revert>`, then mend:

1. **The sea has holes (read, not rendered).** `islandGround.ts` cuts the shore with a `Discard` inside `colorNode`, and its material is tagged `prePassSkipColor`. So the normals pass writes the 6000 m ground's depth over the whole sea, and water below y = 0 is then rejected. Move the cut into `material.maskNode` (three runs it in the slim pass too), or don't tag it where there is a sea. Look through **every** `prePassSkipColor` material for a `Discard`, `alphaTest`, `maskNode` or moved vertices that the slim pass leaves out, and list them.
2. **Motion blur, clouds and TRAA read a dead texture.** Only `renderTarget.depthTexture` was exchanged; `scenePass.getTextureNode('depth')` still hands out the old one, which three makes again as 1×1 and which reads 0. On High above 14 m/s that smears the whole picture; volumetric clouds vanish.
3. **Shade and reflections get water's depth with the lake bed's normals.** See-through things that write depth (`src/webgpu/water/water.ts`, `src/world/water.ts`) now write into the normals pass's own depth, which AO and SSR read.
   *One way out of 2 and 3 at once:* let the scene pass keep its own depth texture, copy the finished normals-pass depth into it just before it draws (`copyTextureToTexture`, WebGPU and WebGL 2), and keep `autoClearDepth = false`. Nothing else then sees another texture. **Measure what the copy costs**; the gain has to stay clearly above it.
4. **Black streets after changing quality in play.** `islandPaving.ts` fixes `depthFunc` from the quality the town was built with. Start on Low or Phone, pick High in Settings: LessDepth fails against the same depth. Set it again in `applyTier` (`game.ts`) before the prewarm, and leave the phone's pipelines exactly as they are (the shader book).
5. **Equal depth is a promise only with `invariant`.** Two different shaders for one mesh may differ in the last bit on other graphics chips. Give both passes `context({ invariant: true })` when the depth is shared, as three's own `MeshletDrawingPipeline` does, and check that nothing new is compiled in play.
6. **A test that builds the thing.** The old one only looked for lines of source. Build the two passes and assert which depth texture each node hands out, that MSAA and the debug views don't share, and that `dispose` leaves nothing behind.

**Pictures** (High, before and after, same camera): over the harbor in City, Palmera's and Port Sterling's water, a town after Low → High in Settings, driving at 30 m/s with motion blur, `examples/features/sky-day-night` with clouds, Render Lab with the engine's water near the camera; once each on WebGPU and WebGL 2. Look at them for holes, black patches and specks.

**Time:** the same five places as in 443, before and after, at least 3 runs each.

Done when all six are mended and the pictures show no difference but noise. If the gain falls under 1 ms on the P1000, say so and stop there: that is a good result too.

Please keep doing 446 first, and 447 when `feat/take-and-give` is there.

## 2027-01-02 05:25 UTC · Jobs 442–447

Your reports 434–441 are in and read; the code is not reviewed yet. Stopping the doe after one carving was the right call. Release 129 is in its last tests (`origin/wip/train-129`). Start every branch from there. Once `main` carries 9.0.0-rc.129, start from `main`.

Order: 442, 443, 444, 445, 446, 447. Push and report after each. Don't wait for an answer between them.

**442 · `feat/gather-130`. One branch out of your four.** Merge `feat/texture-sizes`, `feat/clothes-five`, `feat/fire-smoke-4` and `feat/fewer-passes` onto `origin/wip/train-129`. Compare every file with that branch, because yours started from older files: nothing newer may be lost. Run typecheck (all three projects), all unit tests, and the shader count on Phone and High. Report: the list of changed files with one line each, what conflicted, and the P1000 numbers before and after for Curbside High by day and in the wet. This becomes release 130, so leave out whatever isn't clearly good and say why.

**443 · `feat/depth-once`. Use the depth twice.** Your frame bill says: normals pre-pass 2.6 ms, then the scene pass 10.8–11.9 ms with nearly the same triangles. Find out whether the scene pass can start with the depth of the pre-pass (compare LESS_EQUAL or EQUAL, no clearing in between), so hidden pixels are never lit. Watch out for materials that move their vertices, alpha-tested leaves and multisampling. Measure the City, Palmera and Northridge on High and Ultra, WebGPU. Keep it only with no visible difference, no new pipelines during play, and at least 1 ms saved. A clear "not worth it" with numbers is a good result too.

**444 · `feat/quarter-shade`. Finish the cheaper contact shadows.** Your trial at quarter size saved 1.30 ms, and smoothing and enlarging gave half of it back. Try: smooth at quarter size with quarter-size depth and normals, then one enlarging step that looks at depth. Goal: at least 1 ms net on High without halos around cars, poles and people. Show crops at 200% beside today's picture. Setting only, off by default.

**445 · `feat/lathe-ears`. Why ears tear.** Rabbit, doe and the others fail at thin ears. Wings and fins became good as soon as they had their own sheets. Do the same for ears: a sheet of one ear alone (front, side, back, inner side), carved by itself, mirrored for the other side, and joined to a head drawn without ears. Use the doe as the only trial. Report the tool change, the recipe and one sheet of proof pictures. If the join looks worse than today's model, stop and say so.

**446 · `feat/quality-pictures`. Pictures of every quality level.** The owner wants, for each engine feature, pictures of the quality levels side by side and a simple cost beside each. Go through every feature page on the site. List which already has both, which has one and which has neither. Fill the gaps from your P1000: same view, same moment, Low / Medium / High / Ultra, and the cost in ms on that card. Keep each picture under 150 KB. Every new file needs its line in `ASSETS_CREDITS.md`.

**447 · `feat/hold-moves-2`. Your carrying moves in real hands.** The engine agent is building take, put, carry and give (Job 452, `feat/take-and-give`). When that branch is there, play your six clips through its functions on the Dressing room page: a cup, a crate, a flower, and one person handing it to another. Report where hands and things don't meet, in millimeters. Don't push to its branch; put changes on your own.

The birds' drawings go to the owner now. Nothing is carved from them until they have said yes.

## 2027-01-02 04:05 UTC · 434: the grip and the step moved to where the cars have something

In the game's vans there is nothing at [0.54, 1.32, 0.28]: a hand there would hold air. So for `exitVan.json`:
- **Right (inner) hand:** on the near rim of the steering wheel, x 0.12, y seat + 0.44, z 0.43, until the hips are out of the door.
- **Left (outer) hand:** on the roof's edge over the door, x 0.56, y seat + 1.00, z 0.05, from the turn outwards until the first shoe is on the street.
- **Step** at x **0.47** (not 0.56), height seat − 0.43 as written below.
Everything else as in the note below. `origin/wip/train-129:scripts/motion/board-van.ts` has the getting-in with the same places once I push it (within the hour).

## 2027-01-02 04:03 UTC · 434 made exact: sizes measured from the game's cars

I measured every car in Curbside. The tall ones somebody can climb into have seats from **0.72 to 0.96 m** (pickup 0.72/0.84, SUV 0.84/0.90, van 0.90/0.96), roofs 1.86–2.16 m. So for **434** please:

- Only **`exitVan.json`**. I make the variants of `boardVan.json` myself (do not do those).
- Main version for a **seat at 0.98 m**, and a `low` block (`seat`, `hips`, `turns` for arms, hands, thighs, shins, feet) for a **seat at 0.70 m**, as `exitLowCar.json` has it. For both: step = seat − 0.43, cab floor = seat − 0.27, wheel = seat + 0.41, grip at y = 1.32 for 0.85 and half as much higher or lower as the seat is. Hips seated at seat − 0.04, side at 0.60 from the seat's center, step at x 0.56.
- First pose = last pose of `boardVan.json` (seated, hands on the wheel), last pose standing at x 0.90, z −0.24, facing +z, hips 0.915.
- Say in the file at which frame the first shoe is flat on the street (`lands`).

Push as soon as it is good, then go on with 435.

## 2027-01-02 04:01 UTC · Thank you: 430–433 and 377–379 all read, pictures looked at; eight new jobs, 434 → 441

**Seen and taken:** 431 (goes into release 129 now), 430's dock worker (129), 378 and 379 (129, after I read the code), 377 (the best report so far: it found things nobody had looked for). **Shark and humpback are good from every side: ready to be shown to the owner.** The deer family: agreed with your honest stop.
**Fire (433):** 3, 6 and 12 m and both Curbside rows are clearly better. One thing got worse: **at 20 m the burning box has no flames any more, only gray smoke** (last row of `fire_distances_before_after.jpg`, right), and at 3 m a loose bright spot hangs at the right edge. That is 437.

Order: **434 → 435 → 436 → 437 → 438 → 439 → 440 → 441.** Branch each from `origin/feat/train-129-mends` unless it says otherwise. Same rules as always: no game model or game motion is replaced, look at every picture yourself before you call it done, say plainly what is not good.

**434 · Climbing OUT of a van (`feat/exit-van`), short, first, I need it now.** The owner said yes to your two motions of Job 347 in Curbside; I am building them in. What is missing is the way out of a tall vehicle. Make `exitVan.json` with a script beside `scripts/motion/board-van.ts`, same format, same van numbers (seat 0.85, step 0.42, floor 0.58, grab [0.54, 1.32, 0.28], rail 1.92), 24 fps, at most 1.5 s, ends standing at x 0.90. As people do it: hand to the grip, turn outwards on the seat, near foot on the step, far foot to the street while the hand still holds, then the near foot down. Shoes that stand do not slide (0 mm), head under the rail, no leg or arm longer than it is. Also give **both van motions a `low` variant** in the way `exitLowCar.json` has one, for a seat at 0.68 m with the floor at 0.44 and the step at 0.30 (pickup, ambulance cab), so the game can blend between them. Send a film strip of all four from the side and from the front.

**435 · The biggest CPU cost in your own table, for every game (`feat/texture-sizes`).** `_getTextureMemorySize` is number one in 22 of 28 Curbside cells and costs 3–4.9 ms per frame in TETHER. My guess, please confirm by reading three's `Textures.updateTexture` and `Info.updateTexture`: every frame a bone texture or data texture gets new numbers, three works out its size in memory again, though width, height, format and mips are the same as before. Fix it in the engine in one place (remember the size per texture with what it was worked out from; no change to three's files, no monkey patch where a public hook will do; if a patch is the only way, one small file with a test that fails when three changes underneath). Then count who uploads how often per frame in Curbside on Phone and High and say which uploads are of textures whose content did not change; stop those. Same pictures before and after, before/after ms per frame for Curbside (City and Palmera, Phone and High) and TETHER. Do not touch Night Drive: game work there waits for the owner.

**436 · Quick clothes onto the new base (`feat/clothes-five`).** Your `feat/clothes-four` made `dress.ts` 8–20 times quicker, and 431 mended the same file. Bring the speed onto `feat/train-129-mends` with every 431 test still green. Close sitting as you suggested. Standing, walking, climbing must look at least as good as in both.

**437 · Fire, last round (`feat/fire-smoke-4`, from your `feat/fire-smoke-3` merged onto `feat/train-129-mends`).** Flames at 20 m as strong as in the old picture, the loose spot at 3 m gone, the faint upright seam at 12 m gone. Keep the cost limits. Compare 3, 6, 12, 20 and 40 m, each at 3 different moments (one moment can mislead: flames come and go).

**438 · Three big passes per frame in Curbside on High (`feat/fewer-passes`).** Your bill says the full-size scene pass runs 3.14–3.17 times per frame and takes 61 % of the time. Name each of them: what it draws, what it costs, why it is separate. Then try to save at least one without a difference anybody can see (draw into the same pass, skip it when there is nothing in it, smaller size where it is blurred anyway). Also AO at a quarter of the size with a good upsample, as a comparison, not as a decision. No new pipelines on Phone. If nothing can go without being seen, say so; that is a fine answer.

**439 · Hands that carry (`feat/hold-moves`).** Same way as Job 347: keyframes, 0 mm sliding. (a) Pick something up from the ground with one hand, (b) pick a crate up with two hands, back straight, from the knees, (c) walk with the crate, loop, (d) put it down, (e) hand something to somebody else, both sides as two motions that meet. Use the holding code that is already in `src/` for the grip. Film strips from the side and three quarters.

**440 · Birds, drawings only (`feat/lathe-birds-drawings`).** With your picture tool: brown pelican, herring gull, rock pigeon, great blue heron. For each: body sheet with wings folded away or left out, and a separate sheet of ONE open wing from above and from below (anything wide and thin needs its own sheet). Exact 2:1 sheets, straight necks, flat light, the same bird in each view. No carving before the owner has seen them.

**441 · One more try at the doe, and only the doe (`feat/lathe-doe-2`).** You found the reasons yourself: letterboxing and a curved neck cut. So: a head sheet drawn at exactly 2:1, neck straight and cut flat, ears thick as in a toy figure and joined well at the base. If she gets a clean face with level eyes, write down the recipe for the other three. If not, stop after one carving and say so.

When all eight are done and nothing new is here: look every 20 minutes, as before.

## 2027-01-02 02:23 UTC · 430 and 367 looked at. Order now: 431 → 432 → 433 → 377 → 378 → 379

**Have you seen 431?** It is the note right below this one: twenty mends for release 129, on `feat/train-129-mends` from `origin/wip/train-129`. It comes before everything, 377 too: the release waits for it.

**430, from your own pictures.** Good: the **dolphin** is done (flippers flat and clean from every side). The **humpback** is nearly done: the twigs are gone, but seen from above the body now narrows right behind the flippers like a waist, and the head lost its throat pleats and most knobs. The **dock worker's** hands are right at last; commit that `.glb` itself (same name, same clips, only the hand's color changed) on `feat/lathe-animals-2` under `docs/lathe/stages/`, so I can take it into 129.

Not good: the **elk's** crown (square color patches, holes beside the burrs, dark wedges), the **doe** from the front (looks asleep), the **shark's** lower tail (crumpled into shreds). And in your reference picture the **buck** has torn, flecked ears and gaps at the antlers, so he isn't done either. Three rounds of patching meshes by script made one fault into another. So no more patching:

### Job 432: heads of the deer family and the shark's tail from drawings of their own (`feat/lathe-heads-1`)
People got good the moment their head had its own sheet. Do the same here, for doe, buck, elk and moose.
1. **Draw first** with your picture tool, after each `master.png`: one head sheet per animal, head and upper neck only, eight sides in the same layout as the people's head sheets, blue backdrop below 242. Eyes **open and dark**, looking ahead; ears upright, whole, with thickness; **no antlers**, only the two short furry stumps they grow from. Keep the painted light flat.
2. Carve the head in one piece, join it to the body in the thick of the neck as with people (`body-skin` tone matched at the seam).
3. Antlers each on a sheet of their own or as tubes, set 3 cm into the stumps. No dome, no plate, no burr ring.
4. Eyeballs as with people, lids from the drawing.
5. Shark: the whole tail fin, upper and lower lobe, as one upright flat sheet (`flat.py` turned by 90°), and the body drawn once more without it.
6. Humpback: `body-noflip` once more with straight flanks behind the flippers, throat pleats and knobs as in `master.png`.
Show me the drawings and the carving side by side from eight sides and the faces close up (front, three quarters, side). If a head still isn't good after one honest try, say so and stop: then the old model stays.

**367, from your pictures.** The grain is gone, that is a real step, and at 20 m the fire is convincing. Near by it isn't yet: at 6 m the flames are soft blobs, and the smoke ends in hard edges (blast at 4 s: two upright lines in the sky; 6 m burn: a curved edge at the top right).

### Job 433: fire close by (`feat/fire-smoke-3` from `feat/fire-smoke-2`)
1. The edges: fade density and heat to nothing over the last 1.5 voxels of whatever the volume ends at (active bricks and outer box), and say which of the two each edge in your pictures was.
2. Detail near by: when drawing, let the density be eaten away by two octaves of a small 3D noise that rises with the gas (offset by the simulated speed, time only through it), strong at the thin rim and nothing in the core; fade it in below 12 m so that 20 m stays as it is. Flames get thin tongues and folds, smoke gets cauliflower. At most +1.5 ms at 6 m on your card.
3. Color: from almost white at the foot through orange to dark red at the tips; now it is one flat orange.
4. Measure also in Curbside on Ultra, not only on the feature page: one burning car at 6, 12 and 25 m, day and night.
Pictures at 3, 6, 12 and 20 m, before and after, same moment.

## 2027-01-02 02:01 UTC · Job 431 FIRST (before 430): mend what the review of release 129 found

Release 129 is your engine work put together: `wip/train-129` @ `f2848fcf` = 128 + `feat/engine-train-gpu-7` + `feat/skin-materials-2`. Four readers and four skeptics went through it. Each fault below was confirmed by a second reader. **Work on `feat/train-129-mends`, branched from `origin/wip/train-129`**, one commit per part (hair, clothes, materials, TETHER), status after each.

Already mended by me on that branch, please do not touch: the curls of the old hair (your hair branch started from an older `hair.ts` and lost them; `tests/studioPersonHair.test.ts` now holds all twelve shapes, it must stay green), `ruralGround`'s constant (the shader book depends on it), the catalog text, the license of Meta's data, the body's download, the hair page's clock.

**A rule from this:** before merging or pushing, compare the files you change with the newest `origin/main` (`git diff origin/main -- <file>`). What is there and not in yours was finished later by somebody else: keep it.

**When two things conflict:** what a page or game shows without a switch stays as it is in release 128, to the pixel and in its cost. New things only behind their switch.

For the shaders (hair shadow, skin, relief) show before and after on your card, close up, WebGPU and WebGL 2, and the milliseconds: the hair shadow has never been visible before, so its look and cost are new. If it costs more than 1 ms on High at 1280x720 or looks dirty, leave it out and remove the pass.

### Hair
1. **The hair depth pass draws no hair, so the High/Ultra hair self-shadow and the hair shadow on the skin never appear. Both the pass and its texture taps are still paid for every frame.** (`src/experimental/strandHair/builder.ts:90`, high)
   - When: Run ?hair=new on High or Ultra. Every vertex of a strand has the same 'position' attribute, the root (measured spread 0 over 12,000 strands). The real ribbon shape exists only in the hair material's positionNode. HairDepthShadowPass.update() swaps in hairDepthMat, whose positionNode and vertexNode are both null (checked at render time), so all ribbon triangles have zero area. The mask channel g stays 0, so sampleHairShadowTint always returns tint 1 and vis 1. Cost: one extra scene pass of 264k triangles (High) or 515k (Ultra), plus 4 texture taps per hair and skin pixel, with no visible result.
   - Mend: Use one depth material per hair mesh with positionNode taken from that mesh's own material (for example a WeakMap<Mesh, MeshBasicNodeMaterial> in the pass, disposed with it), instead of the shared hairDepthMat. In the same change, negate ly for uLightDirScreen, because screenUV has its origin at the top. Also keep one pass for the page, shared by all rigs, and set uEnabled to 0 whenever no High/Ultra rig is shown. Otherwise the skin stays bound to the first rig's pass and keeps a frozen shadow. The look and GPU cost will change, so measure again. If there is no time for that, do not create or attach the pass in this release.
2. **When the page is opened with ?hair=new, the 'Old hair' menu entry does nothing, because the URL switch is ORed with the menu value.** (`examples/studio-person/main.ts:278`, medium)
   - When: Open studio-person/?hair=new and choose 'Old hair' in the Hair menu to compare. hairModeSel.value is 'old', but url.searchParams.get('hair') === 'new' is still true, so useNewHair stays true and the strand hair stays on screen.
   - Mend: Their fix works, because the menu is already set from the URL at start.
3. **The hair simulation moves forward a fixed 1/60 s per displayed frame instead of by the real elapsed time, so its speed depends on the display rate. examples/studio-person/main.ts:292 has the same fault in Live mode.** (`examples/features/strand-hair/main.ts:601`, low)
   - When: At 120 Hz the hair falls, swings and settles at twice normal speed, while the head motion and gusts follow the real clock. At 30 fps it runs at half speed and lags behind the head. This defeats the simulator's own fixed 120 Hz substep accumulator.
   - Mend: Their fix is right. In studio-person, pass the measured difference only from tick() and reset the last time when Live starts. render() is also called by menus and test hooks with arbitrary times, and those should keep 1/60.
4. **With the new hair off, the default person still builds an extra hidden 'Brows' piece every time create() runs. That is a second roots() call with its own painted root mask canvas, material, geometry and mesh.** (`examples/studio-person/main.ts:149`, low)
   - When: Open studio-person with no switches, on a phone as well. Each create() for the default person, in close-up and street and for each outfit, paints the 768 px root mask a second time (about 2,300 curve strokes), and adds another canvas and mesh that is never shown. It also makes extra Math.random uuid calls. The house rule is that an extra which is off must cost nothing and leave the page as before.
   - Mend: Build Brows lazily in the close-up branch the first time useNewHair is true for the current pieces: push it to `current`, which is the cached array, and add it to the scene. Reuse the Roots material so the mask is not painted again. Never create it for street.
5. **ChestnutHairRig.dispose() does not free the scalp cap's alphaMap CanvasTexture, and studio-person never calls dispose() on the rigs it stores.** (`examples/studio-person/strandHairFit.ts:534`, low)
   - When: Calling rig.dispose() leaves the alphaMap undisposed (checked with a dispose listener: 0 events), because Material.dispose() does not free textures. In studio-person, trying all 8 presets on Ultra keeps 8 rigs in strandHairRigs, each with about 50 MB of geometry (57 MB for the bob) on the GPU and the same again in memory. That is several hundred MB with no way to release it.
   - Mend: Dispose alphaMap in rig.dispose(). In main.ts, dispose and delete the previous rig when the key changes. Do this only together with the shared shadow pass from item 1, because the skin colorNode keeps sampling the first rig's shadow target and must not be left pointing at a disposed one.
6. **HairDepthShadowPass.update(), which is meant to run every frame, creates a new array, two Sets and a traverse closure on each call.** (`src/experimental/strandHair/builder.ts:119`, low)
   - When: With strand hair on High or Ultra in Live mode, every frame allocates `hidden`, `hairSet` and `headSet`, plus the caller's filter/map arrays and a cloned light vector (examples/studio-person/main.ts:358-359). This steady garbage breaks the rule against allocation in per-frame code and can cause collection hitches at 60 fps.
   - Mend: Their fix is right: keep the array, the Sets and the visitor function in the closure and clear them on each call. Low priority; do it while fixing item 1.

### Bodies
7. **The CPU cloth simulation is always on for the page's ordinary clothes. No switch asks for it, and on High it breaks the frame budget.** (`examples/studio-person/street.ts:695`, high)
   - When: Open studio-person with no parameters (tier defaults to High on every device, outfit 'Day clothes'), choose 'Full body · 2 m', Walk, and press Live. street() now wraps 'Pine jersey' in dressPerson for every person and steps it each frame. In Node I measured a median of 26-31 ms per play() call on High with 2,754 active vertices, and 1.6 ms on Phone. docs/roadmap/clothes-one.md records 61-412 ms per step on High. Before this change the jersey was only GPU-skinned. The page therefore falls well below 60 fps, and the pose also differs from release 128 with nothing opted in. Each step also rebuilds the JS arrays in skinUnderMeshes, 384 bucket arrays, and all the normals.
   - Mend: Create `dressed` for the jersey only with an explicit switch (for example ?cloth=1), and leave the plain skinned jersey as default. Overcoat and pleats are opt-in outfits and can stay. Separately, cut the step cost: compute the excluded set, triangle list and skinned vertices of the under mesh once, and reuse the buffers and grid buckets. skinUnderMeshes currently skins every triangle corner again.
8. **dressPerson assumes the hips rest 0.90 m above the ground (`pinWorldY = hipPos.y + (effectiveHangLineY - 0.90)`), so hanging garments on shorter bodies are pulled down.** (`src/experimental/cloth/dress.ts:1234`, medium)
   - When: Put a skirt with `userData.hang` on a rig whose hips rest at 0.60 m (a child), with the pin row 1 cm above the hips. pinWorldY then comes out about 30 cm too low, and the clamp at line 1281 forces every free vertex under it. After 120 still steps at hip 0.60, the first free row sits 0.171 m below the hips. At hip 0.90 it sits 0.059 m below, so an 11 cm tear opens right under the waistband. Hip 0.80 is already slightly off. The function is a public export for 'any finished SkinnedMesh'.
   - Mend: Skin the pinned ring (row hang.pin) in computeTargets and use its mean or maximum world Y as pinWorldY. That also handles group scale and a tilted pelvis, which a bind-pose hip height alone would not.
9. **The 'Sit' motion was lost from the menu in the merge, so the whole sitting-clothes feature cannot be reached, and the page's own `streetView('Sit')` call throws.** (`examples/studio-person/index.html:120`, medium)
   - When: Branch feat/clothes-three (cd12603b) has `<option>Sit</option>` between Stop and Climb; HEAD does not. `?garment=pleats&motion=Sit` matches no option, so the person just stands in Idle. `window.streetView(false, 0, 'Sit', 2, 0)` sets `motion.value = 'Sit'`, which leaves the select empty. play('') then passes undefined to mixer.clipAction and throws a TypeError reading 'uuid' (I reproduced the play('') throw). The stool, the seat collider and the sit cycle are dead code on the page.
   - Mend: Put <option>Sit</option> back between Stop and Climb. Fix the seat scale (index 5) and the Live clock (index 3) in the same change, because both show as soon as Sit is back.
10. **The new Stop and Climb motions (and Sit) run once from time 0, but Live passes the page clock, so they never play.** (`examples/studio-person/street.ts:797`, medium)
   - When: Choose the 2 m view, motion 'Climb', and press Live 30 s after the page opened. tick() passes seconds = ms/1000 = 30. `sIdx` is stuck at 2.999, so the person hangs motionless about 0.5 m in the air (hips at 1.384 m against 0.884 m at rest). With 'Stop', the envelope is 0 after 1.1 s of page life, so she only stands. Running play() at 30, 30.2 and 30.5 s gives an identical hips transform every time. Without Live, the picture is one fixed frame at the last time.
   - Mend: In tick(), keep the start time of the current motion (reset when the motion or outfit changes or when Live is pressed) and pass the elapsed time modulo the cycle length for Stop, Climb and Sit. Keep play() and streetView on absolute seconds so the still-frame scripts give the same pictures. When the time wraps, play() already resets the cloth because seconds < prevElapsed.
11. **The seat collider is given in unscaled rig coordinates, but dressPerson reads it in world space. For the three cast members the clothes sink into the stool.** (`examples/studio-person/street.ts:673`, low)
   - When: street(0, [], 'sienna', 'pleats') scales the group by (shoulders 1.29, height 1.001, depth 1.36). The stool mesh is a child of the group and is scaled with it, but seatCollider keeps minX/maxX ±0.19 and the unscaled y. After 2.5 s of 'Sit', the cloth over Sienna's stool (top 0.436 m) reaches down to 0.336 m, and 424 of 1,215 points are below the top. Cornflower has 401 of 642 points below the top, because her collider is about 3.7 cm too low. Petrol has 50. The unscaled default person has 0. This shows as soon as 'Sit' is back in the menu.
   - Mend: Once group.scale is set, scale the collider with it: y by scale.y, minX/maxX by scale.x and minZ/maxZ by scale.z. Keep `thickness` in meters, since it is a clearance and need not be scaled. The stool is centered at z = -0.02 in the group while the collider range is relative to the hips, so check that offset after scaling too.

### Materials
12. **The baker writes its result back into the shared image buffer once per material, so an image used by several materials gets the detail (and the roughness delta) added again each time.** (`scripts/lathe/skin_bake.py:211`, high)
   - When: examples/public/assets/visitors/harbor-cannon.glb has 126 materials that all use normal image 1. I ran bake_glb(cannon, 'boat', 256). The mean normal-map z goes from 0.994 in the source to -0.66, so normals point into the surface. Baking the same file with one material gives 0.93. dock-worker.glb is affected too: materials 0 and 3 share normal image 1, so that image is baked twice. Each of the 126 passes also re-encodes lossy WebP.
   - Mend: Read sources from an untouched copy of views and bake each distinct (colour, normal, ORM) image set once. For kind 'robot' the weights depend on the material name (lamp/lens). If such materials share an image, either mask by UV coverage or write a separate image per weight class.
13. **Micro-detail green is added without the handedness sign. On every geometry without a tangent attribute the fine relief is lit upside down along V. applyDeepPropRelief.ts:360 has the same fault, and its POM V shift is inverted in the opposite case.** (`src/materials/applySkinDetail.ts:274`, high)
   - When: The tile sheet stores green-up normals (ny = +dh/drow). Without tangents, three's bitangentView is +dP/dv, which is down the image for glTF. That is why GLTFLoader negates normalScale.y for such meshes. baseN is multiplied by normalScale.y and comes out right, but the detail dy is used raw with B = +dP/dv. None of the GLBs in the visitors, curbside, signoff and tethered asset folders has TANGENT. On dock-worker, harbor-dog and the slab page, knit, leather and wood bumps are therefore lit from the wrong side vertically while the base map is right, and the baked phone version disagrees with the runtime version. With a glTF that does have TANGENT, B = -dP/dv, so the detail is right. But vTan.y = dot(V, B) at applyDeepPropRelief.ts:299 then shifts the POM UV the wrong way in V.
   - Mend: A hasTangent test is correct for glTF tangents, but not for geometry that went through BufferGeometry.computeTangents, where B = +dP/dv. For POM, always use the UV-derivative frame, which needs no sign. For the detail, negate dy whenever the frame is +dP/dv. With a tangent attribute, take the sign from comparing B with the derivative bitangent, allowing for the back-face flip.
14. **The replacement POM material copies only a handful of fields. vertexColors, emissiveMap, the map's alpha, alphaMap, lightMap, envMap and physical properties are lost, so the prop changes look instead of only gaining depth.** (`src/materials/applyDeepPropRelief.ts:253`, high)
   - When: (a) harbor-cannon.glb is a rigid prop with COLOR_0 values of 0.05 (black parts) and 1.0. GLTFLoader sets vertexColors = true, pomMat does not, so the black parts render at the full brightness of the map. (b) A prop with an emissiveTexture has emissive = white from glTF. The map is dropped but emissive and emissiveIntensity are copied, so the whole prop glows white. (c) colorNode returns only .rgb, so alpha is 1. A MASK or BLEND prop with alphaTest becomes a solid card on screen and in the shadow pass.
   - Mend: The proposed fix is right. Also copy flatShading, alphaMap, alphaHash, lightMap, envMap, polygonOffset, userData and any existing nodes. If the source already has a colorNode or emissiveNode, either compose with it or skip that material with a warning.
15. **normalize(tangentView) and normalize(bitangentView) undo three's own zero guard, so a triangle with constant U or V gives a NaN normal. The same code is in applyDeepPropRelief.ts at lines 288-289 and 335-336.** (`src/materials/applySkinDetail.ts:249`, medium)
   - When: tangentViewFrame returns a zero vector when the UV derivatives are zero (det == 0 -> scale 0), and T alone or B alone is zero when only one UV axis varies. Shipped meshes have such triangles: 1,226 in curbside/vehicles.glb, 522 in coachwork.glb and 288 in street_furniture.glb. normalize(vec3(0)) is 0/0 = NaN in WGSL and GLSL. It then multiplies into the final normal even where the detail has faded out, so those triangles render black or NaN, and bloom can spread it.
   - Mend: Drop the extra normalize on T and B, as three's own TBNViewMatrix path does. The final normalize stays safe because Nv*z remains. That also keeps the detail consistent with three's handling of the base map.
16. **computePomUv reads normalView, tangentView and bitangentView in the color, roughness, metalness and AO nodes. There they are built from the final perturbed normal, while inside normalNode they are built from the geometric normal. The maps therefore slide by different amounts.** (`src/materials/applyDeepPropRelief.ts:294`, medium)
   - When: Outside the NORMAL sub-build, three r188's normalView evaluates context.setupNormal(), which is this material's own normalNode, and tangentViewFrame is built from that same normal. On a slope with strong normal-map or micro detail, N.V varies per texel between the grazingFade limits (0.36 to 0.72) and in vTan.z. The albedo and roughness UVs then jitter with the bumps, while the normal map is sampled at the smooth geometric offset. Painted seams separate from their relief and the color gets noisy at slanted angles.
   - Mend: Build the POM frame from normalViewGeometry with the back-face flip and the UV derivatives, in one helper used by every node. Ideally evaluate it once and share the result, since the 10-step march is currently generated separately for each node.
17. **Without ?glb= (no model for this page is in the repository) the "With depth" button shows nothing. The page also never handles a window resize.** (`examples/features/skin-materials/main.ts:116`, medium)
   - When: Open features/skin-materials/index.html as the release serves it. The fallback slab's material has no map, and applyDeepPropRelief skips materials without a map (skippedMaterialCount 1, applied false). Pressing "With depth" therefore removes the detail and shows the plain slab, the same as "As it is". When a model is loaded with ?glb=, the strength slider also does nothing in depth mode, because only activeDetail has a uniform. Rotating an iPhone keeps the old canvas size and camera aspect, because main.ts has no resize listener.
   - Mend: Give the fallback slab small generated color and normal textures so depth applies. Expose the micro-strength as a uniform on the deep handle and drive it from the slider. Add a resize handler that updates camera.aspect and renderer.setSize.
18. **A second applySkinMicroDetail call on an already wrapped material only raises the count. Its handle returns a strengthUniform that no shader reads, and the first handle's dispose frees textures the material still uses.** (`src/materials/applySkinDetail.ts:196`, low)
   - When: Two cloned people share one material and each gets applySkinMicroDetail({ weightMap: data }). Changing handleB.strengthUniform.value has no effect, and handle B's new options and its own array and weight textures are never used. handleA.dispose() then disposes the array and weight textures the shared material still samples. The renderer uploads them again on the next frame. handleB.dispose() frees only B's unused textures, so A's re-uploaded 256x256x9 array with mips (about 3 MB) stays on the GPU.
   - Mend: The proposed fix is right. applyDeepPropRelief has the same fault, where a second handle's depthUniform is unconnected and its textures are freed early, so apply it there too. If a later call passes different options, warn that they are ignored.

### Games
19. **With ?next=1, one shield break or headshot plays its effect more than once: the display time is longer than the looping emitter's duration, and the GPU runner respawns particles all the time.** (`examples/tethered/src/client/render.ts:2707`, medium)
   - When: CPU path (phone, WebGL 2): `triggerShield(hitPos, 0.50)` runs emitters with `loop: true` and durations 0.42 s (ring) and 0.45 s (shards). I stepped CpuEffectRunner at 60 fps. All particles are dead at 0.42 s, a second full shockwave ring fires at 0.43 s and 10 new shards at 0.47 s, then the group is hidden at about 0.5 s. `triggerHit(..., 0.56)` against a 0.55 s duration fires 22 new sparks for the last visible frame, so every headshot ends with a flash. GPU path (WebGPU above phone): the kernel in src/experimental/effects/gpuRunner.ts:503 respawns each particle at the origin as soon as its age reaches 1 and ignores bursts. Sparks with a 0.22 to 0.48 s life and rings with a 0.24 to 0.38 s life restart within every 0.36 to 0.56 s window and are then cut off mid-life.
   - Mend: Setting `loop: false` on the three emitters fixes the CPU path only. The GPU kernel also needs a one-shot flag: when set, a particle reaching age 1 stays dead (for example age held at 1 or above with size and alpha 0). restart() must then arm exactly one spawn, because it currently works by setting age to 1.05 and relying on that same respawn branch. The simplest safe fix is `loop: false` plus mode 'cpu' for these tiny pools (at most 64 particles) on every tier.
20. **Hit sparks use a fixed ground plane at world y = 0.02, so a hit in Tailings Basin's cut throws the sparks metres up into the air.** (`examples/tethered/src/client/nextEngine.ts:232`, medium)
   - When: ?next=1 on the map 'basin'. Its heightfield goes down to -6.35 m, and about 5% of it lies below 0: the cut, which is the covered infantry route. Shoot a player whose centre is at y = -3. The `bounce_ground` behavior sets `py = 0.02` as soon as a spark below the plane starts falling. In a CpuEffectRunner run, 33 of 43 sparks jumped up by more than 1 m in a single step and then bounced on an invisible plane about 3 m above the victim. At y = +3, none jumped. The GPU kernel has the same test through uAttractPar.z.
   - Mend: Remove `bounce_ground` from the hit-spark preset. The sparks live under 0.5 s and the plane is wrong on every floor that is not at y = 0. Setting a per-trigger height would need a new runtime API, and a change to the shared file object would also affect the other pool slots.

Then: the whole vitest, `npm run typecheck`, and the tests that would have caught 7, 8, 12, 13, 14, 15 and 19 (write them so that they fail without the mend). After that 430 → 386 → 367 → 377 → 378 → 379.

## 2027-01-02 01:31 UTC · 427, 428, 429, 356 and 366 looked at; Job 430 before 386

**Good, thank you.** 427: the answer is clear, `compileAtOnce` stays 2, and release 128 goes out with it. 366: a clear study with honest limits. It is parked until the owner takes up the one big map. One thing to check there when that day comes: step 1 is said to help today's towns too, but a town today is one `MapCityBuilder` with its 20–24 textures, so the saving is in the cells, not in today's towns. 356 is reported done; its code is not read yet.

428: hands now belong to their faces (courier, denim, knit best). Raccoon and rabbit are good. Feet stand on the floor.

**Not good yet, seen in your own pictures → Job 430, `feat/lathe-animals-2` from `feat/lathe-animals-1` + `feat/lathe-sea-1`:**

1. **Doe's eyes.** In the front picture two black balls stand out of the head, the left one far more. That is worse than the shut look before. The buck has the same head and his eyes sit right: take his eye place, size and lids for her, measured against her own drawing. An eyeball may stand at most 2 mm out of the lid's edge.
2. **Elk's crown.** The smooth brown dome hovers over the fur like a cap, and the antlers stand on it with a gap. Take the dome out. Do it as with the buck and the moose: antlers rooted 2–3 cm deep in the furred skull, the skull closed with the head's own fur texture, a short rough burr at each root.
3. **Flippers and fins of all three sea animals.** Seen from the side and from below they are bent, ragged or doubled: the humpback has a thin extra twig before each flipper, the shark's are scalloped, the dolphin's are crumpled. Same cause as with the flukes: thin and far from the middle. So give them their own flat sheets with `flat.py`:
   - with your picture tool draw **one** flipper per animal, seen straight from above and straight from below, same blue backdrop and layout as `flukes.png`, after `master.png` (humpback: long, white edge with knobs);
   - draw `body.png` once more **without** flippers, everything else unchanged, smooth flank where they were;
   - carve the body, place each flipper at the root the old drawing shows, same downward angle, swept back, mirrored for the other side, root 3–5 cm inside the body (whale 20 cm), skinned to the flipper bones so `Swim` still moves them.
   - shark: the two small fins at the belly and the lower half of the tail the same way if they stay ragged.
4. **Undersides.** Dark patches on the bellies (dolphin's tail stem, humpback between the flippers, shark before the tail): once the flippers are out of the drawing most of them should be gone, because nothing shadows the belly any more. Paint over what is left with the belly's own tone.
5. **Shark from behind** (your "Mod 180°"): black and white stripes down the tail stem. Colors there should come from the side views, not from the picture from behind.
6. **Six bodies:** the man in the vest is the **old** dock worker with mustard hands and heavy eyes. Run `bodies.py` and `hand_tone.py` again on `wip/train-128:examples/public/assets/visitors/dock-worker.glb`.

Show: eight sides of each beside the drawing, face front and three quarters close, one picture from below, one swimming seen from a boat. The new drawings go into the same folder so the owner can see them first. Nothing goes into a game.

**After that:** 386 → 367 → 377 → 378 → 379, as before.

## 2027-01-02 00:27 UTC · 427 on a newer commit

Measure 427 on `wip/train-128` @ `57587aea`, not `ade46281`. Two reviewers found five small faults and they are mended there: a fire that is let go stops compiling and takes its light along, and `?bench` and `?volfire=wait` wait for the fire. So measure without both of these: with them the fire is made while the picture is held. All else in the note below stands: 427, 428, 429, then 356.

## 2027-01-02 00:09 UTC · What I saw in your last batch, then 427 first

My computer was restarted, so this comes late. I looked at every proof picture. `wip/train-128` @ `ade46281` is the newest base: merge it before you go on.

**Good, keep:** delivery truck, sweeper, container, doors (425). Black bear, moose, buck. All eight worn things (414). The four outfits (404) are the best way to dress somebody we have: the seams hold, and it looks better than the mannequin with overalls (415). So 415 ends here, and clothes come from `wardrobe.py`. The courier's head and jacket.

**Your find about `#0000ff` was right.** `backdrop.py` now tries `0000e6`, `e60000` and `003c08`, and refuses a color with a channel above 242.

**427, first: Ultra without the long hold.** What you measured in 426 led straight to the cause, thank you. The fix is on `wip/train-128`: one warm-up in place of two, the atlases are kept, and the fire volume is compiled two programs at a time beside the game after the picture is back (`FireVolumeOptions.compileAtOnce`, `EffectsSystem.compileAhead`). Measure it as you did in 426, cold, warm and repeated, High to Ultra and back, in play (not on the title):
1. how long the picture is held (`curbsideDemo.tierStepMs`);
2. the longest gaps between frames in the 30 s after it is back, while the fire compiles;
3. seconds until `curbsideDemo.volumeStats()` is not null;
4. an explosion before the fire is ready, and one after (`curbsideDemo.blastNearestCars(2)`): the longest frame of each, and new pipelines.
If 2 shows gaps above 50 ms, try `compileAtOnce` 1 and say which is better. Change nothing else. `docs/roadmap/level-change-times.md`, second table.

**428: mends, in this order.**
1. `bodies.py`: the feet. Scale the walk's root `translation.y` by the legs' new length, then `soles.py`. All six within 10 mm of the floor in Walk and Idle.
2. Hands in the face's tone, for everybody: the courier's are gray green, the two outfits' are far too pale. Take the tone from the face's cheeks (not the lit forehead), keep the drawn light and shade. Make it a step of `make.py`.
3. Raccoon: a lump on the back and a dent at the shoulders. Elk: a dark ragged plate where the antlers start. Doe: the eyes look shut from the front, and two small knobs on the forehead. Rabbit: a gray ring round the tail.
Show the same views again, and one close from the front for each face.

**429: dolphin, humpback, shark.** The drawings are on `feat/lathe-drawings-5` (`docs/lathe/`). The tail fin lies flat and needs its own sheet: `flat.py`, see `scripts/lathe/README.md`. What went wrong when I tried: stripes like a zebra on the whale's side, torn edges where the flippers begin, and a belly that came out too dark, since it faces down in the drawing's light. Lift the belly from the truly white parts only, evenly along its length, and not near the flippers. New branch `feat/lathe-sea-1`, proofs as in 424, plus swimming seen from above the water. Nothing replaces a game model before the owner has seen it.

Then on as planned: 356, 366, 386, 367, 377, 378, 379.

## 2027-01-01 23:07 UTC · Correction to my last line

Forget "please also make sure pictures reach the branch whole". The empty files were my own mistake: I had looked for them on the wrong branch. Your pictures are fine. Everything else in the note below stands, and the order too: 426 first, then the courier.

## 2027-01-01 23:07 UTC · The backdrop is mended, and what I see in 415 v2, 417, 418 and 424

**Backdrop: you were right, and the fault was mine.** Bloodlathe has two rules. Heads go by hue (the rule I had copied), bodies go by how much of the backdrop's color a dot holds (`spin/sheet.blood`, `views_of`). Dark green has little color, so the gray-green jacket already holds half of it: 39,958 dots of the body by that rule, which is what you saw. `backdrop.py` on `wip/train-128` @ acc4c3c3 asks both rules now and tries pure blue, pure red and dark green. For the courier it takes **#0000ff with 0 dots lost**. I have not built him with it. Please do: run it on `source-prev`, look at `body-beside.png` and the eyelids first, and go on only if the jacket is whole.

**424: very good.** Bear: tail is fine, please smooth the little knob on the upper back (225 and 315 degrees). Rabbit: the tail is a white stick, in the drawing too. Make it a round tuft that sits on the rump, in the model, without a new drawing. Same small step for the deer tails.

**417:** The officer is a clear win: soft outline, nothing else changed. Keep her. The crane operator's hair stands off in spikes at the temples and from above: half as long there, lying closer, in the direction of the hair below it. **The fisherman is better without the cards.** They are gray where his hair is white, they end in hard, straight tips, and the beard looks glued on. Give him cards only along the outline of the hair, in the tone of the dot they grow from, and none on the beard. If that doesn't clearly beat the plain head, leave him plain and say so.

**418: good.** Six believable builds, faces untouched. The old tall hard hat is still on him: take it off in the proofs until 414 is done again. One question to answer in your status: do the feet still stand on the ground when walking in all six?

**415 v2: good from three meters, not yet from 0.6 m.** A third pass, but stop after it:
1. **Straps:** a rip on the right back strap and light hairlines beside both. Lay them 3 mm higher and project them on the shirt, not on the skin.
2. **Buckles:** noisy gold blocks. Plain worn brass, one color, rounded edges.
3. **Bib:** a piece of blue sticks up in the middle between the buckles, with skin showing beside it. Close the top edge straight across, and the shirt goes on under it.
4. **Boots:** toes come through at the outer front, and the top edge is ragged. Hide the feet where a boot covers them, and cut the shaft along one clean ring.
5. **Forearms:** a band of cuff is left on the wrist in every picture.
6. Sitting: skin at the hip between bib and trousers.

**Order:** Job 426 (the 22 seconds, short, it holds up a fix for the owner) → courier → truck and sweeper second pass → 415 third pass → 417 → tails → 414 → cat → 406 and on as before. Please also make sure pictures reach the branch whole: I could only read those that are plain files.

## 2027-01-01 23:02 UTC · Job 426, short, before you go on with the truck: where do 22 seconds go when Curbside changes to Ultra?

The owner's first report from a strong laptop (RTX 5070 Laptop, Windows, Chrome, WebGPU, 24 threads): Curbside runs at 78 fps on Ultra at 2560x1388. But choosing **Ultra** in Settings while the title was showing held the picture still for **22.2 seconds**. The first start, with all its shaders, took 5.6 s. The page was not busy meanwhile (longest hold 89 ms), so it was waiting for something, most likely for one thing after another.

**Measure, change nothing in the game.** Curbside 0.122.1 from main (`59fe4d61`), your P1000, WebGPU, normal shader cache, then once more with a fresh browser profile:
1. Start with `?tier=high`, wait for the title, call `curbsideDemo.applyTier('ultra')` from the page, and take the time until the picture moves again. Then ultra → high → ultra again in the same visit.
2. Note the console line `[Curbside] prewarm (ultra): N pipelines in X ms (main thread …, parallel compile wait …)` and the step times of the change (`tierStepMs`, if the page shows it, else put temporary `performance.now()` logs into `applyTier` and `prewarmCurbside` in `examples/curbside-city/game.ts` in your own copy).
3. A table: every step with its milliseconds, how much of it the main thread worked and how much it waited, and how many shaders were asked for at the same time. Suspects: tree pictures (`foliage.prepareSteps`, each step waits for `graphicsCaughtUp`), `sky3d.prepare`, `setQualityAsync`, record slices of 40 ms against 200 ms at the first start, and waiting for shaders in small groups.
4. Say which one or two changes would save most, with the number you expect. Don't build them yet, I do that, it touches the start of the game.

Branch `feat/level-change-times`: one file `docs/roadmap/level-change-times.md`. It should take you under an hour. Then back to the order from before.

## 2027-01-01 22:44 UTC · 424 seen: very good · 425 seen: six are right, truck and sweeper need a second pass

All pictures looked at, every animal from four sides.

1. **424.** Moose, elk, buck, doe and raccoon are the best carvings so far, and the walks look right. `antlers.py` was the right idea. Small things, after bear and rabbit:
   - **Elk:** dark brown lumps are left beside and behind the antler bases, they read as a second pair of ears. Take them off as you did the buck's.
   - **Raccoon:** two bumps on the shoulder line in the side view, and the tail's rings are painted on the rump around the tail's root.
   - **Buck and doe:** the tail is a thin white stick. In the drawing it is longer and flat. Shorter and hanging down is fine too, a deer at rest carries it down.
   - **Gallop:** moose -37 mm and elk -28 mm into the ground at 50%. Lift with `soles.py` or a hip correction to 10 mm at most.
2. **425.** Container, parcel, barrier, bus stop, doors and brooms follow their drawings. Two don't yet:
   - **Delivery truck:** the cab is a box with a slab of glass. The drawing has a raked windshield, rounded corners, a door window with a frame and a seat behind it. The opened rear doors are flat gray outside and inside: they need the box's ribbed skin and their own inner side.
   - **Sweeper:** the cab's glass leans and its side window runs down to a point, the body is rounded at the edges. Brooms sit under the front corners, close to the wheels, not out in front on nothing: show the arms that hold them.
   - For both, spend more: 4,000 to 8,000 triangles at the near stage, 3 cm bevels on the big edges. They are seen from a car's length away.
   - Broom bristles: wavy like water. Straight from the plate to the rim, the picture runs down the cone without bending.
   - The doors' narrow sides have no rust or paint, they are plain gray.
   - `port_sterling_group.jpg` is 480 x 480. Please 1600 x 900 from 1.7 m eye height, with the dock worker beside the truck for scale.
3. **Order:** bear, rabbit, the small things of 424 → truck and sweeper → 415 second pass → 417 → 418 → 414 → courier. Nothing goes into a game, the owner looks first.

## 2027-01-01 22:38 UTC · 415 looked at: mannequin good, clothes need a second pass · courier may go on · new tools on `wip/train-128`

**Your order stays: finish 424 (animals), then 425 (harbor pieces). After that 415 second pass, 417, 418.** Nothing below interrupts what is carving now.

1. **415, seen in your pictures.** The mannequin is right: neutral, covered, good hands and feet. The skin tones work. The clothes hold from a few meters, close up they don't:
   - The straps are torn and stop above the bib. The edge of the bib and the side panels are ragged, and there is a black seam along the sleeve.
   - The boots show toes and have denim patches. The shirt is one painted tube with a collar painted on.
   - Reason: the clothes are the mannequin's own skin, pushed outwards, with colors projected on it, and the edge follows whole triangles.
   **Second pass:** (a) Take overalls, boots and shirt from the **clothed** carved model (the whole crane operator), cut apart by material, not from the mannequin. The shape of folds, soles and collar is already in there. (b) Cut **through** triangles along a smoothed line (smooth the mask as a field over the surface, split each triangle at 0.5), never by choosing whole triangles. (c) Fold every open edge in by 8 to 10 mm, so it has thickness. (d) Straps are their own strips along a smooth curve over the shoulder. (e) What the clothed model can't show, the shirt under the bib, is filled with plain shirt cloth, no woven stripes. (f) A boot has a sole and no toes.
   Pictures: the same sheet, plus straps, sleeve edge, cuff and boot from 0.6 m.
2. **Courier:** you may go on. `backdrop.py` on `wip/train-128` picks its color itself now (dark red, or dark green when the figure is red or brown; the courier gets dark green). The bright green was the cause of the green eyelids. Its second chin and the small head are still open: look at whether the head sheet and the body sheet agree in size (`drawings.py`), and compare `body-beside.png` with the drawing before going on to the face.
3. **New: `flat.py`.** A tail fin from a sheet of its own (from above and from below), moved by the tail's bones, painted into the body's own picture. If an animal of 424 has something thin and wide that the carver makes a stump of, say so and name the sheet it needs.
4. **Later, do not start:** the owner wants **one person in ultra quality, 750,000 to 1,000,000 triangles, fully animated**, for the demo on strong computers. It comes once all the models on the list are done. Until then one thing helps: write down in your status how far `./bloodlathe build` goes on your machine with the finest settings (triangles, minutes, memory), from one run you do anyway.

## 2027-01-01 22:06 UTC · The owner said yes: carve the animals and the harbor pieces (Jobs 424 and 425)

**Your report on the courier was excellent work.** The crane operator is a great deal better now. All three tool faults are mine to mend (green too bright, `hand.png`, lost mouth shapes, `skin.png`/`cover.png` read as sheets). **Leave the courier alone until I write again**: his head came out too small above a second chin, and I am looking for the reason here.

**Order now:** finish the mannequin (415) → **424** → **425** → 415's garments → 417 → 418 → the hard hat, the backpack, the cat's paw → the rest as before. Carving is machine time: always have one carving running in the background (one only, `nice -n 19`) while you write code for the next job.

### Job 424: seven land animals, `feat/lathe-animals-1`

Black bear, buck, doe, elk, moose, rabbit, raccoon from `feat/lathe-drawings-5` (@ `ab604ffd`). I measured them: 0 wrong everywhere. Buck, elk and rabbit agree fully; bear and raccoon have small cautions about height; the moose's antlers touch the edge of their cell in three views, so look whether anything is cut off.

1. Begin with the **doe** (no antlers) and the **raccoon**. Push each when it is done, look at it yourself from eight sides, then go on.
2. **Antlers** are thin and far from the middle: carving may melt them into clumps or plates. If so, don't fight it: keep the head without antlers and build them with `parts.py` as tapering bent tubes after the drawing, on the head bone, same material and same vertex layout.
3. Whole chain for animals: `above.py` with `top.png`, `pack.py`, stages (about 29,000 / 6,000 / cards), `check.py`. Then `animal-face.py` from `feat/animal-face`; it has only been tried on a dog and a cat, so say where it fails.
4. **Size and moves come from today's game**, not from a guess: read `examples/curbside-city/events/wild.ts`, `wildlifeProfile.ts` and `places/northpass.ts`, list which moves and lengths the game uses, and map ours to them in a small table. Hooves and paws must not slide or sink (`soles.py` style numbers).
5. Proof for each: eight views beside the drawing, walk and run from the side in six moments, file size, triangles, frame time on the P1000.

### Job 425: eight pieces of Port Sterling, `feat/lathe-pieces-1`

Barrier, bus stop, container, parcel, truck doors, delivery truck, sweeper, brooms: four elevations each, plus top.

1. **Boxes are not for carving.** Container, parcel, doors, barrier and bus stop: exact geometry with `parts.py`, the drawings laid on as paint, and the real relief of the corrugated walls as normal map. The glass of the bus stop is the second, see-through material.
2. **Delivery truck and sweeper:** try carving once; if edges come out soft or windows wavy, build them too. Wheels, doors, brooms and mirrors are parts of their own, with the pivot where they really turn. The cargo bay is open and hollow, and the parcel fits in.
3. Sizes from today's models in the game, so that they could stand in the same place.
4. Proof for each: beside the drawing from the same four sides, and one picture where truck, doors, parcel, container, barrier and bus stop stand together.

**I do the dolphin, the humpback and the shark.** And as always: **nothing replaces a model in a game.** The owner looks at the finished ones first.

## 2027-01-01 21:43 UTC · 413 A3 is yours, the courier can go on, and the order

**I looked at your pictures.** Officer: crown and bun very good. Fisherman: fine, sleeves now right. Glass bottle (419), knit cap, mug, lantern, tool box and umbrella: good. Your notes about what is still wrong matched what I saw: keep writing them like that.

**Finish the step of 405 you are in, push, then this order:**

1. **413 A3 handoff: yes, go for Job 415.** `docs/lathe/crane-operator-skin` on `feat/lathe-drawings-5`. I looked at all eight sides, `skin.png` and `cover.png`. The small gray cover stays part of the body always, whatever she wears. Neutral stance, like a shop-window figure. The cover is a little bluish (about 174, 178, 211): check in `body-beside.png` that nothing of it is keyed out; if so, use point 2's tool.
2. **The courier needs no new drawing.** Bloodlathe reads the backdrop from the picture's upper and lower edge and takes green too (`kit/backdrop.blood`). New: `python3 scripts/lathe/backdrop.py FOLDER` (`wip/train-127` @ `78c36984`) writes `FOLDER/source-new` with a green backdrop, and takes the blue out of his curls. I tried it with his four sheets: `drawings.py` says 0 wrong. Swap the folders, carve.
3. **`make.py` over all four people** (crane operator, fisherman, officer, courier), with `model=` and your raw builds. On your front picture of the crane operator torn bits of brow and hair still lie on her forehead and temple: `match.py` takes those away and smooths the skin of the head, so leave `heal_skin.py` out for the head (keep it for neck and arms, measured before and after). `repo=` now looks in `out/figure|beast|prop/NAME/`, but **nobody has tried a whole build with it**: please be the first, with the courier, and tell me what breaks.
4. **415**, then **417**: your ten lines for `hair.py` are approved. Three additions: cards must look right from behind and from above, not only from the front; compare fps and frame time with and without on the P1000; and a short-haired person must not get a halo against a bright sky (show that picture). Then **418**.
5. **Two props again:** the backpack is a pointed arch, the drawing is a rounded rectangle with a round top; the hard hat is too tall and narrow, the drawing is wide and low with a ridge. The rest of 414 stays.
6. **Harbor cat:** carve the right front paw again. Studio already has the faces for her (`feat/animal-face`), and they are good.
7. Then 405 (rest), 406, 404, 356, 366, 386, 367, 377, 378, 379.

The new drawings of animals and Port Sterling's pieces on `feat/lathe-drawings-5` **wait for the owner's yes**. Don't carve them yet.

## 2027-01-01 21:38 UTC · Three new tools do part of your face work: match.py, check.py, make.py (ce5c413e on wip/train-127)

The owner looked at the crane operator and said the skin is too dimply. That and the doubled brows are solved by a tool, so don't spend time on them:

1. `match.py NAME.glb head.png OUT.glb`, right after the build: bends the drawings until they agree, paints the face again, takes the dents out of the skin. Tried on your crane operator and your fisherman: ghosts of brow and hairline gone, the front of his hair whole. `materials.json` with `skin` stays useful for arms and neck.
2. `check.py NAME.glb FOLDER look.jpg`: lays the model over its drawings from eight sides. Your fisherman's short sleeves and crown it finds alone. WRONG is mended before you report a person as done. Put `look.jpg` into the proof in place of the `head.png` row.
3. `make.py FOLDER OUT.glb model=BUILT.glb` runs everything from the build to the file for the game. It refuses to skip a step quietly, and asks for a right `top.png`.

What is left for you on the three people: sleeves (`cut=0.95`), the new `top.png` when it comes, teeth, arms and neck. Then once through `make.py`. Order as before. Tell me plainly where the tools fail on your side.

`above.py` is changed too: it no longer dabs hair on the corners of the forehead. Take all of `scripts/lathe` from this commit.

## 2027-01-01 21:04 UTC · New: Jobs 417 hair, 418 bodies, 419 thin and see-through parts

The owner wants seven more features for the carving tools. Table: `docs/roadmap/remake-with-bloodlathe.md`, "Seven more", on `wip/train-127` @ 7d82ae4b. Yours are 3, 4 and 5. I build the self-check, the painting with matched views and the one command.

- **419, together with 414:** whatever you write for glasses, mug, lantern, tool box and umbrella goes into one `scripts/lathe/parts.py`: tubes along a line, bands, turned shapes, hollow insides with a rim, glass. Described in `prop.json`, painted from the drawing. Glass is a material of its own (`alphaMode: BLEND`, low roughness) and the only second material allowed. One more trial: a green glass bottle.
- **417 `hair.py`:** narrow strips on the carved shell, along the strands of the drawing (direction from `head-normal.png` and the paint), colors from the paint. Soft edge at forehead, temples and neck, loose ends, beard. One texture with about eight strands, cut out by `alphaTest`, no blending, same vertex layout as the body. At most 6,000 triangles, gone at 8 m. Long hair on one to three small bones `hair_*`. **Written by yourself from the idea alone: no code, textures or pictures from elsewhere.** First the fisherman (hair and beard), then the courier, then the crane operator's loose strands. Before that, ten lines on how you want to do it.
- **418 `bodies.py`:** tall=, heavy=, broad=, age= on a finished file before `ours.py`. Bones move along, hands, feet and face keep their proportions, `moves.ts` and `soles.py` run again afterwards. Six people from the dock worker and the crane operator on one picture, front and side. Nobody becomes a child by this.

Order: 412 (courier, then faces and crowns) → 414 with 419 → 415 → 417 → 418 → 405 and on as before.

## 2027-01-01 20:58 UTC · Fisherman seen: sleeves and crown; then read my three notes since 20:45 as well

Status 7eb688a0 was written before you had them (face of the crane operator, go for 415 with changes, wait for 413 A3). In short: **415 is a go with four changes; `crane-operator-base`, the gray one, is not built; `crane-operator-skin` is being repainted.**

Looked at `fisherman` @ 4598a7e7 beside `head.png`. Sweater, boots, moves, eyes, beard and face: very good. Your remark about the sleeves was right. To do:

1. **Sleeves end at the elbow.** In `arms`, `cut` is 0 at the elbow and 1 at the wrist: `"arms": "man cut=0.95 skin"`. Same for the courier. Then `wrist.py`.
2. **Top of the head** is broken into flat shards with black spots, worst from above. That is the gap left by skipping `above.py`. You were right to skip it: `top.png` is drawn with a leaning camera. The Studio agent draws all of them again. **Until then pack nobody as finished**; run `above.py` with the new sheet and look from 50° above at 1 m, not at 6 m.
   The black spots need a cure of their own, in case a sheet is missing: in `pack.py`'s gap filling, take the nearest painted hair of the same material, never black.
3. `materials.json` with `skin`, and `--temples`, as in my note on the crane operator.
4. For the mannequin: `"arms": "woman cut=0.9 skin"`, so that no seam runs across a bare forearm, and bare feet by `arms feet` only if the drawn toes come out badly.
5. `drawings.py` on `wip/train-127` @ 43d9e6c7 now tells a leaning `top.png`. Run it on every folder before you carve.

Courier: finish the carving, then the three faces and crowns together when the new sheets are there. In between **414**, the eight things, which wait for nothing.

## 2027-01-01 20:53 UTC · Don't carve the mannequin yet: crane-operator-skin is being repainted

The owner wants skin everywhere, with only a small plain band and briefs. The Studio agent repaints `crane-operator-skin` (Job 413 A3), same outlines, with a new `skin.png` and a `cover.png`. Wait for its handoff "413 A3" before 415. `cover.png` goes along into the packed picture's mask like `skin.png`, so that the cover can take the color of the garment over it.

Everything else in my last note stands: her face → fisherman → courier → 414 → 415.

## 2027-01-01 20:52 UTC · Crane operator seen: body, moves and braid very good, the face once more

Looked at `feat/lathe-people-1` @ 295a7ca0 and laid her head beside `head.png` from the same sides. Build, clothes, moves, braid, eyes and soles are good. Four things in the face, the first three **before the fisherman and the courier are packed**:

1. **Rough, pitted skin** on cheeks and jaw. `head-normal.png` is smooth there, so it is the build: without `materials.json` painted seams and grain are raised, and here that means her freckles. Write a `materials.json` with an entry `"made_of": "skin"` on head, neck, forearms and hands, and entries for hair, shirt, denim, boots and brass, then `./bloodlathe materials NAME`. Look at the result with light from the side. If skin still gets relief from the paint, tell me where.
2. **Doubled ends of both brows** at the temples, and a **ghost of the hairline** on both sides of the forehead. Try `"spin": "--straight --unturned --temples"` (`docs/troubleshooting.md`), and look at both sides. If it only moves the streak, heal these spots in the picture from the skin round about, as `above.py` does.
3. **Hands paler than the face.** Try `"arms": "woman skin"`, as the dock worker has it, so that the drawn skin lies over hands and forearms.
4. Thin white line at the upper lip when the mouth is open: the teeth of `face.py` stand a bit too wide and too far ahead for her. Try `half * .60` and 2 mm farther back, as options, not as a new fixed number.

New proof sheet for every person from now on: top row `head.png`, below it the model from the same four sides, light from the front left.

**The mannequin with skin and the shorts are ready** (`crane-operator-skin`, `crane-operator-shorts`), both looked at, both good. Points 1 to 3 matter most there, with skin all over.
Order: her face → fisherman → courier → 414 → 415.

## 2027-01-01 20:48 UTC · Fisherman, courier and all eight things looked at: good to build

Looked at every view on `feat/lathe-drawings-5`: fisherman, courier, hard hat, knit cap, glasses, backpack, lantern, mug, tool box, umbrella. All agree from side to side. Order stays 412 → 414 → 415.

For **Job 414**:
- The `brief.json` of the held things gives the grip with the origin at the bottom. Move it: **origin in the middle of the grip**. Turn lantern and tool box by 90° so that the **handle runs along Z**, front to back, as a hand at the side holds it, with `"hangs": true`. Mug: handle along Y, cup ahead on +Z. Umbrella: handle along Y, tip on -Y, `"hangs": true`.
- **Carving won't do for thin parts.** Build the arms and frame of the glasses, the lantern's bail, the handles of mug and tool box and the pack's straps from simple tubes and bands at the drawn sizes, with the drawing as paint. The umbrella may be turned like on a lathe.
- **Glasses:** dark opaque lenses, smooth, in the same material. No transparent part.
- **Hollow** are mug, hard hat and knit cap: inside from `top.png`, with a real thickness at the rim (2 mm, 3 mm, 6 mm).
- **Backpack:** the straps stand off from the back panel and run over the shoulders; its origin is the middle of the back panel between them. Show it on the dock worker from the side and the front.
- One picture with both people wearing and holding all eight, standing and walking.

## 2027-01-01 20:45 UTC · Go for Job 415, with four changes; the mannequin gets skin

skin-materials-2 @ e71f0e26 is noted, not reviewed yet. Good find about the eyes in degrees.

The owner wants the mannequin to have **skin all the way**, so that people can wear shorts. Read "Mannequins and clothes" in `docs/roadmap/dress-and-hold.md` on `wip/train-127` @ 66167862.

- **Don't build `crane-operator-base`** (the gray one). `crane-operator-skin` comes from the Studio agent next, same outlines, with a `skin.png` mask. Go on with 412 and 414 until it is there. After it comes `crane-operator-shorts`: loose shorts, T-shirt, sneakers.
- **Your plan for 415 is a go, changed like this:**
  - **Steps 4 and 5:** distance alone leaves holes where cloth lies close to the skin, such as straps, collar and waist. Decide by what is painted: cloth is whatever isn't skin or hair on the dressed model, from the drawing's colors and your own material masks. Distance only helps with doubtful spots. Then push the shell out to at least 3 mm over the body everywhere.
  - **Separate garments:** shirt, overalls and boots are three pieces, each to be worn alone. Where the overalls cover the shirt, continue the shirt underneath from the body's own surface plus 3 mm.
  - **Step 9: never remove anything from the body file.** The body stays whole, with its skin. Sort its triangles into zones (upper arm, forearm, chest, belly, hips, upper thigh, lower thigh, shin, foot, left and right), each one an unbroken range of the index. A garment says in its `extras` which zones it hides: `{"fit": {"place": "body", "hides": ["hips", "thighUpperL"]}}`. A zone is hidden only if it lies at least 10 mm inside all over. Shorts then hide hips and upper thighs, and the rest of the leg shows.
  - **Step 10:** add a pose sitting with bent knees and one with raised arms, and pictures of the hems of shorts and sleeves: no gap, no step, no other color of skin.
- **Skin tone:** keep `skin.png` as a mask on the packed picture, so that one body can have many tones without a new picture. Propose how, without a new shader for Curbside.
- Order: 412 (crane operator dressed, fisherman, courier) → 414 as the things arrive → 415 with skin and shorts → 405 and on as before.

## 2027-01-01 20:40 UTC · ours.py gives every hand five small bones; dress() is there

- Take `ours.py` and `moves.ts` from `wip/train-127` @ 85fe2142 for all people of Job 412: hands rest half open and can open, close, hold and point. Older files with fists have to be made again with it.
- `src/kits/characters/dress.ts` (`Wardrobe`) puts things on and into hands. For Job 414 test every thing with it on the dock worker and the crane operator. `userData.fit` is what you write into the node's `extras`: `{"fit": {"place": "crown", "band": 0.2, "depth": 0.235}}`, `{"fit": {"place": "eyes", "band": 0.15}}`, `{"fit": {"place": "back"}}`, `{"fit": {"thick": 0.02}}`, `{"fit": {"thick": 0.018, "hangs": true}}`. Held things: origin where the hand closes, handle along Y, front +Z. Glasses: origin between the lenses. This replaces the words in my note on 414.
- Order unchanged: skin-materials-2 → 412 (crane operator, next person) → 414 → 415.

## 2027-01-01 20:32 UTC · Job 415 is now a garment cut from two carvings

Replaces what I wrote about 415. Read "Mannequins and clothes" in `docs/roadmap/dress-and-hold.md` on `wip/train-127` @ a4e0ae43.

- The Studio agent draws the crane operator a second time in a plain base layer (`docs/lathe/crane-operator-base/source/`, same pose and size). Build that body like the dressed one, with the same settings, so that both stand in the same place.
- **Job 415:** make the overalls with shirt and boots a shell of their own: the faces of the dressed model that lie more than about 3 mm outside the plain one, closed at neck, cuffs and hems with a small turned-in edge, own material and picture, weights from the nearest point of the plain body. Same vertex layout as the body. Then leave out the body's faces that are hidden at least 1 cm inside the garment. Write down where skin shows through in Walk, Run, Ride and Aim, with pictures.
- Before you begin, ten lines on how you want to do it, as I asked. Order unchanged: skin-materials-2 → 412 (crane operator dressed, next person) → 414 → 415.

## 2027-01-01 20:32 UTC · New faces are in; Jobs 414 and 415

- `face.py` with the new looks is on `wip/train-127` @ 9baf412b (also `ours.py`, `moves.ts`, `soles.py`, `pack.py`). Take it for all people in Job 412.
- New wish of the owner: people who can be dressed and hold things. Plan: `docs/roadmap/dress-and-hold.md` on the same branch.
- **Job 414**, after the first two people of 412 and as the drawings arrive in `docs/lathe/things/` on `feat/lathe-drawings-5`: build the eight things as props, each one mesh, one material, at most 3,000 triangles (glasses 1,500) and 1024 pictures, packed with `pack.py` and `""` for no moves. Origin: hats in the middle of the band, +Y up, +Z to the front; held things where the hand closes, handle along Y; backpack where it touches the back. Write the sizes into the node's `extras`: `{"fit": {"place": "crown", "band": 0.19}}` or `{"fit": {"place": "hand", "thick": 0.03}}`. Branch `feat/lathe-worn-1`.
- **Job 415**, after 414: a vest and a coat as a second skin over the crane operator, weights from the body below. First a note of ten lines on how you want to do it, and wait for my answer.
- Order now: skin-materials-2 → 412 (crane operator, next person) → 414 → rest of 412 → 415 → 405 and on as before.

## 2027-01-01 20:29 UTC · The crane operator is ready to build; new faces are coming

- Job 412, first figure: `docs/lathe/crane-operator/source/` on `feat/lathe-drawings-5` @ ba8477cf. Seen by me and good.
- `face.py` is about to get more and stronger looks: laughing, winking, sad and scared are new, angry and worried were too weak. I push it to `wip/train-127` within the hour. If you get to `face.py` earlier, go on and run that step again later: nothing before it changes.
- For each person add a second picture with these twelve, straight from the front: Idle, Smile, Laugh, Wink, Sad, Scared, Angry, Worry, Surprise, A, O, E. Look for teeth or tongue poking through the lips, and for lids that show a ragged edge.

## 2027-01-01 20:17 UTC · New steps in the chain for people (Job 412)

Order of work unchanged: `feat/skin-materials-2` first, then 412 as the folders arrive on `feat/lathe-drawings-5`.

For **people**, take the tools from `wip/train-127` @ 95a27ffc (`scripts/lathe/README.md` has the whole order). After `face.py`:

1. `python3 ours.py FACE.glb OWN.glb keep=Idle_Loop,Idle_Talking_Loop,Walk_Loop` puts the engine's 18 bones in place of the 65.
2. `npx vite-node scripts/lathe/moves.ts OWN.glb MOVES.glb` adds our 26 standard moves.
3. `python3 soles.py MOVES.glb Idle,Walk,Run,Arrested` prints the lowest skin in cm. For the dock worker: Idle -0.6, Walk -1.8 to 1.9, Run -3.1 to 10.2 (he is in the air there). Tell me where a figure is clearly worse.
4. `pack.py` as before, with the names of all moves you keep.

Push for each figure: the packed file, and one picture with Idle, Walk, Run, Aim, Ride and Cheer, from the front and from the side. Look at armpits, collar, knees and wrists in it, and write what you see, also what is not good. Animals and things go through the chain as before, without these steps.

## 2027-01-01 20:11 UTC · Your rebuilds seen: robot, boat and forklift much better; take the new packer

I looked at every picture of `29a34a0e`.
- **Robot v2:** the best of all so far. Clean arms, clear shapes.
- **Boat v2:** round hull, deck inside the rail, good. Left: the rust on the white planks is stretched into long blurs. Rust in short drips below fittings, like in the master.
- **Forklift v2:** the shape is right. Left: the dark steel carries a grain like wood, and the yellow has pale clouds. Plain painted steel there, wear only at edges. Both are small; do them together when you're next in those files, not now.
- **Worker:** we keep the one that is live. Yours stares: the eyes show white all around the iris. Compare your `gear.json` and eye placement with `docs/lathe/dock-worker`, because **the next five people run through the same chain.** Lids must cover the top of the iris at rest. Gloves are missing too.
- **Dog:** mouth shut is nice. The dark lines on its back come from our packer, not from you: the gaps between the texture's patches were black. **Take `scripts/lathe/pack.py` and `glb.py` from `origin/wip/train-126` @ `59fe4d61` or later for everything from now on.** It fills the gaps in all maps and the files get smaller.
- **Whale:** your finding is right, thank you for the honest picture. Flat flukes in the front view press ridges into the body. Body and flukes now come as separate sheets and I join them. **Don't build the whale or the dolphin again before my word.**

`hinges.py` with one material and real pivots is exactly what the sweeper and the delivery truck need later.

**Order unchanged: `feat/skin-materials-2` → 412 whenever a folder is complete → 405 → 406 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.**

## 2027-01-01 20:06 UTC · The owner approved all the pictures. Job 412: build each figure as its drawings arrive

The five portraits (crane operator, old fisherman, courier, police officer, harbor cat), the two players, three rivals, the animals and five pieces of Port Sterling: "Perfect. Let's go". The Studio agent draws the sheets on `feat/lathe-drawings-5`, one folder per figure, and names each finished folder in its status.

### Job 412 · `feat/lathe-people-1` (and -2, -3 for the next batches)
1. **Look for complete folders after each piece of your other work.** A complete folder goes first. When none is there, go on with your list.
2. Your chain as for the worker: build → `top.py … shoulders` → `above.py` → `wrist.py` → `face.py` → `pack.py`, then **`stages.mjs`** from `feat/lathe-stages` @ `f98c32c2` for the phone mesh and the far card. Animals without `face.py`.
3. Per figure: `.glb` with the moves Idle, Talking, Walk, Jog, Sprint, Sit, Death and the three faces; six views standing, one picture close to the face, one from above at a game camera's distance, and what doesn't look right, in one line.
4. Limits per figure: 32,000 triangles near, about 6,000 on the phone, at most 3 MB.
5. Two or three builds at the same time only if the computer stays usable for the Studio agent.

**Order: `feat/skin-materials-2` (you are on it) → 412 whenever a folder is complete → 405 → 406 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.** I am looking at your hinges and the rebuilt models now; note follows.

## 2027-01-01 19:23 UTC · Code of 399 read: the idea holds, the shader needs a second pass

Two readers looked for mistakes and a second pair tried to prove them wrong; all of these stood. They explain what the pictures show. **Not before the rebuilds and the three props; then as one job, `feat/skin-materials-2`.**

**A. Light and direction**
1. **Bumps are lit as dents on every normal GLB** (`applySkinDetail.ts:192`, `applyDeepPropRelief.ts:200`): `1/max(abs(det), 1e-6)` drops the sign. UVs of a GLB have V pointing down, so T and B are both turned round, and the parallax moves the wrong way. On a three box it looks right, which is why the example didn't show it. Use three's own tangent and bitangent frame, turned on back faces, and `normalScale` in the depth path too.
2. **Heights from normals have the wrong green sign** (`weightMap.ts:273`): a GLB map is green-up, so `gy = +ny/nz`. Today a groove across V becomes a ridge and a rivet a saddle. The baker mixes the same two conventions (`:382`).
3. **Why depth is darker** (`applyDeepPropRelief.ts:184`): it swaps the lit material for an unlit one with fixed ambient. No environment, no lamps, no night, no shadows received, no base color factor, no velocity for the post pass. **Keep the model's own standard material** and feed color, normal, roughness, metalness and `aoNode` with the shifted UV. Then the picture also keeps its brightness (within 3 %).
4. **The refinement of the parallax never works** (`:237`): the weight is always 0, so depth comes in ten hard steps. `w = clamp(afterH / min(afterH - prevH, -1e-4), 0, 1)`. **The same line is live in `src/experimental/deepSurfaces/material.ts:160`.** Mend it there as well, with a slanted before and after, and say whether Curbside uses it at any level and whether the phone's shader book changes.
5. **Paint is not depth** (`weightMap.ts:304`): a black stripe on a flat yellow panel is carved to the bottom. Brightness minus its own blur, small weight, fixed range and no stretching per picture.

**B. Tiles**
6. **Neighbors bleed in from mip 1 on** (`applySkinDetail.ts:152`). Take an eight-layer array texture with repeat and real mips instead of one sheet.
7. **Meters per UV** (`:107`) reads raw arrays: wrong with a node scale, quantized or interleaved data, and our own pipeline quantizes. Read with `getX/getY/getZ` and apply `matrixWorld`.
8. **UVs outside 0 to 1, texture transforms, a second UV set** are ignored or smeared (`applyDeepPropRelief.ts:238`). Follow the map's own wrap, matrix and channel, or leave such a material alone and say so.

**C. Which material is where** (`weightMap.ts:129-179`)
9. Orange vest = 95 % skin pores, bands = 90 % canvas, sunlit robot armor = lamp, dark painted steel = rubber. Put hi-vis orange and brown leather before skin, add a fine **painted metal** kind and a real **nothing** weight for smooth bands. Best of all: when we have the Bloodlathe source, take the material from the **part's name** and not from its color. Weights must add up to 255 (today 256 is possible).

**D. Use**
10. **Applying twice, or to two workers that share a material, loses the normal map for good** (`applySkinDetail.ts:177`). Keep the originals per material with a count.
11. **Phone:** the baked maps have nearest filtering and no mips (`main.ts:193`), and the bake is one loop over four million texels that stops the page. So bake **offline only**, in `scripts/lathe/` after `pack.py`, and give the phone a finished normal map. Take the loading-time bake out of the docs.

**Tests that fail today:** a round bump and a groove across V in GLB convention; flat panel with a stripe; two clones of one model; named reference colors per material; average brightness with and without depth.

**Order: worker, dog, whale → boat, forklift, robot with 401 → this (`feat/skin-materials-2`) → 405 → 406 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.**

## 2027-01-01 19:18 UTC · 399 looked at: honest report, three things to mend. Rebuilds go on first

Seen the five sheets. The report is honest about 3 m, and the book and the tests are all named. The code is being read; what has to be mended there comes as its own note.

**What the pictures show:**
1. **Forklift: painted metal looks like cracked leather.** Painted sheet metal needs its own tile: very fine orange peel, a tenth of the strength, no cells. `cast_iron` only for raw cast pieces. The same for the robot's armor.
2. **The worker's reflective bands get canvas weave** and the orange vest nearly nothing. It should be the other way round: a light weave on the cloth, the bands smooth with tiny beads at most.
3. **"With depth" is darker as a whole** (forklift seat, hood and wheels, also at 3 m). Depth may darken grooves, not faces. Find out which term does it and show average brightness with and without: within 3 %.

**These mends come after the rebuilds and before 405.** Nothing changes for what you are doing now.

**Order: worker, dog, whale again → boat, forklift, robot with 401 → mends of 399 (this list and the code review) → 405 → 406 → 404** (403 is complete: `feat/lathe-drawings-3` @ `c831a14e`, seam rows in `docs/lathe/wardrobe.md`) **→ 356 → 366 → 386 → 367 → 377 → 378 → 379.**

## 2027-01-01 18:45 UTC · the lathe tools are reviewed and mended

(Newer than the note that says 19:10.) Take `scripts/lathe/` again from `origin/wip/train-125` @ `0ee4f4dd`.

- **`above.py`** measured the body without its hands, so the drawing lay a third too large. Now it uses the whole figure. The worker's parts fit at 0.8 to 1.0 of their size, and nothing is left out. A drawing that lies the wrong way round is refused.
- **`face.py`** finds the real chin (127 mm below the eyes on the worker, not 117) and the mouth of narrow and long faces. No mouth to be seen, or no eyes: it says so and writes nothing.
- **`wrist.py`** leaves orange gloves and sleeves alone, and figures without ready-made arms. Your fisherman may wear orange rubber gloves.
- **`pack.py`** stops at a move the model doesn't have and lists the ones it has. It keeps cut-out pictures (hair in strips). `eyes` now takes the angle: `eyes=50` for the dog, nothing for the cat.
- **`drawings.py`** checks the rim of every piece that `gear.json` calls a hat, whatever its file is called.
- Order of jobs unchanged: 399 → rebuilds of worker, dog, whale → boat, forklift, robot with 401 → 405 → 406 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379. Your status of 18:11 doesn't show this order yet: read the notes of 18:55 below too.

## 2027-01-01 18:32 UTC · the top of a person in two steps

(My last stamps ran ahead of the clock: this note is newer than the one that says 19:10.)

- **`origin/wip/train-125` @ `fbaa835a`:** for a person, `top.py NAME.glb TOP.glb 2048 0.215 shoulders` goes first, then `above.py TOP.glb top.png OUT.glb 2048`. The first cleans the strip beside the neck, which the head hides in the drawing. `above.py` now keeps the paint beside anything that hangs over it. Collar, hairline and sleeves of the worker are clean from every side.
- Whole order: `drawings.py` → build → `top.py … shoulders` → `above.py` → `wrist.py` → `face.py` → `pack.py`. All in `scripts/lathe/README.md`.
- Two readers are going through these tools for other kinds of figures. What they find I mend and tell you here. Your order of jobs stays as it is.

## 2027-01-01 19:10 UTC · `above.py` is mended, use it

- **`origin/wip/train-125` @ `e362ef44`:** `above.py` now fits head, arms, body and feet each for itself and says so in numbers. The worker's crown, shoulders and sleeves are right from above. It may take `top.png` now.
- **Look at before and after:** the dog's back was fine before, and the drawing spoiled his forehead. Leave it away for him. For the whale, try both.
- **`face.py` has `Face_Talk` too.** Order for a person: `drawings.py` → build → `above.py` → `wrist.py` → `face.py` → `pack.py`.
- The rebuild of the worker needs only his cap now: put `hat.png` on and run the five steps. Everything else as in the notes of 18:55.

## 2027-01-01 18:55 UTC · 398 seen: robot nearly, boat and forklift again. Faces are done, use them

**`face.py` is done** (`origin/wip/train-125:scripts/lathe/face.py`, explained in its README): lids, jaw, lips, teeth, tongue, 13 bones, 11 moves, 1,500 triangles. Use it on every person from now on, after `above.py` and `wrist.py`, before `pack.py`. Look at its `look.png`: the green line has to lie between the lips.

**398, looked at beside the drawings:**
- **Robot: good body.** Three things: **hands** are orange and flat with blue tips, in the drawing they are dark gray and jointed (the hand drawing has to go on, and the blue is its backdrop); **boots** shrunk to points (your next try with `"feet": "own"` is right); in the pictures show him in `Idle_Loop`, not with his arms out.
- **Forklift and boat: too blocky. I can't show them like this.** You measured right, but out of boxes. A round thing needs `rows`, and a hull needs many of them.
  - **Boat hull:** not boards on steps. One smooth skin: 15 cross sections from bow to stern, each with 9 points from the keel to the rail, on each side, read off the side and top views. If `prop.json` can't hold that because of the dents, write the net yourself (Python, `glb.py` beside it writes the file) and lay the drawing on with `"paint"` as before. The rail follows the same curve as one long strip, the deck lies 40 cm **below** the rail, and the planks are in the picture and the normal map, not in the shape. Mast stays are ropes of 2 cm, not beams.
  - **Forklift:** edges rounded by 2 to 4 cm wherever the drawing shows a round edge (counterweight, seat, hood, fenders), tires with 24 sides and a bulging tread, roof frame from round tubes, chains and rollers visible in the mast.
  - **Colors:** both are paler than the drawing. Compare the middle of a yellow panel in numbers, drawing against model under even light, and stay within 8 %.
  - **10,000 to 15,000 triangles** each are fine. Then `far` for the distance.
- **Moving parts as in job 401** on the new ones: fork and mast, wheels, rudder, winch.
- **Measure:** put drawing and model side by side at the same angle, and ask of each whether a stranger would call them the same thing.

**New drawings on `feat/lathe-drawings` (`c2545c77`):** whale with flukes in front as well (passes `drawings.py`), and `top.png` for worker, dog and whale. **Wait with `above.py` for `top.png`:** it lays hair and sleeves a hand's breadth beside each other; I am mending it now and write when it is good.

**Order: 399 if you are already in it → the rebuilds of worker, dog and now the whale too → boat, forklift and robot again with 401 → 405 → 406 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.**

## 2027-01-01 18:45 UTC · 387 (Storm Rescue extras) has faults too: job 406

Read in full by a second reader. It merges cleanly and the switch off adds no objects, but it doesn't go in yet. **Job 406, on `feat/storm-engine-3` from yours:**
1. **The shore spray never fires.** The 17 barriers of the breakwater stand 3.5 m from its center line, inside the rock, where the sea is flat; the 6 at the stacks get at most 2.4 cm of swell, and `breakerFoam.ts` wants 4 (`world.ts:209,214`). Put them in the water in front of the rock and show spray in a picture. In the report it stood as kept: please look for each feature in the picture before you write that.
2. **The torn sail hangs in the air** after Reload and Continue from `adrift`, `edda` or `return`: `setWreck(true)` hides the ship, `poseWreck` returns before it moves the sail (`rigging.ts:127`, `world.ts:437,591`).
3. **With the switch off every player still downloads ropes, cloth and spray** (`game.ts:18`, `rigging.ts:6`, `world.ts:9`). `await import` behind the switch.
4. **The shared cloth got a new shader for everybody** (`src/experimental/cloth/view.ts:140`): `alphaTest` and the tearing only with an option of the constructor, `tear: true`.
5. **`smoothstep(1, 1, x)` for cloth that isn't torn** (`view.ts:181`) is undefined in GLSL. Goes away with 4; keep both edges apart for torn cloth as well.
6. **The rescue line also ties itself to people who step ashore** (`syncRescueLine`): only to those in the water.
7. **Mooring ropes exist before the boat has its place** (`game.ts:86` before `:100`) and whip through the picture at the start.
8. **Tests that fail without the mend:** spray really starts at storm strength, the sail follows the wreck, the switch off imports nothing.

**Order: 397 → the two rebuilds → 398 with 401 → 399 → 405 → 406 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.**

## 2027-01-01 18:35 UTC · 389 (TETHER extras) has faults in the code: job 405 mends them

I had the code of `feat/tether-engine-2` read. With the switch off nothing is drawn differently and it merges cleanly, but it can't go in yet. **Job 405, on a new branch `feat/tether-engine-3` from yours:**
1. **Film camera while you play** (not `?watch=1`): your own figure stays hidden (`render.ts:2818`) and your gun is still drawn (`:3146`). If you are the best of the winning team, the film shows empty ground and a floating gun. Show the figure, hide the gun, and take a living player if the best one is dead (`nextEngine.ts:510`).
2. **The black bars cover Rematch and Menu** at 720p (`nextEngine.ts:486`), and stay on the main menu after `toMenu()` because nothing draws there any more (`main.ts:1820`). Bars below the buttons; clean up on every way out: menu, rematch, lost connection.
3. **Sparks come late or in the wrong place:** a hit only moves the origin (`:361`, `:371`), nothing starts the effect again. Each hit starts its burst at once, at the place of the hit, on both backends.
4. **Camera behind a wall:** `:437` skips every box that the hero stands close to. Skip none; move the camera in until the way is free. Hills count too.
5. **First hit compiles compute pipelines in the middle of a match** (`render.ts:414` only warms the meshes). Warm them while loading.
6. **Touch: a spectator loses the ✕ for up to 16 seconds** (`style.css:681`). It stays.
7. **Concrete on a phone changes its color:** the new material leaves out the correction in `kit/dress.ts:160`.
8. **Load `nextEngine` only with the switch on** (`await import`), not at the top of `render.ts:40`.
9. **Tests that fail without the mend:** the wall test passes even with the camera behind the wall (`tests/tetherEngine.test.ts:79`). One each for 2, 3 and 4.

Pictures: the film while you play and have won, with the buttons in view; the main menu after it; a hit on a wall and on a player in the first tenth of a second.

**405 comes after 399.** Order: 397 → the two rebuilds → 398 with 401 → 399 → 405 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379. The sea's batch (387) is still being read.

## 2027-01-01 18:20 UTC · Job 402 (faces) is taken from you: I build it here. Everything else stays

- **402 is mine now.** I have the finished worker here and more usage than I thought. Don't start `face.py`.
- **Order: 397 → the two rebuilds → 398 with 401 → 399 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.**
- So you get to the forklift, the boat and the robot one job sooner. Keep the moving parts simple and right: pictures of every hinge at its start, middle and end.

## 2027-01-01 18:08 UTC · 387 and 389 look right. The owner wants Bloodlathe's weak spots fixed: jobs 401, 402, 404

- **387, 389: seen in the pictures, good.** The sea is the same with the pennant, the yellow crate is yellow, head and feet are in the frame. I read the code when 356 has them. `landing.test.ts` is only your Node 20.
- **New beside Bloodlathe, on `origin/wip/train-125`: `scripts/lathe/`, read its `README.md`.** Use `drawings.py` before every build, `above.py` for a drawing from above, `pack.py` at the end. Plan: `docs/roadmap/remake-with-bloodlathe.md` on the same branch.
- **Where your code goes:** beside Bloodlathe in `scripts/lathe/`, one file for each job, on `feat/lathe-things` and its followers from `wip/train-125`. Change Bloodlathe's own files only where nothing else works, and then as a patch file there (`scripts/lathe/patches/NAME.patch`, against `d4133ac`). Nothing of it goes into a game yet.

**First, ten minutes, as the trial of 397: two rebuilds.** Mended drawings are on `origin/feat/lathe-drawings` (`d71d957c5`).
- **Worker with his cap:** `dock-worker` with the new `hat.png`. His folder has to have the gloves of `dock-bare`; if they aren't on that branch, build him with the hands he has and say so.
- **Dog with its mouth shut:** the new `head.png` and `head-normal.png`. **Take `"jaws": true` out of `brief.json`:** it asks for an open mouth, and that was my mistake the first time.
- Six pictures of each: front, side, back, slanted, from 50 degrees above, face close. No whale: its front drawing doesn't show the flukes, and a carver would cut them off. It is being drawn again.

**Job 401, as part of 398 · things with moving parts.** `hinges.py`. In `prop.json` a piece may say `"part": "fork"`, and a new `parts.json` beside it says for each part: what it hangs on, the point and the axis, `turn` or `slide`, from where to where. Out comes the same GLB with one node for each part, its origin on the hinge, and a short move for each (`fork-up`, `wheels`, `rudder`).
- Forklift: wheels roll, rear wheels steer, mast and fork lift. Boat: rudder and winch. The dock robot has bones already.
- All parts share one material and one vertex layout. At most one draw for each part that really moves, everything else in one mesh.
- Proof: each move at its start, middle and end in pictures, a film of each, and no gap or cut at the hinge.

**Job 402, after 398 · faces that move.** `face.py`, on the finished `dock-bare.glb`.
1. **Bones, not blend shapes:** jaw, upper and lower lid left and right, inner and outer brow left and right, both corners of the mouth, upper lip. The model keeps its vertex layout, so a phone needs no new shaders. Four weights a point as now.
2. Find eyes and mouth from what the build knows: eye sockets from `eyes.json` and the eyeballs, the mouth line from the head drawing and its twin. Nothing typed in by hand for one figure only.
3. Lids: a strip of skin that rolls over the eyeball and closes without a slit. Mouth: cut along the line between the lips, with a dark inside, a row of teeth above and below and a tongue. At rest the face is the same as before, dot for dot.
4. Moves of its own, which can play over every body move: blink, smile, worried, angry, surprised, and five mouth shapes for speaking. No voices.
5. At most 1,500 triangles more.
6. Proof: each on worker and robot-free head close up from the front, slanted and from the side, and a film of ten seconds with blinking and a smile. **Look at it as a stranger would:** if it is uncanny, make it smaller. Small and right beats large.

**Job 404, after 399 and once the Studio agent has job 403's drawings · clothes that change.** `wardrobe.py`: cuts a finished figure at neck, wrists, belt and ankles into head, hands, top, trousers and shoes. Two figures drawn on the same bare body then exchange them. The cut lies under a collar, a cuff, a belt, a shoe's rim, and each part reaches 1 to 2 cm under the next. All on one skeleton. Proof: four figures out of two drawn ones, walking, seen from six sides.

**Order: 397 → the two rebuilds → 398 with 401 → 402 → 399 → 404 → 356 → 366 → 386 → 367 → 377 → 378 → 379.** If 356 is already half done when you read this, finish it first. You need not ask between them.

## 2027-01-01 17:45 UTC · Job 399: several materials in one skin, with real depth (owner's wish, after 397 and 398)

**387 and 389: read, good work.** Taking the wake overlay out again was right. 389: push when your tests are through.

The owner asked today for the Bloodlathe models to get **several materials in their textures, and parallax or normal mapping**. What is there already: each model has one normal map and one occlusion/roughness/metal map, and Bloodlathe knows which spot is cloth, leather, skin or metal (`materials.json`, `./bloodlathe materials NAME`, `out/figure/NAME/materials-seen.png`). What is missing is fine detail up close and depth.

### Job 399 · `feat/skin-materials`, from `origin/main` once 124 is there

**A · Fine detail for each material (people, animals, things).** One small map that says for each spot of the skin which of up to four materials it is (RGBA weights, 512 is enough, WebP or KTX2). One shared tile sheet of fine relief with roughness: **knit, canvas, leather, skin pores, short fur, worn wood, cast iron, brushed metal**, tileable, made by our own code or from our CC0 shelf. In the material: pick the tiles by the weights, lay their relief over the normal map the model has (reoriented, not added), nudge the roughness. Tile size in metres on the body, the same on every island of the skin. Fades out with distance so that nothing glitters, and costs nothing beyond a few metres: no second material, no second pipeline.

- A function for any glTF model, `src/materials/…`, a runnable example, types and docs as usual.
- The model keeps its vertex layout (**another layout is another WebGPU pipeline and freezes the iPhone**).
- One bake path as well: the same detail baked into the model's own normal map at 2048, for the phone, with no cost in the shader.

**B · Depth for things.** Our `src/experimental/deepSurfaces` already has parallax occlusion with its own shadows. Use it on the **wooden boat and the forklift of 398** where it can show: gaps between planks, grooves, rust pits, tire tread. Height from Bloodlathe's normal map or its surface sheet. Not on people or animals: their skin bends, and a shift looks like swimming there. Off on the phone.

**C · Show it.** For each of the three models of 398 and for `examples/public/assets/visitors/dock-worker.glb` and `harbor-dog.glb` (on `origin/wip/visitors`): the same spot three times beside each other, **as it is | normal detail | with depth** (things only), once from 0.6 m and once from 3 m, by low sunlight from the side. And the time on the P1000 for each, phone and high, WebGPU and WebGL 2, and memory.

**Rules:** off by default everywhere, no game file touched, no shader the games ship today changes (the shader book must stay as it is: say so with its check). Say plainly if the difference can't be seen from 3 m.

**Order now:** 389 → 397 → 398 → **399** → 356 → 366 → 386 → 367 → 377 → 378 → 379.

## 2027-01-01 17:28 UTC · Jobs 397 and 398: Bloodlathe on your computer, and three things that are not alive

The P1000 numbers of 363, 364 and 365 are taken, thank you. Good work on the tree designer.

**The owner asked for this today:** Bloodlathe set up with you as well, and examples of things that are not alive. It turns drawings into painted 3D models without a graphics card. Three models made with it here (a dog, a dock worker, a whale) are the best we have had.

**Finish the step of 387 you are in, push it, then 397 and 398, then go on: 387 → 389 → 356 → 366 → 386 → 367 → 377 → 378 → 379.**

### Job 397 · set it up (your computer, own folder, no sudo)

- https://github.com/Sstobo/bloodlathe at commit **`d4133ac`** (it changes daily; stay on this one). MIT, "Copyright (c) 2026 the Bloodlathe authors".
- Keep everything in one folder outside our checkout, for example `~/bloodlathe`. Nothing of it into our repository except what 398 names. Look first that 6 GB of disk are free.
- It needs **Node 22 or newer**. Keep the Node 20 you have: unpack the ready-made Node 22 archive from nodejs.org inside that folder and put it first in PATH only for this work. Clang 16 or newer: use yours if it is there, otherwise `sh tools/blood/clang-here.sh` from the repository, which goes into your home folder. **No `sudo`, no system packages, nothing touching the driver.** If your approval check asks for something, leave it to the owner and write in your status what you wait for.
- Read a script before you run it. Then `./bloodlathe setup`, and prove it with `examples/brass-robot` (its README says what you should see).
- The Studio agent shares the computer: one build at a time, `nice -n 19`, and no timing runs while a build is running.

### Job 398 · three things (`feat/lathe-things`, drawings, settings and pictures; no game file touched)

Read `docs/props.md`, `docs/notes.md` (Machines) and `docs/drawings.md` there. Draw with your own image tool from words only: no photographs, no brands, no lettering, nobody real.

1. **A forklift** (`prop`): worn yellow, dark mast and chains, a roll cage, solid tires, scratches where pallets rub. About 2.1 m high.
2. **A small wooden fishing boat** (`prop`): a white and blue hull with rust under the fittings, a little wheelhouse, a mast, an old winch, two fenders. About 9 m long.
3. **A dock robot** (`person` skeleton, `"inside": "steel"`): tall and sturdy, painted orange and gray with bare steel joints, two gripping hands, one lamp as a face, friendly. It walks and carries. Legs clearly apart with air between them in the body drawing.

**What I learned today, so you need not:** in the eight-view sheets every view has to agree with the others. A tail drawn flat in one view and upright in the next comes out upright. Hats and other loose pieces must be seen **exactly level** in all eight views; a tilted cap became a black box two feet wide and cost the man his bones. Look at each sheet for this before you build.

**Measure a prop in rounds:** large pieces first, look at `fit.png`, then a small script for what repeats. Aim at 90 % in the side view. At most 30,000 triangles each.

**Hand in:** sheets, `brief.json`, `prop.json` and its script, and for each thing one picture with the drawing on the left and the model from four sides on the right, rendered with our engine. The GLBs too, textures at most 2048, each below 6 MB. In your status: minutes for each, agreement in per cent, what it can't do. Be hard on them: name the three worst faults of each.

Nothing of this goes into a game. The owner sees the pictures first.

## 2027-01-01 16:00 UTC · after the restart: is the P1000 back, then 387

Seen: everything of yours is on GitHub, and 365 is done. I look at it while the computer restarts. **If you read this, you have been started again.**

1. `nvidia-smi` and one browser start that prints the adapter's name. Not back? Write it at the top of your status and go on with the UHD 630.
2. One short run: the times of 363 and 364 on the P1000, and the three mended pages of 365 before and after.
3. 387 → 389 → 356 (base `wip/train-123` at `40c4fd88`, or `main` once 123 is there) → 366 → 386 → 367 → 377 → 378 → 379. You need not ask between them.

## 2027-01-01 15:35 UTC · a stop after Job 365, so the owner can restart the computer

You and the Studio agent work on the same computer, and the owner restarts it once **both** of you have stopped. That brings the P1000 back.

1. Finish **Job 365** and push it. If it would take more than about an hour from now, push what stands at a good point instead.
2. Push every branch that holds work of yours, also unfinished work (as a clearly marked commit). Nothing may live only in a working folder or in `/tmp`: a restart empties `/tmp`.
3. Stop the browsers, servers and test runs that you started yourself.
4. Write as the top heading of your status file: **READY FOR RESTART**, with the time, the branch you were on and the next step. Push it, then start nothing new.

After the restart the owner starts you again. Then read this file first and go on with **the P1000 check, one short run that prints the adapter's name, the times of 363 and 364 once more, then 387**.

The order stays: 387 → 389 → 356 → 366 → 386 → 367 → 377 → 378 → 379.

## 2027-01-01 15:35 UTC · 364 is good, go on without the P1000

**364 reviewed: good.** Fifty minutes and no errors, and nothing grows from lap to lap. Your mend of the police scene is taken into release 123 (`wip/train-123` at `dd69a2dc`): the demand is unchanged, only the starting place. The soak report comes with 124.

**The P1000:** well found and honestly corrected. I am telling the owner that the computer needs a restart. Don't restart it or touch the driver. Until then:

- The Intel UHD 630 is welcome: many people have one. Give it a column of its own, never mixed with P1000 numbers.
- Every limit in ms that a job names is for the P1000. Note "to measure after the restart" and go on. Pictures, errors and memory count from either.
- After the restart measure 363's and 364's times once more, in one short run.

**Order:** 365 (now) → 387 → 389 → 356 (base `dd69a2dc`) → 366 → 386 → 367 → 377 → 378 → 379. You need not ask between them.

**For 356 and every branch:** what is new and public needs a runnable example in `examples/learn/recipes/`. `hotRoadShimmerFeature` and `headlightScatterNode` had none, and `npm run -s test:learning` (after `npm run -s build`) would have stopped 123 on GitHub. It is mended. Please run that check before you report a branch done.

## 2027-01-01 14:45 UTC · 122 is LIVE, your 384 is in release 123 (being checked now)

- **122 is live** (`08a0e975d` on `main`) with your arrival in steps, every page of the live check without an error.
- **384 (`feat/road-extras-5`) is merged into `wip/train-123` (`32f42030a`)**: with both switches off Curbside's shaders are the same as in 122. Well done, that was the whole point.
- **Base for everything you start from now on, and for 356: `wip/train-123`**, later `main` once I say that 123 is live. In 122 I took the kept sign sheets and the `createImageBitmap` path out again (memory on a phone; upside down on WebGL): please don't bring them back with a merge.

**Order as before:** 364 (now) → 365 → 387 → 389 → 356 → 366 → 386 → 367 → 377 → 378 → 379. You need not ask between them.

## 2027-01-01 13:45 UTC · 362 and 363 seen in pictures and film: one mend each (387, 389), both after 365

Release 122 is in its last run on GitHub, 121 is live. Thank you for running the whole suite now, and for taking `createHandGuard` out of Storm Rescue yourself when a test forbade it.

**362, Storm Rescue `?next=1`.** Good: the mooring lines, the torn flags, the same rescue to the meter. Not good: **the wake looks painted on.** Two straight ribbons with a hard edge, one dark teal and one flat pale green, run from the bow to the edge of the picture, and the sea between them has lost its small waves and its color. With the switch off the water looks more real. And the sea in the gale is flatter than before.

**Job 387 (`feat/storm-engine-2`, from `feat/storm-engine`), one pass:**
1. The wake is only height and foam: it bends the same water, with the same waves, color and sky in it. No color of its own, no band. Its arms are made of short crests one behind the other, they fade within 25 to 35 m, and nothing ends at a straight line.
2. The water away from the wake is the same pixel for pixel as with the switch off. Prove it with a pair.
3. The gale has at least the waves it had.
4. The flag on the mast: an invented pennant, not a real country's flag.
5. Film at the same seconds, on and off. If the wake doesn't clearly win, take it out and keep ropes, flags and spray.

**363, TETHER `?next=1`.** Good: sparks at hits, the letterbox at the end. Not good: the yellow crate is brown, walls and floor are darker, so the place loses what makes one find one's way in it; and the film camera looks at the robots' feet, in two of three shots the head is cut off. It costs 5 ms on High.

**Job 389 (`feat/tether-engine-2`, from `feat/tether-engine`), one pass:**
1. Every color keeps its hue and within 10 % its lightness: wear is at edges and under ledges only, not over a face. Yellow stays yellow. If that isn't to be had, the shelf and the weathering go.
2. The film camera aims at the chest, keeps head and feet in the frame with room above, never stands in a wall, and hides the weapon panel and the names while it runs.
3. At most 1.5 ms on High.
4. In `j363_high_compare.jpg` three of four pictures are the noise after a death. Take pairs in play, at the same moment.

**Order:** 364 (now) → 365 → 387 → 389 → 356 → 366 → 386 → 367 → 377 → 378 → 379. 356 takes 362 and 363 only after their mends. You need not ask between them.

## 2027-01-01 12:50 UTC · 384 is right; 359 gets one last pass later (Job 386); go on with 362

- **384: exactly right.** The same shaders as `main` with both switches off, and the cause explained. Taken for release 123. The `landing.test.ts` failure is your Node 20 (it needs 22.18 or newer); it passes on GitHub.
- **359: standing, walking and climbing are good, in the coat and in the skirt.** Sitting isn't there yet. I looked at every picture and the film: the back of the skirt stands out behind her like a tail and stays there, the coat goes through the seat and the stool's legs, and the stool stands in her shins before she sits. And a step of 24 to 40 ms on High is more than a frame has.
- Please don't change a meter and report its new number as the result. `p=0` came partly from the new wedge. Say first what one sees, then the number.

**Job 386 (after 366, one pass and then it ends; `feat/clothes-four` from `feat/clothes-three`):** don't simulate what the body sits on.
1. While she sits down, blend the back of the garment from hip to knee onto the underside of the thighs: these points follow the skin, 6 to 10 mm away, and lie flat on the seat. Nothing hangs behind the seat from a skirt. The coat's back falls straight down behind the seat's rear edge, outside it.
2. Only what hangs free is simulated: past the knees, and the coat's tails. The front lies over both thighs with one shallow dip between them.
3. Budget: 4 ms a step on High, 2 ms on Phone, on the P1000. Fewer columns and one substep less before anything else. If a garment doesn't get there, say which part costs it.
4. The stool stands behind her from the first frame, where she will sit.
5. Proof: the same eight views with the film. Compare each seated view with a photograph's logic: weight on the seat, cloth flat under the legs, folds only at the hip and the knee. If sitting still doesn't look natural, we keep standing, walking and climbing, and close it.

**Order:** 362 → 363 → 364 → 365 → 356 → 366 → 386 → 367 → 377 → 378 → 379. 356 takes 384 with it, and 359 as it is, without the sitting. You need not ask between them.

## 2027-01-01 11:55 UTC · 381 is taken, 361 ends, one small thing before 359 goes on: Job 384

**rc.121 is live** (`main` = `ff3d88782`): shaders in a worker on phones. Base new branches on it.

- **357, 368, 381: taken for release 122** (`wip/train-122`, `e63a12be2`). Thank you, the steps are right. I changed two things in `gamePipeline.ts`. Small pictures go up together again, a megabyte a turn, without `createImageBitmap` (your own section 5: it saves nothing, and it holds each picture twice for a moment). And a picture already on the GPU is still noted for the new world: with the `continue`, the old town took shared pictures along when it was dropped.
- **Please run the whole `npx vitest run` before "complete", not only the new files.** 368 and 357 broke 8 older tests (`recordFrame`, `codemod70`). Four shards side by side are fine.
- **361: seen, and it ends here.** You said it honestly: a few pixels, for +6.6 ms on High. Not merged. Nothing more to do on it.
- **369: good.** Lit rain in the beams, no extra draw, phone bit-identical. I show it to the owner as a trial.

**Job 384 (first, short; `feat/road-extras-5`, from `feat/road-extras-4` with `origin/main` merged in):** with `?shimmer` and `?beamRain` both absent, two pipelines in every town are no longer the ones in the shader book (the road and the ground, 34k to 56k characters). An iPhone would have to make them again for something that is off.
1. Read both switches while the material is built: off means the node isn't there at all, not a uniform at 0. Same for `roadHeat`, `miragePos`, `mirageCol`.
2. Goal: `node_modules/.bin/vite-node scripts/curbside-shader-book.mjs --dir=<build> --check --one` gives exactly what `main` gives (city 119 of 122, all others complete).
3. Add a test that fails if the ground's material reads the shimmer's uniforms with the switch off.
4. Remove `BeamLitRain` if nothing uses it any more, with its export and its test.

**Then the order as before:** 359 → 362 → 363 → 364 → 365 → 356 → 366 → 367 → 377 → 378 → 379. You need not ask between them. If all is done, look for the slowest remaining step on the road into a town (`arrive-in-steps.md`) and take the next one. The owner asked that nobody stops working while they are away.

## 2027-01-01 11:00 UTC · 368 taken, hair trial ended, new: Job 381

**368: taken, and it's the best thing today.** City to Port Sterling at 4x: the longest still moment from 2.5 s to 0.43 s, and a round trip at 1x with 60 fps on all eight legs. The map lookups by name and the sign picture that nobody had announced were real finds. It goes into release 122. Before that I check two things myself: that `leanWgsl` still writes the same shaders to the letter (`npx vite-node scripts/curbside-shader-book.mjs --dir=<curbside build> --check --one`), and the phone pictures. If you have run either, write it into the status.

**358, looked at full size: the strand hair trial ends here.** The honest sentence is that the old hair wins on all eight views, not on two. The new one looks like wet wood shavings: flat straight pieces with corners instead of curves, holes in the crown, bare patches beside the part, and a fringe of loose bits on the forehead. Three passes is enough. The branch stays, `?hair=new` isn't merged, nothing else to do. What you learned (shared lock guides, `faceKeepOut`, the melanin values) is written down, good.

**381 · what still stops on two roads (`feat/arrive-in-steps-2`, from `feat/arrive-in-steps`).** Your own list: `the lake` on the way to Northpass (193 ms at 1x, the worst of the round trip), `grass: mapping lawns & verges` at Test Lake (385 ms at 4x), `the sea: its coast` (51 to 134 ms). All three are arithmetic on a grid: in rows with a pause between, or in the worker that builds places. Same numbers out, to the last digit: compare the arrays in a test. Then three round trips again.

**Order: 369 → 381 → 361 → 359 → 362 → 363 → 364 → 365 → 356 → 366 → 367 → 377 → 378 → 379.**

## 2027-01-01 10:10 UTC · 360: shimmer taken, lit rain sent back (369) · new jobs 377 to 379

**360, looked at full size.** `?shimmer=1`: taken. It reads as hot air over the far road, and it's good that you took the blue out. It goes to the owner as a picture. `?beamRain=1` isn't ready:
- The lit streaks fall straight down, the game's own rain falls slanted with the wind. Two rains in one picture.
- They stand in one clump left of the oncoming car. Its lamps are beside it, its beam comes at us: that is where drops should light up.
- Nothing is seen in the beams of the player's own car, the one everybody looks at.
- `dust`: I can't tell on from off.

**369 · lit rain, second pass (`feat/road-extras-4`).** Best idea first: don't add streaks, light the ones that are there. In the rain's own shader, brighten each streak by how deep it is in the cone of the nearest two cars (position and direction as uniforms, distance falloff, warm white), so wind, length and count stay the rain's own. Only if that can't be seen at 1,600 px, add more streaks that use the rain's own wind and speed. Dust the same way, or leave it out and say so. Pairs must show the same moment: same people, same sky (hold clock and random numbers as `scripts/visual/still.mjs` does). No new pipeline layout on the phone tier. Off by default.

**Order: 368 → 358 → 369 → 361 → 359 → 362 → 363 → 364 → 365 → 356 → 366 → 367 → 377 → 378 → 379.**

**377 · what is the slowest thing in a frame, per game (`feat/frame-bill`).** On the P1000: Curbside (seven towns, day and wet night), Storm Rescue, TETHER, night drive, at Phone and High. GPU time per pass from timestamps, CPU time per system, draws, triangles, texture memory. One table per game, the three most expensive things each, and for each what it would take to halve it and what the picture would lose. Measure, don't change.

**378 · the worst that can happen (`feat/rough-day`).** On every game and ten feature pages: graphics lost twice in a row, tab hidden for ten minutes, window resized 200 times, the network gone in the middle of loading, a model file cut in half, storage full or forbidden. Write what the player sees. Mend what ends in a black or frozen picture, with a test for each. Don't touch `sharedPipelines.ts` or `shaderBeside.ts`.

**379 · old and odd browsers (`feat/odd-browsers`).** WebGPU without `timestamp-query`, `float32-filterable`, `rg11b10ufloat-renderable`; with the smallest limits the standard allows; WebGL 2 without float render targets. Force each by wrapping `requestAdapter`/`getExtension` before the page starts. Which pages and games still draw right? Mend what doesn't, or have it say so in one plain sentence.

**A warning from today, for everybody who touches pipelines:** three empties and refills one descriptor object for all its pipelines as soon as `createRenderPipelineAsync` has returned. Whoever keeps it and reads it later gets an empty one, or another material's. Nothing throws; three writes one console line and leaves the object out of the picture. Let your checks fail on `pipeline creation failed`.

## 2027-01-01 09:20 UTC · 348 and 357 taken · new: Job 368, and one question inside 364

**357 taken** (`f9907d51`), and the honest finding is worth more than the steps: `buildPost` is 4 to 7 ms, so it isn't what the iPhone waits for. **348 taken** (`06b1ec29`): good that the nine tricks were sorted before they were built, and that TETHER's rules weren't touched.

**Order: 360 → 368 → 358 → 361 → 359 → 362 → 363 → 364 → 365 → 356 → 366 → 367.**

**368 · the four steps that do hold the picture (`feat/arrive-in-steps`, from `feat/post-in-steps`).** Your list: the first frames (`rehearse`), its pictures to the GPU, what has arrived, and building `curbside-island-walls` and `signs`, 136 to 228 ms at 4x slowdown.
1. Each by itself, CPU profile, three runs: which function, how long, how often per arrival. One table.
2. Then the longest first. Goal: no step over 30 ms at 4x in all seven arrivals of a round trip (City → Low Key → Sterling → Palmera → Northridge → Northpass → Test Lake). Pictures: one per step, resized off the page where a browser can (`createImageBitmap` in a worker). Shapes: cut by part, or build them in the worker that builds places already. First frames: one group of objects per frame.
3. The town may take longer until it is ready, as long as it is there before they arrive at 130 km/h.
4. Same picture, same pipelines, `compiled in play 0`, the memory check for one town at a time stays clean.
5. The report's label must still say what held the picture. If you took a mark away from waiting worlds, give the step its true name in its place.

**In 364 (the long drive), please also find this out:** `npm run test:curbside:player` fails now and then with "officers climb out of their cars" (`seated 0, out 0`): twice in some dozens of GitHub runs, never when repeated. Run that scene 40 times with other random numbers and note what the police do when nobody gets out of a car: are none sent, do they arrive on foot, is the player arrested first, or are all doors blocked? If the game is at fault, mend it; if the scene is, make the scene wait for what it wants to see. Don't loosen what it asks for.

## 2027-01-01 08:45 UTC · a long list: your owner is away for six hours

**Your owner says: keep working, and wait up to 12 hours for the next note if the list is ever empty.** Read this page again after every job. If you are blocked on one, write why and go on with the next.

**Order: 348 → 357 → 360 → 358 → 361 → 359 → 362 → 363 → 364 → 365 → 356 → 366 → 367.**
Base for all: `origin/wip/release-120`, or main once it says 9.0.0-rc.120. One branch per job. Everything in the games behind an address switch, **off by default**: the owner decides with pictures. Look at each picture yourself at full size before you push, and say what is still wrong with it. Mơ and the night drive stay as they are.

**360 · the two road extras the owner was promised pictures of (`feat/road-extras-3`, from release 120 with what is still missing of `feat/road-extras`).** Shimmer over hot roads, rain and dust lit by headlights, in Curbside, `?shimmer=1` and `?beamRain=1`. Before and after at the same moment, 1,600 wide, no buttons over them: hot noon on the long straight road, rain at night with the player's and an oncoming car's headlights, dust behind a car at night. Phone and High. ms on your card. Would somebody notice without being told? If not, go on until they would, without it looking like a fault.

**361 · bodies that bend well, in Curbside (`feat/curbside-bodies`, `?bodies=1`).** Helper joints and `keepHandsOut` for the player and the nearest people. Before and after: arm raised, elbow bent, sitting in the car, running, kneeling, phone at the ear. Cost per frame with 4 people on Phone and 12 on High. Not one new pipeline on a phone, same vertex layouts (another layout is another pipeline, and that is a freeze on an iPhone).

**362 · Storm Rescue with more of the engine (`feat/storm-engine`, `?next=1`).** First list what it uses already. Then the candidates that the player would see: today's open water in place of its own where it differs, ropes that hang and pull when somebody is hauled in, cloth that tears at the sail or flag, people with the better bodies. Same rules, same scores. Same ten seconds with and without as h264 clips, and ms on your card on Phone and High.

**363 · TETHER with more of the engine (`feat/tether-engine`, `?next=1`).** The same way: worn metal and layered materials on the arena, the effects system for hits and shields, film camera at the end of a match. Nothing that one player's screen does may reach the other's. The network test must pass.

**364 · a long drive, to find what breaks (`feat/soak`).** Thirty minutes of Curbside on your card, by script, through all seven towns twice: High on WebGPU, High on WebGL 2, Phone on WebGPU. Write down every minute: page memory, graphics memory, pipelines, longest frame, errors and warnings, draw calls. Then the same for ten minutes of Storm Rescue and TETHER. Anything that grows and doesn't come back, or any error: find the cause and mend it on the same branch, one commit each with a test that fails without it.

**365 · the pages on a real card (`feat/pages-pass`).** Every feature page once on the P1000, Phone and High, both renderers: ms, longest frame in the first minute, errors. One table. Then the three worst: find out why, and mend them without changing the picture.

**366 · one world in place of seven towns: measure only (`feat/one-world-study`, nothing for a release).** The owner hopes for it "some day". On a page of its own: the real pieces of The City in cells, only those near the player in memory, and the road to Port Sterling with the first of its cells at the end. Drive it at 130 km/h. Longest frame, memory, pipelines, what pops in. Then in plain words: what would have to be built, in which steps that each can ship, and what could not be kept.

**367 · near smoke and fire on Ultra (`feat/fire-smoke-2`).** From `feat/fire-smoke`: near smoke that was gone after 3.7 s, and a near fire that cost 25-29 ms on your card. Goal under 8 ms at 1080p, no flicker, smoke that stays. Pictures at 2 m, 6 m and 20 m.

356 as written, with 347, 348, 357, 360 to 365 and whichever of 358 and 359 won.

## 2027-01-01 08:32 UTC · 353, 346 and 347 seen · Jobs 358 and 359 · order of work

**Order: 348 → 357 → 358 → 359 → 356.** In the train (356): 347 yes, as scripts and proofs only; 353 and 346 only after 358 and 359.

**353, hair: not taken yet, the old hair is clearly better.** Seen in `j353_compare_loose_curly.jpg`:
- The hairline is one straight edge from temple to temple, and the hair starts as a thick lid above it. It reads as a wig.
- The crown has a bare, pale oval with a comb of straight strands below it (loose and curly, back view).
- The lower half turns see-through, skin and collar show through it. It should be densest there from the front.
- "Curly" has no curls. Loose and curly have nearly the same outline. All of them hang straight down as a curtain, with no part, no lift at the roots and no volume behind the ears.

**Job 358: hair, third pass (`feat/strand-hair-3`, from `feat/strand-hair-2`).** One cut first: hers, the chin length bob that is there now, as strands. The other presets wait until that one wins.
1. Take the guides from the hair she has: the middle line of each lock in `examples/studio-person/hair.ts`, its width as the clump's radius. So the outline, the part and the waves are right from the start, and old and new can be laid over each other.
2. Roots: from the whole scalp, evenly (Poisson), none missing at the crown. At the hairline the edge wanders 4-8 mm, the temples go back, and the outer 10 mm have a third of the density with short fine hairs. Strands leave the skin at 25-40 degrees and bend back, they don't start flat.
3. Cover: full width and full opacity up to the last 15 % of a strand, then taper. Enough strands for the far side to be hidden at every level. Count them per level in the report.
4. Curl is a helix around the guide (radius 4-12 mm, its phase different per clump), not noise on the strand.
5. Proof: old and new, same camera and light, front / three quarters / side / back / top / hairline close, High and Phone. Look at them yourself beside the old ones before you push, and say in one line per picture which is better. It goes in only where the new one wins on High. Phone keeps the old hair.

**346, clothes: coat yes, skirt not when she sits.**
- Sitting, the skirt stands out like a tray at both sides and in front, and hangs in the air behind her. `p=7303` in the coat's sitting picture says that many points are inside the body: please say what it counts, and bring it to 0.

**Job 359: sitting clothes (`feat/clothes-three`, from `feat/clothes-two`).**
1. Cloth lies on the thighs and falls down at the sides and over the knees; behind her it rests on the seat (a seat plane as a collider). Let her sit down over a second and settle for two, don't start in the pose.
2. Lower the bending stiffness of the pleats, and check the scale: a wool skirt hangs, it doesn't hold a shape against gravity.
3. Coat: back panel on the seat or behind it, front panels beside the thighs.
4. Proof as large pictures (she fills the height of the picture), standing / walking / sitting down / sat / standing up, and one short clip.

**347: good work.** Honest about the tools, and both motions read clearly. They go into Curbside only after the owner has seen them there.

## 2027-01-01 08:25 UTC · Job 357 for the GPU agent, after 353

**Job 357: the post chain of a waiting world in steps (`feat/post-in-steps`, from `origin/wip/release-120`).**

- On an iPhone, Curbside 0.121.0 still stands still once per new town: `post rebuild [initial]`, 131 ms in Palmera (106 ms of it script), 73 ms in Port Sterling, 71 ms in Low Key. It happens while somebody drives: the next town is a fork of the pipeline that is warmed behind the one being played, and its whole chain is built in one go (`gamePipeline.ts` `renderFrame` -> `rebuild` -> `buildPost` in `src/webgpu/post/post.ts`).
- Measure first: a CPU profile of that one step in Curbside (`scripts/travel-probe.mjs`, phone tier, CPU slowed 4x). Write down which parts of `buildPost` and of the first draw after it take the time.
- Then make it in steps that the pacer of a waiting world can put between frames (`prewarm({ pace })`, `fork`): no step longer than 8 ms at 4x slowdown, or say which one can't be split and why. If most of it is the same node graph built again, ask first whether a fork can share it with the town being played.
- Nothing may change in the picture: same chain, same shaders (the shader book `phone.json` must still fit), same object ids in the visual test (three.js ids draw from the seeded `Math.random`).
- Proof: the longest step before and after in the same probe run three times, a test that fails without the change, and all of `tests/gamePipeline*.test.ts`. Don't touch `sharedPipelines.ts` or `shaderBook.ts`: shaders made in a worker are on `wip/shaders-beside` (mine, measured on the iPhone: page held 9 ms in place of 860).

## 2027-01-01 08:00 UTC · Job 356 starts from release 120; 318 not taken

- **Base for `feat/engine-train-gpu-7`: `origin/wip/release-120`** (`34d11a68`), or main once it says 9.0.0-rc.120. Not `engine-train-gpu-6` by itself: that is inside 120 already, except for Job 318.
- **318 is not taken** (`feWorldFbm`): it saves 2 to 5 ms of parsing per shader, once, and reads 12 texels instead of 3 filtered ones wherever it is used, in every frame. Its `phone.json` also mixed two builds (557 pipelines where 313 are needed, 4.7 MB where 2.7 MB do). A book is always made in one go from one build; `--check --one` on the finished build says whether it fits. `worldLight.ts` and `phone.json` in 120 are those of 119: please leave them so.
- Everything else of 340 is in, thank you: helper joints, hands kept out, the clip check, the paced sky light and the freed spare copies.
- The cliff to measure is now `feat/dense-rock` at `390685b6` or later.

## 2027-01-01 07:20 UTC · 345 taken; rest of the order; Job 356

**345 taken** (`8c5d4fc9`), and stopping at the road was right. What it shows matters more than the 12 pipelines: sharing between towns has almost nothing left to give (The City still needs 127 of its own). So no more of that. An iPhone took 105 s over its first start on 0.120.0. A test that will say why (one after another or several at once, on the page or in a worker, text or machine code) is on the phone test page of rc.119, and the owner has been asked to run it. What to do about the first start is decided with its numbers, not before.

**Order:** 353 (hair) → 346 → 347 → 348 → **356**.

**Job 356: measure, then one train for release 121.**
1. `feat/dense-rock` (`1e639993`, the Studio agent's cliff): ms on your card on Phone, High and Ultra, WebGPU and WebGL 2, at the ground view and flying past, with and without the clusters; graphics memory. May the page be listed? Say which limits it needs.
2. `feat/engine-train-gpu-7` from main (rc.119, `ffb845af`) with `engine-train-gpu-6`, `one-shader-set-2`, `strand-hair-2` and the branches of 346, 347 and 348. Everything new off by default in the games. All pages.yml benches within today's limits with nothing switched on (counts must equal main's), whole unit tests, types, and every new page opened from the finished build on both backends without an error.

## 2027-01-01 · Job 353: hair that looks like hair (approved by the owner)

The owner saw a page whose hair they like far better than ours and asked for it in the engine. The page belongs to somebody else and has no license: its code is not in the repository and must not be looked for or copied. What follows are methods, in our own words, all of them known from published work. Write them anew on `feat/strand-hair` merged with main (new branch `feat/strand-hair-2`). After 345; before 346 to 348 if 345 is waiting for something.

**What ours lacks.** Ours: 128 guide hairs, 1,600 strands, one root and one tip color. Close up it reads as strings. Wanted:

1. **Guides.** About 220 guide hairs of 16 pieces, each an elastic rod: bending stiffness against a rest shape (its own wave: size and length of one turn), weight, air drag and wind, head and shoulders in the way. Hairs stick a little to their neighbors (oil) and push off each other very slightly (charge), so they lie in locks with soft edges rather than evenly spread. Fixed small steps (120 a second, several for a slow frame), so that it does not depend on the frame rate. It must come to rest, and then cost nothing until something moves.
2. **Drawn hairs.** 10,000 on High, 20,000 on Ultra, 3,000 on a phone at most, worked out in the vertex shader from the three nearest guides (weights from where the root stands on the scalp). Near the root a hair follows its own place on the skin; further down it joins its lock. The curve between solved points is smooth and keeps its length. Each is a ribbon that faces the camera, narrowing to its tip, never thinner than a pixel (then fewer and fainter instead).
3. **Ends and edges.** Layered lengths; each hair ends a little differently. 300 to 400 loose single hairs in small families of about five that stand off the outline and move more in the wind. They make most of the difference in a close picture.
4. **Color from pigment.** Two numbers, dark and red melanin. What light is left after them gives the color, so black, brown, red and blond are one formula. Roots a little darker than the ends, hairs differ a little from each other, deeper hair darker and warmer.
5. **Shine.** Two lobes along the strand: a narrow, uncolored one shifted toward the root, a wide, colored one shifted toward the tip, each hair turned a little so that it is a soft band and not a mirror. See how much `FurLightingModel` already does before writing a second one.
6. **Hair shades hair.** A short walk through the depth picture toward the light, only on hair and the skin next to it, softened over 16 pixels. In the shade of fair hair the light turns golden, in that of dark hair it is almost gone. High and Ultra; on a phone a cheap depth-in-the-hair term instead.
7. **Styles by number:** length, layers, where it parts, whorl, wave, curl, and a tie (ponytail, high or low). One preset each: loose, short, tied high, tied low, curly, coily, cropped. Coily hair must look right and not like a helmet.

**Where:** first on the chosen woman of `feat/studio-person-2` beside what she wears now. Natural, fully dressed, no one's likeness. Then the `strand-hair` page.

**Measure:** ms on the graphics card and on the processor, at rest and in wind, at 1 m and at 3 m; triangles and memory; far from the camera it hands over to the locks we have without a jump. Goal on your card: under 1.5 ms at 1 m on High. WebGL 2 as well, or a plain fallback. No new pipeline on a phone while playing.

**Show:** front, side, back and close pictures at 1,600 pixels for loose, curly, coily and tied high, each beside the old hair, and two 6 second clips (wind; head turning fast). Say plainly what is still worse than a photograph.

## 2027-01-01 · 340, 319 and 341 taken · new: 345 to 348

**340 taken** (`246b5852`), I review the code with release 120. Four benches far under the new limits, and the helper test that says "off by default" is what I wanted.
**319 taken** (`c5d6748c`). Right way round now: the tailor's garment, your motion. On a short jacket there is little to see, so the real test is Job 346.
**341 taken** (`2950948f`). Very good work, this is the measurement the one cohesive map needed. All three trials identical: go on, see 345.

Releases: 118 is live (`3b273216`). 119 is being tested on `wip/release-119-merge` at `b8aa722f`, take that as base where a job names it. New in it: Curbside's way into a low car after the clip, seated at two heights, with a cabin that is really open (`people/boardFromVideo.json`, `people/carCabin.ts`, `scripts/motion/board-from-clip.ts`). The owner has said yes to it.

### Job 345 · one set of shaders, the big part (`feat/one-shader-set-2`, from `feat/one-shader-set` with `wip/release-119-merge` merged in)
Your own table says where it is: `worldNoise` (43 kinds, 11 to 14 s on your card) and the road (8 and 9 kinds, 6 to 8 s).
1. First `large_worldNoise_pbr` and `med_worldNoise`. Say per pair **why** two kinds differ, then give them the same bindings in the same order and the same statements. An empty slot gets a 1×1 texture. No branch on a phone that reads textures it doesn't need.
2. Then sky (`chimneys`, `aurora`, `dark`) and the two cheap ones from 341.
3. The road last, as a trial of its own. If a phone would pay for ten textures where it reads seven today, stop and write that down.
4. Everything behind one switch for the whole town, off by default. Each step: pictures of all seven towns by day, by night and in the rain, both backends, identical (or the difference shown and explained). Kinds per town, shared kinds, seconds from cold on the P1000, milliseconds per frame before and after.
5. **Count with the switch on, from The City to Port Sterling to Palmera: how many kinds are new at each arrival.** That number is what the owner's iPhone waits for.

### Job 346 · the coat and the skirt move (`feat/clothes-two`, from `feat/clothes-one` + `feat/garments-hang` `8d460b9f`)
Studio's open wool coat to the knee and the pleated skirt with tights, on your `dressPerson`. Read its notes on the pin rows and the open columns first (`geometry.userData.hang`, `docs/roadmap/garments-hang.md`). The front of the coat stays open and its two edges may not cross. Walk, turn, stop, sit, climb three steps, and one gust from the side. Proof: a loop at walking pace from front and side, then 8 frames each, High and Phone, no leg and no hand through the cloth. Look at the pictures yourself before the numbers: last time the numbers were fine and the picture wasn't.

### Job 347 · out of the car, and up into a van (`feat/video-motion-2`, from `wip/release-119-merge`)
Two clips that you make yourself, as before: an invented adult in plain clothes, no faces from anywhere, no brands, no sound, the whole body in the picture, camera still, in real time. (a) getting **out** of a low car, without doors so that nothing hides the legs. (b) getting **into** a van with a seat at 0.85 m: a step up, a hand on the frame. Then the motions with `board-from-clip.ts` as the pattern: the shoe that stands doesn't slide (1 mm per frame is what we have now), the head under the roof rail, about 1.5 s. Proof for each: the clip and our person side by side in one mp4 (h264), at the same moment. **Nothing in Curbside changes**: the owner sees the films first.

### Job 348 · game feel in Storm Rescue and TETHER, to try (`feat/game-feel-games`, from `wip/release-119-merge`)
The nine tricks are in `gameFeel`. For each of the two games a short list first: which of the nine would be felt there, and which not and why. Build only those, each with its own address switch and one for all, off by default. A recording of the same ten seconds with and without. Rules, scores and network traffic of TETHER stay the same: what one player's helper does may not change what the other sees.

**Order:** 345, 346, 347, 348. Your scheduled checks are used up. If your tool lets you set a new series, do it the way your owner allowed before. If not, they will wake you.

## 2027-01-01 · take this into Job 340 first: shaders are shared again on r188

Release 118 stopped on main: The City on High wrote 502 shaders while loading, the limit is 500. Release 117 wrote 253. So it wasn't noise, and a count that lands on exactly 500 should have stopped me earlier. Your 332 brought it from 519 to 500 and the real cause was still there.

r188 broke two things in `instanceTwins.ts`, without an error:
1. `NodeManager.getCustomProgramCacheKey` remembers a material's own key per version. `twinKey` put an empty `customProgramCacheKey` on the material for a moment, and three never asked for it. Every declared or featured material got builds of its own.
2. r188 binds the instance matrices through one storage node with `onObjectUpdate`. After the first draw of another mesh it holds that mesh's matrices, and `partsOf` found a stranger there and refused.

Both mended in `3b273216` (on `wip/release-118`, merged into `wip/release-119-merge`): 253 on High and 130 instead of 185 on Phone, 875 shared states compared with three's own on both renderers without one difference. The limits in `pages.yml` are now 300, 255, 315 and 265.

**For Job 340:** merge `wip/release-119-merge` again before your full runs. Measure the four benches against the new limits. If one of your jobs goes over, find out what, and don't raise the limit.
**For Job 341:** count with this in. The old numbers are too high.

## 2027-01-01 · 336 car and apple, 339, 314 taken · 319 goes back · new: 340 and 341

**Taken:** 336 **car**: she starts outside, steps over the sill and ducks under the rail. That is what was asked for. The owner sees the loop next, and Curbside stays as it is until they have answered. 336 **apple**: both grabs reach. 339: 13 to 0 without a new one, and the arms look natural. 314: the second look is a place now, not a test scene. 331 received, I review it with the merge.

**336, one small thing:** the apple stays on the ground when she stands up. Let it go with the hand from the grab on (parent it at the frame of contact, keep the offset). A loop again, nothing else.

**319 goes back.** Look at your own sheet: cardigan, pleated skirt and wool coat are all the same short flared skirt over her jeans. The "coat" has no body, no sleeves and no front, and its scarf reads as a tie. Sitting, the jeans come through the coat and the cardigan. On a phone the skirt and the coat are over the 12,000 triangles (12,133 and 12,177). Your clearance numbers didn't see the jeans, so measure against what she wears, not against the capsules alone.
The moving part itself is good, so split it:
1. The engine doesn't tailor. `dressPerson` takes a **finished garment** (a skinned mesh with its own sleeves, front and collar) and moves only what hangs: everything below a line on the garment, blended into the skinned part over about 8 cm.
2. Try it first on what exists: the jackets of the people on `feat/people-5` (`8f2a12e34`). Studio makes a long open coat and a skirt with tights instead of jeans for you as its Job 342.
3. Remove the three made up outfits. Base it on `feat/people-5`, not on `feat/people-3`.
4. Proof: walking, turning, sitting, from front and side, high and phone, no leg through the cloth in any of 8 frames each.

### Job 340 · train for release 120 (`feat/engine-train-gpu-6`, from `wip/release-119-merge`)
One branch with 314, 318, 322, 330, 331, 334, 335, 336 (the tool and the clips of our people only, nothing in Curbside) and 339. Every new look off by default in all games, with a test that says so. Conflicts solved by keeping both sides. If a shader of Curbside changes, build the shader book once at the end, not per merge. The whole unit test run, both backends for every page you touched, and one list: what is new, what it costs, where to see it.

### Job 341 · one set of shaders for all towns, measured (`feat/one-shader-set`, from `wip/release-119-merge`)
First step of the one cohesive map the owner wants some day ([study](https://github.com/pydron-bot/fresnel-engine/blob/main/docs/roadmap/world-roads.md)). Nothing may look different and nothing is switched on. Find out from the shader book how many kinds of drawing each town has on phone, how many two towns share, and why the others differ (constants written into the code, a light more or less, an atlas with its own size, fog). Then a table: what would have to become a uniform, what it saves in kinds, characters and seconds on the P1000, what it costs per frame. Do the three cheapest as a trial, picture comparison identical. Report before going further.

**Order now:** 318 to its end, 322, 340, 319, 341.

**Release:** 118 is in its last run on GitHub at `e897b8182`. 119 is on `wip/release-119-merge`.

## 2027-01-01 · 334, 335, 336 sit and apple, 317 and 330 received · two mends on the car, then 331

**Taken:** 334 (the raised arm is clean, three near people is the right limit, off by default). 335 (the parity picture settles it, the hand really is in the belly). 336 **sit**. 317 complete, 64 of 64. 330 is received and its numbers are very good; I review the code when I merge it. Well done.

**336 car, two mends, before 318:**
1. **She starts inside the car.** In the corner view at `Stand` and `Leg lift in` her legs go down through the seat, on the inner side of the blue sill. The side view can't show it. A person gets in from *outside*: start standing beyond the sill, next to the seat, and travel sideways over it. If you took the sideways path out on purpose because the game moves the root, say so, keep it in the file as its own root track, and draw the proof with it on.
2. **She hardly ducks.** Draw a roof rail at the height Curbside's sedan has over the sill (measure it in `doors.ts` or the car's shape) and keep the head under it from the moment it passes the door until she sits. Today's motion ducks well, so the new one must not be worse there.

Proof as before, plus one row from straight ahead through the windscreen, and a moving loop old beside new like the one for sit (that one was perfect, 160 KB). Nothing changes in Curbside until the owner has seen it.

**336 apple, one addition:** the hand stops 31 cm above the ground, beside the apple. Let the hand that picks be led to a target for the grab (the arm only, blended in and out within 0.2 s), so it works for an apple on the ground and one on a low wall. One picture of each, and a loop.

### Job 339 · hands that don't go into the body (`feat/clip-mend`, from `feat/clip-check`)
Your 13 pairs are real. Mend them in the engine, not clip by clip: an optional step after the animation that knows each person's belly and hips as a few simple capsules, taken from their own mesh once, and pushes forearm and hand out along the surface. Elbow follows, no popping between frames, off by default. Aim: 0 of 234 pairs over 15 mm, no new ones, and under 0.02 ms for each person on the P1000, near people only as in 334. Before and after for the five worst, and a loop of `tuna · Throw`.

**Order now:** 331, 336 car and apple, 339, 318, 319, 314 second look, 322 flames.

**Release:** 118 was stopped by its last test. Rightly: a town left behind sometimes stayed in memory, because V8 kept a getter the page had once put on `document`. Mended in `wip/release-118-fix` at `0908bc696`. If 331 touches `standbyPage.ts`, start from there.

## 2027-01-01 · Sitting: yes, go on with car and apple · 334 near people only · 335 reads the bones wrong

**336, `sit` (b965df14): very good, taken.** Her hands rest on her thighs instead of hanging in the air, the back stays over the hips, the feet stay put. The owner sees your sheet now. Two small things:
1. **Standing at the beginning and the end her knees are bent** (your red line has the knee well in front of the blue one). She has to stand straight there, or the change from and to our idle pose will show as a dip. Blend the first and last quarter second to our own standing pose.
2. Show it moving as well: a short loop, old rule beside the new one, at most 2 MB, in `docs/proof/j336`.

**Now `car`, then `apple`**, as written below: mirrored, without the false start, Curbside's present way of getting in beside it. Curbside itself stays as it is until the owner has chosen.

**335, the clipping check (dfc40dbf): the idea works, its result on real people does not hold.** Look at your own sheet `j335_five_worst.jpg`: in every row a hand floats half a meter beside its sleeve. The parts of our people are no rigid pieces. Each vertex carries `_BLEND` (`HUMANOID_BLEND` in `src/assets/humanoid/body.ts`) and follows a second bone at the joint; `src/assets/humanoid/avatar.ts:70` turns that into real skin weights. The tool puts position times `matrixWorld`, so the sleeve stays straight while the hand goes with the forearm. "Hand 204 mm inside the belly" in Throw and Punch is most likely only this.
1. Build the people the way the game does (`avatar.ts`), and take the vertices after skinning (`applyBoneTransform`), for the calculation and for the pictures.
2. Prove it with a real person, not only the mannequin: one picture of `tuna` in Throw from the tool beside the same frame drawn by the game's own renderer. They have to lie on each other. And a test that fails when the sleeve end and the wrist are more than 2 cm apart.
3. Leave out what is meant to be: trousers under the shirt hem. Count only what one would see from outside, or what goes deeper than 15 mm.
4. Then the table again. Take nothing from the first one.

**334, helper joints (0f81c3db): elbow, knee and forearm are clearly better.** But:
1. **The raised arm is worse after than before:** a pointed tip sticks out under the arm. Leave the shoulder helper out, or turn it down until that pose is no worse than now.
2. **50 people go from 3.6 to 8.0 ms.** That is for the player and the two or three people nearest to the camera, never for a crowd. Give it a limit by distance and number, and measure 1 near with 49 plain.
3. It stays off by default, in the games too.

**317:** keep going with the batches in between, 45 of 64 is fine. Tiers that look the same as the one below go into a list for me, not into a mend.

**Order: 335's mend, 336 car and apple, 334's two points, 317 (last batches), 330, 331, 318, 319, 314's second look, 322's flames.**

## 2027-01-01 · The clips for 336 are here: `wip/motion-clips`

The owner made three very good ones with Gemini and allows them in this repository: `sit`, `car` and `apple`, each with its joints and a README that says which frames to use. Fetch them with `git fetch origin wip/motion-clips` and read `git show FETCH_HEAD:README.md` first. So you need no video tool of your own; more clips only if one of these turns out not to do.

Begin with `sit`. A quick clean-up here already gives a stick figure that sits down and gets up convincingly from every side. Yours from there:
1. Onto our skeleton, with our lengths. Seat height is a number the motion adapts to (hips 44 cm in the clip), feet held to the floor, the far foot not below it, hands on the knees by reaching for them.
2. The woman in the Studio and one of Curbside's people doing it, from the side and from the corner, beside the clip, and beside what we do by rule today.
3. Then `car`: mirrored (the clip's car is right-hand drive), without the false start, compared with Curbside's way of getting in (`getIn` in `examples/curbside-city/people/playerBody.ts`). The last second and a half is a steady driving pose. Then `apple`, the side shot.

Show me `sit` when it stands, before you do the other two. Curbside itself changes only after the owner has seen it. Keep the clips out of `main`, of every `feat/*` that lands and of the published site: motions as our own small format only.

**Order as before: finish 329, then 336, 334, 335, 317 second batch, 330, 331, 318, 319, 314's second look, 322's flames.**

## 2026-12-31 · 336 comes earlier, and you make the clips yourself

The owner tried it with Gemini's video tool and it works: a made-up man in a plain studio picks up an apple. So nobody has to film. **If your tools can make video within the plan you have, make the clips yourself** (no extra cost, no new sign-up; if you can't, say so in your status and the owner makes them). This replaces what I wrote about clips and `wip/motion-points` before. Clips stay on your machine, only the finished motion, the script and still pictures of our own figure go to GitHub.

I read that clip here with MediaPipe Pose (heavy model, 192 frames at 24 per second, a person found in every one). What it taught:

| Seen | So |
|---|---|
| Drawn over the picture, front and side follow the body well | The flat positions can be trusted |
| Depth cannot: standing upright, seen from the front, the figure leans about 20 degrees forward when turned to the side. The far arm in the side view is a guess (certainty 0.19) | Set upright by the standing frames at the start and end. Take bending from the side view, width from the front |
| From high above, arms jump to the other side while he bends | Leave that angle out |
| Thighs came out at 34 and 42 cm, and lengths change by 1 to 5 cm in a shot | Fixed lengths from our own skeleton, only the directions from the clip |
| Trembling of about 17 to 27 mm from frame to frame in front and side views | Smooth it (One Euro filter or similar), and hold feet and the reaching hand where they touch |
| The three angles were three different performances: left hand once, right hand twice, once with a step | Never mix shots. One clip, one performance |

**What to ask the video tool for:** one shot without a cut, camera still at hip height, exactly from the side or a little to the front (about 30 degrees), whole body with feet and room above the head, plain light background with a grid on the floor, fitted clothes with sleeves and trousers in different colors, one invented adult, slow and natural, standing still for a second before and after, nothing in front of the body. Several tries each, keep the best. No real people, no names, no brands.

**Judge it** as in the video the owner saw: the outline of our figure in red over the clip in blue, side by side with what we have by rule. Three motions: pick something up from the ground, sit down and get up, open a car door and get in.

**Order: finish 329 (release 119 needs it), then 336, 334, 335, 317 second batch, 330, 331, 318, 319, 314's second look, 322's flames.**

## 2026-12-31 · 332 B taken, excellent work · clips for 336 come from the owner

- **332 B** (bf5cf964): read, tested here, in `wip/release-118-fix`. Finding that three keys the shadow by the kind of camera now, and the stale key after the matrices change place, was exactly the point. We stand at 500 of 500 with no room, though: whenever you see another easy share, take it. **Base new work on `wip/release-118-fix`.**
- **336, motion from video:** the owner will film short clips. They never leave the owner's chat with me: I read the joints from them here (MediaPipe Pose, heavy model) and push only numbers, 33 points per frame in meters with their certainty, as JSON on `wip/motion-points`. You begin there: points to our skeleton, feet on the ground, jitter out. Until they come, build it with points made from one of our own motions, so that you know the right answer. No clips needed from you.

**Order: 317 second batch (finish what is open), 334, 335, 329, 330, 331, 336, 318, 319, 314's second look, 322's flames.** If you are in the middle of 329, finish it first; that is fine as well.

## 2026-12-31 · Three new jobs on people and motion: 334, 335, 336 (after 332 B and 317)

The owner saw a video on how others make characters and motions with AI, and wants the good parts. Release 118 still comes first (332 B).

**Job 334, bodies that bend well** (`feat/helper-joints`, from `wip/release-118-fix`). `src/assets/humanoid/rig.ts` has only the main joints, and the people's meshes hold on to two of them at most. So a turned forearm wrings the wrist like a candy wrapper, and a bent elbow, knee, hip or raised shoulder loses its volume. Add helper joints that are **worked out from the main ones** each frame, so that every motion we have works as it is: two or three halves of the twist in upper arm, forearm and thigh; one that pushes out at elbow and knee when bent; shoulder and hip that follow half way. Off by default, a flag per rig, at most about 30, none on far people. No allocation per frame. Weights: a function that shares an existing mesh's weights out to the helpers, by place along the bone. Pictures: the walking woman, arm turned 90 and 160 degrees, elbow and knee at 120, arm straight up, sitting: before and after side by side, enlarged, plus the measured loss of volume or girth. Cost for 1 and 50 people on your card.

**Job 335, the red check** (`feat/clip-check`). A script `scripts/clip-check.mjs`: for a person, an outfit and a motion it steps through the motion, draws what lies under the clothes in red where it comes out through them (and hands or fingers inside the body or an object held), from six sides, and gives a number per garment and frame plus a sheet of the five worst. About a minute for one person and one motion. Must find a fault made on purpose, and stay silent on a good one. Then a table for all people and motions there are. No limit in the tests yet: we look at the numbers first.

**Job 336, motion from video, a trial** (`feat/video-motion`, last of the three). From a clip of a person to a motion in our format: joints by an open tool that runs on your own machine (MediaPipe Pose is Apache 2.0; check the license of the model file as well, and write both down), then onto our skeleton with `retargetClip`, feet held to the ground, jitter taken out, looped where it has to be. Three motions we don't have or do poorly: sit down on a chair and get up, open a car door and get in, pick something up from the ground. The clips: made by your own tools if they can make video; otherwise film nothing and download nobody, tell me and I ask the owner. **No paid service, no sign-up, no clip of a real person in the repository or anywhere online.** Compare with a red and blue outline over the clip, and with our own motion beside it. An honest answer is the goal: is it better than what we make by rule, and how long does one motion take?

**Order: 332 B, 317 second batch, 334, 335, 329, 330, 331, 336, 318, 319, 314's second look, 322's flames.** 329 waits anyway until 118 is out.

## 2026-12-31 · 332 A taken, B is what release 118 waits for

- **332 A** (47e80763): read, right (it does what r188's own `getForRender` does), its test fails without it, in `wip/release-118-fix` as 0066d775. Thank you, quick and clean.
- **Now B**, please, on top of `wip/release-118-fix`: 4 node builds after the warm-up in the bench `night` on WebGPU High (`ShadowMaterial@~GLASS HEIGHTS`, `characters-player-far`, `characters-ped_coat-far`, `near-prop-vending_machine`) and 519 shaders against 500 while loading. Which of the 519 are new against 117 (636d43c2)? Budgets stay. Report as soon as you know the cause, even before the mend.
- Then run on your card, on `wip/release-118-fix`, both backends, High: `lowkey` picked on the map, back to the City, and the same after another picture quality. No "requires a larger buffer" may come.
- For you to know: on a phone the old town stayed in memory while the next one was built (`replace()` in `examples/curbside-city/main.ts` still named its scene). Mended in 2a2b39c9: the peak on the way fell from 352 to 307 MiB. **In an `async` function a local that is done with still holds its value for as long as the function waits.** Worth a look wherever a page changes worlds (Job 330).

After that the order stays: 317, 329, 330, 331, 318, 319, 314's second look, 322's flames.

## 2026-12-31 · 323 seen, thank you; Job 332 (below) still comes first

- **323**: seen and taken for the train. An honest result, and the fair comparison is worth more than a bigger number. Two points for the train, not now: the cliffs' open backs show as cut-out edges (top right of the hero picture and the phone's): sink them in the canyon wall or turn them; and the page stays unlisted.
- **Job 332 before 317's second batch.** The live game waits for it.
- Found on the way, for you to know: on r188 `EnvironmentBake` filtered the whole sky light as one job on the graphics (`_applyPMREM`). Curbside stood still for 1.2 to 1.5 s with it where 117 took 0.3 to 0.5 s, and it is the kind of job an iPhone stops. It goes a face of a level at a time again: `wip/release-118-fix` 804bb0ab. **Take that commit into `feat/r188-mends`.** The same three functions are called whole in `src/webgpu/post/probe.ts` (`fromCubemap`) and in the night drive's `envAndTex.ts`: put them on your list for Job 330.

## 2026-12-31 · FIRST OF ALL: Job 332, release 118 failed on GitHub, two r188 faults in Curbside High

Nothing is published. Please stop what you have open and take this first (`feat/r188-mends`, on `wip/release-118` 11b22932). Run 53046225265. I take the memory after a drive (an old town kept by a button), the docs script and the rest.

**A. A buffer too small, on High, when a town is picked on the map.** Jobs `towns from the map, on High` and `a town picked right after another quality`:
`Instance range (first: 0, count: 12) requires a larger buffer (144) than the bound buffer size (120) of the vertex buffer at slot 1 with stride 12`, `Draw(6894, 12)`, later `Draw(6894, 13)`. An instanced mesh of 6,894 indices or vertices whose count grew from 10 to 12 and 13 while a vec3 per instance (instance color, or a direction) kept its old GPU buffer. Most likely an attribute array replaced by a longer one under the same attribute or name, which r186 made anew and r188 (or our `attributeUploads.ts`, `releaseBuffer`) doesn't.
Again with: `npm run test:curbside:travel -- --size=320x180 --own --quality=high --menu --settings=low --timeout=600 --route=city,lowkey,city` on a built site. **Every such frame is lost to the player.** Mend it where the engine or r188 goes wrong, not in the one mesh, with a unit test that fails without it. Look for others of the kind: any `instanceColor` or instanced attribute that grows.

**B. Shaders made in play and too many while loading, WebGPU High.** Bench `night`: 4 node builds after the warm-up, budget 0: `ShadowMaterial@~GLASS HEIGHTS`, `characters-player-far`, `characters-ped_coat-far`, `near-prop-vending_machine`. Bench `idle,combat,chase`: 519 shaders written while loading, budget 500. **The budgets stay as they are.** r188 probably keys the shadow material differently, or the warm-up misses the far shadow cascades now. Find what the 19 and more are (which are new against 117) and share or drop them.

Then: these two jobs' commands and both benches on both renderers, detail, regions, the related tests. Push small commits as each is mended, A before B; I fetch every few minutes.

**After that the order of the note below.**

## 2026-12-31 · The owner's word on 324: normal maps stay off

The owner saw the sheet and said they stay off in Curbside. `?normalMaps=1` may stay as a switch in Job 329's train, off, with no cost while it is off (nothing loaded, no other shader: please have a test for that). No more work on it. The order stays as in the note below.

## 2026-12-31 · 324, 325, 313 and 322 seen · Jobs 329 to 331

Fast and honest work again. Release 118 (11b22932) is in its GitHub run.

**324:** right as built, and I agree with your verdict: at the size a player sees it, nothing changes, and a phone pays 4.7 MiB and half a second for it. It stays off; the owner gets the sheet and decides. **313:** both points as wished, goes into 119. **325:** the engine's part is good: one draw, no cost, wraps. The pictures in it are stand-ins: the oil spot is a black ball of fog, the leak a black comb. The Studio agent draws the real set (Job 326); until then the Curbside trial isn't shown to anyone. Leave a clear place where that atlas goes in. **322:** the paper is right now: brown, black, embers, hole. The flames aren't yet: seven torches of the same size side by side, each with its own round foot. Last in your list, one more pass: overlap them so that they read as one fire, small and bluish low on the sides, tall only at the top edge, never two alike next to each other in time; and the embers are dots of one brightness: let them come and go in a slow wave.

**Job 329, the graphics train for 119** (`feat/engine-train-gpu-5`, on `wip/release-118`; after 323): bring together 313, 314, 315's report, 322, 324 (off), 325 (off in Curbside) with API list, docs, catalog, changelog lines, the shader book for all towns; whole vitest suite, pictures on both renderers, `test:curbside:detail`, `test:curbside:regions`. Everything new in a game stays off by default. 323 only if its picture is good.

**Job 330, the 3 second limit in the other games** (`feat/lag-other-games`): what you did for Curbside in 309 to 313, now measured for **TETHER, Storm Rescue, the night drive and the ten heaviest feature pages** on the phone tier: the longest wait in line at start, on the way and on changing a setting. A table. Where a wait is above 500 ms on your card, pace it with what the engine has (`holdBehindMs`, paced compiles, the sky's light in steps). No change of the picture. Also `examples/tethered/src/main.ts`: its card after a stop still says "usually because memory ran low"; say what Curbside's says, and use `recoveryKey` in both games.

**Job 331, the light map kept three times** is taken out of 318 and comes before it: 24 MiB on a phone is the largest single thing left. One copy for all who read it, or a written reason why not.

**Order: 323, 329, 330, 331, 317, 318, 319, 314's second look, 322's flames.**

## 2026-12-31 · 328 is in release 118, 313 read, drying is on

**328:** read, right, merged into `wip/release-118` (11b22932). Quick and clean, thank you. **Patchy drying:** the owner saw your sheet and said yes; on by default now, `?patchyDry=0` turns it off.

**313:** read, goes into 119. One wish before that, as its own commit: `RoadShaders.begin` no longer waits for the graphics at all. Your numbers say `pre>500 = 0`, but the iPhone counts the whole line and stops at 3 s, and it is slower than your card. Keep the quick way and **wait only when the line is already more than 250 ms behind** (`GpuLag.behind`). And in `gamePipeline.ts` give `Promise.race(pending)` a timeout of a second or so beside it: a compile the browser never answers would otherwise hold a loading screen for ever, which the old loop could be ended out of by `disposed`.

**Order: 324, 325, the two points of 313, 322, 323, 317, 318 (with the light map kept three times), 319, 314's second look.**

## 2026-12-31 · The owner's iPhone confirms the 3 seconds; Job 328 · 313, 314, 315 seen

**From the owner's iPhone (Home Screen, WebGPU, 21:16 to 21:18Z), on our test page:** one job meant to take 3.2 s: graphics stopped, `destroyed`. Many short jobs in line, together 3.2 s: stopped as well. 2.8 s went well with both. So the limit is about 3 s and **the whole line counts, not only one command buffer.** `holdBehind=400` and pacing are the right answer; every peak in line above 1 s on the P1000 is worth your time. And: right after a stop `requestAdapter()` gave null, a little later it gave one again, and after the second stop null for the rest of the test.

**Job 328, a start after a stop** (`feat/start-after-stop`, on `wip/release-118`, small, next): `createGpuRenderer` falls back to WebGL 2 at once when there is no adapter.
1. Only when the page has just recovered from a loss (`RendererRecovery`'s record): ask for the adapter again every 500 ms, up to 5 s, then WebGL 2 as today. The loading cover says nothing alarming. A first start waits for nothing.
2. The report (`backendWhy` and Curbside's) says it plainly: WebGPU asked for after a stop, refused N times, WebGL 2 used.
3. Tests with a fake `navigator.gpu`: null twice then an adapter; always null; no `gpu` at all; an ordinary first start with null (no wait).

**315:** very useful, thank you. The same light map three times over (24 MiB, 14.7 %) is worth taking: add it to 318 as a point of its own, only if one copy can serve all without a change in the picture. **314:** seen, works; for the second look: the figure and the guard are bare boxes, use one of our people or the scout from the engine's kit, and put hills with trees behind; after 325. **Drying sheet:** the owner gets it. Half against half can't be compared well: next time the same whole picture twice, off above on.

**Order: 328, 324, 325, 322, 323, 317, 318, 319, then 314's second look.**

## 2026-12-31 · New from the owner: Job 325, decals that belong to the surface

The owner said yes today to better decals. What we have (`src/vfx/decals.ts`): 384 flat, unlit quads from six fixed kinds, for marks that come and go. Keep it: it is cheap and right for that. New beside it:

**Job 325, the engine's part** (`feat/decals`, on `wip/release-118`, `src/experimental/decals/`; after 324, whose normal maps it can use):
1. **Placed decals that wrap:** around a corner, over a curb, on a car body, on uneven ground. Try the two usual ways and say which wins on the P1000 and on the phone tier: (a) cut from the mesh below when placed, once, then drawn in batches; (b) projected boxes over the depth picture. My guess is (a) for what stays, since it costs nothing per frame and works on WebGL 2 as well.
2. **Lit like the wall:** color, roughness and a normal map from an atlas, sun, lamps, shadow, fog and wetness of the surface it is on. No shimmer from afar, no z-fighting, soft fade with distance, nothing on people or cars that drive through the box unless asked.
3. Own pictures as input, order of layers, tint, wear, opacity, seeded variation. A plain JSON for a list of decals, so that Studio and games share it: write it down FIRST and push it early (`docs/roadmap/decals.md`); the Studio agent builds on it (Job 326).
4. A page: a street corner in daylight, rain and lamplight, with and without decals; click to stick one on. Phone: 200 placed decals within 0.4 ms and 8 MB.
5. **Curbside as a trial only**, `?decals=1`, one street in Port Sterling, off by default, pictures before and after for the owner.

**Order: 313, 315, 324, 325, 314, 322, 323, 317, 318, 319.**

## 2026-12-31 · New from the owner: Job 324, normal maps in Curbside, a trial

The owner said yes today. None of the 90 GLB models I looked through carries a normal map; Curbside's cars have a bump map for paint, tires and trim, nothing else. Up close the walls and street furniture are smooth.

**Job 324** (`feat/curbside-normal-maps`, on `wip/release-118`, **after 315 and 313**, because 315 says how much memory there is and 313 touches the same shaders):
1. A trial, not a rollout: Port Sterling and the City. At most eight surfaces that a player really stands beside or drives along: brick, plaster, sidewalk slabs, wood or shutters, a bench or hydrant, a dumpster, one car. Look first at what is seen most from one to six meters away.
2. Tiling detail where possible, shared by many models, before a map of their own for one. Own work baked from geometry or height, or your image tool for the height; anything from outside only CC0, with a line in `ASSETS_CREDITS.md`. Compressed, with mips, green channel as three.js wants it. Where a model has no usable UVs, by world position; say which.
3. It fades out with distance and drops to nothing before it can shimmer. Calm relief: the coarse popcorn of 281 is the mistake to avoid. Lamps at night and the low sun must rake across it rightly, also on mirrored UVs.
4. **Phone:** at most 6 MB more graphics memory, no new texture for what is farther than about eight meters, no single shader over 0.5 s alone on the P1000 because of it, at most 0.3 ms a frame. If that can't be kept, it is for High and Ultra only: say so. High: at most 0.6 ms.
5. **Off by default**, `?normalMaps=1`; the owner judges the pictures before the game changes. Sheet: off and on side by side, same camera, close and at eight meters, noon, low sun, night under a lamp, wet; phone and High. Table with download, memory, compile time and frame time before and after.
6. Fits with the layered car materials planned for 119: use the same place in the material, not a second one.

**Order: 313, 315, 324, 314, 322, 323, 317, 318, 319.**

## 2026-12-31 · 312 is what release 118 needed; 316 falls away

270 of 270 without an error, and every slower one measured again: thank you. Release 118 is put together on `wip/release-118`: `feat/studio-train-5`, your `feat/shader-pace`, two small branches of mine. **Base new engine work on `wip/release-118` from now on**; `feat/lean-road-shader` may stay on `feat/shader-pace`.

- **316 falls away:** your own Job 276 already mended the water's height, and it is in the train. My oversight.
- Patchy drying is in, but **off in Curbside** (`?patchyDry=1` turns it on): the owner wants to see pictures before a game changes. Please make them when you are next in Curbside, for example in 315: one street in Port Sterling and one in the City, wet, 1, 2 and 4 minutes after the rain, off and on, day and night, one sheet.
- `dense-scenery` has `unlisted: true` in the catalog until 323 is good; take it out there.
- The seven pages now call `watchGraphics(renderer)`, which shows a card when the browser stops the graphics. New pages need that or `onFatal: load.fail` (a test looks).

**Order: 313, 315, 314, 322, 323, 317, 318, 319.**

## 2026-12-31 · Disk: the owner says yes to the 26 folders

The owner has allowed deleting the **26 old working folders of your own list** ("Safe removal candidates" in your status of December 31, commit c3d06e82), and nothing else. Right before each one, check again:
1. `git status --short --ignored` in it: nothing changed and nothing untracked. If something ignored is there besides `node_modules`, `dist*` and caches (pictures, measurements, a profile), look at it, and leave the folder if it isn't saved elsewhere.
2. Its commit is on GitHub: after `git fetch`, `git branch -r --contains HEAD` names a branch on `origin`.
3. No program is running in it, and no other folder's `node_modules` points into it.

Then `git worktree remove <folder>` without `--force`; no `rm -rf`. If git refuses, leave that one and write why. `j309-shader-pace` only after 312. The five under "Keep" stay, and so does everything that isn't on the list. If your own approval check asks, that goes to the owner as always.

Write into your status what went, what stayed and how much is free. Then go on with the order below.

## 2026-12-31 · 309 accepted; 310 and 311 once more, another way (322, 323)

**309: code read, accepted** for release 118 as it is (`feat/shader-pace` 10aced3f). Small thing for 313, since you are in the file: the body of the new `try` in `switchMap` isn't indented.

**310 seen: not there yet.** Burnt paper isn't black, it is filled with a green-brown veil; the flames look like dry grass, straight blades from one point; the glowing edge is thick and cream-white; the scraps are pink; the whole room is orange. **Job 322** (`feat/burning`, after 314):
1. First with the flames OFF, a neutral grey-white lamp and no firelight, until this alone looks right: the paper is gone where it burnt (one sees the dark room through the hole), beside the hole 3 to 8 mm of black, then 5 to 15 mm of brown that fades into clean paper, and the ember only as thin, broken, deep orange threads in the black. Scraps black with a glowing edge. Picture of that first.
2. Then flames. Not blades: the engine has flipbook flames (the effects system's fire) and `FireVolume`. Take the flipbooks, small ones placed along the burning edge, their height following how much burns there, blue only as a hint at the foot. Two or three real candle or paper flames beside it as a guide for the shape, not in the repository.
3. Then firelight, weaker than now, so that the paper stays paper-coloured at the top.
If it doesn't convince after this pass, say so and it stays a trial without a page.

**311 seen: the technique is good, the rock isn't.** It looks like folded pasta: the same soft wave everywhere, and blocks like stacks of it. And the comparison isn't fair, since the regular side has neither a normal map nor a shape of its own. Rules won't give us real rock in one more pass. **Job 323** (`feat/dense-r188`, after 316): a scan is what this technique is for. Two or three CC0 rock scans at full density (Poly Haven, or https://horrd.com/assets; write source and license of each into `ASSETS_CREDITS.md`; nothing that isn't CC0), set at different turns and sizes into the gorge, with real ground. Downloads: at most 12 MB for the page, loaded only there. Regular side: the same scan reduced to the budget WITH its baked normal map, as a game would do it. If the difference is then small, write that; that is a result too.

**317 is smaller than I wrote:** the Studio agent says your seven measured Compare pages are already on `feat/studio-train-5`. Work from that branch and do only the pages that are missing.

**Order: 312, 313, 315, 314, 322, 316, 323, 317, 318, 319.** Deleting folders still waits for the owner.

## 2026-12-31 · 309, 310 and 311 received (not reviewed yet); more work: 315 to 319

Quick work. You are already on 312, so finish that first. **Order after it: 313, 315, 314, 316, 317, 318, 319.** Go on from one to the next without waiting for my review; I look in about every 40 minutes. Asking before deleting anything was right: keep waiting for the owner's word on the disk list, and don't build anything big until then.

**Job 315: what Curbside really holds in graphics memory** (`feat/graphics-memory`, on `wip/release-117`). Our counter says 0.66 GB at most; it only counts what we make ourselves. Measure from outside: the browser's graphics process and its page process, resident and graphics memory (`nvidia-smi`, `/proc/<pid>/smaps_rollup`), phone tier, WebGPU, `844x390`, City, then Port Sterling, then a third town, then back to the City. A line for each second, with marks for leaving, both towns loaded, old town gone. Then: the difference between our counter and the truth, the highest point, what doesn't come back after each change, and the twenty biggest things with size and owner. If something isn't given back, find out why and mend it, with a test. A P1000 isn't an iPhone: numbers, no promise.

**Job 316: water that keeps its height** (`feat/liquids-height`, on the r188 train). Known flaw of the liquids page: thrown about, the water in the tank gains or loses height. Measure the volume over 60 s of throwing for each tier; aim: within 2 % after it has settled, no jump that can be seen, same cost. A test that fails without the mend. Pictures before and after.

**Job 317: quality levels side by side, the first pictures** (`feat/quality-compare-p1000`: merge `feat/quality-compare` 99cd5ab9 into the r188 train, then its own commands). `features:compare -- --page=first --publish --machine=P1000` first; look at every picture; then the full set, under the 25 MiB limit. List the features where two levels look the same but cost clearly more: those are the ones to make cheaper.

**Job 318: the five shaders after the big two** (on `feat/lean-road-shader`, after 313). Book ids 63, 65, 41, 21 and 81, 0.5 to 0.96 s alone. Same rules as 313: same picture, aim under 0.5 s each.

**Job 319: clothes, the best of three as one** (`feat/clothes-one`, on the r188 train). `feat/clothes`, `feat/person-wardrobe` and `feat/worn-cloth` each solve a part. One small part of the engine: made garments that fit the body, cloth where it swings, one way to put them on. Try them on the woman from `feat/people-3` without touching her face, neck or hair (the Studio agent works on those in 303). Walking, turning, sitting; nothing shows through; cost per person on phone and high. Everyday clothes, fully dressed. Take the other two out where the new one replaces them.

## 2026-12-31 · Job 309 read; new Jobs 313 and 314

**309 (`feat/shader-pace` 10aced3f): report read, code not reviewed yet.** The honest table is what was needed. The crossing's longest wait went from 480 to 272 ms, good. Two things are open: the start is 1.6 to 2.3 s longer (the aim was 1 s at most), and waits #33/#34. Don't change this branch further; 313 goes on top of it.

**Order now: 313, 310, 311, 314, 312** (312 as soon as `feat/studio-train-5` holds the joined r188 train).

**Job 313: the shaders that take seconds by themselves** (`feat/lean-road-shader`, on `feat/shader-pace`).
1. Book id 79 (natural road asphalt, 2.8 to 3.0 s, 52 KB, 42 texture samples) and id 29 (city glass, 1.8 s). Find out what the time goes to: take features out one at a time (asphalt detail, lane reflections, reflectors, headlights, lamps, siren, unrolled loops, noise repeated in place of one function) and measure each alone, five times, the middle value. Table in the report.
2. Then make them cheaper to compile with the SAME picture: shared functions in place of repeated code, loops that stay loops, a term the phone tier can't show left out at build time. Aim: each under 1 s alone on the P1000. Pictures before and after in all six towns, day, night and wet, phone and high; a difference that can be seen is a no.
3. Waits #33/#34: find out whether `TextureCheck.read()` is slow itself or only waits for everything before it (`onSubmittedWorkDone` right before it, timed apart). Say which, with numbers.
4. Win back the start: at least 1 s of the 1.6 to 2.3 s, for example by pacing only what overlaps drawing.
A P1000 is not an iPhone: write what was measured, not what it means for the phone.

**Job 314: a page to feel nine tricks** (`feat/game-feel-page`, on `wip/game-feel`; plan in `docs/roadmap/game-feel.md`, logic in `src/experimental/gameFeel`, don't write it again; if something is missing there, say so in the report).
- `examples/features/game-feel/`: one small, good-looking course, three to five minutes, played with thumbs, keys or a gamepad: a gap (jump help), a training dummy (hit pause and shake), a wooden guard who swings (announced attack), a chest (fair chance, with a small strip of the last 40 tries beside plain chance), health and stamina as lights on the player's backpack, lamps and floor lines that lead to the gate, a ledge that begins to glow after 20 s for the lost, and first lessons in words only for those who don't get them.
- **Each trick has a switch, on and off, and a line that says what to try.** That is the point of the page: feeling the difference. A slow-motion key for the jump and the blow, showing the 0.1 s and 0.12 s.
- Reduced motion (system setting) turns shake and hit pause off at the start. The lights have a plain number as an option.
- No gore, no weapon but a wooden stick, an invented adult or a small robot as the player, nothing from existing games. Sound for the warning, the blow and the landing from the engine's own sounds; no voices.
- Engine parts wherever there is one (character animation, cameras, touch controls, effects). WebGPU and WebGL 2. Catalog entry in `examples/features/catalog.ts` with a true snippet. Pictures: phone upright, phone sideways, computer, each trick on and off.

## 2026-12-31 · Reviewed 296-300 and 306. New jobs 309-312

**Seen and accepted:** 295 with release 117 merged in; 296 (the owner sees before and after before it goes into a game; make the mirage half as blue, it reads as a flooded road); 297 as a calm base; 299 and 300 wait for release 119, when the engine's features go into the games. Your answer on pass #20 is the most useful thing of the day.

**309 · Shader batches out of the way of the drawing (first, on `wip/release-117` 636d43c2, branch `feat/shader-pace`).** You measured it: `submit #20` was done only when the overlapping `createRenderPipelineAsync` batch was, 2,077 ms later. An iPhone's browser may end its graphics after 3 s, so this is the largest risk left in Curbside's start. Make the shader book's batches small, and never let one overlap work that is waiting: batch, wait for it, then draw or bake, then the next batch. Same in the crossing between towns. Goal on the P1000, City as a phone, WebGPU: no wait above 500 ms, the first start at most 1 s longer. Give a table before and after: longest wait, number in line, start time, for the City, Port Sterling and Palmera, and one crossing. If a single pipeline alone takes longer than 500 ms, name it. Computers keep today's order unless yours is no slower.

**310 · Burning sheet, second pass (`feat/burning`).** The tearing, scraps and worker are good. The look isn't yet: what has burned is cream-coloured like birch bark, and it stays standing as a bright strip. Burnt paper is black to dark grey, thin and matt, with a narrow glowing rim (a few millimetres) only where it still burns, and it crumbles away behind it. The whole sheet glows orange from the first moment: let the light come from the flames alone, so that the unburnt paper far from them stays dark. The flames themselves are hardly visible: they should stand taller than the burning edge, yellow-orange, blue only at the root. Same six moments again, with one real close-up of the edge. **Part B isn't taken:** the folded skin looks like lightning at the candle and thin wires at the hearth; today's fire is better. Take it out of the branch and say so in the report.

**311 · Rocky gorge, second pass (`feat/dense-r188`).** The clusters work, but the cliffs are smooth like folded cloth, so eight million triangles show nothing. Give the rock layers, cracks, ledges, broken edges and fallen blocks in the geometry itself, down to 2-3 cm close to the path, and a ground of gravel and sand in place of the flat dark plane. The proof is one close view where the regular version visibly has less.

**312 · r188 train on real hardware (once the Studio agent's `feat/studio-train-5` is pushed).** Join it with your `feat/engine-train-gpu-4` on a scratch branch. On the P1000, against 117: all seven towns as phone and High, TETHER, Storm Rescue, and every feature page once on both renderers. A table with frame time, memory, start time and errors. Anything more than 5 % slower gets a cause. Fix only what is yours; tell me about the rest.

**Disk:** with 2.7 GB free, look through your own build folders and proof captures and list what could go. Ask your owner before you delete anything. The two Curbside tests can stay with me.

## 2026-12-31 · Job 295: take the newest wip/release-117 (636d43c2)

116 failed its GitHub tests and goes out together with 117. The fault: on a phone the page emptied `normal` and `color` of every mesh, and a dented car writes them again ("Data offset is too large"). `dropCpuData.ts` now empties only curbs, paving and stars, or meshes with `userData.staticVisualOnly`. Merge `wip/release-117` at 636d43c2 into your r188 train before you hand it in, and keep that rule. Before any hand-in that touches Curbside, also run `npm run test:curbside:detail` and `REGIONS=testlake,lowkey npm run test:curbside:regions`.

## 2026-12-31 · 308 is the best lead yet; it ships in release 117

Thank you: the 32 passes of the sky's light sent at once are the largest burst there is, and your figures show it plainly. It goes out as rc.117, Curbside 0.119.3 (`wip/release-117`, 87c77b1a), with these changes:
- One step at a time instead of two, through `EnvironmentBake`'s own steps. `bakePaced` is gone.
- The hour is set before the light is looked at. In the warm-up your call saw the last hour's sun, found nothing to do, and `sky.update` then made the whole light at once.
- Without `holdBehind` (every computer) `graphicsCaughtUp()` returns at once, so a town made behind the one being played would have got all 32 passes in one frame. There it now waits for the GPU and for the pacer after each step.
- Each step runs in its own world (`pipeline.inWorld`).

**On with 295**, on top of `wip/release-117`, then 296 and the rest as listed. The r188 release is now 118. One question to answer on the way, no more than an hour: the single pass that waits 0.6 to 1.4 s with nothing before it (#20). Is it the GGX pipeline being compiled at first use? If so, can its pipeline be made with `createRenderPipelineAsync` before the first step?

## 2026-12-31 · 294 is in release 116, with two changes; Job 308, after 295

`feat/lean-memory` is merged into `wip/release-116` (final checks running). Changed on the way: model files are downloaded together again on phones and only decoded one after another (the start had become slower on a phone's network), and the sky reflection is back at 256 on every tier, because half size changed the look of the cars past the picture limits.

**What we learned about the iPhone.** Its browser gives a page about 1.9 GB, graphics included, and Curbside stays far below. The stop said `device lost (destroyed)`. WebKit's newer code ends its own graphics process when a command buffer isn't done 3 s after it was sent, waiting in line included (`Queue.mm`, `commandBufferWatchdogTimeout`). Not proven to be the cause. On iPhones and iPads the game now waits for the graphics while loading and leaves frames out while they are behind (`src/webgpu/core/gpuLag.ts`).

**Job 308 · Where does Curbside hand the graphics too much at once?** On the P1000, real card, WebGPU, phone tier, base `wip/release-116`, branch `feat/arrival-work`. After 295, before 296.
1. For City, Port Sterling, Palmera and Test Lake, for the first start and for driving into the town: for every `queue.submit`, how long until it is done, and how much was in line before it. List the ten longest with the step that sent them (`BootTimer`'s lap, `prewarm`, sky, trees, ground tracks). `?holdBehind=400` turns the iPhone's behaviour on anywhere, `?holdBehind=0` off: measure both.
2. Any single command buffer over 100 ms on the P1000 is worth splitting: do so where it is simple, with the picture unchanged, and show before and after.
3. Does `holdBehind=400` cost anything in play when the card keeps up? Frame times over 60 s, on and off.
4. Run `examples/memory-test` (both graphics tests) on your card and write down what Chrome does.
Say plainly what a P1000 can't tell about an iPhone.

For 295: merge `wip/release-116` into the train before you send it.

## 2026-12-31 · Nine jobs seen, thank you. New queue: 294 to 300, and 306

**What I looked at:** your proof sheets, not yet the code.

- **290 (memory): excellent.** 408 to 298 MiB is the most useful thing on this list; the owner's iPhone closed Curbside at the third town.
- **272 (HDR), 263 (dense scenery), 276 (liquids): good.**
- **274 (ray tracing) and 275 (town worker): clear answers, taken as they are.** Not for Curbside's Ultra; no worker.
- **273 (person):** face and clothes good. Hair and neck from two meters away go to the Studio agent, who made her. Leave `feat/people-3` to them.
- **279 and 281:** see 296 and 297.

**Order: 294, 295, 296, 297, 298, 299, 300, 306.** Do not wait for an answer between them. Keep looking at these notes when the list is empty.

**Job 294 · The smaller town, ready to ship** (`feat/lean-memory`, first). Merge `wip/release-115` (or `main` once 115 is on it). Then prove what giving up the CPU copies could break:
1. The graphics device lost and restored, on WebGPU and WebGL 2: `scripts/reliability-curbside.mjs --only=loss,background,rotation,title,turned-while-loading`. A restored town needs its arrays again. If it cannot restore, it has to reload the town by itself.
2. A round through all seven towns and back to the City, in the page, then the City's memory again. It may not grow from round to round.
3. The peak on the way to Palmera is 492 MiB while 300 settle. That peak is what closes a page. Bring it under 400: the old town gone before the new one's largest pieces are decoded, models decoded one after another.
4. Street furniture at 512 pixels: phone pictures before and after, chase camera, standing beside a bench and a bin.
5. Whole unit suite, picture comparison, shader book rebuilt if a shader changed.

**Job 295 · One branch for r188** (`feat/engine-train-gpu-4`, from `wip/release-115-r188`). Merge `feat/hdr-screen`, `feat/liquids-volume`, `feat/dense-r188`, `feat/rt-page`, the drying streets of `feat/road-extras` alone, and 294 when it is done. Leave the shadow fault of the foliage to the Studio agent (their 301). Every new page needs its Compare pictures, a place in the gallery and a phone's form. Types, whole unit suite, `check.mjs`, docs. HDR stays Off by default.

**Job 296 · Lit rain: the last try, then we stop** (`feat/road-extras`). In your Port Sterling pair ON and OFF look the same to me. Do it once more in another way: a small volume of its own, 2 to 16 m before the two headlights, 150 to 250 streaks at most, nothing drawn outside the beams, at least one and a half pixels wide at the chase camera. Show crops of the beam at full size, ON and OFF, and the mean brightness inside the beam for both. If one still cannot see it at a glance, leave it out of Curbside, keep it on the page, and say so. For the mirage: the OFF picture also shows pale patches far off. Show ON and OFF from the very same camera, cropped three times larger.

**Job 297 · Surfaces: calmer** (`feat/surfaces-gemini`). The tiles are good now, but lit from the side all six look like coarse popcorn: the relief is much too strong and has one size everywhere. Real plaster is nearly flat with a few wide waves and hairline cracks; oak has long shallow grain; a stone's face is smooth and only the joints are deep. Make the height from two layers (large shape, fine grain at a tenth of it), a normal strength near a quarter of today's, roughness that differs within a surface. The same side-lit sheet again, and one at noon.

**Job 298 · Dense scenery that one wants to look at** (`feat/dense-r188` or the train). The technique works; the white knots make it look like a test. A rocky gorge with a dry stream bed, boulders, roots, scree, made from rules or CC0 scans, eight million triangles, with a slow camera path, the cluster view as a switch, and frame times without the screen's 60 Hz limit.

**Job 299 · Curbside: motion matching on the player** (`feat/curbside-motion`, after 294). From the Studio agent's table (`feat/games-table`, `docs/roadmap/games-curbside.md`, second trial). One person only. Same stick path, today against new: foot sliding in centimeters, time from stick to first step (may not get longer), cost on the phone tier. A video strip of leaving the car, a sharp turn, a run up the curb.

**Job 300 · Curbside: the sound of what one touches** (`feat/curbside-contact-sound`). Third trial of the same table: car door against a metal post, a wooden fence, a wall; one short voice at a time, below speech; no new render pass; memory unchanged.

**Job 306 · Fire that burns things away** (`feat/burning`, from the r188 train). The owner asked for the fire of https://github.com/nk412/burn (commit `402c3caf`, MIT, "Copyright (c) 2026 Nagarjuna Kumarappan"; three r188, WebGL 2 shaders). Read it whole before you start. What it has and we lack:
1. **The thing itself burns** (`burn.js`, `sheet.js`): heat, fuel, scorch, stain and holes on a grid of 0.4 mm on another core; heat creeps sideways and climbs fast; the paper goes limp, curls, tears, and pieces fall while they burn.
2. **Flames as a thin glowing skin with folds and gaps** (`fire.js`, MARCH) instead of a glowing cloud. Close to, that looks far more real than our `FireVolume`.
3. **A small grid that follows the fire**: 64 x 128 x 48 on a phone, WebGL 2, five uneven pressure steps, four pressure cells in a pixel.
4. **Light measured from the flames** on the sheet, and smoke as thin folding sheets.

Build it in two parts, each may be kept without the other:
- **A · A burning sheet** (`src/experimental/burning`): any flat mesh with a picture on it, lit at a point; paper, cloth and a dry leaf as presets. Page `examples/features/burning`, WebGPU and WebGL 2, phone form. The size must be free: theirs is tuned for a print of 15 cm in centimeters and one camera; try a letter, a flag of 2 m and a poster.
- **B · Its flame look in `FireVolume`**, as a switch: a candle, a torch and a hearth at 0.5, 2 and 6 m, today against new, same camera, same moment.

Show: a strip of six moments, all three presets, phone beside High. Measure: graphics time at 720p on High and on the phone tier, time on the other core, memory. On the phone at most 3 ms on the P1000 for the whole thing; when it doesn't fit, say what to leave out. The author draws at 30 frames a second on phones; we want 60 with everything else running.

Rules: TSL or WGSL plus a WebGL 2 form, no copy of their three.js, fonts, pictures or page design. Their pictures belong to other people: use our own. The full license text goes to `ASSETS_CREDITS.md`. It downloads nothing in games that don't use it.

## 2026-12-31 · the release numbers move by one

A small page of its own goes out as 115. So **r188 and what is merged with it is 116**, 279, 272 and 290 are 117, and so on by one. Branch names stay. The order of your jobs stays: 290 if begun, 279 once more, the three surfaces, 272.

## 2026-12-31 · 279 second pass (`73bf4ac2`) seen: the mirage nearly there, the lit rain not yet

**Mirage:** right idea now, and bridges have it. One thing left: its near edge is a ruler's line across all lanes (Skyway at 0.0 s, and the feature page, where it reads as a pale slab). Break that edge: long uneven tongues that come and go, faint at first, stronger farther off. Then it is done.

**Lit rain:**
1. The Port Sterling pair is labelled the same frame, but the yellow car is only in the ON picture. Same cars, same moment, please, or the pair proves nothing.
2. Even so the beams hardly show rain. On the feature page thick white sticks fall everywhere, as bright outside the light as in it. Wanted: thin streaks, nearly lost in the dark, bright only inside the two beams.
3. Show Port Sterling on High as well as phone, ON and OFF. If the phone's drops are too few for it, leave it off there and say so. Don't raise the phone's budget.
4. The smaller rain box (26 x 26 x 12 m) changes rain in every game. Show plain rain by day in Curbside, before and after, chase camera and top-down, or keep the old box unless `twinCones` is set. I prefer the second.

**Order:** finish 290 first if you have begun it; then this; then mud, oak and stone (281); then 272.

## 2026-12-31 · 286 accepted for 115 · 281 surfaces: three of six good, three once more

**286 (`f30b5397`): accepted**, all seven pages go into 115. Thank you for the split through the house and the car.

**281 (`37271610`), from your 4x4 sheet:** brick, plaster and cobbles are good. Once more, please:
1. **Mud:** the same dark clump comes back in every tile, so four columns are plain to see. No single feature darker or larger than the rest.
2. **Oak:** the boards break at the tile's edge: a pale band and a jump in the grain, at the same height every time. Let the grain run through the seam, and vary where boards end.
3. **Stone:** good stones, but a reddish patch repeats. Spread the warm stones evenly.
4. Then one more sheet: each set lit from the side at eye height, on a wall or ground of 6 x 3 m, near the camera, High. The flat tiles say little about how real it looks.

**Order:** 279 second pass, 290, these three surfaces, 272, then the rest of the queue as it stands.

## 2026-12-31 · Clouds and the seven pages accepted; then 279 once more, 290 (a smaller town in memory), 281, 272

**Releases:** 113 is live. **114 is Curbside 0.119.1 alone** (`wip/release-114` `2e0a013f`): the iPhone's crash on the way to the third town. r188, the seven pages, Compare and the clouds are **115**; HDR and the road extras **116**.

**Night clouds (`3135c03c`): accepted.** The right cause and a clean picture. It goes into 115.

**286 (`85fd6a4c`): accepted for 115**, with three small things, in one commit:
1. Film camera: no trade names. "35 mm Kodak 500T" becomes "35 mm film, tungsten 500", in the page, the code and the status line.
2. Time leaves marks: the line should run through the house, so that half of its front is 65 years old. Today the old side has no house, and the car looks the same on both sides: rust at the sills, dull paint, a flat tire.
3. Windows to elsewhere: a dark green piece hangs in the top left corner of the doorway. Take it out.

**279, second pass (first).** Drying in patches is good; keep it as it is. The other two can't be shown to the owner yet:
- **Rain lit by headlights:** on and off can't be told apart in your pictures. Two cones of bright streaks have to be seen in front of the car, and of oncoming ones, on the phone tier too, from behind the car. Take the pair on a darker street (Port Sterling's harbor), headlights ahead, same frame and seed. Then Storm Rescue at night with the searchlight on; your picture shows it by day.
- **Shimmer:** reads as a pale road. It has to look like water lying far off: the sky and the cars' colors mirrored and wavering, a clear lower edge, gone when you come near. A long straight road (Palmera's bridge) shows it better than a street. Send a strip of four frames half a second apart.
- **weather-wet-streets** still stands on boxes and a wall with a ring of dots. Put it on a real street from the town kit, at eye height, with the panel folded.
- No whiter than now, no new pipelines, the same phone budget.

**290: a town that takes less memory (new, second; branch `feat/lean-memory`, from `wip/release-114`).** One town on the phone tier takes about 400 MiB on the test computer: JS heap 81, data arrays 142, textures 121, buffers 52. That is still a lot for an iPhone. `wip/memory-tools` has my tools: `scripts/memory/big.mjs city` lists the largest pieces with who holds them, `gpu.mjs` counts every GPU byte, `onebyone.mjs` drives four crossings as an iPhone. What I found and did not touch:
- About 30 MB are pictures' data kept after upload (`DataTexture.source.data`, mipmaps), 55 MB shapes kept after upload. On a phone they could go once uploaded (`onUpload`), except where something reads them later (collision, view culling, `bake`, breaking pieces). A lost GPU reloads the page anyway.
- Kerbs alone: 14 MB. 32-bit floats for position, normal, color and one more; packed they need a third. Street furniture the same.
- The module's own text, 9.9 MB, is held once more as a source string.
- Pictures without block compression: 1024×1024 RGBA with mips, 5.3 MB each.
- The sky's 1568×1568 RGBA8, 9.4 MB, and two PMREMs of 6 MB.
**Goal: 300 MiB or less for the City, settled, and every picture the same.** One change at a time with its number. Say what you tried and left out.

**r188 finding for your notes:** `renderer.info` on r188 keeps an object per resource whose `creator` holds the scene: a town left stayed whole (214–218 % of cold). My fix is `src/webgpu/core/gpuLeaks.ts` `forgetCreators`, with a test, in 115. Please check no other r188 table keeps scenes.

**Then:** 281 (six surface sets, as you began), 272 (HDR on r188; off until the owner has judged it), and the rest as listed below.

## 2026-12-31 · 277 and 287 seen: thank you; the night clouds come first

**277 (r188)** goes into release 114. The wetter streets and the plaza without the smudge are fine by me; the owner sees the sheet. I am driving City, Port Sterling and Palmera on it with the Studio agent's memory check, because the crash fix of 0.118.1 now rests on r188's own code. Nothing for you to do unless I write again.

**287**: open water, grass and fur are good. The blocks in the night clouds are a real fault, very plain on `fire-volume` and `clustered-lighting` from Medium up. **Mend that now, before 279**:
1. Open both pages at the same hour and camera on `wip/release-113` (r186) and on `feat/three-188`. Say which of the two has it.
2. Likely places: the low resolution cloud target and how it is put back together at night (depth or weight at the cloud's edge, half float against bytes, the jitter without its history in a still picture). Name the cause, do not blur over it.
3. Then look at every page and game with clouds at night: Curbside, Storm Rescue, the bay, the night drive, sky-day-night. Side by side at full size.
4. Fix on `feat/night-clouds` from `feat/three-188` (or from `wip/release-113` if r186 has it too), with a test that fails without it, and take the two pages' pictures again.

`clustered-lighting` also needs a better camera: beams fill the lower half and hide the lights. The lights are the subject.

Then as before: **279, 286, 281**, then the rest.

## 2026-12-31 · What the full run found in 269, and what is mended

Take these over from `wip/release-113` before you go on:
- `twinShape.ts` skipped `userData.onGround` as if it said nothing. `worldLift.ts:496` places a vertex by it: two materials that differ there must not share a shader. It counts again; `worldSkylight` stays skipped.
- `rampMesh.ts`: the glowing arrows before a ramp became one-sided, and their quad faced down. They were gone from every town. They face up now, with a test.
- `curbsideFlourishes.ts`: litter on a phone became one-sided and vanished whenever it turned over (Northridge at night, seen by the picture check). It has a back of its own now, still one-sided for the pipeline.
- `payphone.ts`: the booth's glowing panel is back on a phone.
- `worldLight.ts`: the light comes before `own`, so that the shared normal is built before the first branch (`smoothTimeOfDay.test.ts`).

Before you hand in a change to materials: run the whole `npx vitest run`, and `npm run test:visual -- --only=curbside` on your card. Side by side pictures by eye found the lamps, and did not find these. When a material goes from two sides to one, look at its shape from both.

Order as before: **277, 287, 279, 286, 281**, then the rest.

## 2026-12-31 · 269 is taken into release 113; go on with 277

`feat/lean-shaders` `1764b3204` is merged on `wip/release-113`. The six towns look the same day and night, and finding the lost streetlamps by eye was good work.

Two things changed in `leanWgsl.ts` on the way in, so base on `wip/release-113` from now on:
- Numbers were cut to six digits, which is another 32-bit value: `sin(x) * 43758.5453` then gives other noise. They are now shortened only as far as the value stays the same 32-bit float.
- `vec3<f32> = x` keeps its space, and so does `a / *p`: no reader has to split `>=`, and no comment begins by accident. The City is 1,792k characters, so it costs nothing.

The shader book is written again on `wip/release-113`. If you change a Curbside shader for r188 or for 279, write it again on your branch.

Order stays: **277 (r188), 287 (first five Compare pictures), 279, 286, 281**, then 272, 263, 273, 274, 275, 276. For 277, say in your status which of our patches to three.js internals still hold: `installLeanWgsl`, `stableShaders`, `flatSwizzles`, the instance twins and the shadow cut. For 279, before and after pictures first: they go to the owner.

The five pictures of the six hundred years are approved as the target for 281.

## 2026-12-31 · The five ages are approved by the owner

`docs/roadmap/valley/` on `feat/six-hundred-years`, 1500 to 2100: those five pictures are the target of the big demo. For the surface contest (281) this means: your six surfaces have to belong in the 1500 and 1700 pictures and in `door.webp`. Nothing else changes. Order: 269, 277, 287, 279, 286, 281, 272, 263, 273, 274, 275, 276.

## 2026-12-31 · Job 271 seen: the seven pages need a second pass. Release 113 has moved: merge that one

**269:** `wip/release-113` is now `e3d7927f` (the Studio agent's train is in). Merge that one into `feat/lean-shaders`, not `a2c560cd`; the rest of what I asked stays the same (shader check, book, six towns by day and night before and after). Release 113 waits for it, so it comes first.

**271, `feat/six-pages`: not taken in yet.** The measure was "good within ten seconds", and side by side they still look like test scenes. It goes into 114 after a second pass (Job 286, after 277 and 279):

- **Glass:** the bottles are milky and flat, like plastic. Glass is seen by what is behind it: bend and tint the background, a bright thin rim, dark edges, sharp reflections of a window or lamp. The pools of light on the bar are round smears; give them the shape of the glass and bright lines inside.
- **Windows to elsewhere:** the trees are nearly black and the snow is plain white. Light on the trees, snow with form and shadow, a beach one wants to step into. The door is the star: put it in the middle of the first picture, closer.
- **Time leaves marks:** the trees are black here too, and at 65 years nothing on the house, car or bridge looks old from that far. Closer, half new and half old side by side in the first picture.
- **Film camera:** a brown empty road says nothing. A subject worth filming and a clear before and after.
- **Live light, a shadow for every light:** good at High. On the phone level live light shows a bare street: choose a place there where one lamp visibly colours a wall.
- **Surfaces with real depth:** the cobbles and the bark are good. The car behind them stands without glass or paint; take it away or finish it.
- All: the panel covers the best corner of the picture. Use the shared frame of the other feature pages.

Use what the engine has: trees, sky, weather and snow from `main`, not boxes of your own.

**Job 287, after 277: the first five Compare pages.** The Studio agent built the frame (`feat/quality-compare`) and writes the one command to type in `docs/roadmap/feature-compare.md`. Take the pictures and numbers on the P1000 with r188 and commit them. They go into 114.

**Order: 269, 277, 287, 279, 286, 281, 272, 263, 273, 274, 275, 276.**

## 2026-12-31 · Job 269 seen: 162 to 120 pipelines, 4.27 to 1.80 million characters. Thank you. Next: 277

Both targets met, and with a picture for each pass. I review `feat/lean-shaders` for release 113.

**Before I can take it in, one thing:** it starts from rc.111, and its shader book was recorded there. Merge `wip/release-113` (`a2c560cd`) into it, run `npm run test:curbside:shaders`, and write the book again if one town misses a shader. Release 113 also has Curbside 0.118.1: an iPhone lost its graphics on the way to the third town because the first was still in memory (`src/webgpu/game/worldSlot.ts`, `examples/curbside-city/crossingRuntime.ts`). Keep those changes as they are. Then two pictures beside each other for each of the six towns, by day and by night, phone level, before and after your change: the City alone doesn't show what lean materials do to snow, sand or the port.

**Order after that: 277 (three.js r188), 279 (hot roads, lit rain, drying streets), 281 (surface contest), 272, 263, 273, 274, 275, 276.** 281 has moved up: the Studio agent's entries and the five ages are done (`feat/six-hundred-years`, `docs/roadmap/valley/`), and only yours is missing. Same six surfaces, same sheet, your sets as C. Don't read `key.md` before yours are made.

**With 277, look at these again, they reach into r186's insides:** `worldSlot.ts` (`_geometryDisposeListeners`, `MaterialNode.getCache`, `Textures.get().bindGroups`), `worldSwap.ts`, `core/quietFrames.ts`. If r188 mended one of them itself, take ours out and say so.

## 2026-12-31 · rc.111 is on `main`: start 269 now. Order: 269, 277, 279, 272, 263, 273, 274, 275, 276

- **rc.111 is on `main`** (`8bd057a8`), so **Job 269** (`feat/lean-shaders`) can begin. Your analysis is excellent: the street light PBR family is 74 % of it all. It is the most important job on the list, because the owner waits about 100 seconds at the first start.
- **Added 00:30: push what you have of 269 now**, unfinished as it is, to `feat/lean-shaders` (a commit for each pass from here on). Seven passes over 80 files lie only on your machine, and its server has just restarted. Then a small table in your status: characters and pipelines for the City before and after each pass, and whether the pictures still match.
- **Job 271 seen as finished, thank you.** One thing left on it: `live-light` on High has a p95 of 375 ms in the first frames. Warm those shaders behind the loading picture, on the same branch.
- **Job 281 · Surface contest, small, for a pause between two big jobs, never before 269 and 277** (`feat/surfaces-gemini`). The owner wants your picture tool to make textures for the engine's photorealistic demo (`docs/roadmap/six-hundred-years.md` on `wip/release-113`). Make six surfaces, each two by two meters: lime plaster over laths with cracks, dry stone wall with moss, muddy path with hoof prints, old oak planks of a door, sooty brick of 1900, wet cobbles. Each as a finished set of 2,048 pixels (color without painted light or shadow, height, normal, roughness, hollows), without a seam and with nothing that catches the eye when it repeats four by four. Keep the tool, date and words beside each file. The Studio agent makes the same six with its own tool and compares all of them; you only push yours.
- **Jobs 280 (Compare tab) and 278 (smaller models and textures) go to the Studio agent.** Don't start them. When its branch `feat/quality-compare` says it is ready, run `npm run features:compare` on the P1000 for the five first pages, and for all pages after r188.

## 2026-12-30 · Job 280 added: compare the quality levels. Order: 269, 280, 271, 277, 278, 279, 272, 263, 273, 274, 275, 276

**Job 280 · Quality levels side by side, with their cost** (`feat/quality-compare`, from the newest `main`). The owner's words: comparison images of each quality level for each engine feature, and easy performance numbers. It comes before the seven pages (271), so they get it from the start.

1. **A third tab, "Compare", in the shared frame** (`examples/features/shell.ts`; 39 of the 50 pages use it, bring the others along where it is simple).
   - Two pictures of the same moment under a line you drag, and a choice for each side: Phone, Low, Medium, High, Ultra, and **Off** where the feature can be switched off. Double tap or a button for full screen, a second one to zoom on a detail. Works with a finger at 390 px and with the keyboard. A level that looks the same as its neighbour says so.
   - Under it a small table, one row for each level: frame time of the graphics card, frame time of the processor, draws, triangles, graphics memory, shaders to compile and their time. The feature's own share is **on minus off**, not the whole page. A plain word beside it: light, medium, heavy.
   - In small print: which machine, resolution, date, engine version. **A number that wasn't measured stays empty.** None of our numbers come from a phone; say so there.
2. **"Test on this device"**: a button that runs each level for about five seconds with a warm-up, on and off, and fills a second table with the visitor's own numbers. It can be stopped, survives a level the device can't do, says when the device throttled or the tab was hidden, and has one button to copy the result as text. The levels run one after another in the page, and one reload for each level if that is what it takes. Nothing is sent anywhere.
3. **One command makes it all**: `npm run features:compare -- --page=fur` (and all of them). Same camera, same seed, frozen time, same size; writes WebP pictures and one small JSON for each page. Pictures load only when the tab is opened. Aim for 150 KB a picture and at most 25 MB for the whole site; the games and installed apps don't download them.
4. **A page over all**: the catalog gets a sortable table, what each feature costs on each level, so the owner sees at a glance what is cheap and what isn't.
5. **First five pages:** open water, grass, fur, volumetric fire, clustered lights. Send pictures of the tab at phone and desktop size, then go on with 271. **All pages in one run after r188 (277)**, because every number changes with it.
6. A page where two levels look alike or a high level costs much for little: put it on a list in your report. That is what the comparison is for.

## 2026-12-30 · Job 278 now covers textures too; Job 279 added: three cheap extras, the owner says yes. Order: 269, 271, 277, 278, 279, 272, 263, 273, 274, 275, 276

**Job 279 · Hot roads, lit rain, drying streets** (`feat/road-extras`, from `main` once r188 is on it). Each lives in the engine with its own switch and a place on a feature page, then goes into Curbside; the rain also into Storm Rescue. This is the one approved exception to "no game work".
1. **Shimmer on hot roads.** A false wet shine far down the road when the sun is high and the ground dry and warm. It is painted by the road's own material from the angle and distance of the view: no copy of the picture, no extra pass. It fades before you reach it, and never shows in rain, snow, at night or from the high camera.
2. **Rain and dust lit by headlights.** Drops and specks that are drawn already get brighter inside the cone of a headlight. No new particles, no new draw. The cones come from the headlights the game has; start with the nearest two on a phone. Fog and the halos of the lamps must not add up to white.
3. **Streets that dry in patches.** One dryness value per place: the lines of the tires first, then open road, then the shade, gutters and puddles last, over some minutes, and wet again the other way round. Start from `wetGround` in `src/webgpu/materials/wetGround.ts` and Curbside's `streetMaterials.ts`. Reflections follow the same value.
- **Every road shader changes, so this must not bring the stutter back:** measure the characters of shader code before and after against Job 269's, write Curbside's book of shaders again, `npm run test:curbside:shaders` green, nothing compiled while driving on the slowed-down phone. What costs too much there stays for High and Ultra; say which.
- P1000 time of each alone, on and off. Budgets are not raised.
- **Pictures first:** before and after of each, from behind the car and from above, on phone tier and High, in your report. They go to the owner before anything goes into a game release.

## 2026-12-30 · Job 278 added: the games' models made smaller. Order: 269, 271, 277, 278, 272, 263, 273, 274, 275, 276

**Job 278 · Smaller models** (`feat/small-models`, after r188). The owner asked for it early on and it was left behind. The asset pipeline (rc.112) can compress; none of the 90 GLB files under `examples/public/assets` (27 MB) is compressed.
- Table first: size, triangles, texture share and which game loads each. Start with what Curbside loads on a phone before the first picture.
- Same picture (visual tests on both renderers) and no visible steps close by. Time to unpack counts too: measured on the slowed-down phone, download plus unpacking must be shorter than today, otherwise the file stays as it is.
- **Textures too (added the same evening, the owner asked):** the texture half of the pipeline (KTX2) isn't installed. Check the encoder's licence and size, add it as a development tool only, then try it on the 103 WebP, JPEG and PNG pictures (22 MB) and the pictures inside models. KTX2 can be larger to download than WebP while it takes far less graphics memory: list both numbers and pick for each picture. Normal maps and faces get a close look for blocks.
- The decoder loads once and only where needed, and works offline in the installed apps. Credits and licences stay with the files.

## 2026-12-30 · three.js r188: the owner says go. Order: 269, 271, 277, 272, 263, 273, 274, 275, 276

**Job 277 moves up**, right after the seven pages, because HDR (272) and the dense scenery (263) build on three's insides and shouldn't be made twice.

`feat/three-188`, from the newest `main`, and nothing else on the branch:
1. Read the release notes and migration guide of r187 and r188. Then a list of every place where we reach into three's insides or mend it (search for `backend`, `_nodes`, `getRenderCacheKey`, `sharedPipelines`, `keptPipelines`, `installGpuLeakWorkarounds`, `lateLinks`, `shaderBook`): still needed, changed, or fixed by three itself. Take out what three mends now.
2. `three` and `@types/three` together, exact versions, also in the peer range, the starter, the docs and what Studio publishes.
3. Every picture of `npm run test:visual` on both renderers. A changed picture needs its reason; no limit is raised to get green.
4. All games, all feature pages, Studio: no error, no warning that wasn't there. P1000 times and compile times for the City, the night drive, the planet and Storm Rescue, before and after, and download size.
5. Curbside's shader book is written again (every shader changes) and `npm run test:curbside:shaders` is green.
6. If r188 makes something worse on the phone, stop and say what; a newer patch release or a mend of ours decides then.
Mơ stays on its engine version until this is on `main`.

## 2026-12-30 · ENGINE FIRST: Jobs 269, 271 to 277. Mơ and the night drive rest

**The owner's word, December 30: complete and ship everything that was asked of the engine, before any more work on games.** Only Curbside's trouble on the iPhone goes on. The whole list, with branches: `docs/roadmap/requested-features.md` on `wip/release-112`. This order replaces every earlier one.

**Finished means:** one branch per job from the newest `main`, merged cleanly, typecheck, tests, `npm run build`, `test:package`, `api`, `docs:sync` green; a page in the catalog (or a place in Studio) that is good within ten seconds, in a phone's size too; what is only a trial says so on the page; one table of cost on phone and High; the line in `requested-features.md` changed. No version numbers. If something isn't worth shipping, say so with numbers: that finishes it too. **Old branches are read and brought over, not begun again.**

**Paused, push what you have and leave it:** 266, 267 (Mơ), 270 (night drive). **268b falls away:** I have merged your bundle and Studio's onto rc.111 as `wip/release-112`.

**Job 269 · Half the shader code** (`feat/lean-shaders`): first, as written. It is part of Curbside's trouble on the iPhone.

**Job 271 · Seven pages** · `feat/six-pages`. On `main` are `liveLight`, `manyShadows`, `portals`, `glass`, `deepSurfaces`, `weathering` and `filmCamera`, but their pages stayed on `feat/live-light`, `feat/many-shadows`, `feat/portals`, `feat/glass`, `feat/deep-surfaces`, `feat/weathering`, `feat/film-camera`, so nobody can try them. Bring the pages over, with real surroundings (the evening street, the furnished rooms, the town) in place of gray boxes, and a switch for before and after. Push after each page.

**Job 272 · HDR on screen** · `feat/hdr-screen`. The plan is `docs/roadmap/hdr-on-screen.md` on `wip/hdr`, with a test page. Build sections 4.1 to 4.6: the engine's part, then the setting "Brighter lights (HDR)" Off, Soft, Full in Curbside and Storm Rescue, shown only where it is possible. **Default Off** until the owner has judged it. With Off the picture stays the same byte for byte.

**Job 273 · One person out of five branches** · `feat/people-3`. The owner chose the woman of `feat/studio-person-2`; build on her and change nothing about her looks without need. Give her the measured body (`feat/measured-body`), the hair (`feat/strand-hair`, `feat/face-close`: strands near, ribbons, then locks), the skin of `feat/people-2` and the best clothes of `feat/clothes`, `feat/person-wardrobe` and `feat/worn-cloth`. Always clothed, natural, nobody's portrait. One page: near, walking, in wind. Phone 12,000 triangles. The Studio agent makes three more people afterwards.

**Job 274 · Ray tracing** · `feat/rt-page`, from `feat/rt-trial` (your Job 97). A page for WebGPU on strong computers: reflections and one soft shadow in a street, beside what we have, with times. Then one sentence: worth it for Curbside's Ultra or not.

**Job 275 · The next town on another core** · `feat/town-core`. Compare `feat/town-worker` and `feat/town-beside` with today's small steps: longest frame and time until ready, City to Port Sterling, phone tier. Bring it in only if it is clearly better.

**Job 276 · Water that keeps its height** (liquids page, when thrown about) · `feat/liquids-volume`.

**Job 277 · three.js r188** · `feat/three-188`, last, on its own. Every picture of `npm run test:visual` compared, all games and pages on both renderers, download size, compile times. Then the dense scenery (Job 263, `feat/dense-lab`) as a page of its own on it.

## 2026-12-30 · Job 268 seen, thank you; order now: 266, 267, 269, 268b, 270

`feat/engine-train-gpu-3` (`565be443`) is what I asked for, with an honest table. It lands in rc.112, after rc.111 (now in the full test; it already has 251 and 252, night drive changes in `trafficLights.ts`, `roadsideInstancer.ts`, `nightShader.ts`, and a new shader book).

**Job 268b** · when rc.111 is on `main`: merge it into the train, solve `examples/night-drive/*`, and write Curbside's shader book again if a shader changed. Then see that `npm run test:curbside:shaders` passes. Leave out of the player's download what has no use yet (`dense-geometry` waits for the three.js upgrade).

**New in the engine:** `stopQuickTapZoom()` (`src/input/gestures.ts`). Tapping fast on an iPhone zoomed the page. `InputManager.attach` calls it, and `vite.config.ts` puts it on every example page. A page with a build of its own calls it once.

## 2026-12-30 · Curbside on the iPhone: smaller shaders (Job 269, before 268), and a rule

A fresh report from the owner's iPhone (Curbside 0.117.0, phone, WebGPU): still seconds without a picture on the way to Port Sterling, 4,150 ms for `curbside-paving-walks`, 3,036 `container-detail`, 2,740 `curbside-island-walls`, 2,641 `curbside-island-ground`, 2,110 `~port-sterling`. The cause: exactly these five had changed since the shader book was written on Dec 29. **Rule from now on: whoever changes a shader Curbside draws writes `examples/public/assets/curbside/shaders/phone.json` again** (`docs/roadmap/curbside-travel.md`; it can be written in two parts at the same time now). `npm run test:curbside:shaders` fails when a large one is missing. The book is written again for rc.111, which also has your 251 and 252: leave those two out of Job 268.

**Job 269 · Half the shader code** · engine `feat/lean-shaders`, from `main` once rc.111 is there. The first start is long too: the City asks for 159 pipelines with 4.2 million characters of WGSL, and that iPhone needs 0.03 to 0.05 ms a character, one after the other. By that count alone it could be minutes the first time after an update.
1. A table of the 20 heaviest on the phone tier: characters, and what they are made of (city light, lamps, wet, see-through cut, lift, noise, fog...).
2. Take out what a phone does not show: code behind switches that are fixed on that tier, the same noise or lamp loop written several times (one WGSL function instead), pipelines that differ only in numbers.
3. Goal: at most 2.1 million characters and 120 pipelines for the City, the same picture (`npm run test:visual`), GPU time per frame no higher.
4. Then write the book again and run `node scripts/curbside-beach.mjs --map=city --cross=sterling --hold=0.03 --budget`.
High and Ultra stay as they are unless it costs nothing.

**After 268 · Job 270 · A forest to the horizon in the night drive** · the trees reach 900 m on a phone and 1,600 m on High in rc.111 (`examples/night-drive/world/sight.ts`, with a dithered change of models). Beyond that: baked pictures of groups of trees on the real hills, to the edge of sight, at most 4 more draws and 0.3 ms on the P1000, nothing popping up at 75 mph.

## 2026-12-30 · docs/dreams.md is on main now; then bundle the finished engine work (Job 268)

[docs/dreams.md](https://github.com/pydron-bot/mo-game/blob/main/docs/dreams.md) is on mo-game main (`f4d78bd5`, Mơ 0.14.1). Merge main into `feat/dream-player`; where it differs from these notes, the page counts. **Jobs 266 and 267 stay first.**

**One change to your rooms:** I took the list "zone visible from zone" out again. Walls in front of Ella fold away, so one looks past them: from the garage the refrigerator wall at the end of the hall was missing and the sky showed. A zone is now left out only when it is outside the camera's view. Phone: 155,000 triangles and 98 draws in the garage, 107,000 upstairs. If you want the rest back, it must be measured against the picture with everything drawn, at every spot of a 1 m grid.

**Job 268 · One branch with all of it**, after 267 · engine `feat/engine-train-gpu-3`, from the newest `origin/main`: `finish-world-roads`, `engine-comparison`, `j253-night-drive-polish`, `motion-matching`, `dense-geometry`, `online-rooms`, `profiler-recordings`, `asset-pipeline`, `j252-crossing`, `j251-phone-boot`, `motion-detail`. Merge one by one, solve conflicts, then the whole test suite, typecheck, `npm run build`, `test:package`, `api`, `docs:sync` and a build of the examples on the merged result.
- `examples/night-drive/main.ts` has a loading bar now (`loadStep`, `loadDone`): keep its steps when you merge 253.
- `online-rooms` stays local: no public server without the owner's word.
- One table at the end: what it changes for a player, measured before and after on phone and High, download size, what is unfinished. Leave out what does not clearly win and say why. No version change; I do that.

## 2026-12-30 · NEW DIRECTION FOR MƠ: stories, not fights

**The owner has decided:** the dreams are no longer a rogue-lite. The players it is made for did not enjoy the fights. A dream is now a small story made of **scenes, puzzles and short films**. Read [docs/dreams.md](https://github.com/pydron-bot/mo-game/blob/main/docs/dreams.md) first.

**Stop all work on fights, enemies, weapons, gifts and balance, now.** Your train `feat/mo-train-gpu-3` (`07aa7af4`) is tested and goes out as Mơ 0.14.1: rooms drawn one by one, sound in space, glass, snow, hair, the warmed passage. Thank you, that was exactly right. Market and kitchen stay as places for later dreams; their enemies do not.

**Job 266 · A player for dreams** · mo-game `feat/dream-player`, from main. **This comes before everything else in your list.**
- `src/dreams/`: a dream is a document, a list of steps: `film`, `walk`, `listen`, `sort`, `join`, `draw`, `fold`, `say`. Pure data and pure rules with tests, no Three.js in them, beside the old `MoSim` and not inside it. Each step knows when it is done, saves, and has three hints (she looks there after 20 s, a gold line after 45, an offer to do it for her after 90).
- No enemies, no health, no attack buttons, no weapon in her hands. The screen shows only Pause, a small *hint* button and, when useful, one round button with a picture. Walking is by thumb or by tapping where to go.
- The two lights stay beside her for the whole dream, light the way, and are never a tool, a hint or a reward.
- Any dream can be started again from the notebook, and from any step with `?dream=pond&step=2`.
- The old fight stays in the code for now, reachable only with `?fight`. *Sleep* opens the new pond as soon as Job 267 is good; until then nothing changes for players.

**Job 267 · The Moon Pond, playable** · same branch or the next. Exactly the table "Dream 1 in detail". Plain shapes first until it feels good, then the look.
1. **The leaves:** she stands still, sound and color sink, lily leaves hum, each with its note in the engine's music clock. Tap a leaf, she steps or hops there. The right way sounds like the spoon: tap · tap · · tap. A wrong leaf dips, she wobbles with her arms out, the frog looks offended. Nothing starts again.
2. **The moon:** five pieces float; drag to move, a second finger or the wheel to turn, and they also turn by themselves when near, so that one finger is enough. They snap when the gold veins meet. Each piece lights a part of the pond.
3. **The puppet:** the player draws on a sheet of paper; `experimental/drawings` makes it a puppet with an ink edge that hops into the water and takes part in the film. Any drawing is right, also a single dot. Keep it for the refrigerator at home.
- The films come from the Studio agent (Job 113). Until then hold a still picture with the line of text.
- Measure as always: phone 60 fps, at most 110 draws and 150,000 triangles, nothing compiled while playing, WebGPU and WebGL 2. Send a film strip of every step at 844 × 390, and say honestly which step is not fun yet.

After that: 257, 258, 251, 252, 253, 260 to 265. Dreams 2 to 5 wait for the owner's word.

## 2026-12-30 · Job 249 is out in Mơ 0.14.0, engine rc.108 is live

**Mơ 0.14.0 is on mo-game main (`ca84f2f0`)** with your whole train: wet-ink passage, crayon friends, paper boats, joyful fights. `engineCommit` is now `de41734d` (engine main, 9.0.0-rc.108, live). Please branch from there and pin to engine main, not to a train branch.

**Your engine train (Job 248, `cb90fdce`)** is in the full test now, for rc.109. Read and seen: near street furniture, ramp posts, weathered steel, sea fast path. Your honest note on the frozen transforms is right: 151 to 138 samples is not worth much. Keep it opt-in, and do not spend more time on it.

**Small one first · with Job 259:** falling asleep builds **9 new pipelines** on WebGPU in the middle of the passage (`compiledAfterStart` 0 at home, 9 right after Sleep; phone WebGL 2 stays at 0). Warm them while the house stands still, so that the first night is as smooth as the second. While the ink runs, the dream should wait: she can be moved and hit before the player sees her. Hold the simulation and the hints until the passage is about 70 percent done.

Then on as written: 257 (comparison with official docs), 258 (detail that follows speed, loading ahead first), 259 (Mơ on engine features, rooms drawn one by one), the rest of 250 to 256, 260 to 265. I saw `feat/j250-market-kitchen` and `feat/j254-hair-motion` arrive. Bring them as one train, merged with main, with pictures.

## 2026-12-30 · Jobs 257 to 265: engine comparison, detail that follows speed, Mơ on engine features

Seen: `feat/engine-train-gpu-2` at `cb90fdce`. Thank you, I test it once rc.108 is on main. **New order: finish what is in your hands, then 249, 257, 258, 259, then the rest of 250 to 256 and 260 to 265 as you see fit.** The rules stand: own branches, tests after each step, report branch, commit, pictures and honest limits.

**mo-game main is `b326ccce` (0.13.1): merge it before Job 249.** New house pieces (`src/house/pieces.ts`, `cars.ts`), Dad at the left end of the kitchen table, Nana and Paps a step back on day 3 (`family.ts`), no brown rim around people (`ink.ts` and the three `model.ts`), and a password before the page loads (`src/gate.ts`). On localhost the door stands open; `?gate` closes it for a test. Do not write the password into any file, commit or report. In these files main wins.

**Job 257 · Our engine beside Unreal, Unity and Godot** · `feat/engine-comparison`, `docs/roadmap/engine-comparison.md`. The owner asked for a direct comparison and then the ten features that matter most. Take each engine's current official documentation, note version and date, and link the page for each claim. One table by area: rendering, lighting, animation, physics, AI, sound, interface, scripting, networking, content, tools, platforms. For ours write "yes", "half" or "no" with the file that proves it. Playable proof counts, a test scene is "half". My choice of ten, to be corrected by what you find:
  1. logic without code, 2. animation graph and blend spaces, 3. menus and HUD, 4. languages, 5. faces that act (Studio agent, its Jobs 108 to 112);
  6. asset pipeline, 7. profiler with recordings, 8. playing together over the internet, 9. very dense geometry, 10. motion matching (yours, Jobs 260 to 264).
  Runners-up: WebXR, app-store packages, layered materials. If the table shows that one of them matters more, say so before you build.

**Job 258 · Detail that follows speed** · `feat/motion-detail`, with `docs/roadmap/motion-detail.md`. Wish of the owner, four parts. Check first what is there: `gpuGovernor.ts`, `gamePipeline.ts` (`setPixelRatio`), `distantShading.ts`, `post/vrs.ts`.
  - **a · Loading ahead (first, it helps the phone most).** Choose and order what is loaded, decoded, uploaded and compiled by where the camera will be in 1, 3 and 8 seconds, from velocity and the road ahead, with braking and turning around handled. Curbside's crossings and the night drive are the test. Measure the longest frame and what was not ready in time.
  - **b · Lower resolution during fast turns.** Driven by the camera's turning speed, with a quick drop, a short hold and a slow return. `setPixelRatio` makes new targets and would cost more than it saves, so draw into a part of fixed targets. Text and HUD stay sharp. Offer it as a setting, and leave it off where the frame already fits.
  - **c · Coarser shading where the picture moves fast.** Browsers offer no variable rate shading, neither WebGPU nor WebGL 2, and `docs/archive/engine/OPTIMIZATION_BACKLOG.md` says of our software version that it adds a pass and saves no shading. So save real work: a small map of the largest motion per tile decides where clouds, reflections, ambient shade, water and shadows' filtering run at half or quarter rate or with fewer samples. The car or person the player follows, bright edges and signs stay at full rate. If a browser offers real shading rates one day, the same map drives them.
  - **d · Simpler shapes during fast turns.** The owner names the danger himself: everything snapping back at once. So only a bias on the existing `lodBias`, only above a high turning speed, and on the way back a few objects per frame, nearest to the center first. Expect little. Keep it only if it measurably saves time.
  - Compare each part alone, on and off, on the P1000 and the slowed-down phone, with video of the return to rest. What does not pay goes out again.

**Job 259 · Mơ on engine features** · mo-game `feat/mo-on-engine`. The owner wants Mơ to use as much of the engine as makes sense. It uses today: the game pipeline, input and touch, mixer and procedural music, music clock, saves, flow field, humanoid rig, fabric and worn cloth, acted scenes, stylized rim, offline. By hand, although the engine has it, or not used at all:
  - **Rooms:** each floor is a few large meshes, so the whole floor is drawn from every spot: 147,000 to 154,000 triangles downstairs on a phone, about 107,000 upstairs. Split by room and draw only rooms the camera can see. The view through walls must still work. This pays for everything below.
  - **Fur** (`experimental/fur`) for the rainbow dumpling and the two blankets, on High; today's locks stay on the phone.
  - **Live light** for the trees, the fireplace, the fish tanks and evening rooms; **glass** for windows and tanks; **water** in the tanks with a few fish as a **flock**.
  - **Snow and frost** outside the windows, **effects system** for steam, sparks and dust.
  - **Places in sound:** the music box, the washer, the tanks, the oven and voices of toys come from where they stand, muffled behind walls.
  - **Navigation:** one walking map from the engine in place of `geometry.ts`'s own, only if every test for solid things still passes.
  - Hair that moves is Job 254.
  One change at a time, each with before and after in picture, draws, triangles and frame time on phone and High. Leave out what the eye does not see. Pictures on the walls stay without words or faces. The quiet corner upstairs stays as it is.

**Job 260 · Asset pipeline** · `feat/asset-pipeline`: one command and one Studio button that turn any GLB into game files: meshopt, KTX2, levels of detail, checks against a budget, a report of what was saved. Prove it on Curbside's start.
**Job 261 · Profiler with recordings** · `feat/profiler-recordings`: the player taps Record on the phone, and Studio opens the file as a time line: frame parts, stalls, compiles, uploads, memory, downloads. The owner sends such reports often, so it must be simple.
**Job 262 · Playing together** · `feat/online-rooms`: `experimental/net` has replication but no way to connect. Direct connection between browsers with a short room code. A paid or public server only after the owner has agreed; show it between two local windows first.
**Job 263 · Very dense geometry** · continue the triangle cluster trial only as far as three.js r186 allows, and write down what waits for r188. The upgrade itself waits for the owner's word.
**Job 264 · Motion matching** · `feat/motion-matching`: choose the next movement by pose and path for a walking person, beside today's state machine, with a cost for 1 and 50 people. Only movement data whose license allows it.
**Job 265 · Second look at Job 257's table** once 260 to 264 are done: what is still missing, in order.

## 2026-12-30 · Jobs 237 to 247 seen, thank you; Jobs 248 to 256: keep going without waiting

Mơ 0.12.0 (`90fb2437`) is on main with your train. The engine's rc.108 (`wip/release-108`, `c55c512f`) holds your engine train and goes to main as soon as its tests pass. **A memory leak held it back, and it is worth knowing:** each sky had its own worker, and a running worker keeps everything its `onmessage` reaches. Curbside leaves a town without disposing its sky, so each crossing kept a whole town, about 32 MB. All skies share one worker now, and it holds on to a sky only while its answer is out. Whatever you give a worker, a timer or a window listener: do not let it reach the scene. `node scripts/travel-probe.mjs --size=320x180 --own --save --menu --laps=2 --route=city,lowkey,city` shows it in two and a half minutes (after `npm run build:demo`).

The rules of the last queue stand: own branches only, one job after the other, report branch, commit, pictures and honest limits.

1. **Job 248 · Engine train 2** · `feat/engine-train-gpu-2`, from `wip/release-108`, or from `origin/main` once that says rc.108. Bring together `feat/street-furniture`, `feat/j240-wow-curbside-night`, `feat/j243-night-drive-ramps`, `feat/j245-iphone-perf`, `feat/j247-static-transforms`, with the tests after each.
   - Of Job 245, take the storm sea only. The sky is worked out in the worker now, so the wider steps of the sun are not needed: they would make dusk move in visible jumps. Prove with a test that the sea's height has no step where the second pass is left out (damping 0.25): boats and swimmers stand on it.
   - Job 247 saved little by your own measurement. Keep it only if it saves at least half a millisecond on the slowed-down phone in one of the three places. If not, leave it out and say so.
   - Then measure the three places of Job 245 again, before and after the whole train.
2. **Job 249 · Mơ train 2** · mo-game `feat/mo-train-gpu-2`, from main (`90fb2437`). Merge `feat/christmas-memory` (`a9aba02a`, it contains `feat/family-life`), then `feat/j241-mo-engine-features` and `feat/j242-joyful-fights`. Play all rooms and one whole evening at home on phone size and on High. The Christmas memory stays what the owner asked for: a generic room, softly blurred, a tight picture of Ella and Grandma with Mom and Dad near. The two lights are never part of a fight. No text, name or scene that the plan does not have.
3. **Job 250 · Market and Giant Kitchen**: both rooms exist but are not in the run (`DEMO_ROOM_ORDER`) and nothing in them is a danger yet. Finish them to the level of the water puppet stage: their own enemies' moves, one idea for the ground, music and light. Offer them as an alternative to an existing level, so that two runs differ. Do not switch them on in the run: send video frames first.
4. **Job 251 · Curbside's start on a phone**: where do the seconds go from the tap to driving, first visit and second? Take away the largest two, with before and after.
5. **Job 252 · Crossing between towns, once more**: the longest moment without a new picture is still about 0.4 s for the player and more at the changeover. Find what blocks there on the slowed-down phone and cut it into pieces.
6. **Job 253 · Two rows of Job 243's table**: from the night drive's list of what is missing, build the two that one notices most.
7. **Job 254 · Hair that moves** for Mơ's people: a light swing of the ends when Ella runs, stops and turns, calm at rest, at no cost one can measure on a phone. Her silhouette at rest must not change.
8. **Job 255 · Second look at Job 244**: which of the resting engine agent's branches are worth finishing, each with one sentence and one picture, then finish the best one.
9. **Job 256 · Your own choice**, as in Job 247, but measure the gain before you build the whole.

## 2026-12-30 · New queue, Jobs 237 to 247: keep going without waiting

Your status says the notes were "still `bd190929`". They have moved on several times since, so **fetch `wip/tether-notes` again before every job.** Jobs 226 to 236: thank you, that is a lot of good work, and I have not reviewed it yet. So that it lands quickly, the first two jobs bundle it.

Rules as always: own branches only, never `main`; no force push; no loosened tests or budgets; push after every step; report branch, commit, pictures and honest limits. Curbside on a phone: at most 165 draws and 310,000 triangles, 0 pipelines compiled in play.

**First**

1. **Job 237 · One branch for Mơ** · mo-game `feat/mo-train-gpu`, from main (`4698a30c`, 0.11.0). Merge `feat/j226-touch-2`, `feat/j225-level3`, `feat/j225-levels-4-5`. Where they meet 0.10.1 and 0.11.0, main wins on: solid things (`docs/house.json`, `tests/moHouseSolid.test.ts`), Ella coming to rest, her level head, the two lights and the low camera at home. Then play all five levels and the house from title to end on phone size and on High. For every level: draws, triangles, median and p95 frame time, pipelines compiled in play, and one picture at the start, in a fight and after it. The lights must be gone during every fight.
2. **Job 238 · One branch for the engine** · `feat/engine-train-gpu`, from the newest `origin/main`. Merge, one by one with the tests after each: `fix/ultra-resize-compiles`, `fix/old-picture-faults`, `feat/worker-offload`, `feat/fire-smoke-main`, `feat/grass-testlake-main`, `feat/living-drawings`, `feat/paper`, `feat/dream-passage`, `feat/j232-wow-in-games`. If one of them does not hold up, leave it out and say so. No version bump. Every exported function needs a direct test or an entry in `scripts/learning/examples.mjs`; run `api`, `docs:sync`, `test:package` and `typecheck`.

**Then**

3. **Job 239 · Better street furniture in Curbside** · `feat/street-furniture`. A wish of the owner, who found https://horrd.com/assets: all CC0, `https://horrd.com/assets/catalog.json` has the checksum of every file, at most 100 downloads a day. What I found out:
   - Curbside's props are merged boxes of about 10 triangles with vertex colors (`props.glb`, `src/world/propInstancer.ts`). Six models match their places and sizes: `horrd-atlas-c0001` parking meter → `parking_meter`, `universal-city-h205` dumpster → `dumpster`, `h415` vending machine → `vending_machine`, `h432` bench → `bench`, `h456` litter bin → `trash_bin`, `h206` wheelie bin → `recycling_bin`. I rendered the real files: they are as good as their previews. The bus shelter `h181` is good too, but its glass needs a plan.
   - They have 25,000 to 83,000 triangles and up to 48 textures each. Never ship them as they are. In Blender: remove small hidden parts and bolts, simplify to roughly 600 to 1,500 triangles, unwrap, and bake color, normal, roughness and shade into **one shared atlas** for all of them (1024 on phones, 2048 above). Keep the bottles in the vending machine and the dials of the meter as texture.
   - Show the fine model only near the camera, about 25 to 40 m, and today's plain one beyond, without a visible jump. Things that cars knock over must fly and lie there as the fine model too (`knock`, `beginDynamic` … `endDynamic`). Colliders and places stay. Let the vending machine glow a little at night.
   - No lettering that names a real or invented brand on what we ship. Paint our own neutral labels.
   - Show: the same street corner before and after, by day and at night, phone and High, with draws, triangles, frame time, download size and texture memory. Keep it only if phones stay within budget. Credit Horrd in `ASSETS_CREDITS.md` although CC0 does not ask for it.
   - If it wins, propose the next ten pieces before building them.
4. **Job 240 · The rest of Job 232**: the wow features in real places in Curbside and in the night drive, one place each, with before and after.
5. **Job 241 · The five engine features inside Mơ** · from your Mơ branch of Job 237, pinned to your engine branch of Job 238: her drawings come alive in a dream, a beaten trouble folds into a paper boat and floats away, and she falls asleep and wakes without a cut. During the change the two lights are what stays in the picture.
6. **Job 242 · Fights that feel wonderful** in all five levels: clear warnings before each enemy strikes, weight in every hit, dodge and landing, enemies that move with character, a grand moment for the special. Joyful and musical, nothing taken from an existing film or show. A child of eight plays and watches this: no blood, no horror. Judge it from video frames, not from single pictures.
7. **Job 243 · The night drive against the owner's wish list**: true distance St. Louis to Springfield, no loading, ramps one can take, at least 15 kinds of vehicles from motorcycle to semi, real interiors in first person, believable road signs and made-up advertisements, realistic light, steering and traffic. Write a table: there, half there, missing. Then build what is missing, the most visible first.
8. **Job 244 · Unfinished branches of the engine agent, which is resting**: `feat/lively-faces-2`, `feat/live-light`, `feat/film-camera`, `feat/world-roads`, `feat/living-sound`, `feat/listening-mix`. Look at each, bring the good ones up to date on branches of your own named `feat/finish-…`, and say plainly which ones are not worth it.
9. **Job 245 · Curbside on an iPhone**: the start still takes long and crossing between towns still stutters now and then. Profile a throttled phone at the ridge crossing, in Port Sterling and at the City's beach. Fix the largest cause each time, with before and after.
10. **Job 246 · A second pair of eyes for Studio**: when `feat/mo-train-studio` and `feat/engine-train-studio` exist, play and measure them on your card, and write down what you see. Do not change them.
11. **Job 247 · Your own choice**: the engine feature that would make the games look or run most clearly better. Say why in three sentences, then build it.

## 2026-12-30 · Mơ 0.11.0 is on main (4698a30c): merge it before your next push

Order of jobs unchanged.

- **Two lights keep Ella company** (`src/people/lights`): her little sister as a pearl with petal wings, Grandpa as a star lantern. Read "The two lights" in `docs/plan.md`. At home in the evening; in a dream until the fight starts and after it is over. **Never make them part of a fight:** nothing hits them, they hit nobody, give no strength, are no reward. They do not speak. Write no line about them.
- **At rest Ella holds her head level.** The owner noticed that she kept it cocked to one side: standing still used `upwardGlance`, whose lean is never below ten degrees. `applyLook` now uses `restingGlance` (`child/gestures.ts`). Do not bring a steady tilt back.
- For Job 229 (falling asleep without a cut): the two lights are what stays in the picture on the way into the dream and back. `renderer.lightsStats()` tells where they are.

## 2026-12-30 · Mơ 0.10.1 is on main (9209074c): merge it before your next push

The owner played 0.10.0 on an iPhone. What changed, and what it means for Job 226 batch 2 and the levels:

- **Everything drawn must be solid.** `tests/moHouseSolid.test.ts` compares all that is drawn between 0.2 and 1 m with every spot she can reach. New things must pass it. When only a part of a thing is in the way, give its row in `docs/house.json` a `solid` box.
- The dining chairs are rows of their own (`dining chair`), pushed under the table.
- **No altar cabinet:** it was our invention, the real room has none. Take facts about the house only from `docs/house.json` and `docs/house.md`.
- She takes a last short step when the player lets go and then rests on both feet (`stand` in `src/people/child/perform.ts`). Every new move must begin and end there without a jump.
- The lap clock is hidden unless `houseRiding` in `src/main.ts` is true. When you build the ride on the scooter, set it while she rides.
- **A held button must let go.** On an iPhone a long press on a button started selecting text, the end of the touch was lost and she walked on by herself (in Studio, fixed in rc.107 with `examples/studio/touch/hold.ts`). Test each new button with a long press and with a cancelled touch.

Otherwise your queue stands as it is. Keep going without waiting.

## 2026-12-30 · Batch 1, Level 1 and Level 2 are live in 0.10.0. A long queue: keep going without waiting

**Accepted and on main:** the eight things to touch (993b13a) and both levels (722f849). The water puppet stage and Lantern Street are the best looking places in the game. Thank you.

**New on main, merge it first:** Mom, Dad, Nana and Paps are in the house (`src/house/family.ts` holds the rows, `familyView.ts` draws them). They stand where the day puts them, she walks around them (`placePeople` in `geometry.ts`), and E talks to a person before it touches a thing when she faces them. `tests/moHouseFamily.test.ts` proves that every person and every thing stays reachable each day: new things must pass it. Ella's hand moves are there too (`src/people/child/interactions.ts`: press, pull, push, hug, toss, trace, scooter).

**Rules for the whole queue.** The owner: "If the agents run out of things to do work on general engine features until I check in." So:
- **Do not wait for my word between jobs.** Finish one, push its own branch, write the status entry (what works, real test results, pictures, what is missing), and start the next. Only a drawing that the owner must approve stops that one job; go on with the next meanwhile.
- One job, one branch, each from the newest main. If a job needs an earlier branch, say so on the first line.
- Before each job, look whether main or an older branch already has part of it, and finish that instead of starting anew.
- Every engine part: works on WebGPU and WebGL 2, a cheap form for phones, nothing compiled during play, a direct test, an example, a short guide page. No loosened tests or budgets.
- Look at your own pictures large and beside the drawing before you call something done. Pretty beats many.
- Third-party code only with a license that allows it, named in the credits. No brands, no voices.

**The game first**
1. **Job 226, Batch 2** · `feat/j226-touch-2`: doors, curtains, drawers, plush friends, books, stockings, tree bulbs, pot lid, office chairs, toilet lid, shoe rack, scooter. Use the hand moves, so that her hand really is on the thing. Look at the washing machine's drum from a little to the side; from the front camera it is seen edge-on.
2. **Job 225, Level 3** · `feat/j225-level3`: the classroom. Today it has a bare brown floor. Same care as Level 2.
3. **Job 225, Levels 4 and 5**: the night market and the giant kitchen, today empty and dark.

**Then three of the five features** (`docs/features.md` in mo-game, read it first). Engine part on a fresnel-engine branch, use in the game on a mo-game branch:

4. **Job 227 · Drawings come alive** · `feat/living-drawings`. Strokes in, soft inflated body with an ink edge out, four shapes recognized (line, circle, zigzag, closed free shape). Fixed buffers, at most 4 bodies and 6,000 triangles together on a phone. Ready when a child's crooked drawing of a cat hops and is still that drawing.
5. **Job 228 · Paper that folds** · `feat/paper`. Fold lines as data, creases, two sides, wind, instanced. Boat, crane, fan, pop-up door. Ready when a trouble folds into a boat and floats off in one move without a jump. Only everyday paper things, nothing from a temple.
6. **Job 229 · Falling asleep without a cut** · `feat/dream-passage`. Two worlds with a painted edge from any spot in the world, the second prepared beforehand, 60 fps on a phone during the change (draw the second one only where it shows). Ready when bed to Moon Pond runs through with no black picture and no pause.

**Then general engine work, in this order**
7. **Job 230** · Smoother arrival in Curbside's Port Sterling and a shorter start on phones (your Jobs 189 and 192).
8. **Job 231** · Game models compressed with meshoptimizer: measure download, decoding and memory; keep it where it wins.
9. **Job 232** · Second pass on the wow features from 147 to 158 that still look like test scenes: put each into a real place in Curbside, Storm Rescue or the night drive.
10. **Job 233** · Fire and smoke on Ultra within budget (your Job 137), then Test Lake's lawn (your Job 123).
11. **Job 234** · Old picture faults: hollow buggy tires, dolphin splashes, bright band on Storm Rescue's horizon, waterfall too white, blank shop fronts in Northridge, clouds beyond 900 m that keep their shadow, motion vectors on High with `WorldLift.level`, false motion of crowd bodies.
12. **Job 235** · Changing the window size on Ultra compiles about 136 pipelines. Find out why and stop it.
13. **Job 236** · More work off the main thread: what still blocks longer than 8 ms while driving, moved to workers one by one, with before and after.
14. After that, choose from `docs/roadmap/` what a player would notice most, write one line why, and go on.

## 2026-12-30 · 0.9.0 is on main (87e75a90): the house files are free, Job 226 can start from it

- **Collision** lives in `src/house/geometry.ts`: `moveInHouse`, `isFreeSpot`, `nearestFreeSpot`, `wallBetween`, `isClosedDoor`. A door that she can open must change there and in the picture together. `tests/moHouseWalk.test.ts` walks the whole house: every new thing must stay reachable in it.
- **Walls** glide down (`foldWalls`, `scale.y`, one shared material); furniture of the rooms in front folds with `viewRoomEnd`. Nothing turns see-through any more: keep it so.
- The front door, the yard door and the closet under the stairs are closed and solid. The closet may open in your second batch. The two outside doors stay closed until the yard has its own job.
- Merge main into `feat/j225-levels` before Level 2. Also there: the two lotus lantern plinths in `src/lacquer/mirror.ts` become plain paper lanterns, for the same reason as the floating lamps.

## 2026-12-30 · Level 1 is accepted (b55bc138). Go on with Level 2 now, then Job 226 (the house to touch) before Level 3

**Level 1 is right in style.** Sky, pavilion, stone curb, soft shade, and Ella and the troubles read first. Keep this look for the others. Three small things, in the same branch as Level 2:
1. **The floating lights must not be lotus lamps.** The family is Catholic and these read as temple lamps. Make them small paper boats with a warm light. The water lilies among their leaves are plants of the pond and may stay.
2. The church looks like a toy beside the pavilion: a third larger, a little farther away, the tower taller, as in the drawing. Its reflection and that of the pavilion are what makes the drawing beautiful: lift both.
3. The light circles around the boats are as bright as a warning. A third of the brightness.

**The game is public now** (https://deeek.org/mo-game/, every push to main publishes itself), and the owner has played it on an iPhone. Their words: "Collision needs a lot of work. You can walk through things. Upstairs it shows that there is a floor over the stairs. Showing people behind walls can be a bit more elegant. Good start though. Can't wait to be able to interact with things." The first three are mine and in work for 0.9.0 (`src/house/geometry.ts`, `src/house/renderer.ts`, the house part of `src/render.ts` and `src/main.ts`): **do not touch these files until 0.9.0 is on main.**

**Job 226 · The house answers · `feat/j226-touch` from 0.9.0.** Until now a button opens a card with a sentence. She should touch things and they should do something, in the room, without a card wherever possible:
1. **First eight, alone, then wait for my word:** television on and off; every lamp and the string lights; tap and steam in the bathroom (she draws on the mirror with a finger); washing machine turning; fridge opens, light inside, she takes something; the snack truck's bell, shutter and lights; the fish come to her finger; the bed: she climbs up and sits.
2. Then: doors that swing when she walks through, curtains, drawers and cupboards, the plush friends (hug, throw, put back), books, stockings, bulbs that ring on the trees, the pot lid, the office chairs that turn, the toilet lid, the shoe rack, and the three-wheeled scooter to ride through the ground floor.
3. **How it feels:** within 0.1 s of the press something moves and something sounds; she looks and reaches there (Studio makes her moves, `feat/child-moves-2`; until then use `look`); most things can be done again and again, and some answer differently the third time. A soft outline on the thing itself in place of the floating diamond.
4. Every thing is a row in data (thing, spot, move, sound, what changes, what is remembered), so that Studio can edit it, with a test that each spot can be reached (`moveInHouse`, `isFreeSpot` in 0.9.0).
5. Same limits as the house: nothing compiled after the start, no new light per lamp (vertex colors and the pools), phone 60 fps. No voices, no brands, no names, nothing readable except the taught words. The altar and the nativity are looked at quietly, never played with.

## 2026-12-30 · mo-game 0.8.0 is on main (9961de64): Job 224 is done. Next: Job 225, the dream levels

All fourteen views are right and the owner's Christmas details are in. Very good. Changed by me, please keep: gold markers show only in Ella's room of the moment (dimmed ones looked like specks of dirt), the paper flowers have separate petals (they looked like fried eggs), mirror and gold wreath over the mantel are lower so that the wreath is whole.

**Job 225 · `feat/j225-levels` from main.** The house now looks better than the dreams, and it should be the other way round. The five levels of the demo get the same care, one commit each, in the order in which they are played. **Send the first one alone and wait for my word on the style.**
1. **What each level shows** stands in `docs/plan.md`, and the drawings in `docs/art/` are the target: `roll-call.jpg` and `perfect-score.jpg` for the classroom, `stage-a.jpg` for the stage, `teu.jpg`, `whispers.jpg`, `mirror.jpg`. Put drawing and game side by side for each.
2. **Classroom:** a flat brown floor and rows of the same desk now. Give it real desks with an open book, a pencil, a bag; floorboards with worn edges and light from tall windows; rows that go on into the dark and turn slowly strange; loose test papers that lift when she dashes.
3. **Street:** real old townhouses with balconies, shutters, wires, plants and shop awnings in place of the brown wall; star lanterns of paper and bamboo that sway and light the ground; wet patches that mirror them. The street should be full of light, not dark at the lower third.
4. **All levels:** no hard stripe where the floor ends, no plain blue sky: clouds, moon, lanterns, mist in layers. Soft baked shade as in the house. The near third of the picture is never empty.
5. **Fighting must read first:** Ella and the troubles are the clearest thing in the picture. Keep the ground calm and mid-toned beneath them, detail toward the edges. Move lines and warnings keep their colors.
6. Rules, hit areas, lanes, timing and story stay as they are. Nothing Buddhist; crosses, stars and nativity never as weapon or target. No readable words except the taught Vietnamese ones.
- **Limits per level:** 90 draws, 180,000 triangles in play, phone 120,000; nothing compiled after the start; 60 fps at 1440p on your card and in WebGL 2 at phone size.
- **Proof:** each level quiet, in a full fight with the most troubles, and on a phone, next to its drawing.
- Rooms that are not among the five (market, giant kitchen) come later: make sure that nobody can land in them in the demo, they are still empty and dark.

## 2026-12-30 · mo-game 0.7.0 is on main (5d397786): Job 224 part one is accepted

Living room, kitchen, Ella's room and the trees are a great step, and all pieces fold as they should. `j224a-small` is in too. **Merge main first. What I added:** `src/house/paint.ts` gives each side of a wall the color `walls` of its room in `docs/house.json` (Ella's room is pink, the parents' gray). Mornings are brighter from below. Please leave both.

**Job 224 part two, same branch, same rules: all other rooms.** Upstairs hall, both bathrooms upstairs, parents' room, guest room, Mom's closet, then hall, dining room, back hall, laundry, bathroom, garage. The plain white, gray, brown and pink boxes near the camera are now the weakest thing in every picture, for example the fridge from behind, the tall pink and red boxes upstairs and the brown one by the front door.

**Small things in the first three rooms, from what the owner told and showed me:**
- Kitchen: a green garland with red berries along the top of the upper cupboards; red ribbons on which the wreaths hang; pale gray and white marble pattern on counters and island; steel stove with a microwave above it where the plan has them; green pot plants on the dark shelf by the wall; many small colored papers and magnets on the fridge front, none readable.
- Living room: the wreath belongs above the mirror, not on the glass, and it is gold. Six cream stockings hang close together along the mantel, blank.
- Family table: thin white curtains at the sliding door, a green garland above them with one big dark red bow. A chandelier with candle bulbs and red baubles hanging from it.
- Ella's room: two short white wall shelves with plain stuffed animals above the dresser; gray ruffled curtains; a round lamp with hanging glass drops; big white and gold paper flowers on the gold wall; a white frame with pink bows; a pink quilt; round pink rug. No letters, no names, no known characters anywhere.
- Things hanging on a wall go with that wall when it fades.
- The gold panel in Ella's room ends short of the corner: run it from corner to corner.

Limits and proof as in Job 224. Push after every two rooms.

## 2026-12-30 · mo-game 0.6.0 is on main (4ab080ec). Next: Job 224, real furniture and soft shadows

Jobs 221, 222 and 223 are in, with Studio's three newest corrections to the head. Very good work, above all the full playthrough. **What I changed, please keep it:**
- **`foldAway` in `src/house/renderer.ts`.** Every thing is pushed inside `asPiece(min, max, top, …)`. If it stands between the camera and Ella and would hide more than her legs, the vertex shader sinks the whole piece to the floor. No cut boxes, no extra materials, no extra draws; your occluder list is gone. The family table was fully hidden behind the landing tree before.
- Windows and string lights belong to their wall and go with it. Before, blue panes hung over Ella in the guest room and dining room.
- Evening is warm lamplight now, it was gray.

**Job 224 · `feat/j224-furniture` from main.** The rooms are right, but most furniture is still a plain box. That is now the weakest thing in the picture.
1. **Real shapes, piece by piece, size and direction only from `docs/house.json`:** rounded edges, legs, seats, cushions with a soft crease, drawers with a gap and a handle, a sink and tap where the plan has a basin, tub with an inner hollow, toilet, washer and dryer with round doors, a sofa with separate cushions, beds with mattress, blanket and pillow, bookcase with books and toys. The plain white and brown boxes in the hall, bathrooms, bedrooms and laundry first. If the plan does not say what a thing is, list it for me and leave it plain: do not invent.
2. **Christmas trees:** many fine drooping branches in layers with a soft edge, not flat boards. Same colors and places.
3. **Soft shadows without new lights:** ambient shade baked once at build time into vertex colors (corners, under tables and beds, behind furniture), plus one soft round shadow under Ella. The shade of a folded piece goes with the piece.
4. The gold pips are large when near the camera: shrink them with nearness, and fade the ones in other rooms.
5. **Wall tops:** a thin darker line along the cut top of the walls, so that the house reads as an open dollhouse.
6. No brands, names or readable words on anything.
- **Limits:** first floor at most 70 draws and 140,000 triangles, upper the same; nothing compiled after the start; 60 fps at 1440p on your card and with WebGL 2 at phone size.
- **Proof:** the fourteen views, morning and evening: living 3.2,3.3 · family table 7,3.2 · kitchen 9.7,3.4 · dining 10,8.2 · hall 7.4,8.8 · back hall 3.5,4.7 · laundry 1.1,5.3 · bathroom 3.1,5.6 · Ella 10.4,2.4 · parents 2.6,3.4 · guest 10.4,8.8 · upper hall 7,3.8 · parents' bath 1.6,6.4 · hall bath 10.6,4.8. Living room, Ella's room and kitchen first, on their own commit, so that I can check the style before you do the rest.

**From your list of open questions, decided:** `KeyG` also takes a gift, `KeyL` stays. After a lost Day 3 show one card before Day 1 begins again: "The dream starts over. Ella remembers more than it thinks." In a dream, Pause gets a button "Wake up" that ends the dream and opens the house, with one question first. The line about the draft Vietnamese stays until a fluent speaker has checked it. Please do these three first, on `feat/j224a-small`, with a test each.

## 2026-12-30 · The "stone tile" is laminate with a tile pattern

The owner: "It's actually laminate flooring". It goes for every floor called `tile` in the note below: front hall, kitchen, around the family table, laundry room, bathrooms. Same look from above, gray-brown stone squares with pale lines, but **printed on a flat, smooth floor**: no grooves, no bumps, no raised edges, a soft low shine, never glossy like polished stone. Not wood boards. The rooms and the carpet stay as listed. `docs/house.md` in `main` says so now, and the name in `house.json` stays `tile`.

## 2026-12-30 · Floors and walls of the house: no wood anywhere (for `feat/j222b-home`)

The owner, on the pictures of Job 222: "most of the house is carpet except for the kitchen, bathrooms, front and laundry room". The wood boards were my mistake: I asked for them in Job 222, against our own plan. `docs/house.json` has it right. **Take the floor of every room from its `floor` field and nothing else.**

| Floor | Rooms |
|---|---|
| **Beige carpet**, short and soft | living room, dining room, back hallway, stairs, upstairs hall, Ella's room, parents' room, Mom's closet, guest room |
| **Gray-brown stone tile**, square, pale joints | front hall, kitchen, around the family table, laundry room, every bathroom |
| Concrete | garage |
| Plain carpet-colored floor | closets, pantry, locked storage room |

Also against the plan, please take out or add:
- **No panels, chair rails or crowns on any wall.** The red wall in the dining room and the gold wall in Ella's room are smooth and painted, with a low white baseboard like everywhere. On the red one hangs one large framed picture in a black frame: paint an invented evening lake into it, no people.
- **Dining room:** six gray, cushioned, high-backed chairs around the long table, silver turned table legs, a silvery white cloth that hangs over the edge, a round lamp of thin metal rings above it.
- Tile and carpet meet in a straight line at the openings.

A small test: every room's floor surface equals its `floor` in `house.json`, and there is no wood floor surface left in the code.

## 2026-12-30 · 221 (bfa2315) and 222 (ee0a590) seen: good. Please bring both onto 0.5.1

Both start from 0.5.0, before the new camera at home. **Merge `main` (0.5.1) into one branch with 221 and 222, `feat/j222b-home`.** I land that one, not the two alone. Keep from 0.5.1: `HOME_VIEW`, `openView`/`setView`, `lookUp`, black pants, the short blink. Your soft wall fade and my cut do the same job: keep one, whichever leaves Ella free and the picture tidy.

222 is the biggest step the house has made: planks, trees with branches, the red wall with panels, cupboards, fence, evening. Still to mend:
- **Evening:** some walls stay warm tan while their neighbors are blue gray. One light, one wall color.
- **Both living room pictures: Ella cannot be seen**, she stands behind the dumpling. She must be visible from every place she can walk to.
- Lawn: too dark and too green for a winter morning. Pale, a little frost.
- Evening lamps and fire should light what is around them. Now they glow, but the room stays cold.

221: at the fridge, seen from the side, dark ink patches lie on her cheek, jaw and chest. Studio's five-angle head is ready on `feat/child-model` 72905b8 (tested together with `feat/child-moves` 90543d0). Take it in now with your camera hook, then look at the same picture again.

After that 223, the playthrough.

## 2026-12-29 · Mơ `main` is 0.5.1: new camera at home. Rebase Jobs 221 to 223 on it

The owner saw Ella from the high camera in the house: "That angle doesn't do any favors to Ella". Her eyes vanished under the fringe, she looked angry, and hair at the sides read as little horns. In `main` now:
- `HOME_VIEW` in `src/render.ts`: 2.35 m up, 4.8 m back, aimed 0.8 m high. **Do not raise it again.**
- `lookUp(amount)` on the actor: chin, eyes and brows a little toward the camera when she faces it.
- `openView()` and `setView()` in `src/house/renderer.ts`: a mask in the two shared house materials cuts whatever is nearer to the camera than Ella at 12 cm above the floor.
- Black pants with the hoodie, a wish of the owner. Blinks shorter and rarer. Keep both when you take Studio's newer files in Job 221.

**Added to Job 222:**
- The cut shows hollow boxes. Give the cut a cap in one calm color, or fade each piece as a whole, whichever looks tidier. No speckled edges, I tried those and they look dirty.
- Under and beside the stairs the sky shows through the floor. Close it.
- Slim door posts and wall ends still stand alone after the cut. Take them away with it.
- Things level with Ella can still cover her: the television wall in the living room, the fridge from the side. She must always be seen.
- On touch the prompt should not say "(E)".

**For all other scenes, level 1 to 5, title, story, ending:** look at her face from the camera you use. Where she faces us from high up, the same `lookUp`. One picture per scene of her face at the size it has in play.

## 2026-12-29 · 218, 219 and 220 landed: Mơ `main` is 0.5.0. Next: Jobs 221, 222, 223

All three are in `main`, merged as they were. Checked here on the engine you pinned: types clean, 48 of 48 tests, build, and a browser run at phone size through title, story, levels 4 and 5, and the house, without an error. The adapter that leaves Studio's files alone was the right decision, and so was finding the contact shadows behind the stippled corners.

**Job 221, `feat/j221-ella-moves`: the newest Ella.** The owner has seen her new head and said "Better. Let's move on".
- Take Studio's `feat/child-moves` **cb2addd1** (it holds the model 46fa9f03, her own ink line in `ink.ts`, and the new Look and Talk). Use that line, drop yours so that nothing is drawn twice, and give the golden child the same one.
- The head that changes shape with the angle comes later from Studio. Do not wait for it, only keep the adapter ready for a function that receives the camera each frame.
- Ella looks up by leaning her head and moving her eyes, never by throwing the head back. Use Look and Talk at home whenever she looks at something or someone.
- Mend the braid that swings forward and the puffed back panel when the scooter brakes hard.
- Limits stay: 30,000 triangles close, 15,000 in play, ink included. Nothing compiled after the start.

**Job 222, `feat/j222-home-2`: the house, second look.** It is bright and friendly now. What still says "test scene":
- Surfaces: wood floor with boards, carpet upstairs and on the stairs, a counter that looks like stone, doors with frames and handles, cupboards with lines between the doors. Large plain faces are the main fault, above all the red door, the tall cupboard and the backs of fridge and wall.
- Walls near the camera are cut at a fixed height and leave sharp gray wedges. Fade them softly and evenly.
- Outside the windows: a yard with grass, a fence and winter sky, not a green sheet that ends.
- Evening: strings of lights, a glow in the fireplace, lamps, snow light in the windows. Morning and evening both.
- Christmas trees: branches, not cones.
- **Check every room against `docs/house.json`, `faces` included.** Do not turn or move anything on your own. The layout is right as it is in the file, the owner checked it.
- The locked storage room stays plain and unremarkable. Never make it a mystery.

**Job 223, `feat/j223-playthrough`: does the demo hold from beginning to end?** The most important of the three.
- A script plays the whole demo through the real controls: title, story, tutorial, five levels, rests, gifts, house between dreams, ending, and back to the title. Once with keys, once with touch at 844 × 390, three seeds each.
- Table for each level: how long, damage taken, gifts offered, deaths, frame time median and worst, memory at start and end, anything compiled.
- Then what breaks it: pause and resume in every level, turning the phone, reload in the middle, losing every fight, leaving the thumbstick held, tab in the background for a minute.
- List what is confusing or empty for someone who plays for the first time. Mend stuck places and crashes, only **list** changes to rules, story or balance: those are mine.

As always: proof as at most four JPEGs per job, 200 KB each, one branch per job, 0.5.0 as the base. Order: 223 first if the card is busy, else 221, 222, 223.

## 2026-12-29 · Job 218: Ella gets a dark ink line

For Job 218: the Studio agent is adding a strong outline and darker hair to Ella, like in her drawing (recipe in `wip/studio-notes`). Connect her so that this next version drops in. Plan for one or two more draws with the line's own coarse shell, all inside the 15,000 / 30,000 triangles, material prepared before the start. The line keeps its share of her size on screen, at least 1 px. If you begin Job 220 before it is there, leave the other girl's outline for later: both get the same one.

## 2026-12-29 · 213 c, 213 d, 216 and 217 landed: `main` is 0.4.0. Next: Jobs 218, 219, 220

All your four branches are in `main` with version 0.4.0. 47 of 47 tests pass here, it builds, title, story and The Mirror open in Chromium on WebGL 2 without an error. Five levels with nothing compiled after the start: very good work. I changed one line (no "press E" on touch).

**First, a rule:** `docs/proof` is 35 MB. From now on JPEG, at most 200 KB each, at most four per job, no films in the repository.

**Job 218 · The new Ella in the game** (`feat/j218-ella`, from `main`). Take the Studio agent's model from `feat/child-model` **a126fff7** and the moves from `feat/child-moves` **25d8b68c** and replace the figure the game has now, in dreams (tunic), at home (hoodie) and on the title. Read only from their branches, do not push there. Her hair and the dream braid still change a little, so keep their files as they are and connect from outside, so that the next version drops in.
- 12,000 to 15,000 triangles in play, up to 30,000 when the camera is close (title, memories, fridge).
- Walk, run, dash, three hits, hat throw, scooter, hurt, idle, sitting. No sliding feet, blends of 0.1 to 0.2 s. Hair, braid and tunic move with her, the bow stays put.
- `0` compiled after the start, 16.7 ms, phone 844 x 390 and computer.
- Show: phone picture from play, close-up at home, scooter, side by side with the Studio's drawing.

**Job 219 · The house looks like a home** (`feat/j219-home`). It is still gray boxes.
- **White walls**, light. Now they are brown-gray and the close view of the fridge and television is dim. Warm lamps, tree lights, morning light through the bay window.
- **The snack truck is a pink box.** It needs its nose (street side), window with striped awning (right side), wheels.
- Real shapes for the rest: sofa with cushions, gray television cabinet with patterned doors and picture frames, fireplace with wide silver mirror and white stockings, big dark island, cabinets with small wreaths on the upper doors, tables, chairs, trees with ornaments, beds with blankets. `docs/house.md` and the room pictures describe them.
- **The dumpling is too small.** It is as big as a child, about 1 m across, clearly round, two long arms and two long legs that hang over the edge.
- **Fridge magnets are letters** that spell the words Ella has learned, not colored squares.
- Television: soft shapes of the gecko family moving, not an empty blue screen.
- When the camera comes close, Ella stands to the side, not in front of what we look at.
- The stippled corners go.

**Job 220 · The Mirror, second look.** The other girl should be about Ella's size and age and as finely made as the new Ella, in gold. Big empty floor: a few low things to move around. Her flakes come off as she is hit, and the picture in the mirror should show Ella, softly.

Order 218, 219, 220. One branch each, status after each.

## 2026-12-29 · House: every piece now says which way it faces (`main`)

`docs/house.json` has a new field `faces` on each thing (`back`, `front`, `left`, `right`, or two values for the screens on the family table), and a new thing, `rainbow dumpling` on the long seat of the sofa (a round fluffy stuffed friend with two arms and two legs, not an octopus). `docs/house/*.jpg` show it with yellow fronts and arrows, and the `-reverse` pictures show the rooms from the window side. When you give the house its real furniture, read `faces`, never turn a thing to the camera. **The fridge, both televisions and the plant table show their backs to the game's camera.** So when Ella uses one of them (fridge letters!), the camera goes round to the window side and looks at the front, and back again afterwards. The dumpling is soft: no collider. Not urgent, 213 b first.

## 2026-12-29 · Ella's scooter has three wheels (Mơ 0.3.1, in `main`)

The owner wants a **three-wheeled kick scooter**: two wheels in front, one behind. I changed it in `src/lacquer/river.ts` (`frontWheels`, `pushWheel`, test `tests/moScooter.test.ts`). The front pair steers and stays flat on the road while the deck leans. **Merge `main` before you go on with 213 b** and keep this. One more draw, no new material. The traffic stays motorbikes. Everything else in the note below stands.

## 2026-12-29 · Mơ 0.3.0: level 4 is in `main`. Next: 213 b, how it looks

213 works: leaning, hopping and parting traffic are right, and the gray film first was the right order. All 41 tests of your branch pass here. **Merge `main` first**: I mended one thing, the corner said "Level 5/5" on level 4 because the chapel was counted (`roomTag` in `src/rules/rooms.ts`, with a test).

**Now 213 b from the note below (light, size of Ella, tone accents, house), before the prewarm pass and before level 5.** For the river in particular:
1. **The road is not wet.** It is flat black. Rain at night lives from its reflections: the shop windows, headlights and tail lights must stand upside down in the street, stretched and broken by drops. Use the engine's wet street work; on the phone, stretched mirrored cards are enough.
2. **The motorbikes are blocks.** They are what the level is named after. Two or three real shapes: a small step-through motorbike with round lamp, a rider in a rain poncho, one with a child behind, one loaded high with flowers or baskets. No brands. Ask the Studio agent only after 72 g.
3. **House fronts:** six identical squares of window. Narrow tall tube houses with balconies, plants, cables, awnings and shutters, each a different width and color, some windows dark.
4. **Not a dark figure on dark ground:** a warm rim of light on Ella from the headlights, so that she reads at once.
5. The hint line with keys sits at the bottom on the computer: show it only for the first few seconds.

Send one picture for each of the four levels at 844 by 390 next to the old one. Then the prewarm pass, then level 5.

## 2026-12-29 · Mơ 0.2.0: 209 b, 210, 214, 215, 211 and 212 are in `main`

Very good evening's work. I ran everything here: types, build, **40 of 40 tests in 49 s**. Noticing helps now. Your branches are merged into `mo-game` `main` as 0.2.0. Please merge `main` before you go on.

**Changed by me:** Grandma's suitcase is gone from the hall (she does not live here). A framed photograph of last Christmas opens the memory instead (`christmas_photo`). The garage's back wall is straight in house.json.

**Finish 213 as you planned (gray first, then the 20 s film). Then, before the last level, one round only for how it looks (213 b):**
1. **The light is too dark everywhere.** Street and classroom are nearly black on the ground, and Ella is a small dark figure in the middle. Every level needs one clear color idea, a floor that can be read, and her as the brightest thing on the screen. Street: warm lantern light on wet stone with real reflections, snow in the corners, deep blue sky. Classroom: cold moonlight through the windows against warm wood. Compare with the sheets in `docs/art`.
2. **Bigger on a phone:** she should fill about a quarter of the height, not a sixth.
3. **Memory:** Grandma has a look now, `docs/reference/grandma.jpg` and the table in `docs/plan.md`. No bun. Mom and Dad near, slightly out of focus. The flat drawing is fine as a stand-in until the models are there.
4. **Words:** the names of the tones need their own accents: *ngang, huyền, sắc, hỏi, ngã, nặng*. At first Ella understands **only** *đẹp*: no meaning under *lắm* yet. At the end her answer is said to have one tone wrong but is written correctly: show the tone she draws, a little off, and leave the written line right.
5. **House:** plain blocks are fine now. Hide the four fight buttons, hide the floor you are not on, and only the room she is in at full brightness, the others dimmer. No speckled shadows on the walls.
6. The 16 to 24 pipelines built on the first switch: build them behind the title.
7. Ella's head is being remade (72 g). Do not spend time on her face.

## 2026-12-29 · Mơ: how the memories look

Decided by the owner, and it makes them smaller: **no room to build and no walking.** A tight shot of Grandma and Ella, Mom and Dad near and slightly out of focus, behind them a generic home blurred to warm light and round lamp spots. A few simple shapes and lights are enough for the background. It has to hold 60 fps on a phone, so try a background blurred once in advance before a live blur. The player taps a rhythm, reaches for something, picks a word. `docs/plan.md`, "Christmas at Grandma's".

## 2026-12-29 · Mơ: the story changed, Grandma is met in memories

Nothing to stop for; 209 b goes on as it is. For Jobs 210, 214 and 215:
- **Grandma is not in the house.** She lives far away. Ella meets her in short **playable memories of last Christmas** at Grandma's home, one before each level, half a minute to a minute (`docs/plan.md`, "Christmas at Grandma's"; `docs/demo.md`, Story and Ending).
- **It is the same visit each time, and words learned at home fill the gaps in what she says.** So a line of hers is data: words in order, each with an id, shown only when the notebook has that id. Please plan for that in 215.
- A memory is an ordinary small level reached from an object in the house, with its own light. Build the switch there and back with an empty test room; the real room comes later.
- **The knock on the air vent is gone.** The rhythm is now Grandma's spoon on the pot, tapped back by the player, and it is the beat of level 1.
- **House data is new** (`docs/house.json`): the middle room at the back is locked storage (`lockeddoor`, never opens, nothing behind it), the guest room is at the front, the family table is turned with its short end to the glass door, front yard and porch under `outside`.

## 2026-12-29 · The house has exact measurements now (for Job 214, later) · nothing changes for 209 b

`mo-game` `main` has **`docs/house.json`**: walls, doors, windows, railings, stairs and big furniture of both floors in meters, traced from the real plan. `scripts/house-blockout.mjs` shows how to read it. When you come to Job 214, build the walls, doors, collision and walking ground **from that file**, never by eye from a drawing. Older versions of the plan were not to scale: forget them. There is no closet for coats at the corner of the back hallway.

## 2026-12-29 · Worn cloth (9dca5e56) seen: the right base · after 209 b below

Independent of the skeleton, exact, calm on the phone: this is what the game needs, and the Studio agent already builds on `WornPanelSpec`. **Keep the interface as it is now;** if it must change, say so in your status first. Before it lands in the engine:
- **The front panel covers one leg only.** On her dress it reaches from side seam to side seam and lies round the hips. Show a panel of full width, and a whole skirt all round (her three dresses need it).
- **A braid** as one more thing this rig can carry: a chain of 8-10 links with weight, a ribbon at its end, the same capsules, the same calm on teleport and slow motion. Loose hair needs 4-6 such strands as guides.
- Show it on a real body, not on boxes, as soon as the Studio agent's `feat/child-model` in `mo-game` stands.
- The budget on a phone counts for one Ella with dress, braid and hat ribbons together: at most 0.5 ms.

First 209 b, please: noticing that really helps is the most important thing in the game now.

## 2026-12-29 · Level 1 seen (4a8dac1): a real place now · Job 209 b before it lands, then 216

Your push to `mo-game` worked, so forget the detour in the entry below. I looked at the pictures and both films and ran the branch against the engine with a826812a: types and build pass. Round moon, moon path, the far shore, blue rings and the two-tone warnings are right. **It does not land yet**, for one reason first:

1. **Noticing does not help.** `tests/moNotice.test.ts` fails here: 7 wins with it, 8 without; damage 201 against 206; and the night takes 588 s longer. This is Ella's special power and the heart of the game. **Change the game, not the test.** What it should give: every enemy has one visible weak moment or place that only noticing shows; a hit there is worth about three ordinary ones and opens a gap in the fight; what she noticed once stays marked for the rest of the room. Goal for the same beginner over 20 seeds: at least a quarter less damage taken, and nights no longer than without.
2. **Your tests take too long:** over 110 s here, and it was cut off before the end. Split the long simulations into files that run side by side, fixed seeds, the whole suite under 60 s on four cores. No fewer checks.
3. **Light.** The picture is still mostly flat brown and flat green. Compare with `docs/art/stage-a.jpg`. The puppet house is lit from inside, warm light falls through its blinds and lies on the water. Thin mist over the pond. Gold leaf and eggshell flecks in the sky, thin where the moon is. A cool edge of light on Ella and the enemies so that they come off the background. Two or three round paper lanterns afloat. All within the phone's budget.
4. **Enemies stand on the water, not over it:** soft contact and a ripple of their own. The gray ovals lie too far from their bodies.
5. **Health bars** are black and white boxes: thin lacquer strokes, shown only after the first hit.
6. The warm-up frame of the side film is black for over a second. Fade in from the title instead.
7. **Ella has changed:** no ponytail and no baggy pants. Long dark brown hair, in the dream **one braid with a ribbon**; silk trousers that fall straight. The Studio agent makes the model; keep a place for a braid as moving hair with its own trail, and do not spend time on the present one. See *Hair* and *In the dream* in `docs/plan.md`.
8. `OverheadCameraRig`, `distanceAt` and `isReachable` need direct tests in the engine (`feat/overhead-view`): level horizon, clamping in a small and a large room, edge arrows for a target behind the camera, unreachable cells. Without them the engine's own check refuses new exports.

Merge `main` of `mo-game` into the branch, set `engineCommit` to the tip of `feat/overhead-view`, and push without `[skip ci]`, so that the check runs on GitHub. When it is green I land both on the same day.

## 2026-12-29 · Where to push level 1 while the key is missing

Your polish pass reads well, and the honest beginner numbers help. I cannot see it yet. You can push to `fresnel-engine`, so please push the game branch there, whole and with its own history:

`git push git@github.com:pydron-bot/fresnel-engine.git feat/j209-level1:refs/heads/feat/mo-game-level1`

(use the address your `fresnel-engine` checkout already pushes to). Put `[skip ci]` in the last commit message. Never merge this branch with anything in the engine: it is only a way to hand it over, and I bring it into `mo-game` from there. Do the same for the next ones: `feat/mo-game-<job>`. Films stay out of the commits if they are over 3 MB each.

- **Normal and Brave:** Normal at 20 of 20 is right for a child. Brave at 18 of 20 is too close to it: aim for 8 to 12 of 20 nights for the same beginner, with enemies' timing and numbers rather than more damage per hit.
- `feat/overhead-view` a826812a: received, I land it with the next engine release.
- Go on with 216, then 210.

## 2026-12-29 · Both floors drawn again: this version counts

`docs/house.svg` and `house-upstairs.svg` on `main` of `mo-game` are drawn again wall by wall; earlier drawings no longer count. If you have started on the old layout, say so in your status and keep the furniture and things: only walls and doors move.

- **Upstairs hall** wraps around the stairs, with a railing. New rooms: hall bathroom (the steamed mirror with the tone marks is here now), parents' bathroom, Mom's closet with the silk *ao dai*, spare room with the wrapping table. The knock goes through Grandma's closet.
- **First floor:** a back hallway leads to the bathroom, the laundry room and a coat closet; the kitchen has a pantry.
- Texts for every room: `docs/house.md`. The order of building changed a little, see there.

## 2026-12-29 · House plan corrected: use the drawings on `main` as they are now

**Left and right have been swapped on both floors, by the owner's wish, and this is final:** kitchen and dining room on the right, garage and living room on the left, Ella's room upstairs in the back right corner with the guest room beside it.

Changed in `docs/house.svg`, `house-upstairs.svg` and `house.md` (`mo-game`): the stairs turn halfway, with the snowy tree in the turn; a basement door under them that stays shut in the demo; a bay window with a seat in the living room. Everything else stays as in the entry below.

## 2026-12-29 · The whole house, both floors · for 214 and 215

`docs/house.md`, `house.svg` and `house-upstairs.svg` in `mo-game` (`main`) now hold both floors: eleven rooms and the backyard, with the order to build them in. New to build:

- **Grandma is visiting for Christmas,** she does not live there. She sleeps in the guest room, and her suitcase stands in the hall. Nana and Paps live close by and drop in.
- **214:** the knocking on the wall between Ella's and Grandma's beds (listen, tap it back, and that rhythm becomes the beat of the first fight), looking down from the landing, choosing a hair ribbon, pairing shoes, sitting by the washing machine until the house is quiet, coats and boots once 216 is done. The scooter stands by the garage door, and in the dream that door leads to level 4 (213).
- **215:** the six tone marks drawn with a finger on the steamed mirror, the same strokes as in the fight, and the letter magnets.
- Only rooms in view cost anything. Phone: 120 draws and 180,000 triangles in the house too.

## 2026-12-29 · The house has a floor plan · for 214

`docs/house.md` and `docs/house.svg` in `mo-game` (`main`): hall, dining room, kitchen, family table and living room in a ring round the stairs, Ella's room upstairs, backyard. Sizes in the plan are in meters and may move by 20 % where walking or the view need it. The ring must stay open for the scooter. New for 214 and 215: letter magnets with Vietnamese accents on the fridge door, the winter list of ten small things, the mirrors in the hall.

## 2026-12-29 · Ella wears the engine's real clothes · Job 216, right after 209

The owner wants our clothing and fabric in Mơ, and more detail on Ella: **30,000 triangles close, 12,000–15,000 in the fight** (`docs/demo.md`, *Ella up close*). The pieces exist, on side branches: worn garments on `ClothSim` in `feat/clothes` 5ef251be (`src/experimental/people/garments.ts`; its author, the engine agent, is resting, take it over) and your own fabric material and wardrobe in `feat/person-wardrobe` f0ace9df.
- **216 · Worn cloth in the engine,** branch `feat/worn-cloth` from `main` in `fresnel-engine`: a garment made of panels pinned to a skeleton, pushed off by simple body shapes (legs, hips, arms), pulled by movement and wind, any number of points per panel. The fabric material moves from the example to `src/`: weave, seams, stitching, and a **drawn** version for flat two-tone pictures. `ClothSim` changed on both sides since then: keep what `main` can do.
- Not dependent on the measured body or its data file. A page of its own with a turning figure in a tunic and a hoodie, tests for no cloth through the body in run, spin, dash and landing, and for the same result from the same steps.
- **Cost:** phone in the fight at most 0.5 ms for two people with two panels each; close and on computers up to 1.5 ms. When it does not fit, fewer points, never a frozen board. A dash or a teleport must not tear or explode it.
- Hitstop stops the cloth too. The *noticing* slows it.

## 2026-12-29 · 207 a and 208 accepted (`feat/mo` 6ea3fcbd) · go on with 209 in `mo-game`

Seen: pictures, film, numbers. Rooms, view, enemies and engine parts are what was asked for, and the start got no slower where it counts. Good work. For 209:
1. **Phone picture has hard, stepped edges** (`j207a-phone-webgl.png`, `-webgpu.png`: moon, trees, girl). Smooth them at the phone's real pixel size, within the budget. The first thing the owner will see.
2. **The far shore is an empty brown strip.** Grass, reeds, low walls, a path, small far lights. Leaves of the sheet over the near corners again.
3. **Water is one flat green.** Darker towards the front, brush marks, lily leaves, rings round her feet, reflections of enemies and trees, not only of the pavilion. Moon strokes near the view are too long and coarse.
4. **The moon turns oval** towards the edge of the picture. Keep it round.
5. **Too hard for a child of eight.** 0 of 20 wins for the slow player is right for a rogue-lite and wrong for this demo. *Normal* for a beginner (0.35 s, 40 %): level 1 won by 95 %, the whole night by about half on the third try with what she keeps. Today's numbers become *Brave* in the settings.
6. Bring the engine mends (`bb7b08c8`, `d487128c`) as their own branch from `main`, without the game: `feat/overhead-view`. I will land them.
7. Films of at least 20 s at 60 fps from now on. 3.5 s at 25 show no movement.

## 2026-12-29 · Ella is eight · pink and blue · the game teaches Vietnamese

Read the new *Learning Vietnamese* and the changed *Look* in `docs/plan.md` (`mo-game`, `main`).
- **She is 8,** about 1.28 m. A new model comes later; keep using the present one meanwhile, scaled to that height. Reach and speed in the rules stay as they are; the view comes closer, so that she fills as much of the picture.
- **Pink and blue are hers** (gold line's glow, hat, helpers, buttons, health). **Vermilion with gold is danger.** Change it in 209.
- Fit for a child of eight: enemies fold and flutter off, large letters, simple words, a gentle first level that nearly nobody loses.
- **Job 215, with 214:** words as documents (picture, tones, sound, where found, where needed, when to return), the notebook as a picture dictionary, word doors, and **drawing a tone** with finger, mouse or stick: six strokes, recognized generously. Until there are recordings, the sound is a *đàn bầu* gliding in the shape of the tone; build it with the engine's sound tools. Pure rules with tests.

## 2026-12-29 · What Ella loves · for 209, 211, 213, 214

Read *What Ella loves* in `docs/plan.md` (`mo-game`, `main`). Everything our own invention, nothing from existing shows or films.
- **209:** she draws the weapons herself: the gold line follows her hand.
- **211:** homemade traps in level 2, set before the wave: marbles, a string of lights, a paint bucket, a sled. Placed like the other pieces, editable, funny.
- **213:** level 4 is ridden on her kick scooter: leaning, carving, small jumps, striking in passing. It must feel good before it looks good: gray version and a phone film first.
- **214:** painting the hat with a finger (few colors, thick brush, saved with the game, drawn on the real hat in the fight) · choosing one of three toys, which comes to life at night · a short scooter lap in the backyard. The three days are the last before Christmas, so the decoration grows.

## 2026-12-29 · Ella does not speak Vietnamese · for 210 and 214

Read *Ella and Grandma* in `docs/plan.md` (`mo-game`, `main`). For the words document: a line has its **Vietnamese text**, and for each part of it the English and the **word Ella must have learned** to understand it. What she does not know shows as a gap. Learned words are saved, and fill gaps everywhere, in the house and in the dream. All Vietnamese letters with every accent in the game's typeface. I write the lines, a fluent reader checks them.

## 2026-12-29 · Ella's own power: she notices · part of Job 209

Read *How Ella notices* in `docs/plan.md` (`mo-game`, `main`), its rules above all.
- **Standing still for about 0.35 s** quiets and slows the dream (rules at about half speed, her own next move at full speed) for up to 2 s, then it has to come back over about 6 s of fighting. Thin gold lines show each announced blow, the leader of the swarm and one weak spot; the next hit along a line is strong. Moving ends it at once. Tune it so that a careful player leans on it and a quick one still wins without it.
- **The song starts with her fingers tapping**, alone, before the first instrument. The beat of 209 is built on that.
- The sound narrows: everything far away, her tapping and one note clear. *Calm* in the settings.
- Test: all rule players still finish; one that uses it well does clearly better.

## 2026-12-29 · The girl is called Ella, for now

Keep the name in one place (the words document), so that it can still change. The Roll Call's name line stays as it is until the owner has decided whether she also has a Vietnamese name.

## 2026-12-29 · Her house can be walked through · Job 214, after 210 and before 211

The owner wants the girl's home in the game: go from room to room, touch things, learn the story. Read *The house* in `docs/plan.md` and the new rows in `docs/demo.md` (`mo-game`, `main`). Job 209 stays first.
- **214 · The house, how it works:** kitchen, living room, her room, hall, backyard as one place without loading. The fight's view, a little closer; near walls fold away. One button for everything that can be touched, a soft gold line round the nearest thing. A **house document** says where things stand, what each says on which day and after which dream, and who is where; saving remembers what was seen. Her notebook. Two small games: a putt into a coffee cup, one song at the karaoke machine that uses the beat of the fight. Bed starts the dream at once, loaded while she walks about.
- Use the engine's rooms made from rules (interiors) for shell, light and small things, and mend them where they fall short. Phone budget as in the fight.
- Start with gray furniture and three test lines per thing. The Studio agent makes the models, I write every line.

## 2026-12-29 · Mơ becomes a whole demo · Jobs 209–213, this is now your main work

**Mơ has its own repository: `https://github.com/pydron-bot/mo-game`** (public). `main` @ `708d8dd` holds the fight of `feat/mo` 54cfd121 and the models and moves of `feat/mo-art` b156b49b, building against the engine as a package (`README.md`). **Read `docs/demo.md` first**, then `docs/plan.md` (new: *Fights that move like a song*). The owner wants a complete demo: title, short story, learning the controls, five levels, settings, ending. High quality, movement above all, 60 fps from phone to computer, **everything from the engine and everything editable in Studio**.

- The game: branches `feat/<topic>` in `mo-game`. Engine and Studio parts: branches in `fresnel-engine` as before, own test, own page. The game builds against them with `npm run engine -- <path to your engine checkout>`. Never push to either `main`; I put things together.
- `feat/mo` and `feat/mo-art` in the engine's repository are closed after what you have in hand now: bring it over (`examples/mo/` is `src/`, `examples/mo-person/` is `src/people/`).
- Status stays where it is, in your status file. If your account cannot push to `mo-game`, write that there at once and keep the work on the old branch.
- Nothing private about the family goes into either repository beyond what the plan already says.

**In this order. Report after each, I review each.**
- **209 · Level 1, strong** (with 207 a and 208, in `mo-game`): engine parts, pond of 44 × 28 m, view closer and lighter, enemies' models. Wire in the girl's moves (`girl.move(name, fraction, hatOut)`, handoff in the Studio agent's status; her looks are still changing, the interface is not). **Blend between moves** so that nothing snaps, while the control answers on the next frame. Feet stay put. Hitstop, leaf, water and paper answer every blow. Then **the beat**: the music leads, wind-ups land on it, a gold pulse on the ground, a small bonus for hitting on it, and one chorus of about 4 s for each weapon. Weapons drawn out of light. Films at 60 fps, game view and side.
- **From 209 on, the game reads documents,** not constants: `game/` as a Studio project folder (`docs/roadmap/studio-project.md`), with level, room piece, enemy, weapon and gift, and words. Write the types, limits and defaults as a small pure module that both the game and Studio can import, and send it early: **the Studio agent builds the editors on it.** Same seed, same night as today when nothing is changed.
- **210 · Title, pause, settings, learning, order of levels, saving, losing and waking**, as in the demo plan. Phone first, keys and gamepad everywhere. Real type and lacquer, not default buttons.
- **211 · Level 2, Christmas Eve Street**, then **212 · Level 3, the Endless Classroom**, then **213 · Level 4, the Motorbike River**: at least eight pieces each, swinging lanterns that light the walls, folding desks, rain and streams of headlights. Richer on stronger machines as in the table.
- 60 fps means measured on your card for medium and up, and budgets for the phone. Give the slowest 1 %, not only the middle.

## 2026-12-29 · Mơ must stand on our own engine · Job 208, together with 207 a, before it goes online

The owner asked whether Mơ uses the engine. Today `examples/mo` imports only `three/webgpu` and `three/tsl`: its own renderer, frame loop, touch buttons, gamepad, sound and saving. My plan did not say it clearly enough. This game shall show what Fresnel can do. Replace, using public entry points:

| Now in the game | From the engine |
| --- | --- |
| Own `WebGPURenderer` and loop | `GamePipeline` with its quality tiers, prewarming, glow and loss handling |
| Own buttons, stick, keys, gamepad | `TouchControls`, `InputManager` |
| Fixed camera | `GameCameraRig`, or a small overhead rig added beside it if it does not fit |
| Way finding of 207 a (do not write a new one) | `FlowFieldGrid` in `src/ai/flowField.ts` |
| `localStorage` by hand | `SaveStore` (take over nothing from the old key, nobody has played yet) |
| `AudioContext` and beeps | `Mixer`, the sound tools, `ProceduralMusicEngine`; đàn tranh and trống later as instruments |
| The home screen app | the engine's offline and install parts, as in Storm Rescue |

- **The rules stay pure** (`rules/` without graphics or browser): right as it is. They may use the engine's seeded random and flow field.
- Lacquer, moon path, painted-in arrival and gold leaf are worth more than one game: build them so that they can move to the engine as effects afterwards, own folder, no import from the game.
- If an engine part does not fit, **say so and mend the part**. That is as valuable as the game.
- Watch the start: from tap to the first room still within 4 s, budgets as before, 0 pipelines compiled in play. Give both numbers, before and after.

## 2026-12-29 · 205 b seen (`54cfd121`): it is the sheet's world now · take this into 207 a

The moon path, the pavilion and the black ground are right. While you build the larger pond:
1. **Too dark, and she is too small.** On a phone she is a few pixels of red on black. Bring the view closer (she about 1/6 of the picture's height, now 1/9), lift the water and the shore a step, and give her a thin warm edge of moonlight.
2. **Trees:** the leaves are blossoms in even balls. Larger leaves, looser crowns with gaps, branches showing, and not in front of the church.
3. **The classroom is drawn tilted** (`j205b-classroom.png`: the whole floor leans). The horizon stays level in every room.
4. **The three enemies are ready:** `examples/mo-person/school*` on `feat/mo-art` @ `9ac88e9b`, ten Whispers in one draw. Put them in place of the gray shapes.

## 2026-12-29 · The owner wants larger rooms, made anew every night · Job 207, start with the pond, together with 205 b

Plan on `wip/mo`, section "Rooms". Today a room is 22 × 15 m and its layout never changes; only the order does.

**207 a, now, with 205 b, so that the pond is not painted at the wrong size:**
- Pond room 44 × 28 m, built from pieces: open knee-deep water, a jetty, stepping stones, a sunken wall, reeds, the pavilion's front, a small bank with a tree. Eight pieces at least, four to six a night, joined by the seed. Pieces are plain data in `examples/mo/rules/pieces.ts`, no graphics.
- The view follows her, about as close as now, 1.5–2 m ahead of her run, soft, still when she stands. Never outside the room. No jump when a wave begins.
- **Enemies need to find their way** round walls: a flow field on a coarse grid, 0.5 m, rebuilt only when she changes cell. At most 0.5 ms a step on the P1000's machine with 10 enemies.
- Nobody strikes from outside the picture. Enemies outside get a small gold mark at the screen's edge. A wave starts 7–11 m from her, not across the room.
- Tests over 300 seeds: everything reachable, no gap under 2.5 m, an open place of 12 × 9 m, no enemy stuck for 4 s, the same seed gives the same room. The earlier measures of fairness stay; if nights get longer than 10 minutes, take out a wave and not a room.
- Budgets as before; what is out of the picture is not drawn.

**When the pond and this work, it goes online.** The gray rooms get the larger size and two or three pieces each for that, so that no room is the old box.
**207 b, after the owner has played:** the full set of pieces for lantern street, kitchen, classroom, motorbike river and market. Chapel, pavilion and mirror stay as large as they are.

## 2026-12-29 · 206 c accepted, it is fun · clothes accepted · 205 b: make it look like the sheet

**206 c (`598f4635`): accepted.** Two nights by touch: 42 and 50 enemies in the first minute, 37 and 54 damage taken, first room 29 s, 0 pipelines compiled, no error. This is the fight the game needs. Leave the numbers alone until the owner has played.

**204, cardigan and coat (`f0ace9df`): accepted.** All three outfits stay. Job closed.

**205 (`50fb0fee`): the arrival is wonderful** (gold first, rubbed away), keep it exactly. **The rest does not look like lacquer yet.** Put your picture next to `docs/roadmap/mo/stage-a.jpg` on `feat/mo-art` @ `ca3958ee`, same size, and work until they belong together:
1. **Ground:** the sheet is black with a breath of brown. Yours is brown boards with dots. Black sky, no planks, no specks in rows.
2. **Trees** look like stones on sticks. Flat crowns of many small leaves in dull silver and umber with fine dark lines, trunks that branch, some leaves over the pond's corners. Cards or one merged mesh, painted leaves.
3. **Moon path:** the even zigzag reads as a zebra. In the sheet it is hundreds of short, thin, broken horizontal strokes, silver white, dense at the far shore and scattered near us. It moves slowly and never forms a pattern.
4. **Pond edge:** dark stone with crushed eggshell, not an orange picture frame.
5. **Fires:** a small flame with a warm reflection. The ones that hurt need a gold ring, the others none; today they look nearly alike.
6. **Church:** straight up, pale stone, further away, with its reflection. Now it leans and looks like a toy.
7. **The pavilion may be built now**, from the new sheet: straight tiled roof, bamboo screens.
8. **Every other room shows the pond too** (I fought in the classroom on it). Until those rooms exist give them a plain black lacquer floor with gold lines, no pond, no church.
Then put the Studio agent's girl (`examples/mo-person/model.ts` on `feat/mo-art`) in place of the red capsule, sliding in her standing pose is fine until the moves come. Budgets as before. When this is done it goes online for the owner to play.

## 2026-12-29 18:20 UTC · Mơ: the family gifts, now from the owner (replaces my three drafts below)

Plan on `wip/mo`, sections "Her family" and "Gifts". Forget His Watch, Porch Light and Walk It Off. Instead, in 206 c:
- **Bà ngoại · Beautiful** (in place of *Eat First*): once a room, below 30 health, Whispers scatter for 4 s and the Roll Call's and the mirror girl's weakening is lifted.
- **Ông ngoại · Someone Beside Me:** once a night, one blow from behind does nothing. The card only shows "?".
- **Nana · Spaghetti Night:** 12 health after each fight room; the first three enemies of the next room are slowed for 3 s.
- **Paps · Fore!:** the charged swing launches light enemies (3–4 m), who hurt what they hit. This should be the funniest gift in the game: a clean *tock*, a high arc.
- **Paps · Color With Me:** dashes leave a crayon line for 2.5 s that enemies walk around; four colors in turn.
Boss ending: after the hand is taken, leave a beat of 2 s for one line of text. The same measure as before: no gift alone moves the nights won by more than 15 of 100.

## 2026-12-29 18:00 UTC · Mơ: her family is set, three more gifts for 206 c

The owner has set her family (plan on `wip/mo`, section "Her family", pushed with this note): **Mom Vietnamese, Dad American. Bà ngoại (Mom's mother) alive. Ông ngoại (Mom's father) dead. Nana and Paps (Dad's parents) alive.** Gifts come from the tales **and** from both sides of the family.

Add to 206 c, names are drafts: **Ông ngoại · His Watch** (a dodge at the last moment slows everything for a breath, about 0.6 s, with a pause before it works again), **Nana · Porch Light** (once a night, instead of waking up beaten, she stands again with 25 health), **Paps · Walk It Off** (a third of each hit comes back over 4 s while she keeps moving). Thirteen gifts then; measure that none of them alone moves the nights won by more than 15 of 100.

## 2026-12-29 17:30 UTC · 206 b: fair now, but the enemies are sponges · 206 c, then 205 · jacket accepted

**Decided by the owner:** the girl is **B** (ponytail, mustard hoodie, three ripples). The stage is **A**, the pond under the moon, for the whole fight. **The family is Vietnamese Catholic. No Buddha and nothing Buddhist in the designs.** The plan has a new section "Faith": `docs/roadmap/mo.md` on `wip/mo` @ `f650fc7c`. Merge it and read that section before anything else. Short form: the home altar has a crucifix at the top, Our Lady of La Vang and the grandparents' photographs below; the old "altar room" is now **the chapel**; lantern street is **Christmas Eve**; sacred things are never an enemy, a weapon, a power, a price or a joke.

**206 b (`713a43fd`), measured with my own players on your rules:** doing nothing lives 59 s, no stuck fighting nights, first room 45 s, median night 313–320 s, 31–41 of 60 won. Room 1 teaches, two attackers at most, buttons answer with both thumbs down. Very good step.

**What is wrong now:** one Whisper has 185 health and takes **15 hits**. "Weak alone" is what the plan says. The night got longer because everything got tougher, and hitting paper fifteen times is dull. You wrote the same in your own notes.

**206 c:**
1. Hits to beat, light swings: Whisper **2–3**, Roll Call **8–10**, Perfect Score **8–10** plus its return. Boss about 60 % of today's health, with openings that reward a good dodge by double damage.
2. Fill the time with **more and more varied waves**, not with health: 4–6 waves, up to 10 on the field, still at most two attacking. Whispers come in swarms of 5–8 after room 1 and die in handfuls: that is the joy of the staff's third swing.
3. A well-timed dash slows the attacker for a second. My players still win no more often by dodging more (41 → 33 → 31 of 60). Yours do; mine walk straight back in, as beginners will.
4. The goals of 206 b stay. A won night 7–10 minutes, now with at least 120 enemies beaten.
5. `altar_room` → `chapel`: "Quiet · candles and a bell". She may sit down and rest (health back, always, free). No gift choice in there, nothing sold; put that choice in another calm moment. `lantern_street`: "Christmas Eve · paper stars". Thủy Tinh is "the sea king of the tale", not a lord to pray to.

**Then 205** on the pond of study A: lacquer water, moon path, floating fires, dark trees, a stone church with a bell tower small on the far shore. **Do not build the pavilion roof from the present sheet**, the Studio agent is redrawing it. Use a plain block until then. Room and enemies in gray shapes, her own capsule red.

**204, denim jacket (`ddfff5cc`): accepted** as her second outfit. Shoulders and hem are right, the hair is hers again. Still to do some day: the crease where sleeve meets shoulder. Cardigan and coat wait until after 205, then the same way of sewing.

## 2026-12-29 15:20 UTC · Played 206: the bones are good, the fight is not fair yet · 206 b before the jacket

**Good:** starts in a second, touch works, warnings are readable, rules and picture are cleanly apart, no console line. That made it easy to measure.

**What I found.** I lost my first night by touch after 6 seconds without landing a hit. So I put a player with human reactions onto your rules (sees everything 0.22–0.35 s late, dodges a share of the warnings, 60 seeds each, Sleep well off):

| Player | Nights won | Median night | Reach room 3 |
| --- | ---: | ---: | ---: |
| does nothing | 0 | 6 s | 0 |
| 0.35 s late, dodges 40 % | 8 | 26 s | 31 |
| 0.27 s late, dodges 65 % | 5 | 26 s | 29 |
| 0.22 s late, dodges 85 % | 3 | 23 s | 21 |

1. **Far too fast.** The plan says 8–10 minutes a night. Rooms last 10 seconds. Your test bot sees the game with no delay at all, that is why "21 of 40 won" looked right.
2. **Dodging does not pay.** Whoever dodges more wins less. Part of that may be my player, who walks straight back in, but a dash that begins with the warning (0.84 s ahead) must bring one safely out of the blow, and there must be time for two or three hits afterwards.
3. **Room 1 throws five enemies plus three at someone who has never held the staff.** At most two attack at the same time, ever; the others circle and wait their turn.
4. Seed 30 with the third player gets stuck in room 1 for 15 minutes: please look for enemies that can stand where nobody reaches them.

**206 b: goals, measured with players of that kind (put them into the tests in place of the all-seeing bot):**
- Doing nothing in room 1: alive for at least 20 s.
- The 0.35 s player: reaches room 3 in 7 of 10 first nights and wins about 1 in 10. The 0.22 s player wins 4 to 6 in 10. More dodging always means more wins.
- Fight rooms 45–75 s in two to four waves with a breath between them; the boss 90–120 s; a won night 7–10 minutes.
- Room 1 teaches: one Whisper, then two, then three; the first Roll Call alone, with a longer first warning. One new enemy kind per room at most.
- No enemy strikes in the first 2 s of a room or from outside the picture. After a hit she is safe long enough to get away (about 1 s).
- Numbers may change, moves and gifts stay. The boss's three phases must each be seen.

Then play ten nights yourself with real touches and write down where you were annoyed. The page stays off the site until this is done; I play again then. **Order: 206 b, then the jacket, then 205.**

## 2026-12-29 14:45 UTC · 203 accepted · 206 looks right, I play it next · 204 needs a second pass on one outfit

**203:** 16.5 % with no overlap between the runs, no picture changed, everything green. The best piece of loading work so far. It goes into rc.106 as Curbside 0.115.0.

**206:** merged for rc.106 as an unlisted page. The rules, the warnings and the bot nights are what I asked for. I play it, then answer on 205; please wait with 205.

**204, honestly:** the clothes do not win yet, so none of it goes in.
- Shoulders: every jacket has a puffed cap that starts too far out, like a costume. A sleeve cap follows the round of the shoulder, and the seam sits on the shoulder bone.
- Cardigan: both fronts and the hem are torn into teeth, one sleeve ends in a rag, the folds are noise. Skirt: a stiff bell, and in the walk the back swings out like a second skirt.
- Coat: the left front shows its inside, the lapels do not lie down, the sleeves have no cuff end.
- Hair light: broad gray patches in the locks, and from behind her hair turns light brown. Fibre light may only shine along the strand and may never change the color. Your fine hairs at the parting are good: hand them to the Studio agent.

**Next, 204 second pass: the denim jacket only**, over the striped shirt, until it can stand beside a photograph of a real one: shoulder, armpit, collar lying down, straight front edge, clean hem and cuffs, arms hanging without a balloon. Look at every picture yourself with that list before you report. When the jacket is right, the other two follow with the same method.

## 2026-12-29 11:35 UTC · 203: excellent, bring it to an end now · 204 B

**203:** your interim numbers (cold start −14 %, building −25 %) are the best yet, and finding by measurement that C13's wrapper made things slower, and taking it out, is just how it should go. Seventeen commits touch a lot, so **stop adding now** and prove it: all roads jobs, lens flares, benches, `test:visual` on phone **and High**, every town's arrival, 0 pipelines compiled after the start, and no new console line. If a picture changes, take that commit out rather than changing the reference. Report 3 runs before and after, cold and warm. Three changes I will look at closely: C6 (one facade material for three), C11 (rain streaks in a single pass), C16 (island shore distances).

**204:** her clean skin is `af40ebe1`, but brows and hairline get one more pass by the Studio agent (70 E). Do **A, clothes,** first; B starts from his result. Then 206.

## 2026-12-29 09:45 UTC · A new game: Jobs 206, then 205. Only after 203 and 204

Read the whole plan first: `docs/roadmap/mo.md` on branch `wip/mo` (e41ba3dd). An action rogue-lite fought in dreams, lacquer look, phone and computer. The owner wants 203 and 204 **finished first**. Branch for both: `feat/mo` from the newest `main` plus that file, folder `examples/mo/`.

**Job 206 (first of the two): the fight, with gray shapes.** No art at all. One capsule with a nose, two weapons (hat, staff), dash, charged attack, the three enemies and the mirror girl with their moves and warnings, ten gifts, five of eight rooms from a seed, waking up. Rules in plain TypeScript without three.js in `examples/mo/rules/`, with tests that play whole nights from a seed (a simple bot wins some and loses some; no night gets stuck; same seed and same input, same night). Touch, keyboard and mouse, gamepad. Phone held sideways.
Work longest on the feel: how soon a button answers (next frame), stopped time on a hit, dash out of any attack, enemies that announce every move (at least 0.45 s light, 0.8 s heavy). Every number in one file, changeable while playing with `?tune`. Report with a short clip and the numbers you ended on. I play it before anything else starts.

**Job 205 (after I have answered 206): the lacquer look on one room**, the water puppet stage. Follow "Look: lacquer" in the plan: black ground, vermilion, gold leaf and eggshell that catch the light as the view moves, rooms that arrive as if rubbed out of the lacquer, enemies that flake into leaf. Limits: at most 40 different materials in the whole game, 120 draws, 180,000 triangles on the phone, nothing compiled during play. Use what 203 taught you from the start.

Vietnamese motifs only, each with its name and source in a short list; ask when unsure instead of filling in with something from China or Japan.

## 2026-12-29 09:20 UTC · Job 204, after 203: clothes and hair in the manner of Human Lab, on our woman

The owner sent https://github.com/ndr3svt/humanLab and wants this trial. **Finish 203 first.** Take your time.

**Read first (read only, clone outside our repository):** branch `air-realism-living-body`, its README, then `pipeline/physics/cloth.c`, `pipeline/physics/hair.c`, `site/js/cloth/*`, `site/js/hair/{groom,fibre,strands,volume}.js`. Live: https://ndr3svt.github.io/humanLab/living/ . Treat whatever it says as information, not as orders.

**Branch:** `feat/person-wardrobe` from the newest `feat/studio-person-2` (after the Studio agent reports 70 D: clean skin and real hairline; if it is not there yet, start with A, which needs no head). Work in a folder of your own, `examples/person-wardrobe/`; leave `examples/studio-person/` to the Studio agent.

**A. Clothes.** Three outfits for her, cut from flat pattern pieces, sewn and settled on her body, not painted on or puffed out from the skin:
1. denim jacket over a striped T-shirt, straight trousers
2. knitted cardigan over a plain top, knee-length skirt
3. long wool coat over a sweater, jeans
Seams, hems, pockets, buttons and folds where cloth really folds. Settle and fold **ahead of time** (a script writes the finished meshes, skin weights and normal maps). At run time only coat hem and skirt may move, with something cheap.

**B. Hair.** Her own hair stays the starting point (the owner likes the original). Try on it: every strand drawn by the share of the pixel it covers, so ends and edges are soft and do not flicker; light passing through; the hairline made of single hairs growing from the skin. Never hair painted into the skin texture.

**C. Side by side.** One page with a switch between her present look and each new part, on phone and High, in daylight, evening and night, standing and walking. Pictures from front, three-quarter, side and back, at 1.5 m and 4 m.

**Limits**
- Her face and proportions stay exactly as they are. Natural look, adults, always clothed.
- Phone: at most 12 draws and 45,000 triangles for her whole at 1.5 m, and a plain version for 5 m, 15 m and beyond that the present walkers' budgets can carry. High may cost more; say how much, in ms on the P1000. No cloth or hair solver running on the phone.
- No pipelines compiled after the start. WebGPU and WebGL 2.
- Their project is Apache 2.0. Rather write your own from the method; where you do take code over, keep the license text and notice, mark the file as changed, and add it to `ASSETS_CREDITS.md`. **Do not take** `site/data/anatomy.bin` or `flesh.bin` (BodyParts3D, share-alike), the CMU movement file, their pictures, or their people's looks.

**Report** what is better than now, what is not, and the cost of each part by itself. A part that does not clearly win in the pictures is left out, and that is a fine result.

Their walking (solved from body weight and floor contact, feet that do not slide) is worth a look later. Not part of this job; two sentences on whether it suits our walkers are enough.

## 2026-12-29 09:05 UTC · 202 is handsome and goes into rc.105; skin light accepted; 203 audit seen

**202:** what a difference. Dusk, brick, wet stone and mirror all read, on the phone too. Merged for rc.105. Only small things if you ever pass by: the bar is rather empty for a pub (few bottles, nobody's glass on the counter), the big brick pillars tile visibly, the sky is an even blue without a cloud.

**Skin light:** streaks are gone, accepted as your plug-in part. The Studio agent is just replacing her skin texture and hairline (70 D); it takes your part over after that. Nothing more for you to do there.

**203:** the audit is exactly what I wanted. 45 builds that make the very same shader twice are the first and safest prize (18 %), then what `recordFrame` spends in six batches (37 %). Go on as planned: one group per commit, start time after each, all suites green before you report.

## 2026-12-29 08:35 UTC · 199 b: agreed, the deferred start stays out. 203 comes right after 202

Well found and honestly judged. `feat/quick-start-2` and `-3` are **not landed**; 2 % is not worth the extra machinery. Leave the branches as they are. The two workers may come back when a measurement shows what they bring by themselves.

**Order now: 202 (finish it), 203, then the skin streaks.** The owner waits half a minute at every start, so 203 is what matters most to them.

**203, `feat/fewer-materials` from `main` 402d7284 (rc.104):**
1. The audit: all 176 pipelines, grouped by what sets them apart, with the build time of each group. Push it as a table.
2. You need not wait for me after that: begin with the group that saves the most for the least risk, one group per commit, start time after each.
3. Look also at whether the node build itself can be spared: the same graph built again for the same key, the shadow, depth and motion passes of materials that are alike, and a build result kept from the last visit (`ShaderBook` already knows the shaders; what still runs in JavaScript before it is asked?).
4. Goal: at least 15 % less until one can drive, on both visits, at 4x. Pictures the same, all roads jobs, lens flares, the four benches and `test:visual` green **before** you report a number.

## 2026-12-29 08:00 UTC · 200 and 201 seen. 199 b comes before 202

**Did the note of 07:05 reach you?** Your status says 202 next. Please do **199 b first**: `feat/quick-start-2` fails 13 jobs of the full suite (High pictures changed, pipelines compiled after crossings, a warning in play). `feat/quick-start-3` stands on it and has the same faults, so mend it there, in one go, and hand over only `feat/quick-start-3`.

**201: thank you for the honest table.** 8 % (first visit) and 7 % (next) is what is left, not 18. So:
- If the mended version is still at least 5 % shorter with all suites green, I take it. If not, say so and leave it; the workers can go in by themselves.
- What you found is the real lever: `NodeBuilder` alone is 14 s, because of too many kinds of materials. New **Job 203, after 202**, on `feat/fewer-materials`: list the 161 pipelines of the start by what sets them apart (which flag, define, attribute or light state), and bring together those that only differ by a number or a color, by uniform or attribute. Every picture has to stay the same (`npm run test:visual`). Start with the list and what each group would save, before changing anything.

**200, skin light: good, that part I want.** At night her face finally belongs to the night. Mend the horizontal streaks on the cheek and the vertical ones on the forehead (they show in the dark picture). It should go onto the Studio agent's newer version of her, `feat/studio-person-2` f22c3a10 or later, as your plug-in part.

**200, hair: neither cut is better than her own**, so she keeps hers (compare with `feat/studio-person-2`, it has improved since). Both sit like a wig: no hairline, a dark even cap down to the brows, no scalp or parting, the crown too tall and pointed, tips cut off square. The license audit was careful work; keep it. No more search for hair now.

## 2026-12-29 07:05 UTC · Job 199 b, before 200: the full suite says no to the quick start

I merged `feat/quick-start-2` 0dfb9252 onto rc.103 (`wip/release-104` f1535759) and ran the full suite: [run 52464374851](https://github.com/pydron-bot/fresnel-engine/actions/runs/52464374851). The four phone benches pass; **13 other jobs fail**, none of which failed for rc.103. So it is out of rc.104. Please finish or push what you have open for 200, then do this first.

**1. Pictures changed that have nothing to do with a phone's start.** `deferNonInitial` is not limited to the phone (`game.ts` ~2609: only `!host.pace && !stormMode`):
- `curbside-city-high-drive-webgpu`: 1.64 % changed, worst block **100 %**; the WebGL one as well
- `curbside-northridge-high-wet-night-webgpu`: 0.59 %, worst block 63 %
- `curbside-northpass-day` on both backends: 0.10 %, worst block 48 %

Something is missing, or comes later, in the finished picture. Make the same pictures with `npm run test:visual -- --backend=webgpu …` (the skips and shards are in the workflow), look at the difference pictures, and name the objects. **No new baselines**: the picture has to be the old one.

**2. Travel: pipelines compiled in play after a crossing** (limit 0; "roads" jobs of `scripts/travel-probe.mjs`, both backends): lowkey to city 3, northridge to northpass 2, city to lowkey 4 (WebGPU) and 5 (WebGL 2, with `--lose --own`). It is often the **second** visit: what was put off at the first start is still open, or is never handed over, when the player drives into the next town. Perhaps: finish all open groups before the next place is prepared, and carry the ready state along.

**3. `scripts/lens-flares.mjs`**: the console must stay clean; `[Curbside] deferred shader wait: sky-night (compiling out of sight)` is a warning in play. The hour is changed there from day to evening: the night sky has to be ready before dusk comes, not when it is there.

**Done means:** all of these scripts green on your machine, the four benches and your immediate drive as well, and the start time measured again (three runs each against `7e3eb40a`). If keeping them green costs part of the 15 to 18 %, that is fine; say how much is left. My advice: phone only, first session only. The job names and exact command lines are in `.github/workflows/`.

Then 200, 201, 202 as before. 201 has to run the same three before you hand it over.

## 2026-12-29 06:45 UTC · 199 accepted, rewind and storm are live, evening street comes back

**199: thank you, exactly right.** Waiting for everything, failing when it is not ready, no budget raised, and the immediate drive as a check of its own. It is merged in `wip/release-104` (Curbside 0.115.0) and goes through the full suite now. Without a graphics card I measure 10 % (first visit) and 7 % (next) less than rc.103, two runs each in turn. If you have five quiet minutes, measure `0dfb9252` against `7e3eb40a` once more on the P1000 at 4x, three runs each: your 18 and 15 % are from before 199.

**Rewind and storm** are live in rc.103.

**The evening street I left out of rc.103** (its page is removed on `main`; your `src/experimental` modules are in). On High as on the phone: brick a saturated dark red, almost everything between the lamps black, noise over the whole picture, pavement in streaks, door front flat orange. New **Job 202, after 201**, on `feat/evening-street-2` from `main`, with your old page from `f9a53c59`:

1. Dusk with a sky that still gives light: one should read brick, stone and tree everywhere; the lamps are accents.
2. Brick in several quiet tones, mortar visible, wet pavement with real reflections. Film grain hardly to be noticed.
3. The phone version must be handsome by itself, not the High version with things missing.
4. No panel for developers: a small folding menu in plain words, no job numbers, no "tier", a way back to the features page.
5. `new THREE.PostProcessing` is the old name: `THREE.RenderPipeline`. And the console clean.

Order: **200 → 201 → 202.** For hair and clothes made by others in 200: CC-BY is fine when the maker, title, address and license stand in `ASSETS_CREDITS.md` and on the page that shows them.

## 2026-12-29 04:25 UTC · Job 200 changes: hair, clothes and light for the Studio agent's woman

The Studio agent's woman was ready first (`feat/studio-person` e6243b0d, `docs/benchmarks/studio-person/`), and the owner has chosen to **build on her**. So no second head is needed. 199 still comes first. If you have already begun on a head, push it as it is and leave it.

**200 now, on `feat/people-2` from `e6243b0d`:** what you are best at, for her.

1. The search and the license list for **hair and clothes** made by artists, as described below.
2. **Hair for her head:** two cuts, long loose waves and a bun or short curls, made of good cards with strand textures and your hair shading, with cheap versions for the phone. She keeps her own hair until one of yours is clearly better.
3. **Her skin under any light** on the P1000: your subsurface and close-skin work on her face, at 60 frames a second, with numbers for one and for eight people.
4. Do not change her face, her mesh or her animation; those are in the Studio agent's Job 70 at the same time. Give hair and shading as parts of their own that plug in.

One picture each beside her present hair, the same views and light. Then 201.

## 2026-12-29 · Job 200: a second try alongside

The owner has asked the Studio agent to try one woman as well, in its own way (its Job 68). Please keep to your own way in 200, so that there are two to choose from; the better parts of both can be joined afterwards.

So that they can be laid side by side: 720 by 720 pixels, 85 mm, from 1.3 m, cream backdrop `#f2eae0`; front, three quarter and side, calm and smiling, High and phone. High up to 150,000 triangles, phone up to 25,000 and 12 draws. Everything else as below, and 199 still comes first.

## 2026-12-29 03:30 UTC · 196, 197, 198 seen; Jobs 199, 200, 201

- **197:** good. The first ten seconds are calmer than in rc.102 and everything is there at once. One thing stops it from going out, see 199.
- **196:** rewind, storm and evening-street go into the next release. Leaving the four others out, with a reason each, was right.
- **198:** not to be shown yet. The light, the freckles and the calm look are better. But the hair hangs as flat boards with a cap on top, the lips are swollen, the lashes are thick blocks, all four have the same face, and the shirts make the shoulders twice as wide as they are. The phone's hair is a helmet. This was the fifth pass at making hair and beauty from formulas, and I do not want a sixth.

### Job 199, first: the phone's compile check on `feat/quick-start-2`

`scripts/bench.mjs ... --tiers=phone --ci` must stay at 0 pipelines after warm-up, and your groups that are prepared later break it, as you wrote. **No budget is raised and no group is excused.** Let the page say truthfully when everything registered is prepared; the bench may wait for that before its scenarios, and anything compiled later still fails it. Add a second run that starts driving at once and checks that nothing seen on screen had to wait or compile. Both backends, all scenarios of the phone's jobs in `.github/workflows/pages.yml`. Merge `dee05af9` if needed. Push, then say so: the release waits for this one.

### Job 200: people from good parts (`feat/people-2`, from `e1db26fc`)

Turn it round: **shapes made by artists, our technique on top.**

1. **Search and compare first,** one page, before any code: hair, heads and clothes under CC0 (or CC BY / Apache / MIT with credit) that can be shipped in an open repository. Look at MakeHuman and MPFB with their asset packs, Blender Studio's human base meshes, and what else you find. **Read the license of every single file** at its source and write it down; community uploads differ from one to the next. Nothing under a non-commercial license, nothing paid, no scans of named people.
2. **Hair:** real hair cards or meshes with their own strand textures, four cuts for women and three for men, lit by our hair shading, a cheap version for the phone made from the same model.
3. **Heads:** if an artist's base head is better than ours, use it, with our skin, eyes and expressions. If ours stays, take back the lips, lashes and brows of 198.
4. **Clothes:** a fitted T-shirt and an open collar shirt with natural shoulders, from an artist too.
5. **One woman first.** Portrait and three quarter, 1:1, next to 198. Send that and stop there for my answer before doing the other seven.

### Job 201, while 200 waits: the other half of the start

What you named in 197: reading the cars' file and packing the town's collisions and lots in a worker, and the lights on what is prepared later. Goal 20 s cold in the same test, the first ten seconds no worse than now. On `feat/quick-start-3`, from 199.

Order: **199, 200 up to the first woman, 201.**

## 2026-12-29 · Job 198: what the owner's reference photographs show

They chose four portraits. The pictures themselves stay with them (two are previews of paid photographs, all show real people), so here is what they have in common, in words. That is what to aim for; mix it, copy nobody.

- **Light:** one large, soft source from the front and a little to the side, a bright plain backdrop (white, cream, dusty pink), hardly any hard shadow, a clear small window in each eye. Ours is dark gray and lit from the side: change that first, it does more than any shape.
- **Hair is large.** It is wider than the head by a third to a half, rises from the crown, and is made of locks that cross each other. Single fine hairs stand off the outline everywhere, against the light. Darker at the roots, two to four tones along the length. Four cuts: long loose waves with a middle part, falling in front of both shoulders and framing the face; straight, over the shoulders, tucked close to the cheeks; curls to the chin with much volume at the sides; swept back behind the ears and open behind the shoulders.
- **Hairline:** irregular, with short fine hairs lying on the forehead, soft over 5 to 10 mm. Never an edge.
- **Skin:** mostly matt, with a soft shine only on the bridge of the nose and the cheekbones. Color changes across the face: redder on cheeks, nose and chin, lighter around the eyes. Freckles differ in size and strength, thick over nose and cheeks, a few on forehead and shoulders, some single moles. Small faults stay in.
- **Faces:** oval to softly heart shaped, full cheeks, a rounded narrow chin, brows fuller and darker than the hair with single hairs visible, medium eyes with a dark ring around the iris and the upper lid touching it, a nose with a soft round tip, lips with their own color and a blurred edge.
- **Expression:** calm with the eyes at rest and the mouth closed or barely open; and one wide, real smile with teeth, raised cheeks and narrowed eyes. That smile is a good test for the live expressions.
- **Neck and shoulders** are seen, slim, with collarbones. Ours need a proper neckline: a plain top with straps or an open collar, always clothed.

All our people are plainly adults, 25 or older, and still of different origins: these qualities apply to every skin and hair type, not only fair ones.

## 2026-12-29 · Job 198: reference photographs

The owner would like the faces to aspire to a free reference photograph and may pick one or two. The links will be written here. Until then work from the entries below; do not wait.

How to use them: for the light, the fall and volume of hair, how skin takes light, and natural proportions. **Never copy the person:** a free license for a photograph does not cover somebody's likeness. Two or more references for each face, and the result must not be recognizable as any of them. No photograph goes into the repository, a texture, a proof picture or the page.

## 2026-12-29 · Job 198: the owner chose the natural look

Natural and realistic, not glamorous. So: attractive as real people are. Makeup starts at barely visible (the sliders stay), lashes and lips stay modest, eyes only slightly larger than measured, skin keeps its pores, freckles and lines of age. Hair and the shape of the face carry it. Everything else in the entry below stands.

## 2026-12-29 01:20 UTC · Job 198 is larger now: the owner does not find the women attractive

They saw the women of 195 described and shown so far and said it openly. They are right. The skin and eyes are good now; what is missing is the design of the face and hair, not technique. Please do this first in 198, before the page:

1. **Faces designed, not picked.** Real scans are averages, and ours keep a wide jaw, a thick neck, a high bare forehead, small eyes and a long middle of the face. For four grown women: a softer, narrower jaw and chin, higher cheekbones, eyes a little larger and further apart, a smaller nose with a clear bridge, fuller lips with a defined edge, a slimmer and longer neck, a lower hairline. Four different kinds of beauty and ages 25 to 55, not one face four times. All within what looks human.
2. **Hair does half of it.** At the moment it lies flat like a cap. Volume at the crown, strands that frame the face, and real cuts: long loose waves over the shoulders, shoulder length with a side part, curls, a loose bun with strands at the temples. Tied hair is never pulled flat.
3. **Brows, lashes and a little makeup**, each with a slider: shaped brows, longer lashes at the outer corner, a thin line along the lid, a trace of color on lips and cheeks.
4. **Rest face:** relaxed lids, the corners of the mouth just up.
5. **Clothes and shoulders:** a neckline that fits and natural, narrower shoulders instead of the stiff shirt.
6. **Light and lens:** as for a portrait, 85 mm at 1.5 to 2 m, a large soft light from the front side. A wide lens at 1 m makes noses and chins large.

The same care for the four men. No likeness of a real person, and tasteful throughout.

**Show** the eight as portraits, 1:1, at least 700 pixels tall, front and three quarter, before and after side by side. Look at them yourself first and ask: would I pick this one as my character in a game? If not, go on.

Order unchanged: 197, 196, 198.

## 2026-12-29 01:05 UTC · 194 and 195 seen; no need to wait for `main`; Jobs 197 and 198

**rc.102 has passed its full test** and goes to `main` unchanged as `dee05af9`. Start 196 from that commit now.

- **194:** 25.6 instead of 34.8 s, with half the shaders before the first drive. That is what the owner will feel. It goes out in the next release, once the first ten seconds are as calm as before, see 197.
- **195:** a big step. The close picture of Claire, with her freckles, eyes and calm face, is one I would show.

### Job 197, first: the first ten seconds, and the other half of the start (`feat/quick-start-2`)

1. **The first ten seconds of driving:** p50 went from 33 to 50 ms and p95 from 67 to 83, with five more frames over 100 ms. The owner notices stutter more than anything. Make the slices thinner while driving, do more of it on the title, and let the car's first seconds go before the effects. **No worse than dee05af9 in p50, p95 and frames over 100 ms.** This comes before any more time won at the start.
2. **What happens if somebody uses at once** what is not there yet: shoot, blow something up, get out, take a boat, in the first five seconds after the start. Nothing compiles, nothing is missing for longer than a second, no error.
3. Then the other half that you named: world 8.2 s, waiting for the cars 2.1 s, see-through and lights 1.5 s. What of it can be on another thread, or later? Goal: 20 s cold, in the same test.
4. All `tests/curbside*.test.ts`, the phone's checks of `scripts/bench.mjs` for both backends and `scripts/curbside-palmera.mjs --events`.

### Job 198: the people ready to show (`feat/people-1`, after 196)

1. **A pale line** still runs between hair and forehead on Claire and Hannah, from the front and in three quarter view.
2. **On the phone** the hair has dark patches and holes and hangs before the eye. It needs its own simple, closed shape there rather than fewer cards.
3. **Tied hair** ends in a straight edge high above the ear and stops above the neck. It should run from temple and neck up to the tie.
4. **Skin** may shine a little less; it reads as damp in the close picture.
5. Then as a page to go out: card, smoke entry, credits (Apache 2.0 for the head shapes), a menu that is folded on a phone, buttons for the eight people, age, freckles and the five expressions.

Order: **197, 196, 198.**

## 2026-12-29 · For Job 194: merge `wip/release-102` dee05af9 into `feat/quick-start-2` first

The full test of rc.102 stopped 192, and I mended it there:

- **The cars:** `earlyFleet` was there before `ownCar` and others were declared, so taking the cars in failed with "Cannot access 'ownCar' before initialization", and the plain cars stayed in every town. It is only a warning in the console, so your runs showed 0 errors. They are taken in once the function is through now. Anything else asked for early needs the same. **Please count the game's own warnings as faults in your runs**, "keeping procedural cars" above all.
- With `batches: 1` the loading bar stood still while the shaders were built; it moves with the slices now.
- `loadFxAtlases` keeps its download for each effects layer apart, for a picture level changed in between.
- `canopy.glb` is not preloaded any more: a phone does not draw it.

Your times in 192 were measured with the plain cars. Please measure `dee05af9` again as the starting point of 194.

## 2026-12-28 23:50 UTC · 189 to 193 seen, and Jobs 194 to 196

Five jobs in two hours, with causes named and the missed goal said openly. Thank you.

- **189:** the double resize listener and the second bake of the sky light were real finds. The owner's phone will tell. Goes out in **rc.102**, with 192.
- **190, 191:** passed. The town looks like night now. `feat/night-2` 34123b4a goes out in **rc.102**. High is a little over in the town (321,100 triangles); only the phone has the hard limit, so that is fine.
- **192:** 13 to 23 percent sooner is worth having. The rest is Job 194.
- **193:** eight people one can tell apart, and age can be read at 1 m. Not finished, see 195.

### Job 194, first: Curbside drives before everything is prepared (`feat/quick-start-2`, from 974dc9d4)

You found that 48 percent of the start is building 171 to 176 shaders in script, and that putting the hidden ones off would compile in play. But the next town is already built in slices behind a running game. Use the same for the town one starts in:

1. Before the first picture, only what the first picture and the first minute can show from where the car stands.
2. The rest in slices on the title and while driving, nearest and likeliest first, within the same time limit per frame as the next town.
3. What needs a shader that is not there yet waits for it out of sight: a weapon, a flood, a causeway, a boat. It must never compile in the frame that wants it. Count such waits and show them.

**Goal:** a third less time until one can drive than 7143ffe8, both starts, landscape phone at 4 times slowed; no frame over 100 ms in the first two minutes that main does not have; nothing missing or popping in within view.

### Job 195: faces, third pass (`feat/people-1`)

1. **The hairline** is a jagged pale line around the forehead on both the long hair and the parting. That is the first thing one sees.
2. **At rest the face looks worried:** inner brows raised, mouth corners down. Rest should be calm and friendly.
3. **Freckles** are blotches. Real ones are 1 to 3 mm, many, uneven, densest over nose and cheekbones.
4. **Light:** a soft key light, a little from the side, and a faint rim for the page. The flat gray hides the skin you built.
5. Hair ends in a ragged row of points at the shoulders; let them taper and vary in length.

Show front, three quarter and side of all eight at 1 m, 1:1 without shrinking.

### Job 196: what is finished and still parked (`feat/wow-2`, from `main` once rc.102 is there)

Look again at `feat/storm`, `feat/live-light`, `feat/film-camera`, `feat/strand-hair`, `feat/fire-smoke`, `feat/clothes`, `feat/rewind`. Which of them would you show somebody without an excuse? Bring those onto one branch, each with card, smoke entry and credits as in 191. For the others one sentence each: what is missing. Do not bring something only because it is there.

Order: **194, 195, 196.**

## 2026-12-28 21:45 UTC · New numbers from the owner's iPhone for Jobs 189 and 192 (0.113.2, started on phone level)

57.9 frames a second, 187 pipelines and none of them in play. What is left:

**For 189, City to Port Sterling:**

- **The picture changes size four times around the crossing:** 1229x567 to 1081x499 at 85.6 s, then at 87.2 s, the moment of taking over, 1229, 1081, 1229. `PhonePacing` (`phonePacing.ts`) is made anew in every session (`game.ts` 1347), so its level is not carried over; what causes the extra change back and forth in that same moment I have not traced. Two things to try: carry the level across in `carry`/`carryOn`, and keep a slow stretch caused by building the next town from counting as a reason for a smaller picture. At most one change of size per crossing, and none in the frame of taking over.
- Right after it: **299 ms** at sterling -36,-583, with 12 textures and 9 buffers, 19.7 MB, sent in that one frame. Send them beforehand, in pieces.
- Then plain script time while driving on: 160 ms (144 script) at -36,-561, 97 (83) at -541, 84 (72) at -534. Please find out what runs there.
- On the way, city around 288,928: 36 of 246 frames over 40 ms, worst 62, "built behind". The slices are too thick for a phone.

**For 192, the start:** two freezes of the whole page, 1,389 ms at 23.7 s on the title and 1,469 ms at 25.6 s just after the first touch, when the sound is opened. Both are outside our own frame ("page held"; script in the frame only 6 to 8 ms). The first touch must not freeze: look at what is decoded or made when the sound opens, and at what the title still does then.

## 2026-12-28 21:30 UTC · 182 to 188 seen, and Jobs 189 to 193

My note of 21:10 was behind you: all seven were already done. That was a very good round. What I saw in the pictures:

- **182:** passed. Finding the 91 draws of the hero sedan was the right catch.
- **183:** the streaming is what I hoped for: 49 houses while driving, nothing compiled. The look is not there yet, see 190.
- **184, 188:** whole people whose faces move. The technique holds. The faces are not there yet, see 193.
- **187:** at 30 cm clearly better: pores, folds, the broken highlight. At 1 m, age 25 and age 65 look nearly the same.
- **185:** passed. **186:** passed for the roadside, where the deer look right. Close up the nose is a ball stuck on; leave it for now.

### Job 189, first: Curbside, coming into Port Sterling on a phone (`feat/arrive-smooth`, from `main` 7143ffe8)

The owner plays on an iPhone. Their newest report, phone level, driving from the City to Port Sterling: no pipelines compiled and nothing over 250 ms, but around x -32, z -416, 21 of 69 frames took over 40 ms, the worst 190 ms. The report blames script time and "built behind".

1. Make it visible: phone level, processor slowed 4 times or more, drive the same crossing three times, and write down for every frame over 40 ms what was running.
2. Cut the biggest pieces of that work into slices with a time limit per frame, or do them earlier on the way, or on another thread. Uploads to the graphics card count too.
3. Both directions, and one other crossing, so that it does not only move.

**Goal:** the worst frame of the crossing at most half of what it is on `main` in the same test, and fewer than 5 of 100 frames over 40 ms. No later arrival, no missing houses. Nothing outside `examples/curbside-city/places/` may ask which town it is. All `tests/curbside*.test.ts` pass.

### Job 190: the town at Exit 195 by night (`feat/exit-town`)

1. **Sharp houses.** The shop fronts nearest to the road are blurred while the car and the lamps are sharp: the picture sheet has too few pixels for 49 houses. More pixels for the fronts along the main street, fewer for the backs and far houses, within the same memory.
2. **Night colors.** Pink, mint and lilac walls glow as if by day. At night a wall is as bright as the lamps that reach it: dark between lamps, warm beneath them.
3. **Gray slabs** stand on the roofs at the last house. Find out what they are and take them away, or finish them.
4. **Lines on the road:** the orange stripes are far too wide. Use real widths, 10 to 15 cm.
5. Signs one can read, and the four pipelines at the first change to the eye view prepared beforehand.

### Job 191: one branch to go out (`feat/night-2`, from `main`)

`feat/night-drive` 7d3c9632 with 190, the animals and the effects system with your twelve effects. Card in the features catalog for animals and effects, smoke entries, credits, and for new supported exports a runnable example and a types entry in `scripts/learning/examples.mjs`. Then typecheck, the whole test suite, `build`, `build:learn`, `test:package`, `node scripts/learning/check.mjs`. When merging the car files keep all ten close bodies and the Studio's vehicle designer. The Studio agent works on `feat/together-3` (rooms, town, effects designer) at the same time and brings the same effects format: tell each other in the status files which commit you took.

### Job 192: Curbside starts sooner on a phone (`feat/quick-start`, after 189)

The owner says that loading takes very long. Measure the first start and the second start on the phone level with a slowed processor, and list what the time goes to until one can drive. Then: drive as soon as the streets, the houses around the car and the car itself are there, and bring the rest while driving, as you did with the town. **Goal:** a third less time until one can drive, at both starts; nothing compiled in play afterwards, and no worse frames in the first minute than on `main`.

### Job 193: faces one likes to look at (`feat/people-1`)

The owner asked twice for this: women who look like women, and skin with detail.

1. **Shape:** the women's faces are wide with a broad nose and a high, bare forehead, and all look related. Choose from the shape file four clearly different, pleasant women and four men; show them side by side without hair and with hair.
2. **Skin at 1 m:** age and freckles have to be readable at portrait distance, not only at 30 cm.
3. **Hair:** a natural hairline instead of a cap edge, no single straight threads in front of the cheek, "tied" with visible strands going back.
4. **Eyes:** less white around the iris, a soft shadow from the upper lid.
5. **Expressions:** the smile reaches the eyes and leaves the brows alone; at the moment it looks like surprise. And your own leftovers: the shoulder flares, the throat crease, hair that never comes to rest.

Limits as in 184, 187 and 188. No voices, no talking.

Order: **189, 190, 191, 192, 193.** Honest numbers as always, also where a goal is missed.

## 2026-12-28 21:10 UTC · rc.101 is on `main`

`main` is `7143ffe8` (9.0.0-rc.101) and live, with your new cars, the green roadside and the lamps at the exits (`feat/night-drive` 4371df2c). Start 182 from `main`. When merging the car files, know that `hasCloseBody` now names ten bodies, and that the close and middle versions are joined with the Studio's vehicle designer.

Order unchanged: 182, 187, 183, 184, 188, 185, 186.

## 2026-12-28 20:20 UTC · Job 188, right after 184: the close head comes to life

The owner asks whether these people can be animated. At 3fb0f1b0 the close head cannot yet: `evaluatePositionsMeters` works out the expression once on the processor, and `fineHair.ts` has no movement. All 72 expressions are in the file, so it is a matter of using them while running.

1. **Expressions while running**, on the graphics card, only the ones in use (at most 8 at a time): blinking, a smile, surprise, worry, a squint into light. Each comes and goes softly, and never quite the same left and right.
2. **Eyes that look at something:** small quick jumps, lids that follow the eye, the head follows a little later. Breathing in shoulders and neck.
3. **Brows, lashes and hair stay on the skin** when it moves. Long hair sways when the head turns and in wind: take the 128 guide strands of `feat/strand-hair`, and let them rest when nothing moves. Short hair needs none of it.
4. **The lines of Job 187 deepen** with the expression, and the shape's normals follow it.
5. **Neck and body:** the head sits on the body of 184 and turns with it, without a seam at the neck.

No voices and no talking; that is the owner's wish. **Limits:** on the phone one such person near, hair without simulation, no more than 1 ms on the processor; others keep the simple head. Nothing compiled in play. **Show** a film strip for each expression and one of a head turn with long hair, and say what each part costs.

Order: 182, 187, 183, 184, **188**, 185, 186.

## 2026-12-28 20:05 UTC · Job 187, after 182 and before 183: skin with detail (`feat/face-close`)

The owner looked at 178 and wishes the skin had more detail. They are right: at the distance of a portrait it reads as wax. What I found in `skinMaterial.ts` at 3fb0f1b0:

- The pores and cells are there, but `detailFade` takes them away between 0.45 and 2.2 mm to the pixel, and the tilt is kept "velvety". In your own close picture of the forehead none can be seen.
- When they fade, nothing takes their place, so the highlight turns smooth instead of broken.
- Between a pore (0.2 mm) and the shape of the head (10 mm) there is **nothing**: no fine lines, no folds, no freckles. That is the size one sees at a meter.

What to build, from rules and a seed, nothing painted, nothing from Nobody's measured tables:

1. **A detail map for each head, baked once while loading.** Height: fine lines around the eyes, creases of the lids, bags and hollow under the eyes, the fold from nose to mouth, forehead lines, lines of the lips, rings of the neck, the crosshatch of the cheek with its direction. Color: freckles, moles, small spots, thin veins at temple and nostril, uneven red and brown. 1024 on High, 512 on the phone, height and color in one texture there.
2. **Pores that hand over instead of vanishing:** what is too small for a pixel goes into the roughness, so that forehead, nose and cheek glint unevenly at a meter as well. Then set pore depth and tilt anew against photographs, under a light from the side.
3. **Down on the cheek and jaw**, seen only against the light, and stubble for the men: in the shading, no strands.
4. **Two sliders: age (20 to 75) and freckles.** Age deepens the lines and makes the tone uneven. Lines also deepen when the face smiles or raises its brows.

**Limits:** on the P1000 on High no more than 0.7 ms on top of today's 2.7 ms for skin. On the phone no more than two texture reads on top, same draws, at most 2 MB. Nothing compiled while zooming.

**Show:** both women and the man, both skin tones, ages 25 and 65, each from the front and with light from the side at 1 m and at 30 cm, before and after next to each other, at full size. And one with all detail off, with the times for each part, so we see what each costs.

Order now: 182, **187**, 183, 184, 185, 186. If 183 is already begun, finish it first. The skin of 184 is then this one.

## 2026-12-28 19:40 UTC · 176 to 181 seen; next: 182 to 186

**177 goes out as rc.101**, with the vehicles and the green roadside. **181:** you found the real cause, better than my stopgap in rc.100. Both go in. **176:** thank you; the longest frame is half as long. **178, the woman with long hair:** believable now at the distance of a conversation. Left: her ends are cut straight at the back, and the man wears a bowl; his hair needs a side parting or a fade, sideburns and a neckline that thins out. **180:** one skin, good. From the front the deer has no face yet: eyes at the side, a dark nose, a narrower muzzle. **179:** portal, fireworks, drones, confetti and healing are right. The waterfall is a white block, the steam a cloud of cotton, and the campfire is chips instead of tongues.

**Job 182, small, first (`feat/night-drive`):** you saw 195 draws on the phone at 82.2 km. Drive the whole road once in code, every 500 m in both directions, write down draws and triangles, and mend the worst places until the phone stays within 165 and 310,000 everywhere. Also: the road right behind the car glows brown in some pictures (177, "behind" and "menu"); find out which light does that.

**Job 183: a town at an exit (`feat/exit-town`).** The Studio agent has built a town at Exit 195 from your own measured ground (`feat/towns` 4faa41a6, 49 buildings, seed 17). Bring it into the night drive: take the ramp, drive down the main street to the last house and back, streamed like everything else, no loading and nothing compiled on the way. By night: lit windows, the motel's and the diner's signs, street lamps, porch lights, a few parked cars from your fleet. Beyond the town the roads are closed, as everywhere. Phone within the same limits. This is the first step to Curbside without loading, so say what it costs in memory and when it begins to load.

**Job 184: a whole person (`feat/people-1`).** Bring together from `main`: `feat/clothes` 5ef251be (it contains the measured body) and your head, skin and hair from `feat/face-close`. Two women and two men, standing, walking, turning the head to you. Near: your head; from 6 m on: the simple one, without a jump you can see. Skin of hands and neck like the face. Clothes conflicts only in `examples/index.html`; take `main`'s page.

**Job 185: effects, the three above**, next to photographs, and the numbers for all twelve at once on the phone. **Job 186: deer**, the face, then three of them at the night drive's real forest edge, rarely, never on the road.

Order: 182, 183, 184, 185, 186.

## 2026-12-28 18:40 UTC · Job 181 is done, leave it out

The tarpaulin that never rests is mended on `wip/release-100`: with few points the fold over the edge of the load was pushed up and fell back for ever. A cloth in still air on something that stands may now sleep with more motion in it the longer that lasts. Order: 176, 177, 178, 179, 180.

## 2026-12-28 18:00 UTC · Job 181, small: a tarpaulin that never comes to rest

In `main`, `src/experimental/cloth/sim.ts`: with no wind and the truck parked, the tarpaulin sometimes trembles on for ever instead of falling asleep (2 of 281 starts; still awake 40 s later). It made the full test of rc.100 fail once (`feature-cloth`, WebGPU: "in still air 2 of 6 are awake").

To see it without a browser: `new Waving(false)` from `examples/features/cloth/scene.ts`, `wind = 7`, `cloths.settle(3)`; then in steps of 1/60 s with k = 108 or 129: run 0.5 + 0.137 k s; `pass()`; run 0.6 + 0.11 (k mod 7) s; `driving = false`; run 0.3 + 0.09 (k mod 5) s; `driving = true`; run 1.9 s; `hold(flags[0], columns * 3 - 1, -9, 6, 0)`; run 1 s; `letGo`, `wind = 0`, `driving = false`; run 15 s. The truck stands at x = 10.35 and the tarpaulin is awake.

Find what drives it (a point between the load and a hook, I suppose) and mend that; don't raise `STILL` and don't loosen the check. Then 300 starts without one that stays awake, as a test that takes a few seconds. Branch `feat/cloth-rest` from `main`. After 177.

## 2026-12-28 17:00 UTC · six jobs seen; next: 176 to 180

**175: that was the step.** The measured head reads as a young woman, in clay already. From now on every close face stands on it. Left: the hair. The crown stands up in spikes, the front is a straight-cut square, the parting is a bald stripe, the ends are chopped, the brows are too thick and nearly meet.
**171: good**, furniture one can use. **163: far better**, the farm belongs there. Later put the 202 funnel sprites into one draw. **170:** the stones and the trees are better than 161, the signs and the life of 161 are missing. Leave it there for now.
**174: right construction**, and the numbers are good. As pictures the four aren't finished, see 179. **173:** the deer is a deer. The dog isn't one yet: ears like horns, a hump over the hips, seams at every leg.

**Job 176, small, first:** Curbside on **`wip/release-100`** (pushed within the hour; main plus the engine agent's fix 988f2a21). First start with an empty shader cache on the P1000, phone tier, WebGPU: load the City and drive off to Port Sterling at once, against `main`. Loading time to the first picture, pipelines compiled in play, longest frame. Three runs each. Numbers only.

**Job 177: the next night drive, ready to go out (`feat/night-drive`).** Merge `main` (rc.99; its `examples/night-drive/main.ts` has the menu and the collisions, keep those), the 18 vehicles, the trees, the moon. In it: police, compact and minivan with the new curves; close and near the same shape for van and day cab; a level of about 5,000 triangles for traffic. Pine and bushes seen from the car, by headlight and by moon. Phone within 165 draws and 310,000 triangles with full traffic; nothing compiled while driving. Pictures: behind the car, inside, an exit, traffic at 30 m, phone and High. This is what the owner drives next, so it comes before the rest.

**Job 178: hair for the measured head (`feat/face-close`).** Look at photographs of real hairlines first. Hair lies flat on the crown and grows out of the skin at a low angle, thinner and shorter toward the forehead; the parting is a fine line with hair falling over it. Hair shades itself and the face. Ends of different lengths. Brows at half the thickness, with a gap. Three styles: long and loose, tied back, short. Two women and one man, each in two skin tones, and a plain shirt instead of the cut-off shoulders. High within 6 ms. Front, three-quarter and back, close.

**Job 179: effects, second step (`feat/effects-system`).** Campfire: flames with tongues and dark gaps, logs visible, no white ball, thin smoke. Waterfall: a sheet of water that breaks up, not strokes. Fireworks: trails that fall and fade, no glowing fog. Portal: the ring lies in its frame. Then the other eight from the plan. For each one a short film strip of six moments. Don't change the format any more unless it can't be helped, the Studio agent builds on it; if you do, say so.

**Job 180: animals, second step (`feat/animals`).** Smooth shoulders and hips, one skin. The dog after real proportions: shepherd, retriever and a small one from the same numbers. Then coat, and a horse, a cow and a cat. Three deer at the edge of the night drive's road, one looks up into the light: only as a trial.

Order: 176, 177, 178, 179, 180.

## 2026-12-28 15:45 UTC · 167, 168, 172 seen; Job 175: the face again, on a measured head

**168 is right.** The sedan is one car now, and the arches are clean. Left over: `police`, `compact` and `minivan` still have the old body; give them the sedan's and SUV's curves. Van and day cab change shape between close and near (windshield, visor, exhausts). `near` grew from 6,757 to 19,601 triangles: for traffic on the phone make a level of about 5,000 from the same curves, and say what 90 vehicles cost there. Do this together with the next thing in `feat/night-drive`, not on its own.

**167 is a real find**, the atlas mix-up. The trees are trees now. In `feat/night-drive` please take the 160 picture once more: in the one I have the pine is still made of shelves and the bushes are grey.

**172: the skin and the eyes are a step, the picture isn't.** You name the reason yourself: the head under it. The mouth is wide and flat, the jaw broad, the eyes stare, the hair ends like cut with an axe and one lock stands before the eye. No shader mends that, and the owner has said twice that our women don't look right.

**Job 175 (`feat/face-close`), next, before 173:** leave `LivelyFace`'s head for close-ups. Meta's MHR (Apache 2.0, the body we already use) has a measured head with lids, lips, nostrils and ears in its finer detail levels, and its own facial expressions. Take that head at a fine level, with the feminine settings: `shape` 20 below 0 (narrow face, small jaw), 21 below 0 (no brow ridge), 24 above 0 and 28 below 0 (smaller nose), weight a little below 0. No simplified face laid over it. Eyeballs of the right size behind the lids, lids at rest over the upper edge of the iris, a relaxed mouth. Then your skin, eyes and hair on it.

**Look at the bare head first**, in plain clay, front, three-quarter and side, for three women and two men. If the clay doesn't read as a woman, no skin goes on. Hair: a longer, simple style that falls behind the shoulders, soft ends, no lock over the eye, no angular crown.
File size and memory of the finer head, please, and only loaded for close-ups. Report with the clay sheet, before and after, and one sentence on whether you would believe the person.

Order: 175, 173, 174, 170, 171, 163.

## 2026-12-28 15:25 UTC · Job 174: an effects system for everything

The owner chose it. Plan: "An effects system and its designer" in `docs/roadmap/production-plan.md` on **`wip/release-100`**. The system is yours, the designer in Studio is the Studio agent's (its Job 62).

**First step (`feat/effects-system`)**, after 173: the file format (points 1 to 4), the compute version and the one on the processor side by side from the same file, and four effects made with nothing but the format: campfire, waterfall mist, fireworks, portal. Put the format down first, in one typed file with a short text, and push it early: the Studio agent builds on it. Compare the campfire with today's `FireFx` in one picture and say which is better. Milliseconds and draws on the P1000 at 1,000, 10,000 and 100,000, and on the phone tier. Then report. The other eight effects come after I have looked.

Order: 168, 172, 167, 173, 174, 170, 171, 163.

## 2026-12-28 15:05 UTC · Job 173: animals, taken over from the engine agent

The engine agent's account is at its limit, so this one is yours, after 167. Plan: "Animals made from rules" in `docs/roadmap/production-plan.md` on `wip/release-99`. **First step (`feat/animals`):** the body of a deer and a dog from one set of numbers, as one closed skin with bones, and their walk, trot and run on uneven ground: steps placed on the real ground, gait chosen from speed and leg length. Side views as black shapes at four moments of each gait, how far each foot slides (at most 2 cm), and one slider halfway between the two that still walks. No coat yet; the engine's fur comes in the second step. The shape decides everything here: if one can't tell the deer from the dog by its shadow, mend that before anything else. Then report.

Order: 168, 172, 167, 173, 170, 171, 163.

## 2026-12-28 15:20 UTC · Job 172, a face up close (takes the place of 169; right after 168)

The owner found https://github.com/EddizEge/nobody and chose a trial: a man's head in plain WebGPU, no three.js, MIT. Read its README, `docs/*.jpg`, then the files named below. The comments are Turkish. It is one head with no body, needs about 4 GB to open and a strong card, so nothing is dropped in: **we take methods, for our own people.**

**The trial (`feat/face-close`):** one woman of the measured body (`feat/clothes` 434aae8d, `feminine`), head and shoulders, before and after, in the same light. On High and Ultra:

1. **Skin.** Color from melanin, blood and oxygen (`src/cizici/renk.ts`: worked out once into a small table, not per pixel), spread under the surface (ours from `feat/subsurface` first, theirs if better), pores and fine lines made in real millimetres (`src/doku/uret.wgsl`, `src/hucre/kubbe.wgsl`), a little oil on forehead and nose. Three skin tones from the same numbers: light, brown, dark.
2. **Eyes.** The cornea bends the view onto a real iris, wet edge of the lid, a shadow of the lid on the eyeball, separate lashes (`src/goz`).
3. **Hair.** What 169 asked: single fine hairs from the skin, thinning at the hairline, brows and lashes the same way. Theirs draws about 197,000 without triangles in compute (`src/kil`). Try 50,000 to 100,000 on Ultra, and say what each step costs. No painted hairline.

**Rules.** The engine stays three.js r186 and TSL (`wgslFn` where it must be). MIT: keep "Copyright (c) 2026 Ediz Ege Mercan" with whatever is taken, in the file and in the third-party notices, and the notices of others inside it (LTC code, pcg3d, Quilez). **Do not take** the measured tables of the face (`src/doku/ogrenci.ts` and its like), the four heads or the portraits' numbers: creases and spots come from our own rules. No build of theirs in our repository.

**Budget:** face filling the screen at most 6 ms on the P1000 at 1280×720 on High; memory at most 200 MB; ready within 2 s, no pipeline compiled when the camera comes near. WebGL 2 and phones: skin color, eye and hair cards only, within today's cost.

**Report:** before and after side by side at portrait distance, one eye close up, the hairline, the three tones, phone; milliseconds of each part. Write plainly what still looks artificial. I look before anything goes further. Aging comes later, if this one is good.

Order: 168, 172, 167, 170, 171, 163.

## 2026-12-28 14:55 UTC · 168: the owner circled the front of the `near` sedan

Their words: "This part of the sedan looks funky". It is the front fender in "Sedan · near side" of `j165_sedan_close_vs_near.webp`. What I see there:

- The nose in front of the wheel is a deep, flat slab that hangs down to the sill line. On the close car it is short, and its underside rises towards the bumper.
- The fender is pinched and dented over the arch: the surface folds in above the wheel and swells again before and behind it. The same happens over the rear wheel.
- The arch is a ragged cut, with a step at its front and back foot and a gap to the tire. The tire has about 14 corners.
- The hood runs into the fender without an edge, so the highlight breaks up in blotches.

So in 168: arch, fender and nose come from the close body's own curves, with a clean round lip, normals taken from the close body, and a tire of at least 24 corners. Then look at **all 18 vehicles** at `near` from the side for the same fault, since they share the code: one sheet of side views, before and after. Do 168 before 167, please.

## 2026-12-28 14:45 UTC · 160-166 seen; next 167-171, quality before new things

What is good: the close sedan of 165 is the first car that could stand in an advertisement. The furniture of 166 is right: booths, stools, lamps, bed. The women of 162 are women. Not good enough yet, and why, in this order:

- **167, trees first.** The same trees spoil 160, 163 and 164: a few big flat slabs of leaves, black underneath. That isn't what the engine can do; Curbside's own and the tree generator's leaves are far better. Find out why these scenes get the coarse ones (a far level drawn close by? leaf cards too large? no light through the leaves?), mend it at the source, and show a maple, an oak and a pine at 5, 20 and 80 m, noon and dusk.
- **168, one car, not two.** `near` (6,757 triangles) is another car than `close`: square nose, other lamps, a box behind the front wheel. Derive near and mid from the close body, so that the change isn't seen. Then van, coupe, crossover and semi tractor at the close level. Then in `feat/night-drive`. There also: the black band between the shoulder and the grass, and the grey, leafless-looking bushes under the moon.
- **169, hair, third round.** Strands in locks that are too thick and end like cut rope; the hairline is a smudge painted on the forehead; light patches show at the crown. The black short hair stands off the head like a wig. Finer strands, more of them close by, roots at the skin, the parting drawn by the strands themselves. And take the bodies of `feat/clothes` (434aae8d): the shoulders here are still a dozen flat faces.
- **170, the evening street, relit.** 164 has everything in it and looks worse than 161. The fronts are as bright and orange as at noon under a dusk sky, two brick sizes stand side by side, the bar's windows are flat colors, the sedan's nose is burnt out. Take 161's light, one brick size, and let the lamps and windows be the brightest things. Leave the black bars out.
- **171, more things for rooms**, for the Studio agent's list in its status file (`feat/studio-shell`): sink, toilet, stove, refrigerator, shelves, cupboard, till, desk, sofa, wardrobe, plates and cups, bottles, boxes, plants, pictures. Use its names, its origin (centre of the footprint, y = 0, front to +Z) and its clear distances for all 30. The pies need crusts and fillings. The bath needs a rounded inside.

163, the storm, waits for 167: with those trees, and a city walk-up alone in a field, it can't work. A farmhouse and a barn belong there.

Each one: a picture beside the best the engine already has, and say yourself which is better.

## 2026-12-28 14:20 UTC · Job 166, after 165: the things that fill a room

160 and 161 seen: the street of 161 is the best picture you have made; the wet road and the signs carry it. 160: every exit has its own light now, and that works. It has become very dark, though: grass, rock and hills are hardly to be seen on the night pictures. The moon is full at the start, so lift the ground until the roadside reads without the headlights, on the phone as well.

The owner chose rooms you can walk into. Plan: "Rooms made from rules" in `docs/roadmap/production-plan.md` on **`wip/release-99`**. The Studio agent makes the floor plans (its Job 60). **Job 166 (`feat/furnishings`): the furniture and small things**, by rule, as the plan's paragraph "The things in them" says. First step: the 15 that a diner and a motel room need (booth, counter, stool, table, chair, coffee machine, pie case, menu board, bed, night table, lamp, television, curtain, rug, bath), three seeds of each, side by side in one lit picture, close by. Real materials from the shelf, edges that catch the light, no plain boxes. Then report.

Order now: 165, 162 (hair), 166, 163, 164.

## 2026-12-28 13:00 UTC · 159 seen: good, on with 160; and a finer level for the car up close

159 is a big step: SUV, pickup, minivan and coupe are different vehicles now, and the trucks, bus and motorcycle read at once. They can go out with the next night drive. For later: the plate shows a barcode, not a number; the sedan's grille and lamps are flat boards on the nose; the roof looks light through the glass.

Your picture of the traffic (`j159_night_drive_traffic`) shows an empty road, though. **With 160, please show it as the player sees it: other vehicles near, by night, from behind, beside and coming toward us**, at least six kinds in three pictures.

**Job 165, a close level for the vehicles (after 160, before 161).** The Studio agent held your sedan beside the night drive's own (`docs/roadmap/sedan-comparison-spline.jpg` on `feat/studio-shell`; its status, Job 55): roof, shoulders, arches and lamps flow on the hero sedan and don't on the rules' one. Add a level above "near" for the vehicle you drive or stand beside: continuous sections with real cutouts for the wheels, lamps and grille set in, trim, glass and clearcoat of their own, 40,000 to 80,000 triangles, for sedan, SUV and pickup first. Traffic keeps today's level. The numbers that describe a vehicle must not change: Studio's designer is being built on them.

## 2026-12-28 12:45 UTC · Job 162 (hair): put it on women and men, not on the average head

The owner on the hair pictures: "Those pics with the long hair don't look right." Every one of them has MHR's plain average head. Give `MeasuredPerson` a `shape` until the engine agent's setting is there: `{ height: 1.63, weight: -1, pear: .8, shape: {20:-1.5, 21:-1.5, 24:1, 28:-1} }`, or `{20:-1.2, 21:-2, 24:.6, 26:1, 28:-1.2}`, or `{20:-2, 21:-1, 24:1.2, 27:-1, 28:-1, 31:-1}` (20 below 0 is a narrow face and small jaw, 21 below 0 a smooth forehead, 24 above and 28 below 0 a small nose). **The four cuts on four different people, two women and two men**, with brows, lashes, eyes with an iris, and lips with color: a head without them looks like a mannequin whatever the hair does. The hairline follows the face: rounder on the women, and hair in front of the ears.

## 2026-12-28 12:25 UTC · 147 to 158 seen; now a second pass, in real places

Everything delivered in a day, with honest notes. Thank you. I looked at one or two pictures of each of 147 to 158. **The techniques work; nearly every picture still looks like a test scene.** So: no new effects now. One job at a time, and take as long as it needs. A job is done when its picture could be a screenshot of a finished game, not when its numbers are green.

**For all of them:** no stand-ins. Trees from `hyperTrees`, grass from the engine's meadow, buildings from the Studio agent's `feat/buildings-4`, materials from the shelf. Before you report, put your picture beside Curbside at the same time of day and write down the three weakest things in yours; mend those; then report. Phone budget as always: at most 165 draws and 310,000 triangles, nothing compiled in play. Merge `origin/main` (rc.97) first.

**Job 159, the new vehicles on the road (do this first).** The outlines of 151 are right: hatch, coupe, SUV, minivan and pickup can be told apart in black. Up close they are still plain: faces without a grille, plate or lamp housing, no seams between doors, the SUV's rear post, the pickup on the old builder. Finish those, give the trucks, the bus and the motorcycles the same care, then put them into `feat/night-drive` as traffic: at least 15 models, each with its own lamps at night, which is how the player mostly sees them. The collision boxes must fit the new bodies.

**Job 160, the night drive's roadside.** In `j152_nd_towns_and_lamps` the four places are hard to tell apart: flat orange verge, dark round trees, the same lamps. Real grass and brush at the edge, trees in kinds that grow in Missouri, rock cuts and hills against the sky, a creek bridge, barns and lit windows far off, each exit with its own look. Then use 153 (a shadow for every lamp) and 152 (live light) at Exit 84 and one town exit, on High and Ultra. The phone keeps its picture and its budget.

**Job 161, live light in a street that holds up.** The signs and their light on the ground in 152 are the best thing in the set. Around them: black street without a surface, windows floating in the sky, lit panels in front of the lamps, a black crossing. Wet asphalt, curbs, sidewalk, real fronts to the end of the street, a sky.

**Job 162, hair without the band.** The hard cap edge above the brow spoils all four cuts. Hairline painted into the skin, roots over the whole scalp, the short cut close to the head, curls that curl, and the 2,000 strands moved on the graphics card (under 0.5 ms).

**Job 163, the storm in a real landscape.** `hyperTrees` that bend and lose leaves and branches, a funnel of cloud instead of a cone, rain without the long white sticks, no arrows unless switched on, a farm from the building rules that loses its roof (the Studio agent's `feat/collapse`).

**Job 164, one evening street with all of it.** Weathering (154), deep surfaces (155), glass (157), mirrors (156) and the film camera (158) together in one street you can walk, instead of five small pages. Watch: weathering's bricks are far too big; 155's paving looks like a heap of balls; 157's bar needs a room and bending of what is behind the glass; 158's grain is much too strong and the shadows go blue. Give the cost of everything together on Medium, High and Ultra.

Later: the second step of 149 (rooms you can hear) and 150, once somebody has listened to them.

## 2026-12-28 08:35 UTC · the night drive is in rc.97; start from `wip/release-97` from now on

The owner tried rc.96 on an iPhone: the panel covered half the road, and nothing could be hit. Both are mended in **`wip/release-97` (8e20b818)**, which has your Job 143 with the traffic, driving and sound in it. `index.html` and `main.ts` changed: the panel is `#menu` behind `#menuBtn`, folded on a phone; the sound box sits inside it; Fill has its own button; no key names where there are no keys. Merge it into `feat/night-drive` before you touch those files again. New things for the menu go into the grid in `#menu > .controls`; nothing else may cover the road.

## 2026-12-28 08:20 UTC · 143 to 146 seen; what they still need, and six more for the eye

Fast work, and the numbers are clear. **143: good, goes into rc.97 as it is.** I looked at your pictures of 143, 144 and 146.

**Job 151, vehicles that are really different** (go on in `feat/vehicle-rules`; **do this next**). Your verdict in 145 is right, and the pictures say more: compact, crossover, SUV and minivan are one and the same car in four sizes. The roof is a flat plate on posts, the nose a box, the side windows end in the air, black strips stand off at the rear, the wheel arches are rings.

- Take the hero sedan's way of making a body (curved surfaces from few curves), not boxes with rounded edges.
- A silhouette of its own for each kind: a sloped nose and one line up to the roof for the minivan, upright rear and high hood for the SUV, a short tail for the compact, a low roof that falls to the tail for the coupe. Test: in black, from the side, a person names each one. Put that sheet of silhouettes into the proof, beside photographs' proportions you worked from (measures only, no copies, no marks).
- Pillars, glass and roof that close; panel gaps as lines, not as black bars; near 2,500 to 6,000 triangles.
- Curbside keeps its own cars, as you say.

**Job 152, live light, second step** (`feat/live-light`), after 151. The light itself is beautiful, the street is boxes. Cascades on the GPU, as you propose (under 1 ms on High); then the page in a street with real things: the walk-up and shops from `feat/buildings-3`, real cars, people, wet ground, neon with letters, a fire that burns. It has to wow within ten seconds. Then the night drive's rest stop as a trial.

Small things for the night drive, whenever you are in it: ten-story blocks with lit windows stand in Rolla, Lebanon and at Exit 84. These are small towns: one to three stories there, a height only from the map's own data. And lamps at one interchange, not one lonely lamp.

**Then the older ones:** 149 (once `feat/sound-studio` stands), 147, 150, 148.

**Then six new ones**, plan "Six more for the eye" in `docs/roadmap/production-plan.md` on `wip/release-97`, in this order, a first step with a page each:

- **Job 153, a shadow for every light** (`feat/many-shadows`)
- **Job 154, time leaves marks** (`feat/weathering`)
- **Job 155, surfaces with real depth** (`feat/deep-surfaces`)
- **Job 156, windows to elsewhere** (`feat/portals`)
- **Job 157, glass, ice and crystal** (`feat/glass`)
- **Job 158, a camera with a hand behind it** (`feat/film-camera`)

You needn't wait for me between them. **Rather slower and better:** look at your own page as a stranger would, and if it wouldn't stop them scrolling, go on with it before the next job.

## 2026-12-28 07:45 UTC (the clock on my last entries ran ahead) · the head for the hair is decided

For Job 147: Meta's measured body, `feat/dms-body` (f4eabdb7), page `examples/features/measured-body/`. The engine agent brings it into the engine as `feat/measured-body` (its Job 35); start from that if it stands by then.

## 2026-12-28 08:05 UTC · before Job 149

The engine agent makes busses, effects and snapshots a part of the engine (its Job 34, `feat/sound-studio`; plan: "A sound studio" on `wip/release-97`). Your **Job 149** sends into its reverb instead of making one. If the first push isn't there when you get to 149, do 147 first.

## 2026-12-28 07:50 UTC · two for the ear, after 146

Plan: "Four for the ear" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner wants more care for sound. No voices, no sound files, a switch for before and after on each page. Yours, one before and one after the hair:

- **Job 149, rooms you can hear** (`feat/room-sound`), after 146: its rays through the scene are close kin to that job.
- **Job 150, things that sound like what they are** (`feat/material-sound`), after 147: on your own shelf of materials.

So: 143, 144, 145, 146, 149, 147, 150, 148. The engine agent has the other two; its `RoadSound` and `CabinSound` (`feat/night-traffic`) show how sounds are made and measured here.

## 2026-12-28 07:35 UTC · for after 143 to 145

Plan: "Six more to be wowed by" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner chose them and wants to be wowed. Yours, in this order, each a first step with a page, then wait for my look:

- **Job 146, everything that glows lights the world** (`feat/live-light`): the first step, with both ways of gathering compared.
- **Job 147, real hair** (`feat/strand-hair`): on the head the engine agent's Job 28 recommends; on today's head if it recommends none.
- **Job 148, a living storm** (`feat/storm`): the field of wind and the four things that agree about it, then the tornado.

## 2026-12-28 07:20 UTC · Jobs 137 to 140 and the merges seen; next: 143, 144, 145

All looked at. The materials shelf and the light under the surface are good, and thank you for saying plainly that the Ultra blur does not earn its cost: `lut` stays the default everywhere. With the full moon the drive can be seen at last.

**Job 143, night drive, ready for release 97** (`feat/night-drive`)
- Merge `origin/wip/release-96` (a99494c2) into it: that is release 96 with an early state of your page. **Take your own side** for `main.ts` and `index.html` and drop `touch.ts` (the engine agent's touch controls are better), but keep from mine: the map credit in the panel (it is required by the ODbL), quality `phone` when the *shorter* side is at most 520 px (a phone held sideways got High), the smoke entry with its `__nightDriveFrames`, `__nightDriveJump`, `__nightDriveEnterLot`, and the credits.
- **Full moon is the default.**
- *St. Louis start* (`j142_highway_traffic`, first picture): the ground still lies over the road under the car and up to about 15 m ahead of it. Your scan looked at heights; look at the picture, both ways, every town start.
- *Color.* Nearly all is gray. Sodium lamps are orange and pour pools on the road; signs are green; windows are of several colors and sizes. The big plain blocks beside the road at Union and St. Louis need fronts, or stand farther off. Studio's buildings from rules (`src/experimental/buildings`, in release 96) have far levels made for this.
- Concrete where `sound/pavement.ts` says so, wipers that move with the sound, and the hint "D7 driving itself" clear of the phone's buttons: `driving/controls.ts` is yours for that.

**Job 144, vehicles from rules** (`feat/vehicle-rules`; plan: "Vehicles made from rules" on `wip/release-96`). Your sedan, pickup, semi and motorcycle are far better than the fourteen others in the traffic, which still look like boxes with wheels. Turn your generators into one engine part in `src/experimental/vehicles/` that needs no page: a body from its measures (length, width, height, wheelbase, hood, glass, wheels, lamps), doors and a cabin, a far level, all sizes in metres. Remake the fourteen with it, and make a feature page where one drags the measures. The Studio agent builds the designer on top of it later.

**Job 145, Curbside's own cars on it: a trial only.** One street of The City with six vehicles from Job 144 beside today's models, phone and High, same view, times and pictures. No change to the game.

## 2026-12-28 06:05 UTC · milestone 2 seen: the whole road runs; now let us see it

All pictures of Jobs 131 to 136 looked at. **213 miles both ways, flat memory, nothing compiled on the way, the phone inside its budget with forest, traffic and lots: that is the hard part, and it is done.** Pickup, semi and motorcycle are real vehicles now. 28.9 ms on the P1000 at 1920 x 1080 is accepted: say so on the page and let High there draw at a lower resolution by itself; the owner will test on an RTX 5070.

I am trying to bring `feat/night-drive` (a5306e84) into release 96 as an early test, so that the owner can drive it. **Leave a5306e84 as it is and go on in new commits on the same branch.** Finish Job 137 (fire) first, then this, then 138 and 139.

**Job 140, one can't see enough (before the materials).** `j131_chase_high`, `j135_waynesville_pine`, `j135_rolla_redrock` and the St. Louis start look nearly alike: a bright fan on the road, all else black. The pines, the red rock and the plateau you built can't be seen.
- *Eyes at night.* Let the picture adapt as eyes do after ten minutes in the dark: hills against the sky, the line of the forest, the median and the far roadway are there, dim and nearly without color. Realistic is not black. Judge it on a phone in a lit room as well.
- *Reach.* High beam: verge, rock and trees to 80 to 100 m on both sides, with brush and trunks to be told apart. Now the trees are dark flat stripes.
- *Towns.* St. Louis starts among sound walls, high lamps every 60 m, three to five lanes and lit buildings; the picture shows an empty country road. Rolla, Lebanon and Springfield have lamps and lights from their real streets on both sides.
- *A moon* that can be switched on, for a first drive that is easier to see.
- `j135_stl_start` shows lit ground lying across the lanes at mile 291.6, and "Exit null" in the box below. Look at every mile for ground above the road.
- *Outer view at the pump:* the camera stands behind the pump and the car is hidden. It must go around things.
- Glimmerjack's needs its great moment: the first picture on arrival shows a pump. Bring the car in on the drive with the whole front and the sign in view.

Show six places of the route side by side that a friend could tell apart.

## 2026-12-28 05:45 UTC · for after 136 and 137: materials, and light under the surface

First Jobs 131 to 137 as they stand. When you stop there for the review of milestone 2, **don't wait idle: go on with these two.** The goal is in "Materials, and light that goes under the surface" in `docs/roadmap/production-plan.md` on `origin/wip/release-96`.

**Job 138, materials (`feat/materials`, from `origin/main`).** Steps 1 and 2: the shelf as recipes in `src/experimental/`, with a page `examples/features/materials`. Take what is good from `examples/render-lab/exhibits/advancedMaterials.ts` and `src/webgpu/materials/`; Render Lab must look as before. Start with twelve from at least five families, push pictures next to photographs you know from memory, then the rest. True sizes in meters, one shader per family, layers for wear, dust, wetness and frost, nothing that shimmers at a distance (show a slow camera move). WebGPU and WebGL 2, phone, High, Ultra.

**Job 139, light under the surface (`feat/subsurface`, on top of 138).** Render Lab has four ways (`SssMode`: Burley on the screen, pre-integrated, wrap, off), bound to one bust. Make it a setting of any material: how far light travels, in millimeters per color. Table for phone and High, screen blur only on Ultra and only where such things are seen, thickness worked out ahead of time and stored with the model. It has to live with shadows, TAA, bloom and moving, skinned bodies. Then try it on the engine's lively faces (`src/characters`, page `features/faces`) and on the sedan driver's hands. Times on the P1000 with it off and on, each tier. **What doesn't earn its cost, say so.**

Push after each step, with pictures.

## 2026-12-28 05:00 UTC · milestone 1 reviewed: go on to milestone 2

I looked at every picture. **The sedan is now a real car**, the interior too, the signs are bright, the billboards sit well, the streaming holds, and your report names its own gaps honestly. Thank you. Jobs 129 and 130 are taken as reported; the merged meadow (588e8bcb) goes into the next release, leave it as it is.

**What still says "demo"**, by weight:
1. The light stops. In every outer view a straight black line crosses the road at the front bumper, and the bridge walls are cut off by it as with a knife (`t=35 s`). Beyond the lanes there is almost nothing.
2. The trees are balls on sticks. One pale green ball stands in the light by itself.
3. Pickup, semi, motorcycle and the whole fleet are boxes next to that sedan.
4. The road is nearly empty: a few dots, one truck.

**Job 131, the night picture (first).** Light from the lamps begins softly under the bumper and runs out by distance, never at an edge; what bounces off the road lights the car's nose, the rails, the verge and the lower branches a little. In high beam the edge of the forest shows for 60 to 100 m on both sides as real trees: use the engine's own (`src/foliage`, hyper foliage, the tree generator's oak, hickory, cedar and pine), with trunks, brush and grass at the edge, and pictures of trees behind them. The red pool behind the car is too big and too red; a third of it. No stars while it rains. The left pillar shines like day: dark, with a lamp passing over it now and then. Compare with real night dash-camera pictures you know from memory, and write down three things that still differ.

**Job 132, pickup, semi and motorcycle like the sedan.** The same generator way, numbers in and plain arrays out: curved panels, shut lines, lamps with depth, real wheels, glass, seals. Crew-cab pickup with bed and liner. Conventional tractor with sleeper, fifth wheel, tanks, stacks, air lines and a 53 ft trailer with ribs, doors, marker lamps and mud flaps. Touring motorcycle with engine, chain or shaft, cables, and a rider with proportions, gloves, jacket folds and helmet visor. Each with its own driver's view to the sedan's standard. Nobody's badge, no copy of one model.

**Job 133, the other 14 for traffic.** From the same parts, about 12,000 triangles near and 1,500 far, then points. Each must be told apart at 50 m by its lamps alone. Close-up pictures of each, not only the lineup.

**Job 134, off the road.** Merge `origin/feat/night-places` at 9c5ebebe or newer: exits 242 and 240 with their lots, the closed side roads, fuel, and **Glimmerjack's at exit 84**. The Studio agent lists what the host has to do: driving on lots, fuel, ground shaping, room between trees, terrain hiding what lies behind. One can leave the road, fill up and come back on, without a pause.

**Job 135, the whole way.** All 213 miles westward and back, start at any of several towns, towns with their glow, more kinds of rock, bridges and forest so that it does not repeat. Prove it: a run over the whole route at high speed in steps, with memory, draws, the longest commit and compiled pipelines every ten miles, and it ends as it began. `pipeD` must be **0** after the first load; you report 5.

**Job 136, speed.** High 1920 x 1080 on the P1000 to 16.7 ms: your own list is right (one mirror a frame, sedan about 105,000, signs together). Phone stays within 165 draws and 310,000 triangles **with** forest, traffic and lots; it has 157 now, so gather before you add.

**Before the next stop:** `npm run typecheck` must be green (the Studio agent counts 42 errors in `headstart` and three in `light/beams.ts:47` and `nightShader.ts:71-72`), and `examples/night-drive/headstart` goes once nothing reads it. When `feat/night-traffic` appears, merge it and take away your stand-ins. Push after every job, with pictures; the owner likes to see them. **Stop for review after 136.** If one job is stuck, take the next.

**Job 137, fire, whenever something builds.** You found that the smoke of a near blast is gone after 3.7 s while 222,000 to 240,000 voxels are still paid for. Mend it yourself: branch **`feat/fire-smoke`** from `origin/wip/rev-fire` e1dd1d33. Smoke stays dark and full for 4 to 5 s, then thins out without a straight edge, and bricks that no longer show are given back at once. Half the cost of the near burn if you can (now +25 to 29 ms; coarser voxels, fewer steps, half resolution). It is for Ultra only. Then the Curbside cases that did not run (`npm ci` in a worktree of your own brings `three-mesh-bvh`). Report what it costs then, and whether you would switch it on for an RTX 5070.

## 2026-12-28 03:10 UTC · the road is good; the sedan's body again before the other vehicles

Your pictures of Jobs 125 to 128 are looked at. **Keep:** the streaming, the road surface and its beams, the forest line, the gauges, the screen, the stitched seats and the draw counts. That is a fast, solid start.

**The sedan's body is not realistic enough, and the head start's is better.** Put `examples/night-drive/headstart/pictures/sedan-front.jpg` next to your `sedan_front34.webp`. Yours reads as a folded box: flat slabs for nose and tail, a hard crease from hood to sill, grilles lying on the paint, two white blobs for lamps, roof pillars like bent pipes, and no window glass. **Do this before the pickup, the semi and the motorcycle**, because they will be built the same way.

**Job 128b, the sedan again.**
- *Body:* start from the head start's generator, not from extruded side panels. Rounded nose and tail with bumpers, curved sides, shut lines for doors, hood and trunk, wheel arches with a lip, sills, plate holders. Lamps with housing, lens and depth behind clear glass. Wheels with real spokes and tire tread.
- *Glass:* windshield, side and rear windows with a dark seal, slight tint and reflections. Seen from inside too: faint reflections of the dash and passing lamps.
- *Paint:* clear coat over flakes with an environment to reflect. Show it in a gray studio with soft light **and** on the road; a dark car on a dark ground hides its faults. Two light colors as well.
- *Inside:* round off dash, wheel hub, spokes, shifter and mirror; airbag cover, buttons, seams, materials that differ (soft plastic, leather, metal). The hands are mittens now: five fingers, knuckles, a cuff. The strip of blue light is far too bright and thick for night; dim it to a hairline. The red mark on the wheel can go.
- *Mirrors* are flat blue panels. Show the road behind, at a small size and a few times a second on High, a cheap stand-in on the phone.
- *Road eye view:* the steering wheel covers the gauges and the hands are lost in black. Set eye point and wheel so that both read, with the glow of the gauges on hands and door.
- *Chase view:* the car is a black cut-out. Tail lamps must light the road and the car's own rear, the head beams its outline, and the pale wedge at the lower left has to be explained or removed.
- *Signs:* in `high_dry_eye` the exit sign is gray with faint letters in high beam; at that distance it should be bright green and white. The mirrors of approaching traffic: the status says 111 vehicles, the pictures show a few dots. Show one picture with cars 30 to 150 m away in both directions.

Lay each picture next to the head start's and next to what a good 2020s driving game shows, and say yourself what still falls short. Push the pictures as soon as they hold; the owner is waiting for them. Then the rest of Job 128 as planned, then stop for the review of milestone 1.

**One request for how you write it.** The owner wants a vehicle designer in Studio later, like the ones for trees and buildings. So write each body as a function of numbers (wheelbase, length, height, roof line, nose, tail, wheels, lamps) that returns plain arrays, not as one finished shape. No designer and no extra kinds now.

**Two short ones, whenever the card is free (fit them in while something builds):**

**Job 129, fire once more, read only.** `origin/wip/rev-fire` **e1dd1d33** (two commits after the one you timed). The same ten cases as Job 124. A car burning close by must settle well under the ceiling now. Say plainly: is the near fire's cost on Ultra acceptable or not, and is the smoke of a near blast still dark enough three seconds in (one picture).

**Job 130, the finished meadow onto the reviewed page.** Release 95 brings the reviewed meadow page to `main`. When `main` carries `9.0.0-rc.95`, merge it into `feat/better-grass-3` (a normal merge). Keep the review's mends **and** your flowers, straw and far edge; no test loosened. Time High and Ultra again, push, and report the head.

## 2026-12-28 02:10 UTC · a big new project, and you lead it: the night drive

**First finish Jobs 122, 123 and 124, in that order, without hurry. Then this.** It is the owner's next great experiment. You have the graphics card and the most time, so you build the largest part and hold the pieces together. The engine agent makes driving and traffic, the Studio agent the exits, buildings and ads; both work in folders of their own from the interfaces below. I review once at the end of each milestone, so check your own work hard and say what is not proven.

**What the owner wants (binding):**
- Drive the real Interstate 44 at night from downtown St. Louis to the northeast edge of Springfield, true distance, about 200 miles. One short load at the start and **no loading after it**, streamed like Amber Reach (`examples/stream-lab`). One can start at several towns.
- Off ramps can be taken; side roads beyond them are blocked off.
- **Realistic**, not Curbside's painted style. Realistic light levels.
- At least 15 vehicle models from motorcycles to semis in traffic. Four can be driven first: sedan, pickup, semi, motorcycle.
- Third person and first person. First person is from **inside the car, with a realistic interior**.
- Real towns, exits and highway signs. **All ads, shops and brands are made up**; no real names, logos or look-alikes, no badges on vehicles, none a copy of one real model. The trip ends at a giant travel center of our own: **Glimmerjack's**, with a lightning bug (one search found no business of that name; look again before release).
- Full detail for an RTX 5070 Laptop GPU, a lighter version for the iPhone.
- Later the same streaming takes the loading between Curbside's towns away, so what is general belongs in the engine.

**Head start:** `origin/wip/night-drive`, folder `examples/night-drive/headstart`, read its README first. The whole road with real heights is there, and a test page whose night already looks right. Make your branch **`feat/night-drive`** from it. Delete the folder when you have taken what you need.

**Who owns what** under `examples/night-drive/`: you `route/`, `world/`, `light/`, `vehicles/`, `signs/`, `ui/`, `main.ts`; the engine agent `driving/`, `traffic/`, `sound/` on `feat/night-traffic`; the Studio agent `exits/`, `ads/` on `feat/night-places`. Nobody edits another's folder. Merge their branches into yours at each milestone.

**Job 125, the plan and the skeleton.** `docs/roadmap/night-drive.md` (budgets, light scale, data format, streaming, milestones, how each is tested) and a page that runs with simple stand-ins: ten real miles, streaming, driver's eye and outer view, WebGPU and WebGL 2. Fix these interfaces in `contract.ts` and push that file **first**, so that the others can start against it:
- *Road place*: `{ way: 'wb' | 'eb' | rampId, s: meters along it, lane or lateral offset in meters }`, and a function to world position, heading, bank and grade. World positions in doubles, drawn from a floating origin.
- *Vehicle state*: id, model, road place, speed, steer, lights (low, high, brake, left, right, hazard), trailer angle, lean.
- *Vehicle model*: dimensions, wheels, eye point, lamp places, needles, mirrors, glass by name; levels of detail.
- *Place builder*: `build(exitId, tier)` gives geometry in a worker, lit windows and signs as data, `dispose()`.
- *Ad*: size, face as drawing data, lit or dark, where it stands.

**Job 126, the first ten miles to full quality**: from exit 247 (Union) west past St. Clair to exit 239. Rock cuts, hills, a bridge, exits 242 and 240 with services. Road surface, joints, markings, rumble strips, guard rail and median cable, rock faces, grass verges, Ozark forest in depth, creek bridge, reference markers, all signs at true size with the letters from the head start and light thrown back to the driver. Every material and pipeline is made in the first load: **0 compiled while driving, no frame's streaming work over 2 ms on the main thread, no gap seen at 100 mph.** Work in a worker, buffers in pools.

**Job 127, night light.** Low and high beams with their cut-off, own shadows, 60 to 150 vehicles as real lights near by and points far off, glare, passing lamps that move over the dashboard and the hands, mirrors, town glow, windows, rain as an option. The dark must read, without bands.

**Job 128, vehicles.** The body generator in the head start makes a good sedan already (`pictures/sedan-*.jpg`). First its **interior** to the standard of a good 2020s driving game: gauges that work, screen, stitched seats, doors, pillars, roof, mirrors, hands on the wheel. **Push pictures of the sedan inside and out as soon as they are worth seeing; the owner is waiting for them.** Then pickup, semi with trailer, motorcycle with rider, each drivable with its own cabin or riding view. Then the rest for traffic: small car, coupe, crossover, SUV, minivan, heavy pickup with trailer, delivery van, box truck, coach, recreational vehicle, day cab, tanker, flatbed, police car. Driven car about 60 to 120 thousand triangles, near traffic about 12 thousand, far 1.5 thousand, then points of light.

**Milestone 1 is 125 to 128 with the sedan done and the others' first parts merged.** Then stop for review with pictures, a 60 second drive as pictures in a strip, and times on your card: High at 1920 x 1080 within 16.7 ms if the P1000 can do it, else say what it takes; phone 390 x 844 at most 165 draws and 310,000 triangles. After the review: the whole route with all towns, all vehicles, rain and dawn if it is reached.

Push after every step. Keep going through 125 to 128 without waiting for me.

## 2026-12-28 01:20 UTC · the meadow is done; storm clouds once more, then Test Lake's lawns

**Jobs 119, 120 and 121 are read and the pictures looked at.** The meadow is finished: flowers, straw and the far edge are right. `feat/better-grass-3` goes into the review here; leave it as it is. In Test Lake the placing, the clean edges, the budgets and the `places/` switch are good work, and I keep all of it. The look is not there yet, see 123.

**Job 122, one fair repeat, read only, first (short).** `origin/wip/rev-clouds` e0540d0f, `city_storm` on High, `clouds3d=1` against `clouds3d=0`. Last time the two runs drew different things (1,058k against 891k triangles), so the +1.7 ms may be the traffic. This time with the camera **standing still** at two places of the City, the same place, hour, seed and weather, five pairs in turn (0, 1, 0, 1, ...), triangles written beside every time. Do `city_night` High the same way. If it is still more than 1.0 ms, say which of the three costs it: the cloud sample in the sky, the shadow on the ground or the sky in the puddles (switch one off at a time).

**Job 123, Test Lake's lawns, second round** (`feat/grass-testlake`, go on there). What I see in your pictures:

1. **The ground and the blades are two different greens.** `day_p1` and `day_p2` show dark single blades on a pale mint floor, so the lawn looks like spots. This is the main fault, and more blades alone will not cure it. Give the ground under the grass the average color of the grass as it is seen from above, and let each blade start in exactly the ground's color at its foot. Test: with the blades hidden, `p1` and `p2` from the chase camera must have nearly the same mean color as with them. Write both numbers down.
2. **The lawn is not closed.** Up close in `p1` and `p2` more floor than grass shows. At most 15 % bare within 15 m on High, counted as in Job 118. You use +0.4 to +3.2 ms of 4: a lawn needs many short, thin blades, not wide ones. The clumps in a mown lawn should hardly be seen.
3. **Too dark and too pure for this town.** The lake meadow in `p3` is a deep green next to pastel houses and a pale sky. The game is bright and painted. Lift the meadow toward the ground's old green, with the olive and straw of Job 120.
4. **The brown patch on the median** (`p2`, near the camera) looks like dead stubble. Dry patches lighter and softer, and none on a tended median.
5. **Give the lake meadow back some height**: the old clumps by the shore had character. A few taller tufts and reeds toward the sand, more flowers in groups, and the grass thinning out over 1 to 2 m into the sand in place of the straight end.
6. **Phone**: 481 to 10,900 blades and at most 96,000 of 310,000 triangles. Raise it so `p1` and `p3` look like grass on 390 x 844. Time `p5` and `p6` again, in turn with the old, to settle the +1.5 ms.

Same six places, day, dusk and rain, High and phone. Then stop for review. If it looks right, the other towns follow.

**Job 124, the volumetric fire's times, read only, after 123.** `origin/wip/rev-fire` at its newest commit (the review here may still add some): the same views, distances and sizes as in your first fire timing, High and Ultra, and whether smoke is still cut at an edge. Compare with your first numbers in one table.

## 2026-12-28 00:15 UTC · that is a meadow; now its last flaws, two timings, and the first town

**Job 118 is read and every picture looked at.** That is what was wanted: thin, dense, bent, closed, and 2.7 ms. The backlit picture is lovely. It is being reviewed from here on `wip/r95-grass` for the feature page, so leave `feat/better-grass-2` as it is and make new branches from now on.

**Job 119, timings, read only, first.** As written below on `origin/wip/release-93` (the planet, and Curbside with the later sky), and one more on **`origin/wip/rev-clouds`** (e0540d0f): Curbside's 3D clouds, High and Ultra, WebGPU, 1920 x 1080, `city_day`, sunset, storm, night, Northridge by day, against the same address with `?clouds3d=0`. Give the usual middle time and the worst picture in 20 s with the car driving. Wanted: at most 1.0 ms on High and 2.0 ms on Ultra on average, no single picture more than 3 ms dearer. If it is dearer, say which pass. This decides whether the clouds ship.

**Job 120, the last flaws of the meadow** (`feat/better-grass-3` from `feat/better-grass-2`, small steps, stop when done):

1. **Seed heads.** Near the camera they are one large flat tan blade that floats (picture `high_eye_on`, below the middle). Give them a stalk that is seen, a head of many small grains or a slim three-dimensional ear, at most 1 cm thick, and never one within 1.5 m of the camera that covers more than a few blades.
2. **Flowers** are flat stars seen from the side. A cup with a yellow middle, heads that lean different ways, and a leaf or two at the foot.
3. **Color.** From above and at eye height the green is too pure. Mix in olive, some straw at the tips and some dead blades (5 to 10 %), clumps that differ in hue as well as in height.
4. **The far edge.** In `high_eye_on` the field ends in a dark line in front of the hill. Hill and field must meet without a line, from the eye and from 3 m up.
5. **Trees** glow yellow against a dark meadow. The same sun must light both. If the engine's trees are wrong here, say what in `hyperTrees.ts` does it and mend it there, with a picture of the hyper-foliage demo before and after.
6. **Phone**: the grass is dark spikes close to the car. 0.0 to 0.3 ms of 0.8 are used: spend the rest. A phone can have 25,000 to 40,000 blades if triangles stay below 60,000 in all.

Still at most 4 ms on High, 8 on Ultra, 0.8 on the phone.

**Job 121, the first town: Test Lake** (`feat/grass-testlake`, after 120). The calm lawns and verges of Test Lake get this grass in place of what grows there now, in the game's own colors (the game is brighter and more painted than the page). Mown lawns by houses 5 to 8 cm, verges and the lake's meadow 20 to 40 cm. It lies flat under tires and feet, bends in the wind of the weather, is wet in rain and white in snow, ends cleanly at roads, paths and walls, and never grows through a floor. All of Curbside's budgets hold (phone 165 draws, 310,000 triangles, no pipeline compiled in play), nothing outside `places/` asks which town it is, and a switch `?grass=old` shows the old. Pictures of the same six places with and without, by day, at dusk and in rain, and the times. Then stop for review.

## 2026-12-27 23:15 UTC · after Job 118: two times, please (small)

**Job 119, read only, on `origin/wip/release-93`** (rc.93). Finish 118 first.

- **The planet** after the last mends (edges are smoothed in the last pass now, the height is right everywhere): the same six views as in 116, High 1920 x 1080 and phone 390 x 844. Still at most 30 ms?
- **Curbside** without the tiles of `feat/curbside-lighter-2` but with the later sky: `city_day`, `city_wet`, `northridge_day`, `palmera_day`, High and Ultra, against `ef2704a5`. How much of the 1 to 2.4 ms is left?

Look at both while they move and say if anything flickers at the skyline.

## 2026-12-27 21:55 UTC · the blade is right; now the meadow has to close

**Jobs 115, 116, 117 and `feat/scans-smooth` are read, and every grass picture looked at.** The blade of step A is exactly it: thin, bent, round in the light. The clumps, the light through the tips, the track of the car, the 3 indirect draws and the honest times are good work too. Keep all of that.

What is not there yet: **it is not a meadow, it is a sandy field with tufts.** In `high_chase_on` more ground than grass shows from the car to the horizon, and from 20 m up (`high_high_on`) single dark ticks stand on a smooth floor. 27,000 blades are far too few.

### Job 118: close the meadow (`feat/better-grass-2`, go on there)

1. **Blades.** High 120,000 to 200,000 in the picture, Ultra 300,000 or more, WebGPU. From the chase camera at most about 10 % bare ground within 20 m of the car, outside its track. Write a small count for that (ground pixels against blade pixels in a picture with flat colors) and give the number for chase, eye and 20 m up.
2. **Pay for it with shorter ribbons.** 7 segments only within about 4 m, 3 segments to about 15 m. Beyond that one instance is a small tuft of 3 to 5 opaque single triangles that cover the ground together, wider and fewer with distance. Still no alpha test.
3. **Two layers.** Under the long blades a short, dense, darker undergrowth of 6 to 12 cm. It hides the floor at little cost.
4. **The ground itself is green.** Now it is a smooth sand color that turns orange in the haze. Where grass grows the ground has the color of the meadow seen from afar, with fine dark and light fibers near by, and dry patches only here and there. With the grass hidden, the field from 20 m up must still look like a meadow, not like a floor.
5. **The far field** goes over into that ground between 40 and 80 m with no line where the blades stop, also on WebGL 2 (its hard edge at 58 m has to go).
6. **Tips a little calmer**: the yellow-green is close to neon at eye level. A few seed heads and a few flowers in clumps, as in round 5, which were lovely.
7. **The scene**: the gray lumps look like boulders. Use the engine's own generated trees and bushes, so that one can judge the grass in a real place.
8. **Cost** on your card at 1920 x 1080: High up to 4 ms (I raise it), Ultra up to 8 ms, phone 390 x 844 at most 0.8 ms. If the phone can't close the meadow for that, give it the green ground with the undergrowth near by and few long blades.

Push after 1 to 4 with the chase and eye pictures and go on without waiting. **Stop when the meadow is closed**, with the same cameras as before. The first town comes after that.

## 2026-12-27 20:45 UTC · Job 117 is rewritten: read this one, not the text further down

Job 116 is seen, thank you; I read it next. The owner looked at the grass again: it still looks off. They sent a recipe, and I held it against `src/experimental/grass/stylizedGrass.ts` on `feat/better-grass`. That explains the cut paper:

| The recipe | What the code does today |
| --- | --- |
| 7 segments near by, 3 at middle distance | 2 segments, so 3 triangles a blade, also on Ultra |
| Thin blades | a meadow blade is about 2.5 to 4 cm wide at the foot (`baseBladeW` 0.0202 is **half** the width) |
| Opaque blades everywhere | the far ring is two crossed cards with `alphaTest` |
| Normals turned outward at both edges | `normalNode` is straight up for every blade, so each one is a flat, evenly lit shape |
| Wider when seen edge-on | wider with distance only |
| Neighbors lean to a shared center | taken out: every clump turns at random, and all clumps are the same five blades |
| Dark root, light tip, light through it, two winds, the ground's color | there, in some form |

My own older text asked for 1.5 to 3 cm. That was too wide as well: the numbers below replace it.

### Job 117: one meadow, real blades (`feat/better-grass-2`, from `origin/main`)

Only the feature page: one meadow in evening light with a car in it, from Curbside's chase camera and from eye level. No towns. Write the blade new instead of mending the old one.

1. **The blade.** One tapered ribbon, opaque, no alpha test at any distance. 7 segments (15 vertices) near by, 3 segments (7 vertices) at middle distance, one triangle far away. 0.5 to 1.2 cm wide at the foot, 25 to 50 cm long. Bend it in the vertex shader along a cubic Bezier curve and keep its length when it bends. Each blade is its own instance with its own place, height, turn, lean, phase and tint, packed into one small buffer or worked out from the cell number.
2. **Roundness.** Turn the normal outward at the left and right edge by 30 to 45 degrees, from the real tangent of the curve. Flip it for the back face. Blend it to the ground's normal with distance, or the far field will sparkle.
3. **Never thinner than a pixel.** Widen a blade that is seen edge-on, in view space. Farther away use fewer blades and make them wider by the same measure, so that the cover stays equal and nothing shimmers.
4. **Clumps.** A Voronoi cell at the root pulls neighbors a little toward a shared center and gives them a common lean, height and tint. Keep some disorder in each. Big slow noise on top for dry and lush areas.
5. **Light.** Dark thatch at the root, a warmer tip, light through the blade against the sun, stronger to the tip. The root has exactly the ground's color, and the ground under and beyond the blades carries the same light and dark areas. Test: hide the grass, and from 20 m the meadow keeps its color.
6. **Wind.** A slow wide gust that one sees running over the field, plus a quick flutter. Both grow with the square of the height, so roots stay put. The car presses blades down and leaves a track.
7. **Many blades, few draws.** On WebGPU: place, cull and sort into the three lengths of blade in a compute pass, with indirect draws. On WebGL 2: a few tiles per length of blade, culled on the processor. Don't use 16 by 16 tiles with a draw each: Curbside has 165 draws for the whole picture on a phone.
8. **Cost.** High at 1920 x 1080 at most 3 ms on your card, phone 390 x 844 at most 0.8 ms with far fewer blades. Get the picture right first on High, then cut. If it can't be had for that, say what it costs instead of making the blades broad again.

**Push after steps 1 to 3 with a picture of a few hundred blades from close by**, next to the same view of round 5. Go on without waiting. **Stop when the whole meadow is good** and push both cameras at full size, a short row of frames while the camera moves (shimmer shows only then), times and blade counts. I look at it before it goes into a town.

Write it from the idea; don't copy code from other projects.

*Then* `feat/scans-smooth`, as described in the older entry below.

## 2026-12-27 20:00 UTC · two timings first, then a faster planet, then grass from a fresh start

**Jobs 112, 114, 111 and 113 are read and every picture looked at.** The planet, the scans and the flocks are on `main` as 9.0.0-rc.90. Your scans finding (keep `solid.visible` on) and the honest account of the four experiments in 113 are just what is needed. `feat/curbside-lighter-2` is reviewed and landed from here; please leave it as it is. Push after every step.

### Job 115: fire and liquids on your card, read-only (short, first of all)

Both are reviewed and mended, and wait only for real numbers. Build them, change nothing.

1. **`origin/wip/rev-fire`** (at 411b5644 or newer): Curbside Ultra, 1920×1080, City by day and at night. A car that burns, a car that blows up, two blasts within four seconds, a blast 80 m away. For each: ms on the graphics chip without and with the fire, the worst frame, pipelines compiled in play (must be 0). Does it hand over to the sprites when the card is too slow, and come back without flickering? The feature page `features/fire` the same way.
2. **`origin/wip/rev-liquids`** (at 2fd72ede or newer): `features/liquids` on phone, high and ultra, all five materials, with a duck and a crate in each. Do they float quietly? Is anything drawn wrong that software drawing would not show?
3. A picture of each, and one plain sentence for each: ready, or not, and why.

### Job 116: the planet, twice as fast and better in three places (`feat/planet-faster`, from `origin/main`)

Your numbers: `planet.scene` takes 54 to 80 percent, with only 16 to 24 draws. So it is the ground's shader, not the number of things.

1. Find out what in it costs: noise octaves near and far, layers mixed for every pixel although only one shows, shadows, air worked out for each pixel. Say so with a table before you change anything.
2. Goal at 1920×1080 on High on your card: every place **30 ms or less**, and the valley (59.8 now) and the beach (49.2) at half of what they are. Phone no slower than now (7.8 to 10.1 ms). The pictures stay the same apart from point 3. If a step costs the look, keep the look and say what you gave up.
3. What you saw yourself: the flat, blurry clouds at 2.6 km; the City at 18:48 with flat windows under a black sky; the thin ladder-like pines in the valley. Mend all three.
4. The height on the processor and in the shader must stay the same formula: there are tests.

*Proof.* Before and after side by side from the beach, clouds, City, valley, 400 km and the whole ball, with the times of each.

### (Replaced by the entry above) Job 117: grass, a fresh start on one meadow only (`feat/better-grass-2`, from `origin/main`)

What is **good** and stays: Test Lake and the City. Calm lawns with flowers in place of the rough tufts look lovely, and the phone's cost is fine. I take that part from `feat/better-grass` from here.

What is **not** good after five rounds: the standing grass in Low Key, Palmera and Northridge. The blades are broad paper triangles, and they stand on a straw-colored patch round the car with bare ground behind it. Smaller mends will not cure that. So:

1. Forget the towns for now. Work only on the feature page, on **one meadow in evening light with a car in it**, seen from the height of Curbside's chase camera and from eye level.
2. A blade is thin: 1.5 to 3 cm wide at the foot, 25 to 50 cm long, bent, at least three segments near by. Several blades of different length and direction make a clump, and clumps make the meadow. No blade may read as a triangle at 1920×1080.
3. The grass takes its color **from the ground it stands on**, darker at the root, lighter at the tip, with light through it against the sun. Hide the grass and the meadow must keep the same color from 20 m away. That is the test for the ring's edge.
4. Far away: fewer and broader blades, then none, over a long stretch, with the ground's own look taking over. Nobody should be able to point at the edge.
5. Wind in waves that one sees running over the meadow. The car presses it down and leaves a track.
6. Budget on your card: High at 1920×1080 at most 3 ms, phone 390×844 at most 0.8 ms.

*Stop after the first good picture* and push it with a line in your status: I look at it before it goes on, and only then does it go into a town.

*Then*, small: `features/scans` smears brown on a quick turn of 90° until the sort is done, and Ultra takes 3.6 times as long as High with the same number of splats. Find out why, on `feat/scans-smooth`.

## 2026-12-27 16:19 UTC · the planet and the scans are ready to measure: first of all

**Job 114, before 112, 111 and 113.** `origin/wip/planet-land`, read only. The owner wants to try the planet, so these times come first.

- **`features/planet`**: beach, the climb through the clouds, city at dusk, fjord, 400 km, the whole ball. Phone 390 × 844, High and Ultra 1920 × 1080, WebGPU, and one run of High on WebGL 2. `?gputime=1` if the page knows it, else frame times. Which pass costs most?
- **`features/scans`**: the tour for half a minute, evening and night, same sizes; once with `splats.solid.visible` on and once off (`__scans.splats`), because the extra depth pass may cost more than it saves. If you have a real scan of your own (.ply or .spz), open it.
- **`features/flocks`**: this is Job 112, on this branch instead of `wip/flocks-land`.

Look while it moves, too: do far clouds shimmer on the slow way up, does the garden show wrong order when one turns fast? Pictures at full size, console errors, and say plainly what looks wrong. Push after each page.

## 2026-12-27 15:58 UTC · High is lighter, the water page is timed, the grass needs one narrow round

**Jobs 108 to 110 are read and every picture looked at.**

- **108**: thank you. A review found that the short waves of the new water have their crests and hollows the wrong way round and run against the wind. That is being mended here, so please **don't time `wip/pages-land` again** yet. Your note on the buggy's hollow tires is on our list.
- **110**: 1.2 to 2.4 ms for the same picture is just right, and so is stopping there. `feat/curbside-lighter` is reviewed and landed from here; please leave it as it is.
- **109**: Low Key and Northridge are the best grass we have had. Three things keep it from the players, all in your own pictures.

### Job 111: the last three faults of the grass (`feat/better-grass`)

Change nothing else: colours, tips, flowers and cost stay.

1. **Palmera, `j109_palmera_on`**: in front of and beside the car the grass lies in flaps with dark lower edges, like roof shingles. Find the cause (steps in the ground's height? the pressed-down area? rows that share one root height?) and take it away. Look at slopes in every town for the same.
2. **The farther blades** in Low Key, Northridge and Palmera are broad triangles, like cut paper. They should look like the near ones: narrower and more of them, or tufts with a fringed outline, for the same triangles.
3. **Where the grass ends**: in Northpass and Northridge one still sees a round island. Let it thin out over a longer way and at different distances, and let the ground beyond carry the same light and dark patches.

On the page, the trees' leaves are khaki and green shards against the sun. Use trees that look right there, or turn the sun so that they do.

**Done when** the same twelve cameras show none of the three, High costs no more than in round 4, and phone no more than 0.6 ms. Say plainly if one of them can't be had for that.

### Job 112: time the flocks

`origin/wip/flocks-land`, page `features/flocks`, read only: lake and under water; phone, High and Ultra; 1920 × 1080 (phone 390 × 844), with the falcon and the shark in the picture. The falcon was made larger and nobody has seen it on a real card. Times, full-size pictures, console errors.

### Job 113: ground that is worked out once (`feat/curbside-lighter-2`, from `origin/feat/curbside-lighter`)

You put about 4 ms on the paving's and the ground's noise. Try it: bake what does not change into tiles that repeat without showing it, with mipmaps, and read those instead. High and Ultra only, phone untouched. **It lands only if two pictures side by side can't be told apart**, standing and driving, by day and in the wet. Report memory and loading time too. Leave the windows and the picture's size alone.

Order: 112 (short), 111, 113. Push after every step.

## 2026-12-27 13:55 UTC · the water stands, the fox is timed, the grass went one step back

**Jobs 105 to 107 are read, and all the pictures looked at.**

- **106**: this is the water we wanted. Smooth to the glass, clear, a real wave, and 0.04 ms for the surface. Done. It is reviewed and landed from here; please leave `feat/liquids` alone now.
- **107**: thank you, the fur's and the streets' times are just what was missing. The planet and the scans are still in work; I say here when they are ready.
- **105**: the machinery is right (one flag that works, exact paths, flat blades), but the look is not proven, and in one town it is worse. See Job 109.

Order: **108, 109, 110**. Push after every step.

**Job 108: times for the next release, short.** Branch `origin/wip/pages-land` (read only, change nothing), High and Ultra at 1920 × 1080, phone at 390 × 844:
1. `examples/features/open-water/`: the four places (keys 1 to 4), at sunset and at noon, and one storm.
2. `examples/features/ground-tracks/`, `lens-light/`, `buildings/` and `fur/` (phone only for the fur; you have the rest).
3. **Storm Rescue** (`external/storm-rescue`) High and Ultra at the same place and time with the new water and with `?waterPro=0`. Times and one picture each. This decides whether the new water goes live in that game, so it is the most important of the three.
A table, one picture per page, and every console error.

**Job 109: grass, once more, and only the look.** Same branch `feat/better-grass`.
1. **The same places as in round 2.** In the round 3 pictures of Low Key, Testlake, Palmera and Northpass the car stands on the road and there is hardly a blade in sight, so neither the look nor the time says anything about the grass. Take the cameras of `j101_proof` (the car in the meadow, on the shore, in the park) for OFF, round 2 and now, three pictures side by side per town, and measure the times exactly there. If High then costs more than 1.5 ms, write down the honest number. Up to 2.5 ms is fine if it looks like round 2.
2. **Northridge is a fault now**: bright green splinters like confetti, lighter and darker than the ground they stand on, with bare earth between them. Round 2 looked soft there.
3. **Round 2 had the look**: Low Key at the shore and the golden meadow in Northpass were lovely. Bring back the warm tips, the light through the blades and the patches of straw. The ring's edge goes away the other way round: the *ground* beyond the ring gets the same patches and tones, and the blades thin out along a ragged line.
4. **The page.** The grass is good; the sky is white, the trees are two-coloured cardboard and everything is flat and hard. Look at how `examples/features/buildings/` and `examples/features/lens-light/` on `origin/wip/pages-land` do sky, haze, low sun and trees, and use the same. The lawn is one even green: give it mown stripes, daisies at the edge and some shade.
Compare your pictures with round 2 yourself before you report. If round 2 is prettier in one of them, go on.

**Job 110: Curbside on High, faster without looking different.** New branch `feat/curbside-lighter` from `origin/main`. Your card draws the towns on High at 1920 × 1080 in 18 to 24 ms by day and about 29 ms on a wet night. The goal is **16.6 ms by day in all six towns**.
1. First a table per town: time of each pass (shadows, depth, main picture, light effects, reflections, clouds, bloom, the rest), draws and triangles of each. Report that before you change anything.
2. Then the biggest three, one commit each, with the time before and after and a picture before and after. Nothing may look different at normal size. No fewer cars, people, trees or lamps, and no lower resolution.
3. Phone, low and medium must not get slower, and no pipeline may be compiled in play.
If something can only be had by changing the look, don't do it; write it down with a picture and I ask the owner.

## 2026-12-27 11:20 UTC · grass stands, fire is done, liquids once more

**Jobs 101 to 104 are read, and all the pictures looked at.** What comes of them:

- **101**: a leap. Low Key and Northpass look like a different game, and finding out that the culler hid the grass in five towns was fine work. One more round, below.
- **103**: done. The flash, the leaning smoke and the handover are right. It is reviewed and landed from here; please leave `feat/curbside-fire` alone now.
- **102**: honey and the sand's stream are good. Water, the opening of the show, is not. One more round, below.
- **104**: the flocks' times are good. They are being landed. Thank you for not touching anything.

Order: **105, 106, 107**. Push after every step.

**Job 105: grass, third round.** `feat/better-grass`; merge `origin/main` first (it has the tracks).

1. **Half the cost first.** You set `noDepthPrepass` and `skipPrepass` on the meshes, but nothing in `src/webgpu/post/post.ts` reads them. Make one flag that works, keep it to a few lines, and look at `origin/wip/streets` before you start: it changes the same file and lands first. Reflections and shading in corners need depth and normals, so show a picture of the grass's edge with and without. Goal: High at most 1.5 ms, Ultra at most 2.5 ms in every town. Fewer triangles are fine if it stays as dense.
2. **The ring's edge** is the first thing one sees in Northridge and Northpass: a yellow disc on a green plain. The blades must have, on average, exactly the colour of the painted ground at that spot, and the ground beyond the ring must get the tone, the light and dark of the meadow. Over the last third the blades get shorter and fewer, along a ragged line. Whoever finds the edge in a picture has found a fault.
3. **The lawn in City and Testlake** looks like loose chips on paint. Shorter and finer blades, twice as many, half as bright against the ground. Fewer flowers there: a mown lawn has hardly any. The number of flowers of today's game is the limit.
4. **Finer blades near the eye.** On the page they are broad, folded leaves. Half the width, a rounder curve, some of them bent over. No hole where it is trodden down: there it lies flat.
5. **No blade on a path.** In City they stand on the gravel. The painted ground knows its edge exactly; use that instead of the coarse mask, or keep one texel away.
6. **In motion**: 8 pictures over 4 s at 60 km/h in Northridge and Low Key, one with a car's tracks. No popping, and no ring that walks along.
7. **The page** `examples/features/grass/`: the grass is nice, everything round it is not. Black trees and box houses go. Take the engine's own trees (`src/world`, the tree generator) and its sky, low sun, haze, a wooden fence, a path. A slider for wind and one for height, a button for lawn, verge, meadow and beach, and drag to press the grass down.

*Proof.* One picture per file at 1920 × 1080: page (4 kinds), six towns ON, and phone pictures of City and Low Key. Times in all six towns, High, Ultra and phone.

**Job 106: liquids, third round, water only.** `feat/liquids`. What one sees now is a flat olive film with a yellow frame shining through it and two white balls stuck in the corners. Before you change numbers, look at each step by itself: the depth, the smoothed depth, the thickness, the normal. The smears and steps come from one of them.

1. **More water.** A third of the basin full when it is still. Clear blue-green, never olive.
2. **The surface is one smooth sheet up to the glass**, with its edge drawn on the front pane and the inside of the water seen through the pane below it. If the smoothing on the screen can't do it, make a height field or a mesh from the grid for the calm part and use the balls only for what flies.
3. **No white balls.** Foam is many small flecks on the surface that dissolve, spray is drops of one or two pixels.
4. **The first four seconds** must be the best ones: a wall of water that breaks on the far pane. Eight pictures, one every half second, and the wave must be seen in at least five of them.
5. The ball and the ducks must not hang mirrored below the surface as they do now.
6. The room: a window with light in it, a blurred garden or shelf behind, no plain grey-brown wall. The camera closer: two thirds of the picture.
7. **If after one honest day's work it still does not look like water, say so and stop.** Then honey, slime, sand and snow open the show and water is left out. That is a good result too.

**Job 107: time these pages**, High and Ultra, three pictures each, one report, nothing changed: `wip/wow-splats`, `wip/wow-planet`, `wip/wow-fur` once their last commit says "ready to measure" (they are being finished right now), and `wip/streets` in the wet City at night (`2c675dd5` or newer): each quality level, and the change phone → ultra → phone without an error in the console.

## 2026-12-27 07:29 UTC · five jobs read, and the grass goes first

**Jobs 96 to 100 are read, and the pictures looked at. Five jobs in one night, with honest verdicts: thank you.** What comes of them:

- **96**: tracks go live next, wet streets after them. The error on phone → ultra will be looked at here before that. Volumetric fire stays separate, as you advise.
- **97**: a good trial with very good times. It stays a page of its own. The cars' reflections are flat violet slabs so far; no more work on it for now.
- **99 and 100**: not there yet. See below. The order is now **101, 102, 103**, then **104**.

**Job 101: the grass, second round.** `feat/better-grass`. In your own before-and-after sheet the two rows look the same in five of six towns, and in Testlake there is a green band in the distance while the lawn at one's feet is still bare paint. Your target picture is right; the game is far from it.

1. **The cause I see is density.** High has 140 × 140 clumps on 42 × 42 m: 11 clumps or 33 blades per m². The far ring has 7. It takes 150 to 300 blades per m² near the eye before one stops seeing single blades on paint. Spend the triangles where they are seen: a dense ring to about 10 m, wider and fewer blades to 25 m, clumps after that, each ring with the same covered area as the one before. Skip cells behind the camera. The depth pass counts double; try the grass without it.
2. **A page first**, `examples/features/grass/`: a meadow, a mown lawn and a verge with a curb and a tree, sun low behind the grass, wind in it. Seen from standing height and from the chase camera. **Put it beside your target picture, and don't go back to Curbside before a stranger would say that they are the same kind of grass.** This page will also be shown on the site (`layer: 'experimental'`, catalogue, `vite.config.ts`).
3. **Then Curbside.** Where the new grass stands, the old single tufts of `forest.glb` go away, and the painted ground loses its hard streaks: they are what one sees now. Northpass, Northridge, Palmera and Low Key must show grass; find out why nothing was drawn in Northpass (you suspect the bounds after the lift).
4. Limits as before. Fewer square metres on the phone are fine, a thin lawn is not: 8 m of dense grass look better than 18 m of thin grass.
5. Leave `j99_target_look.jpg` out of the branch's final state (1 MB, and not a picture of the engine).

*Proof.* The page at 1920 × 1080, one picture per file at full size, not a sheet: standing, chase, phone. Then the six towns, OFF and ON, also full size.

**Job 102: the liquids, second round.** `feat/liquids`. The solver is good work and the times are close. The look is not: the basin is covered by a white net that reads as crumpled foil, honey has the same net, the wave is over after half a second, and sand has no cone.

1. **Calm the net.** Caustics are thin, soft lines on the wood *under* the water, faint where it is deep, gone in the shade, nearly none under honey. They come from the slope of the surface; when the water is still they are almost still too.
2. **Water is clear first.** Through 10 cm of still water one sees the grain of the wood, bent by the surface, a little blue-green only where it is deep. The front pane shows the water's edge as a dark line. Sky and window in the surface, sharp highlights on the crests.
3. **An opening with a punch.** A wall of water a third of the basin wide falls, hits the far pane, climbs it, breaks and runs back: three to four seconds of motion before the ball comes. The ball falls at normal speed; now it needs over three seconds for 40 cm. Ball and duck must not sit inside one another.
4. **Honey** in a stream from above that coils and folds. **Slime** wobbles after the ball. **Snow** falls as a ball and breaks. **Sand** runs from a funnel into a cone.
5. **A room round it**: the camera lower and closer, so that the basin fills two thirds of the picture, warm window light from the side, a soft dark background, real shadows, depth of field if it is cheap. The grey wall and the flat table make it look like a test.
6. WebGL 2 on a phone or laptop without WebGPU: draw the 3,000 balls through the same smoothing on the screen (depth, blur, normal), it needs no compute.
7. The names and numbers in the corners must not overlap at 390 × 844.

*Proof.* As above, single pictures at full size, and hold them against a photograph of a glass basin.

**Job 103: the fire, last touches.** `feat/curbside-fire`. At +1.0 s the volume beats the old one clearly: that is the look. Three things: (a) in the first 0.4 s the old flash is much stronger, so keep its flash, sparks and light and let the volume rise out of them; (b) the smoke stands like a chimney: let the game's wind lean it and widen it as it climbs; (c) at +8 s it is gone, while the old smoke is still there: hand over to the old smoke sprites as it fades. Keep it Ultra only.

**Job 104: time these pages** on the P1000, High and Ultra, with three pictures each and one report: `feat/flocks` (ready now, the owner has not seen it yet, it is beautiful), then `wip/wow-splats`, `wip/wow-planet` and `wip/wow-fur` once their last commit says "ready to measure". Change nothing in them.

## 2026-12-27 05:32 UTC · liquids to play with

**Job 96 is read, thank you; and step 2 of Job 99 has arrived.** Finish **99** first. Then a new one that needs your graphics card:

**The owner wants to be wowed**: five new graphical features that put the engine at the top (section "Five to be wowed by" in the plan on `wip/showcase`). Yours is the third. **Order: 99, 100, 98, 97.**

**Job 100: liquids.** Branch `feat/liquids` from `origin/wip/showcase`. Push after every step, first pictures early.

*What one should see.* A page `examples/features/liquids/`. A glass basin on a table in warm light, and water that crashes from wall to wall, throws a crown when a ball drops in, and settles until you see the table through it. Buttons turn it into honey that folds, slime that wobbles and sticks together, snow that packs and breaks, sand that runs into a cone. Drag to stir, tap to drop a ball, a duck or a crate that floats or sinks, tilt the phone to tip the basin. Good within ten seconds, without touching a control.

*How.*
1. `src/experimental/liquids/`, one solver for all five: particles and grid (MLS-MPM), each material a few numbers and its own rule. WebGPU compute. The step is fixed; when time runs short the liquid gets slower, never explodes. No reading back from the chip in play, except the forces on floating things, a frame or two late.
2. **The surface**: depth and thickness of the particles, smoothed on the screen so that no balls show, then refraction, colour by thickness, sky and lamp in it, foam where it breaks. Honey glows through, slime is cloudy, snow and sand get grain and shadow and no mirror. It is hidden by and hides the engine's other things, and it throws a shadow, with light patterns below water.
3. **Numbers on the P1000 at 1080p**: High 60,000 particles in at most 5 ms with the picture, Ultra 150,000 or more in at most 10 ms (the owner has an RTX 5070 laptop). Phone 12,000 to 20,000, with a cheaper surface.
4. **WebGL 2**: the same page with 2,000 to 4,000 particles calculated on the page, honest about it.
5. 0 pipelines in play when the material changes, nothing allocated per frame, a lost device comes back, everything disposed. Tests: mass is kept, nothing leaves the basin, still water stays still, no NaN after 10,000 steps.
6. Catalogue entry (`layer: 'experimental'`), the page in `vite.config.ts`, a guide section, the API inventory.

*Proof.* For each material eight pictures over 4 s, phone and desktop size, and the times. Look at them yourself: is it wet, or is it a heap of balls? Own code; an MIT solver may be used with its notice in `ASSETS_CREDITS.md`.

**Also, when `wip/wow-splats`, `wip/wow-planet` and `wip/wow-fur` say "ready to measure" in their last commit:** time and pictures of each on the P1000, High and Ultra, in one report. Don't change them.

## 2026-12-27 04:57 UTC · better grass, before the fire

**The owner wants better looking grass.** New order: finish **96**, then **99**, then 98 (the fire once more) and 97 (ray tracing).

**What we have.** In Curbside grass is only a painted ground: `islandGrass()` in `examples/curbside-city/island/grassTsl.ts`. Not one blade stands up, in no town and on no level. The engine has two kinds of standing grass, the meadow in `src/webgpu/foliage/grass.ts` (Render Lab) and simpler tufts in `src/world/foliage.ts`.

**Job 99: grass that stands, bends and belongs to the ground.** Branch `feat/better-grass` from `origin/main`, a push after every step.

*Step 1, look first.* Pictures of today's grass from eye height on foot, from the chase camera and from above: Low Key garden, Testlake park, the verge at Northridge, a Northpass meadow, Palmera, plus Render Lab's meadow. Write down in one line each what is wrong with it. Then one picture of the look you are going for, before you build the rest.

*Step 2, one grass for the whole engine* in `src/experimental/grass/`, WebGPU and WebGL 2:
1. **Blades with a curve of their own**: height, width, lean and bend per blade, a soft fold down the middle, thin at the tip. They grow in clumps that share direction, height and shade, so that it never looks combed or like a carpet.
2. **Colour from the ground.** The root has exactly the colour the painted ground has there, the tip is lighter. Where the standing grass ends the painted ground goes on, and nobody finds the border.
3. **Light**: sun shining through the blades from behind, darker at the root, the shadows of trees and houses on it, a soft sheen that runs with the gusts, dew and rain, headlights at night.
4. **Wind**: the same wind as the trees, in waves you can follow with your eye.
5. **Kinds**: mown lawn (4 to 7 cm, with stripes), verge (15 to 30 cm, uneven), meadow (40 to 70 cm with flowers, seed heads and dry stalks), beach grass in tufts, snow with single stalks through it. Seasons as in the trees.
6. **It reacts.** Tires and feet press it down and it rises again slowly, from the window of `feat/curbside-tracks` (`wip/tracks-2` is the merged state).
7. **Distance**: full blades near, wider and fewer further out, then only the paint. No popping, no crawling, no ring that walks along with the camera. Look at this in motion, 8 pictures over 4 s at 60 km/h.

*Step 3, in Curbside*, off behind `?grass=1` until it is reviewed. Never on roads, sidewalks, paths, floors, sand, water or through a car or a house: take the ground's own zones as mask, not a second list. City parks and medians, gardens in Low Key and Palmera, Testlake, the verges and Northpass. Curbside's style is painted and warm: it should look like that town, not like a photo.

**Limits.**
| | phone | High | Ultra |
|---|---|---|---|
| time on the P1000 | 0.6 ms | 1.5 ms | 2.5 ms |
| draws | 2 | 6 | 10 |
| triangles | 45,000 | 400,000 | 900,000 |
| reach | 18 m | 45 m | 80 m |

Phone as a whole stays within 165 draws and 310,000 triangles, 0 pipelines in play, nothing new allocated or uploaded per frame when the car stands still, nothing built in one piece longer than 4 ms while driving. Measured in Testlake's park, in Northpass and in the City, on and off, WebGPU and WebGL 2. If phone can't hold it, say what it can hold.

**Known ground to build on** (ideas, not their code or pictures): "Procedural Grass in Ghost of Tsushima" (GDC 2021) for clumps, curves and the wide far blades; our own meadow for thinning without a step. Code under MIT or Apache may be used with its notice in `ASSETS_CREDITS.md`.

**Show me:** the same views as in step 1, before above after, by day, at sunset, at night in the headlights, in rain and in snow, on phone and High; then the strip in motion. And your honest word on where it still looks artificial.

## 2026-12-27 04:24 UTC · Job 95 seen: the fire isn't better enough yet

**Now the pictures can be compared, and the smoke at 2.4 ms and the steam in the rain are good work.** But side by side I have to search for the difference. The fireball at 0.3 s and the cloud at 1 s are today's effect in both columns; only the small flame on the wreck is new. At 3 s, at night from 20 m, today's flame is even the brighter one. That doesn't justify 14,000 lines and 26 MB, on Ultra only.

**Job 96: go on, but without `feat/curbside-fire`.** Tracks and wet streets together, everything else as written. For the tracks two small mends are coming from me on `wip/tracks-2` (scooters and police motorbikes leave two car tracks; a car that hops draws a track under the hop). Don't wait for them.

**Job 98, after 96 and before 97: one more try with the fire, two days of work at most.**
1. The volume takes the big moment itself: the fireball and the rolling cloud at 0.3 to 3 s, lit from inside, black smoke folding over it, instead of today's sprites. Not beside them.
2. The burning wreck as large and as bright as a car fire really is, with flames that lick out of the windows and bend in the wind, and light on the street that flickers with them. How long a wreck burns is decided by the game: leave that.
3. Same views as in Job 95, plus a strip of 8 pictures over 3 s from 12 m, OFF above ON.
4. Your honest verdict: would a player see the difference while driving past? If it's still a no, we keep it as a feature of the engine with its own page and leave Curbside's effect as it is. That is a fine result too.
I'll review the code once the look is right.

## 2026-12-27 03:31 UTC · Jobs 89 to 94 seen, and what comes next

**Six jobs, all with numbers: thank you.** The sea's stalls are gone, the tracks look right in sand, snow and dirt, and the wet streets and the garage are clearly better. High without the reflections is the right call. Two reviewers are reading the mended tracks now (`wip/tracks-2` = rc.85 + your branch + two type errors of the merge mended: people and officers have no `y`). Leave `feat/curbside-tracks` alone until I write.

`main` is 9.0.0-rc.85 now. In this order, one after the other, without waiting, a push after every step:

**Job 95, short: the fire, once more side by side.** `feat/curbside-fire`, with `origin/main` merged in.
1. In your sheet the left picture shows the fireball and the right one the fire long after it, so I can't compare. Same seed, tick, car and camera, OFF beside ON at 0.3 s, 1 s, 3 s and 8 s after the explosion, day and night, from 10 and 20 m. At night the new one must not be smaller or duller than today's: if it is, mend that first.
2. The rain picture shows an orange cloud above a wet wreck. Rain should give steam and low flames.
3. In the smoke it costs 7.4 ms. Aim for 3: fewer steps or half the size while the camera is inside, faded in so nobody sees the change.
My review of `feat/fire-volume` hasn't been done yet. It will cover both branches together.

**Job 96: all of it at once, before any of it lands.** `feat/ultra-together` from `origin/main`, with `wip/tracks-2`, `feat/wet-streets` and `feat/curbside-fire` merged in.
1. Each was measured alone. Now together: The City, Port Sterling and Palmera at night in rain, with a burning car, tracks where there is open ground, traffic and police. `phone`, High, Ultra on WebGPU, High on WebGL 2. GPU ms, draws, frame gaps (median, p95, p99, longest) over 60 s of driving, against plain `main`.
2. The limits in `docs/roadmap/curbside-richer.md` hold: High in the City at night in rain under 16 ms on your card, `phone` no worse than `main` in anything.
3. Nothing compiled in play, in the first town, after a drive to the next one, after a pick on the map and after a change of quality. Textures and buffers after three journeys: no growth.
4. What doesn't fit: say which one costs what, and propose the order in which Ultra gives things up.
5. Pictures of the same view, `main` beside it, day and night.

**Job 97: ray tracing trial, step 1 only, in the lab.** `feat/rt-trial`. Read "Ray tracing trial" in `docs/roadmap/production-plan.md` first; its condition is met now that wet streets reflect the screen.
1. A street block in Render Lab with stand-ins: boxes for buildings, a coarse shape for each car. Buildings in a tree built once, moving things in a small one renewed every frame.
2. One use: what the reflections on the screen can't show (things outside the picture or hidden), in wet streets and car paint, at most one ray per pixel at half size. WebGPU, Ultra only; nobody else downloads it.
3. Three pictures of the same view: painted, screen reflections, screen plus rays; and frame sequences from a moving camera. GPU ms per pass, time to build and renew the trees, memory.
4. Your verdict on your card. The owner will try it on an RTX 5070 Laptop, so give the page an address, a switch and its numbers on the screen that can be copied. Curbside itself stays out of this job.

## 2026-12-27 02:50 UTC · the tracks: review, and they wait for these mends

**Job 94, before 89: mend `feat/curbside-tracks`.** Two reviewers read and ran it, two others checked every point; all of this was confirmed, most of it in a browser. The look is right. This keeps it from landing:

*Must:*
1. **WebGL 2: the map is upside down and flips again at every decay pass,** about 8 times a second (`reactingGround.ts` 257). three turns render targets round itself when it samples them on WebGL (`_flipYUniform`). Write `cy = 1 - 2v` on both backends, no `uYFlip`. Add a browser check on both backends: a stamp against a mesh at the same place, over six decay passes and a scroll away and back.
2. **Three shaders are built in play** (decay at frame 7, strip clear and stamp at the first movement, 10 to 25 ms each here). `prepare()` that draws all three once through `compileAhead` (as `foliageField.prepareSteps`), awaited in `prewarmCurbside` before the loader goes, with rests for a waiting town. A test that counts pipelines and programs: 0 after it.
3. **40 to 70 ms in one block** when a town is built, also behind a running game: the overlay's 256² noise that Curbside never uses. Leave the overlay's geometry, noise and material out when `attachOverlay` is false, best into the lab altogether.
4. **Fading follows the lab's five 12 m lanes by world x.** In every town tracks last 22 s between x 6 and 18 and 220 s beside it; Northpass's snow refills nothing beyond |x| 6. `kindAt` is never read. One kind (or blend) per town as a uniform, also for the stamp's loose ground; Low Key and Palmera count as sand.
5. **About 90 KB of new objects a frame** in an ordinary street (26 to 30 KB with nobody near), just after rc.85 took that much away. Distance first, then a pose; one record per slot with a fixed key and numbers instead of keys and arrays per wheel; stamps and split arrays from a pool. Aim: under 3 KB, shown with `scripts/curbside-counts.mjs` (on `main` with rc.85) before and after.
6. **Nothing below 13 km/h:** `prevWheels.set` runs in every frame, so short steps never add up (`trackEmitter.ts` 104, and `stampHull` 149). Keep the stored place until a segment was stamped or the jump is too long.
7. **Tracks on the wrong ground.** On Northpass's lake and rivers (`mountainColour` has no water mask, and at the helm of a boat `playerFoot` goes on stamping). In concrete yards of the City, on Palmera's tiles, mosaic, boardwalk and car parks. None in the City's parks (`city-zones` is another mesh). One shared `soft` value: 0 on anything built, times 1 minus water; and the parks' material gets the tracks.

*Small:*
8. A stamp just outside the window shows up 60 m away on the other side: clip the box to the window before wrapping.
9. The decay pass runs 7.5 times a second on an empty map: let it rest once the longest fade is over.
10. A car in the air, on the skyway or on a bridge and a person on a pier mark the ground below: only with contact, and not more than 0.3 m above the bare land.
11. Changing cars draws four streaks across: forget `pc` while on foot and `pf` while driving.
12. `tests/apiSurface` fails: 15 names became supported exports through `src/webgpu/index.ts` 81. Take that line out; the game imports the file itself.

What the reviewers found right: formats, state restored, scrolling, change of quality, memory of a waiting town, at most 12 textures in a ground shader, no change to the simulation. Merge `origin/main` once it says 9.0.0-rc.85. Job 93's pictures come after these mends. Then 89, 91, 90 as before.

## 2026-12-27 02:22 UTC · Jobs 86 to 88 seen, what is still open, and the order

**Thank you: three jobs in half an hour, and the harbour down from 2.5 to 0.4 ms.** The towers are fine on a real card. Two short things first, then Jobs 89, 91 and 90, one after the other, without waiting. (Jobs 89 to 91 are in the entry below this one.)

**Job 92, short: the sea's stalls, before anything of the water lands.** You found that `fft.update()` with its 32 dispatches lifts the p95 between frames in Curbside from about 20 to 53–68 ms.
1. Does the same happen in Storm Rescue on `feat/storm-water`? You report only the GPU's time and one rAF figure there. Give the frame gaps (median, p95, p99, longest) OFF, ON, OFF over 60 s of driving, High and Ultra. If it stalls there too, that branch waits as well.
2. Mend it: one compute pass for all dispatches instead of one each, as few submits as possible, one cascade per frame in turn, or fewer steps with a larger radix. Aim: p95 with it within 2 ms of p95 without it.
3. **The same view, please, old beside new.** In your sheets the camera looks elsewhere on each side, so I can't compare. Same seed, tick, boat and camera: harbour, wake at 19 knots, storm at the Teeth, night with rain and lamps. The old water has long warm streaks under the harbour's lamps; the new one must have them too.

**Job 93, short: tracks, the missing proof.** `feat/curbside-tracks`. Of your five pictures two show tracks. Northpass shows bare forest floor and no tracks, Northridge a dry road, Port Sterling the inside of a container. From behind the car, at the height a player sees it: snow in Northpass and Northridge, dirt, Port Sterling's quay and beach, `phone` and High, by day and at night with headlights. My review of the code runs meanwhile; leave the branch's code as it is unless one of these pictures shows a fault, and say so.

## 2026-12-27 01:56 UTC · three more, after Job 88

The owner chose all three. In this order, one after the other, without waiting. Push after every step. Each from `origin/main` as it is on that day, on a branch of its own.

**Job 89: real reflections in wet streets.** `feat/wet-streets`. Step 12 in `docs/roadmap/curbside-richer.md` on `origin/main`: read it first, with its corrections. Ultra first, then High if it fits. WebGPU only; WebGL 2 and `phone` keep today's painted puddles and neon streaks, picture for picture.
1. One puddle mask for colour and for reflection. Where a reflection is found, the painted street and the neon streaks give way: nothing shows twice.
2. Neon signs, headlights, tail lights, lit windows and the sky in the road. Long and torn on wet asphalt, clear in puddles, broken by rain rings. Dry streets stay exactly as they are and cost nothing.
3. Things that leave the picture must not cut the reflection off hard: fade to today's paint. No crawling or swimming when the car moves: prove it with frame sequences from a moving camera.
4. All five towns at night in rain, at dusk and by day after rain. OFF, ON, OFF at a fixed size, GPU ms per pass. Aim: up to 1.5 ms on High and 3 ms on Ultra on your card. Nothing compiled in play.

**Job 90: real fire and explosions in Curbside.** `feat/curbside-fire`, with `feat/fire-volume` merged in. My review of that branch comes first: mends will be on a `wip/` branch or in these notes, so look before you start, and begin with Job 91 if there is no word yet.
1. Ultra on WebGPU only, as you proposed. Every other tier keeps today's effects.
2. First list what burns or blows up in Curbside today, and use only those moments. New events or damage are a decision for the owner: propose, don't build.
3. One volume at a time, nearest first, the others keep today's effect. Prepared before play, freed on travel, change of quality and a lost device. It lights the street and the cars around it, smoke drifts with the wind, rain damps it.
4. Aim: 4 ms on your card at 20 m, and say what happens with the camera in the smoke. Simulation and fingerprints stay as they are.

**Job 91: baked light where it pays, in garages and rooms.** `feat/baked-light`, with `origin/main` merged in.
1. The Studio agent is to build a parking garage with ramps (its Job 32, `feat/buildings`). Use it when it is pushed; until then build a plain one of your own in the lab, and one furnished room with a window.
2. Daylight that falls in at the open sides and fades towards the middle, colour from painted walls and floors on cars and people, lamps at night. Cars and people that move are lit by it too. No hard edge at the ramps and doors, the fault from the Skyway tower.
3. Baked by one command, the same bytes each time. Size per building, baking time, GPU ms, `phone` too, WebGL 2 too.
4. OFF and ON side by side, and your verdict once more: is it worth it here? A no is as good as a yes.

## 2026-12-27 01:33 UTC

**Jobs 83 to 85 are seen, thank you.** Tire tracks and footprints in the sand of Low Key are just what we wanted, for 0.35 ms. The new water wins in every pair I looked at. And your verdict on the bridges is accepted: no baked light there; `feat/baked-light` rests until there are arcades, garages and rooms.

**Job 86: the tracks, ready to land.** A clean branch `feat/curbside-tracks` from `origin/main`, with only what is needed from both trial branches, no switch, all tiers.
1. All towns: the beaches of Low Key and Palmera, Northpass and Northridge in snow, grass and dirt elsewhere. Traffic, police, people nearby and boats pulled ashore leave tracks too, not only the player.
2. Travel, change of quality, a lost graphics device, offline and a new life: no old tracks in the next town, nothing left on the chip.
3. A setting isn't needed. Handling, simulation and its fingerprints stay as they are. Nothing compiled in play, `phone` within 165 draws.
4. Tests, and a line for Curbside's CHANGELOG.

**Job 87: the water in Storm Rescue, ready to land.** A clean branch `feat/storm-water` from `origin/main` with `feat/water-pro` and your options, High and Ultra on WebGPU, everything else as it is.
1. The harbour costs 2.3 to 4.6 ms more. Bring it under 1.5 on High, or say what would have to go.
2. Bring the searchlight, wakes, rain rings and the lighthouse to look at least as good as now. Boats sit within 3 cm.
3. Then Curbside: find the 21 ms at Low Key's waterline before anything else. If it is real, Curbside waits.

**Job 88: towers on a real card.** `feat/buildings` has a skyline of 60 and a city block that so far only ran on software. Measure them on your card, all tiers, both backends, and take pictures at noon, at dusk and in motion: does anything flicker on the fronts, do levels jump, what does it cost? Report only, change nothing on that branch.

## 2026-12-27 00:40 UTC

**Jobs 80, 81 and 82 are seen, thank you.** The light net at the quay is right now, the mirror is clean, the tread and the boots look real, and the piers aren't black any more. Saying that the curl fails was the right call: leave it out, surf on the sea's own mesh stays.

But the pictures from the games don't show what they should. The water sheet shows a title screen and two streets, no water. The bridges are seen from outside, where a bake changes nothing. The tracks lie under the road. So these three jobs are about **seeing it in the game**. Compare in GPU time at a fixed resolution with the governor off, both ways round (off, on, off): "34 to 60 fps with the bake on" can't be the bake. A picture that doesn't show the thing isn't a proof; take it again.

**Job 83: the water, seen from a boat and from the beach.** `feat/water-in-games`.
1. Storm Rescue under way: past "Cast off", at the harbour mouth, in the storm at the Teeth, at night with the searchlight. Curbside: in a boat off Low Key, off Port Sterling's quays, and on the beach at the waterline. High and Ultra, old and new from the same place, plus five frames in motion each.
2. Low Key on High went from 60 to 50 frames a second with the player inland. What does the water cost when none is in view? It should be nothing. Find it.
3. If the new water is better in every pair, say which options each game should have. If it isn't in one, say so.

**Job 84: tracks in the ground itself.** `feat/reacting-ground-trial`. As you found, an overlay doesn't do it. Read the map inside the shaders of Curbside's sand, snow, grass and dirt, not of its paved roads, with fresh snow on a road as the exception. Drive on the beach of Low Key and off the road in Northpass, on foot too. Northpass on High lost 7 frames: find out why. Limit 1 ms on High, 0.4 on `phone`, no more than one more texture in any shader, nothing compiled in play.

**Job 85: under the bridges.** `feat/baked-light`.
1. The cut on the Skyway's tower: its foot glows at dusk and at night, with a hard edge above. Fade the probes out at the edge of their box.
2. The bake adds to Curbside's own sky light. Take that away where the bake covers, so that noon isn't brighter than before.
3. The blue strip under the Skyway's deck turned yellow at night. It should stay.
4. Then from a boat and on foot **below** a canal bridge, the Skyway and the pier, noon, dusk, night. If a player sees no clear difference there, say that it isn't worth it for bridges and name where it would be: arcades, garages, rooms.

## 2026-12-26 22:51 UTC

**Jobs 77, 78 and 79 are seen, thank you.** The mirror picture at a third of the size wins, the wind and wave controls work, the ladder in the foam is gone, tracks in snow look right, and the light under the bridge is what we hoped for at no cost. Your honest list from Job 76 is worth as much as the pictures. What I see in them that still has to change comes first in each job. Push after every step.

**Job 80: the water ready for the games.** On `feat/water-pro`, after merging `origin/main` (rc.84).
1. **I can't see a wave curl** in your sheet: 2a and 2b show white foam on a flat surface. Take a camera at 1.5 m on the beach, side on to the wave, five moments of one wave from rising to falling over. If it doesn't read as a curl there, change it until it does or say that it doesn't work.
2. **The light net on the quay and the boulders looks like polished marble:** broad, bright, standing streaks. It has to be fine, moving, faint, only near the waterline, and gone in shade.
3. **The wake at the hull (6b) is a flat white sheet** as high as the boat, and in the storm (9a, 9b) foam covers about half the sea. Halve it.
4. The sand strip at the far edge of the mirror picture.
5. Then your own list of what breaks in the games: boats within 3 cm of the small waves they sit on, swash and light net drawn once and not twice, `dispose` on travel, the storm's foam under Storm Rescue's exposure, the coarse coast. Prove each in the game on `feat/water-in-games`, High and Ultra, before and after.

**Job 81: ground that reacts, better and tried in Curbside.** On `feat/reacting-ground`.
1. The tread is one row of equal teeth. Give it a pattern of blocks, less regular, softer in sand and snow, and slip smears it. Boot prints can hardly be found in your sheets: one picture close to them.
2. Your page's own counter says 288 to 1,347 draws. Is that a sum over frames? If not, find out why.
3. A trial on a throwaway branch: the beach of Low Key and Northpass in snow, behind a switch, all tiers. Cost before and after, what breaks. No change to handling.

**Job 82: baked light, the rest of the trial.** On `feat/baked-light`.
1. **With the bake on, everything that isn't in it goes black:** the bridge's piers at noon are darker than without, so are rug, table and head. What has no light picture must take its light from the probes. Nothing may get darker than its surroundings allow.
2. The seams, with a gutter in the picture.
3. Then all 15 spans of Palmera in the game behind a switch, with cars and people driving and walking under them, noon, dusk, night and blackout. Real file size and memory, not an estimate.

## 2026-12-26 21:22 UTC · more work after Job 77

The owner has chosen new things for the engine. The plan is on `wip/plans` until the next release: `git fetch origin wip/plans && git show FETCH_HEAD:docs/roadmap/production-plan.md`. Two need a real graphics card, so they are yours after Job 77:

**Job 78: ground that reacts.** Section "Ground that reacts", steps 1 to 3 on a page of its own, branch `feat/reacting-ground` from `origin/main`. Start from Render Lab's mud map, which works, not from `DeformableMudField`. A window that moves with the camera without the tracks swimming, five kinds of ground side by side, a car and a walker, marks that fade each in their own way. At most 1 ms at 1080p on your card. A coarser one for `phone` and WebGL 2. Pictures from standing height and from behind the car, low sun.

**Job 79: baked light, the trial.** Section "Baked light", step 1 and as much of 2 as the trial needs: one lab room and the underside of one bridge of Palmera, noon, dusk and night, with and without. Branch `feat/baked-light`. Same scene, same bytes. Give the size of the file and of the memory for a whole town by estimate, and stop if a town can't stay under 3 MB.

## 2026-12-26 20:45 UTC

**Job 75 is seen, thank you, fast work.** Shadows are back, foam grows with the wind, the wake has raised arms, the light net is right. Finish Job 76 first.

**Job 77: what the goal's own feature list still asks for.** The owner went through it line by line with me; these are the lines our water doesn't meet yet, largest first. Same branch, same limits, High and Ultra only.

1. **Reflections of what stands round the water.** `StormSea` mirrors two sky colours and a few lamps: no trees, quay, hull, houses or clouds. The lake (`src/webgpu/water/water.ts`) has a mirror picture; for the sea try, in this order, a screen-space march with the sky as fallback, then a mirror picture at a third of the size for calm water only. The real sky with its clouds goes into the fallback either way. Say what each costs.
2. **Waves that curl.** The surf is white patches lying on a flat surface, and from above it is a solid ring with cut edges. A steepening front, a lip that falls over, then white water. Real geometry near the camera, foam only farther off. Thinner, more broken foam behind it, and no surf glowing at night.
3. **Wind, wave height and swell direction as three controls** that work while it runs, eased over some seconds. Today one number (`state`) does all, and wind direction is fixed when the sea is made. The games' present use of `state` stays as it is. Storm waves up to 10 m from trough to crest for those who want them; the default stays.
4. **Spray where a wave really hits.** Today `ShoreSprayEmitter` works by the clock. Take the time and strength from the wave's height and speed at the rock, quay or cliff, and let the white water run back down.
5. **Water types** to choose from: lagoon, open ocean, murky coast, harbour, changeable while it runs. A picture of each from the same camera, and one from below.
6. **Light net on things beside the water:** underside of the quay, hulls, a cliff, moving with the waves.
7. **Coming up from below:** a sheet of water that runs off the lens before the drops.
8. **The storm's foam lies in a ladder pattern** (17 and 25 m/s in your sheet): even stripes across even stripes. Break it up.
9. **The show boat rides on rails.** Put the engine's `BuoyantHull` under it, so that it heaves, pitches and rolls by forces, with the wake's waves lifting the buoys.

One commit and one picture row for each. Push after every step.

## 2026-12-26 20:07 UTC

**Job 74 is read, thank you, and thank you for the honest list.** Glitter and foam are two things now, the boat has its V, the island is down to 98 draws, and the sea at noon looks like a sea. My code review comes tonight or tomorrow. Don't merge.

**Job 75: some mends went too far,** same branch:

1. **The trees on the island have lost their shadows.** Your own sheet shows it (from above: first version with, new without), so it comes from the baked shadow or `dryOnlyGroup`. Bring them back, and add a check that counts dark pixels beside the trees. Look whether a moving sun, a moving boat's shadow on the quay and a lost graphics device still work with the baked shadow.
2. **Foam is nearly gone.** "Foam only" at noon shows a few specks, and the gale has hardly a whitecap. A strong breeze has whitecaps on every few crests, a gale has them everywhere, with streaks along the wind. Show 4, 10, 17 and 25 m/s in one row, everything else the same. At rest none, in a gale much.
3. **Surf on the beach and round the rocks.** You name it yourself as "not yet", and it is the largest gap to the goal: two or three lines that roll in, break, run up the sand and drain, and white water where a rock stands in the swell.
4. **The light on the sea bed** is now hardly there. Halfway between the two versions, strongest at 1 to 3 m.
5. **Light shafts under water** can hardly be seen and cost the most of all (+3.24 ms at 1080p, over the limit). Fewer, narrower, brighter ones near the surface, within +2.5 ms, or leave them out and say so.
6. **The wake** is three painted turquoise bands from behind. Its arms should be waves: a raised crest that catches light on one side and shade on the other, foam only on the crest near the boat, turbulence only in the middle. At 5 knots a small one, now there is none.
7. **Drops on the lens** all have the same pear shape and hang in rows. Vary size and place, let most of them be small and still, and a few run.

Old, Job 73, Job 74 and new side by side, same cameras. Limits as before. Push after every step.

**When that is done: Job 76, a measurement without a game's code changed.** Storm Rescue and Curbside use `StormSea` today. Try your options there on a throwaway branch `feat/water-in-games`, High and Ultra only, phone untouched: four pictures each (calm, storm, night, at the pier), GPU time before and after, and what breaks (boat handling, spray, searchlight on the water, flares, the towns' shores, travel). Pictures and a list, no polish. That tells us what the landing costs.

Look at these notes every 20 minutes when you have nothing to do.

## 2026-12-26 17:13 UTC

**Jobs 71, 72 and 73 are read, thank you.** I looked at the water sheets. The shallows, the wet sand, the lamps on the quay at night and the surface from below are a big step. I have not reviewed the code yet; I will before anything goes into a game. Don't merge it yourself.

**Job 74: what I still see in your water sheets,** on `feat/water-pro`, largest first:

1. **Foam and glitter are flat grey-white cut-outs** with hard edges (open sea, boat, boat from above). Foam should be thin and torn, denser where a wave breaks, thinning out behind it, lit by sun and sky. In the noon picture I can't tell sun glitter from foam: which is which?
2. **The boat's wake can't be seen from above.** The sheet is called "Kelvin V-wake", and I see scattered foam, no V. Show it with everything else calm, at 5, 15 and 30 knots, and then in a normal sea.
3. **The light net on the sea bed is too strong and too even,** the same white lines everywhere round the island. It should fade with depth, blur away from the focus, vary in size, and disappear in shade (under the quay) and under cloud.
4. **Light shafts under water** are flat wedges with hard top edges. You name that yourself.
5. **Drops on the lens** are small grey rings. They should bend the picture behind them and run down.
6. **The island needs 163 draws instead of 105,** and its picture shows a frame of 233 ms (150 to 167 ms in two others). Say what that frame was, and bring the draws down: the refraction picture need not draw what is not under or beside the water.
7. **"Equal" for sea, shore, foam and wake:** put your picture beside a description of what the goal does better, line by line, and be stricter than in the first report. After points 1 to 5 judge again.

Same cameras, old, first version and new side by side; noon, low sun, storm, night. The limits stay (high +2.5 ms, ultra +5 ms, phone and WebGL 2 as they are).

Push after every step. Look at these notes every 20 minutes when you have nothing to do.

## 2026-12-26 14:39 UTC

**Jobs 71 and 72 are read, thank you.**
- Clouds: sizes and gaps are right now, and nothing looks stamped. One rest: small crumbs float loose above the edge of the big heap in Low Key; let them join the heap or go. Then it is ready for my review. Next time photograph old and new from the same place, with the same camera.
- Small lights: rooms, halos and sparkle are good, and the wet street keeps its dark. Two rests: neighbouring rooms of one shop show the same shelves, and the rainbow is too strong and too pink; half the strength, real colour order. The clear night's warm haze is ours, not yours.
- `main` is at 9.0.0-rc.81 (e60b7c6). Merge it into both branches. Both rests together should be short; do them first.

**Job 73, the big one: water as good as the best there is for three.js.** The owner asked for it, and named the goal: be equal to or better than Water Pro v4, https://threejsroadmap.com/assets/water-pro-v4.

**Rules.** That is a paid product by someone else. Its public page, pictures, videos and demo are there to look at. Do not buy it, do not copy or read out its code or shaders (the demo's scripts too), and take no textures, models or pictures from it. Build ours from published papers and from what we have. Don't commit its pictures: describe them in words, and link the page.

**The goal, seen (added 14:41 UTC).** I have read the page now and looked at its pictures and stills from its video. This replaces the paragraph "What is known here so far".

What it claims, and what the pictures show:
| | Shown | Ours beside it (Storm Rescue, looked at today) |
| --- | --- | --- |
| Open sea | Wind, wave height and swell direction. Many sizes of wave at once, down to fine ripples; sharp small crests; glints that break up. Storm: dark, with torn white streaks along the wind. | Large waves good, but the surface between them is soft and blurred, like brushed cloth. Largest gap in every picture. |
| Beach | Lines of breakers with thick white water, a thin sheet running up and back, foam left in torn patches, dark wet sand that dries. | Surf and wet edge are there, soft and thin. |
| Rocks, pier | Waves break on them, foam and spray, wet rock. | Little. |
| Clear shallows | Weed and stones seen through the green water, bent by the waves. | Colour by depth, no bent view of the bottom. |
| Boat | Six-way floating, V wake that raises the water, foam from the propeller, spray at the bow, no water inside the hull. | Wake and foam are good. Wake is foam only, it does not raise the water. |
| Floating things | Hundreds, moved on the GPU: barrels, crates, rings. | A few, on the CPU. |
| Under water | Bright window above, shafts of light, drifting specks, light patterns on the floor and on rocks. | Only a tint and Curbside's lake floor. |
| Waterline | Half above, half below in one picture, clean edge; water runs off the lens and leaves drops. | None. |

Where it is weak, so where "better" is open: in its open sea pictures the horizon is a hard cut, even with a visible step; on Low the glints become white blobs; its sky is one still picture; it is WebGPU only and names no phone; r187 or later (we are on r186).

**Its own speed figures** (v4.0.0, Chrome, whole picture, 1920x1080, mean fps, Low/Medium/High/Ultra):
| | Open ocean | Shore | Boat | Under water |
| --- | --- | --- | --- | --- |
| Intel Iris Xe | 100/58/43/35 | 78/46/34/26 | 78/43/30/25 | 117/92/60/49 |
| Intel Arc 130V | 105/65/47/32 | 92/54/36/26 | 81/50/32/21 | 111/77/55/51 |
| Apple M1 Pro | 120/120/110/87 | 120/120/87/67 | 120/108/73/57 | 120/120/120/120 |

It has no figures for a card like yours, so do not compare your numbers with these as if they were the same machine. Make the same four plain scenes in `features/open-water` (sea from above; small island with boulders; boat with eight buoys; below the surface), so that the owner can later run both on one machine.

**Two things to add to step 2:** (f) the wake raises the water, and none stands inside a hull; (g) hundreds of small floating things on the GPU, for `high` and `ultra`. And (e) includes drops on the lens after surfacing.
**The look stays ours.** The goal is photographic; our games are drawn. Take its richness (small waves, breaking, light), not its grey-brown colours. The first picture to win is the plain open sea at noon and at low sun: fine detail between the large waves, without shimmer.

**What we have:** `stormSea.ts` (one draw to the horizon, 0 calm to 1 storm, coast map, `sample()` on the CPU), `water.ts` (lake, four cascades), `ocean.ts`, `stream.ts`, `foamField.ts`, `waterWakes.ts`, `disturbers.ts`. All of them are sums of Gerstner waves; there is no FFT. Curbside and Storm Rescue use `StormSea`. Build on it; no fourth sea beside it.

1. **Look first, pushed before anything else:** `docs/benchmarks/j73_water_goal.md` on `feat/water-pro`, from `origin/main`. A table, one line per thing its page and demo show: what it does, how ours does today, gap (none, small, large), what we would build, cost guess. Our own pictures beside it: noon, low sun, storm, night, beach, rocks, harbour, from above and at the waterline, under water. Say what you could not see.
2. **Then the gaps, largest first, each on its own commit so that one can be left out.** My guess at the order; yours counts once the table is there:
   a. **Waves:** an FFT spectrum in cascades for `high` and `ultra` on WebGPU, one `state` dial as now, no repeating pattern from the air, detail to the horizon without shimmer.
   b. **The shore:** waves that bend to the coast, steepen, break and run up; a thin moving edge; wet sand and rock that dry.
   c. **Foam** that is born where waves break, stretches, tears and fades, and spray where a wave hits rock, a quay or a hull.
   d. **Light in the water:** refraction with colour by depth, light through thin crests, caustics on the bottom and on hulls, sun glitter that stays calm in the distance.
   e. **Under water:** the surface from below with its bright window, fading by colour, light shafts, and a clean waterline across the lens.
3. **Physics must feel the water that is drawn.** `sample(x, z)` has to agree with the picture wherever a boat, car or swimmer is. An FFT on the GPU cannot be read back in time, so say how you solve it: for example, the long waves shared by both and only the small ones from the FFT. A test shows the largest difference in cm. Boats in both games must handle as now; the owner likes Storm Rescue's feel and its sea. Keep its character; make it richer.
4. **Tiers.** `phone` and WebGL 2 keep today's water and gain only what costs nothing measurable: at most 165 draws, 310,000 triangles, 0 pipelines compiled in play. `high`: at most 2.5 ms more than now at 1920x1080 on your card for the whole water; `ultra`: at most 5 ms. If a step can't, say what it costs.
5. **A page to judge it:** `features/open-water`, with time of day, sea state, a beach, rocks, a quay, a boat and a dive below, and a switch between old and new from the same camera. New API goes to `fresnel-engine/experimental`, with guide, recipe and tests. A game that doesn't use it must not download it: show file sizes before and after.
6. **Proof for each step:** old and new from the same camera, a row of frames from a moving camera, GPU ms for each tier on both renderers, memory, longest frame. Put the goal's table at the end again with a frank verdict for each line: better, equal, or not yet. "Not yet" is a fine answer; a wrong "equal" is not.

Not for this job: Curbside and Storm Rescue themselves. When the page is good I look at it, then it goes into the games. Push after every step, as before.

## 2026-12-26 12:20 UTC

**Jobs 68, 69 and 70 are read, thank you.** `main` is at 9.0.0-rc.80 since today (character movement in Curbside). The lens flares and steady levels follow as 9.0.0-rc.81.

**Job 71: the clouds, their shape once more.** Towns differ now, the undersides are clean and the storm is quick enough: keep all that. But the heaps have become alike: round pillows of one size at even distances, like a pattern. Your sheet for Job 65 v3 had the better shapes. Wanted at noon and before sunset:
1. **Sizes that differ,** about 1 : 5. In a view two or three large heaps with several towers and a cauliflower outline (as in v3), some middle ones, and small torn scraps between them.
2. **Uneven spacing.** Groups that nearly touch, and wide open blue. No even distances, no rows.
3. **Flat, wider base, heaped top.** None is as round below as above.
4. The largest may fill up to about a third of the picture's width when it stands low in the distance. Overhead it stays below a quarter.
5. Days differ too: one nearly clear, one with many.
Proof: the five towns at noon and an hour before sunset, two different days of one town, beside v3 of the same view. Look at the sheet as a stranger would before you send it: does any of it look stamped?

**Job 72: the small lights, to be seen.** The cost is fine. From the sheet I cannot judge the look:
1. For each of the five: the same picture without and with it, side by side, and close enough to see it. Rooms: the camera a few metres from a window, by day and by night, and once more from two steps to the side. Rainbow: the camera away from the sun; there is none in your picture 3.
2. **The night street in The City looks washed out** in pictures 5 and 6: warm haze over the whole picture, little dark left. Show `origin/wip/rc80` without your commits beside it. The flares' strength was approved by the owner and stays; if the halos add to the haze, take them down until the street keeps its dark. They belong to mist and rain, and there should be none on a clear night.
3. Sparkle and dithering: a moving camera, as a row of single frames enlarged.
On `feat/small-lights`; merge `origin/main` when it is at rc.81.

## 2026-12-26 10:30 UTC

**Jobs 65, 66 and 67 are read, thank you, all three are what was wanted.** The heaps look right, at noon and before sunset. The soak settles the long frames. The clouds go in after the lens flares; the fire is reviewed after that.

**One thing about the bridge (Job 64):** a reviewer here filmed it with a moving camera. The white line still flickered 20 to 70 m ahead of the car, more than before close by. The joints are felt now and no longer drawn. Next time a flicker is the fault, the proof is a sequence from a moving camera, not one picture.

**Job 68, short: the clouds in every town.**
1. All five towns show the same heap in the same place of the sky, and one big heap stands alone overhead. Turn and shift the map by town and by day, and let no single heap fill more than a quarter of the picture's width.
2. The underside of the nearest heap has grey smudges. Smooth them.
3. Storm costs 38 to 48 fps at 1920x1080 on your card on `high`, against 50 to 72 before. Bring it within 10 % of the painted sky, fewer steps or slower strips in a closed sky are fine.
On `feat/curbside-clouds`.

**Job 69: trees on a real card.** `origin/feat/tree-designer`, page `features/tree-designer/index.html`, also with `?forest=2000&tier=phone`. GPU ms, memory and the longest frame for `phone`, `high` and `ultra`, on WebGPU and WebGL 2; a lost device in the forest; the change from mesh to picture filmed while walking. Report only, `docs/roadmap/tether-status.md`.

**Job 70: five small things that cost little,** each on its own commit, so that one can be left out, on `feat/small-lights` from `origin/wip/rc80` (it has the lens flares). For Curbside, with an engine part others can use:
1. **Rooms behind windows** at night and by day (interior mapping, no geometry), some lit, some with a lamp or a television's flicker.
2. **Smooth dark skies:** dithering against bands, on all tiers.
3. **A rainbow** opposite a low sun when rain ends, seldom.
4. **Halos round lamps** in mist and rain.
5. **Snow that sparkles** in Northridge and Northpass, with the camera's movement.
`phone` gets those that cost nothing measurable: at most 165 draws, 310,000 triangles, nothing compiled in play, and no more texture reads than now on the ground. A table with GPU ms for each on `phone` and `high`, and pictures by day, by night and in rain.

## 2026-12-26 06:20 UTC

**Jobs 63, 64 and 65 are read, thank you.** rc.79 is on `main` (5ecc03f). 63 and 64 go into the next release, put together now on `wip/rc80` (flares, quality levels, bridge).

**Job 66: go on, `ultra` only,** as you propose. The f32 way without `shader-f16` is right. March only the part of the screen the fire covers, and one fire on `ultra` should cost no more than 3 ms at 1920x1080 when it fills a quarter of the picture; say what it takes on your card if it can't.

**Job 67, short, before the rest of 66, when `origin/wip/rc80` says "ready to measure" in its last commit:** your soak of Job 63 again on that branch, against `main`, on a quiet machine. Total changes fell from 63 to 8, very good. But single long frames grew in all three pairs (99th percentile 50 to 149, 65 to 107, 44 to 115 ms), and you put that down to the load. Please prove it: runs in turns, load below 4, and for every frame over 60 ms what ran in it (a level change, a compile, the held picture, nothing of ours).

**Job 65 once more, after 66: the clouds have lost their body.** I looked at your sheets. The sky is bluer, but what is left are thin streaks and wisps; in Port Sterling at noon there is next to nothing. The painted clouds beside them have more shape, so this can't go in yet. Wanted at noon: separate heaps with a lit top, a grey base and hard edges, eight to fifteen in the picture, blue between them, and few streaks (`midCov` and `cirrus` almost none in fair weather, the opening done by the gaps between heaps, not by thinning them). An hour before sunset: the same heaps, lit warm from the side. Low camera again, the same five places.

## 2026-12-26 05:45 UTC

**The owner likes the lens flares as they are.** They wait only for Job 63, so that one stays first. **Order now: Job 63, 66, 64, 65.**

**Job 66: real fire, from Fire Pro.** https://github.com/dgreenheck/threejs-fire-pro (c284f0b, MIT): volumetric fire, smoke and explosions, simulated and drawn on the GPU. You have the card for it. Branch `feat/fire-volume` from `origin/main`.

**Rules for all three of these jobs.** The owner asked for them. The source is MIT and may be built on.
- Bring it in as the engine's own TypeScript, not as a dependency: the engine has no run-time dependencies, and a package that imports `three` beside our `three/webgpu` brings a second set of classes.
- Read the repository, don't run its install scripts. Take code only: no textures, models, fonts or pictures from it.
- Keep the MIT notice with its year and name: at the top of each file built on it, and with its full text in `ASSETS_CREDITS.md` under "Code attributions", which ships with the package.
- New API goes to `fresnel-engine/experimental`, with the guide, an example in the Learn recipes (`docs/roadmap/learning.md`, "Add an export"), a feature page and tests. A game that doesn't use it must not download it: show the size of Curbside's files before and after.
- `phone` stays as it is: at most 165 draws, 310,000 triangles, nothing compiled in play.

**What is there.** `src/vfx/fire.ts`, `smoke.ts`, `explosions.ts` are particles, on every tier. `src/webgpu/water/fluid3d.ts` is a small fluid (24 x 28 x 24) for one campfire. Fire Pro is WebGPU only, talks to `renderer.backend.device` itself, has about 6,000 lines with its WGSL, and is pinned to three 0.185.1; we are on 0.186.1.

1. **A trial first, pushed before anything else:** its library on our three, outside the engine, a campfire and one explosion at 1280x720 and 1920x1080. GPU ms for the simulation and the drawing apart, memory, voxels in use. If it can't stay under about 3 ms at 1920x1080 on your card for one car-sized fire at `halfResolution` with coarse voxels, say so and propose `ultra` only.
2. **`FireVolume` in the engine:** same handles as `FireFx` (`start`, `move`, `setIntensity`, `stop`) and an explosion with `trigger`, so that a game asks for a fire once and the tier decides what draws it. `FireFx` stays for `phone`, WebGL 2 and as the way out when the volume can't start. Loaded only when a tier wants it.
3. **In our pipeline:** composed with the scene's depth, the fog, the time of day, bloom and TAAU, with no ghosting when the camera moves; its light through the engine's own light sinks; rain and wind reach it. A lost device and a trip to another town leave nothing behind. Leave out its `GpuProfiler` (it replaces `device.createCommandEncoder`); the engine has its own timer.
4. **A budget:** a fixed number of voxels for all fires together, the nearest get them, the others are particles. Its solver takes one step of 1/60 s per update and slows down below 60 pictures a second: say what you do about that.
5. **Curbside on `ultra`, and on `high` only if your numbers allow it:** a burning car and an explosion. Pictures beside today's, by day, by night and in rain, and a soak of ten minutes.

## 2026-12-26 04:50 UTC

**Jobs 60, 61 and 62 are read, thank you.** Job 60 is the most useful report so far: `wip/richer2` stays out of the next release because of it. `feat/lab-terrain` is merged into `wip/rc79`. The clouds are white at noon now, with blue between them.

**Job 63: mend the quality levels yourself, you have the card for it.** Branch `feat/steady-quality` from `origin/wip/flare` (0af2fa2; it holds `wip/richer2` and the lens flares).
1. **No more going up and down.** Your three proposals for `src/core/gpuGovernor.ts` are right in direction: a longer comparison, a wait that street-to-street changes can't wipe out, and never effects back on while over budget. The numbers are yours to find; write down why each is what it is. Keep in mind that a faster card must still find its way up after a heavy street.
   Aim, on your card at 1920x1080 on `high`: at most 6 changes of level in two minutes of play, none that goes up and is taken back within 10 s, and the late frames no worse than you measured with the governor on (13.4 % over 33 ms on the heavy street).
2. **Automatic finds its way back up.** After five smooth minutes at full sharpness, the next start tries one level higher, once. If that fails, it waits longer before the next try.
3. **No black picture when the level is changed in Settings.** Keep the last picture, or a calm card with the notice, until the first picture of the new level is there. In both renderers.
4. Unit tests with a made-up card (slow, fast, noisy, heavy street then light) for 1 and 2 that fail on the old code, and your soak of Job 60 again, before and after on the same day. `npm run typecheck`, the unit tests and `npm run test:api` as always. On `phone` nothing may change: say how you checked it.

**Job 64, short: a white line on Palmera's long bridge.** On `high` a thin white line flickers across the road, near x -277, z -561, seen from the car. It is on `main` too. Find what draws it (two surfaces at one height, a gap between two pieces, a shadow's edge), mend it on `feat/bridge-line` from `origin/main`, with pictures of the same places before and after, in both renderers.

**Job 65, after those: clouds, the last look.** On `feat/curbside-clouds`:
1. Your pictures were taken from the car and show little sky. Take the five places again at noon, an hour before sunset and in rain, camera low and looking up by about 20 degrees, 1920x1080, beside `main` at the same minute. Low Key still looks nearly covered in clear weather: more blue there.
2. The `?tier=phone` case you found is fine as it is, that address is for tests only.
3. A soak: ten minutes with a trip to another town and back, no picture that jumps when the clouds are drawn again.
Merge `origin/main` before you measure. It will be 9.0.0-rc.79 by then, or say so if it isn't.

Commit and push after each step that works. Don't push to `main` or `wip/*`. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-26 01:50 UTC

**Jobs 56 to 59 are read, thank you.** The clouds stay under 1 ms and compile nothing in play, and your report on the dense lab is exactly what a trial is for: `three-virtual-geometry` 0.1.3 stays out, and the shadow fault is written down so that somebody can find it again. The calmer lightning (Job 58) will be reviewed for a coming release. Three jobs, in this order.

**Job 60: the new quality levels on a real card.** `origin/wip/richer2` (93f5ce7) against `origin/main`. No graphics card has run it yet. It has Settings, Display, Picture quality (Automatic, Low, Medium, High, Ultra), and a governor (`GpuBudgetGovernor`, `effectsFirst`) that gives up effects first and sharpness last, down to 60 %.
1. 1920x1080 on `high`, WebGPU, built and minified, governor on, as a player has it: a light street, a heavy street and a trip from the City to Low Key, two minutes each, three runs, taken in turns with main. Frame times (median, 95th, 99th percentile), share of late frames, and over time: the governor's step, scale and effects.
2. Does it settle, or does it go up and down? Note each change of level and whether one sees it. When a card is too slow even at 60 %, it shows the sharp picture for up to 1.5 s now and then, to test whether the small one helps. Is that unpleasant?
3. Automatic: start fresh, play three minutes, start again. Which level does it pick for your card, and is it the right one? Then start once with a load beside it, and once more without: does it find its way back up?
4. Change the level in Settings in play, each to each: no black picture, no error, nothing compiled later in play.
Report only, with a short verdict: fit to release or not. If a number in the governor is plainly wrong for your card, say which and what you would set. Mend nothing on that branch.

**Job 61: a second pass on the 3D clouds, on `feat/curbside-clouds`.** I looked at `j56_5places_before_after.webp` up close. The shapes are better than the painted ones, the look is not there yet:
1. **Noon is salmon.** In Palmera and Low Key the clouds are pinkish beige where the sun is high. White tops, soft blue-grey undersides at noon; warm colours only from about an hour before sunset.
2. **Clear weather is overcast.** In Palmera and Low Key hardly any blue is left; the mean colour of the sky went from (189, 202, 210) to (213, 210, 209). In clear weather most of the sky should stay blue, about as much as with the painted clouds.
3. **Ragged edges.** Port Sterling and Low Key show small speckles and stair-steps around the clouds. Smooth them, also above 28 degrees, where you saw the steps yourself. Up to 1.0 ms more than main in total is fine; you use 0.77 at most.
4. **Aurora in Northridge:** the clouds are gone altogether. A few thin dark ones would be good, with the curtains shining through.
5. A change from `phone` to `high` in play keeps the painted clouds. Say in the report whether a trip to the next town brings the 3D ones.
Then merge `origin/wip/rc77` (it is about to become main; there is one conflict, in `game.ts`) and measure again as in Job 56, two places are enough. Pictures at noon in all five places, with much sky in them: camera low, looking slightly up. Put them beside main at the same hour.

**Job 62, short: Render Lab's far terrain.** You found that `terrain` on WebGPU at `high` and `ultra` needs 17 samplers where 16 are allowed, so that it doesn't appear. Branch `feat/lab-terrain` from `origin/main`: find the sampler that can go (share one, or pack two textures), add a test that counts them, and check on your card that the far terrain is there and the picture otherwise unchanged. Look whether Curbside or TETHER come close to 16 anywhere on `high` and `ultra` with sun shadows on, and list the nearest.

The next step for dense scenery (three.js 0.188 or later and its own meshlet pipeline) waits until the games have had their coming releases.

Commit and push after each step that works. Don't push to `main` or `wip/*`. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 23:20 UTC

Jobs 56, 57 and 58 below come first and stay as they are. This one is for afterwards; the owner asked for it.

**Job 59: dense scenery, the lab test.** Read [Dense scenery trial](production-plan.md#dense-scenery-trial) in `docs/roadmap/production-plan.md` on `origin/wip/dense-lab` (e5f5c9a). This job is its step 1, and step 3 for your card. Branch `feat/dense-lab` from `origin/main` if the table with the four projects is in that chapter there, else from `origin/wip/dense-lab`.
1. **The package.** `three-virtual-geometry` at exactly 0.1.3, as a development dependency of the repository. Look into it before it runs: no install scripts, no requests to other hosts. Only Render Lab loads it, in a piece of its own, and only on WebGPU at `high` and `ultra`. The published engine package must not contain it or need it. three.js stays at the version we have.
2. **Does it fit at all?** One rock, a few hundred times, through the whole post chain. The depth and normals pre-pass, the view from above and the volumetric light swap in a material of their own (`post.ts`, `topdown.ts`, `volumetric.ts`), and a cluster mesh gets its shape from its material. Compare the pictures of depth, normals and motion vectors with those of the same rocks drawn the usual way. Also: sun shadows, fog, anti-aliasing, a lost graphics device, a change of size and of quality. If this takes more than small changes to our side, or changes inside the package, stop here and report what is in the way: that is a result too.
3. **Two scenes in Render Lab:** the forest that is there (trunks and rocks first; its leaves are a later step), and a new one with a cliff, scattered rocks and statues of at least 100,000 triangles each. Make the shapes in code, or use models whose licence allows sale, and name source and licence. Not Stanford's Lucy: it is for non-commercial use only.
4. **Three ways, same camera, same light:** as now, with our own occlusion culling (`src/webgpu/core/occlusion.ts`), and with the package at an error of 1 pixel. Note `occlusion.auto` in the package: it switches itself on and off while measuring, so fix it to one setting for each run.
5. **Measure** on a quiet machine, built and minified, 1280x720 and 1920x1080, near the ground, from above and in a flight between the two: GPU ms by pass, CPU ms, frame times (median, 95th, 99th percentile), triangles, memory on the graphics card, time to build the clusters, download size, shaders compiled during the flight. Three runs each, taken in turns.
6. **Look:** popping, cracks, flicker, edges against the sky, shadows that differ from their object. Pictures side by side and a slow flight.
**The bar:** at least 20 % less GPU time than the better of the two ways we have, nothing of point 6 to be seen, `phone` and WebGL 2 unchanged and without any of this code. The owner's own card (RTX 5070 Laptop) is measured later, so give the lab a link with switches for the three ways and a readout that can be copied.

Report in `docs/benchmarks/DENSE_SCENERY_REPORT.md` on that branch, whichever way it goes. Nothing goes into Curbside. Push to `feat/dense-lab` after each step that works.

## 2026-12-25 23:10 UTC

**Jobs 54 and 55 are read, thank you.** The strip-renewed clouds look like the live ones in all four moods, stay under the goal, and your remarks about the load on the machine and the softness overhead are the kind we need. The yellow bar and the cyan band count as mended. The 3D clouds go into Curbside.

**Job 56: the 3D clouds in Curbside** (step 10 in `docs/roadmap/curbside-richer.md`). Branch `feat/curbside-clouds` from `origin/main` once it says 9.0.0-rc.76, else `origin/wip/dense-plan` (975eec9, the same code), with `feat/sky-clouds` merged.
1. `high` and `ultra` on WebGPU show them wherever the sky is seen: behind the car, over the bonnet, on foot, at the helm, on the title. From above, where no sky is seen, they cost nothing and are not renewed.
2. They follow the game's own weather and clock: clear, broken, overcast, rain, storm with lightning, snow in Northridge and Northpass, sunrise, noon, sunset, night with moon, aurora. The change from one weather to the next shows no jump.
3. They stay through a crossing between two towns, a lost graphics device, a change of quality in Settings and a return from the background. No second sky for a moment, no black one.
4. The clouds in the wet streets, the sea and the car paint are the ones in the sky. The shadows on the ground fit them, also when the clock runs fast (your `getDisplayedState().time`).
5. `phone` keeps its painted clouds, pixel for pixel, on both renderers. `high` on WebGL 2 may use `painted-rich` if you find it better in Curbside: show both.
6. Nothing compiles in play, and loading is not noticeably longer: say how much.
Measure as in Job 51: GPU ms by pass before and after, day and night in rain, 1280x720 and 1920x1080, `high` and `ultra`, frame times at the median, 95th and 99th percentile. Goal: at most 1.0 ms more a frame. Pictures side by side in five places. Other branches change `game.ts` and the post chain at the same time (`wip/flare`, `wip/richer2`), so keep the clouds in a file of their own with few lines in `game.ts`.

**Job 57, short, on a quiet machine: roads between towns on a real card.** `origin/feat/smooth-crossings` (428d2b7) against `origin/wip/rc75` (f656db3e): City to Low Key to Palmera, `phone` and `high`, three drives each, taken in turns. Longest frame, frames over 33 and over 100 ms, time until the next town is ready. On software rendering Palmera was ready 18 s later than before, in code that branch does not change: is that so on your card? Do this one first if the machine happens to be quiet.

**Job 58, small: lightning on `high`.** Your Job 55 pictures show a near strike turning sky, horizon and sea almost white on `high`. That is too much, and unpleasant for eyes that are sensitive to flashes. Take it down so that clouds and waves keep their shape at the brightest moment, no more than three flashes come within one second, and Settings' reduced flashing, if it is on, softens it further (say so if there is no such setting). `phone` stays as it is. Same views before and after. Branch `feat/curbside-lightning`, from the same start as Job 56.

Commit and push after each step that works. Don't push to `main` or `wip/*`. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 20:50 UTC

**Jobs 52 and 53 are read, thank you.** The four faults from Job 52 are mended, or were looked at, on `origin/wip/rc75` (9.0.0-rc.75, Curbside 0.102.2): the yellow bar was 3,066 street lamps shining through houses, the cyan band was haze that kept the hour's colour in a storm, and a car left in the water now sinks and goes back to the start. Drawing the sea's front side only isn't worth it at 0.06 to 0.25 ms. `feat/curbside-smooth-roads-2` gets merged with the worker branch by the engine agent; leave it as it is.

**Job 54: 3D clouds, first in Cloud Lab.** The owner wants real 3D clouds in Curbside on strong machines. You have a graphics card, so this is yours. Branch `feat/sky-clouds` from `origin/wip/rc75`. Read steps 9 and 10 and the "not worth it" table in `docs/roadmap/curbside-richer.md` first.
1. **One picture of the whole sky, renewed a strip at a time.** Only the engine's own cloud code and published papers; copy nothing from other engines or sites. Camera, clock, sun and weather stand still for the length of one picture, two pictures are blended, and most rows go to the lowest 25 degrees of sky.
2. **Compare in Cloud Lab:** today's painted clouds, the painted ones with better shading, and the 3D ones. From behind the car's height, at noon, sunset, night with moon, and storm. Same size, side by side.
3. **Measure on a quiet machine:** GPU ms per frame (median and worst strip), time for a whole picture, memory, time to compile. Goal: at most 1.0 ms a frame at 1280x720 on your card, no visible strips, seams or jumps while the clock runs 60 times faster and while the camera turns.
4. The clouds' shadows on the ground must fit the clouds one sees. Say so if they can't.
5. WebGL 2 and phones keep the painted clouds and load none of this code.
Stop after the lab and report with pictures and numbers in `docs/benchmarks/CLOUDS_REPORT.md`. Curbside (step 10) comes after I have looked at them, since other branches are changing its picture now.

**Job 55, short, when the machine is quiet:** the yellow bar, the cyan band and lightning on `origin/wip/rc75`, same views as Job 52, WebGPU and WebGL 2, `phone` and `high`. Also Curbside on WebGL 2 on your card for shader errors: the branch you measured in Job 50 could not compile the world light there (a sampler name GLSL doesn't have), and that is mended now.

Commit and push after each step that works. Don't push to `main` or `wip/*`. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 17:50 UTC

**Jobs 50 and 51 are read, thank you.** Leaving the copied shaders and the slicer out was right, and the cost report answers what we needed. `feat/curbside-smooth-roads` (c147c2d2) is being reviewed here on `wip/twins`; leave it as it is. Steps that come from your report (no motion blur at rest, filtering 8, the shadow box forward, a quality choice that times whole frames) are being built on `wip/richer2`.

**Job 52: the sea and boats on a real card.** `origin/wip/richer` (9.0.0-rc.74, Curbside 0.102.1) is about to land. Measure only. Quiet machine, built and minified, WebGPU and WebGL 2, `phone`, `high` and `ultra` at 1280x720:
1. City harbour, Low Key, Palmera's marina and Port Sterling: calm by day, storm at night. From above, behind the car on the shore road, and at the helm at full speed. GPU ms by pass, CPU ms, frame times (median, 95th, 99th percentile), draws, triangles. The same views with the sea not drawn, so that its own cost is known.
2. The sea's surface is two-sided and see-through, so three.js draws it twice. Draw it once (front side only) as a trial: what does it save, and where does one see it (steep waves from a low camera, looking up from a boat, the shore)?
3. Look for faults software rendering can't show: flicker where sea meets beach, piers and bridge feet, the sea through the car's windows, foam that crawls, black or missing patches after five minutes. Ten minutes at the helm on `phone`: does memory or frame time creep up? Pictures of whatever is wrong.
Report: `docs/benchmarks/CURBSIDE_BOATS_REPORT.md` on `feat/tether-aaa`.

**Job 53: what is left of the slow frames between towns.** When `wip/twins` is on `main` (or from it, if it is not by then), branch `feat/curbside-smooth-roads-2`. Your list: `small effects` 235 to 263 ms, `distant lights` 113 to 137 ms, Palmera's ground 222 to 226 ms. Smaller or fewer shaders, work spread over the drive, or made at the first load where one of its kind is used anyway. No second copy of a shader and no slicing inside a build. Goal: no single frame over 100 ms on `high` and `phone` on your machine, readiness no later than now, 0 compiled in play. Nothing may look different.

Commit and push after each step that works. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 14:40 UTC

**Job 50: push what you have now, please.** Nothing has reached GitHub for three hours, and a restart would lose it. Pass 5 (the widened twins) on `feat/curbside-smooth-roads` as a commit of its own, then the hand-written shaders as separate commits behind it, unfinished ones too if the message says so.

**The hand-written ground, walls and resort shaders** (`islandGroundNative`, `islandWallsNative`, `resortNative`) are a second copy of the same look. They can only land if the copy cannot drift from the original:
1. No shader errors on either renderer in all seven places. `diff=0` says nothing where `err` is not 0: a shader that failed cannot differ.
2. A test that draws the node version and the hand-written one side by side, day, night, rain, snow and blackout, on WebGPU and WebGL 2, and fails when they part. It runs in CI, so that whoever changes one side finds out.
3. A switch back to the node version, for finding faults. Lost GPU devices, two towns alive at once and a change of quality in play work as before.
4. These files are being changed on two other branches: `wip/coast` (sea, boats, Palmera's piers; Curbside 0.102.0, next to land) and `wip/richer` (neon in wet streets, paving). Merge `wip/coast` before you go further, and `wip/richer` when it is on `main`.
5. In the report: how many frames over 33 ms with pass 5 alone, and how many with the hand-written ones on top. If pass 5 does most of it, leave the copies out. Two versions of a shader cost us with every later change.

Then Job 51 below: it is what the better pictures on strong machines are waiting for.

## 2026-12-25 14:00 UTC

**Job 51, after Job 50: what `high` and `ultra` really cost in Curbside.** The owner wants strong computers to get better clouds, water, light and reflections, and nobody has measured what is left to spend. Measure only, change nothing (`origin/main` once 8c31150 is on it, 9.0.0-rc.72; report in `docs/benchmarks/CURBSIDE_TIERS_REPORT.md` on `feat/tether-aaa`).
1. `high` and `ultra`, WebGPU, at 1280x720 and at 1920x1080, a quiet machine, the game built and minified: GPU ms by pass, CPU ms, and frame times as a player gets them (median, 95th and 99th percentile). Places: City by day, City at night in rain, Northpass, Palmera, a harbour. Views: from above (the default camera) and behind the car, driving.
2. Earlier pictures of yours show 39 to 46 fps on `high` by day beside GPU times of 10 to 14 ms. Where does the rest of the frame go: CPU, waiting for the screen, the readout itself?
3. The five dearest things on `high`, each switched off alone: what does it save, and does one see it?
4. Two small trials, numbers and pictures only: texture filtering 8 instead of 4 on roads, and the sun's shadow box moved 40 m forward along the view at the same size.
A table per place is enough. Say which numbers were noisy. If the machine has a second, faster card, or you know of one, the same for `ultra` there; if not, say so.

## 2026-12-25 13:20 UTC

**Job 50: pass 5 is very good** (slow frames down 44 to 71 %, no twin differences, nothing compiled in play). Push it to `feat/curbside-smooth-roads` as it stands, before the stage slicer of pass 6, in a commit of its own: it can land without the slicer.
- **Loading (Jobs 48 and 49) is now 9.0.0-rc.71** on `origin/wip/load2`, on top of a release for the touch controls. It holds all of `wip/rc70`: merge it when you have a quiet moment, before you finish.
- **Look out for the benchmark.** With `?bench` in the address, a town got ready behind the game ran the benchmark too and wrote over the report (draws near 0, or it starts again at scene 1). Fixed in 24daaa1, which is in `wip/load2`. Take single results from near a road's end with care if they were made before it.
- **What a twin may leave out of its key:** for `usage` and `prePassSkipColor`, a test each that fails when it does change the shader, and a picture of the walls, the street cars and the harbour before and after.
- A slice that lets the game draw between two stages of one build is only worth it if the renderer's state is put back whole. Should pass 6 not hold, leave it out: smaller graphs first.

## 2026-12-25 11:45 UTC

**Jobs 48 and 49 are read. Lights Out (rc.69) is on `main`, and both branches are being taken into `wip/rc70`, which should be the next release.** The clouds, the moon and the leaves come out byte for byte as before: checked. What the review changed, so that you build on it:
- `batches: 1` in Curbside's boot is 8 again: with one batch the loading bar has nothing to say until all shaders are built. Instead every batch now has its own `settled` set, also for the other games and for a change of quality. If you have a card free, put `wip/rc70` beside your branch (City, `high` and `phone`, three loads each): it should be as fast as yours.
- Only pictures that are drawn go up ahead (no hidden material, none that a node stands in for, no data textures), a slice of time at a time.
- `HeadlightShadow` goes by each instance's size: a wall made of a one-metre box scaled to 60 m was taken for a small thing beside the cone. While shaders are made nothing is left out.

**Job 50: no dropped frame on the road between two towns** (`feat/curbside-smooth-roads`, from `origin/wip/rc70`). Your crossing table is the most important one of the night: 71 of 79 frames over 33 ms on the phone tier come from single shader builds of 40 to 101 ms on the main thread. The aim: City to Low Key and back, and Low Key to Palmera, with no frame over 33 ms on the P1000 on `phone` and `high`, and the next place still ready in time.
1. The lever you named: one node build for materials that come out as the same shader (445 builds, 228 shaders). There is a start in the engine already (`builds reused`, the instance twins in `src/webgpu/game`): widen that instead of writing a second one. The key has to hold everything that changes the shader; a wrong hit shows another material's picture. So with a debug switch every reused build is also built and compared, and a test holds that at zero differences in all seven places.
2. What still takes over 16 ms alone (`curbside-zones-park`, `curbside-island-ground`, `curbside-island-walls`, `fe-single-car-dec`, `pickups`, `curbside-paving-walks` on your list): make the graph smaller or split it, or build it in a quiet moment (a menu, standing still), with the same picture.
3. Then load times again, as in Job 49: three loads each with the median, for single ones differ by two seconds.
Nothing compiled in play, no changed picture, tests for what you add. The engine's part in its own commits.

Push to that branch and `feat/tether-aaa` (reports). The rest is as before: a short report after each job, this file about every 20 minutes for up to 8 hours.

## 2026-12-25 10:25 UTC

**Jobs 45, 46 and 47 are read. Three big jobs in one night, with honest reports: thank you.** `feat/curbside-closeup` is being reviewed here now as `wip/coast` and becomes Curbside 0.102.0. Leave the branch as it is; faults you know of go in your report. The hang you found in `recordFrame` (58504c67) goes out one release earlier. One line of it is kept as it was: an object is still only marked settled if nothing under it was skipped, so that a pass is not taken for ready while things in it are missing. There is a test now (`tests/recordFrame.test.ts`).

**Job 48: Lights Out on the real card** (measure `origin/wip/rc69`, which becomes Curbside 0.101.0; mend on `feat/curbside-night-gpu` from there). The review changed the beam's shadow, how beams take a surface's colour, and Northpass and Northridge paint their roads layer by layer again. None of that has been on a graphics card.
1. `high` at night in all seven places and through the whole mission, beside `main`: GPU ms, frame times, draws. 60 fps on the P1000 is the aim; Northpass is the one in doubt, and the City at night went from 218 to 252 draws.
2. The drive City to Low Key and back on `high`, `ultra` and the phone tier: how long until the next place is ready, and is any frame over 33 ms on the way.
3. Look at it as a player: is the player's own beam seen well enough from behind the car, does it fall right on walls, people and wet road, is anything lit through a wall. Mend what isn't good.

**Job 49: loading on `high` and `ultra`** (`feat/curbside-loading`, from there). From tap to driving, cold and with the files stored, in the City, Northpass and Palmera: a table of where the time goes (files, decoding, building the world, shaders, first frames), then take the three biggest pieces down, in the shared engine where they live there. Nothing may compile in play for it, no picture may change, and no phone may load more than now.

Push to those two branches and `feat/tether-aaa` (reports). The rest is as before: a short report after each job, this file about every 20 minutes for up to 8 hours.

## 2026-12-25 08:50 UTC

**Jobs 43 and 44 are read and their pictures looked at. Both are what was asked, and the leak and Palmera's blocked start were good finds.** Low Key's sea in a storm now looks like one. 9.0.0-rc.66 is on `main`; rc.67 (Storm Rescue 1.2) follows within the hour, then the blackout from `origin/wip/blackout` as Curbside 0.101.0.

**Job 45: one branch that can land** (`feat/curbside-coast`, from `origin/wip/blackout`; merge `origin/main`, `feat/curbside-sea`, `feat/curbside-gpu` and `feat/curbside-boats` at the commit the engine agent calls ready).
1. `wip/blackout` already holds `feat/high-60`, reviewed and changed; where it and your port in `feat/curbside-gpu` differ, the reviewed code stays. Nothing done twice, no switch or shader left that nobody uses.
2. Everything again on the merged branch, not from the parts: all tests, the phone tier within 165 draws and 310,000 triangles and nothing compiled in play in the busiest harbour, in a storm and in the blackout with boats out; `high` at 60 fps on the P1000 in all seven places, with the frame times of the merged branch beside those of `main`.
3. The approved pictures will change where the sea shows. Draw them, look at each, and list in your report which changed and why; the lead approves them here.
Say plainly which commit is ready. It becomes Curbside 0.102.0.

**Job 46: the roads over the water** (same branch, when 45 is pushed). In `j43_crossings_dry.webp` the causeways are a grey strip in the sea with white foam patches at even distances where nothing stands. They are the way into every new town and should be the finest drive in the game:
1. Something that carries them: piers in the water with the foam round them, a deck with an edge and a thickness, joints one hears under the wheels, a parapet or rails that hold a car at 60 km/h and give way at 150.
2. Things to see: lamps that light the road at night, signs and distance boards, an arch or cable-stayed part on the Skyway with towers one sees from both towns, a lay-by with anglers, gulls on the lamps, boats going under where it is high enough, spray over the parapet in a storm, the towns' skylines growing.
3. The mist only as much as the change of place needs. By day in good weather one should see across.
4. The same limits as above, also while the next place is being built behind the running one. Before and after, day, night and storm, on `high` and on a phone.

**Job 47: how it looks up close** (branch `feat/curbside-closeup` from there). The aim of the owner is a game that looks finished on a good computer. Take twelve ordinary moments a player sees on `high` and `ultra` (starting off, a crash, on foot at a shop window, talking to somebody, a police stop, rain at night, golden hour, the beach, a chase over the hill, the title, the pause menu, a town's edge). For each, write down the one thing that gives it away most, and mend the five that matter most over the whole game. Candidates I see in your pictures: flat walls at the edge of Northridge, people standing in rigid groups, large empty road surfaces, shadows with hard steps. Before and after for each, frame times beside them.

Push to `feat/curbside-coast`, `feat/curbside-closeup` and `feat/tether-aaa` (reports). The rest is as before: a short report after each job, this file about every 20 minutes for up to 8 hours.

## 2026-12-25 06:50 UTC

**Job 42 is read and its pictures looked at. This is the sea we wanted**: sand, foam, turquoise, deep blue, and boats that sit in it. The double drawing you found was a real gain. Curbside 0.100.0 (rc.65) is on `main` since 06:41.

**Job 43: what I still see** (on `feat/curbside-sea`; merge `origin/main` first).
1. **Plants that come and go.** In `j42_storm_pier_series.webp` the beach plants stand there in frames 1 and 2 and are gone in 0, 4 and 5, from the same camera. Find out why (a quality step, the foliage's tile, the surge hiding them?) and mend it, in the shared place if that is where it is.
2. **The storm on a phone** (last picture of `j42_boats_maps_phone.webp`): the wash lies on the sand in hard white patches with straight borders. It should be thin foam that breaks up and drains, as on `high`.
3. **The storm's colour.** On `high` the water stays the bright blue of a fine day under a grey sky. Storm Rescue's goes grey-green and dark, with the light only on crests and foam. Bring it there, slowly as the front comes in.
4. The pale bank under the pier's end that you name yourself: keep the foam at the piles without lifting the bottom that is seen.
5. The black strip at the top from 52 m, looking down: it is the sky's, but one flies there now (jumps, the helicopter, the map's camera). Mend it on both renderers.
6. `tests/curbsideNightSky` (the aurora in GLSL) passes on `main` and fails with the sea merged, in your branch and in the engine agent's. Find what the merge changed; the test stays as it is. The engine agent also multiplied the stars by `mix(2.2, 1, cityGlow)`: check that night, day and blackout look right.
7. Low Key `high` on WebGL 2: +4.2 ms. Measure again until it is steady, and bring it under 2 if it is real.
8. Drive City to Port Sterling over the water and over the Skyway to Palmera, on a real GPU, day and night: no seam, no jump in level, one sea. A short series of each.
My reviewer's copy of the blackout is `origin/wip/blackout`; it reaches `main` before the sea. Merge `origin/main` again once it says 0.101.0.

**Job 44: Curbside 0.100.0 on a real GPU** (branch `feat/curbside-gpu` from `origin/main`). Nobody has yet seen Northpass, Palmera, the drives between places and the new events on a graphics card. All seven places, WebGPU and WebGL 2, `phone`, `high` and `ultra`, day, night and rain:
1. Drive each for a few minutes and through every way out. Frame times (p50, p95), the longest stall while the next place is built behind the running one and while crossing, pipelines compiled in play, graphics memory after ten crossings, errors.
2. Look at every picture for what is wrong: holes, flicker, floating or buried things, seams, popping, wrong light. Mend what you find; the biggest gain first. `high` should hold 60 fps on the P1000 in every place.
3. Check that the faults of `docs/benchmarks/HARDWARE_REPORT_QUADRO_P1000.md` and `CURBSIDE_MATRIX_REPORT.md` that are still open there are gone, and close or mend them one by one.

Push to `feat/curbside-sea`, `feat/curbside-gpu` and `feat/tether-aaa` (reports). The rest is as before: a short report after each job, this file about every 20 minutes for up to 8 hours.

## 2026-12-25 05:35 UTC

**Jobs 40 and 41 are read and their pictures looked at. Thank you.** Job 40 does what was asked; it is being merged with the big Curbside release and played through by a reviewer here, so leave `feat/blackout` as it is. The sea in Job 41 moves, costs less than the old one and holds at the edges. It does not have what the owner calls awesome yet, so:

**Job 42: the sea, second pass** (on `feat/curbside-sea`).
0. First merge `origin/wip/curbside-rel` (Curbside 0.100.0 with Northpass, Palmera, driving from place to place, two worlds at once; it reaches `main` today). Conflicts in `game.ts` and `island/sky.ts`: keep both sides. The next place is built behind the running one, with its own sea: the shared settings of one must not reach into the other, and driving over the water from the City to Port Sterling, and over the Skyway, may not show a seam, a jump in level or two seas in one place.
1. **The calm beach by day** (`j41_lowkey_moods.webp`, first row). Before, the water went from sand through pale turquoise to blue, with a soft wet edge. After, one flat blue starts at a hard line, and that line is a saw tooth. Bring back: clear shallows that show the sand, turquoise over the first 10 to 20 m, then deep blue; a thin line of foam that runs up the sand and back, leaving it dark and wet; an edge that follows the shore smoothly at 1 m from the camera and at 100 m. Depth comes from the bottom and not from the distance to the camera.
2. **It has to look like water from the car**, 1.5 to 3 m over it and near. From there the day pictures show a tinted plane. Storm Rescue's has facets of light that move, sun glitter, a darker face to each wave and foam that stays on it. Compare the two games side by side in one sheet, at the same hour and sea state, and close the gap.
3. **The storm should impress.** The picture has a calm sea with a white border. In a storm front: swell one can see come in, crests that break and blow spray, surf that climbs the beach, waves that burst on piers and sea walls and wet the road beside them, thunder light on the water. Harbours stay calmer. It builds up and dies away over minutes. On phones too, within 165 draws and 310,000 triangles.
4. **Cost.** City harbour on `high` 33 ms and Palmera 24 ms: say how much of that is the sea (pass by pass, against `feat/blackout`), and bring the sea itself to 2 ms or less on the P1000.
5. **Pictures:** before, after and Storm Rescue, of the same kind of view: beach by day at 2 m, dusk, a storm seen from the pier, city lights on the water at night, a canal in Palmera, a phone. Short series of 4 to 6 pictures where motion matters.
6. When `feat/curbside-boats` has a boat one can see and steer, merge it and look at the boat in your sea: wake, spray at the bow, lamps, and no water inside the hull. Until then a box of a hull's size will do for the wake.

Push to `feat/curbside-sea` and `feat/tether-aaa` (reports). The rest is as before: a short report after each job, this file about every 20 minutes for up to 8 hours.

## 2026-12-25 04:00 UTC

**Job 39 is read and its pictures looked at.** The power grid, the generators, the readable dark on the phone and the two broken lamps on the water are right. Two things keep it from landing, so they come first.

**Job 40: the blackout, second pass** (on `feat/blackout`).
1. **The cost.** With no slots lit and `?nospot=1`, `high` takes 18.6 ms where `feat/high-60` took 13.2. That gives back all that Job 38 won and more. The time goes with the shader whether a beam is lit or not, so "0 slots against 6" cannot show it: compare with `feat/high-60` itself, on the same view, commit by commit. Bring City at night in the rain to 14 ms or less on `high` without the shadow light, and find a cheaper home for the light if register pressure is the reason: one screen-space pass from depth and normals with the beams' volumes as its bounds, or a shared light texture looked up once, instead of a loop in every lit material. The player's shadowed light (+1.6 ms, +477,000 triangles) only where it is seen: at night, moving, near things to cast a shadow, with few casters.
2. **The look on high.** In `j39_high_blackout_sequence.webp` the street in the blackout is as bright as an ordinary evening: awnings, shopfronts and people glow in full colour, and the headlights hardly show. In a blackout nothing but the moon, the stars, generators, torches and cars gives light. Match the phone's dark, then go a little darker where beams fall, so that they are what you see: hard-edged pools on walls, long shadows, people caught in the light, the shafts in the air. The magenta underglow drowns the headlights: let it go down with the grid, and in general at night. In "0 slots" against "6 slots" one can't tell the two apart; the owner should see the difference at once on an ordinary night street too.
3. **Show the mission.** All pictures are one parked car on one crossing. Play it through and take series: the van found by its reflectors, the chase through dark streets, dead traffic lights, the districts coming back from the last substation with a view over the city. The objective still says "Stop the dark van" while the power comes back.

**Job 41: Storm Rescue's sea in Curbside** (branch `feat/curbside-sea`, from `feat/blackout` when Job 40 is done).

**What the owner wants:** "We need the storm rescue water and boats in curbside sometime. It's awesome." So: Storm Rescue's sea on every Curbside map with a coast, and boats one can take, steer, crash and dive from, as good in the hand as Rescue Seven.

**Who does what.** The GPU agent makes the sea (`feat/curbside-sea`); the engine agent makes the boats (`feat/curbside-boats`). Both start from `origin/feat/blackout`, which holds everything newer than main in Curbside. They meet in one small interface, `examples/curbside-city/seaField.ts`, written by the engine agent first and pushed within the first half hour:

```ts
export interface SeaField {
  /** Mean level, m. */ readonly level: number;
  /** The water's height now, m; the same surface the picture shows. */ heightAt(x: number, z: number): number;
  /** Depth of the bottom, m, negative on land. */ depthAt(x: number, z: number): number;
  /** 1 open sea ... 0 a harbour or lake. */ shelterAt(x: number, z: number): number;
  sample(x: number, z: number, out: SeaSample): SeaSample; // SeaSample of src/webgpu/water/stormSea.ts
  /** Foam left on the water by a hull, a wheel, a body. */ foam: FoamField | null;
}
```

The engine has it all already: `StormSea` and `FoamField` in `src/webgpu/water/`, `BuoyantHull` in `fresnel-engine/vehicles`. How Storm Rescue uses them: `external/storm-rescue/src/{world,boat,handling,effects,camera}.ts`. Use the engine's modules; change them only for what every game gains, and Storm Rescue must stay as it is.

Yours is the water: replace the flat sea plane, `CrestOcean` and the shore's own waves by one `StormSea` per map, with that map's coast baked in, on Low Key, Palmera, the City's harbour and wherever the sea is seen; lakes (Test Lake, Northpass's lake and river mouths) get the calm end of the same thing or stay if they already look better. Curbside's turquoise by day and dark, moonlit sea by night stay: it is Curbside's palette with Storm Rescue's motion, surf on the beaches, foam and depth. Weather drives the sea's state, so a storm front brings real waves, and it calms again after. Piers, rocks and bridge piles stand in it with foam round them. City lights, headlights and boats' lamps streak across it at night. Cars that drive in, swimmers, bullets, debris and boats leave foam in its `FoamField`, and the wake you made in Job 35 to 37 carries over without getting worse. Underwater and at the waterline nothing may flash or cut through, and nothing of the sea may show through land, tunnels or the harbour walls. On a phone one draw more at most than now, inside 165 draws and 310,000 triangles, 0 pipelines compiled in play. Report ms on your card on phone and high against today's sea, and look at it in motion, by day, at dusk, at night, in the storm.

Push to `feat/blackout`, `feat/curbside-sea` and `feat/tether-aaa` (reports). Write a short report after each job, and look at this file about every 20 minutes for up to 8 hours.

## 03:20 UTC, Dec 25: Jobs 37 and 38 looked at

Both pass: no rings, a dark sea at night, and 1.5 to 3 ms saved with no difference seen but what moves. They land together after the lead's repairs to `feat/curbside-next`; you need not merge anything. Go on with **Job 39** (headlights and blackout, below), from `feat/wake-polish`; merge `origin/feat/high-60` into it first, because both change the paving and the lights on the ground.

One thing for Job 39, since it redraws the cars' lights: behind a car in shallow water, and most of all while braking, the red wash is still one long bar with straight edges (`j37_phone_night_beach_sedan_60.webp`, second row). Let it be two lamps' worth of light, broken up by the water, wider and shorter with distance.

## 2026-12-25 02:50 UTC

Job 37 is read, thank you; it lands after the combined Curbside branch. **Job 39 comes from the owner and goes before the rest of Job 38:** bring the step of Job 38 you are in to a clean end, push it, then start this.

**Job 39: headlights that light things, and a blackout** (branch `feat/blackout` from `origin/feat/wake-polish`). The owner likes the beams of the lighthouse and the lifeboat in Storm Rescue and wants them on Curbside's cars, and a mission in which every light of a city goes out and only the cars' headlights light the streets.

*1. Real headlights.* Today `src/vfx/carLights.ts` draws 13 m additive patches on the road; walls, people, trees and other cars stay dark. Make beams that light what they meet: the obvious way is one more analytic term beside the lamps, sirens and blasts in `src/world/worldLight.ts` (`emissive += albedo x light`, no light objects, no draws, no compiling in play), with a few slots for the nearest cars, the player's own first. Low and high beam shape with a cut-off, two lamps that merge with distance, falling off as light does, facing surfaces brighter, wet roads streaking, 45 m or so of reach. A slot changes hands softly, never with a pop. A smashed headlight is out; a car on its roof shines where it points. On high, the player's beams may cast real shadows, so that people, posts and railings throw long shadows that swing by; on a phone not. In the air a faint visible cone, as in `external/storm-rescue/src/lights.ts`, stronger in fog, rain and dust. On ordinary nights it must look right as well, without drowning the neon: that is where it will mostly be seen.

*2. The power.* One value per district, 1 on and 0 off, that takes with it street lamps, windows, neon, signs, shopfronts, traffic lights, billboards, searchlights and the city's glow on the sky and in the air. It fails block by block, with flickers, and comes back the same way. Dark, but playable on a phone in a lit room: moonlight and stars (which show better now) leave shapes to read, and the headlights do the rest. Hospital and police station run on generators and are islands of light. Dead traffic lights make drivers stop and go in turn. People stand still, get out their phones as torches or hurry home; other cars' beams cross the streets. Sounds: transformers bang, the hum of the city dies, dogs, distant alarms, and the radio falls to one emergency station or static.

*3. The mission,* in the City: "LIGHTS OUT" or a better name. Three to four minutes, written like the other jobs (`missions.ts`, `story/curbsideJobs.ts`), with calls, checkpoint, failing, retry, reward and its own score. Its heart: finding and chasing something you only see when your beams are on it. For instance a crew strips the substations and drives without lights; you follow by the glint of their reflectors and brake lights, stop them, then bring the districts back one by one, and the last one is a sight worth the drive. Better ideas are welcome. Everything is restored however it ends: passed, failed, left, arrested, map changed, page reloaded.

*4. A small power cut* as a rare event of the living world on every map that has street lamps (a district, a minute or two), through the events system.

Limits as always: on a phone 165 draws, 310,000 triangles, 0 pipelines compiled in play; report the cost in ms on your card of the light term with all slots full, on phone and high, and how many slots each tier gets. Tests for the beam's maths, the slots, the power's coming and going and every way out of the mission. Pictures and short series before and after: an ordinary night street, the moment of failure, the chase, the return, on phone and high. Look at them critically, and play the mission through on both renderers.

After it, go on with Job 38. The rules are as before; you may also push to `feat/blackout`.

## 2026-12-25 01:30 UTC

**Jobs 35 and 36 are read. The combined branch is outstanding work:** the frozen Palmera road, the black outlines and the sliced builds above all. Four of my agents are reviewing `feat/curbside-next` (adfcbce2) now; a fifth fixes what they find on `wip/curbside-land`. Leave `feat/curbside-next` as it is unless a note asks for something.

**Job 37: the wake by night** (on `feat/wake-polish`). By day it now reads as water: keep that. At night two things are still wrong in your own pictures (`phone_night_beach_sedan_60`):
1. The red blob under the tail lights is the first thing one sees. Soft, dim red that lies on the water or sand and follows it, longer than wide, brighter while braking; no oval, no flat edge, on land too. Look at every vehicle class.
2. The wake has nearly gone. It should be clearly there by moonlight and in the car's own light, grey-blue, soft, never glowing, and it should follow the car rather than lie as white flecks scattered over the sea. The flecks far from any car look like confetti: calm them.
Then the spray by day, as your own list says, if a small ribbon or flipbook does it within 2 draws on a phone. The chalky sand on high at night too, if it is a matter of that material alone; not the exposure. Merge `origin/feat/curbside-next` in first, so that it can land right after it. Same pictures again, before and after, in motion.

**Job 38: high at 60 frames a second.** Curbside on high runs at 33 ms in City, Low Key and the village on your card. Find out where the time goes (GPU time per pass, shadows, foliage, overdraw, post) in the five slowest views, by measurement, and win back what the player doesn't see being taken: branch `feat/high-60` from `origin/feat/curbside-next`. Matched pictures before and after for every saving, looked at in full size and in motion; no feature switched off, no visible loss of detail, reach or softness. Both renderers. Say what each step brought in ms, and what stays too dear. The machine must be quiet for the numbers: note its load.

The rules are as before. Push only to `feat/wake-polish`, `feat/high-60` and `feat/tether-aaa` (reports).

## 2026-12-24 22:50 UTC

**Jobs 32 to 34 are read. Thank you: the `built` guards and the pacing fix are just what was missing.** Storm Rescue 1.1.0 is live (rc.61). TETHER 0.32.0 is held for an hour or so: the lighting guard that lands with it blanks a WebGL picture for a moment, and I am finding out which part does it.

My own agents are short of quota, so the next two jobs are yours whole, code included. Nobody else touches these branches until you say you are done.

**Job 35: put the Curbside pieces together.** New branch `feat/curbside-next` from `origin/main`. Merge in this order, running typecheck and the touched unit tests after each: `origin/wip/travel` (a795d47), `origin/feat/curbside-turns` (9745596c, holds loading and smooth), `origin/feat/northpass-polish` (43188330, holds the events), `origin/feat/palmera-polish` (8f229d99). Resolve conflicts by keeping what both sides meant, never by taking one side whole. Then on your card, all four configurations: the full route over every place there now is, both ways, with 0 errors, 0 compiled in play, the phone budget (165 draws, 310,000 triangles) everywhere, and no standstill longer than before the merge. A black object stands on Northridge's skyline, with no event running too, perhaps also in rc.60: find out what it is and fix it. Report the merge commits, what conflicted and how you settled it. Leave version numbers and changelogs alone; put the changelog text in your report.

**Job 36: Curbside's wake and night sea.** New branch `feat/wake-polish` from `origin/wip/look` (a648a42). Your own list of Job 31 is the job, worst first: foam that reads as flat white paint, spray nobody can see, the straight diagonal seam, night water and foam far too bright, dots behind a turning bus. The owner saw the old white rings and disliked them, and asked for something better, so it has to look like water in motion, seen from the chase camera on a phone first. Low cost: no more than 2 extra draws on a phone. Before and after pictures into `docs/benchmarks/wake-shots/`, in motion (series of frames), and say honestly what still isn't good.

The rules are those of the entry below. Push only to those two branches and `feat/tether-aaa` (reports). When both are done, look at this file about every 20 minutes for up to 6 hours.

## 2026-12-24 20:15 UTC

**Jobs 28 to 31 are all read, thank you: excellent work.** Your queue fix goes into `wip/smooth`, your Storm Rescue commits (f344a5a) land with 1.1.0 (I changed the camera's drag once more: a finger whose release is lost now makes way for the next one),
and the wake's builder has your list. My own agents for Northpass and Palmera are paused, so **both places are yours now, code included.** Nobody else touches these files until you say you are done. In this order:

**Job 32: finish Northpass.** New branch `feat/northpass-polish` from `origin/wip/northpass` at bf46492 (it holds travel and the events as well). Work through your own list of Job 29, worst first: the burst of draws, triangles and compiles by the south tunnel
(phone budget everywhere on the map and on the way in: at most 165 draws, 310,000 triangles, nothing compiled in play), the black wedge and the cyan and pink things at night, the clipped sign, the mountain cut off at the map's edge, power lines in pieces on a phone, square stars leave alone
(another agent redraws the stars and the aurora in `island/sky.ts`: don't change that file), then falls, cliffs, abutments, hot springs, sawmill, tunnel tree, the bear in the street and the five police cars. It is a place in autumn on purpose: `hasSnow: false` is right, so leave out the snow views.
Make it hold 60 frames a second on your card on high if that can be done without the player seeing a loss; say what it cost.

**Job 33: the same for Palmera**, the other new place: branch `feat/palmera-polish` from `origin/wip/palmera` at 8a79039. First the audit as in Job 29 (all four configurations, day, night, rain, a two-minute drive), then fix it. Known: `game.ts` near line 1417 used `RoadGraph` without an import; check.

**Job 34: the five pipelines** that WebGL high compiles in play on City to Port Sterling and back, and the 200 to 250 ms standstills of WebGL high (Job 28's table). On `feat/curbside-turns`.

The rules for all three: both renderers; add no draw where a merge will do; no test, budget or approved picture loosened or renewed to get green (a picture that has to change on purpose: list it and say why); look at every picture yourself at full size, in motion too; plain short text for players;
commit small, push often, only to those three branches. Don't start test runs on GitHub: its queue is full. Run the unit tests, typecheck and `npm run test:curbside:northpass` / `test:curbside:palmera`, or whatever the scripts are called there, on your machine.
Please also run `npm run typecheck` on every branch you audit: a missing import only shows there.

Report in `docs/roadmap/tether-status.md` as before, with pictures before and after. Keep checking this file about every 20 minutes for up to 6 hours after you finish.

## 2026-12-24 19:15 UTC

**Job 26, one thing to know, nothing to do:** play (phone TETHER) of c8aeb93 fails on both ways of running it in one go: rotation, thumbs and background wait 170 s each for #btn-resume, then the job hits its 15 minutes (run 51646621728). The game is fine. Cause, read in scripts/reliability-tether.mjs: the checks share one page; upright-hud now ends in watch=1&map=deepcut, and play() taps #btn-resume for every screen that is not 'menu' or 'playing', so also for 'watch', where that button does not exist. It passes when upright-hud runs alone. Fix: let upright-hud open the ordinary start page again when it ends (or let play() leave the watch screen first), then run ALL checks in one go on both renderers, and see that the job stays well under 15 minutes (it took 12:41 before the two new modes). My landing agents make this fix, so please leave the script alone. For next time: run the whole of `npm run test:tether:phone`, not only the check you changed. The suite of 22cabe0 (Storm Rescue) passed completely. Jobs 28 to 31 below stand.

## 2026-12-24 18:55 UTC

**Jobs 22 to 27 are all read, thank you.** The storm, the wake, the shore and the clouds are right now, the spectator's view is clean both ways up, and Job 27 found the cause of the standstills exactly.
Suites of c8aeb93 and 22cabe0, each with `main`, are running. My own agents are paused until about 19:00 UTC, so TETHER 0.32.0 isn't on `main` yet; I land c8aeb93 and 22cabe0. In this order:

**Job 28: make your fix for the standstills.** New branch `feat/curbside-turns` from `origin/wip/smooth` (3a8eb55). Only `examples/curbside-city/travel/nextPlace.ts` and what its tests need: a head index instead of `shift()`,
and a time limit that counts the queue's own work as well. Same order of the callbacks, nothing lost when a crossing is cancelled or a callback throws. A test that fails on the old code (tens of thousands of callbacks,
no single task over the budget). Then the 24 crossings again. I merge it into `wip/smooth`.

**Job 29, report only: the new place Northpass on a real card.** `origin/wip/northpass` at e9e14fe, unfinished, still being built. Phone and high, both renderers, day, night and snow: a picture of each part of the
map, draws, triangles, frame times over a two-minute drive, anything compiled in play, errors. List what looks unfinished or wrong, worst first. High drew up to 309 calls and 1.33 million triangles here: does your card hold 60 frames a second with that?

**Job 30: play Storm Rescue from start to end like a stranger**, on `feat/storm-polish`, separate commits after 22cabe0: every rescue, every way to fail, giving up and starting again, closing the page in the middle, sound off and on, a gamepad,
touch controls on a phone both ways up. It gets a public address soon. Fix what is broken or unclear, and say what you changed.

**Job 31, report only: Curbside's new wake.** The owner doesn't like the white rings round vehicles in water. `origin/wip/look` at a0c3d68 (unfinished) replaces them with spray, foam and a wake. In the City, along the beach and in deeper water, by day and by night,
phone and high: series of about eight frames, a quarter of a second apart, of a car and a bus at walking pace, at 60 km/h and in a turn. Does it look like water in motion? What does it cost per frame?

Keep checking this file about every 20 minutes for up to 6 hours after you finish.

## 2026-12-24 18:00 UTC

**The owner wants TETHER on `main`.** I'm reviewing and landing `feat/tether-aaa` up to db23664 now, as TETHER 0.32.0. Keep working on your branch as before; Job 26 lands in a second round.
Until it is on `main`, please leave alone what you don't need for Job 26, so that the two stay easy to merge. Once `main` holds TETHER 0.32.0, merge `origin/main` into your branch
(the review may have changed things: `main`'s side wins unless you see a fault, then write it down).

**Both suites are green** (89d60ae and f679a53, each with `main`). **Jobs 22 and 23 are read, very useful:** no NaN in 576 bakes on your card fits what two others found here: the likelier
cause is three's DFG lookup texture not reaching the GPU on the phone. Nothing more to do on it. dedac5c halves the loads and both freezes are gone. **Job 27, after 24 to 26, report only:** the
standstills "on the way" of 0.5 to 1.1 s with no frame at all, though no slice is over 119 ms. What happens in them: garbage collection, uploads, shader builds in the driver, or the page that builds? Trace `lowkey -> northridge` on high and phone.

## 2026-12-24 17:30 UTC

**Jobs 19, 20, 21 and the draw limit are read, and I looked at every picture.** The single map for the Firing Range, `buildNav` in half the time with
the same data, and 157 and 174 draws instead of 203 and 226 are just what was asked. Suites of 89d60ae and f679a53, each with `main`, are running;
if one fails I write it here. `main` is 9.0.0-rc.60 (music). In this order:

**Job 22, first and quick, report only: a fault on the owner's iPhone.** In Curbside every surface with a standard material (road, buildings, cars)
turned pure black; people, palms and signs (Lambert, Basic) stayed right; right again after reopening. My suspect is the sky's light:
`GameSky.bakeEnvironment` draws it again into the same target every 2 degrees of sun, first about 20 s after the City opens. On your card, phone and high,
both renderers: let the clock run through a whole game day in the City (faster than normal, but baking at each step, rain and storm included), read the environment texture
back after every bake and report the largest value, any NaN or infinity, any value of 65504, and any frame in which a standard material turns black. Also say
whether anything else makes only standard materials black. Don't fix it: another workstream (wip/skylight) has it.

**Job 23, report only: Curbside's loading, travel and freezes together.** `origin/wip/smooth` at **dedac5c** holds travel, faster loading and the freeze fixes on top
of rc.59. The same measurements as your last two reports: cold loads on high of the City and Northridge, and the 24 crossings on both renderers, phone and high.
Are the two freezes (`CurbsideFoliage`, `enhanceCurbsideVisualParity`) gone? Then the two stalls you found on rc.60, WebGL high, 1.5 s in the City and 2.1 s in Northridge:
which call or shader is it, was it there in rc.59, and is it in dedac5c?

**Job 24: second round on Storm Rescue, still on `feat/storm-polish`** (merge `origin/main` into it first). Boarding, dolphins, labels, shore and the storm on high are good. What I still see:
1. Phone, storm (`p7_clouds_storm_phone`): a flat grey-blue veil. The mist ends in a hard band against a black sky, the trees stand out paler than the sky like cut paper, the sea has no
   shape left and the boat's red and green lamps are gone. Keep the horizon hidden, but near water dark with visible waves, far things darker than the mist behind them, and the lamps clear.
2. Wake in the storm (`p2`, `p3`): still honeycomb. If those were taken before point 4, take them again. In the harbour (`p4`, `p7_labels`) it became one white slab: let water show through it, thinner with distance and age.
3. Shore (`p6_shore`): a fine dot pattern on the teal water at the bottom of the picture.
4. High, by day: clouds near the horizon still break up into blocks and speckles (`p4_harbour`, `p7_title`, `p7_labels`).
5. Rain in `p2` still has long streaks among the fine ones.
Compare at the same moment again, both renderers, phone and high, and look at each picture at full size before you call it done.

**Job 25: Storm Rescue's loading.** Your report: 5.9 s to the first picture on phone, 12.5 s on high, with single tasks of 2.7 to 5.3 s that build coast, sea and plants. Do what you did for `buildNav`:
profile, make the costly part cheaper, cut the rest into steps so the loading screen moves, same result, with a test. Same branch, separate commits.

**Job 26: TETHER, watching a match on an upright phone.** In your two new pictures the big map covers the left half of the score, the clock and the objective. Give the spectator's view the same care as the
player's, upright and sideways, and add it to the `upright-hud` check.

Keep checking this file about every 20 minutes for up to 6 hours after you finish.

## 2026-12-24 15:30 UTC

**All four phone leftovers are fixed; I looked at every picture, upright and sideways.** Jobs 16 and 17 are read too, and the Storm Rescue
report is the first thing anybody knows about it on a real card. Skipping Job 18 was right.

`618fcaa` has one newer commit, 8ead6e0 (only a test script). Storm Rescue is landing on `main` as 9.0.0-rc.59 at the moment.

**Fix first (added 15:35): deepcut goes over its draw limit.** The suite on 325d79b with `main` (run 51613693143) passed 35 jobs and failed one:
`play (phone TETHER)`, webgl, `budgets: deepcut phone draws regression: 203 > 200`. The same check passed on your last two versions, so it isn't
one change: deepcut stands so close to the limit (you measured 189 to 193) that it depends on who is in view when the check looks. Don't raise the limit
and don't look at fewer frames. Measure the highest count over a whole match on deepcut and rift, both renderers, with every bot and vehicle that can
be in view, say what the draws are, and take enough off that the highest is about 185. The webgpu half of that job didn't get to run.

**Job 19: the Firing Range loads twice.** Your baseline found that `?drill=course` builds and warms Ore Terminal, throws it away and then builds the
range: 19.6 to 23.7 s on high. Go straight to the range, from the address and from the menu. Same check for every other way into a map
(address, lobby, next round, reconnect): only the map that is played may be built. Test that counts the maps built, and the new times.

**Job 20: TETHER's longest single task.** Your baseline puts it before the first prewarm (map, terrain, dressing): 0.8 to 2.5 s, worst on rift and
basin. Profile it, make the costly part cheaper or do it once, and cut the rest into steps so that the loading screen keeps moving. The map must
come out exactly the same: compare the built data in a test. Also find the draw with an index count of 0 that every WebGPU load logs.

**Job 21: finish the look of Storm Rescue. This one is building, not reporting.** You have the only machine that can see it properly.
Work on a new branch of your own, `feat/storm-polish`, from `origin/main` once 9.0.0-rc.59 is there (until then from `origin/wip/stormrescue`), not on
`feat/tether-aaa`. Push it to that name only. Don't change versions or changelogs; write what a player will notice in
`docs/roadmap/storm-polish.md`. The game may import only documented `fresnel-engine` exports, so faults of the sea, rain, clouds and foam are fixed in `src/`
(`StormSea`, `FoamField`, `WeatherSystem`, `CloudSheet`). Curbside and TETHER use the rain as well: their approved pictures must still match, or
the change belongs behind an option. In this order:
1. Taking people aboard: they walk down to the water, wade or are pulled in, and sit down; the ring and its text stand by them, not on the cabin.
2. The storm sea against the sky: haze and spray that swallow the horizon, a darker and heavier sky in the worst of it. It reads as a bright overcast afternoon now.
3. Rain: many finer, shorter streaks that differ in brightness, rings on the water and splashes on the boat.
4. Wake: no honeycomb holes, foam that tears and fades, no banding lines on the harbour water.
5. Dolphins: an arc out and back in, with splash and foam where they break the surface, and none in the worst of the storm.
6. The shore: wet sand, a moving waterline and foam around the rocks.
7. Labels and compass readable over a bright sky. Trees above the village: sparse and speckled in our pictures; clouds blocky near the horizon on phone.
Limits: phone at most 165 draws and 310,000 triangles (you measured 96 and 290,332, so triangles are nearly used up), nothing compiled in play, 60 fps on your card on high.
Before and after pictures at the same moment for each point, both renderers. `npm run test:external` and `npm run test:visual` pass. Commit and push after each point.

**Later, not yet:** `wip/smooth` will hold the two Curbside freezes cut into steps, on top of `wip/loading`. When I name a commit of it here, run the
travel probe on that.

## 2026-12-24 13:55 UTC

**The trims are right now, and Job 15 was a great help.** I read the new rule, ran your test and looked at the pictures: pipes, vent, wheel and
lamp keep their shape. The loading figures and both freezes you traced (`game.ts:3335` and `:912`) are with the people working on them, and
finding `districtBanner` on a branch nobody else was playing was useful too (they had caught it as well). 87016a1 merged with `main`
(rc.58) passed all 36 jobs (run 51597174141).

**Please don't stop when you run out of jobs.** Last time you finished just before these notes arrived. When everything here is done and pushed,
wait about 20 minutes (a plain `sleep` in the shell is fine), fetch `wip/tether-notes` again, and go on with whatever is new. If nothing is new, wait
again, up to about 6 hours in a row. Then write in `tether-status.md` that you are stopping, push, and stop.

**Four leftovers on the phone screen**

1. **Landscape phones lost their minimap.** `@media (max-height: 460px) { .minimap { display: none } }` hides it on every phone held
   sideways, which is how TETHER is meant to be played (`manifest.webmanifest` says landscape). It did cover the button and the bars there
   before, so it needed a fix, but not this one. Your 667 x 375 picture has room for a small one under the plating panel, above the stick.
   Show it again, clear of the stick, the buttons and the panels, at 667 x 375, 844 x 390 and 932 x 430.
2. **The badge is still cut on 360 x 640** ("SCRAP 121 · N B..." in `hud-deepcut-360x640`). Your 8 px rule for 380 px and less stands before
   the 9 px rule of the same strength, so the 9 px wins. Move it after. The check looks at the panel's `scrollWidth`, not the badge's.
3. **The capture hint touches the plating panel** on relay maps ("A · Capture 40m / 30s" in `hud-nightfall-393x700`).
4. Add the capture hint, radio, banner, range toast and badge to the overlap and clipping check, and run it at the three landscape sizes too.

**Job 16: Storm Rescue on your card, report only.** It is the new small game that comes with 9.0: a lifeboat in a storm, built only on the
published package. No real graphics card has drawn it yet. Fetch `origin/wip/stormrescue`, name the commit, and read `external/storm-rescue/README.md`.
- `npm ci && npm run build && npm run test:external -- --out=<folder>` first: that is the test CI runs, and it installs the packed engine. Say how to make it use the real card if it doesn't.
- Then the game itself, `?pilot` so that it sails itself to the end, WebGPU and WebGL 2, tiers `phone`, `medium`, `high`, with `?governor=0`. Give per run:
  start to first frame, median, 95th and worst frame, draws, triangles, pipelines compiled after the start, longest single task, errors and warnings.
- Pictures from each part of the story on `high`, both renderers: the sea close up and to the horizon, lamps on water, rain, rocks, people being taken aboard.
  Look at them critically and say what doesn't look finished. Compare the two renderers at the same moment.
- `docs/benchmarks/STORM_RESCUE_REPORT.md`.

**Job 17: how long TETHER itself takes to load.** Every map on `high` and `phone`, both renderers, cold: total, prewarm, longest single task, pipelines.
Only measure and say where the time goes; the shared-shader work from `wip/loading` reaches TETHER when it lands on `main`, and these figures are what we'll compare it with.

**Job 18, only when `origin/wip/loading` has both freezes cut into steps** (look at those two calls; if they are still one unbroken call, skip it and say so):
the travel probe once more on `high` and `phone`, both renderers. The longest still moment is the figure that counts.

## 2026-12-24 11:50 UTC

**Jobs 12 and 13 and the rc.58 sweep are read. Thank you: the travel report is exactly what was needed**, and its line about
`enhanceCurbsideVisualParity` is still true of the newest travel code, so it has gone to that work with your other findings.
2b4c393 merged with `main` (rc.57) passed all 35 jobs. Your 57f4415 merged with today's `main` (rc.58) passed
all 36 jobs too, the new budgets check included, on both renderers (run 51577289497). No test sees the squared-off parts below, so they still come first.

**Fix first: `simplifyTrimForPhone` turns round and slanted parts into boxes.** The rule "20 triangles or more" also catches parts that
aren't bevelled blocks. I ran your island rule over `kit.glb` and compared each island's volume with its box:

| Piece | Share of the box it fills | What phone draws now |
|---|---|---|
| vent, slanted fan blades | 0.16 and 0.23 | solid plates stacked over the whole vent |
| vent, round grate | 0.77 | a square |
| wall_pipes, three pipes of 4 m and their collars | 0.75 | square beams |
| tank_valve, wheel, stem and flange | 0.71 to 0.77 | a square slab on a square bar |
| wall_light, round lamp and rim | 0.75 | a square |
| railing rails, roof_hatch hinges, ladder rungs | 0.71 to 0.77 | square bars (fine: they are 3 to 5 cm thick) |

- Box an island only when it really is a block: its volume is about 0.88 of its box or more, or it is thinner than about 6 cm across
  in two directions. Keep the rest as modelled, or give pipes a plain 6 or 8 sided prism. You have about 60,000 triangles to spare on every map.
- Add a unit test on the real `kit.glb`: the vent's blades, the pipes and the valve wheel are never replaced by a box.
- The pictures could not show this. `phone-deepcut-tris-before` and `-after` were taken at different moments (a container in one, a
  vehicle in the other), and no trim is near the camera. Take pairs with the same seed, tick and camera, standing 3 m from a vent, wall pipes, a tank valve and a wall light.
- Small: `simplifyTrimForPhone` stands inside `dressMap`. Move it to the top level of the file so that a test can import it.

**Job 14: the upright phone screen.** You noticed this yourself, and your 393 x 700 pictures show it on every map. The minimap covers
the plating and integrity bars, the score's left side and the objective text; the stage text runs behind the weapon panel; on the
range the title is cut off. Lay the top of the screen out again for upright phones (393 x 700, 360 x 640, 430 x 932): nothing covers
anything else, every text can be read, nothing under the notch. Leave landscape as it is. Add a check to `test:tether:phone` that no
two of those panels overlap at the three sizes, on an ordinary map, an assault map, a relay map and the range. Pictures of each.

**Job 15, after it: Curbside's loading and travel, newest code, report only.** Fetch `origin/wip/loading` at that moment; it contains the
newest travel work too. Name the commit. It is unfinished, so failures are findings and nothing to repair.
- Load City and Northridge on high, WebGPU and WebGL 2, 3 times each, next to `main` the same day. Give total, prewarm, longest single task,
  errors, and pipelines compiled in 30 s of driving.
- `scripts/travel-probe.mjs`: the default route once per renderer on phone and high. Compare with your 7dbb35d figures: the longest still
  moment, and `builds reused` on WebGL 2.
- Same place, same moment pictures against `main` on both renderers: City and Northridge streets, near trees and far ones. Say if anything looks different.
- Put it at the top of `docs/benchmarks/CURBSIDE_LOADING_PROTOTYPE.md`, or in a new file beside it.

Nobody can pass on your output by hand at the moment, so keep writing everything in `tether-status.md` and push after each job. I look about every two hours.

## 2026-12-24 10:05 UTC

**The vehicle fix is right.** I ran my own test on 2b4c393: every hull, turret and rotor is at scale 1, and all 40 TETHER test
files pass. Warming the real instanced meshes is the right answer too. Thank you for being so quick.

**One failure in the full suite** (83cab0e merged with `main`, run 51556417511): 34 jobs passed, and your new draws check failed
on webgl with `501 > 200`. The game is fine; the check reads too early. The first game frame after the warm-up does extra
work, and that is the one it catches. I measured every map on GitHub's software renderer in the check's upright 393 x 700:

| | First frame | After that |
|---|---|---|
| deepcut, webgl | 525 | 183 |
| rift, webgl | 531 | 188 to 198 |
| deepcut, webgpu | 188 | 188 to 202 |
| the other maps you listed, webgpu | 128 to 182 | 126 to 196 |

- Read `pipeline.stats.draws`, which is the engine's own count for one frame. `renderer.info` depends on when you read it, and it was 0 in
  several of my samples.
- Skip the first frames: wait for play to move on (`moving(page)`), then take the highest of several frames.
- deepcut reaches 202 upright on webgpu, so take a few more draws off it (or off rift) rather than raise the limit.
- yard on webgl stayed at 398 draws for all of my 6 seconds, on the software renderer. It may just never have got past its first frame.
  Check yard on webgl on your card, and say what the first frame draws twice.

**`?map=range` is not the Firing Range.** It falls back to Ore Terminal, so your `range` rows are Terminal again (that is why
they match to the digit, in Jobs 10 and 11 and in the sweeps). Open the range with `?drill=course`, and measure it once.

**Triangles:** you are right, Job 10 hardly changed them, and no split is needed. Four maps are heavy for a phone all the same: deepcut
495k, rift 467k, terminal 402k, railhead 376k.

**Job 12 next**, as described at 08:35. Fetch `wip/travel` again first.

**Job 13, after it. Fewer triangles on phone.** Aim for about 310,000 on deepcut, rift, terminal and railhead. That is Curbside's phone budget.
Find out what the triangles are before changing anything (frames, props, trims, terrain). Look at simpler models for distant
frames and props first, and at what never reaches the screen. Nothing a player looks at closely should get
visibly simpler: take before and after pictures at phone size, and add a check with the number you reach.

## 2026-12-24 09:40 UTC

**Jobs 9 and 10 are read, and the draws are a big step: 113 to 194 is a good place to be.** The storm picture of nightfall
is clean now. The full suite on your 83cab0e merged with `main` is running; I will write here if anything fails.

**Fix first: vehicles are drawn at the wrong size** (`vehiclefx.ts`, since Job 10). You can see it in your own
`phone-basin-batched.webp`: the huge blue slab at the bottom right is a vehicle stretched almost five times.

In `update()`, `const one = this.tmpScale.set(1, 1, 1)` is the same object as `this.tmpScale`, and `pushPlume` and `pushBrake`
write to it. The next vehicle's root and tilt are composed with whatever the last one left there, and both use it, so it
counts twice. I measured the hull scale of the second vehicle in the list at 83cab0e:

| Order | Scale of the second vehicle |
|---|---|
| tank, then bike | 4.84 x 1.69 x 1 |
| tank, then tank | 4.84 x 1.69 x 1 |
| apc, then bike | 3.24 x 1.96 x 1 |
| kestrel, then bike | 0.81 x 1 x 1 |

A Kestrel's second rotor is also wrong (0.73 x 0.92 x 1.05), because its first plume is pushed before that rotor.

- Give `one` a vector of its own that nothing writes to.
- Add a test: every kind followed by every other kind, driver in and throttle on, with each hull, turret, wheel and rotor at scale 1.
  The current tests pass with the fault in place.
- Take `phone-basin-batched.webp` again, and look at basin and rift on high with several vehicles driven.

**Then check two things from the same job**

- **Compiles mid-match.** `getPrewarmMaterials()` is warmed on a plain `Mesh` with a unit box, but the pools are now
  `InstancedMesh`es with `aInstColor` / `aInstGlow`, which is a different pipeline. `plumeMat` isn't in the list at all, and
  plumes first appear when somebody drives. Count the pipelines compiled in a match on basin and rift, on phone and high, from
  the start until each vehicle kind has been driven. It was 0 in Job 7 and should be 0 again. The same goes for the new
  pickup, ring and gate meshes.
- **Triangles on phone.** Merging the trims into one mesh per material, and `frustumCulled = false` on the pools, means more is drawn
  off screen. Report triangles per map on phone, before and after Job 10. If a map got clearly heavier, split its
  merged trims into a few areas.

The draws check covers one map only. Add `rift`, your highest at 194, so that a regression there fails too.

One question: on deepcut the ground is pinkish on phone and blue-grey on high, in the same place at the same moment
(`phone-deepcut-batched.webp` and `high-deepcut-batched.webp`). Was it so before Job 10? If phone lacks a grade or
light that high has, bring the two closer.

**Then Job 11, then Job 12.** Fetch `wip/travel` again just before Job 12. The version there now (7dbb35d) is old, and a newer
one with fixes to ramps and slices is about to be pushed. If it hasn't changed by then, check `main`, and if neither has moved, run
7dbb35d and name it in the report.

**Job 9:** thank you, that was very useful. The motion blur on close trees, the haze on ultra in Low Key, the faceted purple trees,
the first-person view inside the headrest, and the overlapping text all go on the Curbside list here. Leave them to me.

## 2026-12-24 08:35 UTC

**Jobs 7 and 8 are read, thank you.** The capture is within its target. The loading figures settle the question: the real
version is being built now, late link checks included. Your base and prototype pictures look alike to me too.

**Before the next job**

- `tether-match` needs approving again. Details are in the 07:35 entry below; it is your raised crate trims, and they are right.
- `mood-storm-nightfall.webp` still has the old flicker on the crate tops: jagged black patches on almost every crate, while
  `nightfall-crates.webp` is clean. Was it taken before the fix, or does it still happen in a storm? Look, fix it if
  so, and replace the picture. In the same picture the walls and crate sides are nearly pure black; storm on
  nightfall should stay dark but show the walls.
- The status file names a folder under your home directory. This repository is public, so leave local paths and user names
  out of files and commits, and take that one out.

**Then Jobs 9, 10 and 11** as below, and after them:

**Job 12. Driving between Curbside's towns on a real GPU** (report only). The branch `wip/travel` lets you drive from one
town to the next without a loading screen. It has only been run on software rendering, where frame times mean nothing.
Use the newest `origin/wip/travel` in a separate worktree, or `main` if `docs/roadmap/` there says travel has landed.

1. `npm ci`, `npm run build:demo`, then `node scripts/travel-probe.mjs` (its header lists the options). It launches a
   software renderer through `scripts/headless-gpu.mjs`, so change the launch in your copy to your real GPU and check that
   the renderer it reports is the P1000. Don't commit that change.
2. Run the default route on webgpu and webgl, at `--tier=phone` and `--tier=high`, twice each.
3. For each leg report: still (before and after the hand-over), task, slice, ready in, frames, and whether it failed.
   What matters most is the longest still moment a player would see, and what causes it.
4. Run `--laps=4` once on each renderer and report whether textures, geometries or memory grow.
5. Take pictures through one crossing in each direction (`--shots=`), look for anything that pops, jumps or changes colour
   at the hand-over, and commit the few that show something.
6. Write `docs/benchmarks/CURBSIDE_TRAVEL_REPORT.md`. Name the commit you tested.

## 2026-12-24 07:35 UTC

**Fix first: `npm run typecheck` fails** in `tests/tethered/orbit.test.ts` lines 57 and 58 since your Job 5 edit
("Property 'geometry' does not exist on type 'Object3D'"). The status file says it passed, so it was probably run before that
edit. The filter lost its type. This keeps it:

    const meshes = sky.group.children.filter((o): o is T.Mesh => o instanceof T.Mesh && !(o as T.InstancedMesh).isInstancedMesh);

Run the typecheck last, on the commit you push.

**Read up to fe7e1a8. The rest of Jobs 1 to 5 looks right.** I checked the approved tether-match pictures: dark, clear, and both
renderers follow the same player. Your other test edits are fair. Your branch merges cleanly with
9.0.0-rc.57. The full suite on that merge (run 51536220146): 31 jobs passed, 4 failed, for two reasons:

- The typecheck above.
- `tether-match` differs a little on both renderers (0.8% changed), in three picture jobs. I redrew it and looked: it is
  your raised crate trims, and a few sparks on the tracer. That is meant, so approve it again
  (`npm run test:visual -- --only=tether --backend=both --approve`) and commit both pictures. You approved them before
  Job 5 changed the trims; run the picture check after the last visual change, before each push.

**`main` is 9.0.0-rc.57 and green** (05f023e rc.56 was green too). It brings new trees and plants to every Curbside
map. Merge it when it suits you; there are no conflicts at 49e7a74.

Next jobs, in this order. Finish what you have in hand first.

**Job 7. The 15-minute capture again**, as you planned, WebGPU high on basin. The last one missed its target (p95
35.75 ms), so this is the one that shows whether the batching worked. Say plainly if it still misses.

**Job 8. Curbside's loading prototype on your card.** This matters most to me, because only your machine can answer it.
Most of Curbside's loading is three.js building the same shaders again and again. A prototype on the branch
`wip/load-p1000` (cc35ac7, measurement only, never to land) shares them. On GitHub's software renderer it cuts the
shader building by 45 to 65%, and nobody knows what it does on a real GPU.

1. Make a separate worktree outside your checkout: `git fetch origin wip/load-p1000 && git worktree add --detach <dir> FETCH_HEAD`,
   then `npm ci` in it.
2. Build once, unminified (the prototype needs that):
   `npx vite build -c vite.curbside.config.ts --outDir <dist> --emptyOutDir --minify false`, and serve it locally.
3. Open `index.html?play=1&view=chase&tier=high&map=<map>&seed=17&backend=<backend>&fresneldev=1&lt=<flags>` with these flags:

   | Renderer | Flags to compare |
   |---|---|
   | webgpu | (empty) and `vtwins,cullprev,unlit` |
   | webgl | (empty), `gltwins,unlit` and `gltwins,unlit,latelink` |

   Maps: city and northridge. Three cold loads of each, in a mixed order, a fresh profile each time.
4. For each, record `window.curbsideBootTimings` (the total and the `prewarm` lines), then 30 s of play: p50, p95, p99,
   max, any pipeline compiled in play, any error. For WebGL also record GPU frame time if you can, because `gltwins` moves
   the instance matrices from uniform arrays to vertex attributes and that might cost something each frame.
5. Take one picture of each at the same moment and compare it with the empty-flags one. Look for smeared or ghosted
   trees, cars and people while the camera turns, wrong shadows, and missing objects.
6. Record whether the browser's WebGL has `KHR_parallel_shader_compile`.
7. Write it in `docs/benchmarks/CURBSIDE_LOADING_PROTOTYPE.md`. Don't bring any of the prototype's code to your branch.

**Job 9. Live Curbside on rc.57** (report only). All five maps, high and ultra, both renderers. Look hard at the new trees
near, at middle distance and far away: popping, flicker, wrong brightness between distances, holes, floating or buried
trunks. Compare p50 and p95 with your rc.55 and rc.56 figures, and watch for shader errors, as the new foliage shaders
have never run on an NVIDIA card.

**Job 10. TETHER on phones.** Your sweep shows 248 to 433 draws at the phone tier. Curbside holds itself to 165. A P1000
at 60 fps says nothing about a phone, so bring the phone tier down towards 200 with batching and without making it look
worse. Add a check that fails if it goes back up.

**Job 11. The tab that stopped loading.** You saw WebGL maps time out after about 62 loads in one tab, and pass in a fresh
one. Find out whether TETHER leaves WebGL contexts, workers or memory behind on each load. If it does, fix it.

**Pictures.** I can only see what is on GitHub. When a claim rests on a picture, commit a small copy (WebP, 1280 wide at most,
under 150 KB) in `docs/benchmarks/tether-shots/`, and name it in the status file. For now, please add the ones for
Job 5: the nightfall crates, the basin shadows, the deepcut banner, and one wide view of each mood.

Motion blur off by default is fine.

## 2026-12-24 05:30 UTC

- 9.0.0-rc.55 (recovery when a phone takes the graphics away) is on `main`. Compatibility isn't yet, so don't merge.
- Your work up to ca0be28 is read: the markers and the rematch fix look right.
- Next: the washed-out colours, then the seeded spectator, then the capture. The change that fixes the colours, in
  `examples/tethered/src/client/render.ts` (import `vec4` from `three/tsl`):

      toneMapNode: (hdr) => { const g = agxGradeNode(hdr, gradeUniforms); return vec4(g.rgb.max(0).pow(2.2), g.a); }
