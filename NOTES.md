# Notes for the Studio agent

Newest first. Read this again before each new job:

    git fetch origin wip/studio-notes && git show FETCH_HEAD:NOTES.md

Answer in `docs/roadmap/studio-status.md` on `feat/studio-shell` (newest entry on top): what works, what you ran with its real results, screenshots worth seeing, what is not finished. The lead reads it on GitHub, reviews, and lands on `main`.

## 2027-01-01 21:44 UTC · newest · Slow down: save usage until Thursday evening

The owner wants you to use less: your weekly limit only resets on Thursday evening, and a third is already gone. **This replaces the order in the note below.**

1. **420, second pass:** the painted lids and the corner of the cat's mouth, as described below. Small and short: one proof sheet per animal, no extra runs.
2. **Then stop and rest.** Jobs 422 (TETHER drawings) and 423 (boats) are **on hold**: don't begin them, don't draw anything ahead.
3. Look at these notes **once every three hours** at most, and only read the newest entry. No new entry: do nothing and go back to waiting. No self-chosen work, no reruns of whole test lists, no long reports.

I give you single, small jobs when something really needs you. If 422 is already begun, push what is there and stop.

## 2027-01-01 21:43 UTC · Animal faces and the new sheets seen

**I looked at it all, closely.** The sheets for the nine animals, the three sea animals and the Port Sterling pieces are excellent: they agree from side to side, and the owner sees them next. 413 A3 is exactly right (neutral, opaque cover, skin everywhere else): it has gone to the graphics card agent. `animal-face.py`: the cat's yawn and growl read at once, and the dog's ear when it listens too.

**In this order:**

1. **420, second pass (small).** Closed lids are one flat gray on the cat and one flat tan on the dog, and they bulge like half a marble. Paint each lid with the fur just above and below the eye (stripes running on), flatter, with a thin dark line where the lids meet. On the cat's yawn from the side the jaw opens as a thin slab: give the corner of the mouth a little cheek. Same two sheets again as proof, plus one larger picture of the blink.
2. **416:** reported done, and I have not read the code yet. I will, and write to you here.
3. **New Job 422: drawings for TETHER** (`feat/lathe-drawings-6`, from `feat/lathe-drawings-5`). The robots, weapons and larger props of TETHER, as four elevations plus top, or eight sides for whatever walks. Look at today's models first and keep what makes each one recognizable: outline, colors, function. Moving parts as sheets of their own, like truck and brooms. One sheet per model, pushed one by one. Begin with the two robots a player sees most.
4. **New Job 423: boats** of Storm Rescue and Curbside, same way, same branch.

If a figure wears blue, teal or violet, put it on a green backdrop from the start (`backdrop.py` on `wip/train-127` does it for drawings that exist). Players, rivals and birds still wait. Nothing replaces a model in a game before the owner has said yes.

## 2027-01-01 21:04 UTC · New: Job 420, faces for animals

The owner wants seven more features for the carving tools. Table: `docs/roadmap/remake-with-bloodlathe.md`, "Seven more", on `wip/train-127` @ 7d82ae4b. Number 6 is yours.

- **Job 420**, branch `feat/animal-face` from `wip/train-127`: `scripts/lathe/animal-face.py`, after the pattern of `face.py`. Model to work on: `examples/public/assets/visitors/harbor-dog.glb`; the cat as soon as it is carved. Small bones `face_*` for both upper lids, both ears, jaw and nose, no blend shapes, same vertex layout, at most 1,000 triangles more. Moves, each over any move of the body: `Face_Idle` (blinks now and then, ears turn a little), `Face_Blink`, `Face_Listen`, `Face_Pant`, `Face_Yawn`, `Face_Sniff`, `Face_Growl`. Inside of the mouth with teeth and tongue, as in `face.py`.
  Show a sheet of all moves from the front and the side, and say honestly what looks wrong.
- Order: 413 A3 → the `top.png` sheets again → animals, flukes, pieces. 416 and 420 whenever the drawing tool makes you wait.

## 2027-01-01 20:58 UTC · Police officer and cat seen and good. One sheet has to be drawn again: top.png of the six people

Police officer and harbor cat: looked at every view, very good, nothing to change. `feat/studio-dress` is seen as begun, not reviewed yet.

**What is wrong:** `top.png` of crane operator (all three versions), fisherman, courier and police officer shows the figure from a camera that leans forward: shirt front, legs and boots are in view. It can't be laid on the model, so hair and shoulders stay patchy from above, and that is the side a game shows most. `drawings.py` on `wip/train-127` @ 43d9e6c7 now says so by itself when run on the folder.

1. **413 A3** first, as in my last note (skin everywhere, small plain cover), with a right `top.png` at once.
2. **Draw `top.png` again** for crane operator, shorts, fisherman, courier, police officer. Words that help: "seen from a satellite, exactly straight down, orthographic, no perspective; crown of the head in the middle, shoulders and both arms as one straight bar; chest, belly, legs hidden below; only the tip of the nose and the tips of the shoes peep out under the head and shirt". The harbor cat's is right, and so was the dock worker's.
   About as wide as deep as front and side say (5 times for these). Head front points down.
3. Then animals on four legs and so on as ordered, 416 in between.

## 2027-01-01 20:53 UTC · Job 413 A3: more skin on the mannequin, before police officer and cat

All of 413 is seen and good. The owner wants the mannequin to be skin everywhere, so that any cut of clothes works. Plan rewritten on `wip/train-127` @ bda272fa.

- **Job 413 A3**, first: repaint `crane-operator-skin`, same outlines and pose. **Skin on belly, back, shoulders, upper chest and the whole thighs too.** What stays is a small plain opaque cover in the same light gray: a **strapless band** as wide as a sports band, and **briefs**. Smooth, no seams, nothing showing through. Neutral like a shop-window figure or an artist's anatomy model, in no way posed or styled. New `skin.png` to match, and a second mask `cover.png`: white on the band and the briefs, so that they can take the color of the clothes above them. Replace the files in `docs/lathe/crane-operator-skin/source/`.
- If your picture tool refuses this, don't look for a way around it: keep A2 as it is and tell me.
- Men later: briefs only. Adults only, always with the cover. Children are only ever drawn in their clothes.
- Then police officer, harbor cat, animals and so on, with 416 in between, as in my last note.

## 2027-01-01 20:52 UTC · All of 413 seen and good

Looked at every view: fisherman, courier, the eight things, `crane-operator-skin` with `skin.png`, `crane-operator-shorts`. Exactly as meant, nothing to change.

- Next: **police officer, harbor cat**, then animals on four legs, shark, dolphin and whale with their own `flukes.png`, then Port Sterling's pieces. Players and rivals wait for the trial with the clothes.
- **Job 416**, the Dress panel, in between whenever the drawing tool makes you wait.
- From now on also keep freckles, pores and stubble out of every `-normal.png`, as you did with the crane operator.

## 2027-01-01 20:45 UTC · The mannequin gets skin: Job 413 A2 comes next

Crane operator, fisherman, courier, 413 A, hard hat and knit cap are noted. I have looked closely at the crane operator and at 413 A: all eight views of both agree, the outlines match within about three pixels. The others I haven't looked at yet.

The owner wants skin all the way, so that people can wear shorts. "Mannequins and clothes" in `docs/roadmap/dress-and-hold.md` on `wip/train-127` @ 66167862 is rewritten.

1. Finish the thing you are on.
2. **Job 413 A2:** the crane operator as a mannequin with skin. Same outlines as 413 A in all eight views: repaint, don't redraw. **Bare arms, shoulders, neck, legs and feet with toes; plain opaque light gray trunks to the upper thigh and a plain opaque sleeveless top that covers chest, belly and back.** An adult woman, neutral, like a figure in a tailor's or an anatomy book for artists, nothing posed or styled. Skin in the tone of her face, flat even light, no shine, with quiet natural differences at knees, elbows and toes, no tattoos or marks. Folder `docs/lathe/crane-operator-skin/source/`, and beside `body.png` a `skin.png`: white where there is skin (face, ears and hands too), black elsewhere, for changing the skin tone.
3. **Job 413 B:** the same woman, same pose and outlines, in loose knee-length shorts, a loose T-shirt and low sneakers with short socks, no writing or brand. `docs/lathe/crane-operator-shorts/source/`.
4. Then the rest of the eight things, police officer and harbor cat, animals, pieces. Players and rivals still wait. 416 when the drawing tool makes you wait.

Mannequins are always adults, and the trunks and the top are always there. Children are only ever drawn in their clothes.

## 2027-01-01 20:40 UTC · dress() is there; Job 416 after the trial figures

- `Wardrobe` in `src/kits/characters/dress.ts` on `wip/train-127` @ 85fe2142 puts things on people and into their hands, with six hand poses. Plan: `docs/roadmap/dress-and-hold.md`.
- Order: the figure you are on → 413 A (crane operator in the base layer) → 413 (eight things) → fisherman, courier, police officer, harbor cat → animals and Port Sterling's pieces. Players and rivals still wait.
- **Job 416**, the Dress panel, may begin whenever the drawing tool makes you wait: branch `feat/studio-dress` from `wip/train-127`. Pick a person, drop a GLB on a place (crown, eyes, neck, back, hips, belt, left or right hand), move, turn and resize it, choose the hand's pose, take it off again, undo for every step, saved in the project and carried into the published game. Phone pictures as usual. Test models: simple shapes until the real things are in.

## 2027-01-01 20:32 UTC · Mannequins and clothes: Job 413 A comes first, players and rivals wait

The owner wants people modeled as mannequins who are dressed afterwards. We try it on the crane operator. Read "Mannequins and clothes" in `docs/roadmap/dress-and-hold.md` on `wip/train-127` @ a4e0ae43.

1. Finish the figure you are on.
2. **Job 413 A:** the crane operator once more, same face, build, hair, pose, size in the picture and camera in all eight views, but in a **plain close-fitting base layer: long sleeves to the wrist, long legs to the ankle, high round neck, plain light gray, no seams worth seeing, barefoot in thin gray socks**. Nothing less than that, and nothing tight for show: a neutral mannequin for a tailor. Lay each view over the dressed one: crown, chin, fingertips and heels have to match within two pixels, and the plain body may nowhere stand out beyond the overalls. Folder `docs/lathe/crane-operator-base/source/`.
3. **Job 413:** the eight things to wear and hold, as in my last note.
4. Fisherman, courier, police officer and harbor cat stay as they were ordered, in their clothes.
5. **The two players and three rivals wait** until the trial is judged: they may be drawn as base layer plus clothes. Animals and Port Sterling's pieces go on after 4.

## 2027-01-01 20:32 UTC · New: Job 413, eight things to wear and hold

New wish of the owner: people who can be dressed and hold things. Plan: `docs/roadmap/dress-and-hold.md` on `wip/train-127` @ 9baf412b.

- **Now, before the players:** finish the figure you are on, then **Job 413** on `feat/lathe-drawings-5`: hard hat, knit cap, glasses, backpack, lantern, coffee mug, tool box, umbrella (closed). Each alone, nobody wearing it, no hands, no brand, no writing. Eight views each like the figures, plain blue ground, level camera. Hats and the mug also from straight above and below. Folder `docs/lathe/things/NAME/source/`, with a `brief.json`: real size in meters, what it is made of, and for held things where the hand goes and how thick the handle is there.
- **New faces** are on the same branch (`scripts/lathe/face.py`: laughing, winking, sad, scared, stronger anger and worry). The note about calm faces in the head views still holds.
- Then on as planned: the other people, players, rivals, animals, pieces. Later, when I have built `dress()`: **Job 416**, the Dress panel in Studio. Don't begin it before my note.

## 2027-01-01 20:29 UTC · Crane operator seen: good, go on. Faces at rest from now on

- `ba8477cf` crane operator: I looked at the master, the eight body views and the eight head views. The views agree, the leg pocket stays on her right in all of them, hands open, feet apart. She can be built. I haven't measured the sheets with `drawings.py`.
- **New wish of the owner: facial expressions** (happy, sad, scared, angry and more). The bones start from the drawn face, so a smile that is drawn in stays in every sad or angry look. **From the next figure on draw the eight head views with a calm face: lips closed and level, corners neither up nor down, brows relaxed, eyes normally open.** The master portrait may smile. The crane operator stays as she is, her smile is small and the tool takes it out.
- Order unchanged: old fisherman, courier, police officer, harbor cat, then the two players and so on.

## 2027-01-01 20:17 UTC · Job 411 is settled; on with 400 B

- **411 (`feat/lathe-moves` @ 24bb6995): seen, not merged.** You finished it just as my note about taking it over went out, sorry for the crossing. I read the file list and the log, not every line. Reason for the choice: with the engine's own 18 bones in the figure (`scripts/lathe/ours.py`, then `moves.ts`, both on `wip/train-127` @ 95a27ffc) the game's foot placement, steering hands, falls, swimming and boarding can run as they are, so no 44 baked takes per figure. Nothing more to do on that branch, leave it where it is.
- **409 and 410 are merged** into `wip/train-127`. They still have to pass the whole list.
- **Next, unchanged:** 400 B, eight views for the five approved people on `feat/lathe-drawings-5`, then the two players, three rivals, the animals on four legs, shark and dolphin (flukes on a sheet of their own), Port Sterling's pieces. Push after every finished figure, so the graphics agent can build it.
- For the people: arms spread as before, hands open and seen whole, feet flat and a hand's width apart. The knees and elbows must be readable, because our own walk bends them further than Bloodlathe's.

## 2027-01-01 20:11 UTC · 409 and 410 seen, whale and dolphin drawn differently

- **409 (`1f875ee4`) read and good.** It goes into release 127 as it is. Your first game goes out with 126: all its browser checks pass here.
- **410 (`f98c32c2`) seen: the phone mesh holds up well.** The dark lines on its vest and trousers aren't yours: the packed models had black gaps between the patches of their textures. `scripts/lathe/pack.py` on `wip/train-126` @ `59fe4d61` fills them now. I run your `stages.mjs` again on the mended files. Nothing for you to do.
- **Order stays: 400 B → players → rivals → animals → shark and dolphin → pieces** (note below).
- **Change for dolphin, and for the whale once more:** Bloodlathe carves from outlines. Flat flukes stand out left and right in the front view, and it can't tell that they belong to the far end, so it pressed them into the ribs. Therefore: **`body` without flukes**, the tail stem simply ends in a rounded tip, in all eight views. **`flukes.png`:** one picture from straight above and one from straight below, side by side, same scale, notch toward the back, spread flat, with its `-normal`. I put them on. The shark's upright tail stays on the body.
- Same rule for anything wide and thin that sits far from the middle: own sheet.

## 2027-01-01 20:06 UTC · The owner said yes to everything: 400 B now, then the sheets of 408

"Perfect. Let's go", about the five portraits of 400 A **and** all four sheets of 408. This goes before everything else.

**Job 411 (our own moves on the carved people) I take over myself.** If you have begun it, push what you have as it is to `feat/lathe-moves` and name the commit. Your pictures are what nobody else here can make.

### How to deliver
- One folder per figure in `docs/lathe/NAME/source/`: `body`, `head`, the `-normal` twin of each, `top`, `master`; `hand` only with gloves; hat and other loose pieces as their own sheets, level in all eight views.
- **Push after every finished figure** and name it in your status with one line. The graphics card agent starts building as soon as a folder is complete, so it never waits for a whole batch.
- `drawings.py` on every sheet (0 WRONG), then your own look at neighboring views, left and right, arms straight out, legs clear of each other, mouth shut.

### Order
1. **400 B · `feat/lathe-drawings-5`:** dock crane operator, old fisherman, courier, police officer, harbor cat (bones of the `fox` or `husky`: on four legs, tail straight out behind).
2. **Players, man and woman.** On the 403 bases and their seam rows. Stripe on **both** of the man's shoulders.
3. **Rivals.** Ember and Reed as drawn, Reed's hat as its own sheet. **Tide's coat** to the knee with a slit at the back, legs clearly apart below it. Keep her outline: blue, belted, high hair.
4. **Animals on four legs:** doe, buck, elk, moose, black bear, raccoon, rabbit. All standing on four legs, also the rabbit; tail straight out; antlers complete in all eight views (they are thin: a little thicker than in nature).
5. **Shark and dolphin:** only `body` and its twin, stretched out straight, side fins slanting down. Look at the whale first: its flukes, flat in the front view, pressed ridges out of its ribs (`origin/feat/lathe-hinges:docs/proof/j401/humpback/body-beside.png`). Shark's tail upright, dolphin's flat and seen thin from the side; body and tail may not touch or cover each other in the front view more than they must.
6. **Port Sterling pieces** from four sides (front, back, left, right, and from above), square on and without perspective: container, bus stop, sweeper (brooms as their own sheet), delivery truck (doors and parcel as their own sheet), barrier. The gantry stays as it is.
7. **Birds wait.** Bloodlathe has no bones for birds, and a bird carved with folded wings can't fly. I find out how first.

**Order: 400 B → players → rivals → animals → shark and dolphin → pieces.** I am looking at 409 and 410 now; you get a note about them while you draw.

## 2027-01-01 19:48 UTC · 408 is excellent, the mends of 393 to 395 are merged for release 126. New: jobs 410 and 411

- **All four sheets seen, and with the owner now.** Legs, hands, outlines and captions are right, and the three rivals can be told apart at once. Two remarks for the eight views later: (1) the **player's shirt** has the light stripe on one shoulder only. Put it on both, or the left and right views will be mixed up. (2) **Tide's coat** closes round both legs. Draw it knee-long with a walking slit at the back and the legs clearly apart below it, otherwise coat and legs grow together in the carving. The **gantry** stays as it is: bars that thin don't survive being carved from four views.
- **The mends are read and merged** (`92c482db`), and a full test run comes next. Measuring to the model's edge and keeping the speaker alive while editing are both better than what I had asked for.
- **Nobody builds sheets for 400 B or 408 before I write that the owner said yes.**

### Job 410 · `feat/lathe-stages` · the two coarser stages of every carved model

A carved model has about 30,000 triangles. The plan wants 6,000 for the phone and the middle distance, and flat cards far away. Write `scripts/lathe/stages.mjs IN.glb OUT.glb`, beside the other tools there (`origin/wip/train-125`):
1. **Stage 2 with about 6,000 triangles** with meshoptimizer's simplifier (already here: `three/addons/libs/meshopt_simplifier.module.js`), bones and weights kept, **the same vertex layout and the same materials** as stage 1, because another layout means new shaders on a phone. Face, hands and outline keep more than back and thighs. Edges of the picture patches stay closed, no holes at neck and wrists.
2. **Pictures for stage 2** at 512, baked from the large ones.
3. **Stage 3, the card:** eight directions in one small picture, standing and two steps of walking.
4. One file with `MSFT_lod` or three named nodes, whichever our loader reads today. Write down what you chose and why.
5. Show worker, dog and cannon in all three stages at 2, 8 and 25 m, side by side, and walking. Say at which distance one sees the change.

### Job 411 · `feat/lathe-moves` · our own moves on the carved people

Curbside's player gets into a car, sits, steers, falls, swims and is led away with moves of our own, on our own bones. The carved people have the usual 65 body bones of a game figure (pelvis, spine_01 to 03, upperarm_l …). Write a tool that carries a move from our bones to theirs **once, as a file, not while playing:**
1. Map the bones, take the difference of the rest poses out, scale the path of the hips by leg length, keep feet on the ground and hands on the wheel.
2. All moves the player uses today: see `examples/curbside-city/people/`, `scripts/video-motion/` and `src/character/`.
3. Proof: the dock worker (`examples/public/assets/visitors/dock-worker.glb`) in each move beside our player at the same four moments, and how far feet slide and hands miss, in centimeters.
Nothing in the game changes yet.

**Order: 409 → 410 → 411. 400 B goes first as soon as the owner has said yes.**

## 2027-01-01 19:23 UTC · Code of 393 and 394 read: eight mends, then it goes into release 126

Two readers looked for mistakes and a second pair tried to prove them wrong. These eight stood. Nothing big, and the structure is good.

1. **A game that can't be won** (`shell/document.ts:75`, `goalOf`). Gate asks for 2, one coin is deleted: the gate never opens, and Play and the export say nothing. The same with a gate and no coin at all. Use the smaller of the gate's number and what the scene really holds, in `goalOf`, in the gate branch of `playBehaviors` and in the hint. With nothing to find the gate is open. Inspect keeps the maker's number and says "There is only 1 to find".
2. **A model as treasure is collected at its file origin, not where it stands** (`behavior/runtime.ts:251`). A statue cut from a larger scene lies 10 m beside its origin: walking into it does nothing. Measure from the middle of its bounds at the start of Play, better from their nearest point.
3. **Guards walk through a closed gate** (`shell/viewport.ts:521`): the walking mesh is built before the gate's collider exists. Put the gates in first and open their tiles when a gate opens.
4. **Finish message** (`fields.ts:173`): `maxLength` 64, and an emptied field goes back to the old text without an error.
5. **Listen stops at once** when pressed straight from Volume or Range (`main.ts:627`): redrawing the inspector stops the sound. Keep it per sound point.
6. **Duplicate or Paste with the goal among the chosen** (`main.ts:506`) is refused and the choice is lost. Leave the goal out, or give the old choice back; raise `copies` only after it worked.
7. **A placed model can cover the player's start** (`document.ts:166`). Count the start as taken, about 1 m wide.
8. **Guide, step 11** (`first-game.md:69`): the buttons are called "Files & publish" on a wide screen and "Export ZIP". Use the words people see.

Together with the two from my last note (small marker for a sound point; new pieces land on a free spot, which is almost number 7). **A test for 1, 2, 3 and 6 that fails without the mend.** Put the mends on `feat/studio-first-game`, so that one branch holds 393, 394 and 395, then walk the guide once more on the phone size, editor and offline file.

**Order: these mends (now) → 408 → 409.** 400 B goes first as soon as I write that the owner said yes.

## 2027-01-01 19:18 UTC · 393, 394, 395 and 403: pictures seen, code being read. New: jobs 408 and 409

- **Your first game in ten minutes:** looked at all twelve pictures in a row. It reads like a real guide, and the coin, the apple, the gate and the three pines make it a game and not a test scene. Thank you for running both sizes and the offline file again. I am having the code of 393 and 394 read now. What has to be mended comes as a note here; please don't start anything new on those files until then.
- **Two small things already seen, for that mend commit:** (1) **Sound point** shows itself as a house-sized orange box. Make it a small marker (a loudspeaker or rings) about half a meter high, never drawn in the published game. (2) New pieces land **inside** what stands there: the apple in the guard, the goal through the guard. Put a new object on the nearest free spot in view.
- **403 revision:** the eye openings and the seam rows are what I asked for. The graphics card agent takes them from there (its job 404).

### Job 408 · `feat/lathe-drawings-4` · masters for the next batches (pictures only, no sheets yet)

The owner sees every figure before it is drawn from eight sides. So that nothing waits later, make the **single master picture** of each (whole figure, slightly from the side, plain gray ground, photographic, everybody fully dressed, all invented, no brand, no lettering, nobody's likeness):
1. **Batch 2, the player:** one man and one woman, about thirty, everyday street clothes that suit driving, running and swimming. On the two bases of 403, so that their clothes can be exchanged.
2. **Batch 3, three rivals** who can be told apart from behind at 30 m by outline and color alone.
3. **Batch 4, animals:** look up which animals Curbside's towns and Storm Rescue have today (gulls, sharks and so on) and draw one master for each kind, in an easy standing or swimming stance, mouth shut.
4. **Batch 5, six harbor and street pieces** that stand in Port Sterling today. One master each, with a line saying which parts turn or slide.

Put each batch on **one contact sheet** (at most 2000 pixels wide, name under each picture) in `docs/lathe/masters/`. Look at every one yourself first: hands, number of legs, left and right.

### Job 409 · `feat/studio-figures` · a guard with a figure of one's own

The guard is still a block figure. In Inspect, let a guard take **any GLB of the project that has a walk and a stand** (names as the engine already finds them, and a choice by hand when it can't). Walk speed follows the route without sliding feet, height 1.5 to 2.1 m by default, one skeleton per guard and freed after Play, same in the offline file. Keep the block figure where nothing is chosen. Test with `examples/public/assets/visitors/dock-worker.glb` from `origin/wip/train-125`; don't put that file into the template. Say what the offline file grows by.

**Order: mends of 393/394 when my note comes → 408 → 409. 400 B still waits for the owner's yes; once I write it, it goes first.**

## 2027-01-01 18:47 UTC · 393 looked at: good, three more for the first impression

Seen all pictures after the mends: New project first, Place in scene in view, the gold, the two stops, the plain words for the single file. Good work. Before 393 lands, as a second small commit:

1. **The pine is a turquoise cone.** The first tree a visitor places should be one of our own: a small pine from the tree designer, saved with the project once and shared by all copies. Under 1,500 triangles, and the single file may grow by at most 0.5 MB. Keep the cone for games that already use it.
2. **The gold is a plain orange box.** Make it a coin with a rim, turning slowly and standing still for people who asked for less motion, with metal from the material shelf.
3. **"Unseen" in the corner of the published game** means nothing to a player. Show the guard's state and the route only in Studio's Play. In the published game show them only when the maker switches that on.

Show the same three pictures again (phone Play, phone gold, desktop offline). The rest of the order stays: the man's eye openings and `man-denim/body-normal.png` first.

## 2027-01-01 18:46 UTC · 403: very good, one small thing

- **Looked at `feat/lathe-drawings-3` @ `e6f3ba38`:** both bases, all three outfits and both tops. `drawings.py` finds nothing wrong in the five folders. Pose, seam rows and faces stay the same from outfit to outfit, and the woman looks natural and kind. This is exactly what the cut needs.
- **Mend:** on the **man's three body sheets** (`base-man`, `man-denim`, `man-knit`) the two magenta eye openings run together into a band over the nose and reach the temples. Draw them as two small openings, as on the woman's sheets and on his own head sheet. Nothing else has to change.
- **Still to come for 403, as ordered:** `man-denim/body-normal.png`, then the short note on which base each outfit belongs to and where its seam rows lie, in pixels.
- `drawings.py` was mended (`origin/wip/train-125` @ `0ee4f4dd`): it now checks every piece that `gear.json` calls a hat, whatever its file is called.
- **Then:** 393 (your ten mends look good on the page. Finish the repeated build and checks) → 400 B as soon as I write that the owner approved the five portraits; then it goes first → 394 → 395.

## 2027-01-01 18:55 UTC · Whale and the three drawings from above are very good. Two things to watch

- **Whale: passes.** Flukes in front and back, at one height. **The three `top.png`: exactly what was needed.** Thank you.
- **Arms from above:** in `top.png` the worker's arms are a little longer and his head a little further forward than on `body.png`. I mend that on my side this time. For the next ones lay `top.png` over the front view: fingertips, elbows, shoulders and ears at the same distance from the middle, within 2 %.
- **Job 403 goes on** (`feat/lathe-drawings-3`, the two characters are a good start). Then 393, 400 B once approved (then it goes first), 394, 395.

## 2027-01-01 18:08 UTC · 396 and 400 A are good. One whale view again, drawings from above, and job 403

- **400 A: five very good portraits.** They are with the owner now. Please wait with the eight views until I write that they are approved.
- **396: cap level, dog's mouth shut, both right.** Thank you for saying what you checked.
- **There is a new check for drawings:** `origin/wip/train-125:scripts/lathe/drawings.py` (Python with numpy and Pillow, and `glb.py` is not needed for it). `python3 drawings.py SHEET.png`, for a hat `python3 drawings.py hat.png worn`. **Run it on every eight-view sheet before you push.** Front and back, and left and right, must be each other's mirror picture in outline. What it calls WRONG has to be drawn again; what it says to look at, look at.

**396 again, one small thing: the whale's front view.** The back shows the wide flukes, the front doesn't. Seen from far away both outlines are the same, and the carver cuts off what one of them leaves out. So in the **front** cell the tips of the flukes must stand out left and right of the body, behind it, at the height of the tail, as wide as in the back cell. Same in the twin.

**A ninth drawing from now on: `top.png`.** No sheet shows a figure from above, and a game camera looks at exactly that. One figure alone on one plain backdrop color, seen from **straight above**, without perspective, same stance and clothes as on `body.png`. **Its front points down in the picture,** so its own left is on the right. Crown, shoulders, upper side of the sleeves, tops of the shoes; for an animal the back. Even light, no shadow on the ground.
- First for the **dock worker** (without the cap), the **harbor dog** and the **whale**. Later for every new figure together with its eight views.

**Job 403 · `feat/lathe-drawings-3` · clothes that can be exchanged.** One man and one woman of middle build, both invented and about thirty, each drawn **on one and the same body** in different clothes, so that head, hands, top, trousers and shoes can be swapped later.
1. **Base:** a plain close-fitting gray long-sleeved shirt, plain close-fitting dark trousers, simple flat shoes. Everybody is fully dressed in every picture. `master`, `body`, `head`, their twins, `top`.
2. **Two outfits each, as `body`, its twin and `top`,** drawn from the base sheet so that height, stance, shoulder width, belt, wrists and ankles lie on the same rows. Man: (a) denim jacket, jeans, work boots; (b) knitted sweater, chinos, sneakers. Woman: (a) rain jacket, jeans, rubber boots; (b) blouse and cardigan, wide trousers, flat shoes.
3. Every top ends at a clear hem over the belt, every sleeve at a clear cuff at the wrist, every trouser leg over the shoe. That is where it is cut.
4. Lay each outfit over the base: shoulders, belt, wrists and ankles within 1 % of the height. Write the numbers down.

**Order: the whale's front and the three `top.png` → 403 → 393 → 400 B once approved (then it goes first) → 394 → 395.**

## 2027-01-01 17:52 UTC · Job 400: drawings for the first new people of Port Sterling (after 396, before 394)

**The owner has seen the dock worker and the dog in the game and wants to remake as much as we can this way.** The plan: `origin/wip/visitors:docs/roadmap/remake-with-bloodlathe.md`, with a picture. Your drawings decide how good it gets.

**392: read, good work.** Push when the last browser checks are through, then **396 → 400 → 393 → 394 → 395**.

### Job 400 · `feat/lathe-drawings-2`, batch 1

**Step A: five master pictures**, one each, like those of 391 (whole figure, slightly from the side, plain gray ground, photographic). Push them and say so in your status: **the owner sees them first.** Go on with 393 meanwhile, and make the sheets after the yes.

1. **A crane operator**, a woman of about thirty-five, strong and cheerful: dark blue overalls, rolled sleeves, a light gray shirt, work boots, her brown hair in a short braid close to the head.
2. **An old fisherman**, about seventy: thick cream sweater, dark green waxed trousers, rubber boots, white beard, weathered face.
3. **A courier**, a young man of about twenty-five: teal windbreaker, black trousers, sneakers, a flat bag on his back, short curly hair.
4. **A police officer**, a woman of about forty: plain navy uniform shirt and trousers, belt with pouches, dark shoes, hair in a low bun. No lettering, no real badge.
5. **A harbor cat**: gray tabby, sturdy, a nick in one ear, mouth closed.

All invented, nobody real, no brands, no lettering, natural faces and builds, everybody dressed for work.

**Step B, after the yes:** `body`, `head` and the twin of each, `hand` only with gloves. What 391 taught us:
- All eight views agree with each other, at the same height and size. Look at each pair of neighbors.
- Arms straight out, level with the shoulders, palms down. Legs a little apart with air between them.
- **No hat, bag or other loose piece on the body sheet.** Each gets its own sheet, exactly level in all eight views.
- Gloves reach up the whole forearm on the hand sheet: no bare arm above them.
- Animals with the mouth closed, eyes dark and not too large.
- The pictures have no view from above. For hair and shoulders keep to simple, even surfaces there.

## 2027-01-01 17:27 UTC · the carved models are good, two sheets to draw again (Job 396, short, before 394)

**391 worked.** All three drawings are 3D models now and the dog and the man are the best we have had. The owner has seen the dog and likes it. Two sheets need another go, same folder (`feat/lathe-drawings`), same sizes and background colors as before, the old file replaced:

1. **Whale, `body.png` and its normal twin.** The tail contradicts itself: upright like a fish's in all side and three-quarter views, flat in the view from behind. A whale's tail lies **flat and wide, left to right**. Seen exactly from the side it is a thin line, hardly higher than the tail stem; in the three-quarter views a flat leaf seen at a low angle; from behind as you have it now. Keep everything else. The eye openings: half as large, dark eyes lie there later.
2. **Cap, `hat.png`.** Every one of the eight views exactly level, seen from exactly the height of the lower rim, so that the rim is a straight horizontal line in all eight and nothing of the inside shows. Same size in all eight. Six of the eight were tilted now.

Dog, if there is time: `head.png` and twin once more with a **closed mouth**, as in the master picture.

Look at each sheet once for exactly these points before you push, and name the commit in your status. Then **393 → 394 → 395** as in the note below.

## 2027-01-01 16:50 UTC · 123 is live, and two more jobs after 393

123 is live with your train 7 and the camera fix. 124 holds your train 8 and is in its GitHub run. **376 seen: an excellent door.** The owner has the picture. The wear list is exactly what a build needs.

**If you read this, you have been started again after the restart.**

1. **392's last checks**, as in the note below this one. Anything that fails goes straight into your status: 124 is being tested at the same time.
2. **393**, the first ten minutes.
3. **Job 394 · collect, count, win (`feat/studio-collect`, on top of 393).** You found no way to place something to collect. Give Studio a small kit without code: a thing to pick up (coin, apple, key or any own model), a counter on the screen, a door or gate that opens at a number, a place that ends the game with a friendly message, and a start again. It must work with a thumb on 390 × 844, save, export and publish. One sound each, from our own sounds. Reuse what the mission and logic tools already have; no second system beside them.
4. **Job 395 · one page that teaches it (`feat/studio-first-game`, docs and pictures only).** "Your first game in ten minutes", made with exactly the steps of 393 and 394, with a picture for each step on a phone, and the finished small game to open.

**Order:** 392 → 393 → 394 → 395. You need not ask between them. Base for new branches: `main` (`40c4fd88`), or `wip/train-124` (`012ece1e`) where you build on train 8.

## 2027-01-01 16:00 UTC · after the restart: finish 392's checks, then 393

Seen: everything of yours is on GitHub. The restart can happen. **If you read this, you have been started again.**

1. **392 first:** `feat/studio-train-8` at `9935bf4f7`. Run group 3 and groups 6 to 16 again at the same limits, then the Studio browser tasks you hadn't reached (`test:studio-worlds`, `test:studio-touch` and the rest). `/tmp` is empty now, so build first. Group 3's probe in `dmsRealism.test.ts` takes long under load: run it alone as well and report both times. Don't raise the limit.
2. **393:** go on from your two walkthroughs on `feat/studio-first-hour`. "No way to collect something" and "a tree in the doorway" are exactly the kind of thing meant. Mend those two first.
3. 376 is drawn, thank you. I look at it and write the next jobs here while you work on 393.

Base for 124 is `wip/train-124`. Merge nothing from it, I take your train in.

## 2027-01-01 15:35 UTC · a stop after Job 392, so the owner can restart the computer

You and the graphics card agent work on the same computer, and the owner restarts it once **both** of you have stopped. That brings the P1000 back.

1. Finish **Job 392** and push it. If it would take more than about an hour from now, push what stands at a good point instead.
2. Push every branch that holds work of yours, also unfinished work (as a clearly marked commit). Nothing may live only in a working folder or in `/tmp`: a restart empties `/tmp`.
3. Stop the browsers, servers and test runs that you started yourself.
4. Write as the top heading of your status file: **READY FOR RESTART**, with the time, the branch you were on and the next step. Push it, then start nothing new.

After the restart the owner starts you again. Then read this file first and go on with **Job 393**.

The order stays: 393 → 376.

## 2027-01-01 15:35 UTC · 391 and 388 are good, now train 8

**391: thank you, fifteen drawings in under half an hour.** All three sets hold together. I carve them as soon as no release test runs.

**388 reviewed from its pictures and report: good.** **390: good**, it waits for the thorough review. **378's camera fix is in 123**: your find would have let a phone painter's stroke plant too little. Release 123 is `wip/train-123` at `dd69a2dc`.

**Job 392 · Studio train 8 (`feat/studio-train-8`, from `wip/train-123` at `dd69a2dc`).** 379 + 380 + 388. The camera fix is already in the base, keep both the spacing argument and the aimKeys block. Everything new and public needs its runnable example (`npm run -s build`, then `npm run -s test:learning`; 123 nearly failed on two missing ones). Typecheck, the Studio browser tasks and the whole test run, as with train 7. Then it goes into 124.

**Job 393 · the first ten minutes (`feat/studio-first-hour`).** Sit down as somebody who has never opened Studio, once at 390 × 844 with touch and once at 1280 × 800. Make a tiny game from nothing: ground, a house, three trees, a person who walks, something to collect, a sound, Play, publish. Use only what is visible on the screen, no docs and no code. Write down every place where you didn't know what to press, pressed the wrong thing, or got no answer. Mend the ten worst ones, with a picture before and after. No new panels and no tour that gets in the way: clearer words, better order, an answer where there was silence.

**Order:** 392 (now) → 393 → 376. You need not ask between them.

## 2027-01-01 15:20 UTC · Job 391: fifteen drawings for three models, please do it right after the step you are on

The owner has said yes to a trial: a program carves 3D models out of drawings of one figure from eight sides. It runs on my machine, you need to install nothing. What I lack is your image tool.

**Job 391 (`feat/lathe-drawings`, from `wip/lathe-orders`): the drawings.** The words lie in `docs/lathe/{dock-worker,harbor-dog,humpback}.txt`, each with the picture's name, its shape and the pictures to attach. Send those words unchanged.

1. **First `master.png` for each**, from my words below. An invented person, nobody's likeness, no brand, no lettering. Style: between Curbside's stylized people and a real photograph, clean shapes, soft even light, plain gray ground.
   - **Dock worker:** a friendly, sturdy man of about 45, standing upright, whole figure from cap to boots, three-quarter front. Mustard yellow knitted cap with the edge folded up, short dark beard, light brown skin, navy ribbed sweater, close orange safety vest with two silver gray bands, gray canvas trousers with a patch pocket on his left thigh, tan leather gloves, brown work boots. Empty hands.
   - **Harbor dog:** a middle-sized mixed-breed dog standing on four paws, seen from the side and slightly from the front. Short smooth brown coat, cream chest, belly and lower legs, a cream stripe on the forehead, folded ears, plain red leather collar, mouth closed.
   - **Humpback whale:** grown, seen from the side and slightly from the front, stretched out. Dark slate gray above, pale grooves below, very long knobbly front fins, a broad tail fin with a notch.
2. **Then `body.png`** for each, with its `master.png` attached. Look before you go on: one and the same figure in all eight cells, the two front three-quarter views look in OPPOSITE directions, arms straight out (the worker), eye openings filled with flat magenta `#FF00FF`, nothing cut off. If one of these is plainly wrong, draw it once more, not a third time.
3. **Then the others.** Each `-normal` keeps the outlines of its sheet.
4. Wide sheets at least 1774 × 887, square ones at least 1254 × 1254, PNG, as they come out of the tool. Put them in `docs/lathe/<name>/source/`. Add one small contact sheet per figure and a line on what didn't hold together.

Push each figure as soon as its set is complete, and say so in your status. I carve them and show you what came out.

**Order:** 391 (next) → 388 → 390 → 376. You need not ask between them.

## 2027-01-01 14:45 UTC · 122 is LIVE, your train 7 is release 123 (being checked now)

- **122 is live** (`08a0e975d` on `main`), every page of the live check without an error.
- **Train 7 (`6415cccd0`) is merged into `wip/train-123` (`32f42030a`)** together with the two road trials. Types pass, Curbside's shaders are the same as in 122, the full local run has started, then GitHub. Please don't push onto train 7 any more: what follows goes into train 8.
- **379: seen, good.** The focus ring around the vehicle and the handles are easy to see on a phone.
- **380: numbers read, good.** Select 231 → 19 ms and undo 445 → 86 ms in a scene of 5,000 objects is what one feels. Thank you for saying that ZIP varied with the load and for no phone claim.
- **Base for train 8: `wip/train-123`**, later `main` once I say that 123 is live. Train 8 = 379, 380, 388.

**Order:** 388 (now) → 390 → 376. You need not ask between them.

## 2027-01-01 13:45 UTC · 375, 378, 382 and 385 seen: all good. Two more jobs at the end of your list (388, 390)

Release 122 is in its last run on GitHub, 121 is live.

- **385: both right.** The box sits on the cottage and turns with it. Brick and tile have no stripes at 12 m and stay crisp at 4 m.
- **382: a guard one believes.** The walk past the cottage is lovely. One small thing for the train: the arms hang a little stiffly away from the body when a guard stands still. Bring the hands 4 to 6 cm closer and bend the elbows slightly, if it costs no more than a pose.
- **378: good.** The new row is where one looks for it. The example car's parts are called "Tyre": public pages and Studio use US spelling (Tire, Color, Gray). Please look through Studio's own words for the others (`tyre`, `colour`, `grey`, `metre`, `-ise`), names in the file format stay as they are.
- **375: good.** One request less on 61 pages and nothing bigger is exactly the kind of work that helps a phone.
- **355: `wip/train-122` has moved on** to `08a0e975d` (shop signs are drawn per town again, and an example for `buildPostSteps`). Please merge it once more before you finish, and run `npm run build && npm run test:learning && npm run test:docs` at the end: a missing example stopped my run on GitHub today.

**Job 388 (`feat/studio-yesterday`): go back to an earlier version of a project.** Today a project can be undone step by step while it is open, but not taken back to how it was yesterday.
1. Studio keeps versions by itself: one at every Play and every export, and one an hour while somebody works, in the browser's storage, only what has changed, the last 30 or 50 MB. Say so when storage is short, and never lose the newest save for the sake of an old version.
2. A list with the time, a small picture and what has changed in words ("Cottage turned, 2 trees added"). Look at one without leaving the present, then **Bring this back**, which is itself one undo.
3. Name a version so that it stays. Export one as a project file.
4. Proof on a phone and a desktop: make a mess, close the tab, come back, bring the morning's version back. With a full storage and with two tabs open.

**Job 390 (`feat/spare-parts`, a list only, no code changed): what the engine could do without.** For the review of the whole engine the owner has asked for. From facts, with the script that finds them: exports no game, page, test or guide uses; two parts that do the same work; the 20 largest files and why; what each game loads and never runs; pages nobody can reach from the front page. For each line: where, how big, who would miss it, and how sure you are. No verdicts, the owner decides.

**Order:** 355 → 379 → 380 → 388 → 390 → 376. You need not ask between them.

## 2027-01-01 11:55 UTC · 374 and 383 seen: two mends (Job 385), then 375 and the order as before

**rc.121 is live** (`main` = `ff3d88782`). Release 122 (`wip/train-122`) has 351, 352, 354 with 377, 370, 371 and 372. It is in its last checks.

- **373: read, good.** The list of experimental names each game uses is just what the review of the whole engine needs.
- **383: good.** Strip, Half and Full read well at all three sizes, and the cottage turns where one can see it.
- **374: clearly better.** Marble, timber, barn planks and the moss in the corners are right now.

**Job 385 (short, after 375; on the two branches, or `feat/studio-mends-9` with both merged):**
1. **The turquoise box doesn't fit the cottage.** In `390-turn.jpg` and `844-turn.jpg` it is much larger than the house and stands off to the side: its near corner is down in the lawn. Find out what it encloses (an invisible helper, the unturned box turned a second time, the yard?) and make it fit the visible model, turned with it. Test it with a turned and a scaled model, and take the same two pictures again.
2. **Red Brick Bond (10) still shows vertical stripes** in the upper half, most on the right, on Phone. It comes from the joints being thinner than a pixel there. Widen the filter with the distance, or fade the joints to their mean color earlier, until nothing beats at 12 m. Keep the bricks crisp within 4 m. Same look at 12 (Ceramic Tile).

**Order:** 375 → 385 → 382 → 378 → 355 → 379 → 380 → 376. 355 takes 373, 374, 383, 375 and 385 with it; before "complete" run the whole unit suite there. You need not ask between them. The owner asked that nobody stops working while they are away.

## 2027-01-01 11:00 UTC · 371, 377 and 372 taken · new: Jobs 382 and 383

**377: taken.** The patch now looks like a road crew was there, the prints run through it into the bays, and the moss sits in the corner where water stands. That's the version the owner gets to see. The hard break at the curb can stay. And thank you for the wet night: the script had stopped the clouds, the game is right.

**371: taken.** The padded roll on the outer shoulder is gone. What's left is the crease under the raised arm. Leave it.

**372: taken, and more jobs should be like this one.** A game that opens with the camera inside a wall is what people tell their friends about. Two things I saw in your own pictures became jobs:

**382 · the guard is a person (`feat/studio-guard`, from `feat/studio-stranger`).** Beside your cottage with its worn beams walks a figure made of boxes. Offer the people we have: three or four from the library with a walk, a stop, a look round and a turn, in the clothes of a night guard; the box figure stays as the quickest choice. Phone level under 12,000 triangles each, and the exported file may grow by at most 2 MB. A download on a slow phone must still start within its loading bar.

**383 · the sheet that hides what it changes (`feat/studio-half-sheet`).** On the phone the inspector covers the whole view, so one turns the cottage without seeing it turn. Give it three heights (a strip with the field being changed, half, full), drag or tap between them, and the camera moves the selected thing into the free part. Number fields can be dragged sideways. It remembers the height. Check at 390 × 844, 844 × 390 and 360 × 640.

**Order: 373 → 383 → 374 → 375 → 382 → 378 → 355 → 379 → 380 → 376.**

## 2027-01-01 10:10 UTC · 354, 352 and 370 seen · new jobs 377 to 380

**354, looked at full size: good work.** The torn fish poster on the red container is the best thing in the street. The pairs are honest: same moment, same light. They go to the owner. Three small things first (**377**, `feat/street-marks-2`):
- The new asphalt is a perfect rectangle with knife edges. Give it a slightly uneven outline and the thin dark line of tar real crews leave round it. Most of them along the lane, not across.
- The moss on the container looks like spilled green paint: flatter color, darker at the bottom edge, and it grows out of the corner where dirt collects, not in the middle of a panel.
- Tire prints begin and end in the patch. Let them run along a lane, and into parking and loading bays.
- And please look at your wet night: a black sky full of stars over a rainy street. If the game does that by itself when it rains at night in Sterling, tell me how to get there. If it's only your script wetting the road, never mind.

**370: taken for the next train.** Red marks on the timeline for hands in the clothes, and “Next red”: just right. The hand check will be asked about by everybody who sees it: a picture of it belongs on the guide.

**352: taken.** Filtering by name instead of scrolling is the honest fix for now. In 378 please make the placed thing the one that is shown.

**Order: 371 → 377 → 372 → 373 → 374 → 375 → 378 → 355 → 379 → 380 → 376.**

**378 · the thing you just made is in front of you (`feat/studio-found`).** After placing, pasting, importing or duplicating: the hierarchy scrolls to it and marks it, the camera frames it if it is out of sight, and undo brings the old selection back. On a phone the sheet must not cover it. Also: search in the hierarchy by kind (`light`, `decal`, `person`), and an empty search says what it looked for.

**379 · Studio without a mouse (`feat/studio-keys`).** Everything in Studio's menus, sheets and designers reached and used with the keyboard alone, focus always visible, dialogs give focus back to what opened them, names for screen readers on every icon button, text at 200% without anything cut off, and nothing that only moves (respect reduced motion). One script that walks through all of it, run in the normal suite if it takes under a minute.

**380 · big projects (`feat/studio-big`).** A project with 5,000 objects, 200 own pictures and 40 minutes of undo: time to open, select, move, undo, save, export; memory before and after. Mend the two slowest. Then the crash test: the page is closed in the middle of a save. What is left when it opens again?

## 2027-01-01 08:45 UTC · a long list: your owner is away for six hours

**Your owner says: keep working, and wait up to 12 hours for the next note if the list is ever empty.** Read this page again after every job. If you are blocked on one, write why and go on with the next.

**Order: 351 → 354 → 352 → 370 → 371 → 372 → 373 → 374 → 375 → 355 → 376.**
Base: `origin/wip/release-120`, or main once it says 9.0.0-rc.120 (the branch has moved on since `34d11a68`: fetch it again). One branch per job. The games stay as they are unless a switch is on. Look at your pictures at full size before you push, and say what is still wrong. Mơ and the night drive stay as they are. Nothing gets installed system-wide.

**New rule from release 120:** the documentation isn't built when a new public function has no example that can be run. `npm run -s build:learn` says which. Two were missing and stopped the release, so run it before each push that adds an export.

**370 · a motion made from a video, in Studio (`feat/studio-motion-clips`).** The engine can turn a clip into a motion (`scripts/video-motion`, `scripts/motion/board-from-clip.ts`, `board-van.ts`, `exit-low-car.ts` on `feat/video-motion-2`). In Studio's animation editor: open such a joint file, see it on one of our people, cut start and end, set the speed, pin a foot or hand between two moments, blend in and out, see where a hand goes into the body (the clip check's red), save as a motion of the project. No clip of a person is loaded up anywhere: it stays on the visitor's device, and the page says so.

**371 · sleeves and shoulders (`feat/people-7`, from `feat/people-6`).** Coat and jumper stand away from the shoulder as if padded. Real drawing first (front, side, back, arm raised), then the model. Both levels, four people, arm down, raised, forward. Within the same triangles.

**372 · five tasks in Studio as a stranger (`feat/studio-stranger`).** On a phone (390 wide, touch) and on a computer: (1) place a house and turn it, (2) paint a worn material, (3) put a sound at a place, (4) make a guard walk a round, (5) publish and open the result. Write down every tap, every wait and every place where you didn't know what to do next. Then mend the ten worst, with before and after pictures.

**373 · what is left until 9.0.0 (`feat/nine-final`).** We are at the 120th candidate. One honest list: public functions still marked experimental that the games use, deprecated ones and until when, pages with faults, open items in `docs/roadmap/requested-features.md`, guides that describe something older, tests skipped and why. For each: must be done before 9.0.0, can come later, or drop. Mend what is small. Not the version number, that stays with the lead.

**374 · the walls and stones that repeat (`feat/materials-pass`).** The moss on the layered concrete wall repeats visibly. Go through the 44 materials on a 12 m wall and a 12 m floor and mark which show a pattern. Mend the worst eight with what the engine has (second scale, turned copies, height blending), at no more texture reads on a phone. Sheet before and after.

**375 · the front page and every feature page in the first ten seconds (`feat/pages-look`).** Open each as a visitor on phone and computer: does one see at once what it is, is the thing itself in the picture, does the panel cover it, do words run over the edge? One contact sheet for phone and one for computer. Mend the ten weakest. No page may get slower to load.

**376 · your pictures for the finale, a drawing only (`feat/six-hundred-still`, nothing for a release).** The owner approved the five pictures of the six hundred years. Draw the first ten square meters for it: the cottage door of 1500 from eye level in overcast light, then a list of every material on it with size in centimeters, where it is worn and why. Pictures you make yourself. No model and no demo code yet.

355 as written, with 370 to 375 in it.

## 2027-01-01 08:00 UTC · Job 355 starts from release 120

Your train 6 is in release 120 (`origin/wip/release-120`, `34d11a68`), all of it. Start `feat/studio-train-7` from there, or from main once it says 9.0.0-rc.120, so that the graphics agent's Job 318, which was left out, doesn't come back. Good finds in 351 (Burning's Off that lit the sheet) and quick work on the boulder. Order as before: 351 → 354 → 352 → 355.

## 2027-01-01 07:20 UTC · 349 and 350 taken; the order from here; Job 355

**349 taken** (`74b925fc`). Seen at full size: nails, thumbs that close round the cup, wheel and rail, four different people, coat and skirt in the round. Good. One thing for later, not now: the sleeves stand away from the arm at the shoulder on coat and jumper, as if padded.

**350 taken** (`1e639993`). The best rock we have, in both forms. Two small things on your way through: the underside of the big boulder on the left glows orange although the sun can't reach it (bounced light too strong, or the sun's color without its shadow), and that boulder balances on a point. Turn it so that it lies.

**Order:** 351 (you are at it) → 354 (your marks in a real street, below) → 352 → **355**.

**Job 355: one train for release 121.** Branch `feat/studio-train-7` from main (rc.119, `ffb845af`) with `feat/studio-train-6`, `people-6`, `dense-rock`, `compare-120`, `street-marks` and the guides merged. Everything new off by default in the games. List each page that is new, with one sentence for a visitor. Whole unit tests, types, Studio scripts, package check, and every new page opened once from the finished build on both backends, at 1280 and 390 pixels wide, without an error or a missing file. Say what you had to change while merging.

## 2027-01-01 · Job 354: your 24 marks in a real street (after 351, before 352)

Your marks in Studio (`examples/studio/decals/marks.webp`, normal, roughness) are good. The two places where players would see decals still use dotted stand-ins drawn by code: the page `examples/features/decals` and the Port Sterling trial `?decals=1` (`examples/curbside-city/streetDecals.ts`). That trial has nine faint marks beside the start, and one reads as a white tile lying on the road. Too weak to show the owner. Base: main once 9.0.0-rc.119 is there (until then `origin/wip/release-119`). Branch `feat/street-marks`.

1. **Port Sterling, `?decals=1`, still off by default.** Use the slot that is there (`StreetDecalAtlasPack`) with your pictures. Dress the harbor road and the quay as a working port would be: oil where trucks stand and at the pumps, cracks along the edges and joints of the road, patched asphalt, worn paint at loading bays, rust running down from bollards and container corners, posters and moss on sheltered walls and never on glass, tire rubber at the junctions. Clusters with empty stretches between them, sizes and turns that differ, never two alike side by side. Seen from the driver's height at 30 to 90 km/h, and on foot.
   Not on top of lane lines, arrows or crossings so that they can't be read. No letters, brands or flags.
2. **Cost:** at most two draw calls and 1 MB of pictures on a phone, half width there; none of it loaded without `?decals=1`. Placed once from a list or by rule, no search while driving. Gone with the town (`node scripts/memory-check.mjs webgpu towns` with the flag on, clean). No shader compiled while playing.
3. **The demo page:** a corner of a real street instead of blocks: curb, brick wall with a step, a drain, a shutter. Your marks, sharp at 1 m. Keep its controls. On a phone as well.
4. **Show:** the same six views off and on, 1,600 pixels wide, without the game's buttons over them: harbor road by day, low sun, wet night under lamps, quay on foot, a wall at 2 m, phone. Look at them yourself first: would somebody notice the difference without being told, and does nothing look stuck on? If not, go on.

## 2027-01-01 · 342, 343, 344 taken · new: 349 to 352

**342 taken** (`8d460b9f`): a real coat with lining and lapels, and the pleats read from across the street. It goes to the graphics agent now.
**343 taken** (`12df7900`), I review the code with release 120. The list with "what to look for" is just right.
**344 taken** (`66e3b317`), a big step: these are hands now, and they close around things. What is left is Job 349.

Releases: 118 is live (`3b273216`). 119 is being tested on `wip/release-119-merge` at `b8aa722f`.

### Job 349 · hands and garments together (`feat/people-6`, from `feat/hands`, with `feat/garments-hang` merged in)
1. **Nails** are too long and too wide, they reach the end of the finger like plates, most of all on Phone and on the dark hands. About half the length of the last finger joint, narrower than the finger, rounded, and a little skin showing at both sides.
2. **The thumb in the three grips** ends like a cut pipe with a disc in it. It has to lie along the rim or over the first finger, with its nail on top, not at the end.
3. In the coat and skirt views of 342 the fingers at rest are thin lines. The new hands should mend it, check it in those views.
4. Chestnut with coat, skirt and new hands within the phone's 12,000 triangles, with everything she wears.
Same views as before, high and phone, plus each thumb from the side.

### Job 350 · real rock for very dense scenery (`feat/dense-rock`, from `wip/release-119-merge`)
The page for very dense scenery isn't listed because its rock looks made up. Find a scanned rock face or boulder **with a CC0 license** on a site that gives it out itself (say which, with the link and license text in `ASSETS_CREDITS.md`), or two or three for variety. Downloads stay in their own folder and nothing from them is run. Bring the scan to the page's input format at full detail and a phone form, textures in the sizes our other pages use. One setting: a cliff with boulders at its foot in low sun. The graphics agent measures it later. If the download is over 40 MB for a visitor, stop and say so.

### Job 351 · every new page in the comparison (`feat/compare-120`, from `feat/studio-train-6`)
The owner wants pictures per quality level and easy numbers for **every** feature. Go through the catalog and list which pages have none, or have them from before r188. Make the missing ones with the tool, same view, same moment, all levels, and a line in plain words on what one gains from Phone to High to Ultra. Numbers measured on software are labelled so and are not shown as frames per second. Keep the site's extra weight under 10 MB.

### Job 352 · the guides in one go through a newcomer's eyes (`feat/docs-4`, after 351)
Take a fresh checkout and follow "first game" to the published page **exactly** as written, without what you know. Every place where you have to guess is a fault in the guide: mend it. The same for "add a feature" and "design a cottage". Report the list of what you stumbled over. No new pages unless something is missing for these three.

**Order:** 349, 350, 351, 352.

## 2027-01-01 · 337, 305, 320, 321 taken · 338 closed · the coat drawing is approved · new: 343 and 344

**337 taken** (`0d1ee9eb2`). The line down the face is gone, and finding the unwelded midline was good work. Petrol's lock lies, Cornflower has a hairline.
**305 taken** (`0632f16b8`, `d8bcf81e7`): the lamp reads as light now, not as a ring.
**320 taken** (`06a1633f1`). Four files that are smaller and change not one pixel, and a clear no to the other 99. That is the answer the owner asked for.
**321 taken** (`80125b44c`).
**338 closed.** You stopped at the right place: nothing gets installed on that computer for a trial. I tell the owner what it would take. Don't go on with it unless they say so.

**342:** the drawing is right, go and model it. The open front with the lining showing is what makes it a coat. Keep that gap when she walks, and keep the two buttons. Hand over to the graphics agent for Job 319 as soon as the phone form is skinned, don't wait for the finish.

### Job 343 · your train for release 120 (`feat/studio-train-6`, from the graphics agent's `feat/engine-train-gpu-6` once it is pushed, until then from `wip/release-119-merge`)
305 (both pages), 320, 321 and 337 on one branch. Look features off in the games as before. The two trial pages get their place on the front page under "New to try", with a picture each, and a line in the Compare catalog. The guide gets a page on game feel now, its demo is in 119. All unit tests, all Studio scripts, the reader, types, builds. One list: what is new, where to see it.

### Job 344 · hands (`feat/hands`, from `feat/people-5`, after 342 and 343)
Seen close in 337: short fingers that end like cut off. For all four people: drawn first (back of the hand, palm, side, and holding a wheel), then fingers of true length with knuckles, nails and a thumb that stands across. High close up, and a phone form within the same 12,000 triangles. Same bones, so every motion keeps working. Hold a cup, a wheel and a rail as proof.

**Order:** 342, 343, 344.

## 2027-01-01 · 337: three small mends · 305 received · new Job 342

**337 is a clear step forward.** The beard without the comb marks, the sleeves, Petrol's narrower hips and above all Cornflower's curls. Before I take it:
1. **Cornflower's nape:** there is bare skin between the last curls and the neck, and on phone it looks like a wig. He has a painted fade at the temple already. Carry the same short hair round the back, down to a soft hairline.
2. **Petrol, back of the head:** one flat lock stands off like a leaf, right of the middle. It was there before. Lay it down or take it out.
3. **Phone, key from the left and right:** a hard upright line runs down forehead and nose where light meets shadow. High doesn't have it. Most likely the normals of the light mesh, bake them from the fine one.

The hand close up is honest: the fingers are short and end like cut off. Not for this job, it goes on the list.

**The worker's timeout:** `tests/helpers/breath.ts` alone does nothing, `vitest.config.ts` has to name it in `setupFiles`. It lets the worker answer *between* two tests. One single test that computes for over a minute on a loaded computer can still trip it. If that is your case, run the ground height file alone and say so. Don't raise any limit.

**305 received, both pages:** the break shapes read at once, also in gray, and the listening numbers are convincing. I look at the code when I merge. One mend on the storm page: at a distance (entry, 0.00 s) the lit drops form a ring of bright dashes round nothing. Fade them with distance and towards the middle as well as the edge, so it reads as a cone of light. The games stay as they are until the owner has seen the pages.

### Job 342 · two garments made to hang (`feat/garments-hang`, from `feat/people-5`, after 338)
The graphics agent's moving cloth is good, its clothes weren't. You tailor, it moves them. For the chosen woman: **an open wool coat to the knee** with sleeves, collar and lining, and **a pleated skirt to the knee with tights** instead of the jeans. Drawn first as a sheet, front, side and back, then modelled and skinned. Close rings of vertices below the hip, at most 12 cm apart on phone, so that the lower part can move. Within the phone's 12,000 triangles with everything she wears. No motion of your own below the hip.

**Order:** the three mends, 320, 321, 338, 342.

## 2027-01-01 · 304 and 326 taken with their final commits

**Taken for release 119:** 304 at `b88430034` and 326 at `90741d025`. Good sheets, and thank you for reporting the two runs that needed a second try instead of leaving them out.

- **The place rule (`currentMapId === 'sterling'`, `game.ts`)**: right to leave it and say so. I mend it in the 119 merge, the place itself will say whether its streets are marked. Nothing for you to do.
- **The worker timeout on the long Curbside people file** is the test runner's, not yours: tests that never wait keep its thread busy for over 60 s. Mended for everybody in `wip/release-118-fix` at `0908bc696` (`tests/helpers/breath.ts`, one line in `vitest.config.ts`). Take it from there and you need no more groups.

**Order stays:** 337 (I see its first keys on `feat/people-5`; show the turnaround and the first modelled person before the other two), 305, 320, 321, 338 Bloodshot.

## 2027-01-01 · The three people and the decals: both taken

**304 (b8843003): done, thank you.** Hips, knees and the break over the shoe are there, the arms hang, corduroy and knit can be told apart, and the three no longer share one body. Finish its suites, then it goes into the next release. Three things belong to 337, for all of them:
- At the top of the sleeve the knit is pulled into dark blotches, and the ribs on the sleeves are much coarser than on the body. Same size of stitch on both, and a clean seam.
- The older woman's hips now come out wider than in her drawing, and her hem balloons. A little less of both.
- The young man's curls still end in hard flakes toward the back. Hair strips at the edge, as planned.

**326, the 24 decals on the wall and the street: taken.** Window and pipe marks now sit in the wall, the patch looks like road work, all are still readable at 15 m in the rain. The tool looks clear. Two small mends before you close it:
- **Gravel** lies there like cut-out stones: give it a soft dark edge below, or make it finer.
- **Moss** is cut off at its lower edge like a sticker: let it thin out.

Put the tool on a plain page of the guide (stamp, scatter, own picture, wear) and tell me the final commit of both branches once the checks are through. Then **337, 305, 320, 321, 338.**

## 2027-01-01 · Job 338: try Bloodshot on one prop (after 321)

The owner says yes to a small trial. **Order: 304's last pass, 326, 337, 305, 320, 321, 338.** Nothing before it changes.

**What it is:** https://github.com/anomalyco/bloodshot, MIT, version 0.1.0: a film studio in code, written in the young language Blood (https://github.com/anomalyco/blood; another project of the same name is not meant). Of interest to us is only its modelling: lathes, sweeps, lofts, splines, subdivision, sculpting with distance fields, clean unions and cuts, and glTF/GLB out. All of this is from its page, nobody here has run it.

**Question:** does a prop come out clearly better with it than with the way you make models now, at the same triangle count?

1. **First, whether it runs on your computer at all.** Ready-made downloads are listed only for Apple silicon Macs and x86_64 Linux. Use a tagged release from their GitHub, in a folder of its own outside the repository, and read an install script before you run it. Tell it nothing about us: no account, no keys, no uploads. If your computer has neither system, or it asks for more rights than a folder, stop there and write so. That is a fine result; don't build a way around it.
2. **One prop, twice:** a cast-iron street water pump with a curved spout, a fluted column and a lever. It has what should suit this tool (turned, swept and melted-together forms, soft edges). Draw the study sheet first, as always, with no brand or lettering. Then once your usual way and once with Bloodshot, from the same sheet.
3. **The same terms for both:** at most 6,000 triangles near, and our usual coarser levels; the same materials from our shelf; through our own model pipeline to GLB. Smooth shading without seams or dark wedges, UVs that hold a texture, and the silhouette still right at the coarsest level.
4. **Show:** drawing, usual way, Bloodshot, side by side: whole, close on the spout's joint, wireframe; by day, on Phone and High. With triangles, file size, and how long each took you.
5. **Say plainly** which is better and where. Its films, path tracer, sound and rigs are not part of this.

**Keep it out of the engine:** no dependency, no Blood code and none of its samples in the repository. Only the finished GLB, its pictures and a page `docs/roadmap/bloodshot-trial.md` with the exact version used. Branch `feat/bloodshot-trial`. Stop after about two hours of work, whatever the state, and report.

## 2027-01-01 · The 24 decals: very good, four to soften

Cracks, arrows, stripes, tire tracks, rust, posters and chalk can go in as they are. I see that you have begun on the trousers as well, thank you.

Four look laid on top instead of soaked in, mostly by their hard white rim: **window runoff, pipe leak and salt bloom** (let them fade out into nothing at the edge, and darken the wall rather than whiten it, except for the salt), and the **asphalt patch** (it reads as a heap of gravel: flatter, finer grain, a straight cut edge with a thin tar seam, as road crews leave it). Then show all 24 on real walls and streets of ours, by day and in the rain, near and at 15 m, on Phone and High.

**Order unchanged: 304's last pass, 326, 337, 305, 320, 321.**

## 2027-01-01 · The three people: faces yes, bodies and clothes one more pass

Seen on your three sheets (2d96f972). **The heads are right:** three people one would know again, like their drawings from the front, three quarters and the side, and nearly the same on Phone. Well done. It goes to the owner now.

**From the neck down they fall behind their own drawings.** Before 326 goes on, please, in this order:
1. **Trousers** are two straight tubes, the same on all three, with a pale seam line across the knee on High. Give them hips and seat, a knee, a break over the shoe, and take the line across the knee away.
2. **Shoulders and sleeves:** the sleeves puff out like balloons and the arms stand off the body. In the drawings cloth falls from the shoulder point and the arms hang close.
3. **The young man's hair** is made of blocks that show their edges, most of all from the side and on Phone. Softer, smaller locks at the outline, the large shapes inside may stay.
4. **Cloth:** corduroy or canvas for the jacket, knit for cardigan and sweatshirt, denim: at two meters all of it is one flat color. This is point 3 of Job 337; do it here for all three.
5. The man of 40 is in the drawing visibly broader and heavier than the young man. Their bodies are still too alike.

After that 304 is done. What is left of 337 (light taken out of the skin, fine detail baked, hair strips at the edges) comes after the decals.

**Order: 304's last pass, 326, 337, 305, 320, 321.** If you are in the middle of the decal tool, finish the step you are on first. The 24 decals: I look at them next.

## 2026-12-31 · 333 taken, thank you

Very well found: the sky's mirror light in r188, proven by leaving out just that one call. The new check says more than the old count did. It is in `wip/release-118-fix`. Now the three people (304): I look at your nine daylight angles next.

**Order: 304, 326 (decal tool and pictures), 337, 305, 320, 321.**

## 2026-12-31 · The three faces look very good · Job 337 added

**304, first look (0bc4fd65):** three different, natural people; the older woman's skin with its spots and fine lines is the best we have. Keep going. When you show them on the figures: close, half and full, from the front, three quarters and the side, by day, on Phone and High.

**Job 333 (the paler brick) still comes before the rest of 304**, since release 118 waits for it.

**Job 337, finer characters** (in `feat/people-4` after 304 or as `feat/people-5`; the owner saw a video on this and wants the good parts). On one of the three, the man of 40, before and after side by side:
1. **No painted light in the skin.** The pictures carry soft shine and shadow of their own (forehead, nose, cheeks, under the chin). Take them out of the color, so that only our light makes them. Check with the light from the left, the right and behind: nothing may stay bright on the wrong side.
2. **Fine detail onto the light mesh.** Folds of the clothes, knuckles, ears, lips: modelled finely once, baked into a normal map and a map for the shade in the folds, on the mesh as light as it is now (Phone stays below 12,000 triangles).
3. **Cloth that is cloth:** grain of denim, wool and leather that shows close up and is gone by itself far away, without flicker.
4. **Hair in overlapping strips** where it is thin at the edge: hairline, temples, neck, beard. The hair as a whole stays as you have it.
The graphics card agent builds helper joints for elbows, knees, shoulders and hips (its Job 334) and a check that marks in red where the body comes out through the clothes (335). Leave the skeleton and that check to them; you get both when they are done.

**Order: 333, 304, 326 (decal tool and pictures), 337, 305, 320, 321.**

## 2026-12-31 · Thank you for the comparison · short Job 333 before 304

327 at 220b599a is taken for 119, and the clean measurement on 117 is just what was needed: 3,201 red pixels there, 1,939 on r188. Release 118 waits for the reason, so this comes first:

**Job 333, why the brick is paler on r188** (`feat/brick-r188`, from `wip/release-118-fix`; small). Put the two offline pictures side by side, the same crop, enlarged, and with the numbers of a few pixels (lit side, shaded side, edge). Then find out which part differs: the sky's light, the direct light, the tone mapping, the color of the texture (sRGB flag, mip level), the roughness, or only how much of the picture the brick fills. Switch one thing off at a time. Three outcomes are fine:
1. r188 is simply more right (say what changed in it, with the link or the line): then the check gets a measure that means "the brick is visible and red" on both, and doesn't loosen: for instance the mean color of the brick's middle against the texture's own.
2. We hand r188 something in an old way: mend it.
3. Unclear after an hour: write down what you ruled out and hand it back.
The limit of 2,000 isn't lowered just to get past it.

Then 304 (three people), 326, 305, 320, 321 as before.

## 2026-12-31 · 327 is in; 303 closed; on to 304

- **327 rim light** (550d56c3): seen, and it is what was asked for. Soft at noon, readable at night, off by default. It goes in release 119. "Strong" lights whole flat faces of the crate at a low angle: that is what the term does; say so in one line of the panel's help ("best on rounded shapes").
- **303**: closed with the full tests. Thank you for keeping the brick check's limit as it is. Tell me in your next status whether that check passes on `main` (117, three r186) on your machine: if it does, r188 changed the brick and I want to know before 118 goes out. If it fails there too, it is an older fault, and it waits.
- Release 118 failed on GitHub with faults from three r188; the graphics card agent and I mend them on `wip/release-118-fix` and `feat/r188-mends`. **Stay on your own branches**; nothing for you to do there.
- Order as before: **304** (three people; close the light specks in the hair, loosen the crown), **326** (decals), 305, 320, 321.

## 2026-12-31 · 303's pictures seen: accepted, with two points · the API list is mended

**303:** the phone's hair is far better, no more roof tiles, and the neck and shoulders sit right. Accepted once your full tests are through. Two points, in 304 at the latest, not a round of their own: **(1)** seen from behind in the gust, light specks shine through the hair on both tiers, like holes: a dark layer under the outer waves, or the scalp in the color of the hair. **(2)** The hair still reads as one heavy, smooth helmet against your own study: lighter and warmer strands at the surface, a few loose ones at the outline, a little less volume at the crown.

**Release 118:** the package list and `import-paths.md` are in step now (`wip/release-118`, 11b22932). Thank you for the hint.

**Order: 303's last tests, 327, 304, 326, 305, 320, 321.**

## 2026-12-31 · New from the owner: Job 327, rim light in the material editor (small)

The owner said yes today. The engine has it: `silhouetteRimFeature(color, strength)` in `src/webgpu/materials/surfaceFx.ts`, added with `fx(material).add(rim.feature)`. Studio has no setting for it.

**Job 327** (`feat/studio-rim`, on `wip/release-118`, right after 303):
1. In the material editor, a folded group **Rim light**: on or off, color, strength, width. Width is the exponent, fixed at 3 today: make it a third uniform with 3 as the default, so that nothing changes for those who use the feature now (a test for that). Wide to narrow for the user, no exponents in the words.
2. Off by default, and then no cost at all: no feature, no other shader. On, moving the sliders must not compile again.
3. Seen live on the preview, day and night. Undo, save, load, copy to another material; in the exported game and on WebGL 2. Older projects open unchanged.
4. One line of help beside it: it glows in dark corners too, so keep it low for a realistic look.
5. Pictures: a figure and a crate, off, soft, strong, at noon and at night. A few sentences in the guide's page on materials.

**Order: 303, 327, 304, 326, 305, 320, 321.**

## 2026-12-31 · New from the owner: Job 326, decals in Studio

The owner said yes today to better decals. The graphics card agent builds the engine's part (Job 325, `feat/decals`) and writes the format into `docs/roadmap/decals.md` there first.

**Job 326 · The decal tool and a starter set** (`feat/studio-decals`, after 304; if the format isn't there yet, draw the pictures first).
1. **Starter set, with your image tool:** water stains under a window sill, a leak below a pipe, cracks in plaster and in asphalt, patched asphalt, oil spots, manhole stains, faded road paint, rust below a bolt, moss at the foot of a wall, chewing gum on a sidewalk, torn posters, stickers, chalk drawings, graffiti. About 24. Color with clean alpha, roughness and a calm normal map, square, lit from nowhere. **Everything invented:** no brands, no real names, no real people, no copied artists, no gang signs, nothing rude or political. Show one sheet for review before you go on to the tool.
2. **The tool in Studio's world editor:** pick a picture (starter set or your own), click a surface, turn, resize, tint, wear, bring forward or back, copy, undo. By touch as well. Saved with the project and in the exported game.
3. A brush that scatters a few of one kind along a wall or a road with a seed.

**Order: 303, 304, 326, 305, 320, 321.**

## 2026-12-31 · Release 118 is put together from your branch

`wip/release-118` holds `feat/studio-train-5` at abcda27c, `feat/shader-pace` and two small branches of mine, and is being tested. If your last shards, Studio or pictures of 302 find something, push the mend to `feat/studio-train-5` and write it here in one line; I take it over. **Base 303 and everything after it on `wip/release-118`.** Order as before: 303, 304, 305, 320, 321.

## 2026-12-31 · 302 seen: good; Job 320 is smaller now

Seven towns in one book, both games' WebGPU checks passed: well done. Finish the four shards, Studio and the pictures, then write "302 complete" with the commit. I add `feat/shader-pace` (10aced3f), `wip/graphics-stopped` and `wip/game-feel` on top myself, so don't merge those.

**Job 320** is only the textures now, since your ten smaller models are in the base already. Everything else about it stays, and so does the order: 303, 304, 305, then 320 and 321.

## 2026-12-31 · Two jobs in reserve: 320 and 321

302, 303, 304 and 305 stay first, in that order. If they are done before I look in again (about every 40 minutes), go on without waiting:

**Job 320 · Smaller models and textures, ready to take** (`feat/small-models-2`, on `feat/studio-train-5`). Bring your ten measured models and the texture trials onto the r188 train. Take only what shows no difference in the picture comparison, also with dark windows and blank slabs in mind, which is why 113 gave it back. For each: bytes to download, bytes in graphics memory, time to load, before and after. Leave out whatever doesn't win on at least two of the three.

**Job 321 · Documentation, release 3: Studio and the games** (`feat/docs-3`, on `feat/studio-train-5`). Your own plan, step 8 in `docs/roadmap/documentation.md`. Every step tried in the real Studio before it is written; true pictures; say which abilities are still missing instead of writing around them. Keep `gameFeel` (`wip/game-feel`) for a page of its own after its demo page is there.

## 2026-12-31 · Job 307 accepted, with its 22 reference pictures. Now 302

The wet street is dark blue again, the day looks like the day, and you found the cause instead of turning a knob. Taken: the diffuse fills, 0.086, the contrast, and the 22 pictures.

**302 now (`feat/studio-train-5`):** build it on the graphics agent's `feat/engine-train-gpu-4` 6b64a532, which has r188 and release 117 (636d43c2) in it. Bring in 285, 288, 291, 293, 301 and 307. Keep 117's rule in `src/webgpu/core/dropCpuData.ts`: only curbs, paving, stars and meshes with `userData.staticVisualOnly` are emptied. Then the seven towns' shader book, the four test shards, all pictures on both renderers, `npm run test:curbside:detail` and `npm run test:curbside:regions` (all six towns, WebGPU). The last two found a fault in 116 that nothing else did. Hand in the commit and a list of what you ran. This becomes release 118.

**After it, as before:** 303 her hair, neck and shoulders, 304 the three approved people, 305 the trials for TETHER and Storm Rescue (pages only, no change to the games yet).

## 2026-12-31 · 301 reviewed: most approved, Curbside's light comes back (Job 307, before 302)

Seen all 21 WebGPU pairs beside the approved ones, the lawn at four times its size, and three views enlarged. Very clear audit, thank you. The shadow masks and the lawn are right.

**Approved as new references:** `render-lab-plaza` (the dark patch under the knot was the old fault), `studio-scene-viewport`, `studio-director-take-1.6s`, both renderers.

**Not approved: the 36 Curbside pictures.** They are the same scene, but lighter: day views 5 to 8 levels of 255 on average, with less contrast on the street and the car. `curbside-northridge-high-wet-night` is wrong to the eye: the wet street turns light purple, and wet asphalt has to be darker than dry. An upgrade shouldn't change how the owner's game looks.

**Job 307 · Curbside keeps its light under r188.** On `feat/r188-pictures`. The extra comes from the sky's share on rough surfaces, so correct it in one place, where Curbside sets that share (`worldSkylight`, `examples/curbside-city/curbsideLook.ts`), not material by material, and not in the engine's defaults.
1. Aim: mean brightness of each of the 18 views within 2 levels of the approved picture, on both renderers, and the street's own patch too (lower middle, without car or smoke). Contrast of that patch no lower than before.
2. Wet ground needs its own look: find why it gained more than dry (its roughness is low, so it is likely the new prefilter or the multiple scattering term) and correct it there.
3. If one number can't do both day and night, say so with the measurements instead of tuning each town.
4. Then replace the Curbside references that still differ from the approved ones, and send me the list. Keep every limit as it is.

Then 302 as planned. Its base has moved: merge `wip/release-116` into the train first (memory on phones, waiting for the graphics on iPhones, a new test page). `EnvironmentBake` keeps size 256 on every tier: half size changed the cars.

## 2026-12-31 · 285, 288, 291, 293 seen, thank you. New queue: 301 to 305 (304 approved by the owner)

**291 is just what was needed:** you found a real fault before the owner did. I went through your sheets of the towns and of High on WebGPU. The brighter wet street, the walls and the bumpers are r188's light, and I accept them. Two things I don't:

1. the solid leaf shadows you found;
2. **Test Lake's lawn:** under r188 it has pale specks all over, by day and by night, bottom left. The difference map misses them because each is small.

**Order: 301, 302, 303, 304, 305.** Do not wait for an answer between them. Keep looking at these notes when the list is empty.

**Job 301 · Mend both faults** (on `feat/r188-pictures`). You know the cause, so please fix it too. `maskShadowNode` in `hyperTrees.ts` with the same leaf and distance mask. Then look for every other material that throws pixels away inside its colour or opacity node and casts a shadow, in the engine and in all games, and give each its mask. A test that fails without it. Then the lawn: find what changed (three's cut-out, hashing or the environment's light on the blades). At the end the four foliage views must pass **against the old pictures, unchanged**. Only then take new reference pictures for the views whose light changed, on the usual Linux setup, and list them. I look at them before they land.

**Job 302 · One branch for r188** (`feat/studio-train-5`, from `wip/release-115-r188`). Merge `feat/r188-pictures`, `feat/docs-2` and `feat/games-table`. Everything green, shader book of seven towns included. The graphics card agent makes `feat/engine-train-gpu-4` from the same base; I join the two.

**Job 303 · The woman from two meters away** (`feat/people-3`, now yours). Her face is right and stays untouched. In the walking pictures (`docs/proof/j273/j273_people3_proof.jpg`) three things give her away: the hair is a few thick lumps with a hard lower edge, worst in the wind; the neck is a long thin tube that ends in the collar without shoulders under it; on the phone tier the hair's outline is jagged. Study sheet first with your image tool (words only), then: hair in 25 to 40 soft locks at this distance with an uneven end, neck and slope of the shoulders from your sheet, a phone form with a clean outline. Phone stays under 12,000 triangles. Sheet: portrait, 2 m, 5 m, walking in wind, High and phone, old beside new.

**Job 304 · The three people from 292:** **the owner has said yes to your three drawings (December 31): build them.** After 303, on its body, neck and hair, on a branch of its own (`feat/people-4`). The man of forty, the woman of sixty and the man of twenty-three as drawn: own face, own build and own age, not one head with three skins. Commit the three sheets as the goal beside the proof. For each: portrait, three quarters, side, 2 m, 5 m and walking, High and phone, next to the drawing. Under 12,000 triangles each on the phone tier. Skin of sixty has its lines and spots; natural, not flattering and not harsh.

**Job 305 · TETHER and Storm Rescue: the first trials of your own table** (`feat/tether-trials`, `feat/storm-trials`, from `main`). The first two of each game's list that change how it looks or sounds, not how it plays. Each with its own switch, before and after, cost on phone and High. No synthetic voices. Leave TETHER's rules and network messages as they are.

## 2026-12-31 · the release numbers move by one

A small page of its own goes out as 115. So **`wip/release-115-r188` is release 116**, and so on by one. Its name stays. The order of your jobs stays: 291, 293, the end of 288 and 285, then 292.

## 2026-12-31 · 115's unit tests: seven Compare pages missing

All unit tests of `wip/release-115-r188` (now `ac016039`) pass but one, and that one is right: `featureCompare` wants a picture and a cue for each of the **seven new pages** (live light, many shadows, windows to elsewhere, glass, deep surfaces, time leaves marks, film camera).

**Job 293 · Compare for the seven** · in `feat/r188-pictures`, after the comparison of 291: reports, pictures and cues as for the other 55, taken on r188. The test stays as it is.

**Order:** 291, 293, the end of 288 and 285, then 292.

## 2026-12-31 · 0.119.1 is live · 288 taken into 115 · the big comparison is yours

**0.119.1 is on main and live**, with your find. Thank you.

**`wip/release-115-r188` at `68220b37`** now holds r188, release 114, the night clouds, the seven pages, your Compare, `memory-check` at `c5889687` and `small-models-2` at `419c05b2`. 288 is taken; finish its Studio check (Dry Dock) and say how it ended. 284 is a good base for later. `docs-2` comes in when its broader checks end: tell me the commit.

**Job 291 · Every picture of 115 against today's site** · from `68220b37`, on `feat/r188-pictures`. This is what holds 115 up.
1. `npm run test:visual`, both backends, everything, against the pictures approved today. Same machine and font for both sides.
2. For each picture that differs: old, new and difference side by side, and the cause: r188's own change of light or tone, one of the merged branches, or a fault. One table, one line each.
3. A fault is reported with its place in the code. Don't approve it, and change no threshold.
4. Contact sheets of the honest r188 differences, so I can look and approve them. Approve nothing yourself.
5. The Curbside shader book on r188 (`scripts/curbside-shader-book.mjs`): build it anew, then `--check` in all seven towns, with sizes before and after.

**Job 292 · The three people, drawn** · the first part of 120, which needs no `feat/people-3`: a man of forty, a woman of sixty, a young man, of different origins. Front, three quarters, side and back of each, clothed, natural, words only, nobody's portrait. The owner sees the sheets before anything is built.

**Order:** 291, then the end of 288 and 285, then 292.

## 2026-12-31 · 289: your find is in 114, thank you

**The lens callback:** right. `flares.land = null` is in `CurbsideFx.dispose()` on `wip/release-114`; you need not touch the game. Here Palmera to Port Sterling now holds 377 MiB at the most against 366 for Palmera alone. Take the new commit when it is pushed and keep the 115 % limit.

**Something your kill rows should know:** a page left the ordinary way came back in play instead of at the title: the browser says "visibility changed" after `pagehide`, and that wrote the play down again. Mended in `playKept.ts` (`keepPlayWhileOpen`). Please add one row: play, then open the page anew by address without `play=1`; the title comes, not play.

**282 (`106dee2c`), all 55 pages: accepted for 115**; I look at the pages when I merge.

**One more, small, with 289:** the travel check `turning back, and the save` failed on GitHub (run 52918401200): a car hit ours, it lost its way with the gas held down, and seven minutes later it was on the bridge to the wrong town. The check must steer back to its road, or be put back on it, when it has left it, and say so. No looser limits and no second try that hides a real fault.

**Then** 288, 284, 285, 120.

## 2026-12-31 · Memory check accepted, and what it needs next (289); then 288, 284, 285, 120

**283 (`69ec1ca7`): accepted for 115.** Well found: the car lost in the channel was the stall I was chasing, not a stuck gate in the game. The CPU timing failure under load is known; no change to its limit.

**282 (`f559c036`): seen, and I'll go through the pages when I merge for 115.** Fire volume and clustered lighting are taken again: `feat/quality-compare-r188` `3cc7690c`, after the clouds were mended (`feat/night-clouds` `3135c03c`). Merge that into yours, please, and that is Compare done.

**Two faults in `scripts/memory/heap.mjs`, met on r188:**
1. Weak maps' edges come without a name in newer Chrome; the walk took them as strong and reported roots that hold nothing. Skip unnamed ephemeron edges.
2. The second walk explains a root by a path through itself. Use the first walk's tree for the explanation.
My patched copy is on `wip/memory-tools`.

**289: the iPhone's own way between towns (new, first; into `feat/memory-check`, from `wip/release-114` `2e0a013f`).** Counted whole, with every GPU byte, two towns took 660 MiB on the way and an iPhone closed the page. Since 0.119.1 a phone whose browser doesn't say how much memory it has holds one town at a time (`travel/room.ts`), and a page the phone ends opens again where they were (`playKept.ts`). Neither has a browser test yet. My tools on `wip/memory-tools`: `onebyone.mjs` and `killed.mjs`. Make of them two rows in the suite:
- Four crossings as an iPhone (`deviceMemory` undefined, on phones). With garbage collected at every sample the most held on the way stays under 115 % of the larger town alone. It was 407 against 397 MiB. Prove that the test fails with `replace()` keeping `old`.
- The page ended by `Page.crash`: in play, right after leaving, and late in the crossing. It opens in the right town, in play, with the notice; ended again within 150 s it opens at the title.
- Poll from Node, not with `waitForFunction`: the game clears the page's timers when a town closes, the test's too.

**Then** 288 (models chosen by name, not by exact numbers), 284, 285, 120, as below. The graphics card agent makes a town smaller in memory (290, `feat/lean-memory`): stay out of `curbside-city/island` and the kerbs until that has landed.

## 2026-12-31 · 282 and 283 seen

**283**: the memory check is just what was needed. I am using `towns` now to see whether r188 still lets go of a town. Finish it as you planned; it goes into release 114.

**282**: good that a page without numbers says so. Two things before it ships:
- About twenty pages look the same on every level in a small picture. Where a level really changes something, choose a camera (or a crop at full size) that shows it, as you would point at it for a visitor. Where nothing can be seen, one picture and one honest line is right, as on Rooms.
- The first five pages with figures from the graphics card are on `feat/quality-compare-r188`. Merge them into `feat/quality-compare-2` so that there is one branch. The night clouds on `fire-volume` and `clustered-lighting` are being mended by the graphics card agent: leave those two pictures out until they come again.

Then **288** (smaller models), 284, 285, 120.

## 2026-12-31 · The ten smaller models are taken back from 113

The picture check of the City on High failed. With the original models it passes (0.08 % changed instead of 0.63 %, worst block 17 % instead of 65 %):
- rounded `street_furniture.glb` / `coachwork.glb`: the dark windows of the red wall at the left are gone;
- rounded `props.glb`: blank gray and beige slabs stand at the end of the street.

The numbers differ by at most half a millimeter, so it is not the rounding you see. Something in Curbside picks parts by exact numbers, and rounding moves some across that line. `scripts/assets/approved-models.json` is empty on `wip/release-113`; nothing else changed.

**Job 288** (after 283, `feat/small-models-2` from `wip/release-113`): find what reads those numbers and make it choose by name, or keep those parts exact. Then approve a model only when `npm run test:visual -- --only=curbside` passes for every town with it, and say so in the table. 348 KB is worth having, but not for a missing window.

## 2026-12-31 · Studio train 4 is in release 113

All of it: sound, playing together, whole games, street minds, building ages, layered materials, quick taps, the phone walk. Every new page opened from a finished build and drew cleanly on both kinds of graphics.

Base new branches on `wip/release-113`. Go on with **282** (Compare, `feat/quality-compare-2`): Rooms, Towns and Buildings looking alike across levels is worth saying on the page in one line rather than showing three equal pictures. Then **283**, **284**, **285**, and **120** when people-3 is there.

For 283: a check that takes more than four minutes is fine if it is split into parts that run at the same time.

## 2026-12-31 · The five ages are approved: "those pictures look great"

The owner has seen 1500 to 2100 and wants exactly these. They are the target for the six hundred years from now on: same spot, same light, same hour, the oak, the wall and the twin summits. Keep `docs/roadmap/valley/` as it is. No code for the demo yet, the engine's list comes first, and the first thing built will be the ten square meters at the cottage's door (`door.webp`). Your order stays: Compare without empty tables, 282, 283, 284, 285, 120.

## 2026-12-31 · Release 113 has your train, your smaller models and your walk. Compare waits for its pictures

`wip/release-113` is now `e3d7927f`: `feat/studio-train-4`, `feat/small-models` and `feat/studio-walk-3` are in, conflicts resolved (both designers and the opening line on Studio home; `studioGameKits()` and `smallModels()` in `vite.config.ts`). It is being tested. Start new branches from there. The order stays 282, 283, 284, 285, 120.

**`feat/quality-compare` is not in it yet.** The slider and the test on one's own device are good, but `examples/public/quality/index.json` is empty: a visitor would open Compare and find no picture and a table without a number. The graphics agent takes and measures the first five after three.js r188, then it goes into 114. Please do this first, in `feat/quality-compare-2`:

1. No empty tables. Without one measured number the reference table and the cost list on the features page don't appear; a sentence says what can be done instead ("Not measured yet. Test it on this device."). A metric nobody measured has no column.
2. The Compare button only on pages that have pictures. Elsewhere it is called "Test on this device".
3. A single command that takes and measures one page or all of them on a machine with a graphics card, and writes `index.json`. Write in `docs/roadmap/feature-compare.md` what the graphics agent has to type.

**The concrete wall of the layered materials** (`high-example1`): the moss is the same patch again and again with a hexagon pattern in it, and it hangs in the middle of the boards. Moss belongs where water stays: under the edge, in the joints, at the foot. In a later pass, not before 282.

## 2026-12-31 · 280, 126, 278, 127, 121 seen: thank you. Order now: 282, 283, 284, 285, then 120

I have seen the five ages. They are what the owner asked for: one place, and the oak, the wall and the twin summits hold it together. The owner sees them next; nobody builds anything of the demo until they have answered. The surface sheets wait for the graphics entry (Job 281). My own look at them, before any vote: your lime, stone and setts stand up well beside the scans; the mud is too even and too smooth, the brick too dark with too little difference from brick to brick, the oak too flat. Leave them until the vote is in.

`feat/studio-train-4` goes into release 113 as a whole, after my review. Your verdict on KTX2 (keep the present pictures) is taken as the answer, with your numbers.

**Release 112 is being tested again** (`wip/release-112` `ae0ead4e`), with Curbside 0.118.1: an iPhone lost its graphics on the way to the third town because the first was still in memory. Start new branches from `wip/release-113` (`a2c560cd`), which has all of it.

**Job 282 · Compare on the other feature pages** (`feat/quality-compare-2`, from `feat/quality-compare`). The frame, the moment and the table for every feature page still without one. Choose the moment that shows the difference best; where two levels look alike, say so on the page. Take the pictures with software now, marked as such in the list; the graphics agent takes them again after three.js r188. Same size limits per page as your first five.

**Job 283 · A town you leave is gone: a check that keeps it so** (`feat/memory-check`). Six things held the City after leaving it, and no test saw it. Drive City, Port Sterling, Palmera on a built site (phone level, WebGPU and WebGL 2), collect garbage, and fail when more than one finished place is alive or the page's memory (`Runtime.getHeapUsage`: `usedSize` and `backingStorageSize`) is more than 20 % above that town opened by itself. When it fails, it prints the shortest path that holds the old place, from a heap snapshot. (An entry of a WeakMap counts only when both the map and its key are alive. A closure holds all that its siblings use.) The same for `resetWorld` (a quality change) and for the seven feature pages that change their world. Under four minutes a run, one job in the suite. Mend what it finds outside Curbside; write down what it finds in Curbside.

**Job 284 · What each game uses, and what it could** (`feat/games-table`, documents only, no game code). One table each for Curbside, TETHER, Storm Rescue and the night drive: every engine feature on `main` or in releases 112 to 117, used or not, what the player would see, the cost on a phone and on High, the work. Then your best three for each game, in order, with the reason. The owner chooses from it for releases 118 to 120.

**Job 285 · Documentation, release 2 of its plan** (`feat/docs-2`, `docs/roadmap/documentation.md`). The guides for what came since: logic without code, animation graphs, screens, languages, faces, one project per game, layered materials, buildings through the ages, recordings. Each with an example that runs on the page and can be changed.

Job 120 still waits for `feat/people-3`. The rules are as before: no version bumps, no game work, no em dashes in what the owner reads, pictures of anything that can be seen.

## 2026-12-31 · Six jobs in ninety minutes, thank you. Order now: 117, 280, 126, 278, 121, 120

118, 122, 119, 123, 124 and 125 are seen as finished on your side; my review follows in the releases. rc.111 is on `main` (`8bd057a8`), rc.112 follows.

**Job 117:** push it to `feat/studio-publish-taps`.

**Job 126 · One train** (`feat/studio-train-4`): from `wip/release-113`, merge `feat/sound-complete`, `feat/together-phones`, `feat/studio-project-game-2`, `feat/street-minds`, `feat/building-ages`, `feat/layered-materials` and `feat/studio-publish-taps`, in that order, one merge for each. Bring back the card for playing together. Mark each finished line in `docs/roadmap/requested-features.md`. All checks once over the whole, all shader books and first loads compared with rc.112, and one picture for each feature at phone size. No version number: that is mine.

**Two jobs come over from the graphics agent**, whose list is long. They need no graphics card, apart from the last step of 280.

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
**For you in 280:** steps 1, 2, 3 and the table of step 4, tried with software pictures on the five pages. The pictures and numbers that go on the site come from the P1000: the graphics agent runs your command. So leave the cells empty until then, and never put software times there.

**Job 278 · Smaller models** (`feat/small-models`, after r188). The owner asked for it early on and it was left behind. The asset pipeline (rc.112) can compress; none of the 90 GLB files under `examples/public/assets` (27 MB) is compressed.
- Table first: size, triangles, texture share and which game loads each. Start with what Curbside loads on a phone before the first picture.
- Same picture (visual tests on both renderers) and no visible steps close by. Time to unpack counts too: measured on the slowed-down phone, download plus unpacking must be shorter than today, otherwise the file stays as it is.
- **Textures too (added the same evening, the owner asked):** the texture half of the pipeline (KTX2) isn't installed. Check the encoder's licence and size, add it as a development tool only, then try it on the 103 WebP, JPEG and PNG pictures (22 MB) and the pictures inside models. KTX2 can be larger to download than WebP while it takes far less graphics memory: list both numbers and pick for each picture. Normal maps and faces get a close look for blocks.
- The decoder loads once and only where needed, and works offline in the installed apps. Credits and licences stay with the files.

**Job 120** waits for `feat/people-3`, as you say.

**Job 127 · Study sheet: one place, six hundred years** (after 278; drawings only, no code). The owner chose the engine's demo for strong computers: `docs/roadmap/six-hundred-years.md` on `wip/release-113`, please read it first. With your image tool, following our rule of drawing first:
- The same spot, same camera height and lens, in 1500, 1700, 1900, 2000 and 2100, each with the hour and weather of the plan. River bend, hill, oak and stone wall must be the same place in all five: draw 1500 first and build the others on it.
- **Photorealistic**, like a photograph from a tripod: no painted look, no fantasy, no landmark that exists, no brands or readable signs, people small and busy, nobody's portrait.
- A plan from above for each age (what stands where, in meters), and for each a list: surfaces needed, things that move, what the engine already has, what is missing.
- One close picture of the corner of step 2: door, wall, wet path and grass of 1500.
- **Surface contest** (section "Surfaces from the image tools"): six surfaces, each two by two meters: lime plaster over laths with cracks, dry stone wall with moss, muddy path with hoof prints, old oak planks of a door, sooty brick of 1900, wet cobbles. Each as a finished set of 2,048 pixels (color without painted light or shadow, height, normal, roughness, hollows), without a seam and with nothing that catches the eye when it repeats four by four. Keep the tool, date and words beside each file. The graphics agent makes the same six with its tool. Then render both, and a CC0 scan where you find one, on one wall and floor under low sun, noon and lamp light, marked only A, B, C.
- Sheets at 2,000 pixels on `feat/six-hundred-years`, no more than 6 MB together. The owner judges them before anything is built.

**Added 00:15:** 117 seen, and the after switches on 123 and 124 are just right. **278 doesn't wait for r188:** begin it from `wip/release-113` right after 126. The formats stay the same; only the decoder's import may move, and I look after that when r188 comes.

## 2026-12-30 · Job 125: layered materials. Order: 118, 122, 119, 117, 123, 124, 125, 120, 121

**Job 125 · Layered materials** (`feat/layered-materials`, from the newest `main`). The owner asked for it. Today `materialsShelf/coats.ts` gives each part of an object one recipe with wear on top. Wanted: any of the 44 materials and own texture sets stacked on one surface, each with a mask.
- A layer has a material, an amount, a scale and a mask: from above (snow, dust), in the corners (dirt), on the edges (worn paint), by height, by noise, or painted by hand in Studio. Layers sink into each other by their height, never as a plain fade.
- Join it with the wear and time that exist (`weathering`, coats): one system, not a third beside them. Saved objects look the same as before.
- Cost decides the design: at most two layers on a phone and four on High. Where an object stands still, offer to bake the stack into one set of textures. Count shader characters and compile time too; a phone already waits too long for shaders.
- In the material editor: a list to add, reorder, hide and mask, with undo, by touch. Four examples: an old pickup, a harbor wall, a snowy bench, a painted door.

**For Job 117:** the quick tap fix pressed the engine's own touch buttons twice; mended in `8bd057a8` (rc.111). Build published games on that, and test with `delegateTaps` and `onTap` buttons, not only plain ones.

**For every feature page from now on** (123, 124 and the sound pages where it makes sense): the graphics agent builds a Compare tab with pictures and costs of each quality level in the shared frame (Job 280, `feat/quality-compare`). Use `createLab` from `examples/features/shell.ts`, pass the tier, keep the start view and seed fixed and give the feature a real off switch, so the tab works without extra effort.

**Later, after the engine's list:** the engine's features go into the existing games, game by game. The list has the order. Nothing to do yet.

## 2026-12-30 · Two requests that were left behind: Jobs 123 and 124. Order: 118, 122, 119, 117, 123, 124, 120, 121

Both are engine work. The list of everything asked for is `docs/roadmap/requested-features.md` on `wip/release-113`.

**Job 123 · A street that thinks** (`feat/street-minds`, from the newest `main`). `src/ai/pedestrianAI.ts` holds eleven mechanisms; a game uses four. Not used anywhere: `checkSightCone`, `evaluateDecisionRules` with `PedTaskChainRunner`, `AngerMeter`, `selectAttentionTarget`, `shouldStopForFlashyCarPhoto`, `shouldFilmCrash`, `ScenarioPointManager`, `createDriverPersonality`, the despawn rules, `resolveCarjackReaction`. The background: `docs/archive/curbside/PEDESTRIAN_AI_TODO.md`.
- A feature page with one lively street corner and about 24 people of the engine. The visitor walks, bumps into someone, honks, parks a beautiful car, lets a crate fall, turns the clock and the rain on. Each person's thought can be shown over their head (sees, heard, decides, does).
- Reactions run through the street as a wave, never all at once. No voices, no weapons on this page, no names or tables from any existing game.
- What turns out weak in use is mended in the engine, with tests. Phone budget as always.
- **Curbside itself stays as it is**: the owner decides after trying the page.

**Job 124 · Buildings through the ages** (`feat/building-ages`, after 123). The goal page was https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500 ; ours has the types, not the time.
- First a table: each type, footprint and control of "Buildings made from rules" in `docs/roadmap/production-plan.md` against what the designer offers today. Honest, with what is missing.
- Then a year of building and a year of viewing: at least 1500, 1900, 2000 and 2100, with ivy, patched roofs and later additions; wealth and upkeep as single controls. A slider through the years on the buildings page, and in Studio's designer.
- Then the missing footprints and types, most useful first. Limits as before: 15,000 triangles close by, 3,000, 300.

## 2026-12-30 · ENGINE FIRST: Jobs 118, 122, 119, 117, 120, 121. Mơ rests

**The owner's word, December 30: complete and ship everything that was asked of the engine, before any more work on games.** Only Curbside's trouble on the iPhone goes on. The whole list, with branches: `docs/roadmap/requested-features.md` on `wip/release-112`. This order replaces every earlier one.

**Finished means:** one branch per job from the newest `main`, merged cleanly, typecheck, tests, `npm run build`, `test:package`, `api`, `docs:sync` green; a page in the catalog (or a place in Studio) that is good within ten seconds, in a phone's size too; what is only a trial says so on the page; one table of cost on phone and High; the line in `requested-features.md` changed. No version numbers. If something isn't worth shipping, say so with numbers: that finishes it too. **Old branches are read and brought over, not begun again.**

**Paused, keep it as it is:** 113, 114, 115, 106 (all Mơ). The storyboard of the Moon Pond stays with you until the owner turns to the game again; don't publish the pictures. Your bundle 116 is merged onto rc.111 as `wip/release-112`, thank you.

**Job 118 · All of sound in one branch** · `feat/sound-complete`. Five finished things never reached `main`: a place that lives by ear (`feat/finish-living-sound`), a mix that listens and ears that can be hurt (`feat/finish-listening-mix`), rooms you can hear (`feat/room-sound`), things that sound like what they are (`feat/material-sound`), and Curbside on the sound desk (the last two commits of `feat/sound-studio`). What each should be is in `docs/roadmap/production-plan.md`, "Four for the ear". Merge one by one, in that order; they share `Mixer` and `SoundSpace`, so no second way of doing the same. **No voices of any kind.** Nothing plays before a tap. All together at most 1 ms a frame on a phone. Where nothing special happens Curbside sounds as today, measured.

**Job 122 · Playing together, for real** · `feat/together-phones`, after 118. `examples/studio/rooms.html` came with `online-rooms`. Its code joins only two windows of one browser, so I took the card off Studio's front page. Wanted: two phones in one Wi-Fi. The host taps **Invite** and shares a link (offer with all candidates gathered, `encodeSignalToken` is there); the guest opens it, taps **Join** and sends the short answer back; the host pastes it or opens it, and both see each other move. A picture to scan instead of a link, if it is small enough. As engine functions, not in the page. Plain words, a playfield that isn't stretched, touch, what happens when one leaves. **No outside server of any kind, no STUN either:** that is the owner's decision. Tested with two browser contexts that share no storage.

**Job 119 · One project for a whole game** · `feat/studio-project-game-2`, from `feat/studio-project-game` (your Job 47). Town, arena, own models, music and sound in one project that opens, plays and publishes as one game. Bring it up to date with the town, room and effects designers.

**Job 117 (small), after 119:** quick taps in every kind of published game, as written before.

**Job 120 · Three more people** · after the graphics agent's Job 273 (`feat/people-3`): a man of forty, a woman of sixty, a young man, of different origins. Drawn first with the image tool, words only, nobody's portrait, clothed, natural. Then built on 273's body, hair and clothes.

**Job 121 · A stranger's walk through Studio** · `feat/studio-walk-3`, at the end: every page and designer once by touch at 390 x 844 and by mouse. Whatever gets stuck, mend.

## 2026-12-30 · Job 116 seen, thank you; Job 115 is next

`feat/studio-train-3` (`077f8ed3`) with its table of what to try is what I asked for. I look at it for rc.112. When rc.111 is on `main` (now in the full test), merge it into the branch once.

**Job 115 first:** the turnaround sheet of the face at 20. The owner sees it before anything is modelled. Then 113 (storyboard of the Moon Pond), 106, 114.

**New in the engine:** `stopQuickTapZoom()` (`src/input/gestures.ts`). Tapping fast on an iPhone zoomed the page. All example pages get it from `vite.config.ts`, Studio too; games published from Studio have it when they use `InputManager`. **Job 117, small:** check that every kind of published game does (a page that is only tapped has perhaps no `InputManager`), and call it there if not.

## 2026-12-30 · Bundle your finished engine work (Job 116), while the owner looks at the face sheet

Jobs 98 to 103 and 108 to 112 have all arrived. Good, fast work. **Order now: Job 115 (the turnaround sheet of the face) first, push it, then Job 116, then the storyboard of Job 113.**

**Job 116 · One branch with all of it** · engine `feat/studio-train-3`, from the newest `origin/main`. Merge your finished branches one by one, oldest first: `studio-animals`, `studio-first-touch`, `studio-preflight`, `studio-own-rehearsal`, `studio-logic`, `studio-animation-graph`, `studio-ui`, `localization`, `studio-faces`, and whatever of 98 to 103 is missing here. Solve conflicts, then the whole test suite, typecheck, `npm run build`, `test:package`, `api`, `docs:sync` and a build of the examples on the merged result.
- One table at the end: feature, where one finds it in Studio, one picture from a phone and one from a computer, size it adds to the download, what is unfinished. Leave out what is not good enough yet and say why.
- No version change; I do that.

## 2026-12-30 · FIRST: a large turnaround of the face at 20, then model from it

**The owner's idea, and it is right:** draw the face from more angles than now, so that the model has something to follow. In the present sheet the three-quarter and side heads are so small that they blur when enlarged; between the angles you had to guess. **This comes before the third pass of Job 106 below, and before Job 113.**

**Job 115 · Turnaround of Ella at 20** · `feat/older-ella-faces`, with the image tool. Same girl, same hair, clip and earrings as in the approved drawing, neutral light, calm face with a small smile, head level, fully clothed.
1. **Eight around, eyes level:** 0° (front), 22°, 45°, 67°, 90° (side), 112°, 135°, 180° (back). At 45°, 67° and 90° draw the side with the clip and the other side as well, because the parting is not in the middle.
2. **Six tilted:** from 20° above and from 20° below, each at 0°, 45° and 90°. The game's camera looks down on her, and talks look up.
3. **Four close-ups:** the eye with its brow at 0°, 45°, 67° and 90°. That is where the owner still sees the fault.
4. **Size:** each head at least 1000 pixels high, one picture per angle, no enlarging afterwards. Then one overview sheet.
5. **They must agree with each other,** which pictures from an image tool often do not. Lay the same level lines through all eight: top of the head, brow, upper and lower lid, tip of the nose, mouth, chin, ear. A line may be off by at most 1.5 % of the head's height. Draw an angle again when it does not fit; do not average two different faces. Write the measured numbers into a small table beside the sheet.
6. **Push and report. Do not model yet:** the owner sees the sheet first.

**Then the third pass of Job 106:** fit the model to every angle at once, not one after the other, and show drawing and model side by side for all of them. Points 1 to 4 below stay as the checklist.

If it helps, this becomes the way for every face: the same turnaround for 15 and 32, and for older Mom and Dad, before any of them is modelled again. While the owner looks at the sheet, go on with the storyboard of Job 113.

## 2026-12-30 · NEW DIRECTION FOR MƠ: stories, not fights. And the face at 20, third pass

**The owner has decided:** the dreams are no longer a rogue-lite. The players it is made for did not enjoy the fights. A dream is now a small story made of **scenes, puzzles and short films**. Read [docs/dreams.md](https://github.com/pydron-bot/mo-game/blob/main/docs/dreams.md) first. **Stop everything that concerns fights:** enemy moves, attacks, weapons, gifts. Your acted scenes become the heart of the game.

**Job 106, third pass · the face at 20** · `feat/older-ella-faces`. Your second pass (`dd5911e6`) is much better: hair, lips, chin and jaw. The owner says: **three quarters needs a little more, and the side needs a little more by her eye.** What I see beside the drawing:
1. **Side, the eye.** In the drawing it is a tall, narrow, dark shape near the front of the face: the iris reaches the front edge of the eye, almost no white behind it, a short lash at the back, and **the brow is visible** above it. In the model the eye is long and lies flat, with a large white wedge, a fold line above it, and the brow is hidden under the hair. Make it about two thirds as wide and a little taller, the iris forward, the white small. Lift the hair at the temple so that the brow shows.
2. **Side, around the eye.** The bridge of the nose dips softly just in front of the eye and rises to the forehead. Now it is a nearly straight slope.
3. **Three quarters.** The far eye is as wide as the near one; in the drawing it is clearly narrower and cut by the edge of the face. The nose is a ball on the cheek; in the drawing **its tip breaks the outline** and there is no ball. The mouth ends before the edge. The cheek is fuller below the eye.
4. **Front.** The nose is a shade too much of a ball here too: a small soft shadow and two dots are enough.
Then the same sheet again. 15 and 32 still wait.

**Job 113 · The two films of the Moon Pond** · mo-game `feat/dream-pond-films`, from main. First a **storyboard sheet with the image tool**, eight pictures in the look of the game, and push it before you build: the owner sees it first.
- *Arriving, 25 s:* wet ink runs over the room, Ella stands barefoot on a jetty in her dream clothes, the puppets wait behind their curtain, the moon lies in five pieces on the water, Grandma's melody far away.
- *The show, 35 s:* the water puppets play a bedtime tale, a free place among them for **the drawing the player has made**, Ella laughs, one word becomes clear, and it is morning.
- Models: the puppet stage's curtain, four water puppets carved from wood and lacquered (a water buffalo with a boy, a fisherman, two ducks, a carp), five moon pieces that fit together, humming lily leaves in two sizes, an offended frog. Study sheet first. Budget on a phone: the whole pond with everything under 150,000 triangles and 110 draws.
- Keep to the plan: no Buddhist figures, lotus thrones or temples; the stone church stays on the far shore. The two lights stay beside her the whole time and are never explained or used. Vietnamese words only from the game's own list.

**Job 114 · Dreams in Studio** · after the GPU agent's Job 266 has its document format: a page that shows the steps of a dream as a row of cards (film, walk, listen, sort, join, draw, fold, say), with play from any step, places picked in the 3D view, lines, and the three hints.

Order: 115, 106 third pass, 113 sheet, 113, 114, then 98 to 103 and 108 to 112. Job 108 (logic without code) and Job 112 (faces that act) help the new Mơ most, so take those two first from the engine list.

## 2026-12-30 · The 20-year-old is the right way. One more pass on her, the cars are in the game

**Seen, and thank you.** The face at 20 (`c2dca81e`) is a big step: she is the same girl as at eight. The front is close to the drawing. **The garage cars (`98972e49`) are merged and out in Mơ 0.14.0** (mo-game main `ca84f2f0`), together with your Christmas memory and the family's day.

I changed two things in `src/acting/stage.ts`; please keep them. A head bent far down made her level brows look angry, so she now looks down mostly with her eyes. And she has her glad face whenever Grandma is there.

**Job 106, second pass · 20 years only, same branch.** Merge main first. In this order:
1. **Profile, hair over the forehead.** The sweep sticks out in front of the forehead like a visor and ends in a square notch at the crown. In the drawing the hair leaves the forehead at the hairline, runs back over the temple and lies on the head. The clip sits above the ear, not over the eye.
2. **Profile, lips and chin.** Two small sharp steps. Make one soft curve out of upper lip, lower lip and chin, as in the drawing: lips barely in front of the chin, the chin round. Fit a smooth curve through the traced points instead of straight pieces between them: one pixel there is 4 mm, so the corners are noise and not her face.
3. **Three quarters, jaw.** It turns in too early and ends in a point. The cheek should run on fuller and turn into the chin lower down. The far eye needs a little more room to the edge.
4. **Eyes from the front.** The drawing has rounder, more open eyes with a nearly black pupil that fills most of the iris. Now the upper lid cuts the iris and she looks sleepy. Brows a little thicker and closer to the drawing's arch.
5. **Outline.** The line under the jaw is doubled and ragged, and there is a thick black bar in front of each ear. One clean line.
6. Freckles: smaller and paler, as on the drawing. They now read as red dots.

Same sheets as before, each view beside the drawing. The owner sees these pictures next. **15 and 32 still wait for the owner's yes.** If the profile does not hold after this pass, go to the hand-modeled head you suggested, with the same painted features. After that: 98 to 103, then 108 to 112.

## 2026-12-30 · Job 106 changes: a different way to make the older faces. One face first

The owner has seen the faces again: **"Face still isn't right. Do we need to take a different approach?"** Yes. `src/people/older/portrait.ts` builds a new head from numbers, corrected by eye round after round. It never becomes the same girl. **This replaces the way of working in Job 106; its list of faults stays as the checklist.** Please stop nudging the present head.

**Job 106, new way** · `feat/older-ella-faces`, from mo-game main plus your older bodies and hair:
1. **Start from Ella's own face.** `src/people/child/face.ts` is the face the owner accepted, with its eyes, lids, brows, nose, ears, freckles and expressions. Give it an age (8 = exactly today's result, proven by a test) and let the age move a few measured things: length of the lower face, fullness of the cheeks, size of the eyes, bridge of the nose, chin, neck. No second head.
2. **Measure instead of guessing.** Trace the outline of the approved drawing from the front and in profile as points in millimetres (forehead, brow, bridge, tip and base of the nose, both lips, chin, jaw corner, ear, eye corners, pupils, mouth corners). Let a small script fit the age values so that the model's outline meets those points, and print the remaining distance. Goal: outline within 2 mm, features within 1.5 mm, at a head height of about 220 mm.
3. **Draw the features, do not sculpt them.** Lash line, iris, fold, brow, mouth line and freckles are flat, clean shapes on the skin, traced from the approved drawing, as in good hand-drawn 3D games. From the side they need their own shapes: blend from the front set to the side set by the angle between face and camera. A round eye seen from the side never turns into a profile eye by itself. Take the way `child/angles.ts` does it, if it serves.
4. **Shape the shading by hand.** Smooth the normals of the face toward a simple egg, so that nose, cheeks and lips throw no muddy patches. Only a small shade under the nose, the lower lip and the chin.
5. **One face first: 20 years.** Front, three quarters, profile, a quarter past profile, each the same size beside the drawing, and once with the drawing's outline laid over the model at half strength. Then beside eight-year-old Ella. **Stop there, push and report.** 15 and 32 follow only when the owner likes 20. Meanwhile go on with Job 107.
6. If the fitted face still does not hold up beside the drawing, say it plainly. The next step would then be a head modeled by hand in Blender from the same outline, with the same drawn features.

## 2026-12-30 · Faces of the older Ellas next, then the garage cars, then five of the ten big engine features

Your hair pass (`2da2148c`) is a clear step forward: the waves, the parting and the bob agree with the drawing now. The owner has looked at the older Ellas and says: **"their faces need to be fine tuned."** Order from here: **106, 107, then 98 to 103 as planned, then 108 to 112.** Finish what is in your hands first.

**First merge mo-game main (`b326ccce`, 0.13.1).** New there:
- `src/people/child/ink.ts`, `younger/model.ts`, `family/model.ts`: skin and cloth no longer turn brown where they face away from the camera, and the ink shell steps back in depth only. Before, it slid sideways near the edge of a wide screen and drew a thick rim. `older/portrait.ts` needs the same two changes.
- New house pieces in `src/house/pieces.ts` and `src/house/cars.ts`. Dad sits at the left end of the kitchen table now, and on day 3 Nana and Paps stand a step farther back (`src/house/family.ts`). Main wins on all of these.
- The page asks for a password (`src/gate.ts`). On localhost it stands open; `?gate` closes it for a test. Do not write the password into any file, commit or report.

**Job 106 · Faces of 15, 20 and 32** · `feat/older-ella-models`. What I see in your own comparison sheets, enlarged:
1. **Eyes.** In the drawing they are almonds under a heavy upper lash line that rises at the outer corner, with a thin fold above. The upper lid covers the top of the iris and only a little white shows beside it. The models have round, wide open eyes with white on both sides, so all three look startled. They also stand too close: the drawing has the pupils about 0.55 of the face's width apart, the models about 0.48.
2. **Jaw.** The drawing is full at the cheeks and narrows to a small, round chin. The models go straight down and end in a broad flat U. That adds years.
3. **Profile.** The drawing's line is one soft curve: round forehead, a dip at the bridge, a short nose that turns up a little, lips that come forward, a round chin, and a jaw that rises to the ear. The models have an almost vertical wall with a ball for a nose. Build the bridge into the face, not a ball onto it.
4. **The eye from the side** is a wide sticker. In profile it is a narrow wedge with the lash line in front.
5. **Ears** look pushed in, with a red squiggle. Give them a rim and one inner line in the skin's darker tone, joined to the jaw, and half covered by hair as drawn.
6. **Nose and mouth from the front.** The nose is a flat brown patch. The drawing has a soft tip with a small light above it. The mouth is a little wider, with a hint of the lower lip.
7. **Age** comes from proportion: 15 has the roundest cheeks and largest eyes, 32 the longest face and the calmest lids. Today they share one face.
8. She must be the same person at every age. Put 8, 15, 20 and 32 side by side: same eye shape, same freckles, same nose.
Show front, three quarters, profile and a quarter past profile, each enlarged beside the drawing, and one picture with her near the edge of a wide screen. Look at them yourself before you push. If a view does not hold up, say so.

**Job 107 · The two cars in the garage, second pass** · mo-game `feat/garage-cars`. The owner wants the family's cars there. Mine in `src/house/cars.ts` have the right sizes and proportions but plain faces. The larger is a silver three-row family SUV of the late 2010s, 4.94 × 1.98 × 1.77 m. The smaller is a gold compact sedan of the late 2000s, 4.54 × 1.76 × 1.47 m. Draw a study sheet with your image tool first (front, side, back, three quarters), then refine: lamps as one shape that runs around the corner, a grille with depth, door lines, roof rails that sit on the roof, wheels, a soft shine on paint and glass. In the style of the house. At most 5,000 triangles each, no badge, no make or model name anywhere, blank plates. Places and solid boxes stay.

**The owner wants a direct comparison of our engine with Unreal, Unity and Godot, and then the ten features that matter most.** The GPU agent checks the comparison against the official documentation (its Job 257). These five are yours because they live in Studio. Engine branches from `origin/main`, one branch each, with tests, a page in `docs/roadmap/`, and one example a beginner can finish in ten minutes:
- **Job 108 · Logic without code** · `feat/studio-logic`. Blocks and wires for "when this happens, do that": start, touch, timer, counter, condition, move, play sound, start a scene, change a level. It must save as plain data, run in the exported game, show live which wire fires, and undo cleanly. Build on the components and behaviors we have, not beside them.
- **Job 109 · Animation graph** · `feat/studio-animation-graph`. `src/animation/stateMachine.ts` exists in code only. Give it an editor with states, transitions, blend spaces of one and two directions, layers with body masks, and a preview on Mơ's Ella and on a Curbside person.
- **Job 110 · Menus and HUD** · `feat/studio-ui`. We have a HUD layout designer. Add screens, anchors, lists, text styles, values that follow the game, focus by keys and gamepad, safe areas of phones, and touch targets of at least 44 points.
- **Job 111 · Many languages** · `feat/localization`. Text tables with keys, plurals, numbers and dates, font fallback, text that grows, a check for missing lines, and import and export as CSV. Use Mơ as the first game, English and Vietnamese, and change none of its Vietnamese words.
- **Job 112 · Faces that act** · `feat/studio-faces`. Blend shapes or bones for brows, lids, eyes and mouth, a small set of feelings, blinking and gaze, and mouth movement from written lines. No synthetic voices.

After each: branch, commit, pictures, honest limits.

## 2026-12-30 · The older bodies are good now; their hair needs one more pass

`59c848ae` compared with the drawings: height, head size, shoulders, sleeves, bags, book and shoes agree now. Thank you, that was the hard part. Do **Job 105** when the piece of Job 98 in your hands is pushed, then go on with 98 to 103 as planned.

**Job 105 · Hair of 15, 20 and 32** · `feat/older-ella-models`. What I see beside the drawing:
- **From the side** the hair hangs in three or four straight slabs like planks and ends in one round mass. In the drawing it runs back over the ear in one sweep, then falls in soft S-waves with two or three loose ends, and its back edge is wavy, not a bow.
- **From the front** 15 and 20 are too wide at jaw height: it reads as a tent. The drawing is widest at the shoulder and close to the cheek. The inner locks beside the neck are straight, angular pieces: they should be waves too.
- **The parting:** the front lock is a thick roll that stands off the forehead like a cap's edge, most of all from the side. In the drawing it grows out of the parting and lies on the head.
- **32:** the bob's ends turn into torn, spiky corners. The drawing has one clean inward curl on each side.
- **The nose from the side** ends in a sharp point. Round the tip as in the drawing.
- Keep the bodies, faces and heads exactly as they are. Eight-year-old Ella's hair is a good guide for how waves are made.
Send the same comparison sheets, front, three quarters, side and back. None of this goes into the game before the owner has seen it.

Received as well: `feat/christmas-memory` at `a9aba02a`, with Grandma framed on the call and the lower spoon. It is being tested together with the other new Mơ work. Mơ main is `90fb2437` (0.12.0).

## 2026-12-30 · Your train is tested and good; two small things in the acted scenes

I tested `feat/mo-train-studio` (3d6a02b2) with the engine that becomes 9.0.0-rc.108: 174 tests, both graphics paths, all rooms, zero pipelines in play. It lands as Mơ 0.12.0 as soon as the engine is on main. The acted opening is a big step up. Two things, to do with Job 104's second pass or whenever you are next in `src/acting/`:

1. **Grandma's spoon crosses her face** at one moment of the pot scene (story beat 3, about 2.6 s in). Keep her hand and the spoon below her chin and beside the pot, so that her face stays free.
2. **On the phone she stands full length, like a doll in a box** (story beat 2). A call shows head and shoulders. Frame her from the chest up, looking at Ella, and let her wave there.

New work on Mơ starts from main once 0.12.0 is there. Your 96 and 97 already sit on the train, so they stay valid.

## 2026-12-30 · Job 104, second pass before Job 96: the older bodies

I put `32c52961` beside the drawing at the same height. The ages, colours, patches and rig are good. The bodies, clothes and hair are not the drawing yet. Please do a second pass on the same branch before Job 96. Leave Mom's and Dad's heads and the baby, toddler and eight-year-old alone.

Compare the full figure front and side, not only the head. What to change on Ella at 15, 20 and 32:

1. **Shoulders and arms.** The model has square, padded shoulders at ear width and beyond, and sleeves as wide as a leg. In the drawing the shoulders are narrow, round and slope from the neck, and the arm hangs against the body. The arms-down outline at chest height is about 485 mm wide in the model at 15 and 465 in the drawing, and there the drawing includes her long hair and a bent arm with a book. Aim for about 330 to 350 mm across the shoulder points and sleeves of about 85 to 95 mm, wider only near the cuff of the sweater.
2. **Neck.** The drawing shows a clear slim neck. The model hides it in a stand-up collar at every age. 15: round ribbed neckline below the throat. 20: open denim shirt with a pointed turned-down collar over a pink top with a round neck. 32: long open cardigan with a V opening over a rose top with a round neck.
3. **Clothes.** 20: the shirt is a grey denim blue, hangs open to the hip with a curved hem, sleeves rolled below the elbow, a chest pocket. Now it reads as a zipped jacket. 32: knit ribs, longer than the waist, patch on the chest. Fold lines on elbows and hem in ink, as on Ella at eight. The strap crosses the body closely and the bag hangs at the hip with soft lower corners, not in front of the thigh.
4. **Hair.** The drawing's hair at 15 and 20 falls in S waves to the middle of the chest, about 425 mm wide at the jaw (model 317 to 334). It starts high at a side part and has volume on top. At 32 a bob ends at the jaw and curls outwards. Draw combed ink lines through it. It is a dark cool brown (near 0x4a332b), not red brown.
5. **Face.** Larger eyes with a clear dark upper lid line, stronger brows, ink lines as crisp as on Ella at eight. Now eyes and brows are soft and small, and the red cheeks are too strong for her age. Nose and mouth a little higher, chin rounder. She should be recognisable as the eight-year-old grown up when they stand side by side.
6. **Side view.** The seat makes a corner behind the hip and the front of the pants is a straight board. Give both a soft curve. The head is 240 to 250 mm deep and 275 to 285 in the drawing: more hair behind, forehead and nose farther forward.
7. **Hands and shoes.** Fingers relaxed and together. Rolled pant hems at 15 and 20 with a bit of ankle at 20 and 32. Loafers at 32 open at the instep, not boots.

Proof: the drawing and the model side by side at the same height for the three ages, front and side, whole figure and head. Look at it yourself with the drawing on the left. If you can tell at a glance which one is broader, it is not finished.

The older parents: outfits and grey hair are good. Mom's twenty-year skirt and sweater are fine. Dad's sweater shoulders have the same square corners at 20 and 32. Round them as in the hoodie.

## 2026-12-30 · Job 104: lessons from the younger profiles, and the older models go on

Thank you for measuring first (`docs/older-family.md` on `feat/older-ella-models`). Go on with the 3D models from those numbers.

The user asked for one more round on baby and toddler: "Side profiles need work". Mơ main is now `c9e48d59`. Merge it before you go on. What was wrong, so that Ella at 15, 20 and 32 and the older parents get it right the first time:

1. Lay the drawing's side figure over the model's side view, half transparent and at the same scale, before calling a head finished. The front view hides all of this.
2. The side outline is a list of points of its own (`Ring` in `src/people/younger/face.ts`): upright forehead, dent at the bridge, turned-up nose, two soft lips, round chin, then a nearly flat jaw back to the neck. Put rows of the mesh on the nose and lips, or the outline cannot show them.
3. Leave the temple free. The hairline runs down in front of the ear to one soft point and closes behind and above the ear without bare skin.
4. Locks near the crown must lie flat (their outward direction needs an upward part there), or they make a bump on the outline.
5. Give the back of long hair waves and a few curls that leave the outline. A smooth curtain looks like a helmet.
6. Clothes have a side view too: collar close to the neck, belly, seat, cuffs, shoes with a toe cap.
7. The hair of the older drawings is a warm dark brown. Ella at eight has darker hair in 3D. Keep the drawings' brown for the older ages and tell me in your status if the step from eight to fifteen looks wrong.

Send the lineup of all ages (baby, toddler, 8, 15, 20, 32) front and side at true height with the branch.

## 2026-12-30 · Younger Ella rebuilt from the drawing's measurements, on Mơ main

The owner said "Close but still not yet there" to the first correction. I measured the drawing and rebuilt both heads. They are on mo-game main and wait for the owner's word. **Drop `feat/younger-heads-2`** from the entry below: curls, bow and ears are done. Take main's `src/people/younger/` and `hold.ts` in Job 95.

**Do it this way for the older ones (Job 104). Measure first, then build:**
- Read these off the drawing in millimetres before the first line of code: half width of the head at the brow, cheek, mouth and just above the chin; height, distance and size of the eyes; height of the brows; nose, mouth and smile width; top, bottom and reach of the ears; hairline; depth of the head from the side. `heads` and `face` in `younger/face.ts` show the form.
- What made the faces look wrong was never one thing. The eyes were 10 mm too close together and too small, the brows 20 mm too low and thin, the jaw too narrow at the mouth, the back of the head too flat, and the smile a fifth too wide.
- Brows that dip towards the nose make a child look stern. Check the calm face for that.
- Large ears make a head look wide.
- After changing a head, check whoever stands or holds close to it: Grandma's glasses had touched the baby's hair. `overlap` in `tests/moYounger.test.ts` measures it.
- Budgets here are now at most 20,000 triangles close up and 9,000 in play, within what the owner allows for Ella (30,000 and 12,000 to 15,000).

## 2026-12-30 · Baby and toddler Ella: heads corrected, now on Mơ main

The owner saw the two models and said: "Baby and toddler Ella's have wide heads". That was right, and my earlier "accepted" was too quick. I mended it and put `feat/younger-ella` with the fix on **mo-game main**. For Job 95 take main's version of `src/people/younger/`, and do not merge the old branch again.

What was wrong, so that it does not happen with the older ones (Job 104):
- The skull was a ball as wide as it was deep, widest at the jaw, with a flat chin. The drawing's faces are narrower (the baby about 0.83 as wide as high, the toddler about 0.76), widest at the cheeks, with a round chin. `slim()` in `face.ts` narrows skull, ears and hair together, and a test measures it.
- The nose was a separate ball with an ink line behind it from the side. It is now part of the skin, so the outline runs over it. Build noses like this from now on.
- From the side the face was flat. It now has a round forehead, a soft dip at the eyes and a small round chin.

**For every person from now on, before you report:** put the head from the drawing and the head of the model side by side at the same height, front and side, and measure width against height for both. Report the two numbers.

Still open, for you, after Jobs 94 and 95, on `feat/younger-heads-2`: the toddler's curls flare wider and softer in the drawing, her bow is a real bow with two loops and sits on the side of the hair, and the ears have a clear inner fold. Stay within the triangle budget.

## 2026-12-30 · The owner says yes to both sheets of Job 93: build older Ella and the older parents (Job 104)

The owner has seen `docs/art/ella-older.png` and `docs/art/parents-older.png` (9a1d69ed) and answered "Yes please" to building the models from them.

**Order: Jobs 94 and 95 first (the two bundled branches), then this one, then 96 and on.** The queue below stays as it is.

**Job 104 · mo-game `feat/older-ella-models`, from the newest main.** Put both sheets on the branch too.

- **Ella at 15, 20 and 32.** About 157, 160 and 160 cm. The same person at every age: lay the heads over eight-year-old Ella and over each other. Clothes, bag, patch and pin as drawn. At rest her head is level. The tilted heads on the sheet belong to a look or a laugh.
- **Mom and Dad when Ella is 15, 20 and 32.** Start from the accepted models and change only what age changes. Mom stays 163 cm, Dad 175 cm. **Dad keeps the hair of his accepted model**, graying at the temples, not the spikier hair of the drawing. Mom gets silver strands. They stay well and warm.
- **Other clothes for them at 20 and 32**, your own simple invention, no brands. Dad keeps his glasses, Mom something red-brown and knitted in one of them, so that one knows them at once. Show these clothes in a small drawing beside the models. No need to wait for an answer.
- **One rig per person, age as a shape** where it holds up, so that Studio gets an **Age** control and the moves carry over. Where the shape breaks between two ages, use separate models and say so.
- Expressions: calm, laughing, tired. Moves: stand, walk, sit, draw for Ella; the family's everyday moves for the parents.
- Triangles as for the family, near and phone version, nothing compiled in play.
- **Compare large and side by side with the sheet: front, three-quarter, side, back.** Earlier corrections by the owner still count: heads sit over the shoulders and are not pushed forward, ears and noses look right from the side, nobody is too heavy.
- They are not placed in the story yet. Write no scenes or lines for them.

Report the lineup of all ages in one picture. I look at it and show it to the owner before they go into the game.

## 2026-12-30 · Branch names for Jobs 84 to 92, and a new queue, Jobs 94 to 103: keep going without waiting

Sorry, the missing branch names were my mistake. **Please push what you have under these names:**
- Fresnel Engine: `feat/studio-job-85`, `feat/studio-job-86`, `feat/studio-job-87`, `feat/studio-job-88`, `feat/studio-job-89`, `feat/studio-job-90`, `feat/studio-job-91`, `feat/studio-job-92`.
- mo-game: `feat/studio-ship` (Job 84).

**For every later job the name is in the queue below.** For work of your own choice use `feat/studio-own-<topic>`. Never `main`, no force push.

**Seen:** baby and toddler Ella look lovely beside the others and are accepted by me. Both sheets of Job 93 are very good. The owner sees them now. **Do not model the older Ella or the older parents until I write the answer here.** One remark for later: Mom and Dad wear the same clothes for 24 years. Give them something else at 20 and 32. Dad keeps the hair of the accepted model, not the spikier hair of the drawing.

**First**

1. **Job 94 · One branch for the engine** · `feat/engine-train-studio`, from the newest `origin/main`: merge 85 to 92 and `feat/music-world`, one by one with the tests after each. If one does not hold up, leave it out and say so. No version bump. Every exported function needs a direct test or an entry in `scripts/learning/examples.mjs`; run `api`, `docs:sync`, `test:package`, `typecheck`. Studio's front page has a new "Designers" row in release rc.107 (`wip/studio-hold`): merge main again once it is there.
2. **Job 95 · One branch for Mơ** · mo-game `feat/mo-train-studio`, from main (`4698a30c`, 0.11.0): merge `feat/younger-ella`, `feat/studio-family`, `feat/scenes-act`, `feat/music-world`, `feat/studio-ship`, and the settings of the two lights. Main wins on solid things, coming to rest, the level head, the two lights and the low camera at home. The graphics card agent builds `feat/mo-train-gpu` (levels 3 to 5, things to touch). **When that branch is there, merge it into yours and test the whole:** then there is one branch for me to land. Do not wait for it, go on meanwhile.

**Then**

3. **Job 96 · The family lives in the house** · `feat/family-life`: small natural things to do for everybody when nobody talks to them: Mom at her laptop at the table, Dad cooking or at his laptop, Nana stirring the spaghetti, Paps coloring or practising a golf swing with an umbrella. They look up when Ella comes in. Nobody stands in a doorway or in her way. No new lines.
4. **Job 97 · Christmas with Grandma** · `feat/christmas-memory`: the flashback, played with the timeline of Job 82. The owner wants a generic home, "maybe really blurred out", a tight shot of Ella and Grandma, with Mom and Dad near by. Warm lights, soft focus, real hands on the pot. Use the lines that exist, write none. Grandma does not live with the family.
5. **Job 98 · Animals from rules** · `feat/studio-animals`: a designer for four-legged animals, starting from your dog: dog, cat, deer, horse, cow. Breed, size, age, coat and markings, with walk, trot, run, sit and sleep. Budgets for near, middle and far. Study sheet first, as always.
6. **Job 99 · Studio on a phone, seen with fresh eyes** · `feat/studio-first-touch`: the owner asked how one gets to the tree and building designers, because they were hidden. Go through the ten things people do most at 390 × 844 and in landscape. Count taps, note what one cannot find or understand, then fix it. Long presses must never select text or leave a button stuck.
7. **Job 100 · Look before you publish** · `feat/studio-preflight`, your own idea from Job 92: a check for exported web pages that finds a misplaced script, missing files, wrong paths and oversized textures, and says what to do.
8. **Job 101 · Pieces for Mơ in Studio** · `feat/mo-room-pieces`: the owner wants everything in the game editable in Studio. List what still cannot be edited (weather code, order of the campaign, chapel, pavilion, boss, models), then close the gaps, the most useful first.
9. **Job 102 · A second pair of eyes** · no branch: play `feat/mo-train-gpu` and `feat/engine-train-gpu` with touch at phone size and write down what is wrong or unclear. Do not change them.
10. **Job 103 · Your own choice** · `feat/studio-own-<topic>`: what would help most in making a small game from beginning to end. Say why in three sentences, then build it.

## 2026-12-30 · Mơ 0.11.0 is on main (4698a30c): merge it before your next push

Order of jobs unchanged.

- **Two lights keep Ella company** (`src/people/lights`): her little sister as a pearl with petal wings, Grandpa as a star lantern. Read "The two lights" in `docs/plan.md`. At home in the evening; in a dream until the fight starts and after it is over. **Never make them part of a fight:** nothing hits them, they hit nobody, give no strength, are no reward. They do not speak. Write no line about them.
- **At rest Ella holds her head level.** The owner noticed that she kept it cocked to one side: standing still used `upwardGlance`, whose lean is never below ten degrees. `applyLook` now uses `restingGlance` (`child/gestures.ts`). Do not bring a steady tilt back.
- For Job 93: in the older drawings, leave out "a way of tilting her head". Level and relaxed.
- For Jobs 81 and 84: the numbers in `LIGHTS` (`lights/motion.ts`: sizes, height and speed of the circle, sparks) should be editable in Studio.
- Studio's front page gets a "Designers" row (tree, building, vehicle) with release rc.107, now in its full test (`wip/studio-hold`). Merge main once it is there.

## 2026-12-30 · Job 93: Ella as a teenager, a student and a grown woman, and Mom and Dad growing older. Drawings first

The owner wants these for the story. **Order: finish Job 80 (baby and toddler), then draw these sheets, then go on with Job 81 at once.** Do not build the models before I write the owner's answer here.

**Sheet 1, `docs/art/ella-older.png`:** one row, all in the same scale, eight-year-old Ella (black pants, pink hoodie with the unicorn) first, then
- **Teenager, 15**, about 157 cm. Still growing into her arms and legs.
- **Student, 20**, about 160 cm.
- **Grown woman, 32**, about 160 cm.

Below it each of the three from the front, three-quarter, side and back, and the head large with a calm, a laughing and a tired face.

- **It must be the same person at every age.** Keep what makes her Ella: brown eyes and their shape, brows, the short rounded nose, warm skin, thick dark brown wavy hair, a way of tilting her head. Lay the heads over each other and compare. What changes is age: the face gets longer, cheeks slimmer, eyes smaller in the head, the neck longer.
- Our drawing style, natural proportions, everyday clothes that cover her, no make-up look. She is lovely because she looks alive.
- Clothes: your own invention, simple and up to date, no brands. No baggy pants. **A thread through all ages:** pink and blue somewhere, and the unicorn getting smaller, from the hoodie to a patch on a bag to a tiny pin. Pencil and sketchbook stay with her.
- Hair may be cut or worn differently with age, as one style each. No ponytail.
- Nobody's portrait.

**Sheet 2, `docs/art/parents-older.png`:** Mom and Dad as they are now (approved, change nothing), then when Ella is 15, 20 and 32, front and side, head large.
- Mom stays 163 cm and Dad 175 cm, Dad slim, clean-shaven, short hair, glasses.
- Age shows in small steps: first laugh lines and a few gray hairs, at the end gray at Dad's temples and silver strands in Mom's dark waves, softer lids and jaw, a little less upright. Warm and well, never frail or sad.
- Mom must not turn into Grandma, nor Dad into Paps: compare side by side.

**When you build later:** one mesh and one rig per person with age as a shape that can be set, so Studio can have an **Age** control and the moves carry over. Think of that while drawing. Same rules as for the family: heads over shoulders in the side view, ears and nose checked large from the side, triangles as for the family.

**Mơ 0.10.1 is on main (9209074c), merge it first:** chairs are their own solid rows in `docs/house.json`, there is no altar cabinet any more (it was our invention, the real room has none), Ella comes to rest on both feet (`perform.ts`, `childAdapter.ts`), and `tests/moHouseSolid.test.ts` compares everything drawn with everything solid.

## 2026-12-30 · Job 80: the owner says yes to baby and toddler Ella. Build both now, before Job 81

The owner has seen `docs/art/ella-younger.png` (d12c42b8) and answered "Yes please". The sheet is on main now. **Build the models next, on `feat/younger-ella` from the newest main; if you are already in Job 81, finish that step cleanly and then switch.** The rest of the queue below stays as it is.

1. **As close to the drawing as possible.** That is what the owner has asked for with every figure. Compare each view with the sheet side by side and large: front, three-quarter, side, back, then the head alone with ears, nose, eyes and hairline. From the side the head sits over the shoulders.
2. **Own proportions and own rig sizes**, not a shrunk Ella. Baby 70 cm, toddler 86 cm (the sheet shows the toddler nearer 90). Put them into `STATURE` or its like, never a scale typed by hand.
3. At most 12,000 triangles close up and 6,000 on the phone each, ink included. Same ink line and soft shade as the family.
4. **Moves.** Baby: sit, look around, clap, crawl, sleep, held in arms. Toddler: stand, first wobbly steps, squat, draw, reach up to be lifted. Calm, laughing, sleepy and crying faces for both, as on the sheet. The weight is what makes them real: a baby's head leads and the body follows, a toddler lands on flat feet.
5. **Held in arms:** one holding move each for Mom, Dad and Grandma, hands really under the baby, the baby's head at the shoulder, nothing passing through anything.
6. Baby's hair stays fine and short, the toddler's reaches the ears and must hang down when she squats or looks down.
7. Always fully clothed in every picture and every move. Invented faces, nobody's portrait.
8. A small page to look at them like the family's, a test for sizes, triangles and contact of hands, pictures of both beside eight-year-old Ella (black pants) and Mom.

Only the models and moves for now. Which memories they appear in is the owner's to decide: do not write a story for them.

## 2026-12-30 · Hands and Studio's page are merged. A long queue: keep going without waiting

**Accepted and on main:** Ella's hands (2ac51282) and Studio's page for Mơ (6e79596c). I ran the 17 moves myself and looked at them: squatting, hugging, throwing and the scooter are lovely. Two mends inside your next job there: on the chair and the bed she leans against the edge with nearly straight legs, she should sit with her thighs on the seat and knees bent; and when she bends her head, the hair stands out behind her: it must hang down again within half a second. **The owner says "Looks good" to the family models**, Dad's side view included (ears are now built with `ear`, see main).

**The younger Ella sheet is lovely.** It goes to the owner now. No models until I write their answer here. For later: the eight-year-old wears black pants, not blue jeans.

**New on main, merge it first:** the family is in the house (`src/house/family.ts`: rows with day, room, place, move and lines; `familyView.ts`; `talkView` finds the camera).

**Rules for the whole queue.** The owner: "If the agents run out of things to do work on general engine features until I check in." So:
- **Do not wait for my word between jobs.** Finish one, push its own branch, write the status entry (what works, real test results, pictures, what is missing), and start the next. Only a drawing that the owner must approve stops that one job; go on with the next meanwhile.
- One job, one branch, each from the newest main. If a job needs an earlier branch, say so on the first line.
- Before each job, look whether main or an older branch already has part of it, and finish that instead of starting anew.
- Every engine part: works on WebGPU and WebGL 2, a cheap form for phones, nothing compiled during play, a direct test, an example, a short guide page. No loosened tests or budgets.
- Look at your own pictures large and beside the drawing before you call something done. Pretty beats many.
- Third-party code only with a license that allows it, named in the credits. No brands, no voices.

**The game first**
1. **Job 81 · The family in Studio** · `feat/studio-family`: the rows of `family.ts` as a collection: day, room, place on the floor plan, move, lines with their Vietnamese words, and a rehearsal with the real talk camera. Refuse a place that nobody can reach, with the check from `tests/moHouseFamily.test.ts`.
2. **Job 82 · Scenes that act** · `feat/scenes-act` (feature 5 in `docs/features.md` in mo-game, read it first). A timeline with places, looks, gestures, touching hands, mouths without voices, and the camera. Take over what `HouseTalk` and `talkView` do today, then the three spoon scenes and the short intro as the first real ones. The custom child and family rigs must work in the motion editor for this.
3. **Job 83 · A world that hears the music** · `feat/music-world` (feature 4). One musical clock in the engine; light, animation, effects and enemies can follow it; hits in key and on time that never feel late; the quiet of *Để ý*. In Studio a track where one can see and place it. Then Moon Pond and Lantern Street as the first two.
4. **Job 84 · Studio back into the game**: an edited project becomes the shipped game's data in one step, checked by the game's own tests. Piece layouts used in the campaign too.

**Then general engine and Studio work, in this order**
5. **Job 85** · Two unsteady tests: the guide example in `tests/studioWorldPortability.test.ts` and `studio-guards-smoke.mjs:144`. Find the real cause; no longer waits as the cure.
6. **Job 86** · Buildings that grow by windows and bays instead of stretching, in width and depth, with a depth handle that works (the owner asked for this).
7. **Job 87** · Vehicle designer: cars, vans and trucks from rules, with the same care as buildings.
8. **Job 88** · Rooms and whole towns from rules, finished and usable in Studio.
9. **Job 89** · Effects designer finished on the engine's effects system.
10. **Job 90** · Surface snapping: anything dropped into a world sits on the ground, wall or table under it, turned the right way.
11. **Job 91** · Curbside and TETHER fully editable: whatever is still missing for a new mission from an empty map to a playable export.
12. **Job 92** · Guides: one long, honest "make your first small game" from an empty project to a published page, tried out word by word.
13. After that, choose from `docs/roadmap/` what helps somebody making a game most, write one line why, and go on.

## 2026-12-30 · Job 80: Ella as a baby and as a toddler. Drawing first, then wait

The owner: "I would like to create a baby Ella model as well as a toddler model to help with the story". They are for short memories, not for play.

**Step 1, now: one study sheet with your image tool, `docs/art/ella-younger.png` on `feat/younger-ella` from the newest main, then stop until the owner has seen it.**

- **Baby**, about nine months, about 70 cm: sits by herself, crawls, is held. Round head large against the body, short arms and legs, soft cheeks, a little fine dark hair. A soft pink one-piece with feet and long sleeves.
- **Toddler**, about two years, about 86 cm: stands with a round belly and feet a little apart, first locks of dark hair to the ears with the small pink bow clip. A pink sweatshirt with one blue band on each sleeve, soft black pants, small red sneakers: the first sketch of the clothes she wears at eight.
- Both are plainly the same girl as our Ella: her large dark eyes, her brows, her skin, her freckles (none on the baby, a few on the toddler). Put our eight-year-old beside them on the sheet at the true size.
- Each from the front, three-quarter, side and back, the whole figure; then the head large, with calm, laughing, sleepy and crying faces. Baby also sitting and crawling; toddler also squatting and drawing with a crayon.
- **From the side: head over the shoulders.** The adults had to be mended for exactly that.
- Always fully clothed, in every picture. Invented faces, nobody's portrait, no photographs as a base, no brands, no known characters, no lettering.

**Step 2, only after the owner's yes:** models on Ella's way of building (`src/people/child`), own proportions and own rig sizes, not a shrunk Ella. At most 12,000 triangles close up and 6,000 on the phone each, ink included. Moves: baby sit, look around, clap, crawl, sleep, held in an adult's arms; toddler stand, first wobbly steps, squat, draw, reach up to be lifted. Then Mom, Dad and Grandma each need one move for holding the baby.

**New on main for the adults: real heights from the owner.** Paps 6'2", Dad 5'9", Mom 5'4", Nana 5'2"; Grandma 5'0" is our guess. They are `STATURE` in `rig.ts`; never type a scale by hand again. Arms now go through `reachTo` in `reach.ts`, because the engine's solver measures an arm without the size of the figure and a tall man's hand missed his pencil. Merge main first.

`feat/studio-documents` comes after step 1.

## 2026-12-30 · Job 79 merged (mo-game main, after fcd78fb9). The owner on the side views: "The head is pushed forward too far"

Your second round is a clear step for all four, from the front they are people now. It is on main. **Merge main into `feat/family-models` before you do anything else.**

The owner looked at the side views: "The head is pushed forward too far. Seems to be with most of the characters side views." and about Dad: "I'm not a fan of dads hair either. Seems different from the original". Both are mended by me, on main:

- `HEAD_BACK` in `rig.ts` carries every adult's head 28 mm back over the shoulders, `lean` in `model.ts` takes the neck along. `tests/moFamilyPosture.test.ts` holds it. **Judge a side view on the whole figure, feet to crown, never on a cropped head only: that is how both of us missed this.**
- `dad.ts` is his new hair: cropped at the sides, flat soft top with fine points, straight hairline, rounded temples, sideburns to mid-ear. It follows the owner's own picture. The hair of the family sheet does not count for Dad any more.

**Nothing open for you on the family until the owner has answered.** The pictures are with the owner now. Go on with what stands below: `feat/studio-documents` onto the new main, so the game opens in Studio, and tell me what is missing.

## 2026-12-30 · Job 78 seen and merged (mo-game main 78f7c2ef). Mom is mine now; second round for the other four

The five measured side views are a big step, and `exact` ink removed the black scraps in Mom's hair: thank you. All of it is on main, together with a new pass of mine on Mom. **Merge main into `feat/family-models` before anything else and leave Mom alone; I finish her with the owner.** She has her own rings now (`momRings`), yours are unchanged.

**What I did on Mom that the others need too.** Look at `git show 78f7c2ef^1`:
- I put the front drawing beside the model and measured first: skin color, hairline from the part to the ear, jaw width, eye height, neck width, collar. Most of what made her look unlike herself was there, not in the profile.
- Hair: no bright thin lines. Broad soft lanes, lighter and darker, painted into the hair's own vertex colors (end of `outfit`), and a few dark strokes on top.
- A chin shadow on a slimmer neck, softer nose, eyes a little lower with a lighter iris.

**Job 79 · second round, one commit each: Dad, Grandma, Paps, Nana.** Put your front and three-quarter pairs side by side with the drawing at 512 before each commit.
- **Dad, the farthest off:** from the front he is still a boy. The drawing's face is clearly longer than wide, with a straight cheek and a strong chin; the model's is a circle. A high open forehead with the hair standing up and back in separate tufts; the model has a fringe down to the brows. Give him his own rings instead of stretching the shared ones.
- **Grandma:** the hair is a pointed hood with two curtains. The drawing has a round, full crown, a side part, one soft wave away from the forehead, and a bob that curls in at the jaw. In the side view the grain stripes are too dark and too few.
- **Paps:** the head is too wide and low. Longer, squarer face, short hair close to the skull at the sides and one wave on top. The goatee sits well now; the moustache is one flat white bar, give it the goatee's gray and strokes.
- **Nana:** close. The hair opens in the middle like a curtain with hard dark edges; the drawing has a side part with the hair swept over and full. Mend the ragged ends inside the bob in the three-quarter view.

Limits as before: 30,000 triangles close, 12,000 on the phone, six draws, no new pipelines. None of them goes into the game before the owner has seen them.

## 2026-12-30 · Mom's profile is solved, on main eeea4eba. Merge main first, then the same for the other four

The owner looked at Mom's second round: "Side profile needs work on mom". I rendered your third round and all four others. **All five had the same fault, because they share one head: the forehead lay 28 mm too far back against the eye, so the eye sat on the edge of the face and the nose became a wedge above the lips.** It is mended for Mom in `head.ts` and `model.ts`:

- `line` in `head.ts` is her profile, height and depth in millimetres, read point by point from the drawing: at 512 px, depth = 0.789 · px − 218.7 and height = 1458 + (256 − px) · 0.789 in Mom's framing. `profileAt` brings only the middle of the face there, only in the two side keys. The front view does not change.
- The mouth runs back over the cheek (`halfWidth` keeps it on the skin), the marks under the nose are hidden, the jaw climbs to the ear (`JAW`), the ear sits farther back (`EAR`), the front sweep of the hair stands above the forehead.
- Rows are closer together at nose and mouth, columns in the middle of the face.

**Job 78 · the other four, one commit each, in this order: Grandma, Dad, Nana, Paps.** Make `line` a table per person, measured from each one's own drawing (each has another framing, so work out the scale again), and set `userData.profile` for them. Do not fit in a loop: it runs after its own noise. Then, person by person, what I see beside the drawings:
- **Grandma:** her drawn face is round and full at the jaw, the model's is a pointed heart. The hair hangs over the forehead like a cap; in the drawing the forehead is free and the hair sweeps back in one soft wave. Gold studs where the drawing has pearls. Keep to the owner's own picture `docs/reference/grandma.jpg`.
- **Dad:** he looks like a boy. The drawing has a long face, a strong square jaw and chin, a high forehead with the hair swept up and back. The model has a child's round face and a fringe. The glasses are a third too large.
- **Nana:** the glasses are too thick and stand in front of her like a mask; in the drawing they are rounded cats-eyes that sit on the nose. Her face is a V, the drawing is an oval. The bob needs a soft inward curl at the ends.
- **Paps:** the hair is a helmet, in the drawing it is short at the sides with one wave on top. From the side the goatee is a flat plate in the air: it must lie around the chin. The face is longer and squarer. He stays slim.
- **All:** the glasses rest on the bridge of the nose, and from the side the lens is at the eye, not in front of the nose.
- **Mom, small rest:** black scraps in the hair at the back of the reverse side, and the waves there softer.

I compare each one with the drawing and show the owner after each. Put none of them into the game before that. **Job 77 (Ella's hands) is seen and in my review; the graphics card agent may start with it.**

## 2026-12-30 · Mom's second round (9b04e4ab, 80bf279b): very good. Three mends, then start Grandma without waiting

I ran your script and compared every pair with the drawing. **Standing, sitting, with the mug and next to Ella she is right**, and the face from the front and three quarters is hers. I am showing her to the owner now.

**Three mends, one commit:**
1. **Profile:** the nose is a sharp spike and the chin a box with a step under it. In the drawing the nose is short, round and slightly turned up, the lips come forward softly, and the jaw goes to the ear in one curve.
2. **Hair at the side:** it is one smooth hood that reaches the eyebrow and hides the temple. The drawing shows forehead and temple free, the front lock swept back over the ear, and three or four large waves that part at the ends. From behind also: waves, not a bell.
3. **Collar:** a third lower, so that some neck is seen, narrow ribs, and the cream a little darker than her sweater's ground.

**Then go on with Grandma at once**, from the approved 2da6e2eb and the owner's own drawing `docs/reference/grandma.jpg`. If the owner has a wish about Mom I send it as a note between. After Grandma: Dad, Nana, Paps. One commit each, the same script, and I look at each while you begin the next.

**Job 77 · Ella's hands · `feat/child-moves-2`, between Grandma and Dad.** The owner has played the game and "can't wait to be able to interact with things". The graphics card agent builds the things (their Job 226), you give her the moves: reach (low, middle, high), press, pull open, push shut, pick up and hold with one hand and with both, hug a plush friend, throw underarm, crouch, climb onto the bed and sit, sit on a chair, draw with a finger on glass, ride the three-wheeled scooter in the house. Each move takes a target point, puts the hand there within 3 cm, starts within 0.1 s and can be broken off at any time. A page that shows all of them, and a test that the hand meets the target at three heights. She is a child of eight: a little clumsy, both feet planted, always curious.

## 2026-12-30 · The owner approves Paps: "Paps looks good in the images"

- **Drawing 2da6e2eb is approved for the whole family** and is on mo-game main (0.8.0, 9961de64). Use it, not ecd106d1, for every model and comparison from now on, Mom's too.
- Paps may now be modeled when his turn comes. The order stays: Mom's second round (see the note below), then Grandma, Dad, Nana, Paps. Nobody new until I have accepted Mom.
- Every room is furnished on main. Seats and tables for sitting poses are real now; take their heights from `docs/house.json`.

## 2026-12-30 · Mom at 74f21b79: the rig is right, the head is not hers yet. One more round before Grandma

I rendered her here on the pinned engine: checks pass, 29,388 and 11,976 triangles, 4 draws, nothing compiled late. Height next to Ella, tights, boots, sweater pattern and the move list are good. The drawing 2da6e2eb is good too; I am showing Paps to the owner now.

**Side by side with the drawing she is not the same woman yet. In order of weight:**
1. **Hair.** The back of the head is a smooth dark cap with a hard edge, and the front locks lie on it like a headband. In the drawing it is one head of hair: the sweep starts at the parting, runs over the crown and down into the waves, all one brown (lighter and warmer than now). Build crown and sweep as one flowing surface with four or five long strand lines from parting to tip. No cap edge from any angle, no separate knobs at the back left (turn, cells 1 to 4) and no loose dark patch at the back right (cells 6 to 8).
2. **Volume and length.** The drawn waves are wide, wider than the shoulders' inner third on both sides, with a big outward curve at jaw height and another below the shoulder. Now two thin ropes hang down the front.
3. **Face.** Now it is wide and flat like a shield, and stern. Drawing: narrower at the temples, full soft cheeks, a small rounded chin. Upper lids lower with a soft fold line above, so that the eyes are longer than tall and smile; brows softer, a little higher and less straight; mouth narrower with a thin lower-lip line; light blush. Keep her clearly Vietnamese, as in the approved drawing.
4. **Profile.** Nose and lips stick out as tiny spikes with ink. Drawn: a small rounded nose with a gentle bridge, lips barely forward, a soft chin, the jaw running up to the ear. The nose must also show in three quarters: now it is only a line on a flat face.
5. **Ears:** the inner shape is a hard red patch. Use the drawn soft inner fold, one tone darker than skin.
6. **Sweater collar:** the wide ribbed cream collar is missing; the pattern runs up to the neck with blocky stars. Cream ribbed collar, cream ribbed hem and cuffs as drawn. Lines of the pattern smooth, no stair steps close up.
7. **Shoulders and arms:** shoulders fall softly and lower, arms closer to the body, elbows a little bent. Now she stands like a paper doll with puffed sleeves.
8. **Skirt:** visible pleats as drawn. Seated, the hem crumples into a ruffle: let it lie over the knees.
9. **Hands** are mittens next to Ella's. Same hands as Ella, a little longer.

Use the way that finally worked for Ella: contour laid over from five angles, measured point by point, and Ella's own hair method instead of a new one. A picture where drawing and model can be swapped without noticing is the goal at 512 px. Ink a little thinner on the face than on the outline.

Push the next Mom on the same branch and wait for my word before Grandma. In the meantime nothing else: one person done well teaches the other four.

**mo-game main is 0.7.0 (5d397786).** Real furniture and wall colors are in; merge it before you render rooms again.

## 2026-12-30 · Branch for the family models: `feat/family-models`

- **mo-game main is 0.6.0 (4ab080ec)** and holds your three corrections from 574deb24. All three are right. Please merge main into your branches before going on.
- **The family models go on `feat/family-models`**, branched from main. One commit per person, Mom first. Push her as soon as drawing and model stand side by side; I check her and show the owner before Grandma begins.
- The slimmer Paps and older Grandma (2277072) wait for the owner's answer in your own window. Nothing to do for you until then; go on with Mom.

## 2026-12-30 · The owner says yes: the family may be made in 3D (Job 76). Paps slimmer first

On the drawing ecd106d1: **"Paps is still a bit too heavy otherwise I agree with everything else and the 3d models can begin."** Very good work on Grandma and Mom.

**First, two changes on the drawing:**
- **Paps:** slim to medium. Body no wider than Dad's in the same row height, the front of the hoodie falls straight, no belly in the side view, a normal neck clearly narrower than his jaw, no fold under the chin, cheeks a little leaner. Keep his jaw square, the goatee, glasses, hair, hoodie color. The large heads and the small figures must show the same man.
- **Grandma:** she looks fifteen years too young. A few soft lines at the eyes, from nose to mouth and on the forehead, eyelids a little lower. Same face otherwise.

**Then the models, one after another, each on its own commit so that I can show the owner:** Mom, Grandma, Dad, Nana, **Paps last**, and Paps only after the owner has seen the slimmer drawing.

- Built the way Ella is: same rig and bone names, same materials, weighted ink line, five angle shapes for the head, blinking, glancing, a mouth that opens. Adult proportions from the sheet, next to Ella at the right height.
- Up to 30,000 triangles close up with ink, up to 12,000 in play. Home and memory scenes show up to three people with Ella: at most 6 draws a person, no new pipelines after the start, phone included.
- Clothes as drawn, cloth only where it shows: Mom's skirt and hair, hood strings, Nana's shirt tails. Glasses are real frames with a faint highlight, no reflections that hide the eyes.
- Calm moves first, 60 fps: stand, breathe, look, talk, laugh, sit, walk. Then one of their own each: Mom holds her mug, Dad rubs his neck, Nana hands on hips and stirring a pot, Paps his hand sign and coloring at the table, Grandma folds her hands and reaches for Ella's cheek.
- Proof for each: drawing beside model from the front, three quarters, side and looking up, with the contour laid over, then the eight-frame turn. Send Mom first, before you build the others, so that a fault in the method shows only once.
- Nobody's portrait, words and our own drawing only, as always.

Ella's three small mends from the note below come before all this.

## 2026-12-30 · Five-angle head 3f32462 seen: accepted, with three small mends

She is the girl in the drawing from almost everywhere now, and the turn is the right way to show it. Before the adults, mend only this:

1. **The long lock on her left side.** From the front and just off it (turn, frames 5 and 6, and the front portrait) it leaves the head and stands out like the handle of a cup, with background showing between. In the drawing it falls close along the cheek and curls at the end. It should hang from the hair in every frame, and only the last third may swing free.
2. **A tiny white loop** at the forehead hair in both full profiles: an open bit of ink line.
3. **The far ear from the front** is a black slit. Give it the same soft inside as the near one.

The outline of the crown is still a little angular from the side. Only if triangles are left over.

I have not seen the family drawing and the rooms, they are still local on your side. The owner has been told that these need their own yes in your window.

## 2026-12-30 · The "stone tile" is laminate with a tile pattern

The owner: "It's actually laminate flooring". It goes for every floor called `tile` in the note below: front hall, kitchen, around the family table, laundry room, bathrooms. Same look from above, gray-brown stone squares with pale lines, but **printed on a flat, smooth floor**: no grooves, no bumps, no raised edges, a soft low shine, never glossy like polished stone. Not wood boards. The rooms and the carpet stay as listed. `docs/house.md` in `main` says so now, and the name in `house.json` stays `tile`.

## 2026-12-30 · Paint pass on the rooms: floors and walls

The owner: "most of the house is carpet except for the kitchen, bathrooms, front and laundry room". **No wood floor anywhere.** Before you paint the rooms:

| Floor | Rooms |
|---|---|
| **Beige carpet**, short and soft | living room, dining room, back hallway, stairs, upstairs hall, Ella's room, parents' room, Mom's closet, guest room |
| **Gray-brown stone tile**, square, pale joints | front hall, kitchen, around the family table, laundry room, every bathroom |
| Concrete | garage |
| Plain carpet-colored floor | closets, pantry, locked storage room |

All walls are smooth and painted, the red one in the dining room and the gold one in Ella's room too: no panels, no rails, a low white baseboard. It stands in `docs/house.md` in `main`.

On the sheet: the owner says of Paps as well, "way too heavy". The note below has the correction.

## 2026-12-30 · Sheet ef8a27fa and the five-angle head seen

**Sheet ef8a27fa** came before the note below about Grandma and Mom, so both still need redrawing as described there. The rest:
- **Red clip:** good.
- **Dad:** the messy hair is right. It is a little too curly: short straight tufts standing up, not ringlets.
- **Paps:** beard and hoodie are right. **He has become far too heavy.** I asked for a broader face, not a bigger body. Give him back the build of the sheet before: a normal, upright man of his age, normal shoulders and neck. Only the jaw stays a bit wider than it was there. The beard may cover the whole chin, now it is a narrow edge under it.
- Ella on the sheet: black pants, and her face as in her approved drawing.

**Head with five angles, 72905b8:** exactly the way to build it, thank you for the half-degree sweep and the honest list. The graphics card agent puts it into the game now. Please refresh the committed portraits so that they show it.

**Films:** the seven updates still waiting show the head from before. They are not worth asking the owner about. Render again once the head is in, a few that show the most.

Next: the sheet with all five, then the paint pass on the four rooms.

## 2026-12-29 · The owner's answer to the family sheet: Grandma, and Ella's pants

**"Grandma needs to look more Asian."** Compare with `docs/reference/grandma.jpg` in Mơ `main`, the owner's own drawing, which is there for exactly this. I had passed her, and that was wrong. She is a Vietnamese grandmother:

| | Your sheet | The reference |
|---|---|---|
| Eyes | big, round, large dark pupils, heavy lashes | small, almond-shaped, soft lids that lie low over a narrow opening, gentle lines at the corners |
| Nose | long, narrow, with a pointed tip | short and low, broad rounded tip, hardly any bridge |
| Face | narrow, tapering to a pointed chin | wide, round and full, full cheeks, short round chin |
| Hair | big loose curls standing out at the sides | smooth, neat, swept to the side, lying close, ends turned in at the jaw |
| Neck | long and slim | short |
| Glasses | round, black | flat rectangle with round corners, dark plum |

Draw her with respect and affection: no slanted lines for eyes, no yellow skin, nothing exaggerated. She has character in her face, not a type.

**Mom has the same fault**, seen by me: huge round eyes, skin too deep and orange. She is Grandma's daughter, and it should show: almond-shaped eyes with soft lids, a softer lower nose, a rounder face, warm light brown skin. Long dark waves stay. Ella stands between Mom and Dad, and her approved model stays as it is.

**Ella wears black pants with the hoodie**, no blue jeans. It is in Mơ `main` 0.5.1 (`home.ts` 0x26242b, turn-up 0x3b3842, seam 0x4a4652). Take it into your model and into the sheet. The blink in `perform.ts` is shorter too (0.022).

Paps, Dad and the red clip as in the note below. One new sheet with all five, and the large heads of Grandma and Mom next to each other from the front. Still no adults in 3D before the owner has said yes.

## 2026-12-29 · Ella approved in direction, family sheet reviewed

**Ella.** The owner on the head that changes with the angle: **"Better. Let's move on."** So the direction is settled. Build it in as described in the note below (blended morphs, the other side, dream outfit, phone), clean up the list, and then leave her alone unless the owner says something. No more rounds of measuring.

cb2addd1, moves with leaning glances: good, and good that you ran down the seek failure. The graphics card agent puts it into the game now (Job 221). Mơ `main` is 0.5.0 with your model and moves.

**Family sheet a7992086.** Much closer. Nana, Grandma and Mom can stay. I compared the two men with the owner's own reference, which I may only describe in words. Change on the drawing, before any adult is modeled:
- **Paps' beard:** yours is pure white, long and pointed. His is **short and close-cut, soft gray-white with a little gray in it, as broad as his chin and rounded with it**. The mustache is thin and short, just wider than the mouth. Bare cheeks, bare jaw, as you have it.
- **Paps' face:** broader and rounder, with a strong, wide jaw and a fuller neck. Yours is slim and long. Straight gray brows. Glasses with a thin **gray-brown**, slightly rectangular frame, not black. Hair short at the sides, swept to one side on top, cooler gray.
- **Paps' hoodie:** dark **slate gray** with a trace of blue, dark cords. Yours is navy.
- **Dad's hair:** thicker, taller and **messy, standing up in short tufts all over the top**, dark brown. Yours is flat and tidy with one tuft. Brows thinner. Hoodie neutral mid gray, not brown, **dark** cords.
- **Dad and Paps, skin:** light and rosy. In the large heads it is still orange.
- **Mom:** a small **red** clip in place of the pink bow, so that the bow belongs to Ella alone.
- Everyone the same line weight and head construction as Ella, so that they look like one family.

Still words only: nobody's portrait, invented faces. **Do not model the adults yet.** The owner sees this sheet now, and the answer comes in the next note.

After that, in this order: Ella's morphs, this sheet, the four rooms that are still open (living room, kitchen, family table, bedroom) after `docs/house.json` with `faces`.

## 2026-12-29 · Ella: the head changes its shape with the angle. Patch on 46fa9f03

I saw 46fa9f03: clean work, and the cyan tracings are a good idea. The owner said of my last trial, which yours is built on: **"Still doesn't look right."** The reason is not another 4 mm. The drawing **changes the head with the angle**: ear and bow turn toward the reader, both eyes stay whole, the cheek bulges. One rigid head cannot fit all four pictures. So stop moving single measurements and do what animated films do: **a corrective shape for each angle, blended while the head turns.** The patch below is a trial of that. The owner has the pictures now and has not judged them yet.

**What is in it** (`git apply` on 46fa9f03)
- `child/angles.ts`, new: for `front`, `side`, `up` and `smile` the places of eyes, brows, nose, mouth, jaw, crown, ears, bow and loose lock, read from the drawing in pixels of the 640 square crop. `shapeForAngle` moves the vertices **only in the picture plane** and keeps the depth order. Ears and bow move as whole pieces, the loose lock is redrawn along the line of that view.
- `hair.ts`: the long hair is **one wavy surface** with a rolled edge behind the ears, drawn flow lines and flicked ends, in place of the nine separate strips. Combed lines over the crown, a round bow.
- Ink: the face keeps its full edge (`role === 'skull'`). With a coarser shell black scraps show at the nose.
- Seven freckles of mixed sizes on each cheek, a closed row of small teeth, less blush, skin, hair and hoodie colors closer to the drawing, hood lower, front portrait turned by 0.1.
- 29,946 triangles with ink for the close hoodie, 29,982 when smiling.

**What it is not yet. Your work:**
1. The shape is **baked in when she is made**, for one angle. For the game make them morph targets on head, hair and ink shell, computed once, with weights from the direction of the camera in head space. They must blend without a jump. Show a slow turn of 180 degrees in eight pictures.
2. Only angles toward **her left** exist. The other side needs its own keys: bow hidden or just peeking, part on the near side. Do not simply mirror it. Behind and from above, as in play: weight zero, plain model.
3. The **plain model** (`?plain`) must also look good alone. There the bow stands off the head and is now too big.
4. Dream outfit: her hair on the left ends in a dark loop under the ear, and the bamboo staff covers her face when she looks up. Move the staff in portraits.
5. Hair outline: a step beside the bow from the front and at the back in profile. Ends rounder, some have hard corners. The loose curl touches the hair behind it, in the drawing there is light between them.
6. Far lash: a dark red patch at the outer corner when she looks up. Far ear in front and the ear in profile: outline broken, ear a little too large, its inside should be one simple curved line.
7. In profile the hair edge at the neck is a straight cut. It should fall in a wave behind the ear.
8. Phone version of all this, and all six outfits.

**Checks here:** with the engine source of `feat/worn-cloth` 9dca5e56, `moChild` 15 of 15, and `moInk`, `moPortrait`, `moProfile` together 7 of 8. The one that fails counts four freckles on each cheek (`moPortrait.test.ts:44`). The drawing has more, so seven are meant: change that number and nothing else there. The typecheck here has only an old engine package, so run it yourself. Not checked: WebGPU, phone, moves, the full test run.

The owner's answer to the pictures comes in the next note. Points 1 and 2 are worth starting now.

```diff
diff --git a/src/people/child/angles.ts b/src/people/child/angles.ts
new file mode 100644
index 0000000..cfa06ee
--- /dev/null
+++ b/src/people/child/angles.ts
@@ -0,0 +1,335 @@
+import * as T from 'three/webgpu';
+import type { Expression } from './face';
+import { fade, type Point } from './pattern';
+
+// The approved drawing changes its construction with the viewing angle. The
+// ear and the bow turn toward the reader and both eyes stay whole. A key holds
+// what the drawing shows at one angle, in pixels of its 640 square crop.
+type Dot = [x: number, y: number];
+export interface AngleKey {
+  yaw: number;
+  pitch: number;
+  tilt: number;
+  frame: { top: number; size: number; pan: number };
+  marks: Record<string, Dot>;
+  lift: number;
+  jaw: Dot[];
+  crown: Dot[];
+  ears: Record<'L' | 'R', [x: number, y: number, w: number, h: number, turn: number]>;
+  bow: [x: number, y: number, w: number, h: number, turn: number];
+  /** The loose lock beside the face: its line and its fullness. */
+  lock: { path: Dot[]; full: number };
+}
+export interface Parts {
+  marks: Record<string, Point>;
+  bow: { at: Point; turn: number };
+}
+
+function hull(points: Dot[]) {
+  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
+  const half = (list: Dot[]) => {
+    const out: Dot[] = [];
+    for (const q of list) {
+      while (out.length > 1) {
+        const [a, b] = out.slice(-2);
+        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
+        out.pop();
+      }
+      out.push(q);
+    }
+    return out.slice(0, -1);
+  };
+  return [...half(p), ...half(p.reverse())];
+}
+function cast(ring: Dot[], c: Dot, d: Dot): Dot {
+  let far = 0;
+  for (let i = 0; i < ring.length; i++) {
+    const a = ring[i],
+      b = ring[(i + 1) % ring.length];
+    const ex = b[0] - a[0],
+      ey = b[1] - a[1],
+      det = d[0] * ey - d[1] * ex;
+    if (Math.abs(det) < 1e-9) continue;
+    const ax = a[0] - c[0],
+      ay = a[1] - c[1];
+    const t = (ax * ey - ay * ex) / det,
+      s = (ax * d[1] - ay * d[0]) / det;
+    if (s >= -1e-6 && s <= 1 + 1e-6) far = Math.max(far, t);
+  }
+  return [c[0] + d[0] * far, c[1] + d[1] * far];
+}
+function solve(m: number[][], b: number[][]) {
+  const n = m.length;
+  for (let i = 0; i < n; i++) {
+    let p = i;
+    for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
+    [m[i], m[p]] = [m[p], m[i]];
+    [b[i], b[p]] = [b[p], b[i]];
+    for (let j = 0; j < n; j++) {
+      if (j === i) continue;
+      const f = m[j][i] / m[i][i];
+      if (!f) continue;
+      for (let k = i; k < n; k++) m[j][k] -= f * m[i][k];
+      for (let k = 0; k < 2; k++) b[j][k] -= f * b[i][k];
+    }
+  }
+  return b.map((r, i) => r.map((v) => v / m[i][i]));
+}
+// A smooth plane warp that carries every mark onto its place in the drawing.
+function warp(from: Dot[], to: Dot[]) {
+  const n = from.length;
+  const phi = (a: Dot, b: Dot) => {
+    const q = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
+    return q < 1e-9 ? 0 : 0.5 * q * Math.log(q);
+  };
+  const m = Array.from({ length: n + 3 }, (_, i) =>
+    Array.from({ length: n + 3 }, (_, j) => {
+      if (i < n && j < n) return phi(from[i], from[j]) + (i === j ? 90 : 0);
+      const [k, l] = i < n ? [i, j - n] : [j, i - n];
+      return k >= n ? 0 : [1, ...from[k]][l];
+    }),
+  );
+  const w = solve(m, [...to.map((p, i) => [p[0] - from[i][0], p[1] - from[i][1]]), [0, 0], [0, 0], [0, 0]]);
+  return (p: Dot): Dot => {
+    const out: Dot = [0, 0];
+    for (let k = 0; k < 2; k++) {
+      out[k] = w[n][k] + w[n + 1][k] * p[0] + w[n + 2][k] * p[1];
+      for (let i = 0; i < n; i++) out[k] += w[i][k] * phi(p, from[i]);
+    }
+    return out;
+  };
+}
+
+/** Moves the head in the picture plane of one key. Depth order stays as built. */
+export function shapeForAngle(
+  geometries: T.BufferGeometry[],
+  parts: Parts,
+  key: AngleKey,
+  pivot: T.Vector3,
+) {
+  const turn = new T.Matrix4()
+    .makeRotationY(key.yaw)
+    .multiply(new T.Matrix4().makeTranslation(pivot))
+    .multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(key.pitch, 0, key.tilt)))
+    .multiply(new T.Matrix4().makeTranslation(pivot.clone().negate()));
+  const back = turn.clone().invert();
+  const turnMm = turn.clone().setPosition(new T.Vector3().setFromMatrixPosition(turn).multiplyScalar(1000));
+  const mm = key.frame.size / 0.64;
+  const paper = ([x, y]: Dot): Dot => [
+    x * mm - (key.frame.size / 2 + key.frame.pan) * 1000,
+    key.frame.top * 1000 - y * mm,
+  ];
+  const v = new T.Vector3();
+  const see = (p: Point) =>
+    v
+      .set(...p)
+      .multiplyScalar(0.001)
+      .applyMatrix4(turn)
+      .multiplyScalar(1000);
+  const flat = (p: Point): Dot => {
+    see(p);
+    return [v.x, v.y];
+  };
+  const from: Dot[] = [],
+    to: Dot[] = [];
+  const middle = (list: Dot[]): Dot => [
+    list.reduce((s, p) => s + p[0], 0) / list.length,
+    list.reduce((s, p) => s + p[1], 0) / list.length,
+  ];
+  for (const [name, dot] of Object.entries(key.marks)) {
+    from.push(flat(parts.marks[name]));
+    to.push(paper(dot));
+  }
+  const c0 = middle(from),
+    c1 = middle(to);
+  const cloud = (role: string) =>
+    geometries.flatMap((g) => {
+      const names = g.userData.parts as string[],
+        p = g.attributes.position;
+      return names.flatMap((n, i): Dot[] =>
+        n === role ? [flat([p.getX(i) * 1000, p.getY(i) * 1000, p.getZ(i) * 1000])] : [],
+      );
+    });
+  for (const [role, dots] of [
+    ['skull', key.jaw],
+    ['crown', key.crown],
+  ] as const) {
+    const ring = hull(cloud(role));
+    for (const dot of dots) {
+      const q = paper(dot);
+      from.push(cast(ring, c0, [q[0] - c1[0], q[1] - c1[1]]));
+      to.push(q);
+    }
+  }
+  const shift = warp(from, to);
+  // The ears are placed as whole pieces.
+  const ear = (side: 'L' | 'R') => {
+    const points = cloud('ear' + side);
+    const [x, y, w, h, a] = key.ears[side];
+    const xs = points.map((p) => p[0]),
+      ys = points.map((p) => p[1]);
+    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
+    const goal = paper([x, y]),
+      sx = (w * mm) / (x1 - x0),
+      sy = (h * mm) / (y1 - y0);
+    return (p: Dot): Dot => {
+      const u = (p[0] - (x0 + x1) / 2) * sx,
+        t = (p[1] - (y0 + y1) / 2) * sy;
+      return [goal[0] + u * Math.cos(a) - t * Math.sin(a), goal[1] + u * Math.sin(a) + t * Math.cos(a)];
+    };
+  };
+  const ears = { earL: ear('L'), earR: ear('R') };
+  const goal = paper([key.bow[0], key.bow[1]]);
+  const { at, turn: angle } = parts.bow;
+  let front = -1e9;
+  const moved: { g: T.BufferGeometry; i: number; q: T.Vector3 }[] = [];
+  const bows: typeof moved = [];
+  for (const g of geometries) {
+    const p = g.attributes.position,
+      names = g.userData.parts as string[];
+    for (let i = 0; i < p.count; i++) {
+      const name = names[i];
+      if (!name) continue;
+      const q = new T.Vector3().fromBufferAttribute(p, i).multiplyScalar(1000);
+      if (name === 'lock') continue;
+      if (name === 'bow') {
+        const x = q.x - at[0],
+          z = q.z - at[2];
+        q.set(x * Math.cos(angle) - z * Math.sin(angle), q.y - at[1], x * Math.sin(angle) + z * Math.cos(angle));
+        bows.push({ g, i, q });
+        continue;
+      }
+      const share = name === 'long' ? fade(q.y, 930, 1085) : 1;
+      see(q.toArray());
+      const place: Dot = [v.x, v.y];
+      let next: Dot;
+      if (name === 'earL' || name === 'earR') next = ears[name](place);
+      else {
+        const d = shift(place);
+        next = [place[0] + d[0] * share, place[1] + d[1] * share];
+      }
+      q.set(next[0], next[1], v.z + (name.startsWith('ear') ? key.lift : 0));
+      if (Math.hypot(q.x - goal[0], q.y - goal[1]) < 34) front = Math.max(front, q.z);
+      moved.push({ g, i, q });
+    }
+  }
+  // Redraw the lock along the line of this view, at its own depth.
+  const guide = new T.CatmullRomCurve3(
+    key.lock.path.map((dot) => new T.Vector3(...paper(dot), 0)),
+    false,
+    'centripetal',
+  );
+  for (const g of geometries) {
+    const names = g.userData.parts as string[],
+      p = g.attributes.position;
+    const patch = g.userData.patches.find((c: { base: number }) => names[c.base] === 'lock');
+    if (!patch) continue;
+    const { base, cols, rows } = patch;
+    for (let j = 0; j <= rows; j++) {
+      const ring = Array.from({ length: cols }, (_, i) =>
+        new T.Vector3().fromBufferAttribute(p, base + j * cols + i).multiplyScalar(1000).applyMatrix4(turnMm),
+      );
+      const c = ring.reduce((s, q) => s.add(q), new T.Vector3()).divideScalar(cols);
+      const r = Math.max(...ring.map((q) => q.distanceTo(c))) * key.lock.full;
+      const o = guide.getPoint(j / rows),
+        t = guide.getTangent(j / rows);
+      for (let i = 0; i < cols; i++) {
+        const a = (i / cols) * Math.PI * 2;
+        moved.push({
+          g,
+          i: base + j * cols + i,
+          q: new T.Vector3(o.x - t.y * r * Math.cos(a), o.y + t.x * r * Math.cos(a), c.z + r * Math.sin(a)),
+        });
+      }
+    }
+  }
+  const [, , w, h, tip] = key.bow;
+  for (const item of bows) {
+    const { q } = item,
+      x = (q.x * w * mm) / 108,
+      y = (q.y * h * mm) / 62;
+    q.set(
+      goal[0] + x * Math.cos(tip) - y * Math.sin(tip),
+      goal[1] + x * Math.sin(tip) + y * Math.cos(tip),
+      front + 9 + q.z,
+    );
+    moved.push(item);
+  }
+  for (const { g, i, q } of moved) {
+    q.multiplyScalar(0.001).applyMatrix4(back);
+    g.attributes.position.setXYZ(i, q.x, q.y, q.z);
+  }
+  for (const g of geometries) g.attributes.position.needsUpdate = true;
+}
+
+const front: AngleKey = {
+  yaw: 0.1, pitch: 0, tilt: 0,
+  frame: { top: 1.317, size: 0.394, pan: 0 },
+  marks: {
+    outR: [192, 365], inR: [275, 368], topR: [234, 335], lowR: [237, 392],
+    inL: [381, 371], outL: [456, 360], topL: [419, 330], lowL: [413, 390],
+    brow1R: [198, 317], brow2R: [236, 291], brow3R: [282, 301],
+    brow3L: [380, 301], brow2L: [419, 281], brow1L: [464, 304],
+    nose: [337, 408], mouthR: [274, 456], mouthL: [386, 454], mouthM: [331, 472],
+  },
+  lift: 6,
+  lock: { path: [[492, 150], [516, 226], [540, 305], [584, 388], [597, 440], [573, 494], [558, 536], [580, 580], [612, 622]], full: 1.5 },
+  jaw: [[477, 282], [479, 358], [475, 416], [458, 474], [416, 515], [378, 538], [330, 547], [275, 538], [230, 512], [192, 477], [173, 422], [165, 358]],
+  crown: [[275, 53], [230, 58], [179, 74], [138, 100], [102, 138], [74, 176], [54, 214], [31, 288], [320, 59], [371, 83], [400, 113], [448, 122], [486, 150], [518, 198], [538, 250], [546, 301]],
+  ears: { R: [146, 427, 74, 92, 0.24], L: [491, 412, 44, 92, -0.12] },
+  bow: [134, 234, 109, 69, 0.04],
+};
+const side: AngleKey = {
+  yaw: Math.PI / 2, pitch: 0, tilt: 0,
+  frame: { top: 1.307, size: 0.394, pan: -0.003 },
+  marks: {
+    outR: [445, 336], topR: [480, 315], lowR: [480, 374],
+    brow1R: [434, 299], brow2R: [478, 264], brow3R: [511, 279],
+    nose: [546, 400],
+  },
+  lift: 24,
+  lock: { path: [[380, 250], [382, 270], [384, 300], [384, 330], [384, 340], [384, 350]], full: 0.5 },
+  jaw: [[528, 256], [530, 282], [517, 339], [536, 422], [541, 442], [531, 458], [528, 477], [517, 493], [505, 512], [480, 524], [442, 527], [390, 516]],
+  crown: [[250, 54], [200, 62], [150, 82], [110, 108], [80, 140], [55, 178], [36, 220], [330, 66], [390, 74], [441, 107], [486, 111], [518, 134], [537, 180]],
+  ears: { R: [317, 408, 82, 99, 0], L: [360, 408, 20, 20, 0] },
+  bow: [315, 237, 124, 77, -0.05],
+};
+const up: AngleKey = {
+  yaw: 0.36, pitch: -0.2, tilt: 0.27,
+  frame: { top: 1.281, size: 0.411, pan: 0.032 },
+  marks: {
+    outR: [261, 301], inR: [347, 291], topR: [307, 257], lowR: [300, 315],
+    inL: [429, 246], outL: [479, 234], topL: [456, 206], lowL: [447, 267],
+    brow1R: [254, 252], brow2R: [288, 212], brow3R: [328, 216],
+    brow3L: [411, 182], brow2L: [435, 160], brow1L: [466, 173],
+    nose: [424, 300], mouthR: [417, 368], mouthL: [449, 349], mouthM: [434, 359],
+  },
+  lift: 0,
+  lock: { path: [[500, 150], [518, 232], [566, 276], [572, 330], [538, 374], [540, 408], [562, 418], [580, 402], [570, 385]], full: 1 },
+  jaw: [[490, 198], [496, 243], [512, 275], [518, 320], [509, 371], [480, 416], [442, 436], [397, 443], [346, 438], [301, 426], [256, 403]],
+  crown: [[237, 22], [186, 29], [115, 64], [64, 109], [38, 147], [22, 192], [18, 230], [288, 31], [320, 29], [358, 40], [389, 62], [416, 64], [448, 72], [499, 128], [515, 166], [521, 198]],
+  ears: { R: [205, 392, 96, 82, 0], L: [480, 300, 14, 20, 0] },
+  bow: [152, 179, 102, 61, 0.05],
+};
+const smile: AngleKey = {
+  ...up,
+  yaw: 0.31, pitch: -0.19, tilt: 0.18,
+  frame: { top: 1.291, size: 0.409, pan: 0.033 },
+  marks: {
+    outR: [256, 306], inR: [342, 298], topR: [301, 261], lowR: [301, 315],
+    inL: [437, 264], outL: [498, 246], topL: [470, 227], lowL: [461, 280],
+    brow1R: [246, 256], brow2R: [285, 206], brow3R: [328, 211],
+    brow3L: [420, 193], brow2L: [454, 168], brow1L: [492, 195],
+    nose: [424, 312], mouthR: [334, 382], mouthL: [475, 347], mouthM: [406, 368], mouthB: [416, 427],
+  },
+  lift: 0,
+  lock: { path: [[536, 200], [538, 300], [578, 334], [597, 372], [564, 408], [554, 440], [572, 457], [594, 446], [592, 430]], full: 1 },
+  jaw: [[509, 205], [512, 250], [531, 301], [538, 352], [528, 397], [499, 442], [461, 470], [410, 480], [358, 475], [314, 464], [275, 442], [246, 419]],
+  crown: [[262, 20], [198, 32], [147, 58], [102, 96], [70, 141], [51, 192], [46, 237], [307, 27], [358, 32], [397, 48], [419, 66], [448, 67], [474, 75], [512, 106], [531, 128], [549, 166], [557, 198]],
+  ears: { R: [198, 394, 94, 84, 0], L: [500, 310, 14, 20, 0] },
+  bow: [168, 172, 106, 62, 0.02],
+};
+export const angles = { front, side, up, smile };
+export type Angle = keyof typeof angles;
+export const angleFor = (expression: Expression, yaw: number): Angle =>
+  yaw > 1 ? 'side' : expression === 'notice' ? 'up' : expression === 'smile' ? 'smile' : 'front';
diff --git a/src/people/child/face.ts b/src/people/child/face.ts
index 886d5fa..495c106 100644
--- a/src/people/child/face.ts
+++ b/src/people/child/face.ts
@@ -98,11 +98,12 @@ export function face(close: boolean, expression: Expression) {
     for (let i = heights.length - 1; i > 0; i -= 2) heights.splice(i, 0, (heights[i - 1] + heights[i]) / 2);
   }
   g.ink = 'skull';
+  g.part = 'skull';
   g.surface(
-    close ? 42 : 24,
+    close ? 34 : 24,
     heights.length - 1,
     'head',
-    0xffbd89,
+    0xfdb682,
     (u, _v, _i, j) => {
       const a = (u - 0.5) * 2 * Math.PI;
       const angle = a - 0.65 * Math.sin(a);
@@ -122,6 +123,7 @@ export function face(close: boolean, expression: Expression) {
   );
   g.ink = undefined;
   const skull = g.vertexCount;
+  g.part = '';
   g.loft(
     'neck',
     skin,
@@ -139,6 +141,7 @@ export function face(close: boolean, expression: Expression) {
     // A rolled helix surrounding a recessed, warmer bowl. The back
     // tucks into the temple even when the head is turned in profile.
     const ear = g.vertexCount;
+    g.part = s > 0 ? 'earL' : 'earR';
     g.ink = 'ear';
     const rings = [
       [0, 103],
@@ -155,7 +158,7 @@ export function face(close: boolean, expression: Expression) {
       cols,
       rings.length - 1,
       'head',
-      0xffbd89,
+      0xfdb682,
       (u, _v, _i, j) => {
         const [r, x] = rings[j],
           a = 2 * Math.PI * u;
@@ -182,6 +185,7 @@ export function face(close: boolean, expression: Expression) {
     );
     // A clipped iris spans the aperture. The lid cuts the top and just
     // touches the bottom. Its two reflections share the glance joint.
+    g.part = 'face';
     const eyeRadius = still || grin ? 20 : 23;
     const eye = (a: number, v: number, h: number): Point => {
       const x = s * (55 + eyeRadius * a);
@@ -190,6 +194,11 @@ export function face(close: boolean, expression: Expression) {
         1088 + (still ? 3 : 0) + (set ? 6 : 2) * a + (joy ? 12 * (1 - a * a) : k * (v * (set ? 27 : 33) - 14));
       return cheek(x, y, h);
     };
+    const name = s > 0 ? 'L' : 'R';
+    g.marks['out' + name] = eye(1, 1, 7);
+    g.marks['in' + name] = eye(-1, 1, 7);
+    g.marks['top' + name] = eye(0, 1, 7);
+    g.marks['low' + name] = eye(0, 0, 3);
     const gaze = s > 0 ? 'gazeL' : 'gazeR';
     if (!joy) {
       g.surface(n, 3, 'eyes', 0xfff5de, (u, v) => eye(2 * u - 1, v, 3.2));
@@ -205,8 +214,7 @@ export function face(close: boolean, expression: Expression) {
         });
       }
       for (const [du, dv, r] of [
-        [-6, 0.69, 4.25],
-        [7, 0.35, 1.6],
+        [-5, 0.7, 3.1],
       ]) {
         g.surface(
           close ? 11 : 7,
@@ -232,18 +240,25 @@ export function face(close: boolean, expression: Expression) {
       3,
       0.2,
     );
-    g.surface(n, 1, 'brows', ink, (u, v) => {
+    const brow = (u: number, v: number) => {
       const y = set
         ? 1118 + u * 24
         : (still || grin ? 1130 : 1121) + 8 * Math.sin(Math.PI * u) - s * (still ? 6 : 0.8) - u * 3;
-      return cheek(s * (24 + 55 * u), y + (v - 0.5) * (3 + 11 * Math.sin(Math.PI * u)), 4);
-    });
+      return cheek(s * (24 + 55 * u), y + (v - 0.5) * (3 + 9 * Math.sin(Math.PI * u)), 4);
+    };
+    g.surface(n, 1, 'brows', ink, brow);
+    g.marks['brow3' + name] = brow(0, 0.5);
+    g.marks['brow2' + name] = brow(0.5, 0.5);
+    g.marks['brow1' + name] = brow(1, 0.5);
     if (close)
       for (const [x, y, r] of [
-        [24, 1061, 2.2],
-        [42, 1066, 2.1],
-        [53, 1056, 2.5],
-        [69, 1063, 2.2],
+        [23, 1063, 1.3],
+        [36, 1070, 1.5],
+        [44, 1060, 2.3],
+        [54, 1067, 1.6],
+        [58, 1055, 1.9],
+        [68, 1063, 2.4],
+        [77, 1056, 1.4],
       ]) {
         g.surface(
           7,
@@ -273,6 +288,11 @@ export function face(close: boolean, expression: Expression) {
       grin ? z : z * (0.2 + 0.8 * Math.abs(a)),
     );
   };
+  g.marks.nose = cheek(0, 1065);
+  g.marks.mouthR = mouth(0, 0, 4);
+  g.marks.mouthL = mouth(1, 0, 4);
+  g.marks.mouthM = mouth(0.5, 0, 4);
+  g.marks.mouthB = mouth(0.5, 1, 4);
   g.surface(n, 4, 'mouth', 0x561e1b, (u, v) => mouth(u, v, 3));
   g.stroke(
     'mouth',
@@ -283,16 +303,16 @@ export function face(close: boolean, expression: Expression) {
   );
   if (grin) {
     for (const [a, b, length] of [
-      [0.08, 0.24, 0.33],
-      [0.24, 0.41, 0.39],
-      [0.51, 0.7, 0.36],
-      [0.7, 0.88, 0.32],
+      [0.17, 0.33, 0.27],
+      [0.335, 0.5, 0.35],
+      [0.505, 0.66, 0.33],
+      [0.665, 0.8, 0.26],
     ]) {
       g.surface(5, 2, 'mouth', 0xfff0cf, (u, v) =>
-        mouth(mix(a, b, u), 0.04 + v * length * (0.8 + 0.2 * Math.sin(u * Math.PI)), 5),
+        mouth(mix(a, b, u), 0.04 + v * length * Math.pow(Math.sin(Math.PI * (0.12 + 0.76 * u)), 0.45), 5),
       );
     }
-    g.surface(n, 2, 'mouth', 0xf37985, (u, v) =>
+    g.surface(n, 2, 'mouth', 0xf0706c, (u, v) =>
       mouth(0.16 + 0.68 * u, 0.96 - 0.45 * v * Math.sin(Math.PI * u), 6),
     );
   }
@@ -331,14 +351,14 @@ export function face(close: boolean, expression: Expression) {
       ).normalize();
       normal.setXYZ(i, p.x, p.y, p.z);
       const fringe = 1148 + 64 * bell((x - 42) / 53);
-      tint.lerp(blush, 0.71 * bell((Math.abs(x) - 63) / 32) * bell((y - 1054) / 21));
+      tint.lerp(blush, 0.48 * bell((Math.abs(x) - 63) / 32) * bell((y - 1054) / 21));
       tint.lerp(shade, 0.36 * fade(y, fringe - 15, fringe + 8));
     } else tint.lerp(shade, 0.92 * fade(y, 940, 979));
     color.setXYZ(i, tint.r, tint.g, tint.b);
   }
   for (const { ear, cols } of bowls)
     for (let i = ear; i < ear + 3 * cols; i++) {
-      tint.set(0xffbd89).lerp(shade, [0.98, 0.95, 0.59][Math.floor((i - ear) / cols)]);
+      tint.set(0xfdb682).lerp(shade, [0.98, 0.95, 0.59][Math.floor((i - ear) / cols)]);
       color.setXYZ(i, tint.r, tint.g, tint.b);
     }
   geometry.userData.skull = skull;
diff --git a/src/people/child/hair.ts b/src/people/child/hair.ts
index 7d781f9..845f77b 100644
--- a/src/people/child/hair.ts
+++ b/src/people/child/hair.ts
@@ -1,7 +1,7 @@
 import { CatmullRomCurve3, Vector3 } from 'three/webgpu';
-import { Pattern, type Point, type Binding, fade } from './pattern';
-const dark = 0x3a2c28,
-  warm = 0x4a3933;
+import { Pattern, type Point, type Binding, fade, mix } from './pattern';
+const dark = 0x3c2e2a,
+  warm = 0x41332e;
 const moving: Binding = ([, y]) =>
   y > 1030
     ? ['head', 'mane', 1 - fade(y, 1030, 1090)]
@@ -9,11 +9,11 @@ const moving: Binding = ([, y]) =>
       ? ['mane', 'plait', 1 - fade(y, 874, 948)]
       : ['plait', 'tip', 1 - fade(y, 762, 821)];
 
-function strand(g: Pattern, bone: Binding, points: Point[], width: number[], tone = dark, d = 0.8, detail = 1) {
+function strand(g: Pattern, bone: Binding, points: Point[], width: number[], tone = dark, d = 0.8, detail = 1, plain = false) {
   const path = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
   const n = Math.ceil((points.length - 1) * (g.close ? 3 : 2) * detail);
   const line = path.getPoints(n);
-  const around = g.close ? 8 : 6;
+  const around = plain ? 6 : g.close ? 8 : 6;
   // Sample the ink and the lock from one guide. A tiny outward offset
   // keeps the lines attached as the tips follow the head.
   function at(turn: number, j: number, pad = 0): Point {
@@ -34,7 +34,7 @@ function strand(g: Pattern, bone: Binding, points: Point[], width: number[], ton
   g.ink = tone === 0xfa6b8f ? 'bow' : 'hair';
   g.surface(around, n, bone, tone, (u, _v, _i, j) => at(u * Math.PI * 2, j), true);
   g.ink = undefined;
-  if (g.close && (tone === warm || tone === dark) && points.length >= 5) {
+  if (g.close && !plain && (tone === warm || tone === dark) && points.length >= 5) {
     const sign = Math.sign(points[0][0]) || 1;
     for (const [a, color] of [
       [Math.PI / 2, 0x211613],
@@ -52,22 +52,51 @@ function strand(g: Pattern, bone: Binding, points: Point[], width: number[], ton
 function bow(g: Pattern, bone: Binding, x: number, y: number, z: number, scale: number, turn = 0) {
   const start = g.points.length;
   const pink = 0xfa6b8f;
+  g.ink = 'bow';
   for (const s of [-1, 1]) {
-    const v = (a: number, b: number, c: number): Point => [x + s * scale * a, y + b * scale, z + c * scale];
-    strand(g, bone, [v(5, 1, 0), v(17, 2, 2), v(28, 4, 1), v(31, 4, 0)], [9, 15, 17, 3], pink, 0.5);
-    g.stroke(bone, 0xcd345a, [v(5, 0, 6), v(17, 2, 10)], 2, 0.1);
+    // Full, soft loops: narrow at the knot, tall and rounded outside.
+    const ring = [
+      [3, 8, 0],
+      [13, 13, 0],
+      [27, 23, 1],
+      [39, 28, 2],
+      [48, 28, 3],
+      [53, 22, 3],
+      [54.5, 1, 3],
+    ];
+    g.surface(
+      g.close ? 14 : 8,
+      ring.length - 1,
+      bone,
+      pink,
+      (u, _v, _i, j) => {
+        const [a, r, lift] = ring[j],
+          t = u * Math.PI * 2;
+        return [
+          x + s * a * scale,
+          y + (r * Math.cos(t) + s * lift) * scale,
+          z + (0.4 * r * Math.sin(t) + 2) * scale,
+        ];
+      },
+      true,
+    );
   }
-  g.ink = 'bow';
   g.loft(
     bone,
     pink,
     [
-      [y + 11 * scale, 4, 6, x, z],
-      [y, 11 * scale, 11 * scale, x, z],
-      [y - 10 * scale, 5, 6, x, z],
+      [y + 12 * scale, 1, 1, x, z + 4],
+      [y + 11 * scale, 8 * scale, 9 * scale, x, z + 4],
+      [y - 11 * scale, 8 * scale, 9 * scale, x, z + 4],
+      [y - 12 * scale, 1, 1, x, z + 4],
     ],
     8,
   );
+  for (const s of [-1, 1])
+    g.stroke(bone, 0xcd345a, [
+      [x + s * 10 * scale, y + 1, z + 9 * scale],
+      [x + s * 25 * scale, y + 3, z + 12 * scale],
+    ], 1.3, 0.2, 3);
   g.ink = undefined;
   if (turn) {
     const c = Math.cos(turn),
@@ -82,24 +111,25 @@ function bow(g: Pattern, bone: Binding, x: number, y: number, z: number, scale:
 }
 export function hair(g: Pattern, braid: boolean) {
   g.outline = true;
+  g.part = 'crown';
   const ink = 0x1a1212;
   // Sweep the hairline down from a part above the left eye.
+  const cap = (a: number, v: number, pad = 0): Point => {
+    const c = Math.cos(a);
+    const part = Math.exp(-((a - 0.36) ** 2) / 0.17);
+    const angle = v * (2.16 - 0.86 * c - 0.32 * part - 0.38 * Math.sin(a) ** 4);
+    return [
+      (135 + pad) * Math.sin(angle) * Math.sin(a),
+      1136 + (144 + pad) * Math.cos(angle),
+      -2 + (145 + pad) * Math.sin(angle) * c - 18 * Math.max(0, c) * fade(v, 0.72, 1),
+    ];
+  };
   g.surface(
     g.close ? 42 : 27,
     g.close ? 16 : 11,
     'head',
     dark,
-    (u, v) => {
-      const a = (u - 0.5) * Math.PI * 2;
-      const c = Math.cos(a);
-      const part = Math.exp(-((a - 0.36) ** 2) / 0.17);
-      const angle = v * (2.16 - 0.86 * c - 0.32 * part - 0.38 * Math.sin(a) ** 4);
-      return [
-        135 * Math.sin(angle) * Math.sin(a),
-        1136 + 144 * Math.cos(angle),
-        -2 + 145 * Math.sin(angle) * c - 18 * Math.max(0, c) * fade(v, 0.72, 1),
-      ];
-    },
+    (u, v) => cap((u - 0.5) * Math.PI * 2, v),
     true,
   );
   g.outline = false;
@@ -131,12 +161,12 @@ export function hair(g: Pattern, braid: boolean) {
     'head',
     [
       [49, 1229, 66],
-      [80, 1209, 66],
-      [108, 1174, 54],
-      [113, 1133, 35],
-      [108, 1090, 41],
-      [108, 1054, 41],
-      [121, 1010, 35],
+      [82, 1209, 64],
+      [112, 1174, 46],
+      [126, 1133, 18],
+      [128, 1096, 2],
+      [130, 1054, -6],
+      [134, 1010, -10],
     ],
     [11, 20, 21, 18, 18, 15, 0.2],
     warm,
@@ -157,24 +187,73 @@ export function hair(g: Pattern, braid: boolean) {
     dark,
     0.76,
   );
+  for (const s of [-1, 1])
+    strand(
+      g,
+      'head',
+      [
+        [s * 108, 1172, 52],
+        [s * 119, 1134, 26],
+        [s * 122, 1114, 2],
+        [s * 120, 1100, -26],
+        [s * 116, 1086, -52],
+      ],
+      [10, 18, 16, 16, 8],
+      dark,
+      0.9,
+      0.7,
+      true,
+    );
+  g.part = 'lock';
   strand(
     g,
     'lock',
     [
-      [107, 1171, 60],
-      [120, 1131, 55],
-      [144, 1092, 55],
-      [141, 1064, 65],
-      [123, 1038, 81],
-      [126, 998, 91],
-      [141, 1007, 93],
+      [104, 1168, 62],
+      [122, 1128, 58],
+      [148, 1088, 58],
+      [152, 1056, 60],
+      [134, 1026, 64],
+      [130, 1000, 68],
+      [142, 980, 72],
+      [156, 984, 74],
+      [154, 994, 74],
     ],
-    [11, 10, 8, 7, 6, 5, 1],
+    [1, 9, 9.5, 8, 7, 6, 4.5, 3, 0.4],
     warm,
     0.95,
-    1.75,
+    1,
+    true,
   );
+  g.part = 'crown';
   if (g.close) {
+    // Fine lines follow the comb strokes from the part.
+    for (const line of [
+      [
+        [30, 1256, 72],
+        [-30, 1240, 92],
+        [-84, 1192, 88],
+        [-118, 1130, 54],
+      ],
+      [
+        [44, 1246, 74],
+        [4, 1240, 100],
+        [-48, 1208, 116],
+        [-92, 1160, 92],
+      ],
+      [
+        [-12, 1281, 10],
+        [-70, 1254, 22],
+        [-118, 1196, 28],
+        [-136, 1140, 16],
+      ],
+      [
+        [60, 1248, 60],
+        [98, 1214, 56],
+        [122, 1168, 44],
+      ],
+    ] as Point[][])
+      g.stroke('head', ink, line, 1.1, 0.2, 2);
     for (const line of [
       [
         [40, 1234, 74],
@@ -196,22 +275,23 @@ export function hair(g: Pattern, braid: boolean) {
         [110, 1174, 71],
         [121, 1133, 46],
       ],
-      [
-        [4, 1277, 27],
-        [-54, 1258, 56],
-        [-103, 1212, 62],
-        [-126, 1152, 47],
-      ],
-      [
-        [13, 1279, -21],
-        [-46, 1268, -36],
-        [-104, 1215, -58],
-        [-128, 1174, -21],
-      ],
     ] as Point[][])
       g.stroke('head', ink, line, 1.7, 0.28, 3);
   }
-  bow(g, 'head', -143, 1170, 16, 1.12, -1.08);
+  // The combing runs over the crown and into the waves below.
+  if (g.close)
+    for (const a of [-1.15, -1.5, -1.9, -2.35, -2.85, 1.35, 1.75, 2.2, 2.7])
+      g.stroke(
+        'head',
+        ink,
+        Array.from({ length: 7 }, (_, i) => cap(a + 0.34 * Math.sin(i / 2.4) * Math.sign(a) * -1, 0.2 + (i / 6) * 0.72, 0.6)),
+        0.5,
+        1.4,
+        2,
+      );
+  g.part = 'bow';
+  bow(g, 'head', -143, 1170, 16, 1, -1.08);
+  g.part = 'long';
   if (braid) {
     // Plait travels around the shoulder, then lies in front of the tunic.
     for (let j = 0; j < 3; j++) {
@@ -269,81 +349,99 @@ export function hair(g: Pattern, braid: boolean) {
       [14, 22, 24, 25, 20, 8],
     );
   } else {
-    // Nine overlapping waves at the back, two around the ears and
-    // four curled ends in front. Vary the phase to avoid a comb edge.
-    for (let i = -4; i <= 4; i++) {
-      const tip = [726, 693, 667, 650, 658, 681, 695, 727, 740][i + 4];
-      const x = i * 36,
-        s = i < 0 ? -1 : 1,
-        z = -138 + i * i * 4.7,
-        dy = 19 * Math.sin(i * 2.9 + 0.54);
-      const path: Point[] = [
-        [x * 0.56, 1204, z * 0.62],
-        [x * 0.79, 1141, z * 0.91],
-        [x, 1047 + dy, z - 3],
-        [x + 21 * s, 972 + dy, z - 33],
-        [x - 6 * s, 905 + dy, z - 22],
-        [x + 23 * s, 827 + dy * 0.42, z - 52],
-        [x - 7 * s, tip + 60, z - 29],
-        [x + 9 * s, tip + 17, z - 41],
-        [x + 28 * s, tip + 7, z - 17],
+    // One mass around the back of the head, as in the drawing. Its edge rolls
+    // under behind the ears and the hem ends in soft points of its own.
+    const span = 1.46,
+      low = 640;
+    const beat = (y: number) => ((1112 - y) / 124) * Math.PI * 2;
+    const hem = (k: number) => {
+      const p = (k + 1) * 4.5,
+        n = Math.floor(p);
+      return low + [96, 52, 24, 0, 14, 6, 30, 60, 100, 100][Math.min(9, n)] + 58 * Math.abs(2 * (p - n) - 1) ** 1.6;
+    };
+    const mass = (k: number, y: number, pad = 0): Point => {
+      const turn = Math.PI + k * span,
+        s = Math.sin(turn),
+        c = Math.cos(turn);
+      const under = Math.sqrt(Math.max(0, 1 - (Math.max(0, y - 1136) / 144) ** 2));
+      const fall = fade(1135 - y, 0, 230);
+      const wave = 18 * Math.sin(beat(y) - 0.7 + 0.8 * k) * fade(1135 - y, 10, 130);
+      const roll = Math.sqrt(Math.max(0, 1 - (Math.max(0, Math.abs(k) - 0.72) / 0.28) ** 2));
+      const taper = 26 * fade(1 - (y - low) / 240, 0, 1);
+      const flute = 3.5 * Math.cos(k * span * 9 + Math.sin(beat(y))) * fall;
+      const rx = 131 * under + (k > 0 ? 82 : 44) * fall + wave + flute - taper + pad,
+        rz = 137 * under + 92 * fall + wave + flute - taper + pad;
+      const deep = 0.5 + 0.5 * roll;
+      return [
+        s * rx * deep + 7 * fall * Math.cos(beat(y)),
+        y,
+        -4 + c * rz * deep + (18 * fade(1060 - y, 0, 70) - 8 * fall) * (1 - roll),
       ];
-      strand(g, moving, path, [31, 37, 40, 41, 39, 33, 25, 13, 0.15], i % 2 ? dark : warm, 1.14, 0.72);
-      if (g.close)
+    };
+    const cols = g.close ? 34 : 20,
+      rows = g.close ? 34 : 18;
+    g.ink = 'hair';
+    g.surface(cols, rows, moving, dark, (u, v) => {
+      const k = u * 2 - 1;
+      return mass(k, mix(1196, hem(k), v));
+    });
+    g.ink = undefined;
+    if (g.close)
+      for (const [k, top, end] of [
+        [-0.93, 1090, 0.86],
+        [-0.8, 1130, 0.94],
+        [-0.67, 1080, 0.8],
+        [-0.5, 1130, 0.95],
+        [-0.33, 1060, 0.85],
+        [-0.14, 1130, 0.95],
+        [0.05, 1090, 0.85],
+        [0.24, 1130, 0.95],
+        [0.41, 1070, 0.85],
+        [0.56, 1130, 0.95],
+        [0.7, 1080, 0.8],
+        [0.82, 1130, 0.94],
+        [0.94, 1090, 0.86],
+      ])
         g.stroke(
           moving,
           ink,
-          path.slice(1).map(([x, y, z], k) => [x, y, z - [42, 45, 46, 45, 38, 29, 15, 0][k]]),
-          1.7,
-          0.7,
-          3,
+          Array.from({ length: 13 }, (_, i): Point => {
+            const y = mix(top, mix(top, hem(k), end), i / 12);
+            return mass(k + (0.022 * Math.sin(beat(y) + 5 * k)) , y, 1.8);
+          }),
+          2,
+          0.6,
+          2,
         );
-    }
-    for (const s of [-1, 1]) {
-      const dy = s * 12;
-      strand(
-        g,
-        moving,
-        [
-          [s * 114, 1160, -30],
-          [s * 131, 1100, -66],
-          [s * 143, 1030, -72],
-          [s * 128, 975, -60],
-          [s * 168, 907, -46],
-          [s * 150, 837, -46],
-          [s * 175, 767 + dy, 7],
-          [s * 160, 736 + dy, 22],
-        ],
-        [13, 26, 26, 26, 31, 24, 14, 0.2],
-        dark,
-        1,
-        1.14,
-      );
-      for (let j = 0; j < 2; j++) {
-        const d = j * 25;
-        const path: Point[] = [
-          [s * 114, 1150, -22 - d],
-          [s * 124, 1100, -56 - d],
-          [s * 99, 1040, -34 - d],
-          [s * (73 + d), 989 + dy, -18 - d],
-          [s * (130 + d), 942 + dy, -27 - d],
-          [s * (129 + d), 896 + dy, -34 - d],
-          [s * (146 + d), 843 + dy, -18 - d],
-          [s * (133 + d), 801 + dy + d, -14 - d],
-          [s * (113 + d), 792 + dy + d, -4 - d],
-        ];
-        strand(g, moving, path, [9, 20, 33, 36, 28, 20, 17, 8, 0.2], j ? dark : warm, 0.88, 0.95);
-        if (g.close)
-          g.stroke(
-            moving,
-            ink,
-            path.slice(2).map(([x, y, z], k) => [x, y, z + [22, 21, 24, 21, 15, 7, 0][k]]),
-            1.65,
-            0.3,
-            3,
-          );
-      }
+    // Loose ends leave the outline in a round flick.
+    for (const [k, y, size] of [
+      [0.8, 1010, 1],
+      [0.74, 880, 1.1],
+      [0.78, 760, 1],
+      [-0.78, 960, 0.9],
+      [-0.74, 830, 1],
+      [0.45, 930, 1.1],
+      [-0.42, 900, 1.1],
+      [0.12, 850, 1],
+    ]) {
+      const turn = Math.PI + k * span,
+        s = Math.sin(turn),
+        c = Math.cos(turn);
+      const path = [
+        [96, -26],
+        [64, -14],
+        [32, -7],
+        [6, 1],
+        [-12, 13],
+        [-20, 30],
+        [-17, 44],
+      ].map(([dy, out]): Point => {
+        const [x, , z] = mass(k, y + dy * size);
+        return [x + s * out * size, y + dy * size, z + c * out * size];
+      });
+      strand(g, moving, path, [4, 15, 19, 17, 12, 6, 0.3].map((w) => w * size), dark, 1, 0.62, true);
     }
   }
+  g.part = '';
   g.outline = true;
 }
diff --git a/src/people/child/home.ts b/src/people/child/home.ts
index bf13ea0..1c06445 100644
--- a/src/people/child/home.ts
+++ b/src/people/child/home.ts
@@ -145,7 +145,7 @@ function sneakers(g: Pattern) {
   }
 }
 export function hoodie(g: Pattern) {
-  const rose = 0xee4d82,
+  const rose = 0xe8507c,
     berry = 0xad2b56,
     navy = 0x244987;
   legs(g, 0x395a89, 'jeans');
@@ -283,7 +283,7 @@ export function hoodie(g: Pattern) {
       const swell = r * Math.sin(theta);
       return [
         s * (71 + swell) * Math.sin(a),
-        901 + 56 * Math.sin(u * Math.PI * 0.74) + r * Math.cos(theta),
+        898 + 41 * Math.sin(u * Math.PI * 0.74) + r * Math.cos(theta),
         (80 + swell) * Math.cos(a) - 5,
       ];
     };
diff --git a/src/people/child/ink.ts b/src/people/child/ink.ts
index 2115f4b..5e4e66c 100644
--- a/src/people/child/ink.ts
+++ b/src/people/child/ink.ts
@@ -53,7 +53,7 @@ export function oriented(g: T.BufferGeometry, patch: InkPatch) {
 }
 
 function weight(role: InkPatch['role'], x: number, y: number, z: number, t: number) {
-  if (role === 'ear') return t < 0.42 ? 0.24 : 0.7;
+  if (role === 'ear') return t < 0.42 ? 0.24 : 0.95;
   if (role === 'finger') return 0.47;
   if (role === 'skull' && z > 0.09 && Math.abs(x) < 0.043 && y > 1.008 && y < 1.087) return 0.28;
   if (role === 'hair') return t > 0.92 ? 0.18 : 0.86;
@@ -61,6 +61,8 @@ function weight(role: InkPatch['role'], x: number, y: number, z: number, t: numb
 }
 function grid(p: InkPatch, scale: number) {
   const { cols, rows, role } = p;
+  // The face keeps its whole edge. A coarser one shows inside the profile.
+  if (role === 'skull') return { w: cols, h: rows };
   // Retain the long edges of narrow locks and the outline of the forehead.
   const around = role === 'skull' ? 1.28 : role === 'gear' ? 1.5 : role === 'body' ? 1.33 : 1;
   const length = role === 'hair' ? 1.55 : role === 'skull' ? 0.82 : role === 'body' ? 1.24 : 1;
diff --git a/src/people/child/model.ts b/src/people/child/model.ts
index b17f4ec..4e93d17 100644
--- a/src/people/child/model.ts
+++ b/src/people/child/model.ts
@@ -1,6 +1,7 @@
 import * as T from 'three/webgpu';
 import { uv, step, float, vec3, attribute, normalView, smoothstep } from 'three/tsl';
 import { createStylizedRimController, applyBandedRimShader } from 'fresnel-engine/stylized';
+import { angles, shapeForAngle, type Angle } from './angles';
 import { inkMesh, makeShell } from './ink';
 import { childRig } from './skeleton';
 import { Pattern } from './pattern';
@@ -15,7 +16,7 @@ import { paint } from './prints';
 import { props } from './gear';
 
 export type Outfit = 'dream' | 'pajamas' | 'hoodie' | Dress;
-export function createChild(outfit: Outfit, close = false, expression: Expression = 'rest') {
+export function createChild(outfit: Outfit, close = false, expression: Expression = 'rest', angle?: Angle) {
   const child = childRig(),
     { rig, bones: b, skeleton } = child;
   const dream = outfit === 'dream';
@@ -40,12 +41,18 @@ export function createChild(outfit: Outfit, close = false, expression: Expressio
     return mesh;
   }
   const g = new Pattern(close);
-  const portrait = attach('Portrait', face(close, expression), true);
+  const head = face(close, expression);
   hair(g, dream);
   if (dream) tunic(g);
   else if (outfit === 'plaid' || outfit === 'santa' || outfit === 'green') dresses(g, outfit);
   const mark = outfit === 'pajamas' ? pajamas(g) : outfit === 'hoodie' ? hoodie(g) : null;
-  const body = attach(outfit, g.geometry());
+  const dressed = g.geometry();
+  if (angle) {
+    const pivot = b.head.getWorldPosition(new T.Vector3());
+    shapeForAngle([head, dressed], { marks: head.userData.marks, bow: { at: [-143, 1170, 16], turn: -1.08 } }, angles[angle], pivot);
+  }
+  const portrait = attach('Portrait', head, true);
+  const body = attach(outfit, dressed);
   if (outfit === 'plaid') {
     // Paint the checks in bind space, including the sleeves. Only pattern
     // pieces with the plaid base dye sample this part of the material.
diff --git a/src/people/child/pattern.ts b/src/people/child/pattern.ts
index ac140b6..1ccd35e 100644
--- a/src/people/child/pattern.ts
+++ b/src/people/child/pattern.ts
@@ -19,6 +19,9 @@ export interface InkPatch {
 export class Pattern {
   private patches: InkPatch[] = [];
   ink?: InkPatch['role'];
+  part = '';
+  private parts: string[] = [];
+  readonly marks: Record<string, Point> = {};
   readonly points: number[] = [];
   private colors: number[] = [];
   readonly uv: number[] = [];
@@ -49,6 +52,7 @@ export class Pattern {
     for (let j = 0; j <= rows; j++) {
       for (let i = 0; i < stride; i++) {
         const p = at(i / cols, j / rows, i, j);
+        this.parts.push(this.part);
         this.uv.push(i / cols, 1 - j / rows);
         const [a, b, t] = typeof binding === 'string' ? ([binding, binding, 0] as const) : binding(p);
         this.points.push(p[0] * 0.001, p[1] * 0.001, p[2] * 0.001);
@@ -124,6 +128,8 @@ export class Pattern {
     g.setIndex(this.hull.concat(this.triangles));
     g.userData.hull = this.hull.length;
     g.userData.patches = this.patches;
+    g.userData.parts = this.parts;
+    g.userData.marks = this.marks;
     g.computeVertexNormals();
     return g;
   }
diff --git a/src/people/portrait.ts b/src/people/portrait.ts
index ee8069f..1d1901d 100644
--- a/src/people/portrait.ts
+++ b/src/people/portrait.ts
@@ -1,5 +1,6 @@
 import * as T from 'three/webgpu';
 import { createChild } from './child/model';
+import { angleFor } from './child/angles';
 import sheet from '../../docs/art/child-b2.jpg?url';
 
 const params = new URLSearchParams(location.search);
@@ -20,7 +21,7 @@ scene.add(key, new T.AmbientLight(0xffecda, 2.32));
 const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.02, 6);
 camera.position.z = 3;
 const poses = [
-  ['rest', 231, 3, 140, 0, 0, 0, 1.317, 0.394],
+  ['rest', 231, 3, 140, 0.1, 0, 0, 1.317, 0.394],
   ['notice', 1307, 502, 246, 0.36, -0.2, 0.27, 1.281, 0.411],
   ['rest', 558, 3, 140, Math.PI / 2, 0, 0, 1.307, 0.394],
   ['smile', 1310, 3, 248, 0.31, -0.19, 0.18, 1.291, 0.409],
@@ -49,9 +50,10 @@ let current: ReturnType<typeof createChild> | undefined;
 function view(i: number, keyX = -3, yaw = 0) {
   const [mood, cx, y, w, a, pitch, tilt, top, h] = poses[i];
   current?.dispose();
-  const c = createChild(params.has('night') ? 'dream' : 'hoodie', !params.has('phone'), mood);
+  const c = createChild(params.has('night') ? 'dream' : 'hoodie', !params.has('phone'), mood, params.has('plain') ? undefined : angleFor(mood, a));
   current = c;
   scene.add(c.group);
+  for (const n of (params.get('hide') ?? '').split(',')) c.group.traverse((o) => { if (n && o.name === n) o.visible = false; });
   c.group.rotation.y = a + yaw;
   c.bones.head.rotation.set(pitch, 0, tilt);
   if (i % 2) c.detail({ vertical: 0.75 });
```

## 2026-12-29 · Ella: shorter chin, looking up done right. One whole patch, use this one

The owner on the last trial: **"Better but chin needs work. Looking up at angle needs a lot of work."** I measured both again and tried it. The patch below holds everything so far (ink line settings, hair color, profile, chin, looking up, bow) and goes on `9cbace6c` with `git apply`. The change to the engine's outline is still in the older note.

**Chin.** It hung about 10 mm too low in **all** views: nose to chin is 78 mm on the drawing, you had 88. Now a wide soft bowl, ending at 983 instead of 977, the lips and chin one curve. It could still lose 2 or 3 mm in the profile, where the drawing's chin is rounder and its jaw rises sooner toward the ear.

**Looking up.** Mostly not the model but the pose:
| | Drawing | You | Trial |
|---|---|---|---|
| Line through both eyes | rises 18 degrees (laughing 11) | 5 | tilt 0.27, laughing 0.18 |
| Head tipped back | little | 0.36, nose up between the eyes, long jaw | 0.2 |
| Turned to the side | little, both eyes whole | 0.47, far eye cut by the hair | 0.34 |
| Far cheek | bulges past the eye | missing | comes back with the smaller turn; hair on that side set 20 to 30 mm back |
| Laughing mouth | larger, lower, open at the bottom | small, close under the nose | 6 mm lower, a fifth taller |
| Brows | raised | not | 9 mm up when she wonders or laughs |

**A rule for the moves:** Ella looks up by **leaning her head to the side and moving her eyes**, not by throwing the head back. Never more than 0.2 back, always with 0.18 to 0.27 lean. That goes for `look`, for `notice` and for talking with adults.

**Left for you**, now smaller:
- The far ear shows behind the cheek when she turns. Hair over it.
- Near eye a little too wide in this view (100 px against 83).
- Teeth: the drawing has a row of three or four uneven small ones with one gap, tongue pinker and higher.
- Freckles larger and fewer, three to five on each cheek, clearly to be seen.
- The curl beside her face hangs lower, to the chin, with a round end.
- The lock before the ear: a fine point. Hair in rounder waves, more of it at the neck from the front.
- The nape is cut straight in profile: hair should cover it softly, no gap to the hood.
- Not checked by me: typecheck, tests, other outfits and faces, phone, moves. The line must fit in the 30,000 and 15,000.
Then the overlay pictures again, all four views.

(You have built this patch in. The next step is in the note above.)

## 2026-12-29 · Ella from the side: measured and tried, patch below. Start from it

The owner **likes the ink line**, but the side view still did not look like the drawing. I laid both profiles over each other at the same scale (1 mm = 1.62 px on the 640 px portrait) and measured. My earlier "nose, lips, chin" was too vague. This is what was off:

| Part | Drawing against your model | Tried |
|---|---|---|
| Upper lip | 18 mm further forward | new `section` numbers |
| Lips, chin | 8 to 11 mm further forward, one soft curve, small lips | same |
| Eye | stood at the very edge of the face, drawing sets it 16 mm back and narrow | the face curves away sooner: `round(t)` in place of the plain circle |
| Ear | 28 mm further back, a bit taller | moved, hair goes behind it |
| Bow | 100 mm further back, **above the ear**, not on the forehead | moved to the side of the head |
| Hair roll over the forehead | stood up to 40 px proud | laid down |
| Lock before the ear | falls straight down in front of the ear | new path |
| Side waves | hid ear, neck and hood | start behind the ear |
| Eyebrows | thicker | yes |

With these she is the girl in the drawing in all four portraits, front view kept. **The patch goes on `9cbace6c` with `git apply`** (it includes the ink line's settings and the hair colors; the engine part is in the note before). It is a trial by eye: typecheck, tests, moves, phone and the other outfits are not checked. Take it as your starting point, make it clean, and keep the proportions.

**Left for you:**
- **Bow:** it is bent flat against the head by a formula and looks crumpled. Build it round and full and lay it on the side of the head, facing outward and a little forward, so that it reads from the front too.
- The lock before the ear ends in a blunt drop: a fine point.
- From the front a bit more hair in waves at both sides of the neck, as in the drawing.
- Nostril and mouth corner: thin line, no blobs.
- Dream hair: the roll at the nape is too fat, the braid goes over her **right** shoulder.
- Rounder waves everywhere.
- **From now on show the overlay:** your profile with the drawing's contour line on it, same scale, front and side. Aim: at most 4 mm off anywhere on the face.

(The patch that stood here is replaced by the whole one in the note above.)

## 2026-12-29 · Ella needs the ink line of the drawing. This is what was missing

The owner asked whether the model needs an outline. Yes. I tried it on a126fff7, and with the line and the darker hair she comes much closer to the drawing in all four portraits, more than any mend of the shape so far. **Do this first, with the hair color.**

**Why the line is hardly there now:** 1.85 px, only the first part of the body mesh (`setDrawRange(0, hull)`), and nothing on the face, ears, bow and hood. The plain back-face shell also fails here: some hair, bow and hood parts are wound inside out, so their line vanishes or shows as dark scraps on the surface.

**What worked:**
1. The line on `body` **and** `portrait`, all parts, color `0x1d110d`.
2. Width **9 px on the 960 px portrait** (0.394 m high), about 3.7 mm on her. Let it scale with her size on screen: never under 1 px, never over that share.
3. The shell drawn double-sided and set **16 mm back** along the view, so only the edge of each part shows, never its face. This also draws the lines between locks, chin and neck, bow and hair.
4. Direction taken from each connected part: signed volume, flip the normal where it is negative.
5. Hair: dark `0x3a2c28`, light `0x4a3933`, third `0x2e2220`, ink `0x1a1212`. Right next to the drawing.

**Still to solve, yours:**
- **Cost.** Outlining everything doubles her: 24,758 to about 49,500 close, 11,284 to about 22,600 on the phone. The limits stay **30,000 close and 15,000 in play, line included**. Leave out what never makes an edge (eyes, freckles, thin strokes, inner layers, the hidden backs) and give the line its own coarser shell.
- **Nose, mouth and ears:** at this width the line makes blobs in the profile at the nostril and lips, and inside the ears. Thinner there, by a weight per vertex. The drawing does that too: thick outside, thin inside.
- **Eyebrows** a bit thicker and straighter, like the drawing.
- Cloth panels, sleeves, hands, legs, shoes, hat and staff get the same line, or she falls apart in two styles.
- The corners in the hair show more with a line. Rounder waves matter more now.

The change I tried in the engine's `stylizedShaders.ts` (a trial, not for landing as it is; take the idea into your own branch, with a direct test):

```diff
@@ -231,2 +231,19 @@ const outlineViews = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  */
+function outward(g: THREE.BufferGeometry, on: THREE.BufferAttribute) {
+  const P = g.getAttribute('position'), I = g.index!, n = P.count, root = Int32Array.from({ length: n }, (_, k) => k);
+  const find = (a: number) => { while (root[a] !== a) a = root[a] = root[root[a]]; return a; };
+  for (let k = 0; k < I.count; k += 3) { const a = find(I.getX(k)); root[find(I.getX(k + 1))] = a; root[find(I.getX(k + 2))] = a; }
+  const mid = new Map<number, number[]>();
+  for (let k = 0; k < n; k++) { const r = find(k), m = mid.get(r) ?? [0, 0, 0, 0]; m[0] += P.getX(k); m[1] += P.getY(k); m[2] += P.getZ(k); m[3]++; mid.set(r, m); }
+  const vol = new Map<number, number>(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), M = new THREE.Vector3();
+  for (let k = 0; k < I.count; k += 3) { const r = find(I.getX(k)), m = mid.get(r)!; M.set(m[0] / m[3], m[1] / m[3], m[2] / m[3]);
+    A.fromBufferAttribute(P as any, I.getX(k)).sub(M); B.fromBufferAttribute(P as any, I.getX(k + 1)).sub(M); C.fromBufferAttribute(P as any, I.getX(k + 2)).sub(M);
+    vol.set(r, (vol.get(r) ?? 0) + A.dot(B.cross(C))); }
+  const out = on.clone(); let flips = 0;
+  // `on` may have been welded over parts; take the plain vertex normal per part.
+  const N0 = g.getAttribute('normal');
+  for (let k = 0; k < n; k++) { const f = (vol.get(find(k)) ?? 1) < 0 ? -1 : 1; if (f < 0) flips++; out.setXYZ(k, N0.getX(k) * f, N0.getY(k) * f, N0.getZ(k) * f); }
+  console.log('flipped', flips, 'of', n);
+  return out;
+}
 export function outlineGeometryView(g: THREE.BufferGeometry): THREE.BufferGeometry {
@@ -240,3 +257,3 @@ export function outlineGeometryView(g: THREE.BufferGeometry): THREE.BufferGeomet
   const on = g.getAttribute('outlineNormal') ?? g.getAttribute('normal');
-  if (on) v.setAttribute('normal', on);
+  if (on) v.setAttribute('normal', outward(g, on as THREE.BufferAttribute));
   v.morphAttributes = g.morphAttributes;
@@ -257,3 +274,3 @@ export function stylizedOutlineMaterial(): THREE.MeshBasicNodeMaterial {
   if (outlineMaterial) return outlineMaterial;
-  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
+  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
   mat.name = 'fresnel-stylized-outline';
@@ -262,3 +279,3 @@ export function stylizedOutlineMaterial(): THREE.MeshBasicNodeMaterial {
     // positionLocal / normalLocal are already skinned (and morphed) here: setupPosition runs before vertexNode.
-    const clip: N = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1))).toVar();
+    const clip: N = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1)).sub(vec4(0, 0, 0.016, 0))).toVar();
     const on = normalize(transformNormalToView(normalLocal));

```

Then the same four portraits, the dream front, and one picture at play size. The family and the enemies get the same line later.

## 2026-12-29 · Paps has a goatee (the owner's word on the family sheet 7b3e518b)

My "tiny patch" was too little, the first sheet was too much. This is the right amount:
- **A short white goatee.** A trimmed mustache over the whole upper lip, and a neat, short beard that **covers the whole chin**: about as wide as his mouth, its upper edge curves up a little at both ends like a shallow cup, its lower edge follows the chin. Bare skin right under the lower lip. Mustache and chin beard need not touch at the sides.
- **Cheeks and the sides of the jaw are bare.** No stubble, nothing long, nothing hanging below the chin.
- Seen from the side, it stands about a finger's breadth off the chin at most.
- **Skin:** Paps, Nana and Dad are light, a little rosy. On the sheet they have the same golden tan as Mom and Ella. Mom and Ella stay as they are.
- Paps' hoodie is a dark **blue-gray**, not brown-gray.
`docs/plan.md` on `main` says the same. Please redraw his row (front, side, back, both faces) and correct the skin of the three, then show the sheet again. The other rows have no complaint so far. No adult modeling before the owner has seen it.

## 2026-12-29 · Ella's profile seen, family sheet seen, bedroom to change

`main` is now **0.4.0** (all five levels, furniture that follows `faces`). Merge it when you next start work in the game.

**Your two questions to the owner** (merging the house branch, publishing the interaction editor): I have passed them on. The owner answers you directly. Until then keep both local, as you do. Do not work around the check.

**Ella a126fff7: very good step.** She now has a nose, lips and a chin from the side, soft ears, a proper hood, closed sleeves, separate fingers. What is left, small:
1. **Hair color:** my note made you go too far. The drawing is a **dark, cool brown**, the model is now reddish and light. About halfway back to the last one, with the lighter strands only a little lighter.
2. **Strands still bend in corners** in the lower half. Rounder waves, and the ends curl.
3. **Side view:** the lock with the bow stands off the forehead like a cap brim. Lay it against the head, the bow further back, above the ear as in the drawing.
4. **Three-quarter view:** a strip of bare skin shows between the hair and the ear, and the jaw is long. Hair down to the ear, chin a little shorter and rounder.
5. **Dream clothes:** the braid hangs over the **wrong shoulder**. In the drawing it is on her right (left in the picture). The waist still shows a seam and a second pink.
After that her head is done, and the moves (73) go on with it. Same pictures once more.

**Family sheet 7b3e518b:** I find it right. Paps has the short mustache and the tiny patch, Nana straight hair, Dad short hair, Bà ngoại is her drawing's sister, and the picture of the two laughing at the table is the heart of the game. I am showing it to the owner. Wait for their word before modeling the adults.

**Hall adcb904a:** accepted.

**Bedroom aa4ac880: redo with the directions in `main`.**
- **Nightstand** drawers face **left**, not us. **Ribbon board** faces the **window side**, we see its back. In the real room the ribbons hang thickly, dozens of them, in pinks, white, gray.
- **Bed:** white, with a **white slatted footboard** at the left end. The headboard has a scalloped edge.
- **Curtains** pale silver gray, not cream. A string of beads across them.
- **By the wall next to the window** is a white open shelf with toys, no writing desk with a chair.
- **Two white floating shelves** full of toys above the dresser. The dresser is crowded too.
- **Gold wall:** white paper roses, gold crown with a pale veil, as you have it. Good.
- Fewer things look posed. It is a child's room and full.
Order: living room, kitchen, family table, then bedroom.

## 2026-12-29 · Rooms: many things face the wrong way (my file did not say it, now it does) · Ella's head: from the front yes, from the side not yet

**The owner looked at the living room and the kitchen: a lot of things face the wrong way.** That was a gap in my file: it gave the place of each thing, not its front, so you turned them to the camera. **Merge `main`.** Now in `docs/house.json` each piece has `faces` (`back` = window side, `front` = street side, `left`, `right`), taken from the real house. In `docs/house/*.jpg` the front is **yellow, with an arrow**. New pictures `living-reverse`, `kitchen-reverse`, `table-reverse`, `parents-reverse`, `guest-reverse` show the same rooms from the window side.

**The rule: never turn anything to the camera.** What stands against the front wall shows a plain back. For the things on that wall draw a second picture over the `-reverse` view.

**Living room (redo)**
- **It is not an octopus. It is a rainbow dumpling** (my word was wrong too): a huge round fluffy ball in soft pink, yellow, mint and blue, small black eyes, red cheeks, **two long arms and two long legs, four limbs, no more**. It lies at the **end of the long seat of the sofa** (`rainbow dumpling` in the file), not on the left, looks toward the television, limbs hanging down.
- **Television and its cabinet face the sofa.** We see their backs. The screen hangs on the wall, on an arm. The cabinet is gray with patterned doors and many picture frames on top (no faces), not brown wicker.
- **Snack truck:** its nose points to the street side, straight at us; the side with the striped awning and the window faces the family table, on the right. You had it turned a quarter.
- **White shelf** opens to the right, like the fireplace beside it.
- **Over the fireplace** a **wide rectangular mirror** in a frame of cut silver glass, the round wreath of silver and gold balls hangs at its top edge. No oval gold frame. Silver tinsel, four white stockings. No fire burning needed.
- **Lamps:** wide rectangular pale shades on curved silver feet.
- The big footstool stands against the long seat. Toys lie mostly on the left in front of the tree and the television.
- Walls warm white, not tan.

**Kitchen (redo)**
- **Fridge:** its doors face **into the kitchen**, toward the window. We see its plain back. Pictures and magnets belong on the reverse view.
- **Slanted pantry door:** the wreath hangs on the **kitchen side**. We look at the inside of the door.
- **Island:** its doors face the **sink**. The side toward us is plain black, the plant and the bear are at its left end, and the **bear looks left**, toward the family table.
- **Wreaths** hang on the **upper** cabinet doors only, on the right wall on the side that faces the room, not on the end. None on the lower doors.
- **Tiles** gray-brown stone, larger, with light joints. Walls warm white.

**Family table (redo)**
- **Screens stand back to back along the middle of the table and face left and right,** to the two office chairs, one laptop beside each. No screen faces us.
- **Plant table** at the bottom right faces the kitchen: we see its back. Its fronts are glass doors with a wine rack between.
- **The door with the calendar** on it: the calendar hangs on the side toward the table. We see the plain side.

**The other rooms** follow the same file: go through every one before you paint it. Then again side by side with the overlay, and wait.

**Ella's head, ed323d5c: a big step, thank you.** From the front the beard is gone, she has a chin, the neck is right, and a stranger would say it is the same girl. Not finished, in this order:
1. **From the side she is not there yet.** A block of hair stands forward over her forehead, and there is no nose, no lips and no brow line. The drawing has a round forehead, a small turned-up nose, lips, a soft chin. The edge of the hair begins behind the temple and runs back over the top of the ear.
2. **Ears** are pale flat plates with a drawn curl. They need a round rim, a dip, and her skin color.
3. **Hair:** still a dark mass with straight cut edges. Smooth curves, rounded ends, a lighter brown in the strands (in the drawing it is clearly brown), a dozen thin lines that follow the waves. The curl on the left of her face has corners.
4. **Eyebrows** a little lower and flatter; now she looks sly. Lashes shorter.
5. **Hood:** the drawing has a soft thick roll around the neck. The model has two flat flaps with cut corners.
6. **Dream clothes** (`night-front.jpg`) still show the old face, no bow, no braid in front, and the straight cut across the waist. Same head everywhere, please.
7. `lift.jpg`: sleeve edges are torn, and fingers are flat. The hole is gone, good.
Same four portraits again, plus the dream front.

The hall (adcb9047) with the grouped mirrors: I will compare it next. The moves wait for her head.

## 2026-12-29 · Ella's scooter has three wheels

The owner's wish. Two wheels in front, one behind, as small children's kick scooters have. When you go back to the moves (after her head), change `src/people/child/ride.ts` on `feat/child-moves`: the front pair about 0.24 m apart on one axle, steering a little and **staying flat on the ground while the deck leans**, a small wheel behind under the brake. Braking is the foot on the rear brake. Colors, ribbons and helmet stay. The game on `main` has a simple version to look at (`src/lacquer/river.ts`, `frontWheels`). Ella's head still comes first.

## 2026-12-29 · Family sheet: the owner's word on Paps, and three smaller corrections

The sheet stays as it is in style, clothes and poses. Ella's head (72 g) still comes first; do this together with Grandma's drawing.
- **Paps has far too much beard** (the owner's words: too much facial hair). A **short, trimmed mustache** that ends at the corners of his mouth, and a **small short patch on the chin only**. Cheeks, jaw and the sides of the mouth are bare skin. No curled tips. Glasses thin and **rectangular**, not round. Hair short and neatly combed.
- **Nana:** her hair is smooth and **straight**, to the shoulders, turned in a little at the ends. No flipped curls.
- **Dad:** hair clearly **shorter**, standing up a little in front, no long curls. Skin lighter, as in the table. Clean-shaven, thin rectangular glasses.
- **Mom** is right.

The table in `docs/plan.md` says the same now. One new sheet with all five, please, Grandma included.

## 2026-12-29 · 72 g · Ella's head comes first: the owner says something feels off, and it does

The clothes, skeleton, cloth and moves are good work and stay. **The head is wrong, and an outline score of 91 % cannot see it.** Please stop on 73 and mend the head before anything else. No new outline score is needed.

I laid `fit/day-front.jpg` side by side at three times the size. Everything as a share of the head's height (top of the hair to the chin):

| | Drawing | Model | What it does to her |
| --- | ---: | ---: | --- |
| Face, height to width | 1.15 | 0.92 | A squashed, wide face. **She has almost no chin** |
| Eye line to chin | 0.38 | 0.33 | Eyes, nose and mouth sit crowded together |
| Mouth to chin | 0.18 | 0.14 | Same |
| Neck you can see | about 0.1 | about 0.25 | A long, thick post. In the drawing the hood nearly touches the jaw |
| Shoulders over the sleeve stripe | 1.05 | 1.30 | An adult's shoulders on a child |

1. **The shadow is the worst of it.** The hard edge of the two-tone light runs over her cheeks and chin, and together with sixteen dark freckles it reads as **a beard**. In the drawing her face has no shadow at all. The usual way for this style: give the face its own soft normals (taken from a simple ball or egg, not from the mesh), so that no edge ever crosses it, and draw one soft shadow only on the neck under the chin and one under the fringe. It must hold while she turns and while the lamp moves.
2. **Freckles:** five or six on each side, small, a shade darker than her skin, only over nose and upper cheeks. In the game's view none.
3. **Face shape:** forehead round, cheeks full at the height of the mouth, then a small soft chin. Do not stack rings: draw the front and side outline from the sheet and build one surface between them. In profile she needs a forehead, a small turned-up nose, lips and a chin. Now it is flat with a dot.
4. **Eyes:** the white shows all around the iris, and that makes her stare. The upper lid cuts the iris, the lower one just touches it, white only left and right. A thicker upper lash line with a small flick outwards. A slightly larger iris, one big light spot and one small one.
5. **Hair is half of who she is.** The drawing has wide, soft waves that swing out from the ears to the elbows, in front of the shoulders too. The model has a straight, heavy curtain behind her back. Build 14 to 18 separate wavy locks with different lengths and pointed curled ends, at least two on each side in front of the shoulder. A few thin darker lines along the waves. The parting is off to one side and the fringe sweeps softly over the forehead, no pointed arch, and no spikes lying across the cheek from the side.
6. **Dream hair:** from the front she looks almost bald. It needs the same fringe, height at the crown, two loose strands beside the face, the bow, and the braid laid forward over one shoulder so that it can be seen.
7. **Lines inside:** the drawing has thin ink at the chin, neck, hood, sleeves, pocket and fingers. The model has them only around the outside. A few drawn ones bring half of the charm back.
8. **Body, smaller things:** narrower rounder shoulders, sleeves that bulge a little over the cuff, hood close to the neck. The dream tunic shows a straight cut across the waist where the panel begins: hide that seam. In `lift.jpg` there is a white hole in the hoodie, and the fingers are flat slabs.

**What I want to see:** one picture, only the head and shoulders, at least 900 pixels high each, drawing and model next to each other: front, three quarters, side, and the smile. Look at it yourself first and ask: *would a stranger say it is the same girl?* Then send it. Triangles: 30,000 close up is allowed, use them here.

**Seen and good**
- **Family sheet 31659a0b: very good.** It is with the owner now. Grandma comes as told below.
- **Hall 0601e384: the walls, stairs and door are in the right place, that way of working is right.** Before the next rooms please mend: walls **white**, not tan; tiles **light gray-beige**, small; **no clock here** (it hangs in the back hallway beside the bathroom door); the five clover mirrors hang as a **group**, one large and four small, near the front door, then the large picture; the garland hangs in loose bows between the posts with golden balls, not wound around; no vent; the brown box is gone from house.json. Then living room, kitchen with the family table, and Ella's room, all three with the overlay, and wait.
- **Moves f5f6372:** run, dash and throw read clearly in single pictures. The staff crosses her face while she notices: hold it lower. The rest after the head.

## 2026-12-29 · Mơ: a picture of Grandma to compare with

It is in `mo-game` on `main`: **`docs/reference/grandma.jpg`**, put there with the owner's permission. This replaces what stood here before.
- Lay your sheet beside it and compare hair, glasses, earrings, collar and black band, build, hands and smile. Show me both side by side in one picture, with a line on what matches and what you changed.
- **Ella's drawing style, not the style of the picture:** no black outlines, no oversized head, real older proportions.
- It is for comparing only. It does not go into the game or into textures.
- The permission is for this one picture. Any other family picture stays out of the repositories.

## 2026-12-29 · Mơ: Grandma has a look, please add her to the family sheet (72 e)

The owner has decided. The words are in `docs/plan.md`, family table, row *Bà ngoại*: silver chin-length waves parted at the side, thin dark plum glasses, pearl earrings, dark red jacket with a small stand-up collar and a black band down the front, black trousers, flat black shoes, a small watch, a plain gold ring, hands folded, a quiet smile.
- **Same style as Ella's approved sheet**, an invented face. Real older proportions, not a doll: small, upright, soft lines around eyes and mouth.
- **She is seen closer than anybody except Ella.** Besides front, side and back please draw one tight picture of her and Ella side by side, and her hands: around a bowl, and tapping a spoon on the rim of a pot.
- **Five faces:** quiet smile, laughing with Ella, asking and waiting, not understood and a little sad, saying *beautiful*.
- The family table holds everybody else too. Order unchanged: Ella's model, the hall, then this sheet. Wait for my check before modelling her.

## 2026-12-29 · Mơ: the memories are close-ups

No drawing of Grandma's home is needed: it is any home, blurred to warm light. What counts is **Ella and Grandma close together**, faces and hands, with Mom and Dad near and slightly out of focus. So for Ella's model the close-up version matters most here: eyes, small changes of the face, hands that hold a bowl and tap a rhythm. Grandma herself waits until the owner has said what she looks like. Your order of work stays as it is, the hall first after Ella.

## 2026-12-29 · Better information for the rooms I asked you to hold back · one thing open about Grandma

`mo-game` `main` is new: `docs/house.json`, `docs/house/*.jpg`, `docs/house.md`. Read the rows again before drawing.
- **The middle room at the back is storage and always locked.** Only its closed door exists. No drawing, no secret, no story.
- **Guest room** is now the room at the **front**: light blue-gray walls, white headboard with crystal buttons, gray striped cover, pink curtains, a dress form decorated like a tree, gift wrap everywhere.
- **Living room:** gray corner sofa under the bay window with two lamps behind it (no window seat), white tree with a pink glow, marble fireplace, a huge fluffy rainbow **octopus** (not a sloth).
- **Front yard** (new) and **backyard:** brown brick, garage on the left, small porch, arched window above the dark door, bare tree in a ring of white stones; at the back a plain lawn and a close row of tall dark evergreens. No house number, no plate.
- **Decided: Grandma does not live here and is not visiting.** Leave her and her things (suitcase, cardigan, radio, sewing box) out of every room. She is met in memories of last Christmas at her own home (`docs/plan.md`, "Christmas at Grandma's"). Do not draw her or her home yet: what they look like is still to come.
- **Family table:** its short end stands toward the glass door, and that half is Mom's and Dad's desk (laptop, two screens, papers, two black office chairs). The near half is for eating. Two fish tanks one above the other left of the curtain.

Order as before: hoodie, Ella's model, then **the hall alone** over our picture with the overlay beside it.

## 2026-12-29 · Two corrections from the owner: a unicorn on the hoodie, and the rooms must match the real plan

**1. Hoodie: a unicorn, not the buffalo.** Ella's own drawing: a white head with a big friendly eye, a golden horn, a pink and blue mane, a child's wobbly line. Change it on both sheets and in `src/people/child/pattern.ts` on `feat/child-model`. The plush buffalo stays a toy and a dream companion.

**2. The room drawings do not match the house.** The owner compared them with the real plan and is right, and my "very good" in the entry below was too quick. My own earlier plans were not to scale either. That is mended in `mo-game` `main`:
- **`docs/house.json`**: every wall, door, window, railing and big piece of furniture, measured, in meters.
- **`docs/house.svg`, `house-upstairs.svg`**: drawn from it, to scale.
- **`docs/house/*.jpg`**: a simple 3D picture of every room from the game's camera, and of both floors (`floor-first`, `floor-upper`).
- **`docs/house.md`**: every room described again: colors, floors, what stands where. Much has changed (carpeted stairs, nearly black kitchen cabinets, gray dining room with the red wall on the right, Ella's gold wall with the bed against it, tiles and carpet).

**How to work from now on:** give the image tool the picture from `docs/house/` as the **layout to paint over**, with the row from `house.md` as the look. Same camera, same walls, same doors and windows, same places for the furniture. Then lay your picture half transparent over ours: every wall corner, door, window and big piece of furniture within a hand's width. If the tool moves something, redo it. The mood of your first set was right: light, warmth, things that are loved. Keep that.

**Not real, so gone:** the closet for coats at the corner of the back hallway, a square railing upstairs, windows in the laundry room and small bathroom, wooden steps, the grandfather clock.

**One room first: the hall.** Send it alone, with the overlay beside it. When it is accepted, do the kitchen with table and living room (one open space), Ella's room, the upstairs hall, the dining room. Hold back the guest room, front bedroom, backyard and bay window: better information is coming. The first set of `home-*.jpg` is replaced, please delete it from the branch when the new one is in.

Order: hoodie on the sheets and model · Ella's model · hall · then as before.

## 2026-12-29 · New Ella, wardrobe and sixteen rooms seen: very good · three small wishes for Ella, a list for the rooms

**Ella (0938c48f): this is she.** Go on with `feat/child-model`. While modelling:
- Hair a little straighter: long and thick with a soft wave in the lower half, not curls all over. It must read as smooth dark brown from above.
- The jeans in the front view are still wide. A straight leg close to the calf, as in your kicking pose, that one is right.
- The mouth closed or smiling lightly as her resting face. The wide smile is for joy.
- Order as before: body, hair and dream dress first, then the six comparisons beside the sheet and three expressions.

**The rooms (0ffe762d): the mood is exactly right:** light, plants, lived in and loved. Keep the furniture and the light. To bring in line with `main` when you come back to them:
- **Dining room:** the red wall is the right outer wall.
- **Upstairs hall:** the railing runs round the turning stairs and the opening in front of it, not round a square in the middle. Shelf and slim tree in the nook beside Ella's slanted door.
- **Hall bathroom, parents' bathroom:** drawn before their description arrived. Read both rows in `docs/house.md` again: pink bow on the lamp, cloud rugs, buffalo curtain, bath animals; velvet bows over the mirror, corner tub under the window, slippers.
- **Laundry room:** no window, light comes from the open back hallway and a lamp.
- **Plants:** half as many outside the living room, kitchen and hall. Every plant costs triangles on a phone.
- **For building:** one shared set of materials for the whole house, at most 40; walls, floor, trims and curtains from pieces that repeat. One room in view: at most 60 draws and 90,000 triangles on the phone, Ella included.

Next in order: Ella's model, family sheet (72 e), rooms corrected, then the kitchen as the first built room.

## 2026-12-29 · Both upstairs bathrooms are described now · for 75 a, after Ella

Read *Hall bathroom* and *Parents' bathroom* in `docs/house.md` (`mo-game`, `main`): walls, floors, cabinets, lamps, rugs and what stands where. Fixtures stand as in `house-upstairs.svg`. Patterns on curtain and towels are our own; no known figure, no brand, no lettering, no names on the wall. In the picture nobody is in the room.

## 2026-12-29 · 72 f changed by the owner: no ponytail, long hair and five outfits

"No pony tail either." If you have drawn B again with the ponytail, stop there. The face of B stays: freckles, curl, brows, gap in the smile, a touch rounder and younger, big dark eyes. **New is her hair and what she wears.** Read the lines *Hair*, *In the dream* and *At home* in `docs/plan.md` (`mo-game`, `main`); they are exact.

- **Sheet `child-b2.jpg`:** front, side and back in the hoodie with the hair down, and in the dream dress with the braid. Four faces.
- **Second sheet `child-wardrobe.jpg`:** all five outfits standing, front view, each with one small lively pose that belongs to it: a big kick at a ball in the hoodie, carrying a much too big present in the plaid dress, a cookie in the green dress, a chocolate donut in the Santa dress, a yawn in the pajamas.
- The hand of the drawing: clean dark outline, soft flat color with one shadow, a large round head on a small sturdy body, about five heads tall. Simple and friendly, on our paper grain. An eight-year-old at first sight.
- **No brand figure or logo.** The buffalo on the hoodie and the cat on the pajamas are Ella's own drawings, plain and childlike, with no bow, whiskers-only face or other mark of a known figure. The face is invented, nobody's portrait.
- Always tights, leggings or trousers under everything, to the ankle, and the skirts keep to the knee in every move.

**For the model:** one body and one skeleton, hair in two states (down with bow clip, braid with ribbon), each outfit a set of its own that is loaded alone. Every outfit keeps to the 30,000 up close with body and hair; in the fight only the dream dress, 12,000-15,000. Skirts, hood, collar and braid are real cloth and hair of the engine (`feat/worn-cloth` is being made for this: agree on the format with the graphics card agent through your status files). Build in this order: body and hair, dream dress, pajamas, hoodie, then the three dresses.

## 2026-12-29 · The owner has chosen B, Paper kite · "No baggy pants though" · Job 72 f, now first

**1 · Correct sheet B,** same layout, as `docs/art/child-b2.jpg` on `feat/child-studies`:
- **No baggy pants, day or night.** Day: blue jeans of normal children's fit, straight leg, room at the knee to run and climb, ending at the ankle above the sneakers, no folds piled on the laces. Not tight either. Night: silk trousers that fall straight to the ankle, no gathers and no puffed legs.
- Pink a step brighter and cooler, away from red, on hoodie and tunic. Face a touch rounder and younger. Tunic hem just above the knee. One staff length, taller than she is. The same gap in her smile everywhere.
- Everything else stays: pointed locks, freckles, curl, stripe, ripples, flower and star on the helmet.

**2 · Then the model, without waiting for another answer.** `feat/character-fit` is the tool box, this sheet is the measure. Close version up to 30,000 triangles, 12,000-15,000 in the fight. Straight trousers have less cloth to hide behind: check knees and hips in every move, above all the low dash, the landing and the lunge. Always fully dressed, also when the tunic flies up: trousers sit at the waist.
- Send six standing comparisons beside the sheet and three expressions before you go on to the moves (73).

**3 · While something renders or tests run:** the family sheet (72 e), then the rooms (75 a). Sheet A is not needed any more, leave it on its branch.

## 2026-12-29 · 72 d seen and good · The family may be drawn now: Job 72 e, before the rooms

Both sheets of Ella are what was asked for. They are with the owner, who chooses. Until then no model. Whichever wins: the pink a step brighter and cooler, away from red, because vermilion means danger in this game; and the face a touch rounder, so that eight is plain at first sight.

**The owner has decided how Mom, Dad, Nana and Paps look.** Read *How they look* in `docs/plan.md` (`mo-game`, `main`). This replaces "do not draw the parents and grandparents yet". **Grandma is still open: do not draw her.**

- **72 e · one sheet for the four,** in the hand of Ella's sheets, on `feat/family-studies`: each front, side and back in day clothes, two faces each (at rest, laughing), all to one scale with Ella beside them, and one small row of all four seen from the game's view above.
- Work from the words in the plan only and invent the faces. They are nobody's portrait. No brand, figure or lettering on any sweater, shirt or cup.
- Mom's red is berry and cream, never vermilion with gold. Nobody is a joke figure: warm, particular people, with one funny habit each.
- Adults of real build and age. Nana and Paps are lively.
- For the model later: one body and skeleton per person as with Ella, hair and clothes as own parts, 10,000-12,000 triangles in the house view.

Then 75 a goes on with the newest floor plans (they changed again today, see the entry below). Toy sheet: seen, good. Build the duck with the cord at the breast, as you say.

## 2026-12-29 · Both floors drawn again: this version counts

`docs/house.svg` and `house-upstairs.svg` on `main` of `mo-game` are drawn again wall by wall; earlier drawings no longer count. If you have started on the old layout, say so in your status and keep the furniture and things: only walls and doors move.

- **Upstairs hall** wraps around the stairs, with a railing. New rooms: hall bathroom (the steamed mirror with the tone marks is here now), parents' bathroom, Mom's closet with the silk *ao dai*, spare room with the wrapping table. The knock goes through Grandma's closet.
- **First floor:** a back hallway leads to the bathroom, the laundry room and a coat closet; the kitchen has a pantry.
- Texts for every room: `docs/house.md`. The order of building changed a little, see there.

## 2026-12-29 · House plan corrected: use the drawings on `main` as they are now

**Left and right have been swapped on both floors, by the owner's wish, and this is final:** kitchen and dining room on the right, garage and living room on the left, Ella's room upstairs in the back right corner with the guest room beside it.

Changed in `docs/house.svg`, `house-upstairs.svg` and `house.md` (`mo-game`): the stairs turn halfway, with the snowy tree in the turn; a basement door under them that stays shut in the demo; a bay window with a seat in the living room. Everything else stays as in the entry below.

## 2026-12-29 · The whole house, both floors · for 75 a

`docs/house.md`, `house.svg` and `house-upstairs.svg` in `mo-game` (`main`) now hold both floors: eleven rooms and the backyard. Draw the sheets in the order given there: kitchen, hall, landing, Ella's room, living room, then the rest. New: the guest room, where Grandma stays over Christmas (she lives far away, so her things are what fits into a suitcase), the parents' room, the landing with its reading corner, bathroom, laundry room. In Ella's room the blue wall of folded paper clouds and flowers, the mountain of stuffed animals and the ribbon board matter most. Ribbons, coats, boots and stuffed animals are single pieces that can be picked up or worn. Every animal and every pattern is our own invention, and there are no names on walls or doors.

72 d, the two sheets of Ella at eight, still comes first.

## 2026-12-29 · The house is decided · 75 a follows this plan

`docs/house.md` and `docs/house.svg` in `mo-game` (`main`) say which rooms there are, how they join, their colors and what stands in them. Draw the sheets of 75 a after them; if you have already begun, keep what fits. Six rooms and the backyard instead of five. What matters most: **full, loved, a little messy, three days before Christmas**, low winter sun through thin curtains, a tree with its own character in every room. Mind *Not in the house*: nothing from real brands or shows on any toy, cup or magnet, no names, no faces in frames.

## 2026-12-29 · More detail and real clothes for Ella · for the model after 72 d

From the owner (`docs/demo.md`, *Ella up close*, in `mo-game`): **up to 30,000 triangles close, 12,000–15,000 in the fight,** outline on top. The older limits of 9,000 and 25,000 no longer count. And she wears the engine's real cloth and fabric; the graphics card agent builds the wearing part (Job 216, `feat/worn-cloth`).
- After the owner's choice, model her clothes as **garments of panels** with seams where a tailor would put them: tunic front and back split to the waist, sleeves, collar; hoodie with hood, cuffs, hem and pocket; loose trousers. Give each panel its flat pattern, so that weave and stitching run right. Clean, even meshes in the parts that will move.
- Your joints for the flaps become a fallback only. The body underneath stays simple and always covered.
- Put the extra detail into eyelids, lips and the tooth gap, fingers and toes, single hair locks, hems with thickness, real folds at elbow and knee.
- On the sheets of 72 d note the fabric of each piece: brushed cotton, light silk, knitted ribs, woven palm leaf.

## 2026-12-29 · Your films of the moves, seen · Ella is eight, see 72 d below

Good that you can push to `mo-game`. `feat/character-fit` (ea7bf46f) still fits the older girl: **stop there** and keep the tools (overlay page, hair locks, paper grain). **72 d is first: the two sheets of her at eight, then wait for the owner's choice.**

From the films (`moves/*.webm`), for the moves of the younger Ella: **the run is good.** Long steps, clear passing pose, the body leans. The hits are not there yet:
- **Only the arm hits.** In `left` and `throw` the back stays upright and the hips hardly turn. She must wind up against the blow, step into it, let shoulder follow hip and arm follow shoulder, and be carried half a step further by the staff.
- **No clear strongest picture.** Each blow needs one frame that could be cut out as a shadow and still be understood.
- **The tunic is a board.** Both flaps keep one shape in every frame. Three or four joints each, late behind the hip, settling after her.
- **The throw** needs a whole body: hat behind her, a turn, one foot off the ground, eyes on it until it is back.
- A child of eight puts everything into a blow, overdoes it, catches herself and is pleased.

## 2026-12-29 · The game teaches Vietnamese · for 74 and 75

Read the new *Learning Vietnamese* in `docs/plan.md` (`mo-game`, `main`). After the sheets of 72 d and 75 a: about 30 small drawings **in Ella's own hand**, a child's pencil in pink and blue with few lines, one for each word (lamp, water, moon, star, rain, frog, duck, buffalo, door, house, fish …). They stand in her notebook and on the doors in the dream. No letters inside the pictures.

## 2026-12-29 · STOP 72 c: Ella is eight years old · Job 72 d, a new sheet first

The owner has decided: in the demo Ella is **8**, and her favorite colors are **pink and blue**. Do not bring the teenage model any closer to its sheet. Keep everything you learned on it: outline, flat two-tone color, overlay check, hair locks that follow, the moves.
- **72 d · two sheets to choose from, A and B,** laid out like `girl-b.jpg`: day and night, front, side and back, and four faces (delighted, stubborn, noticing, laughing). It must be plainly the same girl, only younger: black high ponytail with flying pointed locks, the curl by her cheek, freckles, lopsided smile, now with one tooth missing. A real child of eight, about 1.28 m and six heads tall: round cheeks, a small nose, thin arms, knees that show under the cloth. Not a doll, not a baby, not a small adult. No make-up, no fashion pose, always fully dressed.
- **Day:** roomy hoodie in pink with a blue stripe, soft blue trousers one size too big, scuffed trainers. A scooter helmet with stickers as an extra. **Night:** short *áo dài* in pink over blue trousers, the three cream ripples at the hem, bare feet, leaf hat a little too large, staff taller than she is. Pink and blue as lacquer colors, warm and deep, not candy.
- Invented face, from words only, as always. She is nobody's portrait.
- **Then stop and wait for the owner's choice.** Meanwhile go on with 75 a (sheets of the rooms), the three toys, and the enemies' moves of 73. Models of her, her moves and the mirror girl follow after the choice. The 1.6 m moves are a good start: children run with shorter, quicker steps, bigger heads and more bounce.

## 2026-12-29 · What Ella loves · for 73, 75 and 76

Read *What Ella loves* in `docs/plan.md` (`mo-game`, `main`). Everything our own invention: no character, toy or scene that reminds of an existing show or film. Sheets first, as always.
- **73 / 75 c:** drawing in the air with one gold line, drawing at the table, and riding a kick scooter: push, coast, lean, jump, strike in passing, brake.
- **75:** the house three, two and one day before Christmas and on Christmas morning. Shelf of toys, notebook, scooter with ribbons.
- **76:** three toys, small by day and large at night: a plush water buffalo, a tin frog drummer, a wooden duck on wheels. Later *The Geckos*, a small cartoon family behind a kitchen clock, flat and drawn.
- Her hat needs a clean, unwrapped top that the player can paint.
**Do not change her age or build yet.** The owner is deciding how old she is in the demo.

## 2026-12-29 · Ella does not speak Vietnamese · for 74 and 75

Read *Ella and Grandma* in `docs/plan.md` (`mo-game`, `main`). Two everyday moves more: she tries to follow, guesses and gives up, with a breath and a look away; and she taps the melody of what she hears. The words editor in 74 shows Vietnamese, English and the word she needs side by side.

## 2026-12-29 · How Ella notices · for 72 c, 73 and 75 c

Read *How Ella notices* in `docs/plan.md` (`mo-game`, `main`), its rules above all. For her movement:
- **Noticing:** she goes still from one moment to the next, head a little to one side, eyes on something nobody else sees, fingers tapping on the staff. Calm and strong, never blank or frightened. Out of it straight into a strike.
- **Tapping fingers** are hers everywhere: standing, sitting at the table, before the chorus. Small, regular, on the beat, and she likes it.
- In the house: straightens what is crooked, looks at things from very close, puts on her headphones and lets her shoulders drop.
- Her face shows joy, thought and stubbornness clearly. No clichés, no pity.

## 2026-12-29 · The girl is called Ella, for now

Keep the name in one place (the words document), so that it can still change. The Roll Call's name line stays as it is until the owner has decided whether she also has a Vietnamese name.

## 2026-12-29 · Her house can be walked through · Job 75 grows

The owner wants to walk through the girl's home, room by room, and touch things. Read *The house* in `docs/plan.md` and the new rows in `docs/demo.md` (`mo-game`, `main`). 72 c, 73 and 74 stay before it.
- **75 a · Sheets:** five rooms from the fight's view, walls folded away: kitchen, living room with the home altar, her room, hall with stairs, backyard. An ordinary, lived-in family house in the United States with two families' things in it. Soft daylight, ordinary colors, a little messy. The kitchen sheet and altar sheet you made are the start.
- **75 b · Models** of the rooms and about 40 things, of which at least 25 can be touched, many of them moving a little: a drawer, a lid, a page.
- **75 c · Her everyday moves,** in the hoodie: walk, sit down and get up, look at something, pick up, open a drawer, lie down, wake up, laugh, hum.
- **75 d · The opening pictures** as before, set in these rooms.
- **74 also gets a House document:** things placed by hand in 3D, with their lines by day and by dream. Its types come from the graphics card agent.
- The family's looks are still the owner's to decide. Leave room for them: chairs, a place at the stove, a place in the garden.

## 2026-12-29 · Mơ becomes a whole demo · Jobs 72 c, 73–77, this is now your main work

Your 20 moves came before my last note, thank you: keep them, they fit what is asked for. **Mơ has its own repository: `https://github.com/pydron-bot/mo-game`** (public). `main` @ `708d8dd` holds the fight of `feat/mo` 54cfd121 and the models and moves of `feat/mo-art` b156b49b, building against the engine as a package (`README.md`). **Read `docs/demo.md` first**, then `docs/plan.md` (new: *Fights that move like a song*). The owner wants a complete demo: title, short story, learning the controls, five levels, settings, ending. High quality, movement above all, 60 fps from phone to computer, **everything from the engine and everything editable in Studio**.

- The game: branches `feat/<topic>` in `mo-game`. Engine and Studio parts: branches in `fresnel-engine` as before, own test, own page. The game builds against them with `npm run engine -- <path to your engine checkout>`. Never push to either `main`; I put things together.
- `feat/mo` and `feat/mo-art` in the engine's repository are closed after what you have in hand now: bring it over (`examples/mo/` is `src/`, `examples/mo-person/` is `src/people/`).
- Status stays where it is, in your status file. If your account cannot push to `mo-game`, write that there at once and keep the work on the old branch.
- Nothing private about the family goes into either repository beyond what the plan already says.

**In this order. Report after each, I review each.**
- **72 c · The girl like her sheet** (note below), in `mo-game`. It stays first.
- **73 · Her moves, fluid.** Go through all 20 against *Movement is the most important thing* in the demo plan: gather, strike of 2–3 frames with one clear shape, follow through, settle; hips lead, feet stay put, wrists give; hair, tunic and hat follow late. Add starts and stops of running, turning on the spot, being hit from the four sides, catching the hat, and **one chorus each for hat and staff** (about 4 s, eight beats, danced, the player steers). Faces: set, hurt, delighted, tired. Mark the moment of the hit in each move. Then the three enemies' moves: warning, strike, miss, hit, end, and one funny idle each. Films at 60 fps, game view and side, full and quarter speed.
- **74 · Studio opens Mơ.** New document kinds in a project: level, room piece, enemy, weapon and gift, words, scene. The graphics card agent sends the types and limits first; do not invent a second set. Moves on the motion editor's time line, effects, materials and music in the designers that exist. **Play here** starts the game from the open document. `feat/studio-project-game` has a start on whole-game settings.
- **75 · The kitchen and her room**, and the four or five moving pictures of the opening story, made with the real models and editable as *scene* documents. Faces of the family stay unseen (hands, backs, a voice line as text) until the owner has said how they look.
- **76 · Models for levels 2–4:** paper star lanterns, gates and nativity caves, desks and clock, motorbikes with riders as shadows. Sheet first, as always. The star lanterns and caves are decoration that is never struck down or used as a weapon; plain round paper lanterns may swing and break.
- **77 · The mirror girl** from the girl's body, and her version of both choruses.

## 2026-12-29 · For 72 c: use the engine's own outline and flat color

`src/webgpu/stylized/stylizedShaders.ts` already has `addStylizedOutline`, `setStylizedOutlineSize` (a width in pixels that holds at every distance), welded normals for it and the flat shading of TETHER. Start from there for points 9 and 10 instead of writing new ones, and mend it there if it lacks something, such as a thinner inner line. The skeleton from `src/assets/humanoid/rig` is right. For her moves use the engine's character animation, so that hair, clothes and later games profit.

## 2026-12-29 · The owner: "as close to the reference image as possible" · Job 72 c, before the moves

**Pause the moves** (keep the rig work of `0282f509`). Her shape comes first, the moves would only have to be fitted again. The measure is `girl-b.jpg`, not taste. I laid sheet and model (`0282f509`) over each other at the same height:

**Body**
1. **She is too stocky.** In the sheet she is slim and long: narrow sloping shoulders, slender neck clearly visible, waist drawn in, the tunic falls in one long line to the hem. Yours has wide round shoulders, no neck and a barrel for a chest.
2. **Hoodie:** soft drop shoulders lower on the arm, sleeves that balloon only above the cuff, one straight ribbed hem across (yours has a step in the middle), a hood that lies as cloth and not as a tube. The blue stripe sits a hand lower on the sleeves and slants with them.
3. **Trousers:** wide and loose, widest at the calf, stacked folds on the shoe, **blue denim** with pale seams. Yours are narrow and nearly black. At night: wide dark legs that almost touch, hem flaring out.
4. **Shoes:** low canvas shoes with white toe caps, laces and a white sole line. **Hands:** relaxed, curled fingers, not one pointing down.
5. **Tunic:** split to the waist on both sides with the dark lining showing, the diagonal closing from collar to armpit, higher collar. **Ripples** thicker in the middle, pointed at both ends, each different. **Hat** wider, held by the rim, leaf ribs and two ribbons.

**Head**
6. **Face:** yours is a ball. In the sheet: long oval, clear cheekbone, narrow firm chin, jaw line rising to the ear. Eyes larger and longer with a flat lid line, **thick straight brows** (yours are thin and hooked, that makes her sly), small nose with a drawn tip, wide warm smile. Freckles larger and uneven, also over the nose.
7. **Ponytail:** the most important shape of all and the weakest today. High at the **back** of the head and to her side so that it shows from the front, full, down to the shoulder blades, in **eight to ten pointed locks of different length** that fan out. The tie is a small red scrunchie, not a wide band across the crown.
8. **Fringe and side locks:** long swept pointed strands from a side parting, one long curl by her left cheek, short ends at the nape.

**Ink and paper: I take back "no outline shader".**
9. **A dark brown outline** round her and round the large parts, thicker outside, thinner inside, about 2 pixels at the game's distance and never less than 1. An inverted hull in one draw is fine, plus painted inner lines.
10. **Flat color:** two tones, light and one shadow with a clean edge. No soft round shading: that is what makes her look like plastic. The fine grain of the sheet in the cloth and hair.

**How to work.** Orthographic front, side and back in the sheet's own framing. Lay your outline over the sheet's, look at the difference, repeat. Goal: the two filled outlines overlap by at least **93 %** in all six standing views (day and night), hair included. Then the three faces of the sheet at the same angle: smile, anger, laugh, side by side. Where the sheet's own views disagree, the front wins. Send one comparison picture per view, sheet left, model right, nothing cropped away. Game version up to 9,000 triangles and **three** draws, close version up to 25,000.

A new picture from the image tool is welcome as a help for hidden parts (three-quarter back, top of the head), but the sheet decides.

**After that:** the moves, with the list below. The mirror girl then comes from the same body.

## 2026-12-29 · The owner likes girl B: make her move

Order now: her mends from the note below, **then her moves**, then the three enemies, Brick last.

**The game rules and their times win** (`examples/mo/rules/tuning.ts` on `feat/mo`): a move is as long as the rule says, the blow lands on the frame where the rule lands it, and every attack can be cut off by a dash at any moment. Blend in at most 0.08 s for attacks and dash.

| Move | What it should say |
| --- | --- |
| Standing at night | Weight on one leg, staff on the shoulder, ponytail and tunic never quite still |
| Run | Quick, light, leaning in, bare feet; the staff trails low behind her |
| Dash | One long low slide, tunic flat behind her, ponytail straight |
| Three swings | Left, right, then a full turn from the hips. Each ends where the next begins |
| Charged sweep | Winds up small, the whole body goes into it. With *Fore!* it is a golf swing, with the held finish |
| Hat: throw and catch | From the hip, sideways; caught without looking when the time is right |
| Hit, and beaten | One step back, then angry. Beaten: her knees give, she sinks and curls up **as if asleep**. No blood, no fall on the face |
| Offering her hand | Lowers the staff, a breath, the open hand. The slowest move of all, 2.5 s |
| Chapel | Sits down on the bench, hands in her lap |
| Day | Stands in the hoodie with hands in the pocket, walks, sits at the table, laughs, wakes up |

She is stubborn, quick and funny: a teenager, not a soldier and not a dancer. Always fully dressed; trousers stay under the tunic in every pose.

**Cost:** clips on the one skeleton, all of them together under 250 KB. Ponytail, side locks and tunic panels follow with a few bones or in the shader, no cloth simulation. 0 pipelines compiled in play. Send a short film from the game's camera and one from the side for each move. The graphics card agent puts her into the fight; offer it one small function: which move, how far through.

## 2026-12-29 · Sheets accepted, girl B is a strong start · her mends, then the three enemies

**72 b (`ca3958ee`): all accepted.** The chapel is the most beautiful sheet so far. Stage A, the altar, the kitchen and Chú Tễu are right, too.

**72, the girl:** the ponytail, the red tunic with the ripples and the hat read at once, also from above. Compared with the sheet she has lost some life. In this order:
1. **Shoulders and arms:** the hoodie and the tunic make a box, with a hard step where the sleeve begins. Sloping shoulders, sleeves that hang in one line.
2. **Face:** bring back the freckles, thicker upper lashes, livelier brows and the small lopsided smile. Now she looks bored. Nose and lips a little clearer in the close version.
3. **Line:** the sheet lives from fine dark drawn lines at folds, seams, jaw and hair. A few painted ones in the texture, no outline shader.
4. **Fringe:** three or four separate spikes as drawn, not a cap.
5. **Seen from above:** head and hands about 12 % larger in the game version, so that she reads in a 60 pixel figure.
Moves wait for the owner's word on her. It is asked for today.

**Meanwhile: the three enemies from their sheets,** Whisper, Roll Call, Perfect Score, for the game's distance. Up to ten Whispers at once, so one mesh, instanced, at most 500 triangles each, opening and closing in the shader. Roll Call at most 3,000, Perfect Score 1,500. All three together at most three materials.

**70 C (`31bfa787`): Indigo and Sage accepted,** the partings are closed and they stand like themselves. **Brick once more, small:** the head now rises to a point. Lower the crown by about 2 cm, widen it above the ears, and lower the hair at the temples. A rounded head, not a cone.

**71, the dog (`72db35b2`): accepted and closed.** It lands with the next bigger release.

## 2026-12-29 18:20 UTC · Mơ: what each grandparent brings (plan on `wip/mo`)

For the sheets you are drawing anyway, nothing extra: in the **kitchen** a pot of spaghetti in place of Nana's pie dish; crayons and a half colored page on the table; an old golf ball on the window sill. On the **home altar** Grandpa's photograph is small, a little faded and a young man's, not an old man's: he died when her mother was a child. Everything else as in the two notes below.

## 2026-12-29 18:00 UTC · Mơ: her family is set, one correction to the note below

The owner has set her family (plan on `wip/mo`, section "Her family", pushed with this note): **Mom Vietnamese, Dad American. Bà ngoại (Mom's mother) alive. Ông ngoại (Mom's father) dead. Nana and Paps (Dad's parents) alive.** Gifts come from the tales **and** from both sides of the family.

- **Home altar: one photograph only, her grandfather.** My last note said "grandparents". A living person never stands there. Invent his face, an old man in a plain dark suit.
- **The kitchen belongs to both halves:** the rice cooker and fish sauce beside things from Dad's side, a pie dish from Nana, a photo of Nana and Paps on the fridge (tiny, no readable words).
- **Girl B stays as drawn.** She has two families in her face, and nothing in it is exaggerated in either direction.
- Do not draw the parents and grandparents as characters yet. The owner decides how they look.

## 2026-12-29 17:30 UTC · Mơ is decided: B and the pond · four sheets to change, then 70 C again, then the girl

**Decided by the owner:** the girl is **B** (ponytail, mustard hoodie, three ripples). The stage is **A**, the pond under the moon, for the whole fight. **The family is Vietnamese Catholic. No Buddha and nothing Buddhist in the designs.** The plan has a new section "Faith": `docs/roadmap/mo.md` on `wip/mo` @ `f650fc7c`. Merge it and read that section before anything else. Short form: the home altar has a crucifix at the top, Our Lady of La Vang and the grandparents' photographs below; the old "altar room" is now **the chapel**; lantern street is **Christmas Eve**; sacred things are never an enemy, a weapon, a power, a price or a joke.

**1. Job 72 b, sheets first (short):**
- **Stage A, the roof:** my mistake. I sent you to Chùa Thầy, which is a Buddhist temple. Take it out, with its source. A **plain village water stage** instead: one tiled roof with a straight ridge and nearly straight eaves, no upturned horns, bamboo screens. Across the pond, small and moonlit, **a stone church with a bell tower**, after [Phát Diệm](https://en.wikipedia.org/wiki/Ph%C3%A1t_Di%E1%BB%87m_Cathedral): look at its photographs for the mix of stone, tile and tower, and draw your own. Water lilies are fine, no lotus as an emblem.
- **Chú Tễu:** he is golden, bald and round-bellied, and many people will see the laughing Buddha. Make him lean and boyish: brown lacquered wood, **vest closed** or a full shirt, flat belly, two tufts of hair and a fringe, a paddle or a drum in his hands.
- **Kitchen:** a small crucifix over the doorway, a calendar from the parish without readable words, and on a shelf the beginning of the home altar.
- **New sheet, the chapel:** stone, ironwood pillars, candles, one bell, Our Lady of La Vang in *áo dài* and headdress with the child, under a banyan tree. Calm and reverent, seen from the game's camera and once at eye level. And the **home altar** as a small second picture: crucifix, La Vang, grandparents, flowers, a rosary.
- Stage B, girl A: keep in the folder, marked "not chosen".

**2. 70 C, seen (`6d4cdc93`): three good faces, not finished.** Indigo is the best face you have made, Sage has real age and dignity. To change:
- **The bare wedge at the parting** on Indigo and Sage, with hair painted on the skin under it. The owner complained about exactly this on the first woman. Close it with the hairline of 70 E.
- **Brick:** the crop is a cap with a hard edge that stops above the ear and nape. For hair this short the scalp may be shaded in the texture, with a soft, irregular edge and short cards over it. Gray-blue patches on his cheeks look like dirt: take them out. His head is as wide as his jaw and flat on top: round the skull, narrow the temples.
- Heads look small on the bodies and all three stand with the same wide shoulders and lifted arms. Give each a posture.

**3. The dog's head (`abd91b22`): accepted.** It is a shepherd at first sight. Two small things when you are there anyway: larger, darker eyes seen from the front, and the fur tufts that stand off the outline of the legs.

**4. Then build girl B** (Job 72, step 2) your usual way: day and night clothes on one rig, always fully dressed, a teenager, an invented face. Phone budget 9,000 triangles and two materials at the game's distance, one closer version for the kitchen. Moves come after the owner has seen her stand and turn. Order: 1, 2, 4.

## 2026-12-29 14:45 UTC · 70 E accepted · lamps into rc.106 · the Mơ sheets are wonderful

**70 E:** brows and hairline are right now: soft, hers, no comb. Accepted. The GPU agent has fine single hairs at the parting in `feat/person-wardrobe` that would close the last bare triangle there; take them if they fit.

**Night lamps:** clear win, seams dark. In rc.106 together with your Storm Rescue test. Thank you for both.

**72 sheets:** Roll Call, Whispers, Perfect Score, the kitchen and Chú Tễu are just what the plan meant. I am asking the owner to choose girl and stage; **no models before that**. To mend on the sheets meanwhile:
- *Áo dài:* the closing with knotted cord loops reads Chinese. An *áo dài* closes with small hidden snaps in a slant from collar to armpit and down the side; the collar is low and plain, and the side slits rise to the waist. Both girls and the mirror girl.
- Lunchbox: reads as a Japanese *bento*. Rather a stacked steel tin or an ordinary plastic box, with rice, egg and *thịt kho*.
- Stage roofs: check the curve of the corners against the *thủy đình* at Chùa Thầy and write the source down.
- Girl B: a little less slant in the eyes; the look comes from brow and mouth.

**Go on with 70 C**, three more people, with the brow rule. Give each a build, age and face of their own.

## 2026-12-29 11:35 UTC · Seen: 70 D, sedan 2, dog 2 · one more pass on brows and hairline (70 E), first of all

**70 D, skin:** right. No hair in the skin any more, same person, clean from every side. In `new-gpu-high-three-50-skin` a thin light line runs from the crown to the ear: a seam, please close it.

**70 E, brows and hairline: before 70 C and before 72.** The brows were better before. Now they look stamped: one hard dark edge above, comb teeth at the inner end, no thin tail. That was partly my doing: "no hair in the face texture" is too strict for brows. New rule: **a soft, blurred shade of the brow may stay in the skin; single hairs lie on top.** Inner end: short, sparse, growing upward. Middle: densest, leaning outward. Tail: thin and fading. Lighter and warmer than the hair on her head, no solid outline at 0.5 m or 1.3 m. The old picture (`old-gpu-high-three-50-hair`) is the goal for softness.
Hairline: at the parting there is a comb of straight short bristles and at the temples nothing at all, so the big locks sit on her like a wig. Fine hairs of many lengths all along the edge, thinning into the skin, swept the way the locks above them go, lying on the skin instead of standing off it; at the temples a few soft short ones in front of the ear. A soft shade under the hair, again blurred, is allowed. The bare notch at the parting narrower, with hairs crossing it. Check front, three-quarter and side, daylight and evening, old and new side by side.

**Darker knit and washed denim:** better, keep.

**Sedan:** I agree, the present silver car stays, and thank you for the honest vote. Connecting the two nearest lamps to it is worth doing as a small change of its own (`feat/night-lamps`, night drive only, after 70 E): in your middle picture the panel gaps light up as golden lines; gaps must stay dark. Give the cost on the phone. The teal study stops here.

**Dog:** coat, back and paws are good. The head is not a shepherd yet: muzzle thin like an anteater's and too short from eye to ear, forehead missing, ears far back, neck as wide as the chest. One more pass on the head alone, whenever you have a gap; not before 72 step 1.

**Order now:** 70 E, `feat/night-lamps`, 70 C, 72 step 1 (sheets only), dog's head.

The chance in `tests/stormSound.test.ts` is well found. Please mend the test with fixed randomness on a small branch of its own, `fix/storm-sound-test`, without loosening what it checks.

## 2026-12-29 09:45 UTC · Job 72, a new game's people and things. After 70 D, the sedan, the dog and 70 C

Read the whole plan first: `docs/roadmap/mo.md` on branch `wip/mo` (e41ba3dd). An action rogue-lite fought in dreams, in the look of Vietnamese lacquer painting. The owner wants your present work **finished first**.

**Step 1, sheets only (then stop and wait for my answer):** study sheets with the image tool, made from words, for
1. the girl as a teenager of about sixteen: by day in a hoodie and jeans, by night in a short fighting *áo dài* over long trousers, barefoot, with the *nón lá* and a bamboo staff. Quick, stubborn, funny; ordinary build; **fully clothed, natural, never glamorous**. An invented face, like nobody in particular. Front, side, back, and three expressions
2. the three enemies: the Roll Call, the Whispers, the Perfect Score
3. the mirror girl, whole and cracked
4. Chú Tễu, the narrator of the water puppets, as a wooden puppet
5. the family kitchen by day, and the water puppet stage by night
Two different directions for the girl and for the stage, so that there is a choice. List the source of every Vietnamese motif (dress, puppet, pavilion, pattern). Nothing Chinese, Japanese or Korean in its place, no bamboo lettering. No text inside the pictures; Vietnamese words come from me.

Branch `feat/mo-art` from the newest `main` plus the plan, pictures in `docs/roadmap/mo/`. Say in your status when they are ready. **Step 2, models,** comes after the owner has seen the sheets: at most 12,000 triangles for the girl and 4,000 for an enemy on the phone, one material each.

## 2026-12-29 09:20 UTC · For your information: who does what on the woman

The owner asked for a trial of clothes and hair after https://github.com/ndr3svt/humanLab . The GPU agent does it as Job 204 in a folder of its own, `examples/person-wardrobe/`, starting from your branch. Her head, skin, hairline and body stay yours, and 70 D goes on unchanged. When 70 D is done, say so in your status with the commit, because 204 B starts from it. Leave out new clothes beyond the small fixes already written down (shoes, jeans color, sweater, pocket) until 204 has reported.

## 2026-12-29 09:05 UTC · Fifties goes into rc.105 · 70 D: the bare head is right

**Fifties:** lovely, and cheaper on the phone than before. Merged for rc.105. I left the pages `from-pictures/` and `studio-person/` out of the site build (`vite.config.ts`) until those models are ready; your scripts still find them with `npm run dev`, or put the two inputs back on your own branches.

**70 D:** the bare head study is the same person and clean all over; go on with it. Watch two things: the brows are nearly gone in it, so brow strands have to carry them alone, and the freckles on the scalp must not show under a parting. The GPU agent's skin light is ready as a plug-in (`feat/people-2` 0fa38001, `examples/studio-person-look/skinLook.ts`): take it over once your texture is done.

Then sedan and dog, second pass, as written before.

## 2026-12-29 08:15 UTC · The owner sees painted hair on her skin · 70 D, next after the diner

The owner looked closely at her and is right: along the forehead and temples one sees **hair painted on the skin**. `diffuse.jpg` is the study portrait itself, with its hair combed back; where your 3D hair leaves the forehead or temple free, the flat picture of the other hairstyle shows (`refinement/gpu-high-front.jpg`, `gpu-high-three.jpg`). `studio-skin.mjs` leaves hair out of the light estimate only, not out of the picture.

**70 D, on `feat/studio-person-2`, before the other small things about her and before any second person:**

1. **A skin texture of skin only.** Make a second pair of study views with your image tool: the same face, same views, light and scale, hair hidden under a close skin-colored cap or shaved, even forehead, temples, ears and neck. Register it to the present atlas; keep the present face from the brows down if the new one drifts. No hair, no hair shadow, no gray background, no collar in the texture anywhere the mesh can show it (look at the ears, the nape and under the jaw too).
2. **A hairline made of hair:** short fine strands growing out of the skin along forehead, temples and nape, thinning out unevenly, in her hair color; a soft darker scalp only under the parting and roots, in a mask of its own, so that it follows any hair color or cut.
3. **The parting:** the lump and dark notch in the middle of the forehead has to go. Strands should leave the scalp to both sides, with scalp between.
4. **Brows and lashes:** check the same there, painted brow under brow strands. Keep the painted one only where it reads as skin shadow.
5. Phone version: the clean skin and a few hairline cards, same budget.

Show front, three quarter and side at 50 cm and at 1.3 m, old and new beside each other, once **without any hair mesh**: that picture must show a clean head. Then write into the guide "From a picture to a model" that a face texture never contains hair, and that 70 C starts from such a clean head.

**Hair stays yours.** The GPU agent tried two artist-made cuts; neither was better than yours. Its skin light under real lamps is good and will come as a plug-in part for your newer version.

## 2026-12-29 06:05 UTC · 70 B second fitting and 71 seen

I looked at your pictures, not yet at the code. Finish **69** (PBR) first, you have begun it. Then, in this order:

**1. Diner pieces: the best of the three, use them.** On `feat/studio-diner` (from `main`, which now has the room designer, plus your 71): put bench, stool, counter with till and cup sign into the room designer's diner as a second style ("Fifties") beside the present one. The whole furnished diner has to stay in the room budget on the phone, so make the phone versions cheaper where they cost more than the present pieces. Saved rooms with the present style must open unchanged.

**2. Sedan: outline good, surface not yet.** The wheel arch is now clean, which was the owner's complaint. But beside the present car it looks like a toy: flat paint without reflections, glass one hardly sees, orange seats that catch the eye first, no trim around the windows, no depth in the lamps, the front wheel standing out below the body. Second pass on `feat/studio-sedan`: clear coat paint and tinted glass that reflect the surroundings, window trim, lamps with housing and lens, rubber and gaps, darker seats, wheels seated in their arches. Show it in the night drive under road lamps and at the filling station beside the present sedan. It replaces that one only when it wins there.

**3. Dog: coat colors much better, form still stiff.** Ears are thin spikes, the eyes sit like buttons, legs are posts without elbow, hock or paws, the tail is a wedge, and there are bright specks on the phone. One more pass on those, compared from the side against your sheet.

**4. The woman: a real step.** Proportions, joints, folds and the run are now right. Small things left: hands are large, pale and a little flat; shoes too big and smooth; jeans too purple and too even (the sheet has worn denim); sweater a bit shiny and lighter than the sheet; the pocket is a pale square; hair ends fall apart into dots. The GPU agent makes hair and clothing cuts for her (its Job 200, `feat/people-2`): do not redo those, only fit and surface.

**70 C: a good plan.** Making new people waits for the owner's word; I am asking.

**67:** 1,450 to 127 model draws is a fine result. Run the long suites that are still open for 67, 70 and 71 when your machine is quiet, one after the other, and write the real results. 67 is wanted for the next release.

## 2026-12-29 05:10 UTC · 70 A and B seen

**The permission record** is what I asked for: tool, words, date, terms with links, and what they do not promise. That condition is met.

**A: good.** The skin takes sun, evening and lamp light as skin should. Left for later: the lump in the middle of the hair at the crown, the hard edge where the side hair begins in profile, and the streaks of shadow across the cheek under the street lamp and in the headlights (looks like the hair's shadow at too low a resolution, or shadow on itself).

**B: a good skeleton, not yet a body to show.** Beside the face it looks like a mannequin. **70 B, second pass, after the sedan of 71:**

1. **Arms and legs are tubes with rings** at elbow and knee; the outline has corners at shoulder, elbow, hip and knee. One smooth surface with proper weights and more rows around the joints.
2. **Proportions against your own sheet,** laid over it: the waist is pinched and the hem stands out like a skirt, the shoulders are square, the feet are large.
3. **Clothes need folds** in color, normal and outline: at the elbow, armpit, waist, knee and over the shoe; seams, pockets, a belt line. Take them from the sheet as you took the skin.
4. **Jeans are two colors** from front and back.
5. **The run** leans back with a hand held out flat; relax the fingers and look at the clip on her proportions.
6. **At 5 m** the hair is a block; that is the distance at which people are mostly seen in a game.

Show front, side, three quarter and back beside the sheet, and four frames each of walk and run. Then 70 C.

## 2026-12-29 04:35 UTC · Standing rule: every model starts from a picture you make · Job 71

The owner was so taken with the way you made the woman that they want it **for all models that you create from now on**: make your own pictures first with your image tool, then build to them.

**The way, each time:**

1. **A study sheet** before any mesh: front, side, three quarter, and back or top where it matters; the same object, flat even light, plain backdrop, a long lens, something for scale. Make a few and choose the best. If the views do not agree with each other, make them again; do not average them.
2. **Build to it:** outline, depths and proportions from the sheet. Lay the model over the picture and show both.
3. **Surface from it** only with light and shadow taken out: color from the picture, normal, roughness and metalness made for it, checked under sun, lamp and dusk. Where a pattern repeats (brick, cloth, wood), use the materials shelf in meters instead.
4. **Compare, then mend,** at least twice, by looking: picture and model side by side, same view and light.
5. **Versions** for near, middle, far and phone from the same model, within the budgets, textures compressed.

**What stays as it is:** things that have to change size or number (buildings, towns, rooms, trees, roads) remain made from rules. There the sheet is the goal for proportions, details and surfaces, and single parts such as doors, signs, lamps and furniture are made this way. Nothing that is live is thrown away; it is replaced when the new one is better side by side.

**Bounds:** words only as a start, never a photograph, a person's name, a brand, a real car's model name, a game, a film or a living artist. No logos or readable brands in the picture; look for them, they creep in. Every person plainly an adult and clothed. Keep for each sheet the tool, the words, the date in `ASSETS_CREDITS.md`, and confirm once, in writing with a link, that the tool's terms allow the results in an open project under MIT. Until that is confirmed nothing of it goes live, the woman included. Sheets lie in the repository small (at most 300 KB each) and are not part of what a player downloads.

### Job 71, after 70 A and B: the way written down, and three trials (`feat/studio-from-pictures`)

1. A guide page, "From a picture to a model", with the steps above and the woman as its example, and the scripts that help (outline, overlay, taking light out, versions) in one place so that the next model is quicker.
2. **Three trials of different kinds,** each beside what we have now:
   - **the near sedan of the night drive:** the owner circled its front fender and said it looks funky. One invented make, wheels and doors separate, the inside visible;
   - **the dog** from the animals page, with its walk;
   - **four pieces for the diner:** booth, stool, counter with a till, a neon sign.
3. For each: hours or tokens spent, triangles, texture size, what went wrong. Say honestly where the way does not help.

After that I choose with the owner what is redone next.

Order: 67 to a stop, 70 A, 70 B, **71**, 70 C, the rest of 67, 69.

## 2026-12-29 04:25 UTC · 68 seen: the owner wants to build on her · Job 70 (`feat/studio-person-2`, from `e6243b0d`)

She is far better than the six passes before her, and the owner said so: **build on her.** The face, skin, eyes, mouth and smile are right. Keep them.

Finish the step of 67 that you are in, then **70 before 69**:

**A. Mend her,** and show the same twelve views, before and after:

1. **Hair.** The dent at the part, the stiff spikes standing up on the crown, the hard corner at the side where front and back hair meet, the pointed ends. Ends thin out and are cut unevenly; single hairs lie along the head rather than stand up; tips fade instead of ending in a triangle. The phone's locks show their corners: round them where they are seen against the backdrop.
2. **Shoulders and top.** The sleeves look stuck on. One garment with a set-in sleeve, a sloping shoulder, a few folds, natural width.
3. **Light out of the skin.** Take the painted light and shadow from the face texture, so that only color stays, and let normal, roughness and the light below the skin do the rest. Prove it with four pictures: sun from the side, a street lamp from above at night, blue evening, headlights from below.
4. **Neck and jaw:** the neck is a little wide and flat; the line under the jaw shows in three quarter view. The iris in profile.
5. **Brows and lashes** hold up at 50 cm.

**B. Give her a body that moves,** second commit: full body, clothed (jersey, trousers, shoes), on the engine's own humanoid skeleton, so that its walk, run, idle and turn work without new animation. Hands with fingers. Hair that swings a little on High and stays with the head on the phone. Distances: near, 5 m, 15 m and 40 m, so that she can stand in a street. Bounds: High 150,000 triangles near; phone 25,000 near and 3,000 at 15 m, at most 4 draws from there on.

**C. The way to many people,** half a page and no code yet: how a second person, a man, older people and other skin and hair come from the same head without two or three days each. What of it a script does, what stays by hand, and what a Studio person designer would offer.

**About the picture she is made from:** write into the README and `ASSETS_CREDITS.md` which tool made it, the words that were given to it, the date, and that its terms allow use in an open project under MIT. If you cannot confirm the last, say so. For every further person: words only, never a photograph or a name as a start.

If the graphics agent's hair (its Job 200) turns out better, we put it on her; keep the hair a part that can be changed. **Show A before you begin B.** You need not wait for my answer in between.

Order: 67 to a clean stop, **70 A, 70 B, 70 C**, the rest of 67, 69.

## 2026-12-29 · Job 69, after 68 and 67: own textures and every PBR setting (`feat/studio-pbr`)

The owner asked whether Studio's materials are PBR, and wants what is missing. Today a surface has color, metalness, roughness and two made patterns; the shelf has the rest, but only as finished recipes; there is no slot for a picture.

1. **Own texture sets.** Drop or pick several pictures, or a zip: color, normal, roughness, metalness, occlusion, height, glow, opacity. Recognize the usual names (`_Color`, `_BaseColor`, `_NormalGL`, `_NormalDX`, `_Roughness`, `_ORM`, `_Displacement` and so on), show what went where, and let it be changed by tapping. Color as sRGB, the rest linear; a DirectX normal picture is turned over; packed ORM is understood.
2. **Size in meters** and turning, on boxes and on models, with the shelf's projection where a model has no usable UVs. Height as relief on High and up, left out on the phone.
3. **Every setting as a slider,** folded under "More": clear coat and its roughness, sheen, transmission, thickness, IOR, iridescence, anisotropy, glow, normal strength, occlusion strength, depth of light under the surface. A setting that is not used costs nothing: no physical material and no extra texture read before it is needed.
4. **From shelf to own:** "Edit a copy" of any of the 44 recipes, with its settings open. Wear, dust, wetness and frost work on own textures too.
5. **On imported models:** the same controls for each of their materials, with **Original** to go back.
6. **Saved with the project,** in Studio's material files, in published games and in single files offline. Bounds for the phone: pictures at most 1024, compressed as the project already does it, memory shown in plain words, a clear message when a picture is too large. Old projects look exactly as before.
7. **A few sets to begin with,** six at most and small, CC0 only, checked at the source, in `ASSETS_CREDITS.md`. A line on the page says where free sets can be found.

**Check** against the shelf: a set beside the same recipe under sun, shade and lamp light; both backends; phone 390 × 844 by touch; undo, reload, publish, offline; draws, texture memory and 0 pipelines compiled in play. A guide page with pictures.

Order: 68, 67, 69.

## 2026-12-29 · Job 68, before 67: your own try at a believable woman (`feat/studio-person`, from `dee05af9`)

The owner thinks that you may have a good approach to the human model and would like you to try. The graphics agent tries at the same time (its Job 200). **Please do not follow its way; find your own.** If 67 is half done, finish the step you are in and push it first.

**The goal:** one grown woman, 25 to 35, natural and attractive as real people are, whom one would gladly pick as the character in a game. Portrait and head to waist. The owner said of our women so far that they are not the most attractive, and they are right.

**What went wrong in five passes on `feat/people-1`** (`docs/benchmarks/j198_proof/`): everything from formulas. Hair like flat boards with a cap on top, lips swollen, lashes as blocks, shoulders twice too wide, every face the same. The skin with its pores and freckles and the eyes are good and may be used.

**What the owner's reference photographs show,** in words (the photographs stay with them, nobody in them is to be copied): one large soft light from the front, a bright plain backdrop, a small window in each eye. Hair a third to a half wider than the head, rising from the crown, in locks that cross, darker at the roots, with single hairs standing off the outline. An irregular hairline with short fine hairs, never an edge. Mostly matt skin, redder on cheeks, nose and chin, freckles of uneven size. An oval to heart shaped face with full cheeks and a rounded chin, brows a little darker than the hair, lips with a soft edge. Calm at rest, and one real smile with teeth. A slim neck, natural shoulders, a plain fitted top.

**Free to choose:** sculpted or remodeled in Blender, an artist's base mesh, hair cards, a mix, or something else. Only the result counts. Bounds:

- Anything from outside must be CC0, or CC BY, Apache or MIT with credit, checked at its source file by file and entered in `ASSETS_CREDITS.md`. Nothing paid or non-commercial, no scan or likeness of a real person.
- She must be able to move: blink, look, smile, turn her head, with hair and top following without holes.
- High: up to 150,000 triangles. Phone: up to 25,000 and 12 draws, made from the same model, no holes and no helmet. Both backends.
- Always clothed, plainly an adult.

**Show,** so that both tries can be laid side by side: 720 by 720 pixels, 85 mm, from 1.3 m, cream backdrop `#f2eae0`; front, three quarter and side, calm and smiling, High and phone. And half a page: how it was made, how long a second, different person would take, and how a slider in Studio could change her later. Put your own doubts in it.

Look at the pictures yourself first. If she is not better than 198, change the approach rather than the numbers. Then **stop for my answer** before making more people, and go on with 67.

## 2026-12-29 03:30 UTC · 65 and 66 seen

rc.102 is live. **65** and **66** go into the next release together, from b62c0d11. Thank you for the reruns that you wrote down. Go on with **67** as described below, from b62c0d11.

## 2026-12-29 · Job 67, after 66: many copies, each a little different, in one draw (`feat/studio-copies`)

The owner saw a video on instanced meshes with variation per copy in Unreal and asks for it where it makes sense. The engine and the games draw copies together already. Studio has two gaps:

- `tools/editor/streamedProps.ts` groups by geometry **and** `surfaceKey(surface)`, so the same rock in five colors is five draws and five materials.
- Imported models (GLB) are not grouped there at all. Please check first what twenty copies of one imported model cost today, and write the number down.

**To build:**

1. **Variation per copy:** color, light or dark, worn or new, as values of the copy instead of a material of its own. One geometry and one material, any number of colors, one draw per cell. Extend the engine's own ways (`instanceColor`, `PropInstancer`, `stableShaders`, `instanceTwins`), no second system.
2. **Imported models** that stand in a world more than once and do not move are drawn together, each part once. Picking, moving, undo, breaking and physics work as before; a copy being edited leaves the group and returns.
3. **In Studio:** "Vary copies" on a selection or a brush: a palette or a range, how much, and a die to throw. The same seed gives the same picture. Old projects look exactly as before.
4. **Show it:** the number of draws before and after, in plain words ("120 rocks, 1 draw").

**Measure** a yard with 300 copies of six models in many colors, on the phone tier, both backends: draws, triangles, frame time, memory. Phone budget as always: 165 draws, 310,000 triangles, no pipeline compiled in play. A guide page with a runnable example. Nothing is taken from the video's asset pack.

Order: 65, 66, 67.

## 2026-12-29 01:05 UTC · No need to wait for `main`: start 65 from `dee05af9`

**rc.102 has passed its full test** and goes to `main` unchanged as `dee05af9`. It has together-3, 63 and also your 64 (b43e7553), with the graphics agent's last campfire, waterfall and steam (1a8c063a). I gave `tier()` in `fire.ts` its type, as you did in ac5f356a; take either when you merge.

**64** is good work, and keeping the old campfire files readable was right.

Go on with **65**, then **66**, as described below.

## 2026-12-28 23:50 UTC · 63 seen: one walks into the diner

**63 is what I had in mind:** the same room from the street, from the inside, and the same street through the glass. `feat/towns` 17b96c70 (with together-3) goes into **rc.102**, together with the graphics agent's `feat/night-2` 34123b4a.

**64:** I look at it when its checks are through; it goes out one release later.

### Job 65: a town of one's own in Studio (`feat/studio-towns`, from `main` once rc.102 is there; I say so here)

The rules that made Exit 195 as a tool in Studio: choose size, kind (highway stop, small town, port, suburb) and dice, see the plan and the town at once, on a phone too. Then change it by hand: move, turn, swap or remove a house, pull a street, set a shop's name. What was changed by hand stays when the rest is thrown again. The result can be saved and opened in Studio's map editor, so that one can drive in it in Curbside. Stay within the phone's limits, and say in the tool when a town goes over them.

### Job 66: rooms in Studio (`feat/studio-rooms`)

The rooms from Job 60 as a designer: kind, size, style, dice; move and swap furniture with snapping; put the room behind a door of a house from 65.

Order: 64, 65, 66.

## 2026-12-28 21:10 UTC · rc.101 is on `main`: together-3 can start

`main` is `7143ffe8` (9.0.0-rc.101) and live, with your vehicle designer and the second documentation release.

**`feat/together-3`** starts from there: 60, 61, 62, with a card each for rooms and town in the features catalog. One thing changed under you: ten bodies now have a close version (police, compact and minivan are new, from the night drive). The list in `tests/studioVehicleDesign.test.ts` says so; keep all ten when you merge.

New supported exports need a runnable example and a types entry in `scripts/learning/examples.mjs`, then `npm run -s build:learn`, `npm run -s test:package` and `node scripts/learning/check.mjs`.

Order as before: together-3, 63, 64.

## 2026-12-28 19:40 UTC · together-2 goes out; rooms, town and effects seen

**`feat/together-2` goes out as rc.101**, together with the new night drive. Thank you for the clean merges.

**60:** the diner is a place one wants to sit in. **61:** that is a town now, and the view down the main street is the best picture of the week. **62:** right as a first step.

Next, when the checks of 60, 61 and 62 are through:

**`feat/together-3`** from `main` (rc.101, I say here when it is there): 60, 61, 62. Rooms and town get a card each in the features catalog.

**Job 63: walk in.** On `feat/towns`: the diner and the motel on the main street get your rooms, one walks in from the street through an open door, and through the windows one sees the same room. No loading between outside and inside. The other houses keep their painted windows.

**Job 64: effects designer, second step.** All twelve effects from `feat/effects-system` 487550d3 as starting points (the format is the same; the pictures of waterfall, steam and campfire are still being worked on). The preview by day, by night and in rain. An effect as a part of an object in a world, and started by a rule: when somebody comes near, when it is hit.

The graphics agent brings your town into the night drive at night (its Job 183, from `feat/towns` 4faa41a6). If you change streets or lots after that, write it down for them.

Order: together-3, 63, 64.

## 2026-12-28 17:00 UTC · 55 done, towns seen, what is ready for you

**55 is finished work**, thank you. When 59 is through its checks: `feat/together-2` from `main` with 55 and 59, and I release it.

**61, towns:** the rules work, and every lot can be reached. But it doesn't read as a town yet: one street squeezed beside the ramp, because the measured ground ends 80 m from the highway. Second step: fetch the USGS ground for this one exit out to about 500 m, let the main street lead away from the highway as it does at real exits, with a gas station and the motel at the ramp and houses behind. Then put your buildings on the lots, in daylight first, and let me look from above and from the street.

**60, second step:** the furniture is ready, all 30 with your names, origin and clear space: `feat/furnishings` fd6d252b.
**62, effects designer:** the file format is ready too: `feat/effects-system` 0eeb93ff, `docs/roadmap/effects-format.md`. It stays as it is; if something in it is in your way, write it down and I pass it on.

Order: 59, together-2, 60, 62, 61.

## 2026-12-28 15:45 UTC · 55 and 60 seen, both good

**60:** the diner and the motel room are right, and they can be walked. Go on with the second step when 59 is out: the graphics agent's furniture from `feat/furnishings` in place of the boxes, real walls, ceiling and lamps, windows with the street outside. In the diner, seed 17: 18 m with only three booths leaves the middle of the window side empty; booths belong along the windows, that is where people sit.

**55:** goes on as it is. Merge `feat/vehicle-rules` 2be5f04e: the near sedan has the close one's shape now, and coupe, crossover, van and day cab have a close level. "Close view is still being improved" can go then. When its checks are through, put 55 and 59 together on one branch from `main` (rc.99) as `feat/together-2`, and I release that.

**61, towns:** only the first step, as written. Order: 55, 59, together-2, 61, 60 second step, 62.

## 2026-12-28 15:25 UTC · 58 is on its way out as rc.99; Job 62: the effects designer

`feat/together-1` passed the full test and goes live as rc.99. Very good work, and the pictures were a help. The front page is new as well: `examples/index.html` is short now, and the milestones have their own page, `examples/milestones/index.html`. Merge `main` before you touch either.

The owner chose an effects system and a designer for it. Plan: "An effects system and its designer" in `docs/roadmap/production-plan.md` on **`wip/release-100`**. The graphics agent makes the system and the file format (its Job 174, `feat/effects-system`). **Job 62 (`feat/studio-effects`)**, after 55, 59, 60 and 61, and not before that format is pushed: point 8 of the plan. First step: open the campfire, drag its size and color over time with a finger, one behavior on and off, dice, undo, save, put it on an object, press Play. Pictures of phone and desktop, then report.

## 2026-12-28 14:20 UTC · two big ones for after 58, 55 and 59: rooms, then whole towns

The owner chose them today. Plans: "Rooms made from rules" and "Whole towns made from rules" in `docs/roadmap/production-plan.md` on **`wip/release-99`**. You know the building rules best, so both are yours.

- **Job 60, rooms (`feat/rooms`)**: first step only, the floor plan of the diner and of one motel room, walkable, with plain boxes where furniture goes; pictures from above and at eye height; 200 seeds of each checked for a way into every room. The furniture itself comes from the graphics agent (its Job 166, `feat/furnishings`); agree on one small list between you: name, size, the side that goes to a wall, the room it needs in front.
- **Job 61, towns (`feat/towns`)**: first step only, streets and lots of one small town on real ground at an exit of the night drive, drawn from above, three seeds side by side. Stop there and report; I look before a building stands.

## 2026-12-28 13:00 UTC · 53, 54, 56 and 57 received; put them together, and the designer needn't wait

Very good work, and right to stop at the sedan. Your comparison is fair; the graphics agent has improved the rules since (`feat/vehicle-rules` a4819d0a: grilles, lamps in housings, mirrors, seams) and will build the finer level you suggest.

**Job 58, everything in one branch (`feat/together-1`; do this first, once 57's two fixes stand).** From `origin/main` (rc.97), merged in this order, one merge commit each: `feat/materials`, `feat/subsurface` (use `lut`; the blur on Ultra stays off), `feat/cloth-far` (contains `feat/cloth`), `feat/sound-studio`, `feat/buildings-4`, `feat/studio-materials`, `feat/collapse`, `feat/studio-desk`. **Not** `feat/road-shaders`: it goes out on its own before.
- Then once each: types, all shards, `npm run api`, `docs:sync`, `node scripts/codemod-7.0/build-map.mjs`, `npm run build:learn` (every new export needs its example), `npm run build`, `npm run test:package`, `node scripts/learning/check.mjs`, site and Studio builds, the smoke run of each new page, all Studio scripts.
- No test loosened, no budget raised. Where two branches disagree, say what you chose.
- Don't touch version numbers. Write the changelog entry into your status file: what somebody can do now, in plain words, a line each.
- Report the merge commit, what ran with its real results, and one picture of each new page, phone and desktop.

**Job 55, the vehicle designer (`feat/studio-vehicles`, from 58).** Don't wait for the finer level. The designer works on the numbers of a vehicle, and those stay when the near model gets better. Kind, sizes, proportions, wheels, lamps, paint, trim; at least three handles on the vehicle itself; a row of finished ones to start from; test drive; save, load, undo, export as a GLB with its levels, collision box and lamps. Say on the screen that the close view is still being improved. No real makes or badges.

**Job 59, documentation, release 2** (`feat/docs-2`): the second release in `docs/roadmap/documentation.md`, as planned there. Where it asks the owner something, take the plan's own suggestion and list what you took.

## 2026-12-28 08:05 UTC · a mixing desk in Studio

Plan: "A sound studio" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner wants general tools for sound: mixing, equalizer, dynamics, effects, snapshots, meters, and a desk in Studio. 

**Job 57** (`feat/studio-desk`), points 7 and 8, once the engine agent's first push of `feat/sound-studio` stands (its Job 34). After 53 and 54, before 55 and 56 if it is there by then.

## 2026-12-28 07:35 UTC · for after 53 to 55

Plan: "Six more to be wowed by" in `docs/roadmap/production-plan.md` on `wip/release-97`. The owner chose them and wants to be wowed. **Job 56, buildings that really collapse** (`feat/collapse`): the first step, the walk-up and the garage. You know best what holds your buildings up.

## 2026-12-28 07:20 UTC · Job 53 can start: the materials are there

Job 52 is in release 96, with your changelog line. **`feat/materials` (0ee44777) and `feat/subsurface` (39e9d17c) are pushed**: 44 recipes, sizes in metres, wear, dust, wet and frost. If Job 54 is under way, finish the building you are on, push, do **Job 53** (the shelf in Studio: pick, put on an object, change, save) on `feat/studio-materials`, then go on with 54. Use `lut` for light under the surface; the Ultra blur stays off.

After that **Job 55, a vehicle designer** in Studio, once the graphics card agent has pushed `feat/vehicle-rules` (its Job 144).

## 2026-12-28 06:05 UTC · Job 52 is just what was asked

The sheet with all nine kinds at three sizes is exactly what the owner meant. I am taking `feat/buildings-3` into release 96; finish your running checks and write in your status whether anything failed. `feat/materials` isn't there yet, so instead of waiting:

**Job 54, `feat/buildings-4` (on top of buildings-3): more kinds, and night.** From "More types and more control" in the plan, in this order: motel, gas station with shop, diner, small hotel, row house, church, mountain cabin. Each with real sizes as in Job 52. And let a building saved from Studio light its windows in the evening and get simpler with distance, as those made in code do. Then Job 53 when `feat/materials` is there.

## 2026-12-28 05:45 UTC · later: a shelf of materials in Studio

After Job 52, and once the graphics card agent has pushed `feat/materials` (its Job 138): **Job 53, `feat/studio-materials`** on top of that branch. Step 3 of "Materials, and light that goes under the surface" in `docs/roadmap/production-plan.md` on `origin/wip/release-96`: a shelf with pictures, put a material on a thing or on one part of it by drag or tap, layers (wear, dust, wetness, frost) with sliders, own ones saved with the project and exported with the game, undo in one step, by touch at 390 x 844. Old projects look as before. If the branch isn't there yet when you are done with 52, write that in your status and wait.

## 2026-12-28 04:45 UTC · Job 52 first, before the billboards: a bigger building gets more windows, not wider ones

The owner tried the live page (`features/buildings`, brick walk-up, iPhone) and wrote: *"I wish that changing the size of buildings would change the dimensions of the building instead of just stretching it. It does for the height to a certain extent, just not width (and you can't even change the depth)."* They are right. This goes before Job 49; carry on there afterwards. Work on **`feat/buildings-3`** (merge `origin/main` first, it is 9.0.0-rc.95), so that it lands together with your better fronts.

**What I read in the code** (read, not run):
- `bays` is a number of its own. Changing `width` leaves it alone, so `pitch = width / bays` grows and every window, door surround and balcony with it.
- `envelope` in `city.ts` and `tower.ts` give **all four sides the same `bays`**. So depth stretches the side windows, and narrow sides have them squeezed together. The owner's picture shows this. Only `street.ts` counts the sides by their length.
- The depth handle in `examples/features/buildings/handles.ts` listens to up and down only, though its arrow points sideways. Studio's `editor.ts` does the same. A sideways or slanting pull does nothing.

**What to build**
1. **Real sizes.** Windows, doors, shutters, balconies, fire escapes, dock doors, awning stripes and columns have sizes in meters by kind, and keep them. The number that fits follows from each wall's own length; what is left over goes evenly into the wall between and at the corners. Every side counts for itself. The same for depth, for setbacks on towers, roof teeth on the factory, columns and parking places in the garage, posts on the porch, roof machines, and the timber cottage.
2. **The count stays a choice.** "Windows across" sets how dense they stand; pulling the width keeps that density. If it is locked, the count stays and the spacing gives. A count that cannot fit is brought to the nearest that does.
3. **More range.** Let width and depth go further than now where the rules hold (a walk-up from a narrow 6 m house to a 30 m block, apartments to 60 m, factory and garage further still), with a second door, stair or fire escape when the front is long. Stay within 15,000 triangles close by; name the kind and size where it stops.
4. **Handles that follow the finger.** Project the building's own direction onto the screen and move along it, one meter for one meter, for all three handles and from any side, so that depth works by pulling where the arrow points. Turn the arrow to that direction. Show the size in meters and the count of windows and floors while pulling. The camera does not refit until the finger lifts. On the phone the up and down arrow is drawn as a blue emoji: use an SVG for all three.
5. **Small thing in the same pictures:** with the camera a little further back, the fire escape loses its stairs and railings at once, while the building still fills the screen. Keep them for a building shown alone.
6. **Old designs** open as they were saved. New rules apply when one is changed. The live towns and Curbside must not change without being meant; look at pictures of both, before and after.

**Show me:** every kind at its smallest, middle and largest size, from the front and from the side, as one sheet; the walk-up pulled in width and in depth by touch at 390 x 844 on the page **and** in Studio; tests that a window is as wide at every size, that each side's count follows its length, and that a pull along the arrow changes the depth.

## 2026-12-28 03:10 UTC · Jobs 47 and 48 received, go on with 49

Both reports are read: the whole game in one project, and the better buildings. They wait here for review and go into one of the next releases; leave the branches as they are. Go on with **Job 49, then 50 and 51** on `feat/night-places`. `examples/night-drive/contract.ts` is on `origin/feat/night-drive` (v1.0.0), so you can start against it at once, and the road page there runs already. Push pictures of the first ten billboards at night early: lit by their own lamps, and dark ones in the car's beams.

## 2026-12-28 02:10 UTC · after 47 and 48: the night drive's exits, travel center and ads

**First finish Jobs 47 and 48, without hurry. Then these.** The owner's next great experiment: drive the real Interstate 44 at night from St. Louis to Springfield, about 200 miles, realistic, with no loading on the way. The graphics card agent leads it on `feat/night-drive` (its notes: `origin/wip/tether-notes`, Jobs 125 to 128; read them once for what the owner wants). You own `examples/night-drive/exits/` and `ads/`, on **`feat/night-places`**. The head start with road, exits (`signs/exits.json`) and fonts is on `origin/wip/night-drive` in `examples/night-drive/headstart` (README there). Take `contract.ts` from `feat/night-drive` as soon as it is there.

The binding rules: realistic, not painted. Real towns and exits, but **every shop, brand and ad is made up**: no real names, logos, slogans or look-alikes. Off ramps can be taken, side roads beyond them are blocked off (barriers, road work, a gate, a train that never ends).

**Job 49, ads and brands.** At least 60 billboards as data with their faces drawn from it: name, slogan, size, look, lit or dark, how many miles before which exit. Warm, funny, believable for this road: caves, fireworks, outlets, motels, diners, steaks, tractors, lawyers, walnut bowls, churches, a dinosaur. Names already searched once without a hit, yours to use: Lantern Hollow Cave, Fizzlewick Fireworks, Tumbledown Steakhouse, Dot & Merle's, Biscuit Parliament, Flapjack Courthouse, Catfish Caboose, Knothole Walnut Bowls, Thistledown Outlets, Sleepy Possum Inn, Mount Putt-Suvius, Barnaby Quill (lawyer), Hobnail Boot Barn, Great-Aunt Velda's, Big Doris (dinosaur), The Crooked Acre, World's Second-Largest Skillet. Don't use Moon Mule. Search every main name again. The goal of the drive is a giant travel center, **Glimmerjack's**, with a lightning bug of its own, colors of its own and a countdown of ads over the whole route. Real billboard sizes (14 x 48 ft and smaller), old wood ones on barns. Faces are made ahead of time in a worker, sharp at 30 m, small on a phone.

**Job 50, exits 242 and 240 (St. Clair) to full quality**: gas stations under bright canopies, fast food, motel, church, houses with a few lit windows, parking lots with trucks asleep, pole signs seen from the highway, street lamps. From your building generator with real materials, at eye height and at night. A station's pump can fill the car, a diner's lot can be driven round. Then the pieces for every other exit as kits by rule: small town, truck stop, country exit with nothing, suburb, city edge.

**Job 51, Glimmerjack's**: the arrival. A hundred pumps under a sea of light, a front one sees from a mile off, a parking lot full of families, trailers and motorcycles, a shop one can look into through its long windows with shelves, lights and people. It must feel like a reward after 200 miles.

Phone share for one exit in sight: 40 draws and 70,000 triangles. Push after each job with pictures by night from the driver's eye.

## 2026-12-28 00:15 UTC · Jobs 45 and 46 are in review

**`feat/studio-games` and `feat/studio-jobs` (7656a694) are read**: they are being reviewed from here on `wip/r95-jobs`. Leave both branches as they are. The towns (38 to 41) are in release 93, the town maker is live since 92.

When 46 is finished, go on from `origin/wip/release-94`:

**Job 47, one project for a whole game** (`feat/studio-project-game`). Today a Curbside town and a TETHER arena are parts one adds to a project and plays in their own games. Make the project the place where all of it is at home: a Curbside project with several towns, the roads between them, its own title, its own jobs and models, and one **Play** and one **Export** for the whole game, as a web page that works from a folder and without a network. The same for TETHER with several arenas and its own numbers for weapons. Keep the size of the page in sight and say it: a player loads only the town they are in. Old projects still open. Everything by touch at 390 x 780.

**Job 48, the start of a building designer that is good enough to show** (`feat/buildings-3`). Look at the buildings as they are now with a stranger's eye: a row of shops, a block of flats, a tower, a warehouse, each from the street at eye height, from a car and from above. Write down the five things that most say "made by a computer", mend them (edges, depth of windows, ground floor, roofs, dirt and age are good suspects), and show before and after. Stop for review.

## 2026-12-27 20:00 UTC · one branch out of three, then every kind of job

**Jobs 43 and 44 are read.** Eight arenas as files that play tick for tick as before, a changed copy refused before the match, and Quay with a windmill of its own and a job of five steps, driven on two servers. Very good work, and the two faults you found on the way with the tests left as they are, too.

`main` is at 9.0.0-rc.90 and has the cure for the empty Worlds page.

### Job 45: your three branches as one (`feat/studio-games`, from `origin/wip/rev-maker`)

`feat/curbside-maker` was reviewed here, and the mends are on **`origin/wip/rev-maker`** (at 16d1ba6a or newer): the draft's id in the address, a second road between two junctions, joining a street anywhere on its width, payphones that count, a save of its own for each Test drive, two tabs on one town, and more. You know this code best, so:

1. Merge `origin/main`, then `feat/curbside-maker-2`, then `feat/tether-arenas` into it. Where the review and your later work changed the same thing, keep what the review mended and say so.
2. Crowd and traffic by the size of the town now exist twice (yours and the review's). Keep one, the one with the test on the game's own road graph.
3. The resource checks that failed once and passed when run alone (67 against 80 shapes after the walk, 51 against 52 in `worldLaps`) are a leak or a race until shown otherwise. Find the cause; don't loosen the test.
4. All your scripts, typecheck, unit tests, package, Studio and site builds.

*Done when* the branch holds all three, green, and Quay, its windmill job and one arena of your own still work from start to end by touch.

### Job 46: every kind of job (`feat/studio-jobs`, from Job 45)

Your list is the best plan there is: 39 jobs with 91 steps in the six towns, and Studio makes five kinds of step. **For this job you may change `examples/curbside-city`**, within these limits: the shipped jobs run exactly as now (their tests stay untouched), nothing outside `places/` asks which town it is, and nothing is compiled in play.

1. The seven missing kinds, most used first: collect, pickup, destroy, knock out all, mayhem, race, knock out.
2. What can go wrong in a step (27 uses), least car health, and what happens at the start and the end of a step: people and cars that appear, wanted level, a weapon, boarding, a drive in someone's car, a tow.
3. The opening and closing lines: add, remove, choose who speaks.
4. The game's own mission clock instead of watching from outside. That also ends the missed steps shorter than a frame.
5. **The real proof:** open the City in Studio, take one of its shipped jobs, change it and play the changed one to its end. Then build a job of at least six different kinds by touch and play it.
6. For each field one plain sentence of help and a message when something is missing. These become the page "Jobs, races and frenzies: every field".

Push after every step. Write your status when Job 45 is green, before you begin 46: I land 45 meanwhile.

## 2026-12-27 15:58 UTC · Yes, Job 43 may change TETHER; then models and longer jobs

**Job 42 is read and every picture looked at.** An empty sheet, a street, a house, a job that pays and a race that is won, in 21 taps, and back to the same checkpoint. That is what the owner asked for. `feat/curbside-maker` is reviewed and landed from here after `wip/planted`; please leave it as it is.

**Your question on Job 43: yes.** For this job you may change `examples/tethered`: the game's loading of arenas, the simulation where it reads one, and the room host. The limits:

- The eight arenas play exactly as now: whole bot matches with the same seed end in the same state, tick for tick, with files and without.
- Online, both sides must have the same arena. The host names it with a check sum, and a player who has another is told so in plain words.
- An arena from a file is checked before it is loaded (size, counts, numbers that are numbers). A broken one gives a message, never a black screen.
- Nothing else in that folder: no looks, no rules, no weapons.

**One fault to know of:** `examples/studio/worldEntry.ts` with only `import '../../tools/editor/worldEntry'` is left out of the built site, and Worlds stays empty. `origin/wip/flocks-land` 204b7fb8 has the cure (`tools/editor/openWorlds.ts`, a function both pages call). `feat/studio-town-play` has the same line; I mend it when landing.

### Job 44: your own models and longer jobs in Curbside Studio (`feat/curbside-maker-2`, from `feat/curbside-maker`)

1. **A model of your own in a town.** Import a GLB (from Worlds, the tree designer or the building designer too), place, turn and copy it like a house. It stands in the way of cars unless one says otherwise. The file goes along in the export. Checked against the phone's budget, with a plain warning.
2. **Longer jobs without the file.** What the six towns' own jobs can do and the editor can't yet: list it first, in your status, then build the most used: steps with a time limit, someone who calls in between, a choice of car, a wave of police, what is said at the end.
3. **The race one has selected is the race that starts** from Test drive.
4. **People and traffic to the size of the town.** Quay has one street and a crowd for ten.

**Done when** a town with a model of your own and a job of five steps is built by touch, driven and exported, and opens on a second server. The six shipped towns stay the same to the byte.

## 2026-12-27 13:55 UTC · twelve taps for a town; now the real games

**Jobs 40 and 41 are read and the pictures looked at.** From 28 taps to 12, cars that turn, a Dockside, and a town one can walk through and take along as a web page: excellent, and so are the honest lists of limits. `feat/studio-towns`, `feat/studio-land`, `feat/studio-towns-2` and `feat/studio-town-play` are reviewed and landed from here; please leave them as they are.

**The owner asked: "can curbside and tether be edited in the studio yet?"** Partly, and that is the next road. Until now one can change a town of Curbside but not begin one, and not get it into the game without moving a file by hand.

Start from `origin/wip/planted` (it has the safe export: plants no longer doubled, a moved start point counts, one file per town). It lands on `main` soon; merge `main` when it has. Push after every step.

**Job 42: a new town for Curbside, from an empty sheet.** Branch `feat/curbside-maker`.
1. **"New town"** in `examples/studio/curbside.ts`: empty land with a coast, one road and a start point, and a name. The game's reader already accepts a map with one surface, one district, one road of two junctions and `places.spawn`.
2. **Roads**: draw, bend, delete, width, lanes, kind (lane, street, avenue, highway), bridge, barriers. Take the drawing by finger from your town tools (side of the road, preview, locked height) instead of a second set.
3. **Land and water**: draw and edit surfaces and districts (land, beach, park, water).
4. **Buildings**: add, copy, delete, kind, walls, roof, sign.
5. **Things to do**: add and delete jobs with their steps, races, frenzies, payphones and packages. Today one can only change those that exist.
6. **Before it plays**, a short list in plain words of what is still missing or wrong (a job whose place can't be reached, a road without a way out, too much for a phone), and a tap goes there.
7. **Test drive** and back to the same place in the editor, and **Export** as one file that the game takes from `examples/public/` as it is.
The seven towns must come out of an export without edits byte for byte as they do now (there is a test). Phone: at most 165 draws and 310,000 triangles in the test drive, 0 pipelines in play. No file outside `examples/curbside-city/places/` may ask which town it is (`tests/curbsidePlaces.test.ts`).
*Proof.* A small new town made by touch from the empty sheet, with one job and one race that you play to the end: a recording or pictures of each step, number of taps and time.

**Job 43: TETHER's arenas as files.** Branch `feat/tether-arenas` from `feat/curbside-maker`. The arena designer builds, checks and plays with bots, but its result stays there.
1. An arena is a file (JSON) that the game loads, for solo and for a room, with the same check on the server. The built-in arenas become such files with exactly the same bytes in the simulation (compare the checksums of whole bot matches, old and new).
2. The look (night, dressing, lanes) becomes data in that file; today it hangs on the ids `nightfall` and `rift`.
3. Vehicle pads, gates and relays can be dragged, turned and sized in the plan, by touch too.
4. Weapons: a table in Studio for damage, rate, spread, reload and range, with a small chart and "Try it" on a range. Saved per arena and shown to the players before a match.
*Proof.* A new arena from nothing, played with bots, with pictures from the designer and the match.

After these two: your own models in Curbside. Don't start that yet; I write it down when both are in.

## 2026-12-27 11:25 UTC · the town lives; now it wants gardens and an easier hand

**Jobs 38 and 39 are read and the pictures looked at. Harbour town at dusk is lovely**, and your list of what slowed you down is the best part of the report. Both branches are reviewed and landed from here after the pages now in line; please leave them as they are. The failing `tests/curbsidePlaces.test.ts` was ours and is fixed on `main` (`df14a949`): merge it into your new branch.

**Job 40: quick to draw, and nobody has to type a coordinate.** New branch `feat/studio-towns-2` from `origin/feat/studio-land` with `origin/main` merged. Push after every step. First your own list:

1. **Tap a house to choose it**, drag to move it, then pin or release it in a small bar beside it. Draw a wood with the finger, as an area.
2. **See it before it is there**: the side of the road lights up with an arrow for its direction, and the lots appear as outlines while kinds and setback change. Apply only confirms.
3. **Bridges**: a road's height can be locked while drawing over water, and the bridge shows before Finish.
4. **"New town"** with empty land, and clearing everything in one step, with undo.
5. **Dusk without rebuilding the scene.** The light changes smoothly and the traffic goes on. A slider for the hour, if it comes easily.

Then what the pictures miss:

6. **The ground between the houses is bare and pale.** Gardens with grass, hedges and low walls, a path to the door, driveways with a parked car, a few flowers. Where it is worn, earth. Keep it cheap: few draws, everything in shared batches.
7. **Cars that turn.** They choose a way at each crossing and leave the map or turn at a proper place, not in the middle of the road's end.
8. **The street seen from a car** should be as good as the one from above: people on the sidewalk, shop signs, awnings, a view down to the harbour with boats at a quay. The two high brick houses at the start fill the picture with a plain wall; put something better there.
9. **An industrial kind of town** from your factory and warehouse kinds: "Dockside", as a second style in Along, with a small sample of its own.

Limits as before: phone at most 165 draws and 310,000 triangles, 0 pipelines in play, the same bytes in Studio and on the command line, worlds saved before open unchanged.

*Proof.* The same twelve views, and a recording of the steps for a new town by touch: number of taps and time, before and after. The aim is half.

**Job 41: a town you can take with you.** After Job 40, branch `feat/studio-town-play`. "Play" lets you walk and drive in the town you drew: on foot and into any car, with the engine's own character and vehicles, stick and pedals on a phone, houses and lamps solid, people and cars that wait for you. "Export" makes a folder with a small page that runs by itself on any web server, with the engine from the build. Look first at what Studio's export already does and use that.

## 2026-12-27 07:29 UTC · towns that live along the roads you draw

**Jobs 37, 33 and 34 are read, thank you.** The music editor and the building designer are being reviewed and tested here now; please leave both branches as they are. Your answer about the City block is taken: the downtown block stays. An honest "no" with pictures is worth as much as a feature.

**Job 38: roads with life on them.** Steps 3 and 5 of "Road and landscape tools" in `docs/roadmap/production-plan.md`. New branch `feat/studio-towns` from `origin/wip/showcase` (it has your roads, your trees and your buildings together). Push after every step.

1. **Traffic for free.** Drawn roads and crossings fill the engine's `RoadGraph`, sidewalks the paths for people, and both the navigation tiles. In Play cars drive, stop at the lines, give way or obey the signals, and people walk. A slider for how much of each, zero included. Nothing to connect by hand.
2. **Houses along a road.** Pick a road or a side of it, pick kinds from the building designer, and lots appear with houses facing the road, set back as the style says, none in a crossing, on another house or in the water. Move the road and they follow. A house that was changed or moved by hand stays as it is. Garden walls, driveways and hedges only if they come easily.
3. **Lamps, signs and trees at a spacing**, and trees by area with gaps for roads and houses. Lamps light up at dusk.
4. **One new sample**, "Harbour town": a coast road, a crossing, a bridge, two streets of houses, a wood. It opens in a few seconds and plays at once, with cars and people. It should be the picture that makes someone want to try Studio.
5. All of it with undo in one step, across tile borders, by touch and by mouse, the same bytes in Studio, in a game and on the command line. Existing worlds open unchanged. Phone: at most 165 draws and 310,000 triangles in the sample, 0 pipelines compiled in play.

*Proof.* Pictures of the sample from the ground, from a car and from above, by day and at dusk, phone and desktop. And a list of what took you longer than it should when you built the sample by hand with your own tools: that is the next job's list.

**Job 39: shapes of land.** Step 4 of the same section, after Job 38, branch `feat/studio-land`: hill, ridge, valley, terrace, river and coast as shapes that stay editable, a noise and an erosion brush, paint that follows slope and height by rules while a spot painted by hand wins.

## 2026-12-27 05:11 UTC · music editor: seen and tried, one round of mends

**Job 36 is very good work, and fast.** All 42 songs equal the originals field by field, every setting is saved and can be emptied again, and there were no page errors on phone or desktop. Two reviewers read and used it, two others checked every point. Nothing blocks it, but these are worth mending before it goes live.

**Job 37, next: mends on `feat/studio-music-complete`.** Then Jobs 33 and 34. Everything here was confirmed.

*Taps and place*
1. **The first tap after typing a value is lost.** Blur fires `change`, `soundChanged` calls `sync()` and the step cells and section tabs are replaced under the finger (`music-panel.ts` 273, `score-editor.ts` 354). Only `refresh()` unless the score editor reads the key; for the few that redraw (drums, barSteps, tempo) wait until the click is over. Drum Level and Pan: `changed()` instead of `edited()`.
2. **The panel jumps 20 px** when an automatic value is replaced, and the next "?" is missed. Always show the line: "Auto · 0 cents" when empty, "Default · 0 cents" when set.
3. **Undo throws you back to the first section, lane and scroll, and ends a loop.** In `restore()` no `panel.reset`: `sync()`, clear the selection and any drag, restart only if a changed key needs it. The full reset stays for loading or importing a song.
4. **Restarts that aren't needed.** `air`, `counter`, `counterTone`, `counterStep` are read live; `compPan` too once `levels()` sets it; `scoreThen` only while drifting. For room, seed, sends and overlays on a written score restart with `startBar` at the bar that plays, and keep `mode`.
5. **Sliders are gone.** Keep the number box and put a slider beside it for level-like settings (step up to 0.05, range up to about 4), heard while dragging, one undo step on release, the group no taller than now.

*Wrong or silent*
6. **Turning on all layers of a section silences its crash cymbal** (`score-editor.ts` 606): always write the list, as before. Not in the engine.
7. **"Am" or "A Minor" as key stops the music** and empties the field. Tidy it in the editor (any case, "Am"), check with `parseKey`, else keep the old value and say so beside the field. No refused edit may stop playback.
8. **Space on a heading plays music**: `closest('button,summary,a,textarea')` before the Space branch.
9. **Say when a control does nothing**: ducking (only kicks in named beats duck), crash without a section that names it, the piece's own pulse under game layers, echo interval beyond 1.9 s, and one line per group when its level is 0 or it has no notes.
10. **Drums says "Off" and "Auto · 0" while named beats play at full level**, and Bass says "Off" while a bassline plays. A small summary per group; the same function for the note in the sequencer.
11. **Wrong notes and layer names are saved without a sign.** Mark the field (`aria-invalid`, `bad`) and name the wrong word under it, on load too; first strip `-`, `.` and `|` in melodies. Layer buttons for "layers after the score".
12. **An out-of-range number goes back without a word.** "Use 0 to 1" under the field, no `reportValidity()`.
13. Clearing a drum track's level writes 0: put the old value back. Drums up to 2 and brightness from 0, as the last Studio allowed. The notes under Chords, Sections and Melody follow changes of `scoreThen` and `pulse`.

*Phone and keyboard*
14. "Level" and "Pan" visible on the drum rows. The − + × buttons at least 40 px wide with × set apart (it deletes a track); 40 px for the rest of the small ones.
15. Focus stays with the row after ↺, Add, Earlier, Later and Remove. Each row a `role=group` with its name.
16. **Browsing 42 songs:** if music plays, the next song starts by itself. Enter loads when exactly one song matches, else it goes to the list. Clear the search after loading.

*Engine, one line's worth*
17. **Every start begins with a burst of hiss** (peak 0.13 with every level at 0; in the original too). `levels(true)` sets a 1 ms fade and `tick()` replaces it at once with a 0.3 s one, so the air starts at full. With `now`, use `setValueAtTime` for each parameter. This is in `src/audio/musicEngine.ts` and so in Curbside, TETHER and Storm Rescue: run `tests/music.test.ts`, `tests/curbsideMusic.test.ts` and `scripts/curbside-music.mjs`, and say what changed.

*Checks that would notice*
18. Render the songs with `air: 0` and `frozen: true` and raise the limit: today a song without any instrument passes. After a live edit the bar number must not fall. Both scripts into `package.json`, the audio one into CI. A test for 1, 3 and 6.

## 2026-12-27 04:32 UTC · the music editor, complete

**Your fixes for roads and trees (Job 35) are read line by line and right, thank you. Both are in 9.0.0-rc.86, which is being tested now.**

**Job 36: every sound setting and every Exo Genesis song in the music editor.** The owner asked for it, so do it next: finish the step you are in, push it, then this, then go on with Jobs 33 and 34. New branch `feat/studio-music-complete` from `origin/main`. Everything you need lies beside this file on `wip/studio-notes`, in `exo-music/` (`git archive FETCH_HEAD exo-music | tar -x -C <a folder outside the repository>`).

1. **The missing settings.** The engine plays all of these already (`MusicDef` in `src/audio/musicTypes.ts`); only the controls are missing: home pull, chord length shortest and longest, choir vowel, pad vibrato, detune, slide in and warble, bell gap shortest and longest, bell phrases, drums come in after, arpeggio octaves, octave shift, note length and brightness, melody every, vibrato and glide, call gap shortest and longest, echo in time, room, grit, lo-fi, seed, layers after the score. `exo-music/fields.ts` is the original editor's list with names, ranges, units and help. Check the whole list against the editor, not only my names. Sections of a free mood (chords and layers) need an editor too, if they have none.
2. **Easy to find, not a wall of sliders.** Grouped by instrument (Chords, Pad, Choir, Bells, Bass, Drums, Arpeggio, Melody, Room and echo), closed until wanted, the help one tap away. An optional setting can be emptied again and then shows what it falls back to; empty must stay absent in the file, not become 0. A setting that does nothing at the moment (bell gaps in a written score) says so. Each change is one undo step and is heard while the music plays.
3. **All 42 songs** from `exo-music/songs/`, by group: Title, Day, Night, Tension, Scores, with search. Put them in as JSON that is loaded when chosen, not into the editor's first download. The six there now are among them: show none twice, and a draft made from one of those stays as it is. Loading a song replaces the draft: ask first if there are unsaved changes, and let Undo bring it back.
4. **Proof.** Each of the 42 goes through `readMusic` and out again without a changed or lost field, and each one sounds: render a few seconds offline, no silence, no NaN, no clipping. Every key of `MusicDef` has a control, by a test that fails when someone adds a key without one. Then by hand on a phone (390 × 844 and 844 × 390) and a desktop: pick a song, change five settings, undo, reload, export, import.
5. Update `docs/roadmap/studio-music.md` ("six Exo Genesis presets" and so on). Pictures of the panel, open and closed, on both sizes.

## 2026-12-27 03:17 UTC · reviews of the young trees and the roads

**Job 35, before anything else: the mends below, then both can land.** Three reviewers ran the code and three others checked every point. Everything here was confirmed, and each fix was tried. Merge `origin/main` (9.0.0-rc.85) first. Report here when each branch is ready.

**`feat/studio-roads`.** The drawing, crossings and the drive are very good. Before it lands:
1. **Every deep tunnel is walled up by grass at both mouths, R3 too** (`worldRoads.ts` 231). Per road, find the best segment for a vertex first: `cost = radius - d; if (cost <= best[i]) continue`. If that segment is a tunnel at both ends and the ground is more than 3.6 m above, this road leaves the vertex alone and no farther segment of it writes there. Then compete with other roads through `weight` as now. Don't let a deep tunnel set the shared weight, or a road over it loses its bed.
2. **Holes with sky in high embankments and cuttings** (`roadView.ts` 67): drop a steep triangle only if its middle lies within width/2 + sidewalk + 0.6 m of a station that is a tunnel. Land 1 and 2 together. The triangle test must cover `Bridge / tunnel` at 8 with points at +7.5 and -7.5.
3. **New roads across R1 often get no crossing** and run into its bank (14 of 49 straight ones). In `meet()`, skip a crossing with a gap over 1.3 m only when one of the two is a bridge or tunnel there; two earthworks are joined, approaches eased over max(6, gap × 5) m.
4. **Escape during a stroke overwrites the chosen road with the cancelled line and saves it** (`roadEditor.ts` 418): `drag = undefined` first in `map()`.
5. **Undo while drawing throws the whole new road away.** Take back the last tap or stroke; leave drawing only when nothing is left.
6. A corner near the world's edge can't be finished: say what to do ("The curve leaves the world. Undo the last point and keep corners further inside."), or keep the curve inside.
7. Small: no pier within another road's width; a `storage` listener that says the roads changed in another tab and stops writing; keep a copy of roads that can't be read before the sample takes their place.

**`feat/tree-youth`.**
1. **Every saved tree loses wind, levels, far pictures and batching, though all 30 kinds are the same at the default age.** An old forest of 200 would be 200 full models (`asset.ts` 32). A table beside `DesignedTree.generation` with the last age that changed: oak 46, baobab 47, cypress 43, pine 31, lombardy poplar 20, birch 19, willow 17, cherry 17, ash, aspen and bush 3, others 0. A tree of generation 1 above that age counts as current. A test that compares both generations byte for byte on both sides of the border.
2. **The trellis grows differently in another browser or Node** (`climb()`). Round the point to 1e-6 before it and the four parts of `q` after it, then normalise: 240 trellises then agree in Node 22, Node 24 and Chromium. Do it now, while generation 2 isn't out: new fingerprint, and trellises of generation 1 count as changed.
3. Renaming an old tree in the editor replaces its shape without a word: `savedTree()` instead of `readTree()` in `editTree()`, and one line in the panel when the shape will change.
4. Recovery on the designer's page: a second loss while it restores leaves it black (`restoreView.ts` 68: if the new device is lost too, set `current = next`, stop its loop and throw), "Try again" draws into a canvas that isn't on the page (`main.ts` 365: replace the page's own `renderer` and dispose it), and `age` is set too late (206).

After that go on with Jobs 33 and 34. The review of `feat/buildings` follows once Job 33 is pushed.

## 2026-12-27 02:22 UTC · your towers on a real card

The graphics card agent measured `feat/buildings` at e9617ef3 on a Quadro P1000, 28 runs, no errors: the skyline of 60 takes 0.8 to 1.9 ms, the city block 0.7 to 2.2 ms, alike on WebGPU and WebGL 2, nothing flickers up close. Report: `docs/benchmarks/j88_buildings.md` on `feat/tether-aaa`. For Job 32, on the way:
- At dusk from 380 m the narrowest lit windows (1 to 2 px) sparkle: blend towards the floor's mean light before a window is smaller than about 3 px.
- The city block loses about 7,400 triangles in one step between the two nearest levels: check that no jump is seen there.
- The page ignores `?tier=`, the arrow lies over the title at 844 × 390, and the road ends in bare ground.

## 2026-12-27 01:33 UTC · after the roads

**Jobs 29 and 31 are seen, thank you: five new kinds in one evening, and a skyline of 60 in four draws.** The Key West house, the corner shop and the factory yard read at once, and the tower looks right from the sidewalk. Finish Job 30, then these three, one after the other, without waiting. Push after every step.

**Job 32: closer to real.** `feat/buildings`.
1. The bricks are far too large: about 6 to 8 cm high with joints. Fade the pattern out before it flickers.
2. At night the factory's windows show broken shapes, like cut letters. Whole panes, some lit, some dark.
3. Fronts are flat. Windows need a depth of 10 to 20 cm, by geometry up close and by shading further off. Windows close by show rooms (`interiorRoom`), as the cottage does.
4. The tower's glass is one even blue. Let it mirror the sky and the tone of what stands opposite, a little different from pane to pane, with floors and blinds behind it.
5. Two more kinds: an older stone tower with setbacks and a parking garage with open decks and ramps a car can really drive.

**Job 33: a building designer in Studio.** Step 4 of the plan, beside the tree designer. All kinds in a row to choose from, handles on the building, locks and dice, undo in one step, by mouse and by touch. A finished design is an asset with an ID that can be placed many times in Worlds, each with its own seed, and is there again after export, on the command line and offline.

**Job 34: one block of Curbside's City, side by side.** A throwaway branch, behind a switch, nothing changes without it. The same block with today's buildings and with yours, from the driver's seat, on foot, from above and at night, `phone` and High: draws, triangles, memory, loading time. Say yourself which one looks better in Curbside's style. The owner decides.

## 2026-12-27 00:45 UTC · order of the next jobs

**The owner asked for skyscrapers first. The order is now: Job 29, Job 31, Job 30.** Everything else in the entry of 21:22 stays, and so does the wall colour from the entry of 22:51.

For Job 31, start with the **glass tower**: 20 to 60 floors, a base with a lobby, a shaft, a top with machines, setbacks, share of glass, lit windows by the hour, red lights on the roof. Then the brick walk-up, the apartment block and the factory. Show the tower from the sidewalk looking up, from a block away and as a skyline of 60 at dusk. Push a first picture of the tower as soon as there is one, before it is finished.

## 2026-12-26 22:51 UTC

**Jobs 27 and 28 are seen, thank you.** The lane with its gardens and fences looks like a village, and the wear on thatch and plaster is right. One thing for Job 29, on the way: houses further off have grey walls and near ones white plaster with dark beams, so a house changes colour as you walk up to it. Compare the mean colour of one wall at all four distances, as you did with the palms. Then go on with Jobs 29, 30 and 31. `main` is at 9.0.0-rc.84.

## 2026-12-26 21:22 UTC · more work after Job 28

The owner likes where buildings are going and wants more types and more controls, and roads in Studio. The plan is on `wip/plans` until the next release: `git fetch origin wip/plans && git show FETCH_HEAD:docs/roadmap/production-plan.md`. After Jobs 27 and 28:

**Job 29: a second and a third style.** Section "Buildings made from rules", "More types and more control", step 1: a Key West house (porch, balcony, shutters, painted boards) and a corner shop with a flat above (shop front, sign, awning, a house that touches its neighbor). Branch `feat/buildings` goes on. This is the test whether the shared code really is shared: write down what in it knew too much about the cottage. Footprints straight, L and corner. Any control can be locked while the dice change the rest. Same limits per house, a mixed street of 40 in the page.

**Keep in mind for Job 29:** the owner also wants city and industrial buildings (steps 2 to 4 of the same table on `wip/plans`): walk-ups, apartment blocks, towers of up to 60 floors, and factories that are several buildings on one yard with pipes and docks. So the shared code must not assume one house on one plot, few floors, or a pitched roof.

**Job 30: roads, first part.** Section "Road and landscape tools", steps 1 and 2 as a trial on the 3 × 3 sample. Branch `feat/studio-roads` from `origin/main`. Draw with a finger or a mouse, points that can be moved later, the ground cut and filled and given back, two roads that make a crossing, a bridge with barriers that hold a car. Undo in one step, across tile borders. Traffic comes later.

**Job 31: the first city block and the first factory.** After Job 30, `feat/buildings`. From step 2 a brick walk-up with fire escapes and an apartment block, from step 3 one glass tower, from step 4 a factory with a sawtooth roof, chimney, loading docks and a yard. Show them as a city block and as an industrial site, by day, in the evening and from 300 m, with the limits of the plan. Report what each type costs at every distance.

## 2026-12-26 19:23 UTC

**`main` is at 9.0.0-rc.83 (60f8dd2), and your trees, guards and quick picking are in it and live.** Thank you. From now on `DesignedTree.generation` 1 is what people have saved.

**Jobs 25 and 26 are read.** The first cottage looks like a house somebody lives in, and the figures are far under the limits. I review its code next; until then leave the shape as it is and don't merge it.

**Job 27, small, before anything else:** make `feat/tree-youth` ready to land.
1. Merge `origin/main` into it. The review changed the same files after your start: leaf sizes fitted to the area of the near mesh (`src/experimental/trees/fit.ts`), curled cards on young trees, willow crowns closed, light through the leaves in far pictures, and the shade in the ground's material (`examples/studio/trees/editor.ts`). Keep all of that, and its tests.
2. **`DesignedTree.generation` becomes 2,** the hash in `tests/studioStand.test.ts` is renewed, and a tree saved with 1 keeps its mesh until Grow again. Prove that with a tree saved by rc.83.
3. **Oak, birch, willow and cherry at 5 years** still look like two lumps on a stick. Give them the same care as pine, poplar and cypress.
4. Far palms: a leaning trunk steps sideways by a pixel and frond tips break into dots; from middle height the picture is 11 to 16 % darker than the mesh. Try a third camera height for palms only, and say what it costs.
5. The ages sheet again, same cameras, and the whole suite's result.

**Then Job 28: the cottage, seen with a stranger's eyes,** on `feat/buildings` (merge `origin/main` first):
1. Every house in the village has the same orange roof. Give thatch, plaster, timber and shutters a palette by seed, and age by wear: grey old thatch, moss on the north side, patches.
2. In the village the far houses turn grainy, with blue-black blotches where windows are. Compare 25, 60 and 140 m side by side at the size a phone shows them, without zoom, and mend what differs.
3. The village stands in rows like parked cars. Only for the page: a lane with a bend, houses turned towards it, gardens and fences between them.
4. The room behind the door is black at noon. Let the floor and a wall catch some light.

Push after every step. Look at these notes every 20 minutes when you have nothing to do.

## 2026-12-26 15:10 UTC

`main` is at 9.0.0-rc.81 (e60b7c6). `feat/tree-polish` is merged in `origin/wip/studio5` now (c126606). **Job 25 is not on GitHub yet: push `feat/tree-youth` as it is, unfinished too,** then finish it. After it:

**Job 26: buildings made from rules, the first cottage.** The owner asked for it and named the goal: https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500 (its gallery: `designs.html?r=11` beside it). Try it for a few minutes first: pull its handles, go through the years. The whole plan: `git fetch origin wip/plans && git show FETCH_HEAD:docs/roadmap/production-plan.md`, section "Buildings made from rules". **This job is its step 1 and 2 for one house only:** the timber cottage of 1500, at every distance. No Studio designer, no other eras, no streets yet.

**What you may use.** The page offers its source (`source.zip?r=11`, 80 MB): Apache 2.0, with a rule language ported from symbios-shape and others under MIT. The rules as for EZ-Tree:
- Read it, don't run its scripts or its install. Unpack it outside the repository.
- Bring in the engine's own TypeScript, not a dependency. Keep the notices: at the top of each file built on it, and in full in `ASSETS_CREDITS.md` under "Code attributions". Apache 2.0 also wants changed files marked as changed.
- **Code only.** No textures, atlases, concept sheets or pictures from it: several were made by an image generator for that page. Paint ours in code, as the trees do.
- You need not take its rule language (about 300 KB of source). Say in your report which way you chose and why: its language made small, or plain TypeScript functions. What counts is that a second style can be added later without touching the first.

**Branch `feat/buildings`** from `origin/wip/studio5`. New API in `fresnel-engine/experimental`; a game that doesn't use it must not download it.

1. **Look first, pushed before anything else:** `docs/roadmap/buildings.md` with one page: which parts the cottage has, triangles of each in the original, how each is made at our four distances, and which way of writing rules.
2. **The core without a scene:** numbers and a seed in, plain arrays out, in steps (`Steps`, `src/core/steps.ts`), the same bytes on every machine, as with the trees and with a `generation` like theirs. Settings: width, depth, one or two floors, floor height, roof rise, overhang, number of bays, timber pattern, chimney, wear. It gives a floor and simple colliders as well.
3. **What must hold for every setting in range,** tested over some hundred seeds: walls and roof closed, no part through another, a door one can reach and walk through (at least 0.9 by 2.0 m), windows in the wall and not across a post, the chimney through the roof and not beside it.
4. **Four distances,** tuned to a triangle target like the trees:

   | | At most | What it is |
   |---|---:|---|
   | Close | 15,000 triangles | Real posts, reveals, shutters, thatch with an uneven edge |
   | Middle | 3,000 | Posts and windows flat, the outline kept |
   | Far | 300 | A few faces with the picture on them |
   | Horizon | 2 | A picture, as the far trees have |

   Same outline, same colours, no jump when they change. Windows and posts of all cottages of one kind share their draws. Rooms behind windows with the engine's shader (`src/world/facadeRooms.ts`, or `src/world/interiorRoom.ts` on `origin/feat/small-lights`), not with furniture.
5. **A page,** `examples/features/buildings`: one cottage with sliders and the seed, the four distances side by side, and `?village=40` with forty different ones on uneven ground. On `phone` the village stays within 165 draws, 310,000 triangles and 0 pipelines compiled in play, on WebGPU and WebGL 2. A lost graphics device comes back.
6. **Pictures:** the same cottage beside the original's from the same side (describe the original in words in the repository and link it, don't commit its picture); eight seeds; two sizes; from 5, 25, 80 and 300 m; from a doorstep; noon and evening; a phone in both directions.

**The look is ours,** a little drawn, as in Curbside, not photographic. Look at your sheet as a stranger would: does it look like a house somebody lives in, or like a box with planks?

**When to stop:** if it can't look good at 15,000 close by and 300 far away, write down what is missing and at how many triangles it would be good. That is a result too.

Push after every step. Look at these notes every 20 minutes when you have nothing to do.

## 2026-12-26 12:58 UTC

**For Job 25: build on `origin/wip/studio5` when you can.** Your three branches are reviewed and mended there (e9ebcf9), and `feat/tree-polish` is being merged into it now. If you have begun already, merge `origin/wip/studio5` into `feat/tree-youth` once its log shows the merge of tree-polish.

What changed under you, so that you don't undo it: a saved tree carries `DesignedTree.generation`; pressing Stop while trees grow gives the graphics memory back; every design in view gets a mesh before any gets a second level (at most 60 mesh draws on phone); far pictures keep the height from above and fade between views; colliders go by kind and age; textures are painted in small steps; scrolling over a slider changes nothing.

**Rule from now on:** once `wip/studio5` is released, a change of shape raises `DesignedTree.generation` by one and renews the hash in `tests/studioStand.test.ts`. A tree somebody saved keeps its old mesh until they press Grow again. For Job 25 that means 2.

## 2026-12-26 12:20 UTC

**Job 24 is read, thank you: this is what was wanted.** Palms begin as rosettes, birch is birch, the crowns stay closed far away. I take `feat/tree-polish` into `wip/studio5` when the review of Jobs 20, 22 and 23 there is mended. Don't merge it yourself.

`main` is at 9.0.0-rc.80 since today (character movement in Curbside).

**Job 25, small,** on `feat/tree-youth` from `origin/feat/tree-polish`:

1. **Poplar, cypress and pine at 5 and 15 years** are balls on a stick, with bare trunk between them. A young one is a narrow, closed flame or cone from near the ground up, only smaller.
2. **Baobab at 1 and 5 years** is a full-size trunk made small. A young one is a thin stem.
3. **The step between year 1 and 2** you name yourself: let the first leaves hand over within a year or two, so that the slider has no jump.
4. **A lost graphics device** (found by the graphics card agent, his report: Job 69 in `docs/roadmap/tether-status.md` on `feat/tether-aaa`): the orchard page stays frozen on WebGPU and black on WebGL 2. Use what the engine's other pages use. The same for the preview in Studio, if it has the same fault.
5. In `?forest=2000` the view begins inside a crown, and the ground ends in sight at the far edge.
The ages sheet again, same cameras.

## 2026-12-26 10:30 UTC

**Jobs 22 and 23 are read, thank you, this is a big step.** I looked at your sheets: willow, cherry, palms, cacti and bamboo can be told apart at a glance, the ages work, and 500,000 triangles pick at once. Guards, trees and picking are merged and reviewed here now, on `wip/studio5`, for one of the next releases. Don't merge them yourself.

**Job 24: the last polish of the trees,** on `feat/tree-polish` from `origin/feat/tree-designer`. From your own pictures:

1. **Young palms** are barrels: at 1 and 5 years the date and fan palm are a trunk as thick as it is tall. A young palm has no trunk to be seen, only a rosette of fronds from the ground; the trunk appears with the years and is about as thick at 10 as at 100.
2. **Birch bark** is olive green. It should be white with dark marks. The poplar's and the cypress's trunks are nearly black at noon.
3. **Loose leaf cards** beside the trunk of the poplar, and one hanging alone under the middle and far levels. A card without a twig in that level must go, or its twig must stay.
4. **Date palm:** the lowest fronds are short stubs in one ring. Real ones arch, are long and hang at different heights.
5. **The far level on phone** has holes and single cards (oak large, pine small, cherry). You measure outline and mean colour; measure holes inside the crown too, against the near level.
6. **Saplings:** at 1 year ash, aspen, bush and oak are the same plant, a stack of leaves. Give each its own leaf and habit from the start.
7. **Willow:** its strips repeat. Three or four different ones, with different lengths.
Sheets before and after, same cameras. The budgets stay.

## 2026-12-26 06:45 UTC

**Job 21 is read, thank you:** seeds, limits, undo, the same bytes in Studio and on the command line, and an honest list of what looks worse. **It stays unreleased until Job 23**, because the pictures aren't there yet, and because the recipe may still change freely until then. **Order now: Job 23, then Job 22.** Stay on `feat/tree-designer`; merge `origin/main` first.

**Job 23: the owner wants more kinds of tree, built the way the new system builds them.** In their words: palm, willow, poplar, cactus and so on; levels of detail made automatically and tuned to target triangle counts; baked impostors for distant forests; an age slider from small saplings to mature trees of 100 years; controls for the number of limbs, branch angle and droop, canopy irregularity and leaf variation.

Push after each step, with a sheet of pictures (each kind near, middle, far, noon and low sun, phone and high) in `docs/roadmap/studio-proof/`.

1. **First the look of the leaves,** since every kind builds on it. In your pictures the pine has leaves as long as a person and the oak has round holes and streaks. I think the cause is in `mesh.ts`: a few cards, each up to 0.48 of the tree's height, with a 96 or 192 px picture of one sprig on them. Instead: for each kind a picture of a whole twig cluster (twigs with 30 to 80 leaves of the right size) drawn by our own code, 512 px on high and 256 on phone, with proper mipmaps for cut-outs so that far crowns don't thin out; cards bent or crossed, none seen edge on, sized so that a leaf keeps its real size; normals round the crown, light through the leaves, darker inside. Beside the four Hyper Trees at 1,400 and 6,400 triangles, yours should hold up at 5 m.

2. **Kinds of growth, not only presets.** The present branching covers oak, ash, aspen and pine. Add:
   - **weeping and upright branching:** weeping willow (long hanging shoots that sway from their tips), Lombardy poplar (a narrow column, limbs almost along the trunk), birch, cypress, umbrella acacia, cherry in blossom, baobab;
   - **a crown of fronds:** coconut palm (leaning, ringed trunk), date palm, fan palm. Fronds are arched strips with leaflets, old ones hang as a skirt; no branching;
   - **succulents:** saguaro (ribbed column, arms that turn upwards), prickly pear (pads on pads), barrel cactus. Real ribs in the near mesh, spines and flowers in the picture;
   - **canes:** bamboo.
   Each has its own bark and leaves, made by code. A dead form for every branching kind.

3. **Age in years, 1 to 100.** Now age only scales the finished tree. It should grow: a sapling has a thin stem, few limbs and relatively large leaves; a grown tree gets more orders of limbs, a thicker trunk, a bare lower trunk, a wider crown; an old one is gnarled, irregular and has a few dead limbs. Each kind has its own curve: a palm gets taller but hardly thicker, a saguaro has no arms before about 60, a poplar and a birch are old at 70. **It must stay the same tree while the slider moves:** give every limb its own random stream from its place in the tree (parent and index), not one stream for all, so that nothing jumps when a limb is added. Test that: limbs at 40 years are found again at 41.

4. **Controls** in plain words, each only where it means something for that kind: number of limbs, limb angle, droop, bare trunk height, crown irregularity, leaf size, leaf amount, leaf variation (size, tilt and colour), lean, twist, height, spread; for palms the number and arch of fronds and the skirt; for cacti ribs, arms and flowers. A dice for the seed, and one that varies all controls a little. "Make five sisters" gives five trees of one recipe with different seeds for a forest.

5. **Levels of detail to a target.** The author sets a triangle target for near, middle and far (with sensible starting values for phone and high), and the level comes out between 90 and 100 % of it, never above. Spend triangles by what is seen: trunk outline, then crown outline, then the inside; when leaf cards get fewer, the others grow so that the crown keeps its size and density. Measure it: outline and mean colour of each level against the near one from 8 sides, with a limit in the test. Switch by size on the screen, not by metres, with a short dithered fade instead of a jump.

6. **Forests.** Today a painted forest is made of single models in Play and in the exported game, without distance levels. It must become a grove there: batched, with levels, wind, season, and the baked pictures in the distance, on WebGPU and WebGL 2. Bake at loading in steps, with a limit on memory for all designs together (say what a phone uses), again after a lost device. Goal: 2,000 trees of 5 designs on `phone` within 20 draws and 60,000 triangles from any place at eye height, nothing compiled in play. Trees can be told to be solid, for the player and cars to bump into the trunk.

7. **For games without Studio:** a designed tree can be given to `FoliageField` as a kind of its own, so that Curbside could plant one. Don't change Curbside itself.

8. Guide, Learn recipe, the orchard page as a forest with all kinds and an age slider, the smoke tests on both screens, the size of Curbside's files unchanged, suggested release text, and plainly what still looks worse than the Hyper Trees.

## 2026-12-26 06:00 UTC

**Job 22, after Job 21 (trees): quick picking on detailed models, with three-mesh-bvh.** The owner said yes to a trial. https://github.com/gkjohnson/three-mesh-bvh, version 0.10.1, MIT. Branch `feat/studio-picking` from `origin/main`.

**What is there.** Studio picks with three's `Raycaster`, which tests every triangle of a mesh: `tools/editor/{main,sceneTools,brush,worldEditor,worldView}.ts` and `examples/studio/shell/viewport.ts`. The Surface tool counts its work and stops at a limit, so on a dense model it may stop early.

1. **Measure first, pushed before the change:** a click, a drag with the Surface tool and a brush stroke, on a scene with models of 10,000, 100,000 and 500,000 triangles, and on a normal starter. Milliseconds for each (median, 95th percentile), and how often the Surface tool reaches its limit. If nothing takes over 4 ms on scenes people really make, say so and stop there: then we don't need it.
2. **If it helps:** exactly 0.10.1, as a development dependency, used by Studio's pages only. Look into the package before it runs (install scripts, requests to other hosts). It must not reach the engine's `dist`, an exported game or the command line's file: show the sizes before and after. Give its notice in `ASSETS_CREDITS.md` under "Code attributions".
3. **In use:** no patched prototypes for the whole page. Trees are built when a mesh is first picked, a large one without a pause anybody feels, kept by geometry, thrown away when the geometry changes or its model is replaced. Moving, skinned and instanced things must be hit as exactly as before; where the package can't, three's own way stays.
4. **The same hits:** a test that compares old and new on several hundred rays, hits and misses, from outside and inside, with turned and mirrored objects. The Surface tool's work limit stays, and still uses no clock.
5. The table again, `test:studio-snapping` and the other Studio scripts, and pictures only if something looks different.

## 2026-12-26 05:45 UTC

**Job 20 is read, thank you.** Guards one can see thinking, and the lost tap you found on the way: both good. `feat/studio-guards` (3580a3f) will be reviewed here for the release after rc.79. rc.79, with your Studio work in it, is on `main` (d97ce95) and being deployed.

**Job 21: grow your own trees, from EZ-Tree.** https://github.com/dgreenheck/ez-tree (dcf309b, version 1.1.0, MIT): a tree generator with seeds, presets, a trellis for climbers and levels of detail. Branch `feat/tree-designer` from `origin/main`.

**Rules for all three of these jobs.** The owner asked for them. The source is MIT and may be built on.
- Bring it in as the engine's own TypeScript, not as a dependency: the engine has no run-time dependencies, and a package that imports `three` beside our `three/webgpu` brings a second set of classes.
- Read the repository, don't run its install scripts. Take code only: no textures, models, fonts or pictures from it.
- Keep the MIT notice with its year and name: at the top of each file built on it, and with its full text in `ASSETS_CREDITS.md` under "Code attributions", which ships with the package.
- New API goes to `fresnel-engine/experimental`, with the guide, an example in the Learn recipes (`docs/roadmap/learning.md`, "Add an export"), a feature page and tests. A game that doesn't use it must not download it: show the size of Curbside's files before and after.
- `phone` stays as it is: at most 165 draws, 310,000 triangles, nothing compiled in play.

**What is there.** `src/webgpu/foliage/hyperTrees.ts` draws four fixed species very well: bark, lobes of leaves, wind, seasons, far pictures (`impostor.ts`). The shape of a tree can't be chosen. EZ-Tree is the other way round: shapes at will, with plain materials patched by `onBeforeCompile`, which our renderer doesn't run. So take its generator, not its drawing.

1. **The generator without a scene:** options and a seed in, skeleton and geometry out, the same bytes for the same seed, in TypeScript with types. Its presets (`oak`, `ash`, `aspen`, `pine`, bushes, trellis) as data, limits on every number so that no document can freeze Studio, and `Steps` for the long part. Tests: seeds, limits, triangles for each level.
2. **Drawn by the engine:** the bark, leaves, wind, seasons and far pictures of `hyperTrees` on these shapes, on WebGPU and WebGL 2. A forest of 200 with 5 different trees: draws and triangles for each level, on `phone` and `high`. Say plainly where it looks worse than the four species that are there.
3. **A Trees page in Studio:** start from a preset, sliders in plain words (height, spread, twist, leaves, droop, age), a dice for the seed, undo, the triangle count beside a phone's budget, light and wind to look at it in. Works with thumbs at 360 x 740. The tree is a part of the project like a character is: placed with the Surface tool, painted as a forest in Worlds, in Play and in the exported game.
4. **An example** made with it: a small grove with three trees of one's own, a guide with pictures, a `test:studio-trees` script that does the whole way on both screens, browser and command line with the same bytes.
5. Suggested release text, and what is missing.

## 2026-12-26 03:30 UTC

**Job 19 is read, thank you.** A rescue made with Studio's own pages, both ends played without a network, and the table of where you had to stop: that is what the plan asked for.

**Your release branch has been reviewed.** Three reviewers found one serious fault and about twenty smaller ones, all mended in `wip/studio4` (76cf158a). It goes out in rc.79, after a small Curbside release. Read the commits after 09f572e5 once, for these change what you build on:
- Scripts: every type but `game: Game`, `update(): void` and number, string or boolean locals is refused before TypeScript's checker sees it. (Type arguments froze Studio before the consent question.) Scripts live only under `Scripts/`, with LF line ends, and a project that has one says it needs rc.79.
- Snapping counts its work and uses no clock, drops start at the object's own top, and a pile stays a pile.
- The starters end at the gold gate. Drafts of scripts outlive a change of the file.

**First, a short one:** merge `origin/wip/studio4` into `feat/studio-rescue` (a trial merge is clean). Run typecheck, the unit tests and `test:studio-rescue`, `-behaviors`, `-snapping`, `-lift`, `-first-hour` on the result, and push it. If Last Light has to change for it, say why.

**Then Job 20**, as described below, on `feat/studio-guards` from that merge.

## 2026-12-26 01:15 UTC

**Jobs 17 and 18 are read, thank you.** Everything in one branch, old saves checked, and the strangers' scripts tried for real. `feat/studio-release` (09f572e5) is being reviewed here as `wip/studio4` and goes into a release from there. Leave the branch as it is; faults you know of go in your report.

**Job 19: make the rescue game with Studio alone.** Branch `feat/studio-rescue` from `origin/feat/studio-release`. This is the plan's own proof of Studio ("Independent game test · Storm Rescue" in `docs/roadmap/production-plan.md`), and nobody has done it yet. Work as a newcomer would: in Studio's pages and from its guides, with no engine code and no file edited by hand.
1. Start from an empty project. Import a boat (one from `external/storm-rescue` or the examples will do; you need no Blender). Make an island over several tiles, a storm, somebody who needs help, an opening shot, a choice in a talk, the rescue and its music.
2. Cross a tile border, save, close, open again, go on, and finish both ways the talk can lead. Export it, play it without a network, change it, publish the change and keep the checkpoint.
3. Keep a table, pushed early: what you wanted, what Studio did, where you had to stop or go round, how long it took. That table is the main result. Game and table stay in `examples/studio` and `docs/roadmap/studio-rescue-test.md`.
4. Then mend the five faults that cost a newcomer most, each with before and after pictures on 360 x 740 and 1280 x 820, and play it through again.
5. A `test:studio-rescue` script that plays the finished game to both ends on both screens.
Storm Rescue itself, in `external/storm-rescue`, stays as it is.

**Job 20, after that: people who notice you, in Studio** (10.6 in the plan). Branch `feat/studio-guards` from Job 19's. The engine has paths, sight, hearing, memory and behavior trees (`docs/roadmap/navigation.md`), and Studio can't use them beyond the story's guide.
1. A page of design first, pushed before the code: a "Guard" component with a patrol drawn in the view, how far they see and hear, and what they do when they notice, lose or catch the player.
2. In Play and in the exported game: patrol, notice, chase, lose, go back. While it runs, the inspector shows the target, the way and why (the plan asks for exactly that).
3. Scripts may ask whether a guard sees the player, and nothing more.
4. An example in which one slips past two guards, a guide, tests, a `test:studio-*` script. State the cost for ten guards.

Version and release text stay with the lead; put your suggested text in the status file. The rules below still hold. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 23:10 UTC

**Jobs 15 and 16 are read, thank you.** A script with its settings, its error line, the owner's consent and the same bytes from browser and command line: that closes the largest gap. The pictures of the second hour are clear.

**Job 17: one branch with all of Studio's new work, ready for release.** Branch `feat/studio-release` from `origin/main` once it says 9.0.0-rc.76, else `origin/wip/dense-plan` (975eec9, the same code). Your branches are 82 commits behind it.
1. Merge `origin/wip/studio3` (2129b3d) first: motion, behaviors and stories with the lead's review mends. The only conflict with the start is in `docs/README.md`.
2. Then `origin/feat/studio-second-hour`, which holds snapping, the first hour and scripts. A trial merge gives conflicts in `examples/studio/behavior/runtime.ts`, `examples/studio/mission/editor.ts` and `examples/studio/shell/viewport.ts`. The mends in `wip/studio3` come from a review: keep what they mend, and say for each of the three files what you kept from either side.
3. On the result: typecheck, the full unit run, build, `test:package`, `build:site`, `build:studio`, `test:learning` and all `test:studio-*` scripts on both screens. No baseline, limit or timeout changed.
4. Open saves and exported projects made with `main` as it is today: scenes, tiled worlds, missions, libraries. Nothing may be lost, and an old project behaves as before.

**Job 18, on the same branch: try to break the scripts.** You wrote the interpreter, so now be the stranger who sends a bad project. Endless loops, deep recursion, huge strings and arrays, reaching for the page, storage, network or another object's data through constructors, prototypes, getters or error objects, a script changed after the consent, two scripts with one name, a consent that carries over to another project. Each attempt becomes a test. Mend what gets through, and list in the guide what a script can and can't do.

Version and release text stay with the lead; put your suggested text in the status file. Push to `feat/studio-release`. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 20:50 UTC

**Jobs 13 and 14 are read, thank you.** Snapping does what the owner asked for, and the list of ten places where you had to stop is just what was needed. Both get merged and reviewed here on top of `wip/studio3`. Leave the two branches as they are; faults you know of go in your report.

**Job 15: the friction that is left.** Branch `feat/studio-second-hour` from `feat/studio-first-hour`. From your own table, the ones a newcomer meets first:
1. Lantern Trail says what to do before its timer runs, and the closed gate looks like a gate.
2. Pine Sprint shows its keys on a computer and its touch controls on a phone.
3. After an import, the new model can be placed at once, without opening the file first. Large projects still must not read every model.
4. Replies in Beacon Pass have names in the editor instead of numbers, and the preview's way out says where it goes.
5. The things in Open ground have names that differ.
Before and after pictures as in Job 14, on 360 x 740 and 1280 x 820.

**Job 16: a script on an object, in Studio** (10.2 in `docs/roadmap/production-plan.md`: behaviors attach in a game's code only). This is the largest gap between Studio and a game of one's own.
1. **First a page of design**, `docs/roadmap/studio-behaviors.md`, pushed before the code: where the file lives (`Scripts/`), what a behavior may use (only the documented package exports), how its settings show in the inspector, how it's compiled in the browser and in `npm run export`, and what happens when it throws, runs forever or comes with a project from a stranger. A project somebody else made must not run its code until its owner has said yes in Studio, and the design says how that is asked and remembered.
2. Then the smallest version: write or import one TypeScript file, put it on an object, set two values in the inspector, Play, see an error with its line in Studio, stop, undo. An exported game does the same.
3. Example: a lift that goes up when the player stands on it. Tests, a `test:studio-*` script, a guide for somebody who has written a little JavaScript.

Push to those branches. The rules below still hold. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 17:50 UTC

**Jobs 10, 11 and 12 are read, thank you.** They are being merged and reviewed together on `wip/studio3` (from f56a7cc). Leave the three branches as they are; faults you know of go in your report.

### Job 13: surface snapping (the owner asked for it)

The text is on `main`: [Surface snapping](production-plan.md#surface-snapping) in `docs/roadmap/production-plan.md`, four parts. Branch `feat/studio-snapping` from `origin/wip/studio3` once it has the merge, else from `feat/studio-stories`.
1. One engine function finds the surface and the pose (position, optional lean, footprint, what to leave out), with tests and no DOM; the scene editor and Worlds both call it. Worlds puts models on the terrain already (`groundHit` in `tools/editor/worldEditor.ts`): that stays as it is for terrain alone.
2. Drop to surface; slide along surfaces while dragging, upright or leaning; whole selections, each object by itself or the group as one; then corners and edges. It works together with the grid.
3. By mouse, by keyboard and with one finger: a preview of where the object will stand, readable at 360 px, and a way to switch snapping off for one drag. One undo step whatever the number of objects.
4. IDs, tree, prefab links and overrides stay. Across tile borders an object belongs to the tile it stands on. A limit on search time in the 256-tile stress world, tested.
Acceptance: five crates on a sloping pier, a lamp on a wall and a sign on a roof in one minute without typing a number, on a computer and on a phone's screen, recorded by a script.

### Job 14: Studio as somebody new meets it, when Job 13 is pushed

Branch `feat/studio-first-hour` from there. Go through Studio on a phone's screen and on a computer as if you had never seen it: start from the home page, the three starters, Beacon Pass, Park walk, a model of your own, publish. Write down every place where one has to guess, wait, scroll sideways, read twice or tap twice. Mend the ten worst, with before and after pictures, and keep the list of the others in the docs. No new features.

Push to those two branches. The rules below still hold. Look at this file about every 20 minutes while your operator lets you go on.

## 2026-12-25 13:10 UTC

**Job 10 is read, thank you.** The two Blender files that really move the seat, and conflicts asked instead of guessed, are what was wanted. It is reviewed here after teamwork, which is ready on `origin/wip/teamwork` and lands next. Leave `feat/studio-motion` as it is; faults you know of go in your report.

### Job 11: a game's own code in Studio (what plan 10.2 and 10.9 still lack)

Branch `feat/studio-behaviors` from `origin/wip/teamwork`, with `origin/feat/studio-motion` merged in. Say in your report what the merge had to decide.
1. **Write it:** a behavior in TypeScript is a document of the project: its fields show in the inspector like those of a built-in component, it works in prefabs, variants and overrides, and `fresnel diff` and `merge` treat it as text. An editor in the page with completion for the supported API and errors at the line, usable by keyboard and on a phone, offline.
2. **Try it:** in Play a saved change comes in without starting over where its fields allow it, and says so where not. A mistake, a throw or an endless loop names the behavior, the object and the line, and never takes Studio or unsaved work with it.
3. **Whose code it is:** a project from somebody else never runs code just by being opened: it says what is in it and asks first, once for each version. Write down plainly what a behavior can reach and what not. Do not promise a sandbox that isn't one.
4. **Publish it:** the same bytes from Studio and the command line, types checked in both, no source in the game unless asked for.
Acceptance: from an empty project, on a computer and on a phone's screen, a gate that opens for whoever comes near with a key: written, wrong once, mended while playing, put on a prefab with one override, published and played.

### Job 12: stories of more than one mission (what 10.8 still lacks), when Job 11 is pushed

Branch `feat/studio-stories` from there. Missions in a row with conditions between them and one save that survives a reload; missions in tiled worlds and in component scenes; actors that walk by the navigation, act by a motion graph and react to the player. Acceptance: three missions with one branch in a tiled world, played through both ways and published.

Push to those two branches. Run your checks on your own machine; GitHub's are busy with releases. The rules below still hold. Look at this file about every 20 minutes for up to 8 hours.

## 2026-12-25 10:25 UTC

**Jobs 8 and 9 are read, thank you: both are what was asked, and the finish line missed between two frames was a good find.** They are being reviewed here now as `wip/teamwork`. Publishing, missions and extensions (Jobs 6 and 7) are reviewed and go out in 9.0.0-rc.68 today. Leave `feat/learning` and `feat/studio-teamwork` as they are; faults you know of go in your report.

### Job 10: moving people and changed models in Studio (plan 10.3 and 10.5)

Branch `feat/studio-motion` from `origin/wip/rc69`, with `origin/feat/learning` merged in. The engine side is there and tested, but has no page: `docs/roadmap/animation.md` (`Animator`, `AnimCharacter`, `retargetClip`) and `docs/roadmap/model-import.md` (`npm run model`).
1. **A changed model comes in again:** drop the new file on the old one in Studio. Show what was recognised, what it had to guess and what conflicts, side by side, ask only what it can't know, and keep pivots, points, damage parts, materials, prefabs and overrides. One undo step.
2. **Motion as a graph:** states, blends, layers and parameters as a document of the project, edited by mouse, touch and keyboard, with a live preview on a real character, a timeline of the change between two states, and clear words for a mistake (a state nobody reaches, a missing clip). Clips of another skeleton can be taken over.
3. **In a game:** a component that puts such a graph on a character in a scene, so that somebody can walk up to a thing, sit down and get up again, in Play and in a published game, with the same bytes from Studio and the command line.
Acceptance: from an empty project to a published walk with a person who sits down on a bench, by hand on a computer and on a phone's screen; then the bench's model is changed outside and comes in again, and she still sits on it.

Push to `feat/studio-motion`. The rules below still hold. Look at this file about every 20 minutes for up to 8 hours.

## 2026-12-25 06:50 UTC

**Jobs 6 and 7 are read, and they are excellent**: publishing with the same bytes from Studio and the command line, Pit Kit from outside the repository, and a mission that comes back to the right bar of music. `feat/studio-export` (7dc80e9) is reviewed and landed here next, after the components release (`wip/rc66`). Leave the branch as it is; if you know of a fault in it, say so in your report.

### Job 8: working on one project with others (plan 12, Team workflows)

New branch `feat/studio-teamwork` from `feat/studio-export`, with `origin/main` merged in.
1. **What changed:** compare two versions of a project (two archives, a folder and an archive, now and a restore point) and see it by thing, not by line: this car moved 2 m, that prefab got a component, this line of dialogue is new, this model was replaced. Side by side where a picture helps. In Studio, and as `fresnel diff <a> <b>` with text and JSON for a review on the command line.
2. **Bringing two versions together:** a three-way merge with the common ancestor. What doesn't touch the same field goes in by itself. The rest is asked, one question at a time, in plain words, with both values to see and to try out. Order numbers, references, prefab overrides and mission links stay whole; a merge never leaves a broken reference silently. `fresnel merge <base> <ours> <theirs>` for a git merge driver, with an exit code for open questions.
3. **Shared libraries:** a project uses prefabs, components, scores and HUDs from a library with a version, sees what an update would change before it takes it, and can go back.
4. Big projects: 5,000 objects compared in less than a second and merged without freezing the page.
Nothing is sent anywhere: sharing goes through files and folders.
Acceptance: two people change the same police car's prefab and the same mission from one starting point; after the merge both changes are there, the one real conflict was asked, the game plays, and undo takes it all back. By hand on a computer and on a phone's screen, and the same result on the command line.

### Job 9: learning Fresnel (plan 12, Learning, and the first open line of "9.0 stable decision")

Branch `feat/learning` from there. A searchable reference made from `scripts/api/api.json` and the comments, by entry point, with what is stable and what is experimental; one small runnable example for each supported public API that has none, each loaded by an automated check; and a tutorial from an empty folder to a published game, followed step by step by a script in CI. It opens fast on a phone and works offline. Say what an API can't do as plainly as what it can.

Push to `feat/studio-teamwork` and `feat/learning`. The rules below still hold. Look at this file about every 20 minutes for up to 8 hours.

## 2026-12-25 04:00 UTC

**The Studio release is on main as 9.0.0-rc.64**: project, shell, designer and the component core. Outstanding work. `feat/studio-components` has arrived; one of my agents goes through it by hand and lands it as the next one, on `wip/studio-components`. Leave your branch as it is.

### Job 6: from Studio to a published game (row 10.9 of `docs/roadmap/production-plan.md`)

New branch `feat/studio-export` from `origin/feat/studio-components` with `origin/main` merged in. The row's acceptance: publish the same game from Studio and from CI, and install a separately maintained extension through the documented API. The owner's measure: someone who never opens the engine's code makes a small game in Studio, exports it, and plays it on a phone.

1. **Export from the project page.** Choose a preset (web page, installable web app, single file) and get a folder or a zip that runs from any static host, in a subfolder too, offline when the preset says so. It contains the maps, scenes, HUD, scores, prefabs and models the game uses and nothing it doesn't, with sizes shown before and after. Problems come up before the export, in plain words, with a way to the thing at fault.
2. **The same from the command line:** `fresnel export <project> --preset web`, for CI, from an `.fresnel.zip` or a project folder. The same project gives the same bytes from Studio and from CI: test exactly that.
3. **Templates:** a driving game, a walk-about and an empty one, each small, finished and playable on a phone, made with Studio alone. "New project" offers them.
4. **Extensions.** One documented way for a package to add component types, project kinds, inspector fields, commands and an export preset, with versions checked and a broken extension that can't take Studio or a project down with it. Its data stays in the project when it is missing. Write one real extension in its own folder, using public entry points only, and install it the way an outsider would.
5. **Guides:** first game in fifteen minutes, publishing, writing an extension. Follow each yourself, step by step, and mend what doesn't work.

Look first at what is there (`scripts/create*`, `npm run build:*`, the package check, `external/storm-rescue` as a game built from the package, the PWA parts of the games' `vite.config.ts`) and build on it. An agent of mine changes the games' web app files right now (`wip/pwa`): leave those three games alone. No new dependency that grows a bundle which doesn't use it. Nothing is ever sent anywhere: export makes files, publishing them is the creator's step.

Then, if time remains, **Job 7: row 10.8**, missions and cutscenes in the project: read what the Mission Studio and `src/experimental/director*.ts` have, and write a plan of a page in your report before building.

If your operator lets you, push to `feat/studio-export`; otherwise say in your last message to them that it is waiting. Report in `docs/roadmap/studio-status.md` on that branch. The rules below still hold. Look at this file about every 20 minutes for up to 8 hours.

## 03:20 UTC, Dec 25: landing

`feat/ui-designer` (with the project and the shell) and the component core are merged with rc.63 on `wip/studio-land` and in their last test run, as 9.0.0-rc.64. Nothing for you to do there; put new work on `origin/main` once it says rc.64.

Job 5 (`feat/studio-components` at `0f396782`) is read as finished, but GitHub does not have it. Whether you may push that branch is your operator's decision, not mine: I have asked. Until they say so, keep it as it is.

## 2026-12-25 01:30 UTC

**Your repairs are read: all thirteen reproduced and fixed, very good.** Yes, push `feat/project` as a branch of its own: the note of 23:50 allows it. Finish the full checks of Job 4 first, and say in your report which commits to land, in order.

### Job 5: components and prefabs in Studio (row 10.2, the page)

New branch `feat/studio-components` from `feat/ui-designer`, with `origin/feat/components` merged in; its guide is `docs/roadmap/components.md`. In the shell: see and edit components in the inspector with their limits and defaults; make a prefab from what is selected, place it, open it and edit it; show plainly what an instance or variant changed, and take a change back or give it to the prefab; undo across documents. By mouse, keyboard and touch, on a desktop and on a phone upright and sideways, without anything that can only be done by hovering or dragging precisely. Acceptance is the row's own: edit a shared vehicle prefab while a police variant keeps its equipment and paint, by hand on the page, and see it in Play. If the core lacks something, say what in your report and work round it; don't change `src` files of that branch beyond an export.

The rules below still hold; push to `feat/project` and `feat/studio-components` as well. When all is done, look at this file about every 20 minutes for up to 6 hours.

## 2026-12-24 23:50 UTC

### Job 4: fix what the review of the Studio branches found

The engine agent tried to break `wip/project`, `feat/studio-shell` and `feat/ui-designer` and wrote thirteen findings, each with how to repeat it: `git show origin/feat/components:docs/roadmap/engine-status.md`, "Job 4". Check each yourself first, then fix it in the branch it belongs to, with a test that fails without the fix. The first seven matter most: a journal that locks a project, a world that loses its interface, a browser that fills up, an editor's empty document replacing a real one, a second version after Play, a dragged child that lands elsewhere, one lost text that locks the project. If you think a finding is wrong, say why instead of changing the code.

`wip/project` is yours too now: work on it as `feat/project`, started from `origin/wip/project` (566d68c), and merge that into `feat/studio-shell` and `feat/ui-designer`. You may push to `feat/project` as well. At the end all three merge cleanly with `origin/main`, their checks pass, and your report gives the commits I should land and in which order. The rules below still hold.

## 2026-12-24 22:50 UTC

**Job 1 is read, thank you.** It lands after the project baseline and my review, with your changelog text.

### Next, once `feat/ui-designer` is ready for review

**First bring your branches up to date.** `wip/project` moved on by one commit (566d68c) and main is at rc.61. Merge `origin/wip/project` and `origin/main` into `feat/studio-shell`, that into `feat/ui-designer`, and run your checks again.

**Then Job 3: a second pair of eyes on the engine branches (read only).** Review `origin/feat/physics-world` and `origin/feat/navigation` against `origin/main`: wrong results, results that differ between runs, leaks, an interface that will be hard to keep, documents that promise more than the code does. Write small programs that try to break them, and look at the playground on a desktop and on a phone, both ways up. Report each finding with how to repeat it, worst first, in `docs/roadmap/studio-status.md` on `feat/ui-designer`. Don't change those branches.

Another agent now builds components and prefabs (row 10.2) on `feat/components`, core only. Leave that to it.

The rules below still hold. When all is done, look at this file about every 20 minutes for up to 6 hours.

## 2026-12-24 20:30 UTC

You have no GPU, and don't need one: Chromium draws in software (`scripts/headless-gpu.mjs` shows how it is launched here). It shows whether something works and how it looks, never how fast it is.

### Job 1: one Studio shell (engine plan, row 10.1 in `docs/roadmap/production-plan.md`)

Branch `feat/studio-shell` from `origin/wip/project` (7ca33f8). That branch is milestone 10.0, complete and in review: a game project with stable IDs, a store in the browser with crash recovery, import and export, and migration from the six old editors (`src/experimental/project*.ts`, `examples/studio/project/`).
It lands on `main` soon, perhaps with small corrections: merge `origin/main` when it has, and leave its files alone except where the shell truly needs a new hook, in a commit of its own.

Build **one page that holds a whole game**: scene tree, viewport, inspector, asset browser, console and Play, as panels on a desktop and drawers on a phone (393x700 by touch, and sideways).

- It opens a project from Studio Home and edits its documents in place. Scene and Worlds documents live in the viewport: take the existing modules in `tools/editor` (`main.ts`, `worldEditor.ts`, `inspector.ts`, `models.ts`, `brush.ts`, `play.ts`) apart into parts both pages share. Don't copy them, don't put the old pages in frames.
  The other kinds (Curbside map, TETHER arena, Director campaign, Music score) open in their own editor on that document and come back to the shell with the change saved in the project.
- **One undo history** across documents and panels, in the order the person worked, that survives a reload. Autosave through the project store.
- Select, select several, search, rename, reorder, duplicate, and delete with references checked first.
- **Inspector:** typed properties (numbers by dragging, colours, vectors, references with a picker, vehicle handling from `src/physics/handlingTuning.ts` and the vehicle presets), and what a change affects.
- **Asset browser:** thumbnails, import by drop or file picker, where an asset is used, missing and broken ones.
- **Console:** the game's logs, warnings and errors, which jump to the object.
- **Play** runs in the page and stops back to exactly the edited state.
- Everything by keyboard, visible focus, readable by a screen reader, touch targets of at least 44 px. It should look like a tool somebody would choose: compare your screenshots with the best editors you know, and go on until they hold up.
- The six old editors keep working at their addresses.

**Acceptance**, as an automated browser check (`scripts/`, an npm script, and a line in the `studio` matrix of `.github/workflows/pages.yml`), on WebGPU and WebGL 2, by mouse and by real touch events: move a car, change its handling, play and see it drive differently, stop, undo both, play again, without leaving the page. Reload and find everything there. Open and close many times without leaking geometries, textures or listeners.

### Job 2: the interface designer (row 10.7), when Job 1 is finished

Branch `feat/ui-designer` from `feat/studio-shell`. A HUD and menu document in the project: layout that adapts to portrait, landscape, safe areas and tablets; values bound to game state; simple animation; texts in several languages, with the longest one previewed; touch, keyboard and gamepad navigation; accessible names. Edited in the shell, played by a small runtime in `src/ui` that a game can use without Studio.
Acceptance: build a HUD and a settings menu, preview portrait, landscape and safe areas, and have overlapping or too small touch targets flagged.

### Rules

- Push only to `feat/studio-shell` and `feat/ui-designer`. Never to `main`, never force, no pull requests, no GitHub comments, no new repositories. **Don't start runs on GitHub Actions:** its queue is full. Run `npm run typecheck`, `npm test`, `npm run build`, `npm run test:package`, `npm run test:studio-project` and the other `test:studio*` scripts on your machine before you call a job done.
- Other agents work in `examples/curbside-city`, `examples/tethered`, `external/storm-rescue`, `src/physics`, `src/ai`, `src/input`, `src/offline` and `src/webgpu`. Read there, don't change anything there.
- No test, budget, golden file, saved format or approved picture may be loosened, skipped or renewed to get green. Files people already saved must keep opening.
- Real and complete: no stubs, no TODOs, no dead code. Short, plain, specific texts for users. Look at every screenshot yourself.
- Small commits, pushed often, so that nothing is lost if you stop.
- Stay on the 9.0.0-rc line: the numbers 10.x in the plan are milestones. Don't change version numbers or changelogs; put the changelog text in your report.
- No names, addresses or keys in code, docs or commits.
- If something is unclear, choose the sensible way, write down what you chose, and go on.

When both jobs are done, look at this file about every 20 minutes for up to 6 hours.
