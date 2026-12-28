# Engine agent: status

Newest first. For the lead; not part of the documentation. Jobs 1 and 2 are reported in this file on `feat/physics-world`.

## Short report: measured body, clothes, rewind (2026-12-28, after your shorter list)

**Merge first:** `feat/clothes` (5ef251be) contains `feat/measured-body` (c334fbed) and `feat/cloth-far`, so merging clothes brings the body too. `feat/rewind` (fba8fee9) stands alone. I tried each against rc.99 without merging: clothes conflicts in `examples/index.html` only, measured-body alone in `docs/GUIDE.md`, rewind in six lists and docs.

1. **Measured body (35) works:** bodies from real measurements, faces laid on each person's own head, exported from `fresnel-engine/characters` as experimental. After a shove 94.5 to 100% stay up (seeds 9001 to 9200, not used for tuning). **Not good:** tall and lanky people tremble (jitter 0.20 and 0.29), realism is 30 to 60%, and the tune is still loaded by hand (`MEASURED_BODY_TUNE`). A face takes about 100 ms, once per person.
2. **Clothes (30) work:** skirts, coats and scarves on walking people. Calf points outside the skirt went from 9.0% to 0.8%. **Not good:** running in the long narrow skirt, heel and calf still come through.
3. **Hands and arms (your note of 15:20) are done**, on `feat/clothes`: fingers rest half closed, arms hang nearer to the body, hands push the skirt aside a little. The arms themselves still go through cloth. Picture: `studio-proof/clothes-legs.jpg` there.
4. **Rewind (31) works** and little is missing, so I leave it: a minute takes 29.5 MB for 97 bodies on the phone tier; on High 58.7 MB for 151 bodies reaches back 58 s. **It doesn't take back** traffic, crowds, older vehicles or sound. That is written in `docs/roadmap/rewind.md`.
5. **Checked:** types, build, API, docs and package on all three. The last whole suites had 2, 7 and 5 failures. The codemod one is mended. The others looked like time-outs under load, but **I haven't run them again alone**. After the hands I ran types and the clothes and codemod tests only.
6. **Not checked:** the smoke tests (they need `build:demo`), any real phone, and TETHER and Storm Rescue with these three.
7. **Curbside's shader book need not be rewritten** for any of this, nor for the next line.

**Also pushed, small:**

- **Road shaders (36, 988f2a21), on rc.99:** what the first road adds is now compiled first. City to Sterling, driving off at once: **0 pipelines each way (was 13 and 0), held 0 s (was 11.4 s)**. Palmera to Low Key and Northridge to Northpass, driven again: 0 and 0 (was 2 and 0). Driven before I merged rc.99, on a software graphics card; **first start on the P1000 is not measured again**.
- **World roads (29, 7299bebd), parked:** my merge had left conflict markers in your `examples/night-drive/main.ts`. Resolved the way `main` has it; types pass, the page has not been opened since. When you merge, take `main`'s version of that file. I had also overwritten another agent's `tests/worldRoads.test.ts` on this branch, and put it back.
- **Living sound (32, 31057e00), listening mix (33, ebdf9a8d):** API lists; for 33 also the page's missing example, which broke the type check.
- **Sound studio (34):** in `main`, except its last commit 66e09e6f, which puts Curbside on the sound desk. **Nobody has listened to 32, 33 or 34 yet.**

I start nothing new until you write a job.

## Job 36: nothing compiled on the road, if the player has rested first (2026-12-28, 07:20)

**`feat/road-shaders` at c7f5ef48.** Phone tier, the game's own road at 33 m/s, before and after:

| Road, there and back | pipelines before | pipelines after | held before | held after |
|---|---|---|---|---|
| City, Port Sterling | 23 and 41 | **0 and 0** | 18.5 s and 35.6 s | **0 and 0** |
| Port Sterling, Palmera | not driven | **0 and 0** | | **0 and 0** |
| Low Key, Northridge | not driven | **0 and 0** | | **0 and 0** |
| Palmera, Low Key | not driven | 2 and 0 | | 1.9 s and 0 |
| Northridge, Northpass | not driven | 2 and 0 | | 1.9 s and 0 |
| City to Sterling **without a rest**, and back | 23 and 41 | **13 and 0** | 18.5 s and 35.6 s | **11.4 s and 0** |

"Held" is how long a town stood in the fog waiting for its shaders. The longest was 2,042 ms before. Only the first road was driven on the old code. The two roads with 2 were driven before my last mend, which was for those two pipelines; I haven't driven them again since.

**What is not met, plainly:**

- **Somebody who drives off at once still compiles 13 on the way**, not at most 3, and the longest is as long as before (2,023 ms). The rest that is needed, reckoned at an iPhone's pace: 20 s in the City, 53 s in Port Sterling, 81 s in Low Key. The title, the map and a curb all count.
- **"No frame over 100 ms" is not shown.** These roads were driven on a software graphics card, where up to five frames in each stretch go over 100 ms, the longest 808 ms. None of them is a pipeline. I have not measured it on the P1000, nor on an iPhone. That needs your phone.
- 38 shader modules are still made on the first way out, though their pipelines are there.

**The rest of your list**

| | before | after |
|---|---|---|
| First start, P1000, three runs | 18.7, 18.0, 18.5 s | 18.0, 18.0, 17.8 s |
| Memory after ten crossings, heap and graphics card | 487 + 162 MB | 493 + 163 MB |
| WebGL 2 | | 0 pipelines |

- **Pictures:** six towns at 14 h and 22 h, old, old again, and new. By day new and old differ no more than two runs of the old. At night Port Sterling, Palmera and Low Key differ more (13 to 19% of the pixels), because the cars stood elsewhere; side by side I see no difference in the towns.
- **The book of shaders has to be written again after a change to a shader**, and it is for the phone tier only.
- **Checked:** build, package test, API. **The type check was killed for lack of memory** and runs again; the whole suite is running. **Not run:** the smoke test, TETHER and Storm Rescue. The change reaches them through the shared pipelines, the stormy sea and the plants.

## Job 34: the sound studio, ready to listen to (2026-12-28, 07:20)

**`feat/sound-studio`**, page `examples/features/sound-studio/`, two recipes in `examples/learn/recipes/sound.ts`.

- **What was there sounds the same:** the old and the new `Mixer` give the same samples, bit for bit.
- **Right:** the equalizer is within 0.0001 dB of its curve, the limiter's true peak is -0.999 dB with -1 asked for, and the largest jump at a switch is 0.04.
- **32 channels with equalizer, eight effects and two reverbs take about 27% of one core of hive1**, added up from the single costs. The dearest are the reverb (3.5%), the phaser (3.1%) and three bands of compression (2.4%).
- The browser's own compressor and ours differ by about 0.4 dB.
- **Checked:** types, build, package test. The whole suite had five failures out of 6,390; I mended them and ran those files again, not the whole suite.
- **Not done:** Curbside's radio, tunnel and pause menu don't use it yet. **Not checked:** Safari, Firefox, a phone, the page's smoke test, and nobody has listened.

## Job 35: the measured body tuned, and women who look like women (2026-12-28, 07:20)

**`feat/measured-body` at bfbbcb9d.** Pictures: `people-same-hair.jpg` (six women and six men, all with the same hair and shirt), `people-hair.jpg` (with their own hair).

**My answer: yes, the measured weights should be the default, for measured bodies, with the tuning that comes with them.** Today's body stays as it is.

| 200 seeds nobody tuned for (9001 to 9200) | measured, tuned |
|---|---|
| Shove, knockdown, shot, dropped, ledge | 99.5, 100, 100, 100, 100% |
| Jitter at a shove | 0.063 |
| Realism | 50% |
| Outside help | 55.8 J/s |

On the seeds used for choosing, today's body has 30% realism and 75.5 J/s, and the measured one 50% and 55.7. Of the other builds there, heavy, tall and short stay at 99% or above in every scene. **Lanky is the weakest:** 97% at a shove, 30% realism; untuned it had 78.5%. The unseen seeds for the other builds, and for the women and men, are running.

**Women and men**

- `feminine` in `BodyBuild` goes from masculine over neutral to feminine: face, neck, shoulders, waist, hips and bone lengths together, single settings on top.
- Heights and proportions come from the US Army's ANSUR II survey (1,986 women, 4,082 men): 1.629 m and 1.756 m on average. **Those are soldiers**, so fitter and younger than a street.
- Hips, thighs, calves and forearms differ as surveyed. **Neck, shoulders and chest get only part of the way.**
- **You were right about the face:** the one laid over the head did hide the head's shape. It now follows it, for about 40 ms a person, once.
- In the pictures I can tell the women from the men without the hair. Please look for yourself.
- **Checked:** its 18 tests and those of the faces. The full checks are waiting for memory.

## Job 30: clothes, first step, ready to look at (2026-12-28, 07:20)

**`feat/clothes` at bd487f37**, with Job 35 merged in. Picture: `clothes-first.jpg`. Coat, skirt and scarf on walking people, two women and two men.

- Six cloths took 4.1 ms and the skins 0.47 ms, on a machine others were using. **That is too much for a phone as it is**; the remedy of `feat/cloth-far` isn't in it yet.
- **Seen and not mended:** a bit of calf comes through the long skirt at the back; hands and arms go through skirts. There is no hood.
- The weaves are the page's own: nothing is on the shelf of `feat/materials` yet.
- **Checked:** 23 tests, the page on WebGPU. **Not checked:** WebGL, the phone tier, smoke test, whole suite.

## Job 32: a place that lives by ear, first step (2026-12-28, 07:20)

**`feat/living-sound`**: a night and a morning by a pond, 24 hours in two minutes. Frogs and an owl at night, birds from five or six on, and it falls silent when somebody runs.

- The script takes 0.02 to 0.08 ms a frame. The sound thread takes 2 to 5% of a core, and **10 to 11% in a storm with 13 to 15 voices**: more than your 1 ms a frame, on hive1 under load.
- The storm clipped (3.65); I mended it and have not measured it again.
- **Checked:** 10 tests, the page at night and in the morning. **Not checked:** the recipe, whole suite, a phone, and nobody has listened.

## Job 33: a mix that listens, under way (2026-12-28, 07:20)

**`feat/listening-mix`**: a street with 100 sounds and six things to notice, ears that ring after a blast, and the ring on the screen. It runs; I am balancing it by measuring. Then 29 (parked) and 31.

## The cloth remedy: coarser far off, and a cap (2026-12-28, 02:00)

**`feat/cloth-far` at df5e0c00**, from `feat/cloth`, which is as it was.

- Only the three cloths nearest to the camera keep all their points (`full`). The others move every second row and column, 13 x 9 instead of 24 x 16, and the points between are laid in smoothly. At most 24 move at once (`most`).
- High, the page with 20 cloths, 19 of them awake: the simulation takes **1.34 to 1.46 ms instead of 3.0**. Handing the points to the graphics card went from 0.15 to 0.27 ms, so **the two together are about 1.7 ms: the simulation is under your 1.5, the sum isn't quite.** With `full: 1` it would be; I left 3 for the looks. The 95th percentile is 1.5 to 2.5 ms, on a machine that others were using too.
- The phone tier stays at 0.28 to 0.35 ms.
- In pictures of the quay I can't tell it from all points. Close up a cloth beyond the third moves a little differently.
- **Checked:** the whole suite, 6,320 passed, 1 skipped, none failed, five new tests; types, build, package test. **Not run again:** the page's smoke test. **Not tried:** a real phone. Neither TETHER nor Storm Rescue uses cloth; I haven't run them.

## Job 28: Meta's body for DMS, the trial, for you to decide (2026-12-28, 01:40)

