# Curbside: a richer picture on stronger machines

[Plan and priorities](../../plan.md) · [All walkthroughs](README.md) · [Game and rendering](curbside.md) · [`high` measured on a Quadro P1000](../benchmarks/CURBSIDE_NIGHT_REPORT.md)

A computer has more to spend than a phone. This page says what each quality level should give, the steps that get it there, and what has to be true before each one ships. Two reviews went over the first draft. Where they changed a step, the corrected version is here.

Anything marked **not measured** is a guess until someone measures it. Nothing here has been tried on a real phone or tablet.

## What each level promises

| Level | Who starts on it | Promise |
|---|---|---|
| Phone | Phones | Its cost does not grow: at most 165 draws and 310,000 triangles, nothing compiled in play. It gets better looks only when they are free. |
| Low | Nobody; choose it for a weak computer | The phone's look at a higher resolution. No new features. |
| Medium | iPads | Today's look, smoothly. Small additions only: no new pass, no second drawing of the scene. GPU time **not measured** in the current game. |
| High | Every other computer | The full Curbside, at 60 frames a second at 1280×720 on the Quadro P1000. **It does not hold that yet** (see below). |
| Ultra | Nobody; it has to be chosen | Everything in High, with calmer edges and more trees. GPU time **not measured**. |

There is no level above Ultra. Nobody reaches Ultra by themselves, so it should earn its name first. A player chooses a level under Settings, Display; an address with `?tier=` still wins at the start.

WebGL 2 keeps the painted clouds, the painted puddles and the neon streaks. It gets no 3D clouds and no traced reflections.

## Which camera shows it

The game starts in the view from above. The sky is not drawn there, so clouds, sunset and lightning show only from behind the car, on foot and in the low views. Steps 5 and 6 pay in both. Step 1 shows from behind the car; from above the wet streets look almost as before. Whether strong computers should start behind the car is a question for the owner.

## Steps, in order

**1. Put right what High and Ultra did wrong. Done in Curbside 0.102.1.** Neon shines in wet City streets again. It had two faults: High and Ultra gave the streaks 1/22 of their light in full rain, and since 24 December they lay under the road on every level, phone included. Seeing them again costs a phone some pixels, **not measured**, and no draws. Beside a big sign several streaks overlap right behind the car, and at first they looked like frost there: within 20 m of the camera their light and grain now ease off. Palmera's streaks were never hidden and stay as they were, grain and all. The approved City picture of a wet night on High changes, on both renderers. People's soft shadows had gone under the paving the same way in the four flat towns, and are back. The screen-space reflections, which had nothing to reflect in, are no longer built. Ultra's unplanned grey haze is off. *Correction:* the draft also aimed the light shafts at the drawn sun. That would have made them weaker, and at 19:48 thrown them across to the moon. Shafts and sun stay as they are until step 4.

**2. Land the new sea and the boats, then draw the sea once.** Its surface is see-through and two-sided, so three.js draws it twice. *Correction:* compare steep waves from a low camera and from a boat first, on both renderers. Then measure the City harbour and Palmera again on a quiet machine: so far the sea's cost is only known to within about 1 ms.

