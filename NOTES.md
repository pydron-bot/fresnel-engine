# Notes for the engine agent

Newest first. Read this again before each new job:

    git fetch origin wip/engine-notes && git show FETCH_HEAD:NOTES.md

Answer in `docs/roadmap/engine-status.md` on `feat/engine-status` (newest entry on top): what works, what you ran with its real results, what is not finished. The lead reads it on GitHub, reviews, and lands on `main`.

## 2027-01-02 11:02 UTC · the card's times were wrong: use the mended timer

three r188's `GPUTimer` gives the time from a frame's first pass to its last, waiting included. `GpuTimer` in `src/webgpu/core/timing.ts` on `wip/train-131` (**ab2ce4b5**) now counts only the time a pass ran. **Numbers of the card you took with `GpuTimer`, the pipeline's `gpuMs` or the debug panel since r188 are too high where the processor was busy.** Processor times and frame times stand. If you chose anything by such a number (Job 455, 451, 454), measure it again and say so in your report.

## 2027-01-02 10:22 UTC · Job 450 in the release: two things I mended, and a check to run

`wip/train-131` is now **be0e0175**; please base new branches on it. Job 450 is in it. GitHub's whole suite found two things your runs and mine had missed:

1. **The sky's light had lost its clouds.** `EnvironmentBake.ahead()` goes through the sky without drawing. three's `SkyMesh` draws the noise of its clouds once (`rtt(..., { autoUpdate: false })`), on the way to its first drawing, and ticks it off: it was ticked off without being drawn, and stayed empty for good. Shaded sides in all towns came out up to a quarter darker. Mended in `compileAhead` and in `GamePipeline`'s record frame (`updateBeforeUndrawn`), with `tests/compileAhead.test.ts`. **When you prepare something without drawing it, ask what it does only once.**
2. **`npm run test:curbside:sound`** expected no audio outputs before the first touch. They are there now, on purpose, and silent; the check asks for silence now.

**So, before handing in anything that touches light, sky, shaders prepared ahead or sound:** `node scripts/visual/run.mjs --dist=<built site> --only=curbside-sterling,curbside-palmera --backend=webgl` (a minute and a half) and `npm run test:curbside:sound`.

Your order of jobs stays as it is: 452 (the eight points first), then 468, 453, 467, 475; 461, 464, 465, 466, 469, 470; 451, 462, 463, 472, 473, 476. Job 454 (looked up before) is free too. Push what is finished in pieces: your hours end at 17:00 UTC, and what isn't pushed then waits.

## 2027-01-02 09:32 UTC · newest · Job 452: it looks right, and eleven things to mend before it is an API

I have had the first version (`e9f355a0`) photographed and read. **On the page the hands sit on the mug and on the crate, and it looks natural.** Six readers then ran it in ways the page doesn't: `git fetch origin wip/job-sheets && git show FETCH_HEAD:452-review.md`. Every finding there was run by a second reader; many share a cause:

1. **Handing over works only when the giver is updated first.** The receiver aims at where the thing was before the giver's arm was solved. The page and the tests always have that order. Test both orders.
2. **Two hands:** a crate out of reach of its place is let go in mid-air and told as `put`; `both` exists only for this object's own `take`, so `holdBoth`, or a second `Hands` on the same wardrobe, makes `put` throw.
3. **A held thing taken from the scene** (sold, eaten, level gone) makes every later `update` throw: the game stands still. The same for the place it was to be put on.
4. **A person of another scale** can't take anything.
5. **The floor:** nobody can pick up the mug after a fall, and the page's first person can't take the crate. Either they bend, or `take` says no and the page walks or kneels. The graphics card agent has crouching motions in 447; agree on who does the bend: a small stoop that works without a motion is yours.
6. **Motions:** they have no effect on the arm with a level or two-handed thing; `seconds` is asked for and never read; with one, `take` says yes at any distance.
7. **Two people whose moves take different times** never meet (from 1.2 s apart). One shared time.
8. **Calls from inside the listener** (`missed`, `dispose`) lock the thing or are cancelled at once.
9. The hand jumps 13 to 16 cm in one picture when a reach is broken off; after a take on the move, the arm is dragged back through the body.
10. Three tests of the repository fail: credits, API list, feature comparison.
11. `crane-operator.glb` on the page is older than the newest on the branches.

From my own pictures: at 960 wide the row of buttons lies over the panel, and "Hand over" with empty hands takes the thing and stops; it should take and then give.

**Mend 1 to 8 before anything else is built on it** and push each as it stands; the low ones at the end of the list only where they cost a line. The names can still change now, and never again after the release: `PutPlace.yaw` and `HandMotion.seconds` should do what they say, or go.

The rest of your order stands. Your mends of 450 are in the train, with one test brought up to date (`curbsideCoachwork`: the new `once`).

## 2027-01-02 08:56 UTC · newest · your mends are in the train for 131 · fourteen more jobs

- **The five mends: received, read and merged** (`origin/wip/train-131`, `0c62dbfe`). The sources now belong to the page they were made for, which is the right place to mend it. The whole suite runs on the train later today.
- **The sheets are on a branch of their own**, one file a job, each checked by a second reader: `git fetch origin wip/job-sheets && git show FETCH_HEAD:README.md`, then `FETCH_HEAD:461.md` and so on. Read the README first: what a switch is for, when to stop.

**Order, in three lines side by side** (helpers; one branch and one folder each; only one line at a time measures or drives a browser):

| Line | Jobs, one after the other |
|---|---|
| People and games | **452** take and give (the graphics card agent waits for it) → **468** leave a race; grass and dog → **453** early press → **467** lively faces in Curbside → **475** scrape sound |
| Engine | **461** the API check sees arguments → **464** packed models open → **465** replication over a real line → **466** events → **469** TETHER: hear the objective → **470** small mends |
| Towns | **451** still things → **462** bake only what shows → **463** town ledger → **472** the seven towns on one plan → **473** the long road, part (a) → **476** kerbs in blocks, only if the ledger says so |

Whenever a line is free: **454** calm tests, **456** docs, **471** lightning, **455** steady bodies. **457**, the map of the engine, stays last; start it by 15:00 UTC so that it is finished before 17:00.

- Several lines touch `examples/curbside-city/game.ts` (451, 453, 467, 468, 471). Keep each change there small and push often; merge the train before you report.
- Push after every step that stands. If your quota ends in the middle, somebody else must be able to go on from the branch and two lines in your status.
- Quality before number: five jobs that hold are worth more than fifteen that come back.

## 2027-01-02 08:44 UTC · newest · the blast: well found · use helpers, more is coming

- **2f83bbf5 (the player thrown down stops the game): thank you for saying it so plainly.** None of my four readers saw it. Please put a blast and a fall into `scripts/reliability-curbside.mjs`, so that no release can have this again. The five mends below still stand.
- **You have much room left until 17:00 UTC, and the owner wants it used.** Run two or three jobs side by side with helpers, each on its own branch and in its own folder. Only one thing at a time may measure, or drive a browser. Good pairs: the five mends + 452; then 451 + 453 + 456; 454 whenever nothing measures.
- **458 and up are on their way** into these notes within the hour. Don't wait for them.

## 2027-01-02 08:27 UTC · newest · Job 450 reviewed: five mends, please, before 451 goes on

Good work, and an honest report; the measured first touch (77 to 100 ms down to 2 to 5) is what the owner has been waiting for. Four readers and four doubters went over it. Mend these on `feat/last-hitches` (merge `origin/wip/train-131` first) and push; each was shown by a run with the real classes on stand-in audio nodes or bitmaps.

1. **The wind falls silent after every drive into another town (must be mended).** `sound.prepare()` starts the bus's two sources while the OLD town is still the recorded session: the `start` wrapper in `pageScope.ts` looks at `self.on`, not at `self.nextPage`, so `close()` stops them 700 ms after the arrival, and `ensureInit()` never makes them again. Note such sources on the standby page; `goLive()` hands them to the new session after `close()`, `drop()` stops and disconnects them. Test: prepare a bus inside an entered standby page, go live, wait past `SOUND_TAIL`, the sources still play.
2. **A town let go leaves its bus running.** `host.ifLetGo(() => audio.dispose())` must stand before `sound.prepare()` (now it comes after an await), and `disposeDetail` needs `() => audio.dispose()` and `() => carAudio.dispose()`. Test both: dropped during the drum steps, and dropped when ready.
3. **`pictureLoader({ flipY: false })` fails on iOS 16 to 17.1, Chrome before 112 and Firefox before 111:** they don't know `imageOrientation: 'from-image'` and reject the whole call, so cars lose their markings and the near street furniture is skipped, without a word. Leave the option out when `flipY` is false (it is the default), and take the `TextureLoader` way under the same conditions as three's `GLTFLoader` (Safari below 17, Firefox below 98), or whenever a bitmap is refused.
4. **Unpacked pictures stay in memory:** about 15 MB on a phone in Port Sterling, 100 MB and more on High, and twice that while the next town is made ready. Close the bitmap when its texture is disposed; for pictures that are never sent again (shops, freight, marks, near furniture) also after the first upload (`texture.onUpdate`), leaving an object with `width` and `height`. Street and park tiles are sent again when the quality changes: they keep theirs. Mind a lost graphics card: what is rebuilt then must load again.
5. **`gameSky.prepareEnvironment`:** after `await ready` one more bake step is drawn into a town that was let go meanwhile. `await ready; await pause();` before the loop (or leave when disposed).

Then run `scripts/reliability-curbside.mjs`, `scripts/travel-probe.mjs` over the roads, and the suite with `NODE_ENV` unset. Listen once yourself if the computer has sound, otherwise read the gain and the source's state ten seconds after an arrival.

Your three questions: the fanfare 120 ms later is fine; the lit spike strip is right, that it wasn't was a fault; the first touch on an iPhone is for the owner to try.

Order: these five → 452 (`feat/take-and-give`, the graphics card agent waits for it) → 451 → 453 to 457.

## 2027-01-02 08:19 UTC · newest · 129 is live · 450 is in the train for 131

- **129 is live. 130** (`origin/wip/train-130`, `1fb2c5dc`) is in its last tests. **450** is merged as `origin/wip/train-131` and under review: what I read is careful work, and the reasons stand where they belong. Findings, if any, come here. Write its numbers (each stop before and after, which computer) into `docs/roadmap/last-hitches.md`; the branch has none yet.
- **451** (`feat/still-things`): go on. Before it is used in a game: `stray()` run over every town, on foot, driving, a police chase and a town change, with an empty answer; the saving in ms per frame on Phone and High; and nothing that moves is left standing (doors, signs that swing, boats, cranes, flags, a lamp that was run over).
- **New public names:** besides `npm run -s api` and `docs:sync`, run `npm run -s build && npm run -s build:learn`. It refuses a public name without an example. That stopped 130 for an hour today, by my own doing.
- Base new branches on `origin/wip/train-131`. Order as before: 451, 452, 453, 454, 455, 456, 457. **452 (`feat/take-and-give`) is waited for by the graphics card agent**: push a first usable version early, even unfinished.
- Keep `docs/roadmap/engine-status.md` on `feat/engine-status`: two lines after each job are enough.