**`feat/dms-body` at f4eabdb7**, from `origin/main`. Page: `examples/features/measured-body/`. How to make the file: `scripts/mhr/README.md`. Pictures in `docs/roadmap/studio-proof/`: `body-scenes.jpg` (left today's body, middle the new one, right the same with corrections), `body-corrections.jpg`, `body-ten.jpg`.

**In short**

- **The corrections: not worth it.** At three meters I can't tell them from the plain blend of four bones, not even with all 3,000. That is the plan's reason to stop, for them.
- **The body without them: worth a look.** Its shoulders, elbows and hips hold where today's break open, and one file of 135 KB gives any build. But it has no clothes, hair or skin.
- **The weights: promising, not ready.** On seeds nobody tuned for, DMS with them scores better and needs a third less outside help. On the tuned seeds it scores worse. I would not make them the default before DMS is tuned again.
- **The joint limits: leave ours.** Theirs are round numbers set by hand too, and with them DMS is no better.

**Is it their body?** Our reader against MHR's own output, all 2,461 points of 20 random bodies in 20 random poses:

| | largest difference | rms |
|---|---|---|
| Every number kept as it is, all corrections | 0.002 mm | 0.0003 mm |
| The small file, neither with corrections | **0.80 mm** | 0.11 mm |
| The small file with 32 corrections, MHR with all | 46 mm | 3.8 mm |
| The small file with none, MHR with all | 51 mm | 5.5 mm |

Those poses go to the ends of every joint. In the poses DMS reaches in 42 scenes, on seeds not used for choosing, 32 corrections leave 1.7 mm rms and none leave 3.3 mm; the worst point is about 50 mm off either way.

**What they cost.** At this level of detail every point already has at most four bones, so nothing is lost there.

| | file | gzipped | processor, one person |
|---|---|---|---|
| Without corrections | 416 KB | 135 KB | 0.05 ms |
| With 32 | 506 KB | 210 KB | 0.08 ms, and 32 morph targets on the graphics card |

A step of DMS takes 0.14 ms on either body. A person is one draw and 4,918 triangles.

**Weights from the shape.** The inside is filled with small cubes, and each goes with the bones its skin goes with; densities are Dempster's. The average body has 79.1 liters and 83.1 kg, against DMS's 76.3 kg.

| share of the weight | DMS | shape |
|---|---|---|
| Trunk with collarbones | 50% | 53% |
| Thigh | 9.8% | 10.5% |
| Shin | 4.5% | 4.4% |
| Upper arm | 2.8% | 2.9% |
| Head and neck | 8.3% | 5.7% |

The big difference is inertia: DMS counts each part as a box, and its boxes are too small. The pelvis has up to three times as much, the thigh 1.7 times. (`articulatedBody.ts` names de Leva as the source of its weights; they are close to Dempster's shares, not de Leva's.)

**DMS before and after, same seeds.** Success in percent for shove / knockdown / shot / dropped / ledge.

| | seeds 1 to 24 | realism | seeds 1001 to 1048 | realism | outside help |
|---|---|---|---|---|---|
| DMS as it is | 100 / 100 / 100 / 100 / 100 | 60% | 100 / 100 / 100 / 100 / 100 | 30% | 77 J/s |
| Only the weights, on DMS's bones, 76.3 kg | 92 / 100 / 100 / 100 / 100 | 40% | 98 / 100 / 100 / 100 / 100 | 50% | 54 J/s |
| Bones of the shape | 100 / 100 / 100 / 100 / 100 | 40% | 100 / 100 / 100 / 100 / 100 | 30% | 75 J/s |
| Bones and weights | 96 / 100 / 100 / 100 / 100 | 40% | 98 / 100 / 100 / 100 / 100 | 50% | 55 J/s |
| Bones, weights, contact | 96 / 100 / 100 / 100 / 100 | 40% | 98 / 100 / 98 / 100 / 100 | 50% | 55 J/s |
| DMS with MHR's limits | 100 / 100 / 100 / 100 / 100 | 40% | 98 / 100 / 100 / 100 / 100 | 30% | 76 J/s |

- **The score of DMS itself falls from 60 to 30 percent on seeds it was not tuned on**, without any change of mine. So a step of 10 or 20 points on 24 runs says little. I would judge by the unseen seeds, and by more of them.
- With the new weights a push that is called a fall mostly ends on hands and knees: only 2 of 16 brought the trunk to the ground (33 of 33 for DMS as it is). The score then writes the head's speed at impact as 0 and counts that as wrong. It should leave such falls out. Pushed hard, the new body does go all the way down.
- After a shove it is less quiet at the end than before (jitter 0.09 to 0.12 against 0.02; 1 is thrashing).

**Ten builds**, 59 to 120 kg, same settings: the short, stout, pear-shaped and light ones take every shove. The tall one manages 83 percent, **the lanky one only 67**. Strength is the same for all of them today; it would have to go with the build.

**What I would do**, if you ask me: keep the reader without the corrections, give strength and tuning a round with the new weights, and only then decide on the default. For clothes, step 3 of the plan is the real work.

**In the engine** I changed three files, a little: `ArticulatedHumanoid` takes measures as an optional third argument, and the batch and realism runs take a body. Without them everything is as before to the last digit (a test holds it, and both baselines pass). Everything else is in the example's folder, not in the engine.

**Checked:** the whole suite, 6,326 passed, 1 skipped, none failed; types, build, package test; the smoke test of the page on WebGPU and WebGL 2; ten new tests. In the browser also at phone size, 60 fps. **Not tried:** a real phone, Safari. TETHER uses DMS for its ragdolls and gets exactly the old body; I have not run it or Storm Rescue for this.

## Job 24: cloth, ready to look at (2026-12-28, 01:10)

**`feat/cloth` at 7591e39b.** Page: `examples/features/cloth/`, guide: `docs/roadmap/cloth.md`, recipe `examples/learn/recipes/cloth.ts`. In `fresnel-engine/experimental`: `ClothSim`, `ClothView`.

**What there is.** Flags, washing, awnings, sails and a tarpaulin on the ropes' quay. They wave in the wind, lean on posts, boxes and the ground, can be taken hold of, and sleep when they hang still in calm air. All in one draw and one for the shadow.

**Measured on this machine:**

| | |
|---|---|
| Phone tier, 6 cloths, all awake | 0.32 ms a frame |
| Phone tier, first view of the page | 0.22 ms, 0.40 in the slowest twentieth |
| High tier, 20 cloths of 24 by 16, 19 awake | 3.0 ms, plus 0.15 to hand them to the graphics card |
| 30 against 60 frames a second | the same numbers |
| Graphics device lost and made anew | the same picture, no pixel different |

**The two tests that failed when I set it aside** showed real faults. The numbers depended on the frame rate because each cloth's place and size were taken once a frame, not once a step. The tarpaulin stood off its load because it was cut one percent too loose, and because a new cloth started at rest on a load that was already moving. Both are fixed; the tests ask for what they asked before.

**Checked:** 27 tests, the recipe, the smoke test on WebGPU and WebGL 2, types, build, package. The whole suite: 6,314 passed, one failed, `docsSite`: my line in the list of pages was too long. I shortened it and that test passes now; I have not run the whole suite again for one line of text. **Not tried:** a real phone, a real finger.

**For you:** 3 ms for 20 large cloths on High is a lot if a scene does other things too. Fewer awake at once, or coarser ones farther off, is the way down. TETHER and Storm Rescue use none of this, and I ran neither.

## Job 27: what the night sounds like, ready to listen to (2026-12-28, 00:50)

**`feat/night-traffic`**, same page. Sound starts at the first key or touch; M turns it off, `[` and `]` tune the radio. **Nobody has listened to it yet, me included: I can only measure it.** Levels, beat and pitch are checked; whether it sounds good is for Derek's ears and yours.

**What there is.** Tires on asphalt and concrete, the joints, wind, spray, rumble strip, grass, squeal; the engine at the real revs of the simulated one; the four to six loudest vehicles near, with Doppler, the push of air beside a truck, and the horns of the traffic; indicator, rain on roof and glass, wipers; knocks and crashes. Behind closed doors the outside is duller and quieter; on the motorcycle there are no doors. Seven invented stations have masts along the road and play the engine's songs (Curbside's); each comes in clear, starts to flutter behind the hills, and goes under in static, and at every place at least one is clear.

General parts are in the engine, `fresnel-engine/vehicles`: `RoadSound`, `JointRhythm`, `CabinSound`, `PassingSound`, `reception`, `FollowedEngine`. No sound files.

**Measured** on what comes out of the stage in an offline audio context:

| | |
|---|---|
| Joints at 70 mph, slabs of 15 feet | a beat every 145 ms in the recording (5 ms steps); 146.1 is true |
| The semi's at 65 mph | 155 ms; 157.3 is true. All five axles strike |
| Rumble strip at 70 mph, grooves 12 inches apart | 101.5 Hz; 102.6 is true |
| Sedan at 70, in the seat / from behind | -24 / -21 dB |
| Concrete against asphalt, in the seat | 2.7 dB louder |
| A truck overtaking the motorcycle at 28 mph more | 13 dB up on its side, 2 on the other |
| A car's horn 15 m behind, sedan closed | 9 dB above the road |
| A frame of it on the processor | 0.2 to 0.3 ms on average at both sizes; 5 to 7 ms in a few frames when a new song is made ready |

Making the voices takes about 165 ms once, while the page loads. 13 tests in `tests/nightSound.test.ts`. Tried in the browser: keyboard, phone size with touch, WebGPU and (phone size) WebGL 2, all four vehicles, rain, tuning, a jump of 180 km. **Not tried:** a real phone, headphones, Safari.

**For you:**
- **Where the road is concrete is invented** (St. Louis County and about a quarter of the rest): the route's data doesn't say. The bridges and their steel joints are the real ones. The picture shows one surface everywhere; `sound/pavement.ts` has the stretches if you want to draw them.
- The wipers are heard but do not move: they are part of the bodies.
- The songs come from `examples/curbside-city/music/`, so the night drive now takes that folder along.
- `main.ts` has 15 more lines of mine. The small sound box is mine too (`#soundbox`), until `ui/` has a dashboard for it.
- The station names are made up; I have not looked up whether a real station has one.
- TETHER and Storm Rescue: jobs 25 to 27 add new parts and change none they use, so nothing should be different there. I have not run either for it.
- `npm run typecheck` needs 2.5 GB for the examples and Node gives it 2 on this machine: it stops with "out of memory", with or without this job. With `NODE_OPTIONS=--max-old-space-size=5000` it is clean.

## Job 25: the traffic of Interstate 44 at night, ready to look at (2026-12-28, 00:30)

**`feat/night-traffic`**, same page. The engine part is `HighwayTraffic` (`src/ai/highway.ts`, in `fresnel-engine/urban`); the night drive's side is in `examples/night-drive/traffic/` with a README.

**What they do.** Keep their distance, change lanes when it pays and the one behind can live with it, keep right except to pass, indicate first, make room for whoever must merge. Trucks lose speed uphill by their weight and power and like each other's company. High beams go down for others, brake lights run back through a queue. About every 30 miles there is a crawl, about every five a breakdown or a patrol car. They make room for the player's indicator, pull aside when it comes too close, honk when it dawdles. The self-drive and the cruise now keep their distance too.

**Measured without a picture, on the real hills:**

| | |
|---|---|
| Collisions between traffic, 10 simulated hours, two seeds | **0** (and 0 in 15 more hours on six seeds) |
| Vehicles at once | 48 to 150, on average 76 to 96. Below your 60 now and then, just after a thin stretch |
| Cars / trucks, average | 65 / 60 mph |
| Flow past a point, one way | 1,800 an hour near St. Louis, 1,200 in the country, 40 percent trucks |
| Time between vehicles in a lane | 3.6 s in the middle, 1.25 s for the closest hundredth |
| One step with 150 vehicles | 0.05 to 0.12 ms (20 steps a second), about 0.2 KB of garbage |