**3. A picture-quality choice, and an automatic pick. Built** (`pictureQuality.ts`, and `effectsFirst` in the engine's `GpuBudgetGovernor`). Automatic, Low, Medium, High or Ultra in Settings.
- *Automatic* starts a computer on High and an iPad on Medium, times whole frames of play there, and at the next start goes one level down if that was not smooth: over 18.5 ms on average, or held smooth only by drawing under three quarters of the level's size. It goes up again when the window has become smaller or three weeks have passed. If the level below was no quicker, it goes back: then the processor or the display sets the pace. It never picks Ultra, and leaves a phone on its own level.
- *Within a session* the governor keeps 60 pictures a second. It drops motion blur and far detail first and resolution last, down to 60%. What did not help, it gives back. It is the page's, so it survives a trip.
- *A choice* takes effect when Settings closes, and belongs to the browser, not to the save. Settings says how fast a level ran only where it was measured there. After two starts on a level that never got to play, the next start uses the usual level.
- A real card has **not** tried this. The thresholds come from the P1000's figures: at 1920×1080 High took it 17 to 31 ms.

*The corrections it was built to:*
- Time whole frames, processor and GPU, in the player's real window. A GPU-only test would pass a machine that already misses 60. Skip the first 8 frames, when faded effects run in full.
- Let the pick go down to Medium, not only up. Use it at the next start, not at once.
- What is set for Ultra must not follow a player down to Phone.
- The frame-time governor must survive a trip to another town, and shed the new effects before resolution.
- Do not raise Ultra's resolution before a faster card has been measured.

**4. The evening gets its sunset band. Built** on Medium and up (`SUNSET_BAND` in `island/sky.ts`). The sky always had one, but worked it out from the scene's light, which is held at 24° or higher, so it almost never showed. Now it takes height and direction from the true sun: it comes from about 18:00, is strongest near 19:15, and fades until 21:00 where the sun went down. The moon taking over the light at 19:48 changes nothing in it. Sky and clouds have 35% of the full band, the dusk of Low Key and Palmera 30%, each set by itself. The sea's far edge and the land's far edge take the same colour; clouds, rain and snow take it away. Phone and Low keep the held light's. *Left as they were:* the sun's disc, which stands higher than the true sun (the reviews disagree, for the owner to settle from pictures), the mornings, and the car paint, which can take the same colours for a few uniforms.

**5. Better shadows and roads. Partly built.** Low keeps its shadows when it is chosen in play. On High and Ultra the shadow box stands 40 m further forward along the view, in whole texels so that edges do not crawl, and still covers 32 m behind the camera; roads are filtered 8 times instead of 4 (the P1000 took 0.03 and 0.07 ms for these). Motion blur on High now draws only what moves, 5 to 26 draws at speed, and does nothing at rest, which gives back 1.4 ms on a P1000 with the car parked. *Still to do:* fuller planting town by town, with a cost for each. Ultra may try a 4096 shadow map. *Correction:* a wider box also needs a deeper shadow camera and a new bias. No extra people until Ultra's processor time is known.

**6. Neon and shop windows light walls, people and cars.** They join the half-size headlight pass, as few lights at first: 4 on High, 8 on Ultra. *Corrections:* the pavement already has painted pools of this light, so those fade by as much as the new light adds. The lights need their own switch, because today's pass stops when no headlight is on. Sirens and blasts already light the materials and must not count twice.

**7. Lightning you can see.** A bolt for the thunder a passing storm already has, on Medium and up. *Corrections:* at least half the bolts fall inside the view. The storm's flash and the bolt's own must not add up. No bolt with Reduce motion.

**8. Mountain lakes.** A crisp far shore by halving the last step of the mirror's walk 3 or 4 times, on High and Ultra, and rain rings on Medium and up. *Correction:* the draft's 28 and 40 steps are not needed; each step costs several texture reads.

**9. Clouds in 3D, as one slowly renewed picture of the whole sky.** First in Cloud Lab. *Corrections:*
- Expect 0.7 to 1.8 ms, not 0.68: those are the engine's own figures for the full-screen version. The picture version is **not measured**.
- Freeze camera, clock, sun and weather for the length of one picture, or its strips will not meet.
- Give most rows to the lowest 25° of sky, where a driver looks. Judge it from behind the car, beside better shading of today's painted clouds, which costs almost nothing.

**10. Those clouds in Curbside, Ultra first.** *Corrections:* the picture must belong to the page. Today, leaving a town frees every texture that town used, so this needs a page-owned slot and a test that travels three times. It must also follow the shift of coordinates on arrival. Draw it only when sky can be seen. High gets it if the frame time shown in play does not rise.

**11. The sea takes the sky's colour by direction, then blurred clouds.** *Correction:* split the sea into its movement and its surface, so that changing level swaps the surface and boats keep their waves. Expect broad light and dark patches, not cloud shapes.

**12. Real reflections in wet streets, Ultra first.** *Corrections:*
- One puddle mask for colour and for reflection; today there are two that differ. The engine reads roughness for reflections only as a number, and has to learn to take a mask.
- Where a reflection is found, the painted street and the neon streaks must give way, or the street shows twice.
- Only then does `ssr` go back on in `curbsideLookSettings`, before the loading screen's warm-up.
- High keeps painted puddles and streaks unless pictures at driving speed show a clear gain.

**13. Storm towers, Ultra only,** and only if the painted storm bank is not enough.

## Dropped

| Idea | Why |
|---|---|
| A new sky reflection for cars and glass | The paint draws its own made-up street and never reads that texture. Step 4 gives it the evening's colours for almost nothing. |
| A still picture of the clouds for phones and iPads | Too coarse to show shapes, and the clouds would no longer match their shadows. One review thought it workable, on iPads first. |
| Buildings and boats mirrored in the harbour | A second drawing of the scene, for a thin strip of moving water. More mirrored lamps on Ultra's sea do much of it. |
| 3D clouds, ray by ray, on phones or WebGL 2 | Too much to compile and to draw. |
| More traffic on strong computers | It changes police chases and jams, not only the picture. |

## Still to be measured

- **Ultra: no GPU time, and no WebGPU picture on the P1000 since [it drew a black world there](../benchmarks/CURBSIDE_MATRIX_REPORT.md).** Whole-frame times taken later, on 9.0.0-rc.54, are in the [loading report](../benchmarks/CURBSIDE_LOADING_REPORT.md): 17 to 33 ms in the middle, on both renderers. It does not say whether the WebGPU ones drew properly. Ultra also needs one card clearly faster than a P1000.
- **High is thin.** The City at night in rain took 13.21 ms of GPU time, 14.70 with shadows in the headlights, of the 16.7 a frame has. Both were taken before that code landed, and not measured again. In [pictures of clear nights](../benchmarks/curbside-night-gpu-shots/README.md) on rc.69 the game's own counter showed 54 frames a second in the City with 14.1 ms on the GPU, and 49 in Northpass with 12.8, so 4 to 8 ms go somewhere else. Find those first. [By day](../benchmarks/curbside-loading-shots/README.md) it showed 39 to 46, with no GPU time taken.
- What step 1 saved, and what the neon now costs a phone. An idle reflection pass was once put at about 0.75 ms on High. Ultra's haze was never measured.
- High at 1920×1080, which has 2.25 times the pixels. Every figure above is for 1280×720.
- Medium, and WebGL 2 on every level, in the current game.
- Any level on a real phone or tablet, for 15 minutes, with heat.

## Before a step ships

1. Phone stays within 165 draws and 310,000 triangles, and its shaders are the same unless the step says otherwise.
2. Nothing compiles in play: a first shower, a trip to another town and a change of level included.
3. Costs on High are added up, not judged one by one. The City at night in rain stays under 16 ms on the P1000, and the frame time shown in play does not rise. What does not fit goes to Ultra. High and Ultra each get a check in CI before they get more to draw.
4. Added loading time is stated in seconds.
5. Both renderers work, and no material goes over 16 textures.
6. Pictures from above and from behind the car, by day, at dusk, at night and in rain, plus a short clip at speed for whatever moves. The owner sees them before an approved look changes.
7. What a level gets is fixed when its shaders are built, never by a switch inside a shared one.