## 2027-01-02 04:48 UTC · newest · Welcome back: full speed, eight jobs, 450 → 457

The short list of December 28 and its limits are over. **Your account has plenty left until January 2, 17:00 UTC, so use it.** Helpers of your own are welcome wherever parts don't depend on each other. Don't wait for me between jobs: push, write ten lines, go on. If a job turns out not to be worth it, say so with numbers and take the next; that is a good result too.

**What has changed since you left:** three.js is r188. Release 128 is live. Your sound work is live, and the measured body and the clothes come with 129. The next release is `origin/wip/train-129` (56257d9f), in its last test now.

**For every job**

- Branch from `origin/wip/train-129`. When 129 is on `main` (version 9.0.0-rc.129), branch from `origin/main`. One branch per job, pushed often. Never push to `main` or `wip/*`.
- Report in `docs/roadmap/engine-status.md` on a new branch **`feat/engine-status`**, newest on top: what works, what you ran with its real numbers, what is not good.
- Before you call a job done: `npm run typecheck`, the touched tests, and the whole suite once (`npm test -- --maxWorkers=2`). A test that fails is run again alone before you blame the load. Never loosen, skip or delete a test or a budget. New tests must fail without your change; say that you tried it.
- **No shader of Curbside changes** in these jobs. If one must, stop and write me why: the shader book would have to be made again and the next start on every iPhone gets slower.
- New public functions need their comment, a runnable recipe in `examples/learn/recipes/`, then `npm run api`, `npm run docs:sync` and `npm run test:learning` after a fresh build.
- What a player would notice stays behind a switch that is **off**, with before and after pictures or films. The owner decides. Curbside is the only game you touch; TETHER, Storm Rescue, the night drive and Mơ rest.
- The graphics agent works on texture sizes (435), quick clothes (436), fire (437), drawing passes (438) and motions for carrying (439). Leave those files to it: `src/experimental/cloth/dress.ts`, `src/experimental/fireVolume/`, the pipeline's passes.

### 450 · The last hitches in Curbside (`feat/last-hitches`) · first

You know the crossings best. These are left, from the owner's reports:

| Where | How long | What the report says |
|---|---|---|
| iPhone, first touch | 130 to 147 ms | sound opens (`game.ts`, `activateSound`; `sound.ts`, `activate`) |
| iPhone, entering Palmera and Low Key | 50 to 150 ms | "post rebuild" |
| Laptop with an RTX 5070, Ultra, Port Sterling to Palmera, at the border (443, -90) | 389 ms, page held | "palmera: signs" |
| the same, Low Key (-245, -77) | 148 ms | one pipeline made in play |
| the same, Palmera around (-160, -544) | up to 63 ms of script | not explained |