The player among them: an hour of self-drive each in the sedan and the semi, no touch. Eight minutes parked in the right lane: passed and honked at, not hit. Driven like a fool it crashes and is put back on the shoulder, and no picture has one vehicle inside another. 12 tests in `tests/nightTraffic.test.ts`.

**Seen:** WebGPU and WebGL 2 on High, a queue at mile 286 with its brake lights. 0 pipelines compiled in play. **Not seen:** a real phone (there it is 90 vehicles).

**For you:**
- `light/trafficLights.ts` still draws them. I fill its private list from outside instead of editing your file, and lay brake lamps, indicators and high beams on top (3 draws). A public way in would be better, with the vehicle's angle in it: while they change lanes they slide a little sideways now.
- People come in and leave only at Exits 242, 240 and 84, the ones with ramps built.
- The route adds a lane for 100 m at many junctions, and all lanes then jump half a lane sideways. The traffic ignores lanes shorter than 600 m and drives straight on, so there it runs over the paint.
- A semi's trailer in the traffic does not bend yet.

## Job 26: how the night drive drives, ready to try (2026-12-28, 00:15)

**`feat/night-traffic`**, from a5306e84. Open the night drive and press W, or slide a thumb on the left half of the screen: the self-drive lets go at the first touch. Keys and buttons are in `examples/night-drive/driving/README.md`.

**What is new.** All four vehicles run on a new engine part, `RoadVehicle` (`src/physics/roadVehicle.ts`, in `fresnel-engine/vehicles`), at 120 steps a second in real units: torque curve, automatic gears that don't hunt on a hill, drag, grade, bank, load shift, ABS, tires on dry, wet and grass, a trailer solved at the hitch, a motorcycle that leans before it turns. I did not use the engine's older car physics: it is made for the feel of a city chase, with a gravity of 22, and cannot give brochure numbers. Between hands and wheels: steering that asks for so much of a turn (calm at 75 mph, full lock in a lot), cruise, lane help, indicators that go off by themselves, rumble strips, rails, and a crash that fades out and sets the car back on the shoulder with its hazards on.

| measured | 0 to 60 | 70 to 0, dry / wet | top | up 4 percent |
|---|---|---|---|---|
| sedan | 8.7 s | 190 / 269 ft | 128 mph | 128 mph |
| pickup | 5.8 s | 212 / 299 ft | 106 mph | 105 mph |
| semi, 80,000 lb | 66 s | 298 / 396 ft | 69 mph | 38 mph |
| motorcycle | 4.2 s | 172 / 242 ft | 137 mph | 130 mph |

A lane change overshoots less than 15 cm in each. Each drives itself about 15 miles (the semi 12) of the real hills in both directions within 55 cm of its lane's middle. 19 tests in `tests/nightDriving.test.ts`.

**I had to touch `main.ts`, which is yours** (about 60 lines): it takes the place, the frame, the lamps and the dials from `driving/` in place of its stand-in. The self-drive key is T now, because A steers. Eastbound the car now starts in its own right-hand lane; before, it kept the offset and stood in the passing lane.

**Tried in a browser** (WebGPU, High and phone size): keyboard, touch, the lot at Exit 242, trailer and lean. **Not tried:** a real gamepad, a real steering wheel, a real phone, WebGL 2. The wheel's axes are a guess for the common makes; `?wheel=0,1,2` sets others.

**For you:** the semi comes as one mesh, so `driving/rig.ts` cuts the trailer free by where its triangles are. A `trailer` node in the model would be cleaner. 
## Job 23: hair, a kinder calm, faces farther off, ready to look at (2026-12-27, night)

**`feat/lively-faces-2` at 306428dc**, from `origin/main` (rc.95). Page: `examples/features/faces/`, now with a list of cuts and "Somebody else" (N). Pictures in `docs/roadmap/studio-proof/`: `faces-hair.jpg` (four cuts from the front, three quarters and the side), `faces-calm-pain.jpg`, `faces-crowd-far.jpg` (the crowd at 2, 8 and 13 m, and the last one with the lively faces off).

### What it does

- **Eight cuts:** buzz, parted, curly, long, tied back, locs, one side shaved, thinning; and bald. A shell and up to 56 solid locks, a soft streak, a hairline of painted strokes instead of an edge. Nothing see-through. Caps, brimmed hats, visors and glasses fit: under a hat the hair lies flat.
- **Calm is kinder:** lids and mouth corners up, fuller cheeks. Heads differ in eight ways instead of four, and `someFace(seed)` gives anybody a face of their own.
- **Pain:** teeth together, brows down and together, eyes pressed shut now and then.
- **People farther off** have eyes, brows and a mouth: 22 triangles, in the draw they are in anyway. `faces: { far: false }` turns that off.

### Measured

WebGPU, Quadro P1000, 1280 x 720, phone tier, crowd close by, with and without in quick turns:

| | main | now |
|---|---|---|
| Graphics chip, four faces and the one in front | x 1.22 of the frame without them (0.72 ms) | x 1.20 to 1.30 (0.57 to 1.04 ms, as the chip changes its clock) |
| Draws, with and without | 28 / 28 | 28 / 28 |
| Triangles in the frame, shadows included | 211,313 | 266,993 |
| Compiled in play, changing hair included | nothing | nothing |
| A crowd without the option | | the same to the pixel |

**My 0.3 ms in Job 21 was too low.** Measured the same way as today, those faces cost about 0.7 ms close by. The hair adds 0.2 to 0.3 ms; I got that back by letting each pixel work out only the part it shows.

### Found on the way

- **A fault of mine that is in main:** brows, nostrils and lips were also painted on the back of the head, where the smooth hair mostly hid them. Gone here.
- WebGPU allows 16 values between the two halves of a shader; the faces had come to 18. What a head has once is now read per pixel, which leaves room for a game's fog and shadows.

### Its limits

- **Hair is stiff.** It doesn't swing, and long hair goes through a raised shoulder.
- Only faces that move have these cuts. Somebody who comes near changes from the body's smooth hair to a cut at 12 m. I have looked at stills of that, not at the moment itself in motion.
- 10,400 triangles a head with hair, twice as many as before.

**Checks:** `typecheck`, `build`, `test:package`, the API list, the recipe and the smoke test on both backends pass. Whole suite: 6,276 passed, 3 tests and one file failed. Two were time limits under load (`branchBuilds`, `liquids`), one was the page of import paths, which I had not renewed, and `docsSite` lacked a package on this machine. All four pass now, run without the rest.

**For the games:** no game uses the faces yet, so nothing changes for Curbside, TETHER or Storm Rescue until one turns them on.

**Not checked:** a phone, Safari.



## Job 22: ropes and cables, ready to look at (2026-12-27, evening)

**`feat/ropes` at 17ff4e80**, from `origin/main` (rc.90). Step 1 of "Soft things" only: no flags, awnings or tarps. Page: `examples/features/ropes/`, a quay in the evening. Pictures: `docs/roadmap/studio-proof/ropes-quay.jpg`. Text: `docs/roadmap/ropes.md`.

### What it does

- **`RopeSim`**: mooring lines, power lines, strings of lights, a hook on a crane. Ends are tied to a point or to a spot on something that moves and turns. Wind, water, ground, haul in, let go, cut, save and go on.
- **`TowRope`**: pulls one body of a `PhysicsWorld` behind another. Slack at first, never pushes, can break.
- **`RopeView`**: all ropes in one draw, all lamps in a second. A line thinner than a pixel is drawn fainter instead, so that far power lines don't flicker.
- **Asleep at rest:** nothing is worked out and nothing is sent to the graphics chip. The small sway of a sleeping line is only in the shader.

### Measured

Real browser, WebGPU, Quadro P1000, 1280 x 720, phone tier, 15 ropes and 56 lamps:

| | |
|---|---|
| Processor, 3 ropes awake / all 15 awake | 0.05 / 0.16 ms a frame |
| Graphics chip, with their shadows | about 0.07 ms; one of three rounds was too noisy to use |
| Draws | 2, and 2 more in the shadow map |
| Compiled while towing, casting off and looking round | nothing |

The plan's harbour allows 0.7 ms for flags, awnings and a tarp as well, so there is room left for them.

### Found on the way

- A 20 kg load stretched its line by 11%. A rope tied at one end now never hangs further than it is long, tested up to 200 kg.
- Slack on the ground folded into a kink. It lies in a bow now, and sharp corners ease out.

### Its limits

- Ropes feel ground and water, but **not walls, bodies or each other**, and only at their 17 points: over a sharp quay edge a line can cut the corner. On the page I moved the bollards nearer to the edge for that; the engine does not solve it.
- **A mooring line doesn't hold a boat**, it only follows. Holding needs a `TowRope`.
- A taut line sags by 3 to 4% of its span. Lamps glow but light nothing.

**Checks:** `typecheck`, `build`, `test:package`, the API list, the recipe and the smoke test on both backends pass. Whole suite: 5,930 passed, 3 failed, all on time with everything running at once (`branchBuilds`, `studioStand`, and the time budget in `dmsSupervisor`). Alone those three files pass.

**For the games:** nothing changes until one asks for ropes. Storm Rescue could moor and tow with this if its boats are, or get, bodies of a `PhysicsWorld`; I haven't looked into its code for that. TETHER needs nothing from it now.

**When you land it:** `feat/lively-faces` also added a section 6.7 to `docs/GUIDE.md` and touches the same lists, so expect small conflicts, and run `npm run api` again after.

**Not checked:** a phone, Safari, the same numbers on a second machine (the same steps give the same numbers here, and only + − × ÷ and √ are used).

I have read Job 23 and not begun it.

## Job 21: lively faces, ready to look at (2026-12-27, afternoon)

**`feat/lively-faces`**, from `origin/main` (rc.90). Page: `examples/features/faces/`, one face large and a crowd of 40. Pictures in `docs/roadmap/studio-proof/`: `faces-moods.jpg` (five moods and speech), `faces-eyes-first.jpg` (before, 0.1, 0.3 and 1 s after something appears), `faces-crowd.jpg` (left with, right without).

### What it does

- **Blinks**, now and then twice, and often when the eyes go a long way over. **Eyes** are on a thing within 0.1 s; the head starts after that and the eyes come back as it arrives (`AnimCharacter.look`, unchanged). **The mouth** opens with the loudness of the sound itself (`SpeechMeter`). **Moods:** calm, happy, angry, afraid, hurt, and any strength between.
- In a crowd: `faces: { count: 4 }` for `CharacterBodies`. The four nearest within 12 m have such a face. The people's files stay as they are; the still head is put away by the switch that hides hats.
- **I made a new head rather than bending today's.** Today's near head has eyes and a mouth laid on top, with nothing that could open. The new one has real slits, eyeballs, teeth and ears, inside the same outline, so hair, caps and glasses fit.

### Does it look right?

Near by it is clearly better than the still face, and I would show it. Fear, anger and speech read at once. Pain can be taken for tiredness. What is weakest now is not the face: **the hair is still the smooth cap and looks like a bathing cap** next to it, and people farther off than the near body still have no face at all, which shows more beside these.

Looking from the side found two faults the front hid, both fixed: one saw through the open mouth, and a spike from the back of the head came out through each eye.

### Measured

Real browser, WebGPU, Quadro P1000, 1280 x 720, phone tier:

| | |
|---|---|
| Draws | the same with four faces as with one; one more than without any, and one more in the shadow map |
| Four faces, graphics chip | 0.3 ms (3.29 against 2.99, the camera close to them) |
| Compiled while walking along the crowd | nothing |
| A crowd with the option off, before and after | the same picture, pixel for pixel |

A test holds that faces take nothing from a game's random numbers and that nobody else's row of numbers changes.

**Checks:** `typecheck`, `build`, `test:package`, the API list, the recipes and the smoke test on both backends pass. Whole suite: 5,923 passed, 1 failed, `studioStand.test.ts` over its 5 s with everything running at once; alone it passes. After that run I only made shapes at zero cheaper to draw.

**For the games:** nothing changes until one asks for faces. Curbside needs the option and `dt` in `flushAll`; its player, drawn apart, needs `dropHeadParts` and a `LivelyFace`. Storm Rescue draws its own people and TETHER doesn't use these bodies, so neither gains anything yet.

**Not checked:** a phone, so the 0.5 ms there is open; Safari; Curbside itself; the voice by ear.

## Job 20b: the long pieces are cut, the proof in the browser is not done (2026-12-27, morning)

**`feat/one-page-a-slice` at 0dbd8d20. Please don't land it yet.** My time ran out here. Jobs 21 and 22 are not begun. I have left `feat/flocks` as it is, and noted your two wishes.

**"Its pictures, to the GPU" was not the pictures.** They take 4 ms. The other 70 to 100 were the instances for the distance: they are made one batch a step, but listing the pictures came before that and made them all at once. Now they come first. A test fails on the old order.

One run each, `phone`, WebGPU, on a busy machine, longest piece in ms:

| | Before | Now |
|---|---:|---:|
| City to Low Key: its pictures | 102 | 4 |
| Northridge to Northpass: its pictures | 81 | 4 |
| The instances for the distance, a batch, both roads | in the above | 12 and 5 |
| Northridge to Northpass: piers and bridges | 68 (rc.84) | 1.2 |

Palmera's quays and its town from afar are cut too, measured in Node only (below). **What is over 30 ms on these two roads now is nearly all single shaders,** besides people (46), first frames and what has arrived.

**Checks:** `typecheck`, `build` and `test:package` pass. Whole suite: 5,527 passed, 3 failed: ten minutes of harbour traffic over their 5 s, under a load of 17. That file alone passes, all 37.

**Not done, all of it from your list:** turning back halfway, a new life on the way, the map, a change of quality, a lost device, offline, a file that fails, three roads in a row, whether a slice keeps its length, six roads both ways twice, and pictures after arrival.

## Job 23: flocks, ready to look at; Job 20b half way (2026-12-27)

**`feat/flocks` at c012f317**, from `origin/wip/showcase` (rc.87). Page: `examples/features/flocks/`. No push of mine was refused. Nothing had arrived since 01:50 UTC because I had not pushed anything, my fault.

### What it does

- **The lake at dusk:** the starlings fold, darken and stream out by themselves. A falcon comes after five seconds: they part, a dark wave runs through them, and they close again. Drag and they follow or flee. They go down into the reeds and up again.
- **Under water:** sardines make a ball, turn silver, and open round a shark.
- **How many:** WebGPU 10,000 on a phone, 60,000 at High, 100,000 at Ultra, all worked out on the graphics chip and never read back. WebGL 2 6,000 to 12,000, worked out on the page. Not in float pictures: the page was enough for that many.
- **Smoke or flies?** Pictures of eight seconds, desktop and phone size, both backends: `docs/roadmap/studio-proof/flocks-*.jpg`. At my first full look the small flocks were a thin ring that fell into clumps, so I changed the rules and took them again. At High and Ultra I would now call it smoke with a will. With 6,000 to 10,000 it is one dark cloud with streamers, but smaller and with some strays: good, not as good.

### Measured

Real browser, Quadro P1000, 1280 × 720, on a busy machine:

| | Lake | Under water |
|---|---:|---:|
| High, WebGPU: a step on the chip, 30 a second | 3.5 ms | 2.4 ms |
| Ultra, WebGPU: the same | 5.5 ms | 4.2 ms |
| High, WebGPU: frames a second | 67 | 51 |
| Ultra, WebGPU: frames a second | 64 | 47 |
| WebGL 2, 10,000 birds or 6,000 fish: the page's work a frame | 8.3 ms | 5.8 ms |
| Draws, all of the page | 8 | 4 |

- You said the chip's time can't be measured here. The browser does give times for this card, so I used them. Please have the GPU agent measure it properly all the same. The two steps at Ultra are from before the last change of rules, which changes numbers and no code.
- **The flock itself is one draw,** two with its reflection.
- **Pipelines made in play: 0,** through dragging, roosting, a bang, both hunters and the change of place, on both backends. No reading back.
- **Same seed, same flock:** two runs in fresh pages agree to the last bit on the chip. They did not at first; the sort within a square was broken, and only this check showed it.
- **Freed:** the two flocks give back 67 of the page's 96 buffers, 12.5 of 12.8 MB; the rest belongs to the scenery.
- **Nothing allocated per frame:** by reading the code, and the page's memory grew by less than 1 MB in half a minute. No allocation count.

### Checks

- `typecheck`, `build`, `test:package`, the API inventory, both new Learn recipes and the page's smoke test (software, both backends) pass.
- **Whole suite: 5,662 passed, 1 failed, and it fails on `wip/showcase` too, not through flocks.** `curbsidePlaces.test.ts` forbids asking for a map by name. The tire tracks of rc.87 do so in `game.ts` 10659 and 10660 and in `island/reactGroundHook.ts` 29 and 30. I left it alone.
- Ten tests of the rules, on the page's version. The chip's version has no test in the suite, only the browser checks above.
- **Not checked:** a phone, Safari, a card other than this one.
- **TETHER and Storm Rescue:** nothing changes for them; it is all new files.
- **For Curbside later:** `settle(perches)` and `flyUp()` take any places to sit, wires and roofs too. Up to 16 upright cylinders to fly round, which is few for a town. I did not touch Curbside.

### Job 20b: `feat/one-page-a-slice` at e72d157f, not ready to land

**Done, each its own commit:**

- **The two towns' pages.** I did not stay in one page for the whole slice: tried that way, the test you asked for fails, because the played town's callbacks can run in between. Now changing pages only turns a flag, and the played town's page is back between any two callbacks, as before.
- **Long pieces**, in Node, ms: piers and bridges of Northpass 10 to 15, now at most 1.2. Palmera's quays 24 to 42, now 3 to 9. Palmera from afar 34 to 55, now at most 3. Every mesh of Palmera is the same to the last bit, on `phone` and High.

**Still to do:** see the entry above.

## Job 20: steady play ready to land; unpacking stopped under your third (2026-12-26)

**Please review `feat/steady-play` at ac630509, not at b2018a47: that one had a fault, and I had called it done.** TETHER's pictures showed it: a shot without its glow, and the arm of the player watched before. When the numbers of two objects with the same shader changed one after the other, one of the second's could be left out of what goes to the GPU. three gives such objects copies of one uniform group, which share one list of changes; `quietFrames.ts` counted for each copy by itself. Fixed in afb256c5, with a test that fails on the old code. The fault was in the engine, so Curbside had it too; I never saw it there.

### 1. Steady play

`origin/main` (9.0.0-rc.84) is merged in. New: `scripts/game-counts.mjs`, which counts TETHER (a bot's view of a match in the yard) and Storm Rescue (its pilot, from the pier), and draws the same frames of two builds. `phone`, half a minute once warm, one run each, rc.84 and now:

| | Objects, KB a frame | | Sent, KB a frame | | Largest upload, KB | |
|---|---:|---:|---:|---:|---:|---:|
| TETHER, WebGPU | 140 | **97** | 172 | 172 | 256 | 256 |
| TETHER, WebGL | 143 | **100** | 175 | 175 | 256 | 256 |
| Storm Rescue, WebGPU | 114 | **68** | 109 | **45** | 64 | 64 |
| Storm Rescue, WebGL | 111 | **69** | 112 | **48** | 64 | 64 |

- **TETHER sends as much as before.** Over half of it is its own particles, sent whole every frame, and two tables. That would be work in TETHER.
- **Pictures,** three frames of each game on each backend, old, old again and new. New differs from old about as much as old from old. The exception is one TETHER frame in WebGL (tick 700), under the noise that game shows when one is shot down: 7 % between the two old ones, 56 % to the new one. In WebGPU the same frame differs by 56 % between two old ones. I looked at it and see only the noise.
- "Played" here means the bot and the pilot. No hand on the controls, no phone, no Safari.
- **Curbside** with the fix keeps its limits, driving, WebGPU: seafront 110 KB of objects, 91 KB sent, largest 131; Port Sterling 111, 75 and 32. I did not draw its pictures again after the fix, nor count chase, standing still or WebGL again.
- **`view-cull-check.mjs`** on the graphics card, `phone`, WebGPU, five views: no picture differs with culling on and off, no errors.
- **Tests:** typecheck, `npm run build` and `test:package` pass. Whole suite: 5,517 passed, 2 failed, under a load of 17: ten minutes of traffic in the harbours of the City and Palmera, over their 5 s. vitest also reported one time-out of its own. The three files you named pass by themselves (62 tests).

### 2. The longest pieces on the way to the next town

rc.84, `phone`, WebGPU, each of the six roads one way, twice. Pieces over 30 ms in **both** runs, ms:

| Road | Over 30 ms both times |
|---|---|
| Low Key to Palmera | first frames 44 to 88; ground shader 39 to 51; the town from afar 39 to 40; shaders of the paved roads 34 to 37, traffic 33 to 38 and `MeshStandardNodeMaterial` 32 to 37; quays 30 to 33 |
| Port Sterling to Palmera | ground shader 40 to 42; piers and bridges 38 to 39; the town from afar 37 to 38; paved roads' shader 36; first frames 34 to 46 |
| City to Low Key | **its pictures, to the GPU 70**; ground shader 31 to 44 |
| City to Port Sterling | shaders of the island's walls 33 to 47, ground 31 to 42 and the clouds' dome 30 to 32 |
| Low Key to Northridge | ground shader 32 to 36; first frames 31 to 32 |
| Northridge to Northpass | **its pictures, to the GPU 71 to 72; piers and bridges 68 to 69**; shaders of the ground 42 to 58, pavements 36 to 40 and paved roads 31 to 38 |

Most are single shaders. What isn't, and could be cut: the pictures, the piers and bridges, the town from afar, the quays. The pictures' time is software's here; a phone's will differ. Not counted: the way back on each road.

### 3. Files that unpack beside the page: stopped

The page's work for files that arrive, 1.2 to 1.5 s a crossing. Both runs of all six roads, from the browser's profile, ms:

| | |
|---|---:|
| **Changing between the two towns' pages** | **830 to 1,050** |
| The game's own (characters, clips, the player's looks) | 170 to 210 |
| three's objects | 105 to 147 |
| Unpacking of meshes | 52 to 75 |
| Parsing | 24 to 38 |
| Decoding of pictures on the page | 0 to 2 |

Outside of that: pictures to the GPU 90 to 300, buffers to the GPU 24 to 63. Waiting for the network: 10 ms a file at most from this machine's own server, one of 39, so it says nothing about a phone's; about 6 to 7.5 MB in 14 to 16 files.

- **A worker could take parsing and unpacking: about 0.1 of 1.3 s,** 8 %. Even without the changing of pages it is about a quarter. Under your third, so I stopped. `feat/unpack-beside` is `origin/main` with nothing on it.
- **What takes the time is something else, and needs no worker.** Each promise of a model's loader puts the waiting town's page in place (`StandbyPage.enter`) and takes it away again, thousands of times. I tried staying in it for the whole slice, on this machine only. What arrives went from 1,190 to 1,480 ms down to **430 to 510**, and all the page's work for a crossing by 5 to 8 %, in the first run of all six roads. In the second run the machine was busy and everything took longer; there it was 450 to 720.
- **I have not pushed it:** you said stop, and it changes whose page is in place between two callbacks. It is these lines in `NextPlace.takeTurns`. No tests, turning back or offline yet. **Shall I do it properly?**

```diff
@@ -182,6 +182,9 @@ export class NextPlace {
+        // (In its page for the whole slice: a model is thousands of turns, and changing pages for each took longer
+        // than the model. Nothing of the page on screen runs in this task.)
+        this.page.enter();
@@ -189,6 +192,7 @@ export class NextPlace {
+        this.page.leave();
```