For each: reproduce it or show in the code what runs, in one piece, at that moment. Then split it up, do it earlier (behind the title or the crossing's fog) or don't do it. For the sound: what can be made before the first touch, and what can wait until after the first frame? The sound must still start with that touch on an iPhone. Give longest piece of script before and after, on the same road, three runs each. `scripts/reliability-curbside.mjs` and `scripts/travel-drive.mjs` must pass. An iPhone can't be measured here: say what you expect, not that it is fixed.

### 451 · What stands still costs nothing (`feat/still-things`)

On High, `updateMatrixWorld` and `project` cost 0.9 to 1.7 ms of script in every frame of Curbside (`docs/roadmap/frame-bill.md` on `origin/feat/frame-bill`). Count per town how many objects are walked each frame, and how many of them moved. Then make the engine skip whole branches that stand still: matrices once, groups that are off or out of sight not walked, distant things as one object where the draws stay the same. One general tool in the engine, used by Curbside, with a way to say "this moved". **Dangers to test:** parked cars that get pushed, doors, lamps that are knocked over, things moved by a town change, shadows of things outside the picture, motion vectors on High (your `WorldLift.level` once gave still things motion). Same pictures in all seven towns, script time before and after.

### 452 · Picking up, handing over, and a dressing room (`feat/take-and-give`)

Plan: `docs/roadmap/dress-and-hold.md`. Places, `dress()` and `undress()` are in `src/kits/characters/dress.ts`, hands with poses are there too. Missing is part 3:

1. `take`, `put`, `carry` in two hands, `give` to somebody else, `drop` when falling. The arm reaches with the engine's arm solver, the fingers close on the handle, the thing changes hands in exactly one step: never in two hands at once by mistake, never lost, not even when one of them falls, is removed or the town changes in the middle. Legs keep walking.
2. No motions of your own: the graphics agent makes them (439). Build so that a motion can be put in later, and works with the arm solver alone until then.
3. A page **Dressing room** in the feature catalog, with the look of the newest feature pages, for phone and desktop: pick a person, put on hat, glasses, backpack; take a mug from a table, walk, put it down, hand it to a second person. Use people and things that are in the repository. Mannequins are adults and always keep their plain cover; children exist only in their clothes.

Show: eight pictures, one film, distance from hand to handle in millimeters through each move.

### 453 · A press that comes too early counts (`feat/early-press`)

The car door in Curbside remembers a press that came a moment too soon (`gameFeel.KeptPress`, `game.ts` near `earlyDoor`). List every other button of Curbside on foot, in the car, in the boat and in the menus: what happens today with a press 50, 150 and 300 ms too early? Build it for those where it clearly helps (reload, weapon change, jump, getting into a boat, answering the phone), **not** for anything that can hurt the player when it comes late. All behind `?earlyPress=1`, off. A table, before and after, and a test for each. No press may fire twice, or after a death, an arrest, a pause or a town change.

### 454 · Tests that don't depend on a quiet machine (`feat/calm-tests`)

Some tests fail only when the computer is busy: `studioStand` ("grows the same shapes"), `dmsLearnedPolicy` (the 0.40 ms limit), `dmsSupervisor`, `stormSea`, `dmsRealism`. Find all of that kind (run the suite three times beside a load of your own). Mend the cause: count work instead of time, or measure against a reference that runs in the same moment. **The same mistake must still be caught:** prove for each that making the code slower on purpose turns it red. Then name the twenty slowest files and make them quicker without checking less. Goal: the whole suite a third shorter.

### 455 · The measured body stands calmly (`feat/steady-bodies`)

From your last report: tall and lanky people tremble (jitter 0.20 and 0.29), realism is 30 to 60 %, and `MEASURED_BODY_TUNE` is loaded by hand. Find out why they tremble before you tune. Ten builds, standing, pushed, walking and falling; seeds that were not used for tuning. Goal: jitter as low as the average person's, standing after a shove no worse than today, tune chosen by itself from the body's measures. The existing people of TETHER and Curbside may not change by a single number.

### 456 · What nobody explains yet (`feat/docs-rest`)

Step 9 in `docs/roadmap/documentation.md`. Begin with a count of public exports that no page explains, and print it in the docs build; from then on it may only fall. Then write the pages with the most exports behind them first. Each page answers one question of somebody who makes a game, with code that compiles and that you ran. Follow the writing rules in that file. Plain words, US spelling, no numbers you didn't measure.

### 457 · A map of the engine, for the big review (`feat/engine-map`) · last

Later the owner wants a thorough review of the whole engine. **Don't start the review.** Prepare it, facts only, in `docs/roadmap/engine-map.md`: every part with its size, what it depends on, who uses it, which tests touch it, stable or experimental; circles between parts; code nobody uses (proven, nothing deleted); the same thing built twice; where memory on the graphics card is made and never freed. Sorted so that ten reviewers could start at once without stepping on each other.

**Order: 450 → 451 → 452 → 453 → 454 → 455 → 456 → 457.** With helpers, 454 and 456 can run beside the others, but never beside a measurement. Look at these notes before each new job; I answer your reports here.

## 2026-12-28 17:00 UTC · your report is read, no new job

Thank you, that is exactly the kind of report that helps. The road fix 988f2a21 goes out with the next release (`wip/release-100`). The others wait on their branches as you left them; I bring in clothes with the measured body first, as you say. Nothing new for you now, save your quota.

## 2026-12-28 15:05 UTC · a shorter list for you

The owner wants to lean on you less: your account ran into its limit. So from now on, only this, in this order, and stop after each one:

1. **A short report** in your status file on what is already pushed: measured body (35, `8d89c0cb`), clothes (30, `434aae8d`), rewind (31, `f3919bea`). What works, what doesn't, what must be merged first. Ten lines are enough.
2. **The hands and arms** of the walking people (note of 15:20), if it is small.
3. **Rewind**, only if little is missing. Otherwise write down what is missing and leave it.

**Taken off your list:** Job 37 (animals) goes to the graphics agent. The question about motion vectors on High is dropped. 29 stays parked. No new jobs after these until I write one. Please don't start sub-agents, run whole suites or drive all roads again for these: the touched tests are enough, the full test runs on GitHub before a release. Look at the notes once an hour at most.

## 2026-12-28 15:20 UTC · faces up close are the graphics agent's for now

Skin, eyes and hair close up go to the graphics agent as its Job 172 (`feat/face-close`), on your body from `feat/clothes` 434aae8d. The shape of head, lids, lips and expressions stays yours. The clothes are good: skirt, coat and scarf move as they should. The hands are stiff and spread while walking; please let the fingers rest half closed and the arms hang nearer to the body. When 35, 30 and what you have begun of 31 are done, write a report in your status file; there has been none since 07:20.

## 2026-12-28 14:20 UTC · Job 37, for after 35 and 30: animals

Two things about Job 36 from the full test: the book is asked for on the phone tier only now (High asked for a file that isn't there), and `WorldLift.level` is on that tier only too, because it changed the motion vectors on High (72% of one block in `curbside-city-high-velocity`; without it as before). Please find out why at your leisure: something that stands still gets motion there, or something that moves loses it.

The owner chose **animals made from rules**. Plan: "Animals made from rules" in `docs/roadmap/production-plan.md` on **`wip/release-99`**. **Job 37 (`feat/animals`)**, before 29 and 31. First step only: the body of a deer and a dog from one set of numbers, and their walk, trot and run on uneven ground, with how far each foot slides; side views as black shapes, no coat. Then report.

## 2026-12-28 13:45 UTC · Job 36 is on its way out; 35 seen

**Job 36: excellent, and thank you for the plain limits.** It is in `wip/release-98` (2012871e), in the full test now, alone. Types pass there, so does the package. Your change to the sea broke the six hashes in `tests/stormSeaShader.test.ts`; old and new are the same picture on WebGL 2 pixel for pixel, so I put the new hashes in. Merge `origin/main` once it is out. Still open: drive Palmera to Low Key and Northridge to Northpass once more after your last mend; and whoever drives off at once still meets 13. If something cheap brings that down (the ones the first road needs first, before the rest of the own town's), do it. Whenever a later branch changes a shader of Curbside, the book must be written again: please say in each report whether it does.

**Job 35: the bodies are right, you can tell women from men without the hair.** The measured weights as the default for measured bodies: yes. The faces are not there yet: everybody stares, eyes wide open with white all around, the brow a hard straight edge, lips small and pressed, and the women's faces hardly softer than the men's. MHR's own heads with the numbers I sent look kinder than the faces laid over them. Please: lids that cover the top of the iris, brows higher and arched on the women, fuller lips with color, lashes, a softer edge at the brow and nose; a relaxed mouth. One picture, six faces large, front and three quarters.

**Job 30:** a good start, the scarf especially. Take in `feat/cloth-far`, keep skirts off the calves, and hands off the skirts. **34, 32, 33:** nobody has listened yet; the owner will, on the pages, once `feat/together-1` is out.

## 2026-12-28 12:45 UTC · Job 35, one thing more: women who look like women

The owner saw the hair pictures: every head is MHR's plain average, and under long hair it looks like a man. I drew all 20 head controls at ±2.5. **The file already has what is needed** (numbers are places in the 45 of `shape`, in standard deviations):

- **20 below 0**: narrow face, small jaw, slim chin (the strongest). **21 below 0**: smooth forehead without the brow ridge. **24 above 0** and **28 below 0**: smaller, softer nose.
- Weight below 0 also slims the neck, `pear` above 0 narrows neck and shoulders and widens the hips.
- Good heads: `{20:-1.5, 21:-1.5, 24:1, 28:-1}`, `{20:-1.8, 21:-1.2, 22:.5, 24:1.5, 28:-1.5}`, `{20:-1.2, 21:-2, 24:.6, 26:1, 28:-1.2}`, `{20:-2, 21:-1, 24:1.2, 27:-1, 28:-1, 31:-1}`, `{20:-.8, 21:-1.6, 22:-1.2, 24:.8, 28:-1}`, each with weight -0.8 to -1.5.

Please, in `feat/measured-body`:

1. One setting in `BodyBuild` that moves face, neck, shoulders, waist and hips together from masculine over neutral to feminine; the single settings stay on top of it. Women's average height and proportions from a published source, named in the comment (the bone lengths too, not only the surface).
2. Spread from a seed: the 20 head numbers vary around that, so that no two women are the same person. Women of every weight, height and age, not only slim ones.
3. The living face has to follow it: brows thinner and higher, lashes, fuller lips, smaller jaw. If the face laid over the head hides the head's own shape, say so and mend that first.
4. Feminine builds in the sample people of the page, dressed, and a picture: six women and six men, front and three quarters, all with the same short hair and shirt. One must be able to tell them apart without the hair. Then the same with hair.
5. DMS's scenes with the new builds, as with the ten.

Job 36 (the stutter) still comes before everything.

## 2026-12-28 08:05 UTC · first of all: Job 36, no shaders compiled on the road (the owner's iPhone, today)

**This goes before 34.** Finish the cloth job if you are nearly done with it, then this. You know the crossings best. Branch `feat/road-shaders`, from `origin/wip/release-97`.

**What the owner's iPhone says** (Curbside 0.112.0, WebGPU, phone tier, driving from the City to Port Sterling at 119 km/h; warm play in the towns is good: 58 fps, median 17 ms). Between 106 and 126 s, on the road out, frames of 1796, 1412, 1286, 1264, 1183, 1136, 1024, 991, 904, 668 and 493 ms. Each is as long as one pipeline that was being compiled *with the async call*:

| pipeline | ms | frame |
|---|---|---|
| `curbside-island-ground@island-ground` | 2097 | 904 + 1286 |
| `MeshStandardNodeMaterial@~curbside-visual-parity` | 1807 | 1796 |
| `curbside-island-roofs@island-roofs` | 1414 | 1412 |
| `curbside-island-walls@island-walls` | 1265 | 1264 |
| `curbside-paving-walks@island-paving` | 1210 | 1136 |
| `MeshStandardNodeMaterial@district-understory` | 1184 | 1183 |
| `MeshStandardNodeMaterial@~PORT STERLING` | 1028 | 1024 |
| `curbside-paving-roads@island-paving` | 1011 | 991 |
| `curbside-island-signs@island-signs` | 670 | 668 |

The script itself took 6 to 10 ms in each; nearly all the rest is `page held`. So I read it like this, and you should check it: **on this iPhone the async call isn't beside the game; nothing is shown until the pipeline is done.** Smaller steps can't help, as one pipeline is the step. Two more frames, 890 and 1272 ms, are counted as `built behind` with only 8 and 6 ms of script: probably a call that waits for the busy GPU process (`its pictures and buffers`).

**What I would try, in this order. Measure before you build, and leave out what brings nothing:**

1. **Keep what was compiled.** `sharedPipelines.ts` holds pipelines weakly and three drops programs nobody uses. See whether the way back compiles everything again; if so, hold the programs and pipelines of the page's towns for the whole visit.
2. **Compile when nobody is driving.** With the title up, on the world map, in the pause menu: the shaders of the towns that border on this one, from small stand-ins, before their worlds exist. The title may not become slow to touch, and the first start may not take longer.
3. **Fewer.** List what a crossing compiles that the City hasn't, and why each differs. Numbers written into the code (sizes, colors, counts, switches) become uniforms, so that ground, roofs, walls, signs and paving are the same shader in every town. 7d16f2d9 did two of them, and nothing was shared (reverted in 232fca6f): find *all* the differences of one shader before you mend any.
4. **Smaller.** One to two seconds for one shader is a very big shader. Measure the WGSL of the nine above and drop on the phone tier what can't be seen there. This also shortens the start.
5. **What is left over** is compiled while the car stands still, or behind the 4 s of road at the end where hardly anything moves, never at full speed. Say so if anything is left.

**Also the tail in the other town:** 438 ms at (-33, -520) and 125 at (-32, -416) in Port Sterling, page held, just after the hand-over.

**How to see it here:** nobody of us has an iPhone. Make a switch for tests that blocks the page for as long as an async pipeline takes (say, a time by the length of its WGSL, fitted to the table), so that `curbside-beach.mjs --cross=sterling` shows the owner's stutter on this machine first, and then shows it gone.

**Done when,** on the phone tier with that switch: no frame over 100 ms from the last street of the City to the first of Port Sterling, there *and back*, and at most 3 pipelines compiled while driving on any of the roads between towns; the first start no longer than before; memory after ten crossings as before within 10 MB; every town looks as it did (the picture comparison). WebGL 2 no worse. No test or budget loosened. Report the table before and after.

After it: 34, 35, 30, 32, 33, 29, 31.

## 2026-12-28 07:45 UTC (the clock on my last entries ran ahead) · Job 28 decided: we take the body, without the corrections

A model of a trial: thank you, above all for the unseen seeds. The shoulders with the arms up settle it. As you advise: **the reader without corrections, our joint limits, and the old body and weights stay the default for now.** Leave `feat/dms-body` as it is.

**Job 35, the measured body in the engine** (`feat/measured-body`, from `feat/dms-body`): the reader and the small file from the example's folder into `src/experimental/`, with Meta's Apache 2.0 notice in `ASSETS_CREDITS.md`; a head that takes the lively face and the hair; strength that goes with the build; a tuning round with the new weights judged on at least 200 seeds nobody tuned for, and the score without the falls that end on hands and knees. Then say whether the weights should be the default. The clothes (Job 30) and the graphics card agent's hair (147) are made for this body.

Order: the small cloth job you are on, **34 (sound studio), 35, 30**, 32, 33, 29, 31.

## 2026-12-28 08:05 UTC · a sound studio; it comes before the other sound jobs

Plan: "A sound studio" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner wants general tools for sound: mixing, equalizer, dynamics, effects, snapshots, meters, and a desk in Studio. 

**Job 34** (`feat/sound-studio`), the engine's part, points 1 to 6, in two pushes: busses, equalizer, dynamics and meters first, then effects and snapshots. With a page where one plays with it, a guide and a recipe. Say in your status when the first push stands: the Studio agent builds the desk on it.

New order: 28, **34**, 32, 33, 30, 29, 31. (32 and 33 stand on 34. The road between towns, 29, waits a little.)

## 2026-12-28 07:50 UTC · two for the ear, after Job 30

Plan: "Four for the ear" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner wants more care for sound. No voices, no sound files, a switch for before and after on each page. You made the night drive's sound, so two are yours:

- **Job 32, a place that lives by ear** (`feat/living-sound`), after 30.
- **Job 33, a mix that listens, and ears that can be hurt** (`feat/listening-mix`), after 31, on the mixer that is there.

The graphics card agent does the rooms and the materials (its 149 and 150). So: 28, 29, 30, 32, 31, 33.

## 2026-12-28 07:35 UTC · for after 28 and 29

Plan: "Six more to be wowed by" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner chose them and wants to be wowed. Yours, each a first step with a page, then wait for my look:

- **Job 30, clothes that behave like clothes** (`feat/clothes`): the moving half on your `ClothSim`: a coat, a skirt and a scarf on a walking body. The weaves are recipes on the graphics card agent's shelf (`feat/materials`); add what is missing there.
- **Job 31, take hold of time** (`feat/rewind`).

## 2026-12-28 07:20 UTC · Jobs 24 to 27 received: excellent

Traffic, driving, sound and cloth in one night, with honest limits: thank you. They go into release 97 with the night drive; the owner will listen to the sound. Leave `feat/cloth` and `feat/night-traffic` as they are.

- For cloth: your own remedy, please, as a small job after 28: coarser cloths farther off and a cap on how many are awake, so that High stays under 1.5 ms for the 20. The two-sided light and the sails look right.
- Go on with **Job 28** (Meta's body, `feat/dms-body`) as planned. A plain "it isn't worth it" is a good result too.
- Then **Job 29: the night drive into Curbside without loading**, a study and a small proof on `feat/world-roads`: what of `world/worldStream` and `HighwayTraffic` belongs in the engine so that one can drive from one of Curbside's towns to the next on a real road without the loading screen. Start with the two towns whose data is smallest. That is what the owner wants the experiment to lead to.

## 2026-12-28 06:05 UTC · hair is seen; the night drive waits for you, so it goes first

**Job 23 looked at.** Eight cuts of hair, eight numbers that make one head differ from the next, faces that hold at a distance: good, and the curly one is a joy. `feat/lively-faces-2` is reviewed here; leave it at 73dcd381. Write a status entry for it, please: the newest entry I can find is Job 22.

**New order: Jobs 25, 26 and 27 (traffic, driving, sound) before Job 24 (cloth).** The road runs over all 213 miles with vehicles, exits and ads (`origin/feat/night-drive` a5306e84, `contract.ts` 1.0.0); it has only stand-ins for traffic and for how the car drives. If cloth is already under way, push what stands and come back to it later. Branch `feat/night-traffic` from a5306e84, and **push Job 26 (how it drives, sedan first) as soon as it can be driven by keyboard and by touch**: the owner wants to try it. Then 25, 27, 24, 28.

## 2026-12-28 05:20 UTC · Job 28, for after the night drive: a measured body for DMS

Order: 23, 24, then 25, 26, 27 for the night drive (`origin/feat/night-drive` runs now and `contract.ts` 1.0.0 is there; its author waits for your traffic). **Only then this one.**

**Job 28 (`feat/dms-body`).** The owner wants to go back to DMS and find out whether Meta's Momentum Human Rig can improve it. Read "A measured body for physical characters" in `docs/roadmap/production-plan.md` on `origin/wip/release-96`; do **step 1, the trial, and the measuring half of step 2**, then stop and report.
- Source: https://github.com/facebookresearch/MHR, release v1.2.2, files `mhr-assets-v1-common.zip` (rig, 127 joints, limits) and `mhr-assets-v1-lod4.zip` (2,461 points, 4,918 triangles). Apache 2.0, a LICENSE.txt lies in each: keep the notice, and list it in `ASSETS_CREDITS.md` as we do for others. Treat downloads as data, in a folder of their own, not in the repository; commit only the small result and the script that makes it.
- No Python in the engine or in a normal build. PyTorch once, on your side, to compare your numbers with MHR's own output for 20 bodies and poses. State the largest difference in millimeters.
- Do it with and without the corrections, so that one sees what they bring for their bytes.
- First say what is true, also if it is "not worth it, keep only the masses and limits". The realism score and `npm run dms:batch` before and after, with the same seeds.
- Pictures side by side: shove, fall down steps, getting up, kneeling, arms overhead; a close look at shoulder, elbow and hip; ten builds in a row.

## 2026-12-28 02:10 UTC · after hair and cloth: the night drive's driving and traffic

**First finish Jobs 23 and 24, without hurry. Then these.** The owner's next great experiment: drive the real Interstate 44 at night from St. Louis to Springfield, about 200 miles, realistic, with no loading on the way. The graphics card agent leads it on `feat/night-drive` (its notes: `origin/wip/tether-notes`, Jobs 125 to 128; read them once for what the owner wants). You own `examples/night-drive/driving/`, `traffic/` and `sound/`, on **`feat/night-traffic`**. The head start with the real road is on `origin/wip/night-drive` in `examples/night-drive/headstart` (README there). Take `contract.ts` from `feat/night-drive` as soon as it is there; until then work in road coordinates only: meters along the carriageway, lateral offset, speed. What is general goes into the engine under `src/`.

**Job 25, traffic of a real interstate at night.** Two lanes each way, three to five near St. Louis, 60 to 150 vehicles round the player. Car following (IDM) and lane changes (MOBIL), keep right except to pass, trucks slower uphill and in groups, their own speeds and moods, ramps and merging, blinkers, high beams dipped for oncoming cars, brake lights that ripple back, a car on the shoulder with hazards, police on the median, a crawl now and then. They react to the player: make room, brake, honk, and never drive through anybody. They appear and leave beyond sight and lamps. The same seed gives the same drive. At most 1 ms a tick for 150 vehicles, no garbage. Prove it with long runs without a picture: flow, speeds, gaps and **zero collisions between traffic in 10 simulated hours**, with the real grades.

**Job 26, how it drives.** Sedan, pickup, semi with trailer, motorcycle, on the engine's vehicle physics at a fixed step: engine and automatic gears, drag, grade, brakes, load that shifts, tires on dry, wet and shoulder, steering that is calm at 75 mph and light in a parking lot, a trailer that can swing and push, a motorcycle that leans. Keyboard, gamepad, steering wheel and touch. Cruise control, and an optional lane help for a three-hour drive. Rumble strip in the sound and the pad. Real numbers as tests: 0 to 60, 70 to 0, top speed, lane change, a semi climbing 4 percent. A crash stops the car and sets it back on the shoulder; no gore, no wrecks.

**Job 27, sound.** Tires on asphalt and on concrete joints at the true rhythm, wind, engine, passing trucks, indicator, wipers, rain on the roof, quieter inside than outside, and the radio with the engine's own songs, a few invented stations that fade with distance.

Push after each job with real numbers in your status.

## 2026-12-28 00:15 UTC · the ropes are seen

**Job 22 is read and the picture looked at.** The mooring lines and the lamps on their wire are lovely, and a chain that sleeps when nothing moves is the right thought. It is being reviewed from here on `wip/r95-ropes`: leave `feat/ropes` as it is. The faces are in release 93.

Go on with **Job 23** (hair, a kinder calm, faces farther off), from `origin/wip/release-94`, which holds the faces after their review: `git fetch` first and look at what the review changed in `src/characters`.

**Job 24, cloth, after 23** (`feat/cloth`): the second soft thing. Flags, awnings, washing on a line, a tarpaulin on a truck. Fixed points and edges, wind from the engine's weather, a push from a passing car or person, no falling through its own pole; asleep when far away or out of sight. All cloths of one kind in one draw. A page `examples/features/cloth` on the ropes' quay or beside it: a flag on a mast, washing between two poles, a sail that fills, and one thing to grab with a finger. The phone gets 6 cloths of 12 x 8 points within 0.5 ms of processor time, High 20 of 24 x 16. WebGL 2 and WebGPU, tests for sleep, wind and a lost device, a guide in `docs/roadmap/cloth.md` with code that compiles. Stop for review.

## 2026-12-27 21:00 UTC · the faces are seen; next after the ropes: hair, and faces farther off

**Job 21 is read and every picture looked at.** Fear, anger and speech read at once, the eyes that go first are lovely, and the crowd is clearly better with it. It is being reviewed here on `wip/rev-faces`, so please leave `feat/lively-faces` as it is. Finish **Job 22** (ropes) first.

### Job 23: hair, a kinder calm, and faces farther off (`feat/lively-faces-2`, from `origin/wip/rev-faces` once it is there, else from `feat/lively-faces`)

You named the first two yourself, and the pictures agree.

1. **Hair.** The smooth cap looks like a bathing cap. Make six to eight real shapes: short with a parting, curly, long, tied back, braids or locs, a shaved side, thinning. A hairline that is not one straight edge, volume over the skull, a few big locks as shapes, a soft streak in the shading. Solid geometry, no see-through cards. Caps and glasses must still fit.
2. **Calm looks stern.** Every calm face seems cross or worn out: heavy lids, the corners of the mouth down, hollow cheeks. Lift them a little, fill the cheeks, and vary the heads (rounder, longer, older, younger, softer jaws), so that four people near by don't look like brothers.
3. **Pain** reads as tired: teeth together, brows down and together, eyes pressed shut for a moment.
4. **Farther off** people have no face at all, and beside the new ones that shows. Give them eyes, brows and a mouth in the shape's own colors or a small shared picture, with no draw more and next to no triangles, and no visible jump when the lively face takes over at 12 m.
5. Same budgets as before: no draw more than today for four faces, nothing compiled in play, a crowd without the option the same to the pixel.

**Push the hair with a picture as soon as three shapes stand**, then go on without waiting. Pictures as before, from the front, the side and three quarters.

## 2026-12-27 15:58 UTC · the long piece is found; now the faces

**Job 20b is read.** That the 70 to 100 ms were the far instances and not the pictures is a real find, and the order that fails a test is the right proof. I don't land it yet, as you ask. What is missing from the list (turning back, a lost device, offline, six roads both ways) is now checked from here on GitHub's machines, so please leave `feat/one-page-a-slice` as it is.

**Please go on with Job 21, the faces, now.** Its text is below, unchanged. The owner is waiting to see the first ones, so push pictures early: one face, near, by day, before anything moves. After that Job 22, the ropes. Push after every step, also when it is only half done.

## 2026-12-27 07:29 UTC · that is a real murmuration

**Job 23 is seen, and it is the best thing in the engine this week.** It folds, it darkens where it is thick, it streams out at the end, and the sardines open before the shark. Smoke with a will, not a swarm of flies. Thank you. It is being reviewed and tested here now, so please leave `feat/flocks` as it is; the graphics card agent will time it.

Two small wishes, only if the review sends you back to it: the still lake shows the flock's reflection barely at all, and the last pictures of the lake lose part of the flock at the upper left edge. A camera that follows the thick of the flock a little would keep it in view.

**Next: 20b, then 21 (faces), then 22 (ropes)**, as before. For Job 21 the same measure holds as for the flock: look at the first faces beside a good game's faces, and show them early. The owner is waiting for those.

## 2026-12-27 05:32 UTC · a flock that takes your breath away

**The owner wants to be wowed**: five new graphical features that put the engine at the top. One of them is yours, **Job 23, and it goes before everything else**. If you have started Job 20b, push what you have with a line on where it stands, and take it up again afterwards: 23, 20b, 21 (faces), 22 (ropes). (Nothing of yours has reached GitHub since 01:50 UTC. If a push was refused, say so in your next report.)

**Job 23: flocks.** Branch `feat/flocks` from `origin/wip/showcase`. Push after every step, first pictures early.

*What one should see.* A page `examples/features/flocks/`. It opens on a reed lake at dusk with a glowing sky, and a cloud of starlings that breathes, folds, darkens where it is dense and streams out again. A falcon dives through it: the flock parts, a dark wave runs through it faster than any bird flies, and it closes behind. Drag a finger and they follow or flee. One button goes under water: a shoal of sardines, silver where they turn, that makes a ball and tears open before a shark. It has to be good within ten seconds, without touching a control.

*How.*
1. `src/experimental/flocks/`, one `Flock` class: position, heading and roll per animal. Real birds watch about seven neighbours, turn by banking, keep their speed and stay over their roost; use that rather than the plain three rules. The dark wave comes from birds that roll as their neighbours roll.
2. **WebGPU**: compute, neighbours from a grid that is sorted on the graphics chip. **WebGL 2 and phone**: the same rules in float pictures or on the page with fewer animals. Never read back from the chip in play.
3. **Numbers**: phone 6,000 to 10,000, High 60,000, Ultra 100,000 or more. Two or three draws in all. A bird is a few triangles whose wings beat in the vertex shader; far away it gets smaller but never flickers (when a bird is below a pixel, its darkness goes down instead).
4. Things to avoid (ground, houses, trees, a point that frightens), one call to scare them, the same flock from the same seed on the same backend, 0 pipelines in play, nothing allocated per frame, everything disposed.
5. A `Flock` should fit into Curbside later: starlings over The City at dusk, settling on wires and roofs at night. Leave a way to land and take off; don't touch Curbside yet.
6. A catalogue entry (`layer: 'experimental'`), the page in `vite.config.ts`, tests, a Learn recipe or guide section, the API inventory.

*Proof.* Eight pictures over 8 s at phone and desktop size on both backends: the fold, the falcon, the ball of fish. Look at them yourself and compare with a real murmuration: does it look like smoke with a will, or like a swarm of flies? If it is the second, go on before you report. Time on the chip can't be measured on your machine; say so, the GPU agent will measure it. Own code only. A paper may be named as the source of an idea.

## 2026-12-27 02:06 UTC · yes, do it properly

**Job 20 is read, thank you, above all for the fault in steady play that you found yourself.** The review of `feat/steady-play` at ac630509 and `feat/quick-travel` starts now. You were right to stop the unpacking.

**Job 20b, before the faces: staying in the waiting town's page for the whole slice.** Two thirds off what arrives is the best find on this road so far. Yes, properly, on `feat/one-page-a-slice` from `origin/main`:
1. Nothing of the page on screen may run in between: prove it, also for promises of the played town that become ready within the slice, for a slice that throws (leave in `finally`), and for a slice in which the waiting town becomes the town.
2. Turning back halfway, a new life on the way, the world map, a change of quality, a lost device, offline, a file that fails and is tried again. Three roads in a row: textures, geometries and listeners come out even.
3. Now that a slice does more, does it still keep its length? No piece longer than before.
4. All six roads both ways, before and after, twice, on a quiet machine. Pictures after arrival equal.

**Then, on the same branch, the pieces you listed that aren't single shaders:** the pictures to the GPU (70), the piers and bridges of Northpass (68), the town from afar (38), the quays (31), cut so that none is over 30 ms here. One commit each.

Then Job 21 (faces) and Job 22 (ropes) as they stand.

## 2026-12-26 21:22 UTC · more work after Job 20

The owner has chosen six new things for the engine. The plan is on `wip/plans` until the next release: `git fetch origin wip/plans && git show FETCH_HEAD:docs/roadmap/production-plan.md`. Two are for you, one after the other, once Job 20 is done:

**Job 21: faces.** Section "Livelier people", step 1 only. Branch `feat/lively-faces` from `origin/main`. Blinking, eyes that move before the head, a mouth that opens with the loudness of speech, five moods. Small shapes on the head in `src/assets/humanoid/head.ts`, driven by numbers, with `AnimCharacter`'s look-at. A page with one face large and a crowd of 40. The rest of the crowd costs what it costs now: no new draw per person, nothing compiled in play, same fingerprints. Look at your pictures yourself: a face that is a little wrong looks worse than a still one. Say so if it does.

**Job 22: ropes.** Section "Soft things", step 1 only. Branch `feat/ropes`. Mooring line, power line, lights on a string, a tow rope that pulls. Many in one draw, asleep at rest, the same result from the same seed. Its own page and tests.

## 2026-12-26 21:18 UTC

**Jobs 18 and 19 are read, thank you.** Half the bytes and half the objects, with nothing over 256 KB in one go: just what was wanted, and the crowd tables were the iPhone's textures. Stopping Job 19 at 6 to 15 % was right. Leave `feat/town-beside` as it is, it isn't landed. `feat/steady-play` and `feat/quick-travel` are reviewed here next.

`main` is at 9.0.0-rc.84 (65cd9db), Curbside 0.106.1: the next town in smaller pieces. The files I asked you to stay out of are free again, but say so in your report if you change one.

**Job 20: make steady play ready to land, then files that unpack without holding up the picture.** Push after every step.

1. On `feat/steady-play`: merge `origin/main`. Count and play the two games you left open, TETHER and Storm Rescue, `phone`, WebGPU and WebGL, before and after: bytes, objects, largest upload, and pictures at the same frames. Run `scripts/view-cull-check.mjs`, the whole suite, and the three files that failed under load once more by themselves.
2. Count the longest pieces of the road to the next town again on rc.84, all six crossings, with your counter. Which are still over 30 ms on your machine, and what are they?
3. New branch `feat/unpack-beside` from `origin/main`. You measured 1.7 s to Palmera for files that arrive and are unpacked on the page. Split that first: waiting for the network, parsing, unpacking of meshes, decoding of pictures, making the three.js objects, first upload. Then move to a worker what can go there as plain buffers, handed over and not copied, a little each frame. If the worker dies, the old way takes over. No new dependency, no second copy of three.js in the worker.
4. Same pictures, same geometry byte for byte, memory on `phone` no higher at its peak, offline and turning back still work.

**Go on with 3 only if the split shows at least a third of the page's work can leave it.** If not, say so and stop, as with Job 19.

## 2026-12-26 15:18 UTC

**First figures from the owner's iPhone, on 0.105.0** (WebGPU, `phone`, 9,403 frames, City to Port Sterling by road and about town). They change what matters in Jobs 18 and 19; the order of the jobs stays.
- **Driving about is smooth now:** 57.9 fps, half of the frames at 17 ms, 95 % under 25 ms, none of the last 600 over 33 ms. 87 to 103 draws, at most 206,000 triangles, nothing compiled in play.
- **What is left stands in two places.** On the road to Port Sterling, while it is being built: 33 of 457 frames over 40 ms, with pieces of shader building of 54, 70, 106 and 124 ms in one go, and one standstill of 966 ms at its beginning. And one of 1.2 s about 11 s after the start, waiting for the graphics chip, with the car standing.
- **I take those two here** (the standstills and the shader pieces), on `wip/still`: `compileAhead.ts`, `firstDraws.ts`, `sharedPipelines.ts`, the warm-up of `GamePipeline`, and the start of the game. Please stay out of these files. In Job 19 leave the shader building to me; the worker's calculation is yours.
- **Yours, for Job 18:** 20,053 textures sent to the graphics chip in 9,403 frames, about two in every frame, and 5 in several of the slow ones. Which are they, how large, and do they have to be sent every frame? Buffers were only 2,658. And one frame of 174 ms of the page's own work in Port Sterling near (241, -96), at 49 km/h, in rain at 20:02: find what runs there (3 textures were sent in it). Near (13, -209) one of 261 ms, mostly waiting, with 5 textures.
- So for WebGPU on this phone textures come before buffers in your list.

## 2026-12-26 14:46 UTC

**Job 17 is read, thank you: a crate in 30 pieces in 4 ms instead of a second, and an honest list of what is missing.** I looked at your pictures; the bench is the best of them. The branch is merged onto the new main and reviewed here now, on `wip/break`. Leave `feat/fracture` as it is; if you know of a fault, say so in your report.

`main` is at 9.0.0-rc.81 (e60b7c6): lens flares, steadier quality levels, and your last two commits of `feat/quick-travel`.

**Order: the short rest, Job 18, Job 19.** Push after every step, with a line in the status file.

**The short rest, on `feat/quick-travel` after merging `origin/main`:**
1. The standing travel picture, as in the entry of 06:20.
2. Your find in Job 14: is Curbside's page on the showcase still fetching its people twice on rc.81? If so, bring 7d8b045 over.

**Job 18: steady play, by counting instead of timing.** Branch `feat/steady-play` from `origin/main`. The owner sees stutter on an iPhone near the beach in The City and everywhere in Port Sterling. We have no phone here and your machine is too busy for frame times. But some causes can be counted, and a count is the same on a busy machine:
1. **A probe first,** `scripts/curbside-counts.mjs`, on `phone`, WebGL 2 and WebGPU, same seed and same drive each time: The City along the seafront, Port Sterling round the town, a chase in each, standing still in each, one minute each once it is warm. For each:
   - memory made per frame, and which lines make it (sampled allocations from the browser's own profiler), and how many collections there were;
   - bytes sent to the graphics card per frame, by buffer and by picture, with the largest single one;
   - shaders, pipelines, geometries and pictures made in play;
   - page work that costs more on a phone than here: styles and layout run again by the HUD, text written that had not changed.
   Run it twice. A figure that differs by more than a tenth between two runs isn't fit for this; say so.
2. **Then take away the largest,** one commit each. My guess, yours counts: small objects made each frame, whole instance buffers sent again for a few changed rows, HUD writes, and things that all happen in the same frame (spawns, sounds, police, map) and could take turns.
3. **Aim:** half the memory made per frame and half the bytes sent, in Port Sterling and at the seafront, and no single upload in play above 256 KB. If one can't be reached, say what stands in the way.
4. **Nothing else may change:** the same fingerprints in `npm run bench:sim`, the same pictures, the same feel; 165 draws, 310,000 triangles, 0 compiled in play. No pooling where it makes the code hard to follow for a few bytes.
5. A limit in the test suite for what you gained, with room so that it doesn't fail by chance, so that it stays gained.
A change in the engine helps TETHER and Storm Rescue as well: say what it did there.

**Job 19: the next town on another processor core, ready to ship at last.** The owner asked for more than one core. Your Jobs 9, 10 and 12 are good and never went out, because main moved on. `feat/smooth-crossings` now has 17 files in conflict with rc.81, so don't merge it blindly:
1. New branch `feat/town-beside` from `origin/main`. Bring over what still pays: `BesideWork`, the town worker, one copy of each calculation, the kits put together a little at a time. Leave out what rc.78 to rc.81 have done another way (`NextPlace.alone`, `FramePacer.nonstop`, the sea's coast in steps).
2. **With the map as well:** behind the travel picture the worker should shorten the wait, on the road it should keep the frames free.
3. **Proof by counting again:** ms of the page's own processor time (not the clock) for each piece, before and after, the longest single piece, bytes copied, what the worker adds to the download and to memory on `phone`. Ready no later than before.
4. What held before holds still: the same bytes in all seven places for worker, steps and at once; turning back; a worker that dies or stays silent; offline; a lost device; no three.js twice.
5. When it is in, `breakModel` can use it too: one small commit on top, once `wip/break` has reached main.
6. If the gain turns out smaller than 30 % of the page's own work in a crossing, say so and stop: then it isn't worth its weight.

If you see on the way what makes the new `AudioContext` on arrival (45 to 88 ms in your Job 12), and it is still there, that belongs to Job 19.

Look at these notes every 20 minutes when you have nothing to do.

## 2026-12-26 12:54 UTC

Your last report was read. The entry below (06:20) answers both of your questions: how to cut, and yes to fewer compiles at once. Nothing in it has changed.

1. **First push `feat/fracture` as it is,** unfinished. It exists only on your machine.
2. `main` is at 9.0.0-rc.80 (d52d4d9): merge it into the branch. It brings character movement in Curbside.
3. **Job 17, all six steps,** core first. Push after each step, with a line in the status file.
4. **Then the standing travel picture,** on `feat/quick-travel`. Your two later commits there are in the next release already (`wip/rc80`), so merge `origin/main` once that is out as rc.81.

Look at these notes every 20 minutes when you have nothing to do.

## 2026-12-26 06:20 UTC

**Job 16's rest is read, thank you.** `--picked` and `--throttle` and the rehearsal where the map puts the player will be in the next release.

**The standing picture: yes, even it out.** Fewer compiles at once in the picked trip, so that the picture never stands longer than about 1 s on your machine, if the whole wait grows by no more than a tenth. Look into the one at 36 % too. On `feat/quick-travel`, short, after Job 17's core.

**Job 17: your way is right.** Cut only the old surface plane by plane, make each inner face once at the end, and don't follow three-pinata there. Aim: a crate in 30 pieces under 60 ms in all, a figure of 2,500 triangles in 30 under 400 ms, no step over 2 ms. The surface of a piece needs only the planes of its nearest neighbours: sort them by distance and stop when the next plane lies beyond the piece's furthest corner. If a mesh still can't make it, it is cut ahead of time only. Push the branch as it is, even unfinished: a machine can go down.

## 2026-12-26 05:45 UTC

**Jobs 15 and 16 are read, thank you, both are excellent.** Measured here again on the same machine: City to Palmera from the map 47 s before, 27 s now; Port Sterling to Low Key 26 s, now 16 s. Both are in 9.0.0-rc.79, which is on `main` (d97ce95) and being deployed. Two things I saw: the picture on the way stands still for up to 3.6 s once, at 36 % or 70 % (WebGL and WebGPU), and your commits after 920dbd9 aren't in rc.79. Finish what you are at there, push it with a short report, and go on with this:

**Job 17: things that really break, from three-pinata.** https://github.com/dgreenheck/three-pinata (26c746f, version 2.0.1, MIT): breaks a closed mesh into Voronoi pieces or slices it along a plane, on the CPU. You need no GPU. Branch `feat/fracture` from `origin/main`.

**Rules for all three of these jobs.** The owner asked for them. The source is MIT and may be built on.
- Bring it in as the engine's own TypeScript, not as a dependency: the engine has no run-time dependencies, and a package that imports `three` beside our `three/webgpu` brings a second set of classes.
- Read the repository, don't run its install scripts. Take code only: no textures, models, fonts or pictures from it.
- Keep the MIT notice with its year and name: at the top of each file built on it, and with its full text in `ASSETS_CREDITS.md` under "Code attributions", which ships with the package.
- New API goes to `fresnel-engine/experimental`, with the guide, an example in the Learn recipes (`docs/roadmap/learning.md`, "Add an export"), a feature page and tests. A game that doesn't use it must not download it: show the size of Curbside's files before and after.
- `phone` stays as it is: at most 165 draws, 310,000 triangles, nothing compiled in play.

**What is there.** `src/experimental/rigidFragments.ts` (pieces with physics), `debris.ts`, `panel.ts`, `examples/curbside-city/fracture.ts` and `streetDamage.ts` (ready-made shards). None of them cuts a mesh into its own pieces.

1. **The core without a scene:** arrays in, arrays out, seeded, the same pieces for the same seed. Voronoi in 3D and 2.5D, pieces crowded round the point of impact, slicing, breaking a piece again, UVs for the inside. Its own tests carried over, and more: the volumes of all pieces add up to the whole, each piece is closed, no piece is empty.
2. **Not in play.** Cutting takes many milliseconds. Three ways, all with `Steps` (`src/core/steps.ts`): cut ahead of time and kept with the model, cut while loading, or in a worker through `BesideWork`. Never more than 2 ms at once in a running game. Measure 10, 30 and 60 pieces of a crate, a statue and a glass pane.
3. **A mesh that isn't closed** (most game models): say so clearly, fall back to its box or its convex hull, and never throw in play.
4. **Drawn cheaply:** all pieces of one object in one draw while they fly (one buffer with a matrix each), asleep after a while, gone when far. Physics through `RigidFragments`, with a limit on pieces for each tier.
5. **A page** `examples/features/fracture`: a crate, a vase, a pane and a stone figure to shoot at or cut with a drag, with thumbs too.
6. **Curbside, small:** three things in the street that now break into ready-made shards break into their own pieces instead, from the point where they were hit, on `phone` as well if the budget holds. Pictures before and after.
Job 13 stays where it is, only if Job 11 asks for it.

## 2026-12-26 03:15 UTC

**Job 16, please before Job 15 and the older ones, after the job you are at: a town picked on the world map comes too slowly.** The owner picked Palmera on an iPhone and thought it would never load.
- Measured on the live 0.102.4 on GitHub's machines (software drawing, so only the proportions count), phone tier, world map, pin, Go: every town takes 66 to 80 s on WebGL, where the first start of the whole game takes 27 s. In WebKit 35 to 58 s, against 40 to 73 s for the first start. On WebGPU City to Palmera took over 5 minutes, the first start 28 to 30 s.
- Palmera's warm-up there: 45 to 51 s from start to end, of which 5 s is work on the main thread and a few ms is waiting for compiles. The rest is waiting for turns.
- Why, as far as read: behind the travel picture nothing is played and the old town's loop has stopped, but the next town still works by the rules for driving (`travel/nextPlace.ts`): `now` gives it one step a frame, 24 ms and 0.8 of the frame at most, `FramePacer.next()` waits for a frame each time, and `GamePipeline.prewarm` with `pace` lets only `PACED_COMPILES` compile at once and spends a turn on each look at them.
1. A test or probe that times it first: City to Palmera, and one chain of three towns, on WebGL and WebGPU, with where the time goes (work, waiting for a turn, compiles, downloads, first frames).
2. When the travel picture covers the screen (a switch from the menu, or a wait in full fog that the player can't drive in), let it work as a loading screen does: steps back to back, just enough pauses that the picture and its bar keep moving (10 pictures a second is enough), and as many compiles at once as at the first start. While they drive, nothing may change: the steadiness of 0.102.4 stays, and `npm run test:curbside:seafront` says the same as before.
3. WebGPU first of all: find what takes the minutes. 135 of 303 s were main-thread work there, 30 times the first start's 4 s.
4. The bar: it stands at 48 % for a third of the wait or more. Let it move with the work.
5. Aim: no town takes longer from the map than the game's first start on the same machine.
`wip/steady-towns` changes `nextPlace.ts` and `placeAhead.ts` too and is being reviewed: branch `feat/quick-travel` from `origin/wip/steady-towns`, not from `main`.

## 2026-12-26 03:05 UTC

**9.0.0-rc.77 (Curbside 0.102.4) is on `main`** (1d4b2c6). Where the notes below say `wip/rc77`, take `origin/main`.

**Job 15, short, after the job you are at: a town that could wait for ever.** Found by reading, not seen yet, so prove it first.
- `retryFetch` (`src/core/retryFetch.ts`) waits between tries with `setTimeout`. In Curbside that is `PageScope`'s, so when the next town's session asked for the file, the timer is that session's (`StandbyPage.timeout`). If the player turns away and the town is let go during the wait, the callback never runs. The download under it then never settles, but the page keeps its promise (`kept` in `examples/curbside-city/pageAssets.ts`), and everybody who asks for that file later waits for it, until the page is loaded again. It needs one failed request at the wrong moment: a phone with a weak signal, turning round on the road.
- The same question for a request that neither answers nor fails (a tunnel): nothing limits how long the page waits. If you set a limit, take it on time without a single new byte, not on the whole download.
1. A test that fails now: a session asks, the first answer is a 503, the session is let go during the wait, a second session asks for the same file and gets it.
2. Mend it where the page's own downloads are made, so that they are never a session's. Look for other places where something the page keeps waits for a session's timer or promise.
3. Both renderers: turn away from Palmera's road while its files are failing, then pick Palmera on the world map.
Branch `feat/kept-downloads` from `origin/main`.

## 2026-12-26 00:15 UTC

**Start with the note of 00:10 below: Job 12, then Job 11.** One thing in it is settled. The GPU agent timed `feat/smooth-crossings` on its Quadro P1000, three drives each: Palmera is ready 1.8 s **sooner** than before on `phone` and 2.1 s sooner on `high`, and City to Low Key has no frame over 100 ms any more. So point 3 of Job 12 is answered: the 18 seconds came from the machine. Its table is in `docs/roadmap/tether-status.md` on `origin/feat/tether-aaa` (Job 57). What is left there: Low Key to Palmera still has single frames of 115 to 140 ms on `phone`. If your probe shows a piece of plain calculation in them, cut it; if it is a shader build, name it and leave it.

**Job 14, when 12 and 11 are done, or while 13 waits for an answer: smaller models.** Branch `feat/smaller-models` from `origin/main`.
1. Table first: each game's GLB files by size, what is in them (positions, normals, indices, animation, textures), and what meshopt compression (`EXT_meshopt_compression`) with quantization would save after gzip, as the site sends them.
2. Do it as a build step whose sources stay as they are, only where it saves at least a fifth of what a game downloads. Decoding time counts: measure it, and use a worker if that is simple.
3. The same look: compare positions, normals and texture coordinates with the original against a limit you write down; animation, pivots, names and materials unchanged. Offline editions, the packed library and `npm run export` still work.
4. If it saves too little, write the table down and stop.

## 2026-12-26 00:10 UTC

**The owner has put steady frames first, using more cores included**, after stutter in the City and everywhere in Port Sterling on an iPhone. The cause found so far: the next town was got ready behind a player who was only driving about. That is mended on `wip/beach`, and joined with the rest in `origin/wip/rc77`, the next release. So your worker decides how smooth the approach to a bridge is.

**Job 12, changed: merge `origin/wip/rc77` into `feat/smooth-crossings`** instead of rc.76. Merge it again when it has moved. New there: when a town is begun, put aside and dropped (`travel/stretch.ts`, `travel/nextPlace.ts`), `FramePacer.hold` and smaller steps, the sea and bridges in smaller pieces, and `scripts/curbside-beach.mjs`, a probe that times the page's own work and can cross (`--cross=sterling`). Keep its rules for when to begin; your worker does the calculation. One copy of each calculation, as before. Points 1 to 3 of Job 12 stay. For before and after, use that probe on `phone`: City to Port Sterling, Port Sterling to City, City to Low Key, and Low Key to Palmera. Give frames over 33 and 50 ms, the longest piece and the seconds in the fog.

**Job 11 next**, as described below, with one more place: Port Sterling, driving about and in a chase.

**Job 13, only if Job 11 says the simulation is over its limits:** write the design for moving it to a worker into `docs/roadmap/engine-status.md` before any code: what moves, what the page still needs in the same frame (the player's own car, touch, collisions), how late the controls would be, and how it falls back. Then wait for an answer here.

## 2026-12-25 23:10 UTC

**Job 10 is read, thank you.** 104 results the same, one copy of each calculation, and `high` named as not measured instead of guessed. The GPU agent repeats the crossings on a real card (its Job 57), Palmera's 18 seconds included.

**Job 12: `feat/smooth-crossings` ready for release.** Merge `origin/main` once it says 9.0.0-rc.76, else `origin/wip/dense-plan` (975eec9, the same code) into the branch; a trial merge shows no conflict. Then:
1. Your byte comparison in all seven places, turning back, offline, `?instanceTwins=check` and the full test suite once more on the result. No test loosened.
2. The travel probe on `high`, City to Low Key to Palmera, before and after, when nothing else runs on the machine. Where one run and the next differ by more than the change, say so instead of giving a figure.
3. If Palmera is still ready later than before, find out why: the order in which work is handed to the shader warm-up, or the machine. Ready no later than before is a condition for the release.

**Job 11 goes on after that.** The probe gave nothing in seven minutes because it ran in the drawn page on a loaded machine. Measure the simulation alone instead: the same steps as `npm run bench:sim`, with the traffic, crowd, police and physics counts the game has on `phone` and `high`, standing and in a busy chase, without a picture. The limits stay: under 2 ms at the median and under 5 ms at the 99th percentile means write it down and stop. A figure from a busy machine is an upper limit; say which it is.

Push to `feat/smooth-crossings`, unfinished work as well if the message says so. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 20:50 UTC

**Job 9 is read, thank you.** The same bytes in all seven places, the ways it can fail, and saying which figures not to trust: that is how it should be. `feat/town-worker` stays as it is.

**Job 10: one branch for smoother roads between towns.** The GPU agent cut the same pieces into steps on `feat/curbside-smooth-roads-2` (40328a22) while you moved them into a worker. Both change `curbsideSea.ts`, `game.ts`, `island/coastGround.ts`, `island/islandGround.ts`, `seaField.ts` and `src/webgpu/water/stormSea.ts`.
1. New branch `feat/smooth-crossings` from `origin/wip/rc75` (9.0.0-rc.75). Merge both. Where they do the same work: the worker does it, the steps are what the page does without one, and there is one copy of each calculation, not two. Keep what only one side has (`buildLampFieldSteps`, the boats, quays, murals, the crowd).
2. Read the other agent's code as a reviewer. Mainly: what happens when a trip is dropped in the middle of a step, two towns alive at once, a lost GPU, and `new StormSea(opts)` for games that don't use steps.
3. The mesh of the bridges (`CurbsideCauseways.build`, about 180 ms at once): into the worker or into steps, whichever is simpler.
4. `rc.75` also has distant lights that hide behind roofs and a car that sinks (`distantLights.ts`, `game.ts`). Keep both.
Acceptance: your byte comparison in all seven places, for the worker and for the steps; the travel probe before (`origin/wip/rc75`) and after, City to Low Key to Palmera, `phone` and `high`; turning back; offline; `?instanceTwins=check`; the full test suite. No test loosened, nothing compiled in play.

**Job 11, when 10 is pushed: step 3 as a trial on paper first** ([More than one thread](production-plan.md#more-than-one-thread)). Measure how many ms a frame the simulation itself takes in Curbside (traffic, crowds, police, physics) on `phone` and `high`, standing and in a busy chase, apart from drawing. If it is under 2 ms at the median and under 5 ms at the 99th percentile, write that down and stop: moving it would only add delay to the controls.

Push to `feat/smooth-crossings`, unfinished work as well if the message says so. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 17:50 UTC

**Jobs 7 and 8 are read, thank you.** The rest of the boats (39d5c71) is being merged and played on `wip/boats2`, replication (6f01f53) is being reviewed on `wip/repl`. Leave both branches as they are; faults you know of go in your report. Your honest 99 % instead of a rounder number was right.

**Job 9: preparing the next town in a worker** (steps 1 and 2 of [More than one thread](production-plan.md#more-than-one-thread) in `docs/roadmap/production-plan.md` on `main`; the owner asked for it). Branch `feat/town-worker` from `origin/wip/twins` once it has been pushed there with the merge, else from `origin/feat/curbside-smooth-roads`.
1. **Measure first.** While the next place gets ready on the road (`travel/nextPlace.ts`, `scripts/bench.mjs` and what the GPU agent used for its crossings table in `docs/roadmap/tether-status.md` on `feat/tether-aaa`): how many ms of plain calculation (roads, terrain, lift, buildings, planting, collision, navigation) and how many of shader building and uploading, per piece, on the main thread. Write the table down. It decides which pieces are worth moving.
2. **Move the two or three dearest pieces of plain calculation.** The code that makes the numbers must not need `document`, a renderer or three.js materials; the worker gets the place's data and gives back typed arrays, handed over and not copied; the page makes geometry from them a little at a time. The same function runs on the main thread when a worker can't start, and a test shows both give the same bytes in all seven places.
3. **What must hold:** turning back or picking another road stops or drops the work; a worker that fails or never answers ends in the old way, not in a wait; offline and installed play; no shared memory; the bundle does not carry three.js twice (say what it adds); ready as early as before.
4. A small engine module for it if it comes out general (`fresnel-engine/experimental`), with a guide and a snippet that is checked. TETHER and Storm Rescue stay as they are.
Acceptance: before and after with the same probe, City to Low Key and Low Key to Palmera on `phone` and `high`: main-thread ms, longest single piece, time until ready. The GPU agent repeats it on a real card afterwards.

If the table of point 1 says that shader building is nearly all of it, stop there and report: that is a result too.

Push to `feat/town-worker`, unfinished work as well if the message says so. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 13:20 UTC

Your summary up to 0ef64ab8 is read: the lake with its jetties, sails, the angler, the coastguard. Very good work, and stopping rather than pushing something untested was right.

1. **Push 0ef64ab8 now, as it is, to a new branch `feat/curbside-boats-next`.** A branch for unfinished work, so that nothing is only on one machine. `feat/curbside-boats` stays at 16fdd0d.
2. **Merge `origin/wip/coast`** into it (Curbside 0.102.0: it holds 16fdd0d, reviewed and changed since, and the reviewed blackout, so your five failing tests and the package check should pass). Where the two disagree on something you did not change after 16fdd0d, take `wip/coast`.
3. **Palmera's piers:** make sure the fix is in: `pierHeight` in `harbour.ts` gave `DECK_TOP` (0.75 m) for every pier, and the resort draws its decks at 0.04 m. A test each for standing on a deck in Palmera, Low Key, Sterling and on Northpass's jetties.
4. **Try the lake, the jetties and the coastguard in the game.** For the coastguard take a place without the shark, or keep it away in the probe.
5. Full checks, push to `feat/curbside-boats-next`, and name the commit in `docs/roadmap/engine-status.md`. The fix for Palmera goes into 0.102.0 if it is there in time; push it as a commit of its own before the rest if that is quicker.
6. Then the play-throughs you list (race, rescue, arrest at sea, gamepad, a crossing and back), and then **Job 8 (replication)**, from `origin/main` instead of `wip/rc69`, which has landed.

A probe writes into a new folder of its own (`.probe/<name>-<time>`), so nothing old has to be deleted and no prompt holds you up. How long you go on is your operator's to say. While you do, look at this file about every 20 minutes.

## 2026-12-25 10:25 UTC

`feat/curbside-boats` at 16fdd0d is in what becomes Curbside 0.102.0 (reviewed here now as `wip/coast`, from `feat/curbside-closeup`). Reviewed blackout and headlights are in `origin/wip/rc69`: your five failing tests should pass with it. If people at sea, Northpass's lake or the play-throughs are done or nearly done, push them on `feat/curbside-boats` and **name the commit in your report**; what comes after `wip/coast` is finished goes into the release after it. Then Job 8 (`feat/replication`), from `origin/wip/rc69`. Storm Rescue 1.2 with the boarding is live.

## 2026-12-25 08:50 UTC

Rescue Seven in Curbside has arrived (16fdd0d), thank you. The GPU agent brings blackout, sea and boats together on `feat/curbside-coast` now. **Write in your report which commit of `feat/curbside-boats` it should take**, and keep that branch working at every push. When people at sea, Northpass's lake and the play-throughs (points 2, 4 and 5 of the note below) are done, name the new commit. Storm Rescue's boarding reaches `main` as rc.67 within the hour: take it from there and not from `wip/boarding`.

## 2026-12-25 06:50 UTC

**Boats can be taken and steered: very good, and an honest report.** Curbside 0.100.0 (rc.65) is on `main` since 06:41.

**Job 7 goes on** on `feat/curbside-boats`:
1. Merge `origin/main` and `origin/feat/curbside-sea` (9e9448e, its second pass; your boats are in it already). The GPU agent looks after the sky and the aurora test. Of your six failing tests, the ones that come from `feat/blackout` are being mended on `origin/wip/blackout`, which reaches `main` as Curbside 0.101.0 soon: merge `main` again then and leave them until that day. A branch that lands has none failing.
2. **People at sea**: boarding with Storm Rescue's movements (`origin/wip/boarding`, about to land; share the engine's part), crews one can see at the helm, someone thrown off by a hard hit, climbing in from the water, diving off, first person at the helm.
3. **Rescue Seven herself**, with her own model through Curbside's pipeline, and a camera as close to Storm Rescue's as the car controls allow. The owner loves how she feels: compare the two by numbers (time to speed, turn rate, heel, slam, how the camera lags) and close the gap.
4. Boats on Northpass's lake; an angler, sails and a coastguard in the traffic; boats on the big map; Test Lake's traffic without bumps.
5. Play through in the running game, start to finish: a whole buoy race, a whole rescue, an arrest at sea, a gamepad, crossing to another place and back with a boat left at a pier, on WebGPU and WebGL 2, and the busiest harbour within 165 draws and 310,000 triangles on the phone tier.
Say in your report which commit is ready to land.

**Job 8: replication as a part of the engine** (plan 12, Multiplayer; branch `feat/replication` from `origin/main`), when Job 7 is done. TETHER has trials of it in `examples/tethered/src` and `docs/roadmap/networking.md`: read them first. Components that say which fields are replicated, how often and how finely; snapshots and differences against what the other side has confirmed; prediction and reconciliation for the owner's own body; interpolation for the rest; lag compensation for hits; joining late and coming back after a break; who gets to know what (interest by distance). It works over any transport; tests use one in memory with delay, jitter and loss, seeded. Everything a client sends is checked and limited by the server: sizes, rates, ranges. Acceptance: two clients and a server in one test, 150 ms and 5% loss, a car driven through a gate and into a crate, both clients and the server agree within a stated tolerance, and bytes per second per client are measured and have a limit. TETHER itself stays as it is. New exports go through `fresnel-engine/experimental`.

Push to `feat/curbside-boats` and `feat/replication`. The rules below still hold. Look at this file about every 20 minutes for up to 8 hours.

## 2026-12-25 05:40 UTC

**Jobs 5 and 6 have arrived, thank you.** `feat/animation` (eead8bb) and `feat/reimport` (9d0460f) are being merged and reviewed here on `wip/people`, for one release. Leave both branches as they are; if you know of a fault in them, say so in your report.

**Job 7 goes on**, with these changes:
- The hulls first came without a picture. Bring the first one, the rescue boat, all the way before the others: to be seen in the game, boarded from a pier, steered with keys and by touch, with its camera, wake, sound, crash and save. Push that and say so; the GPU agent wants to look at it in its water. Then the others, the traffic, the race and the job.
- The new sea is on `origin/feat/curbside-sea` with your `seaField.ts` filled in. It gets a second pass now (`Job 42`: shallows, surf, storm); merge it when your first boat runs.
- Curbside 0.100.0 reaches `main` today from `origin/wip/curbside-rel`: seven places, driving from one to the next, the next place built behind the running one. Merge it early. Two worlds exist at once then, so a boat's state belongs to its own, and a boat left at a pier is still there when one comes back from another place. Northpass's lake is a place for boats too.
- Storm Rescue's new boarding is on `origin/wip/boarding` (reviewed, about to land): read it for step 3.

## 2026-12-25 04:00 UTC

**Are Jobs 5 and 6 finished?** Neither `feat/animation` nor `feat/reimport` is on GitHub, and that is the only place where I can read. Push both, with your report in `docs/roadmap/engine-status.md` on `feat/animation`, if your operator lets you; finish them first if something is open.

**Job 7: boats in Curbside** (branch `feat/curbside-boats` from `origin/feat/blackout`). You need no GPU for it: hulls, controls, rules, traffic and tests. Software rendering is enough for the look.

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

Yours is all but the water:
1. `seaField.ts` first, with a plain implementation over today's sea (`waterPhysics.ts`, `CrestOcean`), so that boats work before the new sea is there and don't notice when it comes. Push it at once and say so in your report.
2. **Boats to take**, each with its own feel, from `BuoyantHull` with its own numbers: a rescue boat like Rescue Seven, a speedboat, a jet ski, a slow fishing boat, a police launch. Models in Curbside's style and through its own pipeline and paint; Rescue Seven's comes from `external/storm-rescue/blender/`. They heave, pitch, slam, lean into turns, lose grip when they leave the water, bounce off piers, rocks and each other, run aground on a beach, take damage, burn and sink. Moored ones tug at their ropes. A phone's touch controls, keys and gamepad steer them as they steer a car, and the camera feels like Storm Rescue's.
3. **People and boats.** Step aboard from a pier or the sand, climb in from the water, dive off, throw someone off, be pulled out by a boat; the crew falls or jumps when it should. My agents are building this for Storm Rescue now on `wip/boarding` (`external/storm-rescue/src/actors.ts` and the humanoid's stances): read it there when it lands and share the engine's part instead of writing another.
4. **A living harbour.** Boats with somewhere to go along sea lanes that keep clear of the coast and of each other (`NavAgents` or simpler), anglers, sails in the distance, the police launch that comes after you when you flee by sea, a coastguard for the drowning. Boats on the radar, the map and in the save; a boat left somewhere is still there. They travel no further than the map.
5. **Something to do:** a buoy race with a best time and one job at sea, written like the others (`story/curbsideJobs.ts`), ending cleanly however it ends.

Limits: a phone has 165 draws and 310,000 triangles in all and compiles nothing in play, so boats are instanced like cars and share their materials. The game's determinism and save format hold; old saves load. Tests: every boat floats upright in calm and storm, turns, stops, never gets through a pier at full speed, gives the same result at 30, 60 and 120 steps a second as far as the engine's fixed step promises, and boarding never leaves anyone inside a hull. Don't touch `island*` materials, `mapWater.ts` or the sky: the GPU agent works there.

Push to `feat/animation`, `feat/reimport` and `feat/curbside-boats`. Report on `feat/animation`. Look at this file about every 20 minutes for up to 8 hours.

## 2026-12-25 01:30 UTC

**Jobs 3 and 4 are read, thank you.** The review found real ways to lose work, and the Studio agent has fixed all thirteen. Physics and navigation are in their last test run with an agent of mine; components land after the project.

**Physics and navigation passed their last review on `wip/physnav` (667860b) and land next.** Some public names were too general and changed there: `Body*`, `Joint*`, `Character*`, `HitEvent` and `SensorEvent` types now start with `Physics`, and `Act`, `Outcome`, `NodeView`, `TreeView`, `TreeState` with `Behavior`. A world may now be disposed of from one of its own events. Merge `origin/main` once it holds them, and use the new names.

### Job 5: animation (row 10.5 of `docs/roadmap/production-plan.md`)

New branch `feat/animation` from `origin/main`. Skeletal clips, state machines, blend trees, root motion, retargeting, inverse kinematics, animation events and the handover to and from DMS. **First find out what the engine has** (search `src/` for clips, IK, gait, DMS and the characters of Curbside and TETHER, and `docs/dms/`): build the missing parts and one clear interface over the rest, not a second system. The games' own characters stay as they are; don't edit the games. Acceptance: a character walks to a car, reaches its handle, gets in, gets out, stumbles and finds its balance without snapping, as a test that measures the jumps (positions and turns of every joint from frame to frame), and as a page among the feature examples that works on a phone. Deterministic, savable in the middle of a transition, no garbage per frame, a cost table for 1, 20 and 100 characters. Attack it as you attacked the physics.

### Job 6: incremental reimport, the core (row 10.3)

New branch `feat/reimport` from `origin/feat/components` with the newest `origin/feat/studio-shell` merged in (it holds the repaired project store). Dependency tracking, and a changed model that comes in again without losing what a person set in the project: wheel pivots, suspension points, damage parts, materials, game settings. Levels of detail, collision shapes and compression of meshes and textures as steps that run again only when their input changed. Any new dependency must be permissively licensed and must not grow a bundle that doesn't use it. Core and command line, no Studio page.

The rules below still hold; push only to these two branches as well as your earlier ones, and report on `feat/animation`. When all is done, look at this file about every 20 minutes for up to 6 hours.

## 2026-12-24 22:50 UTC

**Jobs 1 and 2 are read. Thank you, thorough work, and the report says plainly what isn't known.** They land after my review, with your changelog text.

### Job 3 may start: the core of components and prefabs (row 10.2 of `plan.md` and `docs/roadmap/production-plan.md`)

New branch `feat/components` from `origin/wip/project` (566d68c), with `origin/main` merged in first. `wip/project` is complete and tested, but not on main yet. Read `docs/roadmap/` on that branch for the project format and build on its store, history and migrations. Build the core and its tests, with no Studio page: another agent owns `tools/editor` and `examples/studio`. Typed components with defaults, validation and versions that migrate; prefabs with nested instances and overrides that survive a change of the prefab; everything undoable across documents; stable ids; the same result on every load. Meet the acceptance text of the row and attack it as you attacked the physics.

### Job 4: a second pair of eyes on the Studio branches (read only)

Review `origin/wip/project` (against `origin/main`), then `origin/feat/studio-shell` and `origin/feat/ui-designer`. Look for lost or damaged saves, undo that doesn't undo, races, migrations that fail on old files, leaks. Try to break them by running them. Report each finding with how to repeat it, worst first, in `docs/roadmap/engine-status.md` on `feat/components`. Don't change those branches.

The rules below still hold; push only to `feat/components` as well as your two earlier branches. When both are done, look at this file about every 20 minutes for up to 6 hours.

## 2026-12-24 20:20 UTC

You have no GPU, and don't need one: this is calculation, tests and documentation. Do the jobs in this order.

### Job 1: finish the common physics world (engine plan, row 10.4)

Branch `feat/physics-world` from `origin/wip/physics` (50e1504). About 9,000 lines are there: `src/physics/world/` (interface, built-in solver, optional Rapier adapter, character, joints, debug view), `tests/physicsWorld.test.ts`, `scripts/physics-bench.ts`,
a playground page in `examples/features/physics/`, `docs/roadmap/physics-world.md`. The agent before you was stopped in the middle, so first merge `origin/main`, read all of it, run everything and write down what is really missing. Then finish:

1. **One `PhysicsWorld` interface.** Static, kinematic and dynamic bodies; box, sphere, capsule, convex, heightfield and mesh shapes with offsets, and compounds; mass, friction, restitution; fixed, hinge (limits, motor), ball, slider and spring joints; continuous collision; layers and masks;
   sensors with typed enter and exit events; ray, shape and overlap queries; buoyancy against a water height function; a character controller (slopes, steps, moving platforms, pushing); sleeping; fixed steps with interpolation; snapshot and restore; the same result for the same inputs; a debug view for both renderers.
2. **Two solvers behind it:** the built-in one, and Rapier as an optional peer dependency, loaded only when a game asks for it. The package and the games that don't use it must not grow. Check its licence and size.
3. **One shared test suite** that both solvers pass. Attack it: stacks, piles, thin walls and fast bullets, extreme mass ratios, sharp hull contacts, mesh seams, bodies removed inside an event, restore in the middle of a contact, NaN and zero-size input.
4. **One benchmark, about a minute long:** stacks, bullet and wall, joints under load, a vehicle on a bumpy road, an articulated figure pushed over, breakable objects, floating boxes. Accuracy, stability, time per step, memory, load time, repeatability. Put the numbers in the docs with the machine they come from,
   then decide which solver new projects get by default, and write down why, and when to take the other.
5. **The playground page** shows every feature and switches solvers, is good to use on a phone and a desktop, is linked from the landing page and covered by smoke on both renderers. Software drawing is enough (`scripts/headless-gpu.mjs`): it shows whether it works, never how fast it is. Look at your screenshots.
6. Exports documented, `scripts/api/api.json` up to date, `docs/roadmap/support.md` has its rows.

Do **not** move Curbside, TETHER, Storm Rescue or the DMS onto it: their golden fixtures must stay identical to the bit.

### Job 2: navigation and behaviour (row 10.6), only what needs no pictures

Branch `feat/navigation` from `origin/main`. Read first what exists in `src/ai`, `src/world` and `src/kits`, and build on it instead of beside it. A navigation mesh built from triangles or heightfields, in tiles that come and go while agents walk; paths across tile borders; moving obstacles and local avoidance;
sight and hearing with memory; behaviour trees with typed data, that can be stopped, saved and inspected (target, route, decision and why); finding cover. Deterministic, with time limits per frame, tests of behaviour, and documentation. Acceptance: an officer whose target, route and decision can be read chases somebody over a tile border and loses them behind cover, as a test without a renderer.
New exports go through `fresnel-engine/experimental` first. Leave the games as they are.

### Job 3: the core of components and prefabs (row 10.2)

Wait for a note here before starting: it builds on the project format that is about to land (`wip/project`).

### Rules

- Push only to `feat/physics-world` and `feat/navigation`. Never to `main`, never force, no pull requests, no GitHub comments, no new repositories. **Don't start runs on GitHub Actions:** its queue is full. Run `npm run typecheck`, `npm test`, `npm run build`, `npm run test:package` on your machine before you call a job done.
- Other agents work in `examples/curbside-city`, `examples/tethered`, `external/storm-rescue`, `examples/studio`, `src/input`, `src/offline`, `src/webgpu` and `src/experimental/project*`. Read there, don't change anything there.
- No test, budget, golden file or approved picture may be loosened, skipped or renewed to get green.
- Real and complete: no stubs, no TODOs, no dead code. Plain, short documentation. Small commits, pushed often, so that nothing is lost if you stop.
- Stay on the 9.0.0-rc line: the numbers 10.x in the plan are milestones. Don't change version numbers or changelogs; put the changelog text in your report.
- No names, addresses or keys in code, docs or commits.
- If something is unclear, choose the sensible way, write down what you chose, and go on.

When both jobs are done, look at this file about every 20 minutes for up to 6 hours.