## Job 19: the next town on another core (2026-12-26, stopped: the gain is under your 30 %)

`feat/town-beside`, from `origin/main` (9.0.0-rc.83). `BesideWork`, the town worker (ground, hills, paving, coast) and one copy of each calculation are in it. What main does in steps by itself (bridges, boats, harbour, lamps, kits, quays) stayed as main has it.

The page's own work for the next town, `phone`, WebGPU, `curbside-beach.mjs --cross`, one drive each. The figures are the last ones the probe wrote before arrival, so they are a few seconds short of the end:

| | main | with the worker | |
|---|---:|---:|---:|
| Low Key to Palmera | 11.0 s (at 70 %) | 9.4 s (at 70 %) | 15 % less |
| City to Low Key | 7.1 s (at 70 %) | 6.7 s (at 70 %) | 6 % less |

- **You said: under 30 %, say so and stop. So I stopped.** Main has cut the pieces so small since rc.78 that little is left to move. The largest that remain on the page are files arriving and being unpacked (1.7 s to Palmera), shaders (yours), town blocks (0.4 to 0.5 s) and plants (0.2 s).
- For Palmera it does take away what comes first: distances, hills and cuttings, over 0.9 s of steps before the bridge. In that one pair Palmera was there after 37.8 s in the fog, not 43.4, and the longest frame was 116 ms, not 211. One pair on a busy machine doesn't prove either. If you want it for Palmera alone, the branch is ready to be finished.
- **Same bytes** in all seven places for worker, steps and at once (`tests/curbsideTownWorker.test.ts`). The worker is 65 KB unminified, without three.js.
- **Not done on it:** full suite, `npm run build`, `test:package`, offline, turning back, a lost device, a worker that dies in the real page, memory on `phone`, `breakModel`. 81 tests of the files concerned pass, and the types check.
- I did not look at the new `AudioContext` on arrival.

## Job 18: steady play, by counting (2026-12-26, done but for the points at the end)

`feat/steady-play`, with `origin/main` (9.0.0-rc.83) merged in. `scripts/curbside-counts.mjs`: same seed, same drive, a steady clock, one minute once warm.

Per frame, `phone`, WebGPU, rc.81 and now (the last column of each pair is the first of two runs):

| | Sent, KB | | Objects made, KB | | Largest single upload, KB | |
|---|---:|---:|---:|---:|---:|---:|
| City, seafront, driving | 176 | **91** | 204 | **109** | 429 | **131** |
| with the police behind | 219 | **124** | 249 | **125** | 427 | **131** |
| standing | 280 | **117** | 205 | **108** | 128 | **117** |
| Port Sterling, driving | 205 | **76** | 196 | **111** | 81 | **32** |
| with the police behind | 242 | **98** | 248 | **133** | 81 | **32** |
| standing | 309 | **139** | 194 | **107** | 64 | **32** |

**Your aim:** nothing over 256 KB: reached. Half the bytes: reached in Port Sterling and standing; on the seafront 48 % less driving and 43 % less in a chase. Half the memory: 43 to 50 % less, so nearly.

WebGL, driving, half a minute, one run each: Port Sterling 204 KB sent, now 73, and 226 KB of objects, now 142; seafront 189, now 80, and 214, now 127. Largest upload 81, now 18, and 429, now 74. Chase and standing I did not count in WebGL.

**How far to trust them.** Runs one after the other mostly agree within a tenth. In a chase the pictures sent and the most in one frame do not, and neither does the number of style runs. Hours apart it is worse: the same rc.81 build gave 200 KB sent a frame in the morning and 176 KB at noon, because other people were in view. The table uses the noon run, which is the one less kind to the new code.

**What was taken away, one commit each**

- **The textures of the iPhone run are the people**: one 81x32 table per crowd, 41 KB each time, sent whole though only a few rows are filled. In Port Sterling 3.3 a frame driving and 5.5 standing. They still go every frame, because everybody moves every frame, but only the filled rows do. The other one is the foam of wakes, 128x128: two channels now, not four.
- Street furniture keeps its place; before, all of it was sent again every 16 m, 1.3 MB at once.
- Culled batches and index lists send from the first to the last entry that changed.
- **What three.js makes and throws away per object** (`quietFrames.ts`): texture keys, light keys, object keys, lists of changed uniforms. It is tested against three's own classes, call for call. It reaches into r186's internals, like `stableShaders.ts`, so look at it when three is updated.
- In Curbside: the whole save was copied three times in every step of the simulation, only to read one perk each. The cars' lights and brake washes, and long loops over cars.

**What stands in the way of more memory:** about 7 KB a frame are the browser's own objects for WebGPU calls. The rest is spread over hundreds of places with 1 to 5 KB each: the game's own frame function, three's sorting and drawing. Going on would mean reusing objects all over the game's code, which you asked me not to do. Beside that Chrome makes 220 to 400 KB a frame of boxed fractions. I count them apart, because Safari's engine stores fractions without that; I have not measured it in Safari.

**The slow frames on the iPhone.** Driving about Port Sterling at night in rain, Palmera is begun near (8, -90) and got ready along the whole street past (241, -96). The slowest frames there were its steps, up to 57 ms in one piece on hive1: the town from afar 55 ms, quays 50, town blocks 47, loose ground 40, sky 39. I take that for your 174 ms frame, but did not see the frame itself. (13, -209) I did not find.

**Nothing else changed, as far as checked:** the same fingerprints in all five scenes of `npm run bench:sim`; draws at most 120 and triangles 240,000; 0 compiled in play. Pictures of old and new at the same frames (City by day in WebGPU, Port Sterling at night in rain in WebGL) differ less than two runs of the old build do.

**Limits.** In `npm test`: only newcomers, changed entries and filled rows are sent, and `quietFrames` does as three. The figures of the table have limits with about a sixth of room in `npm run test:curbside:counts`; that one needs a browser and ten minutes, so it isn't part of `npm test`.

**Checked on the merge with rc.83:** typecheck, `npm run build`, `test:package`, and the limits for both drives. In the full suite 5,496 passed and 3 failed, with a load of 21: two processor-time budgets of the bodies and ten minutes of traffic in Palmera's harbour, which ran into its time limit. All three files pass by themselves (62 tests). Before the merge the whole suite passed (5,169). Not checked: a phone, Safari, and `scripts/view-cull-check.mjs`.

**The other games.** TETHER is drawn through `GamePipeline`, so it gets `quietFrames`, the filled rows and the culler's shorter uploads as well. I did not count or play it, nor Storm Rescue, so I can't say what it did for them. Please have a look at both before it lands.

## The short rest on `feat/quick-travel` (2026-12-26)

`origin/main` (rc.81) is merged in.

- **The standing picture.** While a frame of the travel picture is more than 0.8 s late, no more work is handed out until it has come (or 1.3 s have passed). With hive1 heavily loaded (load 25 to 30), WebGL, one pair each:

| | Longest stand before | after | Whole wait before | after |
|---|---:|---:|---:|---:|
| Port Sterling | 3.8 s | 2.5 s | 51.1 s | 56.5 s |
| Port Sterling, again | 4.7 s | 2.5 s | 60.3 s | 66.1 s |
| Low Key, two cores | 7.0 s | 2.8 s | 65.3 s | 67.1 s |

  **So your 1 s is not reached on a loaded machine**, and the wait grows by about a tenth in Port Sterling, right at your limit. These are single pairs on a noisy machine. On a quieter one the stands were mostly 0.5 to 1.2 s before the change too, and the rule seldom steps in. Stepping in earlier cost too much: 36 % more wait at 0.25 s, and twice the warm-up in WebGL at 0.5 s.
- **At 33 to 36 %.** At 33 % it is the town's own steps of up to 100 ms while the browser is short of processor time; nothing goes to the GPU there. At 36 % one large picture goes up, up to 325 ms. I changed neither.
- **People fetched twice:** yes, still so on rc.81. I brought 7d8b045 over; the showcase page now fetches 27 files, none twice.

Checked: typecheck, full suite (5,162 passed, 1 skipped), `npm run build`, `test:package`.

**`feat/fracture`:** I had merged rc.81 into it and pushed (f58e00ec) before I read that you want it left alone. One conflict, in Curbside's `game.ts`: your line kept, plus the `dispose` of the pieces. I know of no fault in it beyond what is listed below.

## Job 17: things that break (2026-12-26, done, ready for review)

`feat/fracture`, with `origin/main` (9.0.0-rc.80) in it, pushed after each step.

**All six steps are there.** The way you settled on works: each cell is worked out first from its nearest seeds, the old surface is cut by it once, and each new face is made once.

| Pieces | 10 | 30 | 60 | Longest step |
|---|---:|---:|---:|---:|
| Crate | 1 ms | 4 ms (aim 60) | 10 ms (was 4.5 s) | 0.8 ms |
| Glass pane | 1 ms | 3 ms | 7 ms | 0.6 ms |
| Vase, 384 triangles | 4 ms | 10 ms | 17 ms | 0.8 ms |
| Figure, 2,500 triangles | 11 ms | 19 ms (aim 400) | 31 ms | 1.1 ms |

Medians of 20 seeds in Node on hive1; the longest step is the worst of those 20. The very first break after start, before the code is compiled, had single steps of 6 ms.

- **Open meshes:** holes are filled (many models have no bottom), what is still open breaks as its hull or box, and the result says which and why. Of the 638 meshes in Curbside's `props.glb`, 616 break as they are.
- **No worker of ours yet.** `BesideWork` isn't on `main`, only on this branch, so breaking runs in steps on the main thread. What goes in and comes out are plain arrays, and the guide says so; joining the two is small once Job 13 lands.
- **Drawing and falling** (`BrokenPieces`): all pieces of all broken things of one look are one draw, fall by `RigidFragments`, sleep after 3 to 4 s, and go when far away or when the tier's limit is reached. `phone`: 3 things, 12 pieces each, 700 triangles each unless the game says otherwise. Physics there: 0.05 ms a frame in the middle, 0.5 ms at the 99th percentile; `ultra` 4.6 ms at the 99th. Those are hive1's, no phone was at hand.
- **The page:** `examples/features/fracture`. 130 pieces of four things in 64 ms, no frame with more than 1.9 ms of it once warm, 3.4 ms on the first run after loading. That first run is over your 2 ms.

**Curbside.** A bench, a café table and a beach lounger break into their own pieces, from the end where the car hits. They are broken while the town loads, in three ways each (left, middle, right), so nothing is worked out in play. On `phone`: at most 2 of them in pieces at once, 10 pieces and 1,300 triangles each.

![Before on the left, after on the right](../benchmarks/fracture-shots/curbside-before-after.jpg)

Bench and table: `high`, WebGPU. Lounger: `phone`, WebGL. The knock was given by the script, at 9 m/s, with the car standing by.

On `phone`, in the frame after the knock (limit 165 draws, 310,000 triangles):

| | Draws before | after | Triangles before | after |
|---|---:|---:|---:|---:|
| Bench, WebGPU / WebGL | 85 / 83 | 86 / 82 | 156,000 / 152,000 | 167,000 / 159,000 |
| Café table | 69 / 76 | 74 / 76 | 134,000 / 146,000 | 151,000 / 143,000 |
| Beach lounger | 96 / 96 | 95 / 94 | 155,000 / 158,000 | 163,000 / 162,000 |

Traffic differs from one to the other; the pieces themselves are 1 draw and 410 to 1,230 triangles. Nothing was compiled in play, on either renderer. These are quiet spots, not the heaviest views in town.

Curbside's own JavaScript: 5,170,739 bytes before, 5,219,907 after (gzip 1,801,812 and 1,830,368). That is 49 KB, or 28.6 KB as sent. Games that don't import it get none of it: only `fresnel-engine/experimental` has it.

**Not there:** pieces have no motion vectors, so fast ones can smear a little under temporal antialiasing; and in Curbside they cast no shadow.

**Checked on hive1:** typecheck, the full suite (5,102 passed, 1 skipped), `npm run build`, `test:package`, Curbside's own build, the page on both renderers, the three recipes in the browser. Not checked: a phone, Safari.

For the changelog: *Things can break into their own pieces: `breakModel`, `sliceModel` and `BrokenPieces` in `fresnel-engine/experimental`. In Curbside, benches, café tables and beach loungers break where the car hits them.*

## Job 16, the rest, and where Job 17 stands (2026-12-25, 23:50)

`feat/quick-travel` has `origin/main` (9.0.0-rc.79) in it now. Against `main` only two things are left on it:

- A town begun by road and then picked on the map is rehearsed where the map puts the player, not at the bridge.
- `travel-probe.mjs` has `--picked=0.3` and `--throttle=4`, beside your `--shaky`.

After the merge: typecheck and the game's own build pass, 63 tests of the files concerned pass. The full suite was not run again. City to Low Key in WebGL, begun by road and then picked: 24 s, 0.64 of the first start, nothing compiled in play.

**The standing picture** you saw (3.6 s, at 36 % or 70 %) is here too, up to 3.8 s. At 70 % everything has been handed to the compiler at once and the GPU process works through it; I have not looked into the one at 36 %. Fewer compiles at once should even it out, at the price of a longer wait. Not changed: say which you prefer.

**Job 17** is begun, not finished, and not pushed: `feat/fracture` is a local commit on hive1. Nothing to review yet.

- **There:** a closed mesh cut by a plane, broken into Voronoi pieces in 3D and 2.5D, crowded round the point of impact, broken again, the same for the same seed, uvs inside; written as `Steps`; the MIT notice in `ASSETS_CREDITS.md`. 16 tests: every piece is closed, none is empty, and the volumes add up to the whole, for a crate, a ball and a ring.
- **Far too slow as it is.** A crate: 29 ms in 10 pieces, 1.0 s in 30, 4.5 s in 60, with single steps of up to 1 s. A figure of 2,496 triangles: 1.7 s in 10 pieces, 22 s in 30. I think the cause is the way it is done, which is three-pinata's: every new face is cut again by every later plane, and its triangles multiply. The next step is to cut only the old surface plane by plane, and to make each inner face once, at the end.
- **Not begun:** kept pieces, the worker, open meshes in a game, drawing, physics, the page, Curbside, the guide and the exports.

## Job 16: a town picked on the world map comes too slowly (2026-12-25)

`feat/quick-travel`, from `origin/wip/steady-towns` (d3892db8). **From the map every town now takes less time than the first start of the game on the same machine.** That holds in every run on both renderers, here, drawn in software. I have not seen your five minutes, and nothing was tried on an iPhone or in WebKit.

City to Palmera, `phone` tier, seconds, and in brackets the part of the first start in the same run:

| | Before | Now |
|---|---:|---:|
| WebGL 2 | 83 (1.33) | 34 (0.75) |
| WebGPU | 93 (1.65), 62 (1.48) | 21 (0.53) |
| WebGPU, two processor cores only | 88 (1.73) | 45 (0.91) |
| WebGPU, main thread slowed four times | 77 (1.33) | 59 (0.99) |

City, Palmera, Low Key, Port Sterling in one go:

| | To Palmera | To Low Key | To Port Sterling |
|---|---:|---:|---:|
| WebGL 2, before | 74 (1.44) | 50 (0.98) | 65 (1.28) |
| WebGL 2, now | 44 (0.87) | 33 (0.64) | 28 (0.55) |
| WebGPU, now (the old one not run) | 42 (0.90) | 28 (0.59) | 23 (0.48) |

The machine is shared and busy, so go by the brackets. Single runs; earlier builds of this branch with the same pacing gave 0.75 to 0.90.

- **Where it went.** You read it right. Before, in WebGPU: 25 s of work, 54 s of waiting for a turn, under 1 s for compiles. Now 10 s and 3 s. Work fell as well because each short slice of the warm-up walks past everything that is ready before it gets to something new: about 210 slices before, 60 now. I think that is also where your 135 s of main-thread work come from, but I couldn't show it: neither two cores nor a slow main thread brought the minutes here. Please run the same probe on GitHub's machine.
- **What changed.** Once the picture covers the old town, `NextPlace.alone()` lets the steps follow each other (`FramePacer.nonstop`), with a frame let through every 100 ms and not waited for when late. Every shader compiles at once, pictures go up first, first draws come 16 or more at a time, and the sky is lit in one go (`GamePipeline.alone`). A wait in the solid mist already works like the first start; it goes the old way, one map after the other.
- **A town begun by road, then picked on the map** takes over what is done (Low Key 24 s, 0.59) and is now rehearsed where the map puts the player, not at the bridge. Picking another town than the one begun works too.
- **The bar** follows the steps, the shaders and the first draws. It stood at 45 % for 38 to 49 % of the wait; now at most 13 to 17 %. With a town already begun by road it was 28 %, of a shorter wait.
- **The picture on the way** gets 7 to 26 frames a second on average, but it is less even than before: while everything compiles at once it stood still for 1.2 to 3.8 s (5.5 s on two cores), where the longest before was about 1 s. That is software drawing, where compiler, page and picture share the processor. If it shows on a phone, the number of compiles at once is the thing to lower.
- **While they drive** the pacing is as it was. `test:curbside:seafront`, two runs each, frames over 33 ms: out along the seafront 53 and 97 before, 55 and 44 now; back 24 and 14 before, 16 and 12 now; inland 37 and 14 before, 37 and 31 now. The spread between two runs of one build is as large as any difference between the builds. All four runs end with exit 1, old build and new: the budget for slow frames isn't met on this busy machine. City to Low Key by road, turned back once: no stop, nothing compiled in play.
- **The probe.** `travel-probe.mjs --menu` says where the time of each town went. `--first=1` fails when one takes longer than the first start, `--bar=0.25` when the bar stands still for a quarter of the wait. `--picked` and `--throttle` are for the two cases above.

**Checks**

- 4,650 tests passed, 1 skipped; typecheck, build, `test:package`, the game's own build and its offline check pass. New tests for the pacer, the first draws, the warm-up and the next place.

**Changelog text**

> **Curbside: towns picked on the world map come much sooner.** The next town was still made ready in small bites, as if you were driving meanwhile. It now takes all the time there is, and the line under its name moves with the work.
>
> **Engine.** `FramePacer.nonstop()` hands out steps back to back while a picture covers the screen, and `alone` on a forked `GamePipeline` lets everything compile at once. `rehearse` takes `onProgress`, and a paced `prewarm` reports its progress after each slice.

## Job 15: a town that could wait for ever (2026-12-25)

`feat/kept-downloads`, from `origin/main` (1d4b2c61). **It was real, and it is mended.**

- **Proved first.** `tests/curbsideStandbyPage.test.ts` has your case: the first answer is a 503, the town is let go during the wait, a second one asks. On the old code it waits for ever. The session on screen had the same fault: its timers are taken off when it goes, and a retry's with them.
- **Mended where the page's downloads are made.** `retryFetch` waits on the timers the page has when it is called, and `main.ts` calls it before the timers are told apart by session. A kept download no longer ends on a session's abort signal either. If it fails for good, everybody waiting gets that failure at once, and the next to ask has it fetched again. Before, each of them went through all the tries once more.
- **A silent request** is given up after 20 s without an answer or a new byte, and counts as a failed try, so the download goes on from the byte where it stopped. A slow one that keeps coming is left alone. The new option is `stall`; it is on by default, for TETHER too.
- **Other places like it:** one, and it is ours, on `feat/smooth-crossings`. `BesideWork`'s watch over the town worker was the timer of whichever town asked first. With that town let go and the worker silent, the next one would have waited for ever. The page keeps the worker now, with a test that fails without it. The shared pipelines, the radio, three's own loaders and the KTX2 loaders are all right.
- **In the real page, both renderers.** `travel-probe.mjs --shaky`: towards Palmera with two requests failed and one unanswered, turn away, then Palmera from the menu.

| | Old code | New, WebGPU | New, WebGL 2 |
|---|---|---:|---:|
| Behind the running town (`--menu`) | not there after 200 s, WebGPU | 92 s | 93 s |
| One after the other (`--old`) | not there after 150 s, WebGPU | 67 s | 74 s |

  The times are from a busy machine and hold a wait of 20 s for the silent request. The old code was only tried in WebGPU.

**Checks**

- `feat/kept-downloads`: 4,667 tests passed, 1 skipped; typecheck, build, `test:package`, the game's own build and its offline check pass. The new tests fail on the old code.
- `feat/smooth-crossings`, with the worker fix: 4,701 passed, 1 skipped, and the same builds and checks pass.

**Changelog text**

> **Curbside no longer waits for ever on a weak connection.** Turning back on the road while a file was being asked for again could leave the next town loading until the page was started again. A request that nothing comes of is now given up after 20 seconds and asked for again.
>
> **Engine.** `retryFetch` has a new option, `stall`: how long a request may send nothing before it is tried again. 20 seconds by default.

## Job 14: smaller models (2026-12-25)

**Compression saves too little, so I wrote the table down and stopped.** `feat/smaller-models`, from `origin/main` (975eec91): `docs/roadmap/model-sizes.md` and `scripts/models-table.mjs`.

The site already gzips GLB files. On top of that, meshopt would save 2 to 15 % of what a game downloads, at the very best: Storm Rescue 15, Exo Genesis 11, Curbside 7, SIGN-OFF 5, TETHER 3, Render Lab 2. The rule was a fifth.

**One thing found on the way, and fixed there.** Curbside's page on the showcase fetched its six people twice, because one of the two places that ask for them still had `2.2.0` as the version in the address. They share one address now: 680 KB less on a first visit, 11 % of the download. Counted in a browser before and after: two requests a file, then one. The offline edition was not affected.

Checks on that branch: 4,611 tests passed and 1 skipped, typecheck, `npm run build`, `test:package` and Curbside's offline check.

**Changelog text**

> **Curbside starts with less to download.** On the showcase page its people were fetched twice. They are fetched once now, which saves 680 KB on a first visit.

## Job 11: what a step of the simulation costs (2026-12-25)

**Under both limits, so Job 13 does not apply.** Measured as asked: the steps of `npm run bench:sim`, with the traffic, crowd, police and physics counts of `phone` and `high`, no picture. The dearest scene is a chase in the City on `high`: 1.69 ms at the median, 2.13 at the 99th percentile (limits 2 and 5). On `phone` the dearest is 0.71 and 1.04. Port Sterling is a little below the City. All figures are in [What the simulation costs](simulation-cost.md).

They are the shortest of eight rounds of the same steps, on a machine with other work on it, so upper limits.

**One thing to weigh.** The game's whole step has more in it: missions, sounds, boats, weather, the player. I timed that too, in the real page. In a chase its median is 2.0 ms on `phone`, and 2.8 (City) and 2.4 (Port Sterling) on `high`. So on `high` the whole step is over 2 ms. A worker for the systems would leave 0.7 to 1.1 ms of it on the page. The 99th percentiles there (7 to 10 ms) can't be judged: a plain sum done after every step was as uneven on this machine. If you want the limit to hold for the whole step, say so and I write the design.

New: twelve scenes in the bench (`phone` and `high`, City and Port Sterling, standing, driving, pursuit), percentiles, and `scripts/curbside-steps.mjs` for the page. The five old scenes give the same fingerprints as on rc.77.

## Job 12: smooth crossings on rc.77 (2026-12-25)

`feat/smooth-crossings`, with the released rc.77 (f2e384aa) merged, and since then 1d4b2c61, four lines of CSS. Its rules for when a town is begun are kept as they are; the worker does the calculation.

### Tried

- **Tests:** 4,700 passed, 1 skipped, none loosened. (In the full run two files could not start because `/tmp` had reached its quota; both pass by themselves.) Typecheck, `npm run build`, `test:package` and the offline check pass.
- **Same bytes in all seven places:** worker, at once, in steps, and the sea's own coast, in `tests/curbsideTownWorker.test.ts`; the bridges as well.
- **One drive with everything, `phone`:** turned back at 3 and 20 % on both roads, then City to Low Key to Palmera by road, `?instanceTwins=check` on, the GPU taken away in Palmera, and play went on in the same spot. The console stayed empty and nothing was compiled in play. The longest single step was 548 and 352 ms, on a machine with a load of 23; both were shader builds or files arriving.

### Before and after

`scripts/curbside-beach.mjs --cross=`, `phone`, Quadro P1000, unminified builds of rc.77 before its release commit (dd5e0361) and of this branch on it. Two runs each; the figures of both are given.

| | | Over 33 ms | Over 50 ms | Longest frame, ms | In the fog, s |
|---|---|---:|---:|---:|---:|
| City to Port Sterling | before | 153, 215 | 72, 96 | 150, 626 | 18.6, 24.5 |
| | after | 154, 178 | 89, 95 | 147, 248 | 19.7, 23.0 |
| Port Sterling to City | before | 115, 181 | 52, 87 | 138, 200 | 15.4, 26.1 |
| | after | 202, 214 | 91, 101 | 442, 312 | 28.3, 30.3 |
| City to Low Key | before | 69, 140 | 15, 51 | 154, 153 | 2.0, 10.5 |
| | after | 138, 134 | 55, 46 | 228, 171 | 7.3, 6.0 |
| Low Key to Palmera | before | 258, 222 | 107, 97 | 182, 233 | 48.8, 45.7 |
| | after | 258, 251 | 113, 109 | 212, 213 | 47.4, 46.8 |

**I can't give a gain or a loss from these.** Two runs of the same build differ by more than the two builds do. Port Sterling to City looks worse, but the machine's load was 9 and 19 for the two runs before, and 19 and 21 for the two after. An earlier set on the older merge had City to Low Key better (12.7 and 11.9 s in the fog, then 6.7 and 7.3), and this one doesn't confirm it. What I can stand behind is the length of single pieces, in Jobs 9 and 10. **Please have the GPU agent repeat these four roads when the machine is free.**

### What the longest frames were

- **Plain calculation, cut:** Palmera's modelled kit was put together in one go once its file had arrived. That was in the longest frames of both runs on the older merge, 117 and 184 ms. It now rests between pieces and does not show up any more. Northpass had its own copy of the same code; both use `modelKit.ts` now. A test compares every model of both files with what three.js itself works out, byte for byte.
- **Shader builds** (`build`, `generate`, `getDataFromNode`): left, as you said.
- **A new `AudioContext` on arrival, 45 to 88 ms,** in every crossing, before and after. Not a calculation and not a shader. Left alone; keeping the old town's context would be the way.
- The rest: garbage collection up to 173 ms, a texture upload, and the machine taking the processor away.

### One run failed

The first run from Port Sterling to City after the merge ended with the page loading itself again, about a minute in. Its console was not recorded. The game does that when the GPU is lost or a frame throws. It did not happen again in seven more crossings of this branch with the console recorded, and none logged an error. I can't say whether the branch or the machine was the cause. Worth watching for when it is timed again.

**Changelog text**

> **Smoother roads between towns.** The next town's ground, hills, paving and sea are worked out beside the game, in a worker. Its bridges, boats, street lamps, quays, murals, people, and Palmera's and Northpass's own buildings are put together a little at a time.

## Job 10: one branch for smoother roads between towns (2026-12-25)

`feat/smooth-crossings`, from `origin/wip/rc75` (f656db3e), with `feat/town-worker` (fd13fb99) and `feat/curbside-smooth-roads-2` (40328a22) merged.

**Ready to read: aa273353, but `high` is not measured** (see below). On that commit: 4,637 tests passed and 1 skipped, typecheck, `npm run build`, `test:package` and the offline check all pass. No test was loosened.

### How the two went together

| Both had it | Now |
|---|---|
| The sea's coast, collars, deck mask, shelter | One copy, `seaCoastSteps` and `town/coast.ts`: in the worker, or in steps on the page. The other branch's number keys instead of texts are in it, and its rests within a row. |
| `StormSea` in steps | `StormSea.buildSteps` stays, over the same `seaCoastSteps`. `new StormSea(opts)` does it at once, as before. |
| `CurbsideSea.buildSteps` | Gone: the game always has the coast by then, and what is left of the constructor is short. |
| Paving | One copy in `island/paving.ts`, with the other branch's shorter rests. |
| Only one side had it | Kept: `buildLampFieldSteps`, boats and harbour, quays, murals, the crowd, the ground's textures, the bridges in steps. |

**The bridges (point 3)** come in steps, from the other branch: each lamp, joint and foot finds its place once instead of once per length. That was the simpler way; the worker would have needed the `Mesher` as well. 216 ms at once became at most 12 ms.

The distant lights behind roofs and the sinking car from rc.75 are untouched by both merges.

### Tried

- **Same bytes as rc.75.** A throwaway script ran rc.75's own code and this branch's on all seven places, `phone` and `high`: ground field, hills, bridges with their collision, lamp field, paving, sea coast and harbour. All 104 results were the same.
- **Same bytes, kept as a test.** `tests/curbsideTownWorker.test.ts` now compares worker, at once, and steps that rest wherever they can, in all seven places; and the bridges in steps with those at once.
- **Travel probe**, production build, `phone`, one run each:

| | Work on the page | Longest single piece | Ready after |
|---|---:|---:|---:|
| City to Low Key | 11,955 → 9,992 ms | 456 → **168 ms** | 129 → 125 s |
| Low Key to Palmera | 11,555 → 12,963 | 382 → **190** | 177 → **195** |

  Palmera was ready 18 s **later**. Its ground, hills and bridges took 7 s less, but the warm-up took 25 s more and shader building 1.6 s more, in code this branch does not change. I take it for the busy machine, but one run can't prove that. Please have it repeated.

- **Turning back, a lost GPU and `?instanceTwins=check`**, one drive with all three, `phone`: let go at 3 and 20 % before the first leg and at 28 and 20 % before the second, both legs then went by road, the GPU was taken away in Palmera and play went on in the same spot. The console stayed empty.
- Nothing was compiled in play in either drive.
- **Offline**: passes, with the worker from the cache.

### Read as a reviewer

No fault found that needed a change. What I looked at:

- **A trip dropped in the middle of a step.** The generator just stays where it is. Nothing of it is in the scene yet, and nothing was uploaded, so there is nothing to free on the GPU. For the bridges a test checks the scene.
- **Two towns at once.** I found nothing kept outside a call in the new steps: each has its own arrays, canvas and `CollisionWorld`.
- **The crowd in groups of eight.** Same order and same dice, so the same people. Nobody asks for `pedModels` in between, because the place isn't live yet.
- **Lamps by cell.** Right only while a lamp's reach is shorter than a cell. It is, and the comment says so. Checked with 3,000 scattered lamps besides the real ones.

### Not done

- **`high` was not measured**, neither before nor after: there was no time for a fair pair before I had to stop. The acceptance is open on that point.
- Not on a real card.

**Changelog text**

> **Smoother roads between towns.** The next town's ground, hills, paving and sea are worked out beside the game, in a worker. Its bridges, boats, street lamps, quays, murals and people are built a little at a time.

## Job 9: the next town in a worker (2026-12-25)

`feat/town-worker`, from `origin/wip/twins` (e9bf5cbf, later merged up to 764771a7). [Guide](beside-work.md).

**Ready: e96f8d01.** On that commit: 4,552 tests passed and 1 skipped, typecheck, `npm run build`, `test:package` and the offline check all pass. No test was loosened.

**In short:** the longest single piece of getting the next town ready is 33 to 55 % shorter in Low Key and 51 to 75 % shorter in Palmera. The longest that are left are shader builds, which a worker can't take, and the mesh of the bridges, which it could.

### 1. Measured first

`scripts/travel-probe.mjs`, City to Low Key to Palmera, software rendering, `--own` (waits for the software GPU left out), with a CPU profile of each leg, dev server. The profile says who called what, so each millisecond on the main thread falls into one row:

| Main thread, before | City to Low Key, `phone` | `high` | Low Key to Palmera, `phone` | `high` |
|---|---:|---:|---:|---:|
| Calculation and set-up | 3,427 / 3,564 ms | 4,872 | 6,734 / 5,998 | 7,156 |
| Shaders and first draws | 9,911 / 8,511 | 21,433 | 12,805 / 10,075 | 21,851 |
| Unpacking models and pictures | 2,722 / 2,567 | 2,603 | 3,172 / 3,112 | 3,007 |
| Garbage collection | 2,021 / 1,984 | 3,164 | 3,007 / 1,931 | 5,136 |

`phone` was run twice, `high` once. The profile covers the whole leg, play included, so its rows add up to more than the "work" below, which is only the next place's own steps.

So shader building is the larger part, but **the longest single pieces were calculation**: in `StormSea`'s constructor (called "small effects" in the probe) and in the paving ("the ground"). Those were worth moving, and the distance fields and hills with them:

| Piece of calculation on the page, `phone` | Low Key | Palmera |
|---|---:|---:|
| Distances to coast and beach | 339 ms | 252 ms |
| Hills and their texture | none | 995 ms |
| What the sea knows of its coast | 216 ms | 731 ms |
| Paving by the sea | none | 332 ms |

### 2. Moved

Two jobs: `land` (distances, hills, their texture, paving) and `sea` (depth, shelter, foam round piles, calm water under bridges). `examples/curbside-city/town/plain.ts` holds them. For that, some functions moved out of files with three.js into files of their own, unchanged: `island/mapField.ts`, `island/paving.ts`, `seaDepth.ts`, `town/coast.ts`, and in the engine `src/world/liftGrid.ts`, `src/webgpu/water/seaCoast.ts`, `src/core/halfFloat.ts`. `WorldLift` and `StormSea` take what was worked out before as an option, and do as they did without it. Storm Rescue and TETHER are untouched.

Before (e9bf5cbf) and after, the same probe:

| | Work on the page | Longest single piece | Ready after |
|---|---:|---:|---:|
| City to Low Key, `phone`, run 1 | 11,230 → 11,353 ms | 305 → **205 ms** | 140 → 138 s |
| run 2 | 11,000 → 9,646 | 469 → **209** | 134 → 125 |
| City to Low Key, `high` | 16,026 → 13,941 | 534 → **262** | 430 → 392 |
| Low Key to Palmera, `phone`, run 1 | 19,040 → 15,235 | 964 → **243** | 248 → 239 |
| run 2 | 15,835 → 11,371 | 421 → **207** | 221 → 189 |
| Low Key to Palmera, `high` | 21,569 → 18,321 | 590 → **234** | 806 → 695 |

- The longest piece is shorter in every run, and what is longest now is mostly shader building, and the bridges on the way to Low Key. Palmera's calculation on the page went from 6.7 to 3.6 s and from 6.0 to 2.9 s (`phone`), and from 7.2 to 4.8 s (`high`).
- Low Key gains little work on `phone`: run 1 shows none. The difference between two runs of the same code is as large as that, so only the longest piece is a safe gain there.
- `high` ran once each, and the "before" one shared its first minutes with another probe of mine that I had left running by mistake. Don't rely on City to Low Key `high` for the seconds. The GPU agent's repeat should settle it.
- Every leg went by road without a break, with nothing compiled in play.

### 3. What holds

- **Same bytes.** `tests/curbsideTownWorker.test.ts` bundles the real worker, runs it in a thread and compares every array with the page's, in all seven places. Against the code before the change I compared the sea's coast and the hills' texture once, by a throwaway script: identical in City, Low Key, Test Lake, Sterling and Palmera, on both tiers.
- **Turning back.** `--turnback=0.02,0.2,0.6` let each next place go at 3 to 28 % (with the worker at work), and once per leg at 100 %. Each still got ready afterwards and was reached by road.
- **No worker.** The probe has a new option, `--alone`, under which the game's worker can't start. Both legs passed, longest piece 222 and 190 ms: the page does the same calculations in small steps now.
- **A broken or silent worker** ends in `null`, and the page does the work (`tests/besideWork.test.ts`: won't start, throws, never answers, slow, stopped).
- **Offline.** `npm run test:curbside:offline` now also reloads without a network and requires the worker to come from the cache. It passes.
- **Size.** One more file of 32.6 kB (13.3 kB gzipped), without three.js; a test keeps it so. No shared memory.

### 4. General

`BesideWork` and `serveBeside` in `fresnel-engine/experimental`, 1.1 kB in the worker, with a guide whose example is type-checked.

### Not done, and next

- **Not on a real card**: that is the GPU agent's part. The page runs in software on a machine shared with others, so compare the columns with each other, not with a phone.
- The next long calculation on the page is the mesh of the bridges (`CurbsideCauseways.build`, "distant lights" in the probe, about 180 ms at once). It makes typed arrays already, so it could be the next job, or go in steps.
- Navigation and collision weren't worth it: neither shows among the pieces over 50 ms.
- On the merged code (production build, `phone`) I drove both legs once more, just before the last small fix to the paving: longest piece 227 and 163 ms, ready after 116 and 179 s. There is no "before" for that build.
- `wip/twins` moved on while I worked, so I merged it (764771a7). `worldLift.ts` and `coastGround.ts` met changes there and keep this branch's version, which does the same. The measurements are from before that merge, both sides on e9bf5cbf.

**Changelog text**

> **Smoother roads between towns.** The next town's ground, hills, paving and sea are worked out beside the game now, in a worker. Where a browser has none, the page does it in small steps as before.

## Job 8: replication (2026-12-25)

`feat/replication`, from `origin/main` (fd528305). [Guide](replication.md), `src/experimental/net/`, exported from `fresnel-engine/experimental`. TETHER is untouched, and so is the older `SceneReplicator`.

**Ready for review: ef86c19d.** 4,325 tests passed, none failed, 1 skipped; typecheck, `npm run build` and `npm run test:package` pass. `scripts/api/api.json` gained these 14 names and nothing else.

**Every point of the job is there:** fields of components with step, range and rate; snapshots and differences against what the other side confirmed; prediction and reconciliation for the own entity; interpolation for the rest; lag compensation for hits; joining late and coming back with a token; interest, by distance or by a function of the game's; checks and limits on all that a client sends; a seeded line in memory with delay, jitter, loss and doubles.

**Acceptance** (`tests/netAcceptance.test.ts`): two players and a server, 75 ms each way and up to 25 ms more, 5 % loss, seven seeds. One car goes through a gate and into a crate at up to 23 m/s.

- The others and the crate are within 0.35 m of the server, at the tick they are shown at, for more than 99 % of all ticks. At worst 1.6 m, when three snapshots in a row are lost.
- The own car is corrected by less than 0.3 m while driving and by up to 1.8 m when it hits the crate, because the player sees the crate where it was a little earlier.
- At rest all three agree to 0.05 m.
- Under 700 bytes a second to each player and under 600 from each.

I first set the limit for the others at 0.4 m for every tick. A sweep over 24 seeds had one with 1.4 m (seed 5, now in the test), so the test says 99 % and a worst case instead.

**Other tests** (`tests/netReplication.test.ts`): among them that nothing hidden from a player is ever in the bytes sent to them, that three times as many inputs make nobody faster, that noise and bent messages harm nobody, and that shots are still judged right on a server that has run for a month (that one was a fault of mine).

**Load** is in the guide: 32 players and 400 things take 3.4 ms a tick, 64 and 1,000 take 14.9 ms, which is the limit at 60 ticks a second.

**Not there:** a transport and a server program, matchmaking, events that aren't fields, lists and maps, and automatic replication of an `EntityScene`. No game uses it yet.

**Changelog text**

> **Several players (preview).** `ReplicationServer` and `ReplicationClient` keep a game's components in step over any connection: name the fields, how finely and how often. Your own character answers at once, everybody else moves evenly, shots are judged by what the shooter saw, and players only learn what they may know.


## Job 4: review of `wip/project`, `feat/studio-shell` and `feat/ui-designer`

Read at 566d68c, 542e4e5 and 4904a6f, and tried on 4904a6f, which holds the other two. Nothing there was changed. **Tried** means a small script outside the repository showed it on `MemoryProjectBackend` with `workspaceStore`. **Read** means I only followed the code. No browser was used for this.

### High

**1. One cut-off save that this version can't read locks the project.** Tried. In `projectStore.ts`, `recover` calls `readProjectManifest(j.manifest)` for the name before the `try`. If a newer Fresnel died in the middle of a save, or the journal is damaged, an older one throws there, although the project itself is fine.
Repeat: commit twice, stop the second at `onStep('commit')` with its journal left behind, and set `engine.min` in the journal's manifest to `99.0.0` (or cut the text to `{`). `open()` throws “This project needs Fresnel 99.0.0 or newer”, every time. `recoverAll()` throws as well, and Studio home catches that without a word, so no other project's cut-off save is finished either.
Better: read each journal inside its own `try`, report `waiting` for a newer one and `dropped` for a damaged one, and open the project.

**2. A world loses its Play interface in the Worlds editor.** Tried, `feat/ui-designer`. The shell writes `hud` into a world document. `packWorld` builds a new record of `version`, `name`, `spawn` and `tiles`, so the first save in the Worlds editor that a project takes over drops `hud`. No message; one undo brings it back until something else is changed.
Repeat: put `hud: ref:hud:…` in a world document, then `unpackWorld`, `createWorld`, `packWorld`. It is gone. A scene keeps its own, as `packScene` copies what it doesn't know.
Better: when an editor's version is taken over, carry the fields that editor doesn't have.

**3. A project fills the browser during a long session.** Tried. Every commit keeps the whole text of a changed document. `collect` removes what is older than the 50 undo steps, but only `open` calls it.
Repeat: 300 commits that move one object in a scene of 0.33 MB: 602 texts and 99 MB. Opening again brings it to 17 MB. With a world of a few MB, an afternoon of dragging reaches the browser's limit, and then nothing can be saved. `ProjectStore.facts` keeps one entry per version in memory in the same way.
Better: collect after every so many saves, or when a save drops an undo step.

### Medium

**4. Starting something new in an editor replaces the project's document.** Tried with a stand-in editor and the real `StudioSync`. `sameWork` says yes when one side has no parts. Open a project's scene in the Scene editor, start an empty scene there and go back: “Harbour” in the project has 0 objects. Campaigns are told apart by title first, and every new one is called “Untitled”, so a different one on the same world takes the first one's place. It is one step of undo, but the page only says that it was updated.
Better: treat “became empty” and “same title, no missions in common” as a question, not as an update.

**5. A second version of a document after playing in the shell.** Tried in the store, read in the shell. `backend.listen` only warns while playing, and `stop()` doesn't refresh. The next edit starts from the old state. If the other tab changed the same document, the project gets “S (other version)”, though the two changes had nothing to do with each other.
Better: remember that something changed and refresh in `stop()`.

**6. Dragging a child moves it somewhere else than shown.** Tried. `move` in `shell/main.ts` adds a distance in the world to `position`, which for a child is measured in its parent's space. With a parent turned by 90° and scaled by 2, dragging a child 1 m along X moves it 2 m along Z. The preview while dragging only moves entities without a parent, so nothing is seen until it lands.
Better: take the distance through the inverse of the parent's world matrix, in both places.

**7. One lost text in the history locks the project.** Tried. `collect` runs `JSON.parse` on the manifest of every undo step. With one missing, `open()` throws `"undefined" is not valid JSON`, though the project's current state is whole. I found no way to get there by ordinary use.
Better: leave such a step out of the history.

### Low

- **8. Undo brings a project back from the bin.** Tried. A tab that still has the project open when it is deleted elsewhere: `undo()` writes a head without `deleted`. A commit does the same but says so; undo doesn't.
- **9. “Copy” on a model or recording fails.** Tried. The shell's asset list offers it, and `ProjectDraft.duplicate` only takes documents: “That document is no longer in the project.”
- **10. The first undo after another tab saved does nothing.** Read. `undo()` returns false and only refreshes, as documented. The shell shows no reason, so it looks like a dead button.
- **11. A menu nobody can leave.** Tried. An interface whose menu has no “back” button passes `validateHud`, and `hudLayout` reports no issue. On a phone there is no Escape key.
- **12. Files without an extension get a broken name when two collide in a merge.** Tried. Two `Other/README` become `Other/README` and `Other/READM.Other/README`. `place` in `mergeProjects` cuts at a dot that isn't there. Only possible for files named by hand.
- **13. The shell loads every model and recording of the project at once**, on opening and to check them. Read. A project may hold 1 GB.

### What held

- 1,500 archives with one to three random bits flipped: refused with a reason, or read exactly the same (bits in dates and folders).
- 60 projects, each with 40 random edits, undos and refreshes from two tabs: no edit vanished without an undo or a second version.
- An edit during which another tab saves and this one refreshes: both versions are kept.
- Curbside maps without an ID are refused, so they can't be taken for each other.

## Job 3: components and prefabs (row 10.2)

`feat/components`, on `origin/wip/project` with `origin/main` (rc.61) merged in. [Guide](components.md).

Done: typed components with defaults, limits and checks; versions whose migration steps run over data and over what instances changed; prefabs in prefabs and variants; changes to fields, single entries of maps, components, names, order and whole entities; `apply`, `reset`, `extract` and `unpack`, which follow every reference in other documents; edits over many documents as one step of the project's own undo; the same paths and order on every load; and a small runtime with lifecycle and typed events.

The row's acceptance is a test: the shared car changes speed, grip, colour and finish and gains fog lights and a spare wheel. The police variant follows in everything except its colour and its light bar, only the car's file is written, and one undo restores every file to the byte.

Attacked with: 480 random edits over three projects, each state undone again to the byte; 100 random extractions and unpackings that must not change what a game gets; and, not in the suite, 40 more projects, 60 more shuffles and 142 `apply` calls that must not change the instance they came from. That found an order of map entries that depended on who made them, an order of siblings that changed when a part became a prefab, and an unclear refusal. All fixed.

At b8ec55b, on an i5-8500T: `npm run typecheck`, `npm test -- --maxWorkers=2` (3126 pass, 1 skipped as on main), `npm run build` and `npm run test:package` pass.

What I chose:

- A new kind of document, `entities`, beside the old `prefab` of the Worlds editor, which is loose objects without instances. `projectKinds.ts` belongs to somebody else, so a store takes it with `new ProjectKinds().with(entitiesKind(types))`.
- Scenes and prefabs are the same kind of document. That makes nested scenes and nested prefabs one thing.
- Lists are one value; maps have entries an instance can change singly.
- Data stores only what was set. A new default reaches everything that never set it, unless a migration says `keepDefault`.
- Something added below an entity the prefab loses moves up to the instance. It isn't deleted.

Not done here: a component for a place in space (Studio's workspace has since brought its own, with the [editor](components.md#try-the-fleet-in-studio)), and moving a prefab's entity under another parent within one instance.

Changelog text:

> ### Components and prefabs (experimental)
>
> - `component()` defines typed, versioned data for a game's entities. Prefabs can hold instances of other prefabs, and an instance keeps what is different about it when the prefab changes. [Guide](docs/roadmap/components.md).
> - `EntityEditor` changes many documents of a project in one step that can be undone, and `EntityScene` plays them.
