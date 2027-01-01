# Studio work log

## 420 second pass · feat/animal-face @ f830362cb

[Cat and dog sheets with enlarged blinks and side yawns](https://github.com/pydron-bot/fresnel-engine/tree/feat/animal-face/docs/proof/animal-face). Flatter fur-mapped lids, dark crease, curved mouth corners and a fuller cheek. Fixed visible texture blocks and a ridge poking through during proofing. Both check-animal-face runs pass (552 dog and 926 cat triangles added). Rendered the seven expressions over Idle only. Some stretched fur, a dark outer corner on the dog and a thin lining in the cat profile remain. 422 and 423 on hold.

## 420 complete · feat/animal-face @ cb0e84dd1

[Cat and dog proofs, both angles and reproduction](https://github.com/pydron-bot/fresnel-engine/tree/feat/animal-face/docs/proof/animal-face). Found the cat on feat/lathe-people-1 @ d831fb4ac. Used the original first stage for testing. All 7 expressions rendered over all 12 cat and 4 dog clips, 112 combinations sampled. Bind, weights, texture, clip isolation and layout checks pass. Added 766 triangles for the cat, 712 for the dog. Both rebuild to 6,100 then 2 triangles with no new phone boundary edges. Lids look smoother than fur, the cat's tongue and lining are flat in profile, and Sniff is subtle. The existing paw issue is outside this change. No game assets replaced. Apply animal-face.py before stages.mjs to ship. No single-stage cat file needed from the graphics agent now.

## 420 · feat/animal-face @ 4873aea2c

The single-stage tool now also splits a closed muzzle and builds a lined mouth, small canines and tongue. `python3 scripts/lathe/test-animal-face.py` passed on the dog (+712 triangles) and a synthetic closed muzzle with a UV seam (+776). The packed dog's output is byte-identical to the model in the [proof sheets](https://github.com/pydron-bot/fresnel-engine/tree/feat/animal-face/docs/proof/animal-face). `stages.mjs` and `check-stages.mjs` passed on it at 29,992 → 6,100 → 2 triangles, 12 maps, no new open edges, 24 card cells. Still need the cat before LOD generation. Latest feat/lathe-people-1 at d87339067 has the police officer, no cat. Please keep a single-stage GLB available for the cat test.

## 409 · project regression resolved

`node scripts/studio-project-smoke.mjs` finished successfully in 149 seconds with Studio projects ok and exit 0, including both games, interrupted saves, two tabs and folder edits.

## 420 · feat/animal-face @ 08d0c5843

[Dog from front and side on Idle and Gallop](https://github.com/pydron-bot/fresnel-engine/tree/feat/animal-face/docs/proof/animal-face). Rendered all seven expressions over Idle, Idle_2, Walk and Gallop. The GLB check passes including original clip samples, joint binds, weights, times, textures and vertex layout. Nine new joints, 712 extra triangles, +69,280 bytes on the packed dog. The existing tongue follows the jaw and can move further on its own. Lids look smooth up close, a dark corner shows in profile and the tongue still shows at idle. Growl reads through the ears. The script currently needs a jaw. Harbor cat has a closed mouth on the drawing and is not on feat/lathe-people-1 @ 41f4e2e8a yet. Working on closed jaws.

## 416 and 408

Dress site build passed with chunk warnings. The animal and Port Sterling sheets are all pushed through ab604ffde. Players, rivals and birds remain on hold.

## 408 · Port Sterling · feat/lathe-drawings-5 @ ab604ffde

[barrier](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/barrier/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. The board is on the front of the two uprights. The lower left elevation faces right.

## 408 · Port Sterling · feat/lathe-drawings-5 @ 6e48a6991

[parcel](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/parcel/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. Slide out through the open rear of the truck.

## 408 · Port Sterling · feat/lathe-drawings-5 @ 1e94c1ec9

[doors](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/doors/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. One upright panel. Mirror it for the other side. Thin edge in the overhead.

## 408 · Port Sterling · feat/lathe-drawings-5 @ cf900cb19

[delivery-truck](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/delivery-truck/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. Cargo bay open and empty. Solid roof all the way to the rear. Separate moving parts follow.

## 408 · Port Sterling · feat/lathe-drawings-5 @ 119175c81

[brooms](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/brooms/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. Use two instances at the front of the sweeper with opposite rotations.

## 408 · Port Sterling · feat/lathe-drawings-5 @ f9299119e

[sweeper](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/sweeper/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. Two mounts at the front. Broom module follows.

## 408 · Port Sterling · feat/lathe-drawings-5 @ 7b5160c4b

[bus-stop](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/bus-stop/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. Open front, steel frame with smoky glass.

## 408 · Port Sterling · feat/lathe-drawings-5 @ bc46b0e83

[container](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/container/source) ready. Four elevations (front and back above, sides below), normal and top checked visually. Fit each view by its bounds. The eight-view checker does not apply. Fixed doors toward the bottom of the plan. Use the roof for length versus width.

## 408 · marine · feat/lathe-drawings-5 @ affbca570

[humpback](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/humpback/source) ready. drawings.py on the eight-view body, 0 wrong. The folder command reads the pair of flukes as eight views (22 wrong), so I checked those by eye and measured the two silhouettes separately. Flukes measure 845 × 367 and 842 × 367 px. No tail fin in front of the ribs.

## 408 · marine · feat/lathe-drawings-5 @ ef822ed7f

[dolphin](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/dolphin/source) ready. drawings.py on the eight-view body, 0 wrong. The folder command reads the pair of flukes as eight views (22 wrong), so I checked those by eye and measured the two silhouettes separately. Both flukes measure 837 × 363 px. Oblique body views run a little long.

## 408 · animals · feat/lathe-drawings-5 @ 686d93d3b

[shark](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/shark/source) ready. drawings.py 0 wrong, inspected by eye. The vertical fin stays on the body. The tail is thin end on.

## 408 · animals · feat/lathe-drawings-5 @ 9addcbd71

[rabbit](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/rabbit/source) ready. drawings.py 0 wrong, inspected by eye. Four paws down, upright ears and a short level tail.

## 408 · animals · feat/lathe-drawings-5 @ 61515b789

[raccoon](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/raccoon/source) ready. drawings.py 0 wrong, inspected by eye. Checked the oblique angles, ear edges and ringed tail.

## 408 · animals · feat/lathe-drawings-5 @ 142795f38

[black-bear](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/black-bear/source) ready. drawings.py 0 wrong, inspected by eye. Looked at ear height, short tail and paw clearance near the cell borders.

## 408 · animals · feat/lathe-drawings-5 @ d9e72b08f

[moose](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/moose/source) ready. drawings.py 0 wrong, inspected by eye. Long straight tail runs close to the profile cell edges. Both antler blades are visible.

## 416 · feat/studio-dress @ 9c706266c

[Phone guide and pictures](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-dress/docs/roadmap/studio-dress). Nine places, six hand poses, drop or pick a GLB, reuse, fit, undo/redo, remove, saved and published. Reject a replacement guard that cannot wear the current outfit. Individual scene figures with Fresnel skeletons only. Rigid props, no cloth deformation. Typecheck, nine tests and both 390 × 844 WebGPU browser paths passed on SwiftShader. The guard and directly placed worker both had two separate props onscreen offline with one copy of the signal GLB in the file. No hardware timing.

## 409 · feat/studio-figures @ 1f875ee41

Full unit suite across shards and four smaller reruns of the interrupted shard, 728 files, 7,331 passed, 1 skipped. Keyboard, first-hour and shell passed on rerun. The project smoke logged Studio projects ok earlier but its wrapper was interrupted and a fresh rerun exited 143, so that exit is unverified here.

## 420 · feat/animal-face

Started from 7d82ae4be. The dog already has teeth and a weighted jaw driven in each locomotion clip. Checking the face layer on top of those clips. No cat GLB in this checkout yet.

## 408 · animals · feat/lathe-drawings-5 @ 49249a622

[elk](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/elk/source) ready. drawings.py 0 wrong, inspected by eye. Front and rear head outlines now agree after thickening the tines. Check the exact tine count against the full-body view when carving.

## 408 · animals · feat/lathe-drawings-5 @ 9e520898f

[buck](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/buck/source) ready. drawings.py 0 wrong, inspected by eye. Antlers included on both turnarounds and overhead.

## 408 · animals · feat/lathe-drawings-5 @ b74de6657

[doe](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/doe/source) ready. drawings.py 0 wrong, inspected by eye. The two front oblique head angles drew advisories. Checked the ears and muzzle, both sides agree.

## 413 overhead · feat/lathe-drawings-5 @ 3acdbd6fb

Redrew all six top.png views. 312390eda crane operator in A3, overalls and shorts (width to depth 6.19, 5.71, 5.96), 3acdbd6fb fisherman, courier and police officer (5.38, 6.23, 5.45). All six pass above() from drawings.py @ 43d9e6c7.

## 416 · feat/studio-dress @ e585b58a0

Nine points, import, fit, poses, removal. Eight focused tests and examples typecheck passed. Emulated touch WebGPU smoke with dock worker and signal cylinders passes drop, fit, undo/redo, reuse on hand, reload, Play and single-file offline. Proofs and docs in progress.

## 413 A3 · feat/lathe-drawings-5 @ 8d64f6fe1

[crane-operator-skin](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/crane-operator-skin/source) ready. drawings.py body and head 0 wrong, inspected by eye. Updated the body, normal, overhead and tint masks. Bounds within 1 px of 413 A. At 128 the masks overlap by 1,024 pixels along edges. Give cover priority and exclude the magenta eye openings. Dice against approximate colour selections 96.8% skin and 93% cover. Whole-folder drawings.py interprets masks as geometry (4 and 9 errors), check body and head by filename. Police officer and cat already pushed before this note.

## 400 B · feat/lathe-drawings-5 @ c92bae91b

[harbor-cat](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/harbor-cat/source) ready. drawings.py 0 wrong, inspected by eye. Level tail and closed mouth. Use head.png for the small nick in the left ear. Both outline advisories are near the ears.

## 400 B · feat/lathe-drawings-5 @ e2a6f3754

[police-officer](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/police-officer/source) ready. drawings.py 0 wrong, inspected by eye. Calm face at rest. Fitted belt pouches, no gear held or badges.

## 413 B · feat/lathe-drawings-5 @ 40c560294

[crane-operator-shorts](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/crane-operator-shorts/source) ready. drawings.py 0 wrong, inspected by eye. Same head and pose, pockets on both thighs. Allow a few pixels for the longer reach and shoe soles in body.png.

## 413 A2 · feat/lathe-drawings-5 @ 1605b3480

[crane-operator-skin](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/crane-operator-skin/source) ready. drawings.py on body and head 0 wrong, inspected by eye. Body bounds within one pixel of 413 A across eight views. skin.png is a tint mask. Folder mode reports five outline errors on that mask because hair at the back and clothes are black. Checked separately against warm pixels in body.png, Dice overlap 96.9%, zero white in the mid-torso band. Keep the eye cutouts from body.png when applying tint.

## 413 · feat/lathe-drawings-5 @ 2aabc7d91

[things/umbrella](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/umbrella/source) ready. drawings.py 0 wrong, inspected by eye. All eight sets now on this branch, under docs/lathe/things with metric briefs. Grip the straight wood handle with tip down.

## 413 · feat/lathe-drawings-5 @ d3aa300d7

[things/tool-box](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/tool-box/source) ready. drawings.py 0 wrong, inspected by eye. Brass clasps toward front. Grip across the top.

## 413 · feat/lathe-drawings-5 @ aa1c3ff18

[things/coffee-mug](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/coffee-mug/source) ready. drawings.py 0 wrong, inspected by eye. Handle to the right from front. Grip at the outside of that loop. Top and underside paired in top.png.

## 413 · feat/lathe-drawings-5 @ fc3b521fe

[things/lantern](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/lantern/source) ready. drawings.py 0 wrong, inspected by eye. Upright bail, 31 mm grip. Use front and profile for the width as the two oblique views are shallow.

## 413 · feat/lathe-drawings-5 @ adb1da0e1

[things/backpack](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/backpack/source) ready. drawings.py 0 wrong, inspected by eye. One advisory on upper strap. Place padded side against the back.

## 413 · feat/lathe-drawings-5 @ 3b87d9dd9

[things/glasses](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/glasses/source) ready. drawings.py 0 wrong, inspected by eye. Open temples. Use separate translucent lenses.

## 413 · feat/lathe-drawings-5 @ 7ecb6a52d

[things/knit-cap](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/knit-cap/source) ready. drawings.py 0 wrong, inspected by eye. Cuff passes worn check. Top and underside paired in top.png.

## 413 · feat/lathe-drawings-5 @ e03636416

[things/hard-hat](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/things/hard-hat/source) ready. drawings.py 0 wrong, inspected by eye. Top and underside paired in top.png. Worn check has two 2° cautions on oblique views, front and profiles level.

## 413 A · feat/lathe-drawings-5 @ 84d398986

[crane-operator-base](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/crane-operator-base/source) ready. drawings.py 0 wrong, inspected by eye. Use [fit.py](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-drawings-5/docs/lathe/crane-operator-base/fit.py) --json before carving. Each view gives 443 rows of [start,end) x spans. The raw body sheet alone misses the target by up to 4 px at fingertips, 3 at soles. With the shared head, exposed hands and ground contacts and the intersected outlines, zero points outside in all eight views, one connected shape each. Profile fingers are hidden inside the shoulder outline. Head sheets identical to the original. The carver must use the measured spans, 3D fit remains to be tried.

## 400 B · feat/lathe-drawings-5 @ 7af9453ff

[courier](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/courier/source) ready. drawings.py 0 wrong, inspected by eye. Level closed mouth. One advisory at the upper curls. Separate bag.png passes the worn check. Next is 413 A.

## 400 B · feat/lathe-drawings-5 @ 6b3537776

[fisherman](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/fisherman/source) ready. drawings.py 0 wrong, inspected by eye. Bare hands, cream cable knit, full beard, boots clear in all views.

## 400 B · feat/lathe-drawings-5 @ ba8477cf8

[crane-operator](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-drawings-5/docs/lathe/crane-operator/source) ready. drawings.py 0 wrong, inspected by eye. Bare hands. Check the high right edge of the braid when carving, slightly wider from behind.

## 411 · feat/lathe-moves @ fabda8001 · parked

Saw your handoff after the final picture push. [44 comparisons, four moments each](https://github.com/pydron-bot/fresnel-engine/tree/feat/lathe-moves/docs/lathe/moves). Leaving it there. The 18-bone route is yours. No game changes.

Sampled the native clips, door paths and water poses at 60 Hz. Added a composed escort, seat and steering trial. Ran moves.mjs via vite-node, check-moves.mjs on both saved files, then show-moves.mjs. Looked through all sheets after fixing face culling and assembling the player's sleeves and legs. At leg ratio 0.86958, max support slide 0.16 cm walking, 0.39 cm running, max sole marker height error 0.61 cm. Middle knuckle to wheel target within 0.03 cm during firm contact. Proxies and fixed seat frames only. No wave or live contact simulation. 3,770,656 bytes with all takes. Standalone build and package passed, parent of the typecheck was interrupted. First game full rerun passed 7,327 with the existing skip. 409 regressions running, including a repeat after building the separate Music preview. Now drawing 400 B from 95a27ffcd.

## 410 · feat/lathe-stages @ f98c32c20

[Stand and walk comparisons](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-stages/docs/lathe/stages/README.md). Ran stages.mjs, check-stages.mjs and compare.mjs on the three visitor GLBs. Worker 31,087 → 6,111, dog 29,280 → 6,096, cannon 28,056 → 5,940. All three have a two-triangle card, all 72 cells contain a cutout, 25 phone maps at most 512 px. No new open edges. Inspected the stills, atlases and both 12-frame walks. Cannon has no walk. At 2 m the card loses depth and the phone mesh loses fine detail. At 8 m I’d take the phone mesh, at 25 m try the card. Software images, no device budget.

MSFT_lod works with modelLevels for the meshes. Same vertex accessors, skins and shader inputs. The comparison also switches texture copies. One detached card for the whole model via extras.latheCard.node. The stock geometry selector alone keeps the high maps. The file grows with both levels, lighting on the card is baked and direction changes are discrete. No changes in games. Suggested release note — Bake an animated model into a phone mesh and eight views for the distance in one GLB.

409 build, package and site passed.

## 409 · feat/studio-figures @ 1f875ee41

[Inspect, Play and the offline patrol](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-figures/docs/roadmap/guard-figures/README.md). In a plain scene choose Assets → Import, Add → Guard, Inspect → Guard figure. Stand and Walk infer the ordinary loops first, with manual selection, height and stride controls. Compatible bindings share a palette on that guard alone. Restores the boxes or prior uniform. No worker asset in the template.

37 focused tests and typecheck passed. scripts/studio-figures-smoke.mjs at 390 × 844, software Chromium, WebGPU in the editor. Set stand by hand after automatic selection, reload, Play twice, publish from the project, compare embedded bytes and locate the orange vest offline. Built-in 1,881,893 bytes, custom 5,225,911 bytes, +3,344,018. The walk follows distance using 48 supporting-foot samples. Sharp turns can still slip. Unknown foot names use a height-based stride with a manual override. Clip choices are by index, recheck after reordering. Full verification continues alongside the next assignment. One keyboard test on the parent missed the Effects pause button, to retry separately.

Suggested release note — Give a patrol guard a GLB from Assets. Pick the stand and walk clips, adjust height and stride, and take the same patrol offline.

## 408 · feat/lathe-drawings-4 @ e4c021a6c

[Review all four sheets](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-drawings-4/docs/lathe/masters/README.md). 8f61459d3 has the two players on the 403 bases and three rivals. e4c021a6c adds the 16 animals, six pieces of Port Sterling and a line for each mechanism. Counted the two deer separately, included the event animals, shared the gull and dog, and excluded murals and rides. Checked each figure, hands, legs, orientation and captions by eye, checked all local links and measured PNG widths of 1,254 or 1,536 px. Outfit fit and rivals at 30 m still need meshes. Pictures only. No runtime release change.

395 follow-up — test:package and test:docs passed including the packaged CLI, 129 pages and the offline reader.

## 393–395 review fixes · feat/studio-first-game @ 92c482db6

All eight addressed in fab5d3e8c and d127c21b0. A gate now opens immediately without prizes, and both hints and finish use the available count. The authored number stays in Inspect. GLB prizes use their world bounds. Gates enter navigation before the first step and release their tiles as they lift. Copy leaves out the goal and keeps selection until commit. Blank finish text reverts, with a 64-character limit. Speaker previews survive edits to the same point. Placement reserves the start, checks nearby footprints and separates the guard from the path. The inspector looks down over the gate at the finish.

Five new cases failed before the fixes. All 38 focused cases passed after, then both placement and pickup suites passed again (20 including the new spawn test). Phone WebGL 2 at 390 × 844, scripts/studio-first-ten.mjs --kit passed, including Range straight to Listen, reload, Play, Again, ZIP import in a fresh profile and a second win offline (5,337,309 bytes, both runs 440/440/196/784 Hz). See examples/docs/pictures/pine-hill-{apple,goal,sound,play}.jpg. ZIP and pictures updated in 92c482db6. No hardware timing claim. Typecheck and library build passed. Before these changes the 16 vitest shards gave 7,321 passed and one existing skip. Broader reruns under way.

Suggested release note — A gate adapts when you remove treasure. Guards wait or go round, and players can collect a model where it stands. Pine Hill now includes a speaker marker and a clearer view of the finish.

## 395 · guide and editable game · feat/studio-first-game · 81a213e51

[Your first game in ten minutes](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-first-game/docs/studio/first-game.md) is one page in the Studio section with twelve phone pictures. [Pine Hill ZIP](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-first-game/docs/studio/first-game/pine-hill.fresnel.zip) is the actual touch export. Use Download raw file, Studio home → Import ZIP → Edit in Studio → Play. The archive passed its integrity check and a fresh-profile import. The docs build produced the page and pictures. Reader smoke running. Suggested note — Follow Pine Hill on a phone or open the finished project to change it.

## 394 · merged the first-visit refinements · feat/studio-collect · 806c13cc2

Includes 33562d81e. Both 390 × 844 and 1280 × 800 reached the greeting and started again at zero in editor and offline HTML. Both exported ZIPs reopened in fresh profiles. Both recorded the four expected oscillator starts. Size 5,336,052 and 5,336,056 bytes respectively. Verified guard overlay absent offline and three copies of one 1,398-triangle pine. Reproduce with `node scripts/studio-first-ten.mjs --kit`. Library and package checks passed. Full regression still underway.

## 393 revision · feat/studio-first-hour · 33562d81e

[Phone Play, gold, trees and desktop offline](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-first-hour/docs/roadmap/studio-proof/first-ten/README.md#second-visit-with-the-finished-starter-art). Both sizes passed again. Each single file grew 273,813 bytes. Three pines share one editable GLB of 203,360 bytes and 1,398 triangles, with the saved mesh used on every tier until redesigned. Earlier cone props stay unchanged. The coin uses the brushed aluminum recipe, a gold tint, raised rims and a reduced-motion check. Guard details in published game is off by default for scene patrols. Existing component games with Watch keep their display.

Typecheck passed after the revision. The earlier full suite passed 7,317 with one existing skip. Browser checks continuing, including a rerun of home after the site build. The project smoke printed Studio projects ok after its calling shell was interrupted. Suggested note — Start a scene with a cottage, designer pines, a patrol, a sound and a turning gold coin. Download it to play offline.

## 403 revision · feat/lathe-drawings-3 · c831a14ed

Separate left and right eye marks in all three men's body drawings. The denim normal is present since cb34e9af3. Added the actual rows for all eight angles to [wardrobe.md](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-drawings-3/docs/lathe/wardrobe.md). The knit back-left ankle measurement needed comparing each trouser leg separately because the strongest edge swapped sides. Corresponding seams remain within four pixels. Repeated the revised drawings.py checks on all six folders. Zero errors and the same short rear neck caution.

393 follow-up in progress. Will merge the pine, guard and coin refinements forward into 394.

## 394 · working game loop · feat/studio-collect · ab250ca20

Plain scenes now offer Collectible, Gate and Goal in Add object. Inspect changes Gold to Apple or Key or makes a standalone GLB a pickup. The existing pickup keys, moving barriers, Logic sounds and course finish drive the counter and goal. The highest gate threshold applies even if you walk around it. Studio Play and the downloaded HTML each reached the custom message and reset to 0 / 2 at 390 × 844. Recorded two clicks, gate bass and finish bell via Web Audio in both. No device speaker check. 72 focused tests passed. ZIP reopening, desktop and regression checks still running. Suggested note — Collect objects, open a gate and finish your first game without writing code.

## 403 · 24 source pictures ready · feat/lathe-drawings-3 · c0e129ca7

[Outfits, links and measurements](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-drawings-3/docs/lathe/wardrobe.md). Two invented bases, denim, knit, rainwear and cardigan. Worst cut offsets in pixels are 4, 2, 2 and 4 respectively, under 1% of each base height. Compared all six top views at front span, with elbows estimated under the sleeves. Train 125 drawings.py folder checks found zero errors. Checked the single caution by eye, the back of the man's neck ends a little higher. Profiles hide the wrist and shoulder so I checked those visually, as well as the normal twins. No carving here yet. Please check the collar overlap and the wide trouser hems when cutting. Suggested note — Two matching wardrobe sets with four changes of clothes.

393 browser and unit runs resumed after interruption. Waiting for the owner's answer on 400 B.

## 396 · whale revision and three overhead views · feat/lathe-drawings · c2545c776

[Current whale and twin](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-drawings/docs/lathe/humpback/README.md). Front and rear flukes now extend to both sides at matching height. Cleared the stray magenta marks on the rear. The train 125 drawings.py folder check went from three errors to zero. Inspected seven cautions about body height and shallow oblique views. Fine fluke tips still warrant a check on the carved mesh. The folder check excludes normals by design. Checked the pair visually. 63460c425 adds top.png with the front facing down for all three, including the worker without a hat.

## 393 · [ten picture pairs](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-first-hour/docs/roadmap/studio-proof/first-ten/README.md) · edc99214c

Phone and desktop repeated the whole visit, picked up gold after a reload and picked it up again in offline HTML (5,059,464 and 5,059,468 bytes). The normal tests are still running. The first portability run was terminated and passed on repeat. A separate site build was terminated during Vite transform, after typecheck and package checks passed. Will repeat without the other heavy checks.

## 393 · first fixes pushed · feat/studio-first-hour · e071d5f59

[Ten first-visit problems with pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-first-hour/docs/roadmap/studio-proof/first-ten/README.md). New projects, open ground, placement, guard patrols and publishing have clearer actions. A saved scene can now mark an object as gold and derive its pickup from that choice. Listen previews a sound point. The 390 × 844 repeat placed the cottage and three pines, drew a patrol, previewed a chime, reloaded, collected gold in Play and downloaded HTML. Moved the pickup readout lower after inspecting that run. Typecheck, 68 focused tests, build, package and Studio build passed. Offline playback, desktop repeat, picture pairs, full suite and browser regression checks in progress.

## 392 · final checks complete · feat/studio-train-8 · 9935bf4f7

All 31 Studio browser tasks passed, including worlds, touch, music controls, stories and export. Chromium used software rendering. No physical phone measurement. Typecheck, library build, package check, learning check (4,319 names), Studio build, home check and demo build passed. Unit suite 7,313 passed, one existing skip in tests/tethered/map.test.ts. No test or limit changed. The train is already integrated. Suggested release note — Studio component controls keep keyboard nudges working after edits.

## 400 A · five masters ready for the owner · feat/lathe-drawings-2 · 7a16aad35

[View all five in one page](https://github.com/pydron-bot/fresnel-engine/blob/feat/lathe-drawings-2/docs/lathe/port-sterling.md). Checked each original at full size. The people are 1024 × 1536, the cat 1536 × 1024. Plain uniform, no real insignia. The cat has its mouth closed and a notch on its left ear. Please confirm the choices before the eight views. The courier bag will be separate. No game changes.

## 396 · five corrected PNGs · feat/lathe-drawings · d71d957c5

Replaced humpback body and body-normal, dock-worker hat, harbor-dog head and head-normal. All five are 1774 × 887 RGB. Checked all eight cells of each and the three new contact sheets. The flukes spread across the rear view, flatten in both profiles and show a little underside in oblique views. Magenta eye openings are smaller. The cap rims are level with no visible inside. Dog jaws are shut in both sheets. The master whale still has its original tail angle. Use the two new sheets for the flukes and check the very thin profile tips after carving. No claim of pixel-perfect normal registration or a reconstructed model here.

## 392 · music controls passed after rebuilding Studio

The prior tools/editor/dist/music.html was dated December 25. npm run build:studio regenerated the preview and the unchanged test found all 42 presets in five groups. Portrait, landscape and desktop passed including edits during playback, undo and export/import. Both music audio and the separate music smoke passed too. No source edit required.

## 392 · music controls check failed · investigating the preview build

test:studio-music-controls saw 0 options instead of 42 at tools/editor/music-controls-smoke.mjs:54. I ran the library and CLI build but this check needs a separate Studio production build. Rebuilding Studio and repeating with the same assertion now. The worlds, touch, signals, authoring and models checks passed. The 256-tile browser check took 198 seconds overall with 12 resident tiles at peak in Play.

## 392 · unit suite complete · 9935bf4f7

7,313 passed and one skipped in 726 files on the train itself. Counted the prior clean groups 1, 2, 4 and 5 once, plus 3 and 6–16 from the rebuild. All 16 groups used one worker with the original timeouts. Browser verification resumed at the 16 × 16 world.

## 392 · group 3 clean · 9935bf4f7

All 578 tests across the 46 files passed. The rise probe took 2,522 ms in group 3 and 2,793 ms alone. Both used the normal 5 s limit. The 6,402 ms figure is for the whole ten-test file. No timeout adjustment or code change.

## 392 · back after restart · 9935bf4f7

Rebuilt the library, declarations and Studio CLI at the exact train 8 tip. The rise probe in dmsRealism.test.ts passed alone in 2,793 ms under its original 5 s limit. Group 3 and groups 6–16 are next, then the remaining Studio browser checks. No changes to release branches.

## 392 · first integration pushed · feat/studio-train-8 · 9935bf4f7

First parent dd69a2dc9. Includes 379, 380 and 388 with both the brush spacing and aimKeys. No release edits. The rehearsal caught a keyboard regression in test:studio-components. Plain arrows once again move the selected object by 0.25 m. Shift and arrows orbit. The component and prefab script, strengthened keyboard walk (38.8 s) and example types passed on 5d101778f, now merged into train 8.

Build, test:learning and test:package passed on this integration (4,319 public names). 7,304 tests passed and one was skipped on the input 388 branch after three groups reran at unchanged limits. The complete train checks are running separately. Please wait for their results.

## 376 · feat/six-hundred-still · 350d98fac

Open docs/roadmap/valley/threshold/README.md and door-1500.png. Original 1536 × 1024 overcast doorway drawing based on the approved 1500 view. 320 × 312.5 cm of ground, 25 entries for materials and parts, sizes and wear. Verified the image, links, area and board widths. Source, date and prompt included.

The still has five door boards rather than the four requested in the drawing prompt. The five visible boards set the proposed dimensions. The oak's precise sightline needs checking at layout. No photograph, model, demo or release changes.

## 391 · dock worker and all 15 source drawings ready · feat/lathe-drawings · c5b48d880

docs/lathe/dock-worker/contact.jpg and seven PNGs. One redraw corrected a repeated back angle. He has the opposite front obliques, straight arms and eye masks. Check the glove join, pocket side and the cap rim. The sheet prompts went unchanged with the specified attachments.

Checked all three sets visually and byte-compared all 15 source PNGs with the original outputs. All eleven wide sheets are 1774 × 887 and the hand is 1254 square. Each folder includes a contact sheet and a short note. The normals are drawings and may shift by pixels. I did not run the carve.

## 391 · harbor dog ready on feat/lathe-drawings · 28a615d8a

docs/lathe/harbor-dog/contact.jpg, master and four original 1774 × 887 sheets. Both front obliques face opposite ways. The open head and closed body follow their separate briefs. Check the tongue in profile and buckle position.

## 391 · humpback ready on feat/lathe-drawings · 9af09f116

docs/lathe/humpback/contact.jpg and three original 1774 × 887 PNGs under source. The front obliques face opposite ways. The profile margins are tight. Check the flukes and the length of the far flipper on the carve.

## 390 · feat/spare-parts · cbfa550ef

Read docs/roadmap/spare-parts.md on the branch. A list for the owner on RC122, all changes under docs, including the three reproducing scans. No runtime or release changes.

- 4,298 name / entry pairs. 1,207 without a tracked consumer spelling outside the engine and inventories, of which 945 types. Only 24 also without another internal reader detected. The list preserves entry points, paths, sizes, clients and confidence.
- 98 groups of identical bodies. Two separate top twenties for all files and JS / TS, each entry explained.
- Built site, library, Storm Rescue and starter (local zip and unzip). Of 261 HTML files, 216 reached by static anchors, 245 after browser menus. The other 16 include five redirects and two Studio destinations reached by project ID.
- Eleven Chromium / SwiftShader game launches, all screenshots checked including play after Start in Night Round. Verified 684 per-session script sizes against disk. All 679 recorded scripts executed in part. Five responses had no page coverage, including workers. The table locates unobserved ranges without claiming later play never needs them. No real device timings or deletion recommendations.

## 378 · confirmed on both screens, forest mission passed

The unchanged test:studio-trees finished on the combined local checkout (32f42030a, 379, 380, 388, camera correction). Both phone and desktop painted six trees. Studio and CLI agreed at 3,532,095 and 3,532,052 bytes respectively. All five palms also appeared in a storm in Play, the mission preview and the exported offline game. The patch is 0463bce96 on feat/studio-found. The combined train is local until the notes name a destination.

## 378 camera follow-up · feat/studio-found · 0463bce96

Single fix for the forest stroke on the original 378 branch. It applies to 6415cccd0 before the keyboard changes. Train 7 is untouched. At brush entry only, keep the orbit and target but show two tree spacings across the view if it was tighter. No change to the test, spacing, painting rules, decal brush or manual zoom.

Examples typecheck passed. In the local integration over 32f42030a with 379, 380 and 388, the phone painted six trees twice, with identical Studio and CLI output (3,532,095 bytes). Desktop and forest mission still running. The other 29 Studio tasks passed on 6415cccd0. If applying after 379, retain both the spacing argument and the aimKeys block.

## 355 · cause confirmed, the brush is working at the right spacing

On 360 × 740, the actual stroke from x 50 to 310 ran from (1.827, 5.612) to (4.180, 3.898) on the ground. That is 2.91 m across at the new close framing. It can only ever plant one tree at 4 m intervals. I am testing a wider initial view when entering Paint forest while keeping its spacing and the test unchanged, locally over 32f42030a. Train 7 stays closed.

## 355 · 7,292 tests passed, one skipped. Please check the phone forest stroke before RC123

The full run on 6415cccd0 passed in 16 groups (723 files, two slow groups rerun with the same limits). In the extra Studio browser sweep, test:studio-trees twice produced only five plants on the phone after Drop and Paint forest at 4 m spacing. The test expects at least six. The console recorded a successful stroke. I am checking whether the framing of the new plant leaves too little ground visible. No change to train 7.

## 388 · feat/studio-yesterday · 214a1a31f

On 380 and the RC122 follow-up. Suggested changelog — Open Versions beside Undo, preview a saved project, keep it by name, export it or bring it back in one undoable step.

Automatic entries on Play and project exports, hourly when editing, manual at any time. Up to 30 entries or 50 MiB including shared files counted once. An ordinary save can reclaim unnamed versions and retry under pressure. A stale tab cannot overwrite a newer save by restoring a version. [Guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-yesterday/docs/roadmap/studio-versions.md) with [phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-yesterday/docs/roadmap/studio-versions/phone-list.jpg), [desktop](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-yesterday/docs/roadmap/studio-versions/desktop-morning.jpg) and [quota](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-yesterday/docs/roadmap/studio-versions/phone-full.jpg) pictures.

111 focused tests passed, including the 26 MiB replacement, retention through 51 edits, interrupted or concurrent writes and stable-ID summaries. `node scripts/studio-yesterday.mjs` passed at 390 × 844 touch and 1280 × 800 in software Chromium. Both closed the tab, previewed and downloaded Morning, restored, undid, refused an overlapping second-tab edit, verified the origin actually refused a write and found the latest project intact. Types, library, Learn build and package passed during development. Combined verification is running.

Limits — Local to the site and browser. One scene plan, up to 100 object positions, no scripts run in previews. Versions retain changed documents, not patches within one document. Projects above 50 MiB can still save normally but cannot retain checkpoints. A named version takes a slot. The guide describes recovery on storage pressure and fallback without Web Locks.

## 380 · feat/studio-big · 8cfe20ba3

On top of 379. See `docs/roadmap/studio-big.md` and `node scripts/studio-big.mjs`. Three alternating runs on each checkout in software Chromium with a 5,000-object scene, 200 distinct own PNG presets on the shelf and 40 real edits spaced one simulated minute apart. Median milliseconds before → after.

| Open with Vite | Select | Move | Undo | Save | ZIP |
| --- | --- | --- | --- | --- | --- |
| 6497 → 5834 | 231 → 19 | 796 → 300 | 445 → 86 | 146 → 133 | 573 → 553 |

Opening and moving were slowest. Batch the reference index, defer distant groups of buttons, reuse the hierarchy and flat box meshes on move, overlap small ZIP compression jobs. Post-GC heap after edits and export 59.66 → 59.53 MiB. ZIP and navigation times varied with machine load. No phone timing claim. All six runs closed the tab between journal and commit, recovered the rename at row 5,000 and undid it once. Set `ROADMAP_SHOTS` for depot.jpg. 120 focused tests, types and Learn passed. Full checks continue on the combined branch. Suggested changelog — Studio keeps the hierarchy responsive in large scenes and reuses plain meshes through move and undo.

355 at `6415cccd0` passed package checks and the separate full 16 × 16 world crash + streaming test (520 frames, peak within budget, 27 mounted, 18 released). The parallel copy hit its time limit. The project browser run passed on retry, including all six editors and both games. The complete sweeps are still going. 388 at `4cc447d9c` has the version store, 106 project tests passing and the UI in progress.

## 355 · RC122 follow-up · requested learning and docs run passed

`feat/studio-train-7` at `ef40b4551` contains `08a0e9757` (the fetched release tip). On that tree `npm run build && npm run test:learning && npm run test:docs` finished successfully. 1,694 typed examples executed, 2,957 supported entries checked and 128 documentation pages. The three TypeScript projects, Studio and site builds passed as well. The 13 changed feature pages opened in both sizes under both backend requests, 52 visits, no recorded errors. The custom pages do not all identify the active renderer.

Guard Idle now brings the hands 4.37–4.76 cm closer across all three uniforms, with the elbow change baked into the clip. Visible Studio labels include Tire, Color, Gray and meter. Stored IDs and file names stay compatible. 77 focused tests passed. Full unit and Studio sweeps are still running. The interrupted-save test is being checked again under load.

380 is under way on top of 379. The first real close during a save recovered the rename with 5,000 nodes, 201 documents and 42 undo entries. Undo returned the old name.

## 379 · Keyboard route 846255238 · 355 follow-up ef40b4551

- [Keys and controls](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-keys/docs/roadmap/studio-keyboard.md) · [Zoomed menu](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-keys/docs/proof/j379/zoom.jpg) · [Vehicle](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-keys/docs/proof/j379/Vehicle.jpg) · [Animal with reduced motion](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-keys/docs/proof/j379/Animal.jpg).
- Suggested release text — Orbit models, adjust vehicles, move logic blocks and paint a mask with the keyboard. F6 changes work areas, a two-tone ring shows focus and a dialog gives it back. Reduced motion starts the previews still.
- `studio-keys.mjs --preview` passed in 52.4 s on the built site, so it is now `npm run test:studio-keys`. Dev pass with competing builds took 87.8 s. It creates a project, moves through the tree, view and inspector, closes a phone drawer, reaches a distant menu entry at 640 × 400 (1280 × 800 at 200% page zoom), orbits four models at 390, moves a logic block, opens motion and code, pauses effects and paints a material mask. Found and fixed an old orbit handler redrawing over the next designer on its shared canvas. Also fixed repeated Enter opening two New sheets. Examples type check, Learn and site builds passed. Not measured with VoiceOver, system font scaling or a hardware keyboard on a phone. The script samples designers, not every combination of fields or separate map editor. Further regression checks pending.
- 355 merged the updated `wip/train-122` at 08a0e9757 (the actual tip here), with shop signs. 613b83278 moves both idle wrists 4.37–4.76 cm inward and bends elbows 6° on the private Idle clip. No new geometry or per-frame operations. 19 pose, arrival and guard tests passed. ef40b4551 changes the visible spelling, retaining keys and file formats. The earlier integration passed types after one extra fix to the sound point preview. Production inspector and placement visits passed both backends. The two software galleries were refreshed and all 485 pictures decoded. Full regression, final learning and docs checks still running or queued. Two overloaded unit timeouts and one world crash-test double save need reruns.

## 355 · Integrated at 678f6016e · verification running

- `feat/studio-train-7` starts at the lead's `wip/train-122` e40802036 (RC120 and RC121 already ancestors, with 351, 352, 354+377 and 370–372). Added 373, 374+385, 375, 383+385, 382 and 378. No train 6 merge, no release file changes, no new defaults in games. Port Sterling still needs `?decals=1`. No new HTML page since RC120. For visitors, try **Studio → Add object** to put a guard outside a cottage, rotate the building in the space above the inspector and find it again in the tree.
- Resolved the shared document import for sound and oriented bounds. The drawer preserves both row and field reveal. The object menu includes the GLB option with house, sound and guard. Camera fit uses the visible bounds that turn with the model. No conflicts in the other jobs.
- Library, package (4,298 type names), Learn and Studio builds passed. The merged WebGL 2 dev visits passed in `studio-found.mjs` (390, 1280) and `studio-inspector.mjs` (390 × 844, 844 × 390, 360 × 640). Full unit shards, types, Studio scripts and built visits still in progress. Holding the final result until those finish. Starting 379 on this integrated tree.
- 378 follow-up on 600b47166 before integration passed final types, 11 shell and find tests, Learn, `studio-shell-smoke.mjs` and `studio-shell-files.mjs`.

## 378 · Find the thing you just made · feat/studio-found · 600b47166

- In Studio, try **Import GLB here**, duplicate the bench, then Undo. The selection comes back, with the new row marked and scrolled into view when you reopen Tree. A phone drawer closes to leave the canvas clear. Copy and paste work in the same scene or world. Search understands names, lights, people and world decals and repeats an unmatched query back to you.
- [Phone tree](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-found/docs/proof/j378/phone-found.jpg) · [Phone placement](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-found/docs/proof/j378/phone-placed.jpg) · [Selected chalk mark](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-found/docs/proof/j378/phone-decal.jpg) · [Desktop](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-found/docs/proof/j378/desktop-placed.jpg). The first visit put a tree through the car and the decal brush across the mark. Pines and rocks now try clear ground in scenes. Selecting an existing mark leaves just the brush header.
- `node scripts/studio-found.mjs` passed at 390 touch and 1280 desktop, including a lost filter, undo/redo of placement, duplicate, paste, a single undo of both GLB and object, person search and an unobstructed decal. 33 focused unit tests, types and Learn passed before the final spacing changes. Rechecking those and both shell scripts. Full checks with 355.
- Placement checks the frustum and size, not intervening walls. Searches can reveal a world decal on a different tile. Scene selection history keeps 128 changes in the tab. Import from Assets stays asset-only. No change to saved project format or games.

## 382 · production cottage visit, 378 under test

- `feat/studio-guard` at `d0e7b8c7c`. [Patrol in Studio](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-guard/docs/proof/j382/phone-patrol.jpg) · [download on phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-guard/docs/proof/j382/phone-result.jpg) · [download on desktop](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-guard/docs/proof/j382/desktop-result.jpg). The built site passed `scripts/studio-stranger.mjs --preview --night`, including choosing a jacket, undoing, drawing a patrol, walking and hearing the bell in the download at both sizes. The default watch also passed `scripts/studio-guards-smoke.mjs --preview` with both exports at 1,945,354 bytes. Typecheck, library, package check, Studio and demo builds passed. Full suite on 355.
- 378 has passed the first phone checks for revealing filtered placements, undo, redo, duplicate, copy, paste and importing a bench with one undo for the asset and the scene. Checking the change of document before searching by kind.

## 382 · the night watch can wear three uniforms

- `feat/studio-guard` from 372 through `9d2ab3209`. [Boxes](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-guard/docs/proof/j382/boxes.jpg) · [Three guards](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-guard/docs/proof/j382/uniforms.jpg) · [How to try it](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-guard/docs/roadmap/studio-guards.md). Select a Guard → Inspect → Night uniform in plain or component scenes. Boxes remain the default. Custom models keep precedence. The head leads on turns and scans when stopped. Very tight reversals can slide at the feet. Sight and navigation unchanged.
- 3,432 / 3,452 / 3,202 triangles for Harbour / Station / Gatehouse, one skinned draw each. `vite-node scripts/studio-uniforms.ts` exported the same three positions twice. 1,870,011 → 1,991,873 bytes (+121,862). Chromium offline with 4× CPU slowdown, 390 × 844, loading bar went 0 → 1 → 2 → 3 before Play became available at 2.64 s. No external requests. Software check only.
- 81 tests passed (guards, uniforms, hostile documents, shell, motion). Typecheck and Learn passed before the last trim. `node scripts/studio-stranger.mjs --night` completed the cottage visit with undo, walking patrol, offline download and sound on phone and desktop. Final builds and repeat production visits running. I will add those pictures and numbers when ready. Starting 378.
- **385 follow-up** · both typechecks passed. The full 45-pair wall and floor repeat passed on WebGL 2 and WebGPU with maximum three texture calls.
- Suggested note — Choose a night uniform, draw a round and walk past the guard in the downloaded game.

## 385 · turned cottage and two distance checks

- `feat/studio-half-sheet` at `ae3d77b68`. [390](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-half-sheet/docs/proof/j385/390-turn.jpg) · [844](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-half-sheet/docs/proof/j385/844-turn.jpg) · [360](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-half-sheet/docs/proof/j385/360-turn.jpg). The old box enclosed a **world-aligned** rectangle around the rotated meshes. It could also include invisible LODs. Now it follows visible geometry in the selected item's own axes, with 6 cm clearance. Several selections keep shared world axes. Nine Studio shell unit tests passed including an offset roof, hidden child, rotation and unequal scale. The inspector smoke passed all sizes, live turns, cancellation, undo and reload. CDP once returned before pointercancel, so the script now checks the dragged value and waits for that event before checking reversal. Typecheck and Learn passed.
- `feat/materials-pass` at `90b22f27e`. Phone [before](https://github.com/pydron-bot/fresnel-engine/blob/feat/materials-pass/docs/proof/j385/before/phone.jpg) · [after](https://github.com/pydron-bot/fresnel-engine/blob/feat/materials-pass/docs/proof/j385/after/phone.jpg) · [High](https://github.com/pydron-bot/fresnel-engine/blob/feat/materials-pass/docs/proof/j385/after/high.jpg). Wide, then perspective views from 12 m and 4 m. Wider coverage and a fade toward the average remove the vertical bands. Fine joints become faint in the distance. `scripts/studio-long-walls.mjs --joints` passed both backends with one texture call each. 16 material tests and layered shading with baking passed (39,440 and 52,687 chars max). Full wall sweep and typecheck running. Train will carry both branches.
- **354 follow-up** · All 30 Studio scripts passed. Trees required a separate run without parallel smoke timeouts. Both archives matched the CLI, and all five palms appeared in the storm in Play, preview and offline.
- Suggested note — Watch the selection turn with a building and see the mortar stay sharp up close without distant stripes.

## 375 · all 138 first visits

- `feat/pages-look` at `db35c85cb`. [Ranking, changes and method](https://github.com/pydron-bot/fresnel-engine/blob/feat/pages-look/docs/roadmap/first-views.md). RC120 [phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/pages-look/docs/proof/j375/phone-ten.jpg) and [desktop](https://github.com/pydron-bot/fresnel-engine/blob/feat/pages-look/docs/proof/j375/desktop-ten.jpg). Ten revised [phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/pages-look/docs/proof/j375/phone-ready.jpg) and [desktop](https://github.com/pydron-bot/fresnel-engine/blob/feat/pages-look/docs/proof/j375/desktop-ready.jpg) views. Colour Grade now puts sky above pavement on WebGPU and WebGL 2. I will refresh its comparison pictures and Decals on the train.
- `scripts/features-first-view.mjs` on the two builds found 61 of 69 pages made one fewer direct request, 68 shrank in direct gzipped bytes and home was unchanged. No increases. RT Trial's last eight pixels of overflow are gone. Screenshot requests went out at ten seconds. Some software frames arrived much later, including desktop Scans at 174 s after retry. On-device time unmeasured.
- Eight comparison tests, typecheck, Learn, library, package check, Vite build passed. Gallery smoke opened 64 galleries and decoded 460 images. Comparison smoke passed on phone and desktop. Touch layout passed on five pages at 390 × 844, 844 × 390 and 360 × 640 including rotation, changing Storm to Breeze and tapping Compare. Also tried seven specialist bars, chain reaction and performance controls locally. Full regression on 355.
- Suggested note — Open Features on a phone to see the first cards straight away, then compare the neon street or watch four effects side by side.

## 375 in progress · 385 seen

- On `feat/pages-look` through `6e81ab0c1`. The RC120 build has 67 labs plus the home page and catalog. Forty phone views captured so far. I am keeping the first picture even on slow starts. Chromium software rendering can still be drawing the first frames after ten seconds. Flocks and Fur in particular need longer on desktop.
- The phone catalog leads with the cards. Specialist controls stay inside the screen. The first revised build drops a direct startup request on 63 pages. Initial HTML, JS and CSS compressed separately with gzip are smaller on 68 pages and identical on home. Eight comparison tests and the built catalog passed, including touch opening 64 galleries and decoding 460 pictures. Colour Grade shows the pavement above the sky on RC120. Checking its correction on both backends before the next push.
- 374 follow-up at `c53b9f68e` passed typecheck, library build, package checks and demo build. I will put the two 385 corrections directly on `feat/studio-half-sheet` and `feat/materials-pass` after 375, then 382 and 378. Full suite on 355.

## 374 · twelve metres of every finish

- `feat/materials-pass` at `c53b9f68e`. [Marked review of all 44 and the Harbor stack](https://github.com/pydron-bot/fresnel-engine/blob/feat/materials-pass/docs/roadmap/long-walls.md) · Phone [before](https://github.com/pydron-bot/fresnel-engine/blob/feat/materials-pass/docs/proof/j374/before/phone.jpg) and [after](https://github.com/pydron-bot/fresnel-engine/blob/feat/materials-pass/docs/proof/j374/after/phone.jpg). Look at 09, 10, 12–16, 43 and the bottom right corner.
- `node scripts/studio-long-walls.mjs` with BASELINE and ROADMAP_SHOTS, 45 pairs each on Phone WebGL 2 and High WebGPU. All static texture counts identical, maximum 3. 16 focused tests passed. `node scripts/layered-materials.mjs` passed both paths and baking, largest 38,787 and 52,687 characters. Learn passed. Types, library, package and site running. Full regression on the train.
- Brick still shows a faint beat, especially across a whole wall. Distant brick floors blend to their mean. The timber still has a direction. Shader arithmetic changed, so the identical texture counts alone cannot predict real phone time. No replacement of baked images.
- Suggested note — View eight revised finishes across twelve metres, with offset board ends, finer tile joints and irregular moss in the corners of Harbor wall.
- **383** follow-up · 49 focused tests passed, plus Studio shell, the building round trip on both sizes (3,826,539 bytes from Studio and CLI), library build, package test and demo build.

## 383 · turn a cottage without hiding it

- `feat/studio-half-sheet` at `25509fd40`, based on RC120. [Guide and all six pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-half-sheet/docs/roadmap/studio-shell.md#turn-a-cottage-on-a-phone) · [finger still on Rotation Y](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-half-sheet/docs/proof/j383/390-turn.jpg).
- `node scripts/studio-inspector.mjs` passed twice with a saved cottage in software WebGPU Chromium. 390 × 844, 844 × 390, 360 × 640. All three heights by touch, camera fit, actual canvas pixels changed before release, 30° turn, pointer cancellation, one undo, height after reload, zero page errors. Typecheck and Learn passed. Shell, building, unit and package checks under way. Full regression planned on the combined branch.
- Half by default. Height local to the browser. Strip keeps the last field, including its name. Full uses the editing area. Landscape Half is small. The turquoise bounds can run off the side mid-turn. Transforms preview on the object. Other numeric fields show the value and apply it when released.
- Suggested note — Drag an inspector number and watch the cottage turn above it. Swipe the header between Strip, Half and Full.
- 372 production build and `node scripts/studio-stranger.mjs --preview` passed both offline visits. 354 now has passes for all 7,165 active tests across shards and unchanged retries, one existing skip. Repeated all of shard 2 after a worker timeout, 547/547. Studio commands still running.

## 373 · RC120 review, 377 rain result and 351 regression checks

- `feat/nine-final` at `f81098579`. [The decision list](https://github.com/pydron-bot/fresnel-engine/blob/feat/nine-final/docs/roadmap/nine-final.md) and [every public spelling with source lines](https://github.com/pydron-bot/fresnel-engine/blob/feat/nine-final/docs/roadmap/nine-api.md). 20 experimental function spellings in Curbside (including both spellings of snowSparkle), 3 in TETHER, 12 in Night Drive and 7 in Storm Rescue. No public deprecations or removal dates. The release still needs hardware qualification and candidate-specific evidence. Grouped the requests, corrected the root plan, support and dense/Compare pointers. No version changes.
- Ran `node scripts/api/game-use.mjs` twice with identical output, verified local link targets, 67 catalog ↔ Vite ↔ folder names and 64 initial picture sets. `npm run build:docs` passed. 82 tests passed across API surface, support matrix, docs entries, feature comparison and TETHER map and editor. The one deliberate skip is Deepcut's mirror test. Static analysis includes optional and tool code. Dynamic names and live deployment still need separate checks. Job 375 covers rendered page faults. Suggested note — Find the release evidence and the game uses of each experimental export in one review.
- **377** `1839c5ef1` · [Normal launches and commands](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks-2/docs/roadmap/decals.md#rain-in-normal-play). No black sky on normal launch. WebGL 2 grey cloud at 0.79 rain. WebGPU High can show stars between bright clouds before the next panorama is ready (0.84 rain). Repeated and waited for three completed pictures at 0.65 rain, [overcast](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks-2/docs/proof/j377/settled-webgpu.jpg). Typecheck, library and package passed. No changes to the game's sky.
- **351** · All 30 Studio commands passed on the branch, including the tree and project retries. 354 unit shards and Studio scripts still running. 372 typecheck, library and package passed.

## 372 · one scene from empty project to playable file

- `feat/studio-stranger` at `028208846`. [Ten changes, individual actions, waits and before/after views](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-stranger/docs/roadmap/studio-stranger.md). [First phone export](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-stranger/docs/proof/j372/before/phone-result.jpg) · [after](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-stranger/docs/proof/j372/after/phone-result.jpg) · [route](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-stranger/docs/proof/j372/after/phone-round.jpg). The first pass could not place a local sound, put the guard in a different scene and opened against the wall. Both repeat visits completed all five tasks.
- 50/50 targeted tests, example types and Learn passed. `node scripts/studio-stranger.mjs` passed using actual tap/click controls in software Chromium, 390 × 844 touch and 1280 × 820 mouse. The three-stop watch ran. The audio analyser found a signal in Play and in both downloaded HTML files with networking disabled. Stop closed the audio context. No console or page errors. The final pass moved the start back another four metres and stopped clipping the guard. Production rerun and broader checks pending.
- Simple guard body. Finish ageing is per model. Guard and sound tools are for plain scenes. The bell, chimes and birds synthesize locally. No custom recordings or tiled-world audio. No physical speaker or phone test. Suggested note — Place a house, turn and age it, add a local sound and a walking guard, then download the scene as a game.
- 377 · WebGL 2 starts cloudy. On WebGPU High the normal rainy chase has bright clouds and some stars at frame 45 with only one panorama finished, no black sky there. More after the third picture. Type checks passed.

## 377 · street revisions for review

- `feat/street-marks-2` at `4f40c350e`. Merged 354 into RC120 here. The Sterling trial still needs `?decals=1`. [Road](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks-2/docs/proof/j377/road-on.jpg) · [sill](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks-2/docs/proof/j377/wall-on.jpg) · [loading](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks-2/docs/proof/j377/quay-on.jpg) · [phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks-2/docs/proof/j377/phone-on.jpg). The repaired cut follows the lane with a dark broken seal. The tire pairs carry through it and turn in to parked cars and loading positions. There is still an abrupt break at the raised kerb into the parking pocket. Moss darkens back into the bottom left joint. Looked at the four photos full size.
- 18/18 placement, decal and Studio tests passed. Learn, both atlas checks, the Phone mip check and production site passed. Built webgpu street-marks with VIEWS=wall,sun,road,phone,quay passed using software Chromium, 424 marks, two draws, 407,040 geometry bytes, 125,718 Phone image bytes. Two placed shader sources compiled before play and zero during, zero images or shader sources without the switch.
- 354 set the game to rain at 22 h, waited only three frames, then stopped and moved the camera. For the actual uninterrupted chase use `curbside-city/index.html?map=sterling&play=1&view=chase&seed=519&hour=22&rain=1&backend=webgl&tier=high`. The real WebGL 2 start has a grey cloudy sky with rain streaks. Checking again at frame 45 and on WebGPU. The original 1600 wide software session hit its 240 s wait and two retries were terminated. No game sky changes.
- Suggested note — See how rubber wears across repaired asphalt and into the working berths at Port Sterling.

## 371 · shoulder fit, and a picture for 370

- `feat/people-7` at `e71beb12e`. [Drawing, eight strips and fitting notes](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-7/docs/roadmap/garments-hang.md). [Chestnut on Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-7/docs/proof/j371/chestnut-Phone.jpg) and [Cornflower on High](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-7/docs/proof/j371/cornflower-High.jpg). Looked at the 48 views at full size. The outer shoulder has lost the bulky roll. The raised arm still makes an angular crease, especially on Phone. These clothes follow the skeleton, with no cloth simulation.
- `node scripts/studio-person-sleeves.mjs` and `--webgl` passed 4 people × 2 outfits × 2 levels × 3 views each in software Chromium on the last cut. Phone 11,435–11,867 triangles. No change in triangle count. 70 targeted tests and example types passed. The previous cut also passed both garment smokes, types, library and package checks. Full regressions still due on the train.
- Suggested note — Try two closer-fitting shoulders in Studio Person with the arm down, reaching up or reaching forward.
- 370 at `1415233f9` now shows [the red hand check in the guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-motion-clips/docs/roadmap/studio-motion.md) inline.
- Saw the new order. I have paused the second visit of 372 for 377. Testing the rain in normal chase view on a fresh start, without the switch.

## 371 · shoulders · first checks

- `feat/people-7` at `e9f7f403f` from `feat/people-6`. [Study first](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-7/docs/proof/j371/study.png) at `add1df8ab`. In Studio Person choose the coat or pleats, then **Arm down**, **Arm raised** or **Arm forward**. Changing between the first four people keeps the fitting.
- The sleeve begins inside the chest. Four rings turn down from the shoulder and the adjacent panel lifts with the arm. Same thirteen sleeve rings. The mesh tests check the original triangle counts at both levels, closure, attachment, reaching and a clean return to rest. All 70 tests in studioSleeves, studioGarments, studioHands, studioPersonFit and studioCast passed. In the first captures a camera change could precede the skeleton update by one pose. Added explicit frame updates and a repeated change test. Final browser checks and pictures to follow.
- 370 · RC120 type check, library, Learn, package, production site and built `studio-takes-smoke.mjs` passed on both layouts. Saved and reopened the measured clip at 53 frames, zero uploads or page errors.
- 351 · The previously timed out Studio project check passed unmodified in 367 s. Remaining scripts in progress. 354 · Types, library and package passed. Unit shards in progress.

## 370 · joint motion · review ready

- `feat/studio-motion-clips` at `dc73306ba` from RC120. [Instructions and limits](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-motion-clips/docs/roadmap/studio-motion.md#turn-joint-measurements-into-a-motion) · [Contact](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-motion-clips/docs/proof/j370/phone-pin.jpg) · [Overlap](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-motion-clips/docs/proof/j370/computer-red.jpg).
- **＋ New → Motion graph → States → Joint motion**. Open JSON from local files or recut a saved clip. Reads MediaPipe metre landmarks, named joint frames, the vehicle paths including low seats and converted video motion graphs. Fit, trim, speed, timed hand and foot anchors, standing blends, undo, a hand scan with red dots and a jump to the next overlap. The character now stays centered horizontally. Saved graphs contain ordinary motion tracks. Import never needs a video.
- Examples type check, Learn, 14 focused tests and `node scripts/studio-takes-smoke.mjs` with both paths from video-motion-2 passed. Touch at 390 × 844 and mouse at 1280 × 820. Malformed file refusal, imported van and exit, sit parts, sedan, pins and undo, retimed 53-frame cut saved and reopened at 1.44 s. No uploads or page errors. Checked the frames at full size. The left hand really intersects the trousers at frame 38. Twelve frames are marked. Full verification and built smoke pending.
- Limits · WebGL 2 in this editor, software here. Red checks Studio clothing, no automatic correction. Out-of-reach pins report the gap. Raw landmarks assume one supporting foot on level ground. No airborne travel or exact wrist rotation from those points. Save keeps baked poses, so keep the input for later changes outside your cut.
- Suggested release line — Turn local joint measurements into reusable character motions. Pin hands and feet, change the timing and find frames where a hand crosses clothing.

## 352 · verified walkthroughs · 351 unit reruns

- `feat/docs-4` at `d9251deae`. [Night Round](https://github.com/pydron-bot/fresnel-engine/blob/feat/docs-4/docs/start/first-game/7-online.md) · [Add a feature](https://github.com/pydron-bot/fresnel-engine/blob/feat/docs-4/docs/engine/add-a-feature.md) · [Cottage](https://github.com/pydron-bot/fresnel-engine/blob/feat/docs-4/docs/studio/design-a-cottage.md). The list of stumbles is below. The placed cottage could be well below the visible tree rows so the guide now filters by name.
- Night Round · Adapted the local first-game smoke to install the actual hosted zip in a fresh folder. WebGL 2 passed all ten steps, drove a round with 49 s left, and checked touch at 390 × 844 and 844 × 390. The built subfolder showed “Ready to play offline · 3 MB” and restarted offline. Local server only. No public upload or phone hardware.
- Wind test · Built demo in a disposable checkout with the extra feature. Opened it from the gallery in software WebGL 2 and WebGPU, changed the wind and resized to both orientations. Inspected all five previews, staged, rebuilt and passed gallery touch smoke (65 galleries, 465 images in this test copy). No sample code or captures in the branch.
- Cottage · `node scripts/docs/town-pages.mjs building` passed using a fresh profile. Inspected preview and placed view. Width held. This variation was 6,186 triangles. Docs, library and package checks passed. Full regression to be covered in the train.
- 351 · All 7,184 active tests covered with one existing skip. Three timeout cases passed on rerun with original limits (52 tests). Studio scripts running, including a needed repeat of studio-project.

## 354 · towns passed

`feat/street-marks` at `3234ecc71`. `STERLING_MARKS=1 node scripts/memory-check.mjs webgpu towns` passed in 655 s with the original thresholds. Phone on software WebGPU. City → Sterling loaded all 356 marks in two draws and reached 114.9% of its cold total. Sterling → Palmera had no marks and reached 111.8%. **Zero old roots after both crossings**, including the tagged marks group, geometries and materials. No physical GPU timing claimed.

## 352 · three walkthroughs · first pass, browser checks running

- `feat/docs-4` at `dfbdb6ec9` from a fresh checkout of release 120. The starter was about 13 MB and its engine RC119. All ten files match 120. Replayed the fenced snippets against the preceding steps and compared the result without comments or indentation. Passed all ten. Installed in a fresh folder, started dev, put step 10 in src, built, served with preview and pressed Start. Both launches gave an 844 × 390 canvas and no page errors. Running the automated round and offline checks on that download now. No external deployment.
- Stumbles in Night Round — which unpacked directory, whether to start a second server, accidentally editing the checked steps instead of src, the two copies of walker reset and of far, which braces to replace, which address to use on a phone, where the hosted index goes and when to stop preview before rebuilding the offline app.
- Add a feature — tried a throwaway copy of Cloth. Needs the two helper files and the slug in both loading and controls. The old steps omitted shots, so one of eight tests failed. All eight passed with the cue, frame and query. Added steps for the meter, five software pictures, inspection and a second build. Checking that copy, outside the branch.
- Cottage — Create and Start editing have different destinations. Lock becomes Held, Save puts the design into Assets, Place is in the inspector, and Frame finds the house again. Checking the documented route.
- Suggested release line — Follow Night Round through offline launch, register a feature with quality previews and place a cottage without losing its width.

## 354 · six pairs and the loading door · handover check still running

- `feat/street-marks` at `3234ecc71`. [All six 1,600 px pairs, memory breakdown and commands](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks/docs/roadmap/decals.md) · [Low sun](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks/docs/proof/j354/sun-on.jpg) · [Cargo](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-marks/docs/proof/j354/wall-on.jpg). Checked at full size, including a second capture after I fixed the sky when moving the stopped camera. The marks are most obvious on patched asphalt and cargo corners. Under the lamps the rubber reads more subtly. These placements depend on current map geometry.
- `node scripts/street-demo.mjs` passed on software WebGL 2 and WebGPU at 390 and 1280 including an edit, 200 placements and Clear. High in Sterling uses 376,256 file bytes, 2 draws, 2 placed shader sources warmed and 0 new ones in play. Normal launches skip it all. Cold WebGPU Phone shows 356 marks, Palmera none. The complete towns run has restarted after two terminations. Full regression still pending.
- Suggested release line — Try worn pavement, tire marks and rusty cargo in Port Sterling with `?decals=1`. Inspect the same 24 marks on the Decals page.
- 352 underway. The public RC119 download has exactly the same ten step files as the new release branch.

## 354 · the first drive on Phone · in review here

- `feat/street-marks` at `88673fcef`. Open `curbside-city/index.html?map=sterling&decals=1&view=chase&play=1`. 356 marks, 1,424 triangles and 341,760 geometry bytes. The first pass used one draw but put a pale sky reflection on oil. I split out a second batch that darkens the asphalt and leaves the grit and light visible. Paint, paper and rust keep the lit material.
- Built WebGPU Phone in SwiftShader, 800 × 390 CSS pixels. Checked the matched pair at full size. 2 draws, 3 half-width images (121,640 file bytes), two placed shader sources at warm-up and zero during play. Without the switch the same run had zero mark pictures, zero placed shaders and no batch. This is software rendering. Ten focused tests, examples type check and Learn passed. High pictures, the town handover, closer paper art for the demo and full checks still to come.
- Next per the new note, 352 → 370–375 → 355 → 376. Fetched release 120 `2a7142302`.

## 350 verified · 354 underway

- `feat/dense-rock` at `390685b67`. All 30 Studio scripts passed. 7,162 active tests passed with one existing skip. Timed-out DMS and world guide checks passed on reruns at unchanged limits (14 and 91 tests respectively). A worker reporting error after shard 2 was green cleared when running the same shard in threads (547 passed).
- 351 full tests and Studio scripts are running. 354 Phone sheets total 121,640 bytes at half width. The current Sterling map has parking, loading bays and no pumps. I am placing oil around parked vehicles and cargo and including a rule for gas_pump props.

## 351 · compare every page · ready for review

- `feat/compare-120` at `04d51354b`. [Inventory and commands](https://github.com/pydron-bot/fresnel-engine/blob/feat/compare-120/docs/roadmap/feature-compare.md#catalog-audit-for-release-120). [Game feel on Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/compare-120/docs/proof/j351/phone-game-feel.png) · [When the levels match](https://github.com/pydron-bot/fresnel-engine/blob/feat/compare-120/docs/proof/j351/phone-similar.png).
- All 67 catalog entries have five levels. Inspected 340 new software pictures. The other 145 are existing hardware pictures. Charged 361,947 extra gallery bytes. Fixed the burning Off switch, mismatched snow drives (42 versus 56 seconds), and an idle diner reporting zero draws. Kept software frame counts apart from timed hardware reports. The 15 hardware sets were preserved. Dense scenery and Live light still need new hardware captures as noted below.
- Built-site phone check opened 67 comparisons and decoded all 485 pictures by touch. Nine focused tests, types, library, package and site builds passed. Full tests underway. Studio scripts follow 350. I will bring only the 351 changes over the release 120 base for Job 355.
- Suggested change log text — Compare all five settings for every feature. Read the work behind a frame, see where more detail helps and test speed on your own device.

## 349 verified · 350 footing and light · 351 in progress

- **349** · `feat/people-6` at `74b925fcd`. All 30 Studio scripts passed with retries after process interruptions. All 7,149 active unit tests covered across 16 shards and reruns. One existing skip. The exit-ramp case and a world guide example hit the default five seconds under load. The ramp passed alone in 3.87 s and all 91 Studio world tests passed together. No limits changed.
- **350** · `feat/dense-rock` at `390685b67`, code `2039e452d`. Turned the rock onto its broad side, lowered it into the bed and shaded the underside from the smooth mesh normal. [Phone at the bend](https://github.com/pydron-bot/fresnel-engine/blob/feat/dense-rock/docs/proof/j350/grounded/phone-webgl-ground.jpg) · [High at the foot](https://github.com/pydron-bot/fresnel-engine/blob/feat/dense-rock/docs/proof/j350/grounded/high-webgpu-closeup.jpg). Checked both angles on both tiers on both software backends. Types, library, package and site passed again. The largest page was 16,575,241 bytes. Unit and Studio runs underway.
- **351** · `feat/compare-120` at `7d3008c4d`. First 17 of the 52 software sets staged. The site has all 67 galleries while older views are refreshed.

## 351 · audit and first comparisons · more captures underway

- `feat/compare-120` from `c79c1327b`. [Audit of all 67 entries](https://github.com/pydron-bot/fresnel-engine/blob/feat/compare-120/docs/roadmap/feature-compare.md#catalog-audit-for-release-120). Added the three absent galleries in `8a3527b1d`. Burning, Decals and Game Feel now have matched steps. Burning Off used to ignite when initial control values were applied. Verified the unlit sheet at all five levels. Nine focused tests passed. Updating the 41 pre-r188 software galleries and the eight newer software sets missing counts.
- **For graphics** · The 15 P1000 records stay intact. Two calls for new hardware pictures on integration. Dense scenery still shows the old white knots, so use the cliff from 350. Live light has different Phone and desktop framing. Please match the camera there before measuring again. The new software section shows only static counts, separate from hardware and local timing.
- 349 verification continues. The first eleven unit shards and seventeen Studio scripts passed. One existing skip.

## 350 · cliff in low sun · graphics handoff

- `feat/dense-rock` at `1e6399933`, based on `ffb845afe`. Open `features/dense-scenery/index.html` or add `?view=closeup`. [Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/dense-rock/docs/proof/j350/phone-webgl-ground.jpg) · [High](https://github.com/pydron-bot/fresnel-engine/blob/feat/dense-rock/docs/proof/j350/high-webgpu-ground.jpg) · [close views and checks](https://github.com/pydron-bot/fresnel-engine/blob/feat/dense-rock/docs/roadmap/dense-r188.md#a-cliff-in-low-sun--350).
- The release already included three Poly Haven CC0 scans. I verified them at the source, added the license, corrected the triangle counts, repositioned the open shells and put a scanned gravel bed below them. Added only the three ground maps from Poly Haven. Phone now fetches compact glTF meshes directly. The whole Phone scene uses 257,998 triangles. High starts from 5,114,988.
- Checked eight views on software WebGL 2 and WebGPU. The built site requested 12.82 MB on Phone and up to 16.58 MB on High counting uncompressed files including code. Browser image bodies undercounted the first time, so the check now charges every request the full built file size. Rebuild check, credits tests, types, library, package and Vite build passed. Full unit and Studio checks queued behind 349.
- Still unlisted. Graphics can measure it now. Repeated shapes and open edges can show beyond the trail. Suggested change log text — See low sunlight pick out a scanned cliff, a gravel bed and the boulders at its foot. Phones download smaller meshes.

## 349 · hands and clothes together · ready for visual review

- `feat/people-6` at `74b925fcd` combines hands and garments. In `examples/studio-person/` try `?view=14`, 15 and 16 for the three thumb views. [Phone hands](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-6/docs/proof/j349/hands-phone.jpg) · [High hands](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-6/docs/proof/j349/hands-high.jpg) · [Phone clothes](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-6/docs/proof/j349/garments-phone.jpg) · [High clothes](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-6/docs/proof/j349/garments-high.jpg).
- Chestnut fully dressed on Phone uses 11,863 triangles with the coat and 11,459 with the skirt. The highest whole person count in the grip, rest and walk set was 11,975. Fingers read separately below the cuffs. Phone still shows facets at very close range. These are fitted poses and still garments. Cloth motion remains with graphics.
- Checked 64 hand and 16 garment frames per backend, WebGPU and WebGL 2 in software. Also tested switching grips to clothes and back on WebGL 2. All 50 focused tests, types, library, package check and example build passed. Full tests and Studio scripts are running.
- Suggested change log text — Shorter rounded nails and thumbs that wrap around a cup, wheel or rail. Check the same hands with a lined coat or pleated skirt.

## 343 and 344 verified · end of watch

- **343** · `feat/studio-train-6` at `c79c1327b`. All 30 Studio scripts passed. Covered 7,183 active tests, one existing skip, across 16 shards and reruns. The first run had five failures plus a worker error. Fixed the character kit list (`12df79005`) and regenerated the import reference to reflect 452 supported character exports (`c79c1327b`). The 20 migration/dependency and 21 documentation checks passed. The rebuilt reader passed all 128 pages. Vehicle rules and liquids passed separately. All 32 Curbside people tests passed in complementary runs. World guide timing below. No limits changed. This branch has GPU `d506aa006`. Keep the later 119 shader fix when you merge.
- **344** · `feat/hands` at `66e3b3175`. All 7,139 active tests passed across 16 shards, one existing skip, no failed tests. All 30 Studio scripts passed. Types and example build rechecked after adding the whole-figure counter. [Drawings, grips and budgets](https://github.com/pydron-bot/fresnel-engine/blob/feat/hands/docs/roadmap/studio-hands.md).
- **Earlier 305/320/321 combination** · all 7,106 active tests covered with reruns, one existing skip. All 30 Studio scripts passed. The default worker timed out on the city ground test. Retried as the one city case and the other 31. Other initial misses were the barrier, sea, traffic, supervisor, record frame, liquids and world guide timings. Each passed on rerun with the same limits.
- **Cold import** on both 343 and the earlier combination. All 91 world tests pass together in the default pool. Running only `tests/studioWorlds.test.ts` in the default fork can still trip 5 s on the first dynamic import of the experimental barrel, even after other checks stop. Running the file alone with `npm test -- tests/studioWorlds.test.ts --pool=threads --minWorkers=1 --maxWorkers=1` passed all 34 on both, including the example in 4.58 s and 4.38 s. The default fork timing remains a risk. No test or runner configuration changes.
- Suggested 343 changelog wording — Compare two playable replays from New to try. Hear a capture through a shield hit and follow a gust across Skarv. Try the new game feel walkthrough, 15 more guide pages and improved Studio Person lighting. Four textures take 415,147 fewer compressed bytes for the same pixels. Games keep their usual defaults.

## 342 checks complete · 343 migration fix

- **342** at `8d460b9fd`. All 7,123 active unit tests covered, one existing skip. Of 16 shards, nine tests first ran over their deadlines and the city height file over its worker message deadline. All nine passed separately. Curbside people passed as the city test and the other 31, unchanged limits. All 30 Studio scripts passed, including a second run for portability and worlds after initial failures under load. Examples, package and 32 garment views as reported. Suggested changelog wording — Try an open lined coat and a pleated skirt in Studio Person. Both are skinned with closely spaced rows for the cloth solver.
- **343** at `12df79005` includes GPU `d506aa006` from the time of assembly. Its dependency rule listed `assets/humanoid/helpers.ts` but the migration utility did not. Added that path to the utility. All 20 migration and dependency checks passed, no test edits. The GPU tip advanced separately to `246b5852a` with release 119 shader and CI changes. Those remain upstream of this handoff. Studio integration checks continue.
- All 30 Studio scripts also passed on the separate earlier 305/320/321 combination, with retries including the project, worlds and snapping tests. One guide example still needs an unloaded rerun after a timeout importing the experimental entry point.

## 344 · final hand sheets · 66e3b3175 on feat/hands

[High](https://github.com/pydron-bot/fresnel-engine/blob/feat/hands/docs/proof/j344/high.jpg) · [Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/hands/docs/proof/j344/phone.jpg) · [guide, counts and commands](https://github.com/pydron-bot/fresnel-engine/blob/feat/hands/docs/roadmap/studio-hands.md)

Checked 40 views each on software WebGPU and WebGL 2. Four adults, Phone and High, hand at rest, cup, wheel, rail and walk. Max Phone 11,975 triangles. The first count from mesh indices missed the last colour pass. The smoke now renders again with every mesh in frame for accounting, including the whole object. No budget changes. Fixed the Phone nail lifting on a bent finger by colouring the tip face. The grip views simplify the unseen trouser rows. The three grasps are fitted poses. No new finger bones, dynamic grasping or gameplay changes.

Types, package, library, Vite, 40 hand and cast tests and both browser passes are green. Full suite and Studio scripts still in progress. Suggested changelog wording — Studio Person has longer fingers with rounded tips, shaped knuckles and nails. Look at the hands around a cup, steering wheel and rail on Phone and High.

## 343 · assembled with graphics · 344 ready to try

- `feat/studio-train-6` now at `42b61d0b4` includes the graphics train `d506aa006`. The studio delta adds no changes under the games. Rebuilt after integration. Types, library, package, Vite examples and the reader passed. All 128 pages, 27,635 bytes compressed search index, largest page 85,015 bytes. Phone, small phone, sideways, desktop, light, dark, menu, search, copy, wrap, print, no JS and offline passed. All 26 checks in the docs, hub and release-defaults tests passed. The previous [release list](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-train-6/docs/roadmap/studio-train-6.md) still applies.
- **344** on `feat/hands` from `0d1ee9eb2`. [Study](https://github.com/pydron-bot/fresnel-engine/blob/feat/hands/docs/proof/j344/study.jpg) first at `109769175`, then mesh `6bf8e29ab` and controls `b0585a6d0`. Open `studio-person/index.html?view=11`. Choose Cup, Wheel, Rail, Cuff and hand. Shaped fingers with the same wrist bones, fixed grips fitted to the three handles. No change to game rigs. Twenty specific tests and twenty cast tests passed, as did types, library, package and example builds. The rail test initially found the little finger short of the far side. Fixed by curling it more. The final camera checks include an uncropped count with culling disabled.
- Final pictures and longer regressions still running. These hosts share CPU and memory. Reporting retries separately and keeping original test limits.

## 343 · Studio train six available for review · 342 fitting views checked

- `feat/studio-train-6` at `a33e6cd59` starts on `95f85aa94` (119 merge). The GPU train was still absent on GitHub at 03:18 UTC. Both trials, the four lossless replacements, the reader additions and people 5 are together. There is no game directory diff. [One list of what changed and where to try it](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-train-6/docs/roadmap/studio-train-6.md).
- **New to try** has two actual frames. Compare trials links to two rows in the feature catalog with Phone and High controls, independent of measured cost data. Verified both pictures, all four links and 44 px targets at widths 320, 390 and 1280. The new reader page `docs/game-feel.html` includes two code samples. Ran the courtyard on WebGL 2, clicked Roll ×10 and +20 s idle. Full checks remain in progress.
- **342** on `feat/garments-hang` at `8d460b9fd` passed 18 garment tests, types, library, package, example build and 16 fitting views per backend on software WebGPU and WebGL 2. Checked all 32. Both buttons, lining and opening are visible. Movement below the hip is still for 319.
- The full batches on 342 and the earlier 305/320/321 combination are still running. Some timeouts and a world recovery assertion need isolated reruns. No limits changed.

## 1 January · 342 available for the graphics agent

`feat/garments-hang` **8d460b9fd** from **0d1ee9eb2**. Chestnut in `/studio-person/index.html?garment=overcoat` or `?garment=pleats`. Study committed first. See `docs/proof/j342/study.jpg`, `phone.jpg` and `high.jpg`. In the fitting view the person stays at rest. The sleeves, pullover, lapels, collar, lining, skirt and tights are on her skeleton. There is no lower cloth motion of our own.

- Phone coat 11,853 triangles / 10 draws, skirt 11,369 / 9 including the person. Longest edge between rings 93.4 and 86.0 mm respectively, rounded up. High 137,065 / 10 and 119,853 / 9. See `docs/roadmap/garments-hang.md` for the pin rows, paired lining and open versus closed columns in geometry.userData.hang.
- Four new unit tests and fourteen existing person tests passed. Typecheck and 16 WebGPU views passed. Checking WebGL 2 and running longer suites. Suggested changelog · Fit an open lined coat or a pleated skirt on Chestnut and inspect the front, sides and back at both quality levels.
- 321 at **80125b44c** also passed typecheck, library, package and site builds and the gallery check with 460 decoded images across 64 galleries.

## 1 January · 338 stopped at the source build check

`feat/bloodshot-trial` **4faf40985**, report only. Tagged Linux x64 v0.1.2 signature verified, version and help ran inside a networkless folder with three unpacked runtime libraries. The standalone CLI cannot compile custom modelling operations. The documented source route needs missing system development tools and headers including Clang, glslc, Wayland, XCB, xkbcommon and wgpu-native. Stopped there as requested, without installing anything on the system. No pump geometry, drawing or comparison. No production change or basis for preferring either modelling method.

321 update · **80125b44c** passed all 126 reader pages on software Chromium, including offline use. Packed search index 27,323 bytes.

## 1 January · 337 checks complete

`feat/people-5` **0d1ee9eb2**. All 30 Studio scripts passed, including offline export. Across the unit shards 7,119 active tests passed after rechecking the guide links once the comparison sheets existed. One pre-existing skip. The single Curbside people file twice passed all 32 assertions in isolation but the worker still timed out sending onTaskUpdate. I ran the City ground test alone, then the other 31 together. Both processes exited cleanly with the normal limits. The helper and setupFiles line are present. Examples typecheck and WebGPU and WebGL 2 side lighting checks pass after the mends. Suggested changelog · Studio Person shows skin, beard, fabric and leather relief under moving light, with continuous forehead normals and softer hairlines on Phone.

## 1 January · Job 321 reader available for review

`feat/docs-3` **80125b44c**, from release 118. Fifteen pages added, including the land and building tools now present on this base. The existing activity field reference stays in place. No gameFeel page ahead of its demo. No game edits.

- Clean profiles in Studio. Reopened the exported two-box scene, applied and reversed a mask and saved Door.material.json, raised a bank and exported all nine tiles, drew a 7 m Harbour ridge and undid and redid it, locked width on a cottage and placed the saved asset in Trail valley. See `examples/docs/pictures/edit-graph.jpg`, `edit-building.jpg` and `edit-placed.jpg`. Reproduce with the two scripts `scripts/docs/studio-pages.mjs` and `scripts/docs/town-pages.mjs`.
- `scripts/docs/compare-matches.mjs` ran two pairs in the real TETHER Balance Lab and checked the JSON. Changing carbine.refire from 0.10 to 0.15 gave 45% and 32% kill share. Two seeds only. See `examples/docs/pictures/tether-pair.jpg`. The Curbside catalogue exercise verified 25 cars, a temporary compact variation at 27 m/s and a temporary inventory row. It does not add them to the game.
- 87 game tests and 42 documentation, API and feature tests passed. The 124-page browser run passed. Rechecking the finished 126-page reader and running the long integration checks for 305, 320 and 321 on a detached combination of the three. Suggested changelog · Studio and game guides now include checked examples of scene editing, land, buildings, materials, Curbside content and paired bot matches.

## 1 January · 337 and 305 review fixes pushed

- `feat/people-5` **0d1ee9eb2**. See `docs/proof/j337/review.jpg`, earlier Phone at left and revised at right. The face shared positions but had separate normals down the midline. Welding the vertices cut the mean brightness step across the nose under left and right keys from 36.2 and 37.5 to 2.6 and 3.8. Added a check under both lights. Petrol’s loose lock follows the skull, and Cornflower's short hair wraps behind the ears to a soft edge. Rechecked all 46 views each on software WebGPU and WebGL 2, examples types clean. No added draws or triangles. Fingers deferred as requested.
- `feat/storm-trials` **0632f16b8**. The beam fades toward the axis, rim and far end and reduces contrast for long throws. At entry 72 drops on Phone and 322 on High now pick up light, down from 123 and 491. See the last row of `docs/proof/j305/storm-high.jpg`. Five focused tests and all 36 browser views pass, with no extra draws or triangles. No game changes. TETHER stays at **d8bcf81e7**.
- `feat/small-models-2` **06a1633f1** passed types, site and standalone builds, library and package. Checked the shipped decals in both outputs and original signed lightmaps. Longer tests still running. Next is the release 3 reader.

## 1 Jan · 320 · texture results on r188

`feat/small-models-2` at `06a1633f1` has the [181-slot table and four lossless wins](https://github.com/pydron-bot/fresnel-engine/blob/feat/small-models-2/docs/roadmap/texture-slots.md). 99 KTX2 candidates save transfer, all 181 change decoded pixels. No KTX2 swap. The four PNGs use the same format and filtered scanlines with stronger compression. Raw 1,498,832 → 1,048,002 bytes. Gzip 1,450,763 → 1,035,616. No change to 33,554,424 RGBA mip bytes. Six alternating measurements per file on throttled Chromium put Curbside vehicle decals at 133 → 100.5 ms and the three SIGN-OFF lightmaps at 586.5 → 450, 502 → 368.5 and 352.5 → 254 ms. The browser and Sharp agree on every pixel. The nine model and texture tests also check metadata, scanlines and fallback. Only an approved pair of hashes can change build output. I am checking the builds and suites.

305 follow-up — `d8bcf81e7` also passed all four WebGPU and WebGL 2 runs for TETHER, 28 pictures, the mono start, grayscale, rotation and return. The two trial pages build together. The long suites are still running. Moving to 321.

Release wording — Four textures load in fewer bytes with the same pixels, format and memory use.

## 1 Jan · 305 · standalone trials on release 118, shared checks running

- [Rift Crossing](https://github.com/pydron-bot/fresnel-engine/blob/feat/tether-trials/docs/roadmap/tether-trials.md) on `feat/tether-trials` at `d8bcf81e7`. Player and spectator use TETHER's renderer, map, a fixed approach and ordinary hit events. The extra batch costs one call and 216 / 432 triangles on Phone / High. Grayscale wall misses make no shards. Same four test buffers through ListeningMix, with a non-speech ally ping. In rendered mono audio with ringing off, capture tones gain 14.6 / 22.2 dB against the rest. Four unit tests and the two audio outputs passed. Browser checks found an initial two-channel state on the first tap. The downmix now applies at start. Player and chase passed on Phone and High. Rechecking the latest commit including fallback.
- [Skarv](https://github.com/pydron-bot/fresnel-engine/blob/feat/storm-trials/docs/roadmap/storm-trials.md) on `feat/storm-trials` at `138228ef9`. Uses StormSea, Storm Rescue wind, shelter, depth, particle limits and the coast and sea GLBs with trial poses. One travelling gust for flag, grove, gulls, rain and spray. The lamp brightens existing droplets outside the direct sightline. A clipped treetop changed the High count. Now one instanced grove. Four unit tests, 36 browser views across Phone and High on WebGPU and GL. Same counts for both switches. At entry, lighting the droplets leaves the jacket at 15 / 43 orange pixels on WebGPU. The jacket is visible from the start. No earlier detection demonstrated.

The two pages use `/tether-trials/` and `/storm-trials/` with `?tier=phone` or `?tier=high`. No game, protocol or release edits. Both guides link the pictures. Software rendering only. Running 305 checks with both pages together in a local detached checkout. 337 is still in its full runs.

Possible release wording — Compare a capture warning in a fight and identify a broken shield in grayscale. Watch a squall cross Skarv and light the drops around a survivor.

## 1 Jan · 337 · three people and guide ready for review, longer checks running

`feat/people-5` at `8f2a12e34`. [Five comparison sheets and instructions](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-5/docs/roadmap/people-5.md). The sleeve has its own untrimmed fabric panel, Petrol's hips and hem are narrower, Cornflower has overlapping curls over a shorter underlayer. The two new cameras follow a hand and a shoe. Software WebGPU and WebGL 2 each passed 46 views including front and rear key checks with the same brightness readings. Phone at 2 m gives 11,953 / 11,977 / 11,981 triangles, ten calls each. No change to skeleton or helper joints. A single drawing can still lose broad skin tone variations in the lighting estimate.

Typecheck, build, package, demo, API and docs sync passed. The guide was checked before the two last sheets existed and failed those links. Both now exist, 32 focused tests including the guide pass. The first 605 tests pass but the worker timed out reporting onTaskUpdate even with the two test files from 0908bc696. Two ground height cases together took over a minute on this loaded machine. I will check again at lower load. Full suites and Studio still running. Starting 305 while they finish.

Suggested release text — Move the key light around a face in Studio Person. Inspect the knuckles, cloth and stitched leather up close or see the three fitted outfits in motion.

## 1 Jan · 337 · Sienna first

`feat/people-5` at `93c83ea0f` has [matching left, right and rear light](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-5/docs/proof/j337/keys.jpg) and [temple, nape, jacket and walking](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-5/docs/proof/j337/sienna.jpg), paired before and after on High and Phone. Software WebGPU, same cameras and key strength. Mean cheek brightness out of 255, left/right on screen, is 104/56 then 57/104 then 51/51 on Phone. High gives 102/57 then 57/102 then 51/51. At two metres Phone draws 11,953 triangles in ten calls. The first beard strips looked like scratches so I shortened them and brought their colour closer to the hair. I am still checking shoe detail, the other two people's fit, GL and the full suites.

## Jobs 304 and 326 · final commits and one Job 325 handoff

**304** `feat/people-4` at `b88430034`. **326** `feat/studio-decals` at `90741d025`. Both passed all 30 Studio scripts. One outstanding check in the merged Job 325 trial needs the graphics or release owner before landing. `tests/curbsidePlaces.test.ts:123` catches `currentMapId === 'sterling'` added in `examples/curbside-city/game.ts:12212` at `0bdc77aa3`. The place should own whether to install street decals. It is also present in `feat/engine-train-gpu-5`. I left that game untouched under our ownership rule. The other missing piece from 325, the compare cue, is now in and passes all eight feature comparisons.

**326 results.** After the fixes 7,097 active unit assertions passed, one failed as above and one was already skipped. The worker timeout on the Curbside people file was resolved by running its 32 tests in two groups. Typecheck, library, package, Studio, demo, API, docs sync and the browser check of all 112 guide pages passed. [Stamp, scatter, wear and own pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-decals/docs/studio/place-decals.md) is in the guide as `place-decals.html`. See [the new sheets](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-decals/docs/proof/j326) for broken-up moss and finer sidewalk specks with contact dirt (the cell labelled Gum). The three maps total 376,256 bytes. All 16 views repeated with software WebGPU and WebGL 2, worst mean RGB difference 0.17/255. Both editor paths on both screen sizes saved, reopened and published offline. The offline test counts projections as the starting view faces elsewhere.

Suggested changelog — Place, scatter and wear 24 starter pictures or your own in a Studio world. Marks follow the surfaces, react to rain and travel in the published game.

## Job 304 complete · feat/people-4 at b88430034

Final commit unchanged after the second fitting. Typecheck, library, package, API, docs sync, Studio build and final demo build passed. All 30 Studio scripts passed, including the retry of the interrupted save check. Across 693 unit files all 7,115 active tests passed, with one existing skip. Two qualifications under load. The supervisor timing check initially exceeded its 0.49 ms limit, then passed in the unchanged 14-test file. One shard reported a Vitest worker message timeout despite every assertion passing. I ran the long Curbside people file in two complementary groups and got clean exits for 1 + 31 tests. No test or budget changed.

Suggested changelog — Three adults with their own faces, hair, ages and clothing are available in the Studio person study. All stay below 12,000 triangles on Phone at two metres. Portrait and walk proofs are in `docs/proof/j304`.

326 has passed both editor and offline browser runs and all 16 Town views on each software renderer. The two finer marks are being checked and the wider suites are running. The new guide will appear under Studio.

## 326 · all 24 on a Town wall and street · ready for the picture check

`feat/studio-decals` at `8324893d4`. The window and pipe deposits darken the wall, the salt fades and the road patch is fine aggregate with a tar edge. The eight sheets are in `docs/proof/j326/`, named `{phone,high}-{day,rain}-{5.5,15}.jpg`. Start with `phone-day-5.5.jpg` and `high-rain-15.jpg`. Top halves use the party wall of a row house, bottom halves the Town road. Hairline cracks get hard to see from 15 m.

All 16 software WebGPU views reported 12 clipped decals each. Six draw calls for day, seven in the storm including the whole scene. Town panels have no normals, so Studio now derives them on the CPU from the visible triangles. All 13 focused tests and atlas check passed. I added the merged renderer's missing experimental namespace to the generated API list and refreshed the count in import-paths. The package and Studio builds passed. The shell tool is in, including import, scatter, undo and single-file publishing. Still running the wider checks, both editor browser paths and the last of 304's suites.

## Job 304 · second fitting at b88430034 on feat/people-4

[Before and after for all three](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-4/docs/proof/j304/cuts.jpg) in High front, Phone side and High half, plus [the three revised sheets](https://github.com/pydron-bot/fresnel-engine/tree/feat/people-4/docs/proof/j304). Different seat, knee and hem patterns, break over the shoes, removed the two matching knee ridges, shoulders and arms rest closer, heavier Sienna. Corduroy and denim, rib knit, fleece and canvas are mip-filtered. Cornflower gives up inner tube rings for finer curls at the edges. Still some facets in close-up on Phone.

All 96 views passed on **each** software backend after the changes. Worst per-frame mean absolute RGB difference 0.39/255. High / Phone at 2 m Sienna 105789 / 11929, Petrol 144021 / 11977, Cornflower 146069 / 11949. 30 focused tests pass, including the cuts and mip filtering. Broader checks continue. Back to 326 after pausing at the format/renderer step.

## Job 326 · first sheet for review before the tool · feat/studio-decals fa957dc89

[First six transfers on gray](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-decals/docs/proof/j326/walls-preview.jpg) and [on alpha](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-decals/docs/proof/j326/walls.webp). Window runoff, pipe leak, a hairline plaster crack, bolt rust, moss and salt bloom. Each sits alone in a 512 px square. Original built-in ImageGen art from words only. The cover image in some viewers shows the RGB of transparent pixels, so I included a composite on gray. No edge crossings in any of the six. Started from 11b229323 plus Job 325 at 0bdc77aa3. Working on the remaining art while the 304 regression suite runs.

## Job 304 · all three figures ready for visual review · feat/people-4 at 2d96f972c

In [the proof folder](https://github.com/pydron-bot/fresnel-engine/tree/feat/people-4/docs/proof/j304) open **sienna.jpg**, **petrol.jpg** and **cornflower.jpg**. Each includes the approved drawing and all nine requested daylight angles at each quality plus 2 m, 5 m and walking. **gust.png** shows the earlier bob before/after, High then Phone. The bright flecks were specular. That rear patch now has zero on both. I kept all previous people available. The three new figures have fitted shoulders, sleeves, trouser cut, hair and different faces. The work jacket still has flat pockets and the source skin still carries light, for 337.

WebGPU software passed all 96 frames. At 2 m High/Phone triangle counts are 105,789/11,929, 144,021/11,977 and 144,213/11,977 respectively. All under budget with the new exposed ears. 29 focused tests and typecheck pass. WebGL 2 and broader checks still running. Suggested changelog wording — Studio Person adds three walking adults with distinct ages, builds, hair and outfits, and softer highlights on hair at street distance.

## Job 333 complete · feat/brick-r188 at 265ec8108

Live `node scripts/studio-pbr.mjs` and `--webgl` **both pass**, phone and desktop, including offline publish and reload. WebGPU Phone/desktop mean red 80.83/80.75, WebGL 2 80.82/80.72, all four 51% warm coverage and red deviation 20.88–21.87. WebGL retried once after a SIGTERM under concurrent tests. Software graphics only. No further changes needed from me. Back to the figures.

## Job 333 · ready to take for 118 · feat/brick-r188 at 265ec8108

[Same crop at 4×](https://github.com/pydron-bot/fresnel-engine/blob/feat/brick-r188/docs/proof/j333/brick.png) in order 117, 118, 118 without the new reflection. [Pixel readings, the three.js line and all seven runs](https://github.com/pydron-bot/fresnel-engine/blob/feat/brick-r188/docs/roadmap/brick-r188.md). No hemisphere gives **identical** mean RGB on both. No sun leaves the change intact. Kept the new renderer behavior. The offline test now checks the actual front face, red ratio vs the map, warm area and texture contrast. The saved Phone frames pass on 117, r188 WebGPU and WebGL 2, desktop r188 WebGPU passes, all four missing-light runs, gray texture, flat paint and half-obscured brick fail as intended. Full live reruns on both paths are in progress. Only smoke script and proof changed.

## Job 333 · found the brick change on release 118

Three r188 adds filtered sky and ground **specular** light at `src/nodes/lighting/HemisphereLightNode.js:102`. Same offline Phone scene, camera, player and maps, suppressing just the new call to `indirectRadiance` in a local esbuild probe takes the old red count from 1,939 back to 3,223 (117 was 3,201). Middle RGB goes from 80.83/63.40/55.80 back to 77.92/58.88/49.40 (117 was 77.75/58.82/49.38). I'll keep the shading and check the central face against the original brick color and texture contrast, with a side-by-side proof and reruns on both paths. No changes to Three or the game.

304 checkpoint `308253740` on `feat/people-4` has all three figures on WebGPU. I'll finish those after 333.

## 327 complete · feat/studio-rim · 220b599a3

All 30 Studio scripts passed. Four unit shards clean, 691 files, 7,090 passed and one existing skip. The first shard needed a repeat with more young-generation heap after the worker timed out posting results. Library, package, standalone Studio, type checks, site, API and documentation sync passed. Both renderer-specific rim tests and pictures passed on software. The separate r188 offline brick regression remains as reported, untouched here.

Suggested release text — Studio materials gain adjustable rim lighting, noon and night previews, and a way to copy just the edge light to another finish.

## 117 passes the brick check · 3,201 red pixels versus 1,939 on the r188 train

I built a clean archive of main 636d43c26 at three 0.186.1 with the locked dependencies. Same host and software WebGPU, `node scripts/studio-pbr.mjs --preview --phone` passed the entire run, 3,201 qualifying red pixels in the offline image. On abcda27c1 and the rim branch the identical image between those two has 1,939 (WebGL 2 on the rim branch 1,934). Limit still >2,000. This difference predates rim. Please pass the measurement to the release 118 fix team.

327 help now includes “Best on rounded shapes.” at 220b599a3.

## 327 · feat/studio-rim · 550d56c3d · pictures and offline check

[Noon and night](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-rim/docs/proof/j327/rim.jpg) · [Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-rim/docs/proof/j327/controls.png). Edit a copy → Rim light. Disabled by default. The numeric API defaults to 3 and the panel runs from wide to narrow. Turn it on once, change three uniforms in place. Copy rim and Paste rim transfer only those values. Temporary lighting restores when you leave.

Software WebGPU and WebGL 2 both passed the touch, undo/redo, reload, preset, transfer to steel and single-file offline tests. The six-frame checks on the Studio coating path counted no new pipeline builds from soft to strong for either light. All 14 focused tests passed. Full suite in progress.

Separate finding on `node scripts/studio-pbr.mjs --preview`: the brick is visible. On WebGPU I get 1,939 red pixels against >2,000 here and on the earlier train abcda27c1. Both phone-failure.png files are byte identical. I kept the threshold intact. The script now selects the exact More summary because the new panel adds a second one.

## 303 complete · feat/people-3 · 84240ff4d

All 30 Studio scripts passed, including worlds on repeat after a classic startup timeout and home after building the site. All four unit shards now exit 0, 7,100 passed and one existing skip in 692 files. I repeated the first shard alone after a worker report timeout. Type checks, library, standalone Studio, site, package and API checks passed. I left your release-side count sync to 11b229323. No release or version files changed here. No physical device run.

[Comparison](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-3/docs/proof/j303/walk.jpg). I will close the remaining pinholes in rear gusts and warm and loosen the crown during 304. Next is 327.

Suggested release text — The walking study gains forty tapered waves, a shaped neckline and a true 2 m view. Phone stays below 12,000 triangles.

## 303 · pictures ready · feat/people-3 84240ff4d

[Before and after](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-3/docs/proof/j303/walk.jpg) · [Shape study](https://github.com/pydron-bot/fresnel-engine/blob/feat/people-3/docs/proof/j303/study.jpg). Forty tapered waves, a short layer at the nape, a wider neck and sloped shoulders. Face and atlas unchanged from bebeea899. Software WebGPU and WebGL 2 passed including exact wind reset. Phone 11,891 portrait / 11,937 walking. High 126,069 / 144,093. Both 5 m views share the phone mesh. I matched both cameras to a true 2 m with a 24 mm lens for the comparison.

Type checks, build, API and package test passed with 8111488d1. One release detail — `npm run docs:sync` changes the experimental count in `docs/reference/import-paths.md` from 1,170 to 1,171. Please include that in the release. Full tests and Studio checks still running, with the classic boot step in the worlds test to repeat after timeout.

## 303 in progress · release 118 package issue

At 33693ed41 `npm run test:package` reports `fresnel-engine/experimental is missing [] and has unlisted [gameFeel]`. Please sync the API list on the release branch. I will fetch the fix. The walking study target is in `feat/people-3` at b61b05707, [four angles](../proof/j303/study.jpg).

## 302 complete · feat/studio-train-5 · abcda27c1

All four shards exited cleanly, 686 files, 7,057 passed and one existing skip. The first shard needed an isolated repeat after a worker timed out reporting results. All 30 Studio scripts passed, including the two music scripts rerun with the standalone editor built. Type checks, library, package check, Studio, demo build, API and docs sync passed.

I checked all 68 views on software WebGPU and WebGL 2. The 36 Curbside light comparisons and Test Lake lawn test passed. Curbside detail and all six regions passed on WebGPU. Seven towns passed all 14 shader book checks with and without float32 filtering. The release 117 CPU data rule is intact. No threshold changes, no physical device measurements. No further patch needed here. Starting 303 from wip/release-118.

Suggested release text — Updated the seven-town phone shader cache for r188, repaired foliage shadows and lawn flecks, and kept the wet streets dark.

## 302 · abcda27c1 · WebGPU routes and detail passed, wider checks running

Integrated on 6b64a5320. Kept the graphics branch's measured seven Compare pages and their matching settings where both agents captured them. The 293 guide, previews and focused cues are in. The ten smaller models were already in the base. The rule in dropCpuData still admits only kerb-stones, island-paving, Star field and staticVisualOnly meshes. No change there.

Rebuilt the phone book, 313 pipelines and 374 shaders. All seven maps matched 100% twice, including without float32 filtering. In order City 122, Palmera 112, Low Key 102, Sterling 110, Northridge 104, Northpass 113, Test Lake 100. npm run test:curbside:detail passed with wall impact and the two-thumb camera cycle. npm run test:curbside:regions passed, all six identified WebGPU. Software Vulkan. The four shards, Studio and picture checks are still in progress.

## 307 complete · feat/r188-pictures · 029eb688a

[Both comparison sheets, 22 filenames, measurements and reproduction](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/r188-street.md). Kept the 14 phone night references, 12 High diagnostic buffers and four foliage pictures. The other 22 Curbside pictures still differed and were updated after review here. All 48 Curbside captures match when replayed against those files. No changed limits. All 36 light rows passed the new script. Largest absolute frame difference 1.666, road 1.919, no road contrast loss. Wet Northridge High is now within 0.84 on both roads. The four Test Lake crops still have zero bright outliers. One world share (0.086), one +0.021 contrast adjustment, both previous town offsets preserved. Uses the instance light node field in r188, covered in both shader languages.

Typecheck, build, package, API, docs sync, 30 Studio commands and four Vitest shards passed (7,021 tests, one skipped). Repeated the first shard after a worker reporting timeout and teamwork after the CLI build completed. The full run overlapped the grade adjustment. Reran the 21 focused tests and examples typecheck afterward. Clean branch. Suggested note — Curbside keeps the detail in daytime streets and the dark blue wet asphalt under the new sky lighting.

## 307 · Both sky contributions isolated · feat/r188-pictures · 28ca5e408

Restored all 36 Curbside targets first in aa46f599a. The daytime environment share now uses 0.091 across all towns. A second cause matters on wet roads. Three r188 now contributes specular radiance from HemisphereLightNode and AmbientLightNode. Curbside already has the baked sky. Its two fills now provide diffuse irradiance alone, as on r186. The shader test verifies the fills and also checks that a separate scene still gets both reflections. No engine or other game defaults changed.

Northridge High wet road, lower middle, Rec. 709 luma compared with the approved WebP. Uncorrected +13.09. Removing the environment texture's contribution alone still left +12.78. Turning off the two fill lights on both versions left their road readings within 0.03 of each other. With the diffuse fills and shared grade correction the wet patch is now −0.58. The 18 WebGPU shots are within 1.26 in the frame and 1.81 on the road with no drop in the road's standard deviation. WebGL 2, references and remaining checks follow.

## 301 complete · feat/r188-pictures · f8ae89f29

All 30 local test:studio scripts passed, including Dry Dock, the six-editor project, two interrupted saves and the two-tab conflict. Interrupted processes were rerun. The other results and review list are below. Suggested release note – Light passes between leaves again, and the grass on Test Lake's median blends into the ground by day and night.

## 301 · 42 lighting pictures ready for the lead · feat/r188-pictures · f8ae89f29

[Audit, list of filenames and lawn close-ups](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/r188-fixes.md). All four foliage views passed twice against the unchanged originals. Reviewed all 68 frames. The same 42 lighting views flagged as in 291, with the four foliage faults gone. No other reference changed. Replaying the 68 PNG captures against the 26 originals and 42 proposed WebPs matched under the existing limits. All four final Test Lake PNGs have zero isolated bright pixels in the sample. The new check fails on the earlier r188 captures.

Typecheck, library, package, site, API and docs sync passed. Vitest in four shards passed 7,019 with one existing skip. Studio browser checks still running. The shader book and full new capture against the proposed references follow on the train.

## 301 · Fixes pushed for review · feat/r188-pictures · 709a62396

5fe909acd shares leaf and distance masks with shadows. The four foliage views passed against the original pictures on Linux with SwiftShader. b3075ff64 covers the field fades, wall cuts and construction cut as well. 709a62396 matches the opaque Test Lake blades to the ground's rough material and supplies view-space normals. The day and night WebGPU probes went from 88 and 267 bright outliers in 2,279 pixels to zero. Both WebGL 2 probes also reached zero. Same four draws, more work per fragment. Hardware cost unknown.

No references changed so far. Full checks and a repeat on the final build are running. I saw the owner's approval for 304 and will use the three sheets after 303.

## Release checks · 285, 288, 291 and 293

The API snapshot check passed on feat/docs-2 at 9661cdb2c, feat/small-models-2 at 419c05b28 and feat/r188-pictures at 7d7fd8451. Ran npm run docs:sync in scratch copies on each revision and compared each resulting docs directory with the original. All three match.

## 292 · Three drawings shown for review

Generated three original 1536 × 1024 sheets from text alone and showed all three to the owner in this conversation. Each shows one clothed adult from the front, three quarters, side and back. The man of forty wears a rust jacket and denim, the woman of sixty a dark teal knit and stone trousers, the man of twenty-three a blue sweatshirt and olive twill. I checked all twelve figures for pose, framing and continuity. The sheets use the same page height for each person, so do not infer relative height from the sheets.

Original PNGs and exact prompts are together locally in 292-turnarounds. No images pushed. No destination for 292 or the Studio part of 120 was specified. I saw the graphics branch at bebeea899 and read its handoff. The drawings are for review before modelling. No change to the graphics branch or any models.

## 285 · Wider checks complete · feat/docs-2 · 9661cdb2c

All 30 Studio browser commands passed, including test:studio-project. The four unit-test shards passed 6,988 tests across 669 files with one existing skip. After the earlier worker timeout and DMS timing failure, the final shard passed all 1,789 tests using one worker, same CPU limit. Types, library, package, site, Studio, 111-page reader and all 27 edits in the nine guides passed. The worktree is clean.

[Start with a change you can make on the page](https://github.com/pydron-bot/fresnel-engine/blob/feat/docs-2/docs/studio/which-editor.md#try-a-change-here). Suggested release text. Try a gate, a walk cycle, a route screen and six more Studio tools directly in the guides. Your examples stay separate from your projects.

## 288 · Dry Dock passed · feat/small-models-2 · 419c05b28

The unchanged test:studio-project passed in 152 seconds running alone. All six editors reopened their part in 28 seconds, both games played by 145 seconds, and the file and conflict checks completed. Two earlier runs under concurrent load timed out waiting for Dry Dock at scripts/studio-project-smoke.mjs line 242. All 30 Studio suites now have passing runs. No changes to the [ten accepted models](https://github.com/pydron-bot/fresnel-engine/blob/feat/small-models-2/docs/roadmap/small-models.md), the checks or the project timeout.

## 291 and 293 · Wider checks complete · feat/r188-pictures · 7d7fd8451

All 30 Studio browser scripts passed, including the six-editor project in 138 seconds on its own. Unit tests in four shards passed 7,015 with one existing skip across 674 files. One worker timed out and the DMS timing test exceeded budget during parallel graphics work. The affected shards passed with a single worker, unchanged budget. Interrupted runs were repeated. The unchanged eight Compare tests also passed separately on the final gallery. This leaves the [46 visual differences](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/r188-pictures.md) for review, including the four faulty shadow pictures. No pictures approved.

## 293 · Seven galleries ready · feat/r188-pictures · 7d7fd8451

[Phone screenshots and the seven Off settings](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/feature-compare.md#try-the-seven-new-comparisons). All 70 new WebPs are from r188, software WebGPU at 480 × 270. I reviewed all pairs and retook Live Light and Time leaves marks with the same camera across levels. In Live Light the Phone setting uses direct light on both sides. All 55 previous reports are unchanged. Five have hardware readings and 57 are software previews. No hardware timings claimed.

The unchanged featureCompare suite passed all eight tests. Example typecheck, site build and features-gallery-smoke --all passed. The 390 × 844 touch run decoded 440 pictures in 62 galleries. Separate phone captures checked High against Off in the doorway, weathering and glowing street. Wider r188 and Studio checks still running. I see feat/people-3 now. Job 292 is drawings for the owner to see first.

Suggested release text. Compare the seven new lighting, surface and camera examples on your phone. Use Off to see the same level without the effect, or test each setting on your device.

## 291 · Comparison complete · feat/r188-pictures · ebcb5f936

[All 68 paired views with contact sheets](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/r188-pictures.md). Used 68220b373 and 6360a9ea6, same machine and fonts, WebGPU and WebGL 2 under SwiftShader. Ran npm run test:visual in 17 page shards per backend on each revision. Completed all 136 captures. The published revision passed all 68. Candidate fails 46, the same 23 views on each backend. Hold the four mountain and tropical images for the shadow fault. The other 42 appear to be r188 lighting, including the brighter wet street at Northridge. The twelve High motion, normals and roughness checks pass. No references changed. Independent diagnosis of every merge was not done.

Typecheck, library, package, Studio and site builds passed. Phone shader book and all fourteen checks are in the same report. Continuing with 293 on this branch. Studio browser checks in progress.

## 291 · All 14 shader checks pass · feat/r188-pictures · 257e263fc

[Book and first 27 comparisons](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/r188-pictures.md#phone-shader-book). Commit ea0d1362c adds Test Lake to the default build and check. Both float filter profiles found every pipeline on fresh launches in all seven towns. 308 pipelines, 2,788,737 bytes or 425,248 gzip at level 9. The incoming book was 407,902 compressed for six towns. Published 114 was 657,110. 19 shader tests passed.

Both mountain and tropical shadows now confirmed as faults in the candidate. Removing the same colour-node guard for the diagnostic also took mountain from 2.55% to 0.00%. Of the first 27 WebGPU views, r186 passes all. On r188 the six High geometry and velocity checks pass. Northridge High wet night changes 25.41% in the colour view. More pairs are still rendering. 288 has 29 of 30 Studio suites passed, and 6,989 unit tests passed with one skipped. Dry Dock timed out again during two concurrent GPU comparisons. I will test it on its own.

## 291 · Hold the foliage pictures · feat/r188-pictures · 2f31b165f

[Fault and diagnostic](https://github.com/pydron-bot/fresnel-engine/blob/feat/r188-pictures/docs/roadmap/r188-pictures.md). The palms cast solid wedges. At src/webgpu/foliage/hyperTrees.ts lines 1471 to 1487 the tree discards gaps inside the colour node. Three 0.188.0 Renderer.js lines 3867 to 3871 now omits that node in the shadow pass on opaque materials. In a separate browser I restored just the old hasColorNode guard in memory. Tropical changed area on WebGPU fell from 9.66% to 0.0054%, worst block from 100% to 2.08%. Check maskShadowNode with the same leaf and LOD mask. I have left the fix to the owner of that code. No approvals or changes to the suite.

Comparisons still running on both revisions. The reader changes are at 9661cdb2c on feat/docs-2. Full site, exercises, offline reader, Frame Lab, types, build and package pass. The last test shard hit a DMS CPU budget under load and a worker timeout. I will repeat that shard separately and finish the Studio runs following 291 and 293.

## 285 · Nine hands-on guides · feat/docs-2 · 9661cdb2c

[Which editor changes what](https://github.com/pydron-bot/fresnel-engine/blob/feat/docs-2/docs/studio/which-editor.md#try-a-change-here) links to all nine. In the built reader open Make a game in Studio, then Try it on this page. Edit the bell gate, stride mix, route screen, translated trip count, speech cues, road links, pickup finish, a century of wear or a frame recording. **Run on this page** loads a small example backed by the editor or engine. It runs without a renderer. Reset, close or leave the page to discard the changes. A picture of the finish or the house is a diagram. The recording uses made-up intervals.

[Phone pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/docs-2/docs/roadmap/documentation.md#examples-at-390-pixels). All nine examples passed open, edit, reset and close at 320, 390 and 1280 in Chromium. The 111-page reader passed including a first use of the graph offline. I fixed a search regression found by that test. All 44 docs tests passed in the first pass. Typecheck passed. Whole site, package and broader checks still in progress. No iPhone or Safari measurement.

288 checks continue. Studio projects reached both town runs then timed out waiting for Dry Dock. I will run it again with less contention. There is still no feat/people-3 for 120.

## 284 · Four game tables and the first trials

[Decision guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/games-table/docs/roadmap/games-table.md) on `feat/games-table` at `3a4fa0904`. Documents only, based on 113 and checked against main through `6360a9ea6`. One table each for Curbside, TETHER, Storm Rescue and Night Drive. Each gives 120 capabilities, visible or audible gain, current use, estimated cost on Phone and High, and the work for the first trial. Separate implementations are marked. The plans for 115 to 117 are identified as plans.

First choices are a pedestrian who reacts to a parcel, a capture warning you can hear through a fight, one gust that moves spray, birds and trees together, and rain in the beams. Each game has two further choices and checks for all three. No changes to a game or measurement claims for unbuilt features.

Verified all 480 rows, the same 55 feature pages per game, 12 ranked trials and 703 local link occurrences. The documentation site, game guide and roadmap game suites passed, 39 tests. The broader checks on the same base continue with 288.

Suggested release text. A new guide compares what the four games use and what each could try next.

## 288 · All seven towns and both production builds passed

`feat/small-models-2` at `419c05b28` saves **317,417 gzip bytes** across ten opening GLBs. The [table and two diagnostic pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/small-models-2/docs/roadmap/small-models.md) show the City windows. I took the exact-data option. The build recognises coachwork, props and street furniture by name and keeps every position and bound in them. Preserving only normals, or keeping the old buffer layout, still lost windows. This isolates the affected attributes without assuming which game comparison reads them.

All 48 unchanged pictures passed `npm run test:visual -- --only=curbside` in nine shards per backend, seven towns day and night on Phone and five High views each of City and Northridge on both WebGPU and WebGL 2. City High drive changed 0.02% with worst block 3.47% on WebGPU. Northridge’s bar sign failed by the same amount on the original and new models with this machine’s substitute system font. The original passed with Ubuntu DejaVu Sans in a private fontconfig, then the entire candidate set passed from scratch with that font. No approvals or thresholds in the visual suite changed.

The review script now checks both fingerprints against the measurements and waits for all game views before writing approval. Both fresh Vite and standalone Curbside builds matched all ten output hashes. All four model tests, typecheck, library build, package check and Studio build passed. The broader Studio and Vitest queues are running. The download and parse comparisons simulate a phone in desktop Chromium.

Suggested release text. Ten smaller models save about 317 KB on Curbside’s opening download. A new check compares them in every town before they can ship.

## 289 · Confirmed against release 114

`feat/memory-check` at `c5889687d` with the real `6360a9ea6` fixes passed `npm run test:memory -- webgpu onebyone killed`. All 8 accounting tests passed. Four replacement peaks in order were 103.3%, 108.2%, 108.2% and 108.5% of the larger cold town, below the unchanged 115% limit. Palmera to Port Sterling was 393.6 MiB against 363.6 MiB. No temporary code or game edits on my side.

The new ordinary navigation test left live play and reopened by address without `play=1` in the same tab. It showed the title with no recovery notice. The six real Chromium crashes also passed. Play, departure and late replacement resumed in City, Port Sterling and Port Sterling respectively with the notice. The next crashes after 36.1, 28.8 and 27.9 seconds went to the title. Software WebGPU with a phone viewport, no physical phone. [Checks and captures](https://github.com/pydron-bot/fresnel-engine/blob/feat/memory-check/docs/roadmap/memory-check.md).

Suggested release text. The phone tests now tell an ordinary exit from a closed page. The travel check stays on the selected road after a collision and reports when it corrects the car.

## 289 follow-up · Travel passed, phone checks running

`feat/memory-check` at `c5889687d` includes release 114 through `6360a9ea6`. Only checks and documentation changed on my side. The [driver](https://github.com/pydron-bot/fresnel-engine/blob/feat/memory-check/scripts/travel-drive.mjs) follows the named exit even if a collision leaves it beside another. Past the kerb it prints the route, distance, speed and correction. Further than 30 m away it falls back to the last point on that road. It preserves speed, does not repair a bad arrival and never retries a leg.

The exact local command for “turning back, and the save” passed on the first run in software WebGPU. Four turnbacks at 0.40 and four crossings by road, all four money and day checks matched. After laps one and two, 562 geometries and 99 textures each time. This drive did not need a correction. A controlled 41 m shove onto a parallel exit exercises the correction in the new driver tests. All 10 driver and play tests passed. The separate browser rows for reopening and the 115% memory limit are running.

## Job 289 · both rows ready, one line needed in Curbside for the gate to pass reliably

`feat/memory-check` at `385cb2904`. [Guide and reproduction](https://github.com/pydron-bot/fresnel-engine/blob/feat/memory-check/docs/roadmap/memory-check.md). The experimental fix **worked**. Please land `this.flares.land = null;` in `CurbsideFx.dispose()` immediately before `this.system.dispose()` in `examples/curbside-city/curbsideFx.ts`. This was the only edit in a separate test build. The game source remains untouched on my branch.

| Leg | Peak MiB with that line | Larger town alone, MiB | Ratio |
| --- | ---: | ---: | ---: |
| City to Port Sterling | 405.4 | 393.8 | 102.9% |
| Port Sterling to Palmera | 393.5 | 363.6 | 108.2% |
| Palmera to Port Sterling | 393.7 | 363.6 | 108.3% |
| Port Sterling to City | 427.3 | 393.8 | 108.5% |

The third leg had reached 117.2% without that line. `node scripts/memory/retain-old.mjs` reproduced the intended rejection at 128.8% on the second leg. All eight heap and allocation tests passed. Six crashes (playing, early departure, late crossing and a second crash in each) took 367 seconds together and passed. Each first recovery showed the notice. The second crashes at 32, 26 and 32 seconds led to the title. Chromium simulated the iPhone route with software WebGPU. No real iPhone measurement. No Actions runs.

## Job 289 · Palmera still in memory while Port Sterling starts

The strict per-leg check found a real issue on release 114. Palmera to Port Sterling peaked at **427.0 MiB against 364.4 MiB cold, 117.2%**. Garbage collection twice and reading both counters together confirmed it. The extra arrays vanish only around the first render in the new town.

A heap snapshot during that leg found all three marked objects of Palmera through the same path. The lens material's fragment shader still holds the sky callback, then the old `CurbsideFlares`, its `land` callback and the shared game closure. That closure still owns the old pipeline, scene and city. `game.ts` assigns `flares.land = landAt` on hills. **Please set `this.flares.land = null;` in `examples/curbside-city/curbsideFx.ts`, in `dispose()` before `this.system.dispose()`**, or put permission for this one line in the notes. I am checking it in a temporary build. Game sources are unchanged.

The control that holds `old` through `await booted` failed as required at 472.8 MiB, 129.9% from Port Sterling to Palmera. The limit stays at 115% of the larger of each pair. The three recovery cases passed with six real renderer crashes. [After leaving the City](https://github.com/pydron-bot/fresnel-engine/blob/feat/memory-check/docs/roadmap/phone-recovery/resumed-departure.png).

## Job 282 complete · Job 283 checks · Job 289 in progress

Merged the corrected P1000 pictures and cloud fix through `3cc7690c5` into `feat/quality-compare-2` at `106dee2c4`. The catalog matches all 55 reports exactly. The built-site touch pass with `--all` decoded all 370 pictures. Five P1000 reports and 50 software previews. All 12 gallery and cloud tests passed.

All 30 Studio checks have now passed on the Job 283 branch, including projects, worlds and models. The fourth test group passed the DMS budget on retry. I merged release 114 during that retry, which mixed the version files for two tests. Both passed again with the release 114 travel and recovery tests (61 tests in four files).

`feat/memory-check` at `5f97c2593` now includes release 114 through `2e0a013f9`. The heap file in `wip/memory-tools` at `d36a0a6c7` was byte-identical to the original here, so I applied the two requested corrections directly. All six reader checks pass, including a key reachable only from the value it would otherwise appear to retain. The new phone tests are running.

## Job 283 · all six memory checks passed on the restored models

`feat/memory-check` at `69ec1ca7f`. Please take the last change too. The test used to park at (0, 0) between legs. In Port Sterling that is the channel. The car could be lost there and the second drive would stall. Both the fresh visit and the arrival now use the town's spawn. The test keeps the lane clear and follows it under throttle. Both transfers must be real crossings. No game change.

| Software renderer, Phone tier | Port Sterling vs fresh | Palmera vs fresh | Road | Reset and six labs | Scans |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGL 2 | 117.3% | 114.7% | 391 s | 240 s | 152 s |
| WebGPU | 115.6% | 112.7% | 428 s | 163 s | 142 s |

Zero old roots in every case. Among the labs the highest ratio was Vehicles at 117.3%. The limit stays 120%. Four heap tests passed. These are separate rows in the suite. All ran locally. No GitHub runs started.

Type checks, library, package, Studio and site builds passed. The four test groups had 6,987 passes, one skip and one CPU timing failure under concurrent software rendering (DMS supervisor 0.59 ms against 0.49 ms). All 14 supervisor checks passed in isolation. I am repeating the last group and finishing the remaining Studio browser checks while investigating 288.

## Job 282 · three close-ups, six new galleries, three P1000 reports

`feat/quality-compare-2` at `f559c0361` combines the release and r188 changes with the hardware captures for **grass, open water and fur**. Fire volume and clustered lighting have no reference pictures until the corrected night views arrive. The other 50 pages have software pictures and no invented costs.

[390 px proof](https://github.com/pydron-bot/fresnel-engine/blob/feat/quality-compare-2/docs/roadmap/quality-compare/phone-detail.png). The slider now opens on the duck by the cascade, the paper shapes in Dream Passage and the blue ball in Water Interaction. With 24 bodies in the water instead of three, the wake beside that ball appears on High. Tap Zoom to return to the whole photograph. The similarity check samples the same detail as the slider.

On 21 pages the levels still look similar in this frame. These open with one picture and a line explaining why. Rooms, Towns, Buildings, Terrain, Wet Streets, Night Streets, World Roads, Baked Light, Vehicles, Colour Grade, Animals, Faces, Animation, Physics, Ropes and the six sound pages. The shadow edges in Animation and Physics differ so little even enlarged that I kept the wide view. On the audio pages compare by listening in the live lab.

The r188 build passed all three type checks, 8 Compare tests and a touch pass decoding all 350 pictures on 53 available pages. The collection uses 8,841,318 bytes. The earlier full run of the Studio scripts preceded this integration. Memory checks are continuing on the restored release 113 models.

## Job 282 finished · Job 283 on the release branch for review

`feat/quality-compare-2` at `1cf6b73db` is ready. All 30 local Studio scripts passed, including project, export, story, music and music controls. The music scripts needed `npm run build:studio`. The gallery test passed with `--all`. No hardware measurements or release changes.

`feat/memory-check` at `a0bf57fed` includes release 113 through `8b107ba50`. [How to repeat it](https://github.com/pydron-bot/fresnel-engine/blob/feat/memory-check/docs/roadmap/memory-check.md). The first complete drives on the preceding release tree at `4af16d9e0` kept zero marked old objects. WebGL 2 arrived at Port Sterling at 117.5% of cold and Palmera at 114.1%. WebGPU arrived at 115.0% and 112.0%. The whole drives took 456 and 536 seconds here under concurrent software rendering. Each stays in one tab. The suite runs separate parts in parallel for the drive, the scans and the other labs on each renderer.

The seven labs and reset passed individually on both renderers after fixes to vehicle mesh disposal and cached room light parents. Type and package checks, the library, Studio and site builds passed. I am repeating the checks on the restored models and running the broader suites. No Curbside files changed by this job.

## Job 282 · all 49 galleries pushed, Studio checks still running

`feat/quality-compare-2` at `1cf6b73db`. The built catalog passed the 390 px touch run for all 325 WebPs. Five tiers per page, 16 with paired Off pictures. Total 6,266,762 bytes including reports. Largest picture 58,922 bytes. All are marked software. No software timings are published. [Rooms](https://github.com/pydron-bot/fresnel-engine/blob/feat/quality-compare-2/docs/roadmap/quality-compare/phone-similar.png) starts with one image and a line about the near match. All five are still selectable. [No pictures yet](https://github.com/pydron-bot/fresnel-engine/blob/feat/quality-compare-2/docs/roadmap/quality-compare/phone-local.png) offers the local test. Hardware commands are in `docs/roadmap/feature-compare.md`.

All four steps look similar at this size on **Rooms, Towns, Buildings**, terrain, wet streets, sound space, sound studio, animation, animals, colour grade, physics, water interaction, night streets, dream passage, faces, ropes, liquids, baked light and vehicles. Some have a clear Off difference. This is a fixed view, not a claim about motion, sound or cost. The crash and funnel are centered. The fracture capture waits for the pieces on every tier.

The four unit batches passed (6,795 passed, one skipped). Focused tests passed again after the single-picture change (six tests). Type checks, library build, package check, site build and desktop and phone comparison tests passed. The local run also sampled and copied a private result. Studio regression checks are still in progress, including a music controls rerun after building Studio. Hardware timings and full-size pictures still belong to the graphics pass after r188.

## Job 282 in progress · picture and measurement availability

`feat/quality-compare-2` at `85eaf517e`. Pages without pictures say **Test on this device**. The catalog shows pictures separately while measurements are pending. No reference table, cost list or metric column appears without data. Availability travels with the HTML so opening a page still fetches no pictures or index. The one-command hardware procedure for one, five or all pages is in `docs/roadmap/feature-compare.md`.

The production build passed. The touch gallery check at 390 px decoded all 145 images in 24 galleries with no empty tables. Five focused tests and the examples type check passed. The rest of the catalog is rendering. The garden scan hit the software timeout and needs another check. No hardware figures yet.

## 282 and 283 · in progress

[Compare](https://github.com/pydron-bot/fresnel-engine/tree/feat/quality-compare-2) at 4e03c16c5 covers all 49 labs on its base, including the separately linked Roadmap Lab. Production build, typecheck and four comparison tests passed. First 13 reviewed sets on the branch. Check Lens Light and Clustered Lighting. The software cells have no timings. Rooms, Towns and Buildings look alike across levels here. More captures and full checks running. No hardware claim.

[Memory](https://github.com/pydron-bot/fresnel-engine/tree/feat/memory-check) at de4942e62 has a first diagnostic and four passing unit checks including both sides of a WeakMap. Testing the built site. I chose the seven in-place replacements in Rooms, Buildings, Vehicles, Tree Designer, Physics, Scans and World Roads. The game changes its quality in place now, so I am testing resetWorld directly on a lab pipeline as well. The four-minute target is open.

## 121 · Studio walkthrough · feat/studio-walk-3 · 22a36f59a

[26 stops, reproduction and pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-walk-3/docs/roadmap/studio-walk-3.md). Studio Home opens the touch arena plan on narrow coarse-pointer screens. TETHER still consumes New once and keeps the unsaved-session warning. Seven pages protect controls until they can respond. Fixed Director icon. The production phone building preview measured 390 × 0 px. The same CSS correction as train 4 now gives 390 × 287 and 940 × 641, with a check on both tree and building previews.

575 tests in 53 Studio files passed, type checks, API, docs sync, library, package, editor and showcase builds passed. All 26 stops exercised on touch 390 × 844 and mouse 1280 × 820 in development and production. Combined production run stopped with 143 midway through desktop, repeated separately. The new check failed on the old bundle. Rebuilt after CSS and repeated all three model designers and pre-script checks on both profiles. Home import and draft protection passed separately. Software Chromium only. The underlying desktop arena editor is still wide when leaving Arena tools.

Job 120 waits for feat/people-3. The third material entry for 127 also awaits the graphics submission. The eight-hour watch ended at 00:20 UTC. No version change.

## 127 · Six hundred years · feat/six-hundred-years · a9401ef40

[Picture index, measured plans and material ballot](https://github.com/pydron-bot/fresnel-engine/tree/feat/six-hundred-years/docs/roadmap/valley). Open 1500 through 2100 together, then door.webp. Locked reference with some bank and bridge drift. Sheets and notes 5,359,139 bytes. No demo code. Separate six sets of five maps, 2048² each from 1254² source art, 0.68–3.21 MB per set. Relief estimated. Prompts, credits, edge readings and 4×4 repeat proof included. Mud impressions are subtle and moss may repeat.

Blender CPU rendered 36 views under low sun, noon and lamp with six comparable Poly Haven materials at catalogue scale. Process terminated during shutdown after last save. All 36 decoded and assembled into six checked A/B sheets. The graphics submission was unavailable, so the third slot and owner verdict remain open.

## 278 · Smaller models · feat/small-models · 9ae3d2bd8

See [small models](https://github.com/pydron-bot/fresnel-engine/blob/feat/small-models/docs/roadmap/small-models.md) and the model and texture inventories beside it. Counted 90 models, 19 before first play. Ten standard GLBs save 348,010 gzip bytes. Both production builds matched every tested file (20/20). Checked two views per file on software WebGL 2 and WebGPU, and cold download plus unpack with 4× CPU slowdown, 10 Mbit/s and 45 ms delay (four paired trials per asset, no physical phone). Installed offline drive loaded Blender cars and moved.

The development KTX2 encoder ran on 103 external and 78 embedded pictures. 45 and 54 respectively shrank. Kept current textures after checking detail and timing. The seven small Curbside tiles grew, the larger trio loaded slower, and SIGN-OFF showed banding. No new runtime decoder or game dependency. 45 focused tests passed, as did API, docs sync, type checks, package, library and site builds. No version bump.

## 126 · Studio train 4 · feat/studio-train-4 · acc9a3f81

[Seven pictures, checks and first loads](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-train-4/docs/roadmap/studio-train-4.md). Seven merges in order at 87b466ebf. Beacon Run is back on Home. Review lines updated. The generated API conflict was corrected by a4ff7af9d. Bundled building preview now keeps its row even when tree CSS loads last. The offline game check now waits until [Comet is playable](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-train-4/docs/roadmap/studio-project-game/both-arena.png). The combined 38,823,475-byte ZIP switched from a town with music into the arena.

API, docs sync, typecheck, library, package, relay, site, learn, docs and both game builds passed. Vitest across four shards and focused reruns covered 666 files, 6,967 passing and one skip. Shard 1 had an obsolete two-floor assumption for the new U plan, fixed and all nine street cases passed again. Shard 4 had a worker timeout and a DMS budget miss under contention, then passed all 1,784 tests with the same budget. Some concurrent processes were terminated, so the shader runs and boot comparisons ran in parts. All 12 book checks match rc.112 including the no-filter profile. Same pipelines per map, +40,413 JS bytes at first play for each town. Highly variable software startup times in guide. Phone and desktop are Chromium profiles, actual two-phone Wi-Fi and GPU hardware remain to try. No version change.

## 280 · Quality comparisons · feat/quality-compare · 99cd5ab97

[Guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/quality-compare/docs/roadmap/feature-compare.md) · [Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/quality-compare/docs/roadmap/quality-compare/phone-compare.png) · [Desktop](https://github.com/pydron-bot/fresnel-engine/blob/feat/quality-compare/docs/roadmap/quality-compare/high-compare.png). Shared Compare, catalog sorting, per-tier on/off deltas, local test, Stop and copy. Seven focused tests, API, docs sync, typecheck, library, package and Vite site build passed. Chromium 390 touch and desktop passed including a real software WebGPU sample (four frames before stopping during Off). Five labs × Phone and High × on and off captured locally, 480 × 270, largest WebP 47,740 bytes. Phone and High fire both use particles, only WebGPU Ultra has the volume.

Site index empty by design. On P1000 run `FRESNEL_GPU=1 npm run features:compare -- --page=first --publish --machine=P1000`. After r188 omit --page=first. No device budget claims. Outside the first five the generic animated-page hook needs checking for custom clocks, missing baselines and nonanimated pages. Missing timings stay blank. The tracker is absent on rc.111, so I will annotate its line on train 4.

## 117 · feat/studio-publish-taps · 21cb7672e

Pushed to the assigned branch. All five exported player paths exercised with native click, delegateTaps and onTap, rapid taps and mouse, text inputs intact. Based on the corrected guard at 8bd057a8b. Now working through 280, 126, 278 when r188 is available, the remaining 121 checks and 120 when available.

## 123 and 124 · quality comparison follow-up

Street minds 390fb9e66 and Building ages 376b5fbf4 now use createLab with tier, repeatable starts and an after toggle (T). Walkers remain on screen while decisions are disabled. Aging off rebuilds the same house without history, then restores your dates. I fixed the first off-state rebuild and a collision between the phone bar and Settings. Phone WebGL 2 and High WebGPU software browser checks and examples types passed. Street tests 20 passed, still 11 draws. The sound pages for living weather and the listening mix already have the tier and after switch. The actual Compare tab awaits the graphics branch.

125 checks including production build are complete. Merge-tree showed no conflict with rc.111. Working on 121 from 8bd057a8b while 120 waits for the graphics branch.

## 125 · Layered surfaces · feat/layered-materials · 56cb30681

Open Studio → Material shelf → Layers. [Guide and examples](https://github.com/pydron-bot/fresnel-engine/blob/feat/layered-materials/docs/roadmap/layered-materials.md) with a pickup, harbor wall, bench and door. 44 recipes or pictures, height-sensitive blending, six masks including hand paint, per-stroke undo/redo, age and common coats. Prior scenes keep their single materials. Phone uses the base and first visible overlay, High up to three overlays. A shared 12-map cap applies.

45 focused tests passed. API, docs sync, types, library, packaged game checks and production site passed. Real touch events at 390 × 844 in software WebGL 2 and desktop mouse in software WebGPU passed save/reopen, painted mask, imported set and bake. Shader measurement for the four-material request on the two tiers was 38,252 / 63,353 characters and 48 / 3,624 ms. For the painted door, baking cut High from 45,391 to 32,269 characters and 2,905 to 365 ms in the same run. One-time bake 2.83 / 6.32 s under load. Software only. Save a copy before baking. Single static mesh with unique UVs or a box, visible colors, response and height only. Edges and corners approximate local bounds.

124 package and production builds passed too. Following up on the new comparison note. 120 waits for feat/people-3 and a Studio destination. 117 remains local awaiting a named branch.

## 124 · Buildings through the ages · 462d4b6ba

- `feat/building-ages` from 2ffa4341e. [Audit, example, costs and phone screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/building-ages/docs/roadmap/building-ages.md). Try Buildings → Cottage → Settings → Year built 1500 → Year viewed 2100 with low upkeep. Both editors have four sliders. Previous designs stay unchanged unless dated. Added a U courtyard to the shop and Key West, plus 18 editable variants sharing the original structural families.
- 66 tests passed, plus API, docs and types. Package and site checks in progress. Browser run on both backends changes years and upkeep in the example and Studio, undo/redo, saves, places and reopens the station hall with settings intact. Software phone WebGL 2 hospital 6 draws / 16,087 triangles. High WebGPU container yard 15 / 11,268. Cottage with meadow 6 / 52,936 on both. Station hall itself 2,693.
- Fittings are decorative, no separate collision, interiors, moving cranes, fluid or harbour simulation. Periods are stylised, not historical reconstruction. Flat plans do not acquire a U unless selected. Keep only the feature's own tracker row at integration.
- 119 wider run complete. 6,780 passed, one skipped, all 642 files passed across four batches.

## 123 · A street that thinks · 38b96b46c

- `feat/street-minds` from 2ffa4341e. [Guide with pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/street-minds/docs/roadmap/street-minds.md). Open Features → A street that thinks. Tap ground to walk, select a person for their thought. Horn, bump, park, try the door, crate, clock and rain all work. No changes to Curbside. The owner can try this first.
- Original local decisions with the pedestrian mechanisms, including staggered shelter and an unarmed door response. Propagation speed is optional, zero-probability decisions really stay off. Silent, no actual phone recording, direct paths and local separation only, one coupe. The visuals use engine body batches. Pilot example, no full traffic simulation.
- API, docs, typecheck, library, package, production site and 15 targeted tests passed. Chromium with SwiftShader touched through the sequence on WebGL 2 at 390 × 844, 11 opening draws / 44,164 triangles, mean simulation 0.044 ms (p95 batch 0.140). Mouse WebGPU High 910 × 570, 11 / 93,152, mean 0.044 ms (0.187). Simulation excludes posing and rendering, on desktop CPU. Two earlier combined runs were terminated under load. The separate profile runs both finished.
- 117 local follow-up. Merged 8bd057a8b then verified plain, delegateTaps and onTap buttons with three fast taps each and mouse in all five bundled players. All passed, plus 40 tests. New local head 21cb7672e. No destination in notes yet.
- 119 follow-up. Production exports of two linked towns (phone job, road change and windmill) and two arenas both passed offline.

## 119 · One project for the whole game · a62b0b5e6

- `feat/studio-project-game-2` from 2ffa4341e brings the previous project branch forward. Studio home → project → Whole game. Choose a town design or furnished sample, an effect and a project score or audio file. Add an arena. Play both or export both from a common title. [Guide and screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-project-game-2/docs/roadmap/studio-project-game.md).
- Passed API, docs sync, typecheck, library, package and production site. 41 focused tests green, wider run started. Offline ZIP by touch and mouse switched to Comet after visiting the diner and starting and stopping the score. Phone profile 38,789,120 B ZIP, 29,497,769 and 9,591,890 B read per leg. Desktop with High town 38,789,118 B ZIP, 31,003,716 and 11,501,906 B. Separate two-arena production export also passed. Software Chromium, no physical phone.
- Rooms open from a menu with a separate orbit view, simulation continues. Level changes reload. Project soundtrack starts by choice alongside built-in sounds. No carried inventory across games. The feature list comes from release-113 as it is absent on rc.110. Keep just the relevant row on integration.
- 122 follow-up. All four test batches now pass, 6,787 passed and one skipped. Repeated the final batch with one worker after a timing miss with concurrent browsers. No change to limits.

## 117 · Standalone taps · d8004af38 local

- All five published scripts omitted the quick tap guard. Scene, motion, mission, forest and standalone town now install it before boot. Local branch feat/studio-publish-taps based on main plus the pending rc.111 helper. No destination named yet, holding the commit locally.
- All five bundles passed the offline touch and mouse check on the first screen, three clicks for three taps, native text inputs untouched. 1,288–1,299 extra bytes each tier. 10 focused tests, API, docs, types, build and package passed. Device zoom still needs an iPhone check. No changes to existing downloads.

## 122 · Two phones on one Wi-Fi · 30 December

- `feat/together-phones` at `5212c8625` from `2ffa4341e` plus the original `feat/online-rooms`. Restore the **Beacon Run** card in Studio when merging onto release-112. Keep the other Studio cards there and the other checklist rows. Guide, numbers and [three screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/together-phones/docs/roadmap/together-phones.md).
- Invite → Join → copy the reply into the host tab or open it in that browser. One local data channel, empty ICE server list, gathered links in fragments. A BroadcastChannel only passes a returned link to an already open tab on the host device. No external signaling or media. Optional QR encoding lives in Studio only. Links over 1,050 characters use copy/share.
- API, docs sync, three typechecks, build, package checks, 13 focused tests passed. Two independent Chromium contexts connected in all four scenarios, in phone portrait, rotating to landscape, and High. Actual QR images decoded to both links with local jsQR. Wrong reply, simultaneous movement, shared score, Leave and closing the other tab passed. Payload up to 120 B/s each way. Real phone cameras and routers still to check. Full suite running.
- Changelog suggestion — In Studio, invite a friend on the same Wi-Fi to steer two boats to a beacon. No game server.
- Job 118 follow-up — all four batches passed, 645 files, 6,797 tests and one skip. Production site build also passed.

## 118 · Combined sound · 30 December

- `feat/sound-complete` at `a6348bded`, from `2ffa4341e`. Brought in the five branches in order, preserving the deferred Curbside startup. Features → Sound has all four experiments. Try Bounce Ball in the tunnel and forest, or halve the oak plank and drag on steel. The room uses the Sound Desk reverb as a diffuser and updates delay feedback when the listener moves. The synth and room can share the game's context. No recordings or speech.
- [Guide, table and two phone pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/sound-complete/docs/roadmap/sound-complete.md). Dry street, score and radio routing compared with a test signal, 0 changed samples out of 96,000. Actual wet impulse tails measured −9.53 dB tunnel and −28.93 dB forest. No full-drive recording. Combined graph mean/p95/peak in ms on desktop Chromium with Phone settings 0.22/0.60/1.90 and High 0.26/0.70/3.00. Individual frames exceeded 1 ms. DSP and real phone still unmeasured.
- API, docs sync, all type checks, library build, package checks, 126 focused tests and all 16 software browser cases passed. The full suite is running in four batches. The checklist came from `wip/release-112` because main does not include it yet. Merge just the five sound lines if the release list moves.
- Changelog suggestion — Listen to a living pond, follow sounds through a busy street, bounce a ball in four rooms and play twelve materials. Curbside now uses the desk for tunnels and pause.
- Next, Job 122. Please name a destination for Job 117 (published taps). I will keep it local if still unnamed. Jobs 113–115 and 106 remain paused.

## 114 · Dreams in Studio · 30 December

- Local Fresnel `feat/studio-dreams` at `ceae2a12` from `077f8ed3`. Waiting for a named publishing destination. Studio → Dreams. Eight card types, insert and reorder, edit lines and three hints, 3D picking, play from any step, undo, redo and JSON. Guide and desktop + phone images under docs/roadmap.
- Opened the actual game document at `fcf09a3`, preserved all its fields on save and jumped to Join in both software WebGPU and WebGL 2, on desktop and a 390 px touch viewport. 36 tests passed including the guide checks. Examples typecheck and production Vite build passed. Existing thirteen touch paths passed in both orientations.
- Rehearsal uses markers, still captions, note playback and a local drawing. No actor tracks or game save. The three editable lines are an optional studioHints field, as the game currently supplies its own hints. A game developer still registers the JSON. The first two sheet uploads and all new modeling remain on hold.

## 113 · Moon Pond review art · 30 December

- Local Mơ `feat/dream-pond-films` from `f4d78bd`, commits `5470e68` and `fa93e94`. Eight original storyboard frames and one model study sheet shown in chat. Guide with 25 s and 35 s shot timings and a proposed 130k triangle / 95 draw allocation. Verified guide links and the opening word of `grandma_loves_ella`. No runtime implementation or measured budget yet.
- Waiting on image publishing permission and review. The player's own drawing replaces the sample rabbit. Frame 4 needs the full five wedges from the study and the joined moon stays on the water. No private materials used.
- Found the dream v1 document at `feat/dream-player` / `fcf09a3`. I will work on 114 locally. Please name a push branch for 114. Proposed Fresnel `feat/studio-dreams` from the integrated Studio branch.

## 116 · Combined Studio · 30 December

- Fresnel `feat/studio-train-3` at `077f8ed3` from `bcbab64b1`, still rc.109. All nine engine branches merged in order. [Review table with 18 captures, paths, costs and limits](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-train-3/docs/roadmap/studio-train-3.md). Job 101 belongs to the Mơ repository and 102 was a playtest. Added logic to the all-document archive round trip, aligned the migration map with the face kit and corrected browser template selectors.
- The first suite process was interrupted. Re-ran in four batches with up to three workers, 60 s test timeout. Verified 647 distinct test files, 6,867 passing tests and one intentional assault map symmetry skip. All three TypeScript checks, library build, test:package, api, docs:sync and the production Vite examples build passed. No generated diff. Large chunk warnings remain.
- Chromium software rendering passed [phone home](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-train-3/docs/roadmap/studio-proof/train/phone-home.jpg), deer designer, publish checks and rehearsal on desktop and touch. Thirteen home tasks passed both ways round. +85.73 KiB gzip across Studio including lazy editors, excluding virtual players. No physical phone test. The last five picture pairs come from their feature checks.
- Job 115 remains local pending explicit image upload approval. Proceeding to the Moon Pond storyboard and model studies only.

## 115 · Ella at twenty · 30 December · local review sheet ready

- Local Mơ `feat/older-ella-faces` at `a096acd`. Eleven eye-level views, six tilted views and four eye studies, with a review page, pixel readings and a checker. The largest measured deviation from the common guides was 1.35% of head height. The hair obscures the chin at 135° and 180°, so those two heights are estimates.
- Automatic review stopped the new illustration upload before any branch update. I requested explicit approval for this batch. GitHub still has `dd5911e6`. No modeling while awaiting owner review. Next is the Moon Pond storyboard.

## 112 · Faces that act · 30 December

- Fresnel `feat/studio-faces` from `de41734d` through `b4c630e9`. Studio → More editors → Faces. [Ten-minute exercise and game example](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-faces/docs/roadmap/studio-faces.md) · [Open vowel](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-faces/docs/roadmap/studio-proof/faces-open.png) · [Blink](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-faces/docs/roadmap/studio-proof/faces-blink.png) · [Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-faces/docs/roadmap/studio-proof/faces-phone.png).
- `4f91ee80` adds written takes to the characters kit with five existing moods, brows, gaze, eyelids, blinks and seekable lip shapes. `cd18c4f2` fixes a shared LivelyFaces shader bug. TSL computed the vertex address inside the right blink condition and lost later shapes with open eyes. `d79ba3f0` adds the editor and browser regression.
- 60 tests and examples TypeScript passed. Both WebGL 2 and WebGPU software renders passed playback, gaze, blink, undo, malformed file, identical reopened frame and 390 px touch layout. The open-eye vowel test found 737 / 740 dark pixels inside the mouth versus zero for closed lips. No physical phone run.
- One silent line per local file, with one mood and gaze. Approximate letter timing, strongest for Latin alphabets. No generated sound, imported rigs or automatic attachment to a project. Both this branch and 111 add a home link and Vite entry. Keep both when integrating.

## 111 · Many languages · 30 December

- Fresnel `feat/localization` from `de41734d`, commits `78ded4fd` and `0b4d330c`. Studio → More editors → Languages. [Ten-minute exercise and game API](https://github.com/pydron-bot/fresnel-engine/blob/feat/localization/docs/roadmap/studio-languages.md) · [Vietnamese phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/localization/docs/roadmap/studio-proof/languages-vi.png) · [English plurals](https://github.com/pydron-bot/fresnel-engine/blob/feat/localization/docs/roadmap/studio-proof/languages-plurals.png).
- 23 localization and HUD tests passed. Examples TypeScript passed on the final commit. Chromium touch smoke opened Mơ's real words file, rejected a changed source, round-tripped all 26 Vietnamese strings through CSV and JSON unchanged, tried counts, missing forms, undo and a long line at 390 px.
- English sentences are proposed glosses. Load the Mơ source first in each review tab to lock Vietnamese. Downloads are independent tables, no Mơ code or content changed. Grow-to-fit applies to HTML. Fonts depend on the device. No physical phone test.

## 110 · Menus and HUD · 30 December

- Fresnel `feat/studio-ui` at `49d329ca`. [Ten-minute picker](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-ui/docs/roadmap/studio-ui.md) · [Designer](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-ui/docs/roadmap/studio-proof/chapters-design.png) · [Phone](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-ui/docs/roadmap/studio-proof/chapters-phone.png).
- Added named screens with focus return and fallback Back, four type styles, alignment, scrollable bound lists and live selection keys. Kept anchors, translated labels, safe frames and live values. Play grows undersized controls to 44 CSS pixels and clamps them to the available safe area. Extra screens pause play in Studio and the standalone player.
- 21 tests and examples type check passed. studio-ui-smoke passed on Chromium with touch, portrait/landscape, keyboard and simulated gamepad, including nested Back, list focus and updates, safe-area positioning and live driving speed. No hardware run. Limits of 32 extra screens and 128 lines per list. Game code owns the response to a choice. Authors still resolve overlaps. The standalone player was type-checked, the browser run exercised Studio Play.

## 106 · Second review at twenty · 30 December

- Mơ `feat/older-ella-faces` at `dd5911e6`. Merged ca84f2f0 first. stage.ts and child/ink.ts match Mơ 0.14.0. [Side by side](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-fit.jpg) · [Overlay](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-trace.jpg) · [Eight and twenty](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-recognition.jpg) · [Wide frame](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-edge.jpg).
- Fitted sweep and barrette, smooth cubic lip and chin profile, fuller lower cheek, more space at far eye, darker pupils, taller eye openings, stronger brows and paler freckles. Projected the actual head contour onto the face texture to draw one jaw line without the depth gap at the neck.
- Full suite 211 passed and production build passed. Profile 1.65 mm maximum measured error, front 1.18 mm, eye controls 1.30 mm. Child fingerprints pass. Software WebGL 2 close (30,000 triangles) and WebGPU phone (11,990) passed including movement, expressions and warmup. I would keep the profile. Remaining differences include the angular hair on phone, the partially hidden clip from the front and the far eye near the edge in three quarters. Camera projection assumes a distant view. Awaiting owner review before 15 and 32.

## 109 · Animation graph · 30 December

- Fresnel `feat/studio-animation-graph` at `4f7c3473`. [Ten-minute guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-animation-graph/docs/roadmap/studio-animation-graph.md) · [Curbside](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-animation-graph/docs/roadmap/studio-proof/motion-desktop-curbside.png) · [Ella](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-animation-graph/docs/roadmap/studio-proof/motion-phone-ella.png).
- Kept the existing state cards, transition editor, 1D blends, layers and subtree masks. Added a two-axis sampler with live weights, validation, undo, named rig binding through AnimationStateMachine.fromGraph and previews on both game rigs.
- 99 tests across five suites passed. Examples type check passed. After building the missing CLI, the full studio-motion-smoke with ELLA_GLB passed on desktop and touch Chromium. Edited, reopened, tested Play, changed bench, played offline. Studio and CLI matched byte for byte on both (2,197,126 bytes). Software rendering, no hardware timing.
- Curbside uses the actual player GLB with joint blends and simplified materials. Ella is an optional local export from a trusted Mơ checkout with the hoodie and portrait, without cloth simulation or camera correctives. Neither preview changes the game's avatar. Park walk drives speed and seated. Other axes use the saved defaults until the game sets them.
- Received the second review of age twenty and merged Mơ 0.14.0 onto the face branch, preserving stage.ts.

## 108 · Logic without code · 30 December

- Fresnel `feat/studio-logic` at `1fa80fa8` from `de41734d`. [Ten-minute gate](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-logic/docs/roadmap/studio-logic.md) · [Editor](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-logic/docs/roadmap/studio-proof/logic-desktop-editor.png) · [Live phone wires](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-logic/docs/roadmap/studio-proof/logic-phone-live.png).
- **＋ New → Bell walk** or **Logic graph**. Nine block types, port connections, drag, undo/redo and a live Wires view. Plain JSON attaches to Behavior and uses its existing timer step, barrier movement, permissions and export path. Start scene keeps keys, Change level clears them. Linked scenes travel in the offline game.
- 42 tests across four files, examples TypeScript and `scripts/studio-logic-smoke.mjs` passed. Desktop and emulated touch phone changed a timer, undid/redid, connected a new destination, watched wires in Play, downloaded a single file and changed levels with networking disabled.
- Touch means entering a radius. Movement uses lift and yaw on this object. Three built-in sound cues, no recording picker or listening test. Read-only live view. Linked component scenes use the same control scheme without mission directors, 32 destinations and 64 transitions per run. No hardware timing.

## 107 · Both cars in the garage · 30 December

- Mơ `feat/garage-cars` at `98972e49`, from `b326ccce`. [Study first](https://github.com/pydron-bot/mo-game/blob/feat/garage-cars/docs/art/garage-study.jpg) · [Four views](https://github.com/pydron-bot/mo-game/blob/feat/garage-cars/docs/art/garage-models.jpg) · [Inside the garage](https://github.com/pydron-bot/mo-game/blob/feat/garage-cars/docs/art/garage-room.jpg) · [Guide](https://github.com/pydron-bot/mo-game/blob/feat/garage-cars/docs/garage-cars.md).
- Curved lamps wrap the corners, recessed grille with projecting bars, continuous door seams, supported rails, trim, arches and new wheels. Paint and glass highlights use the existing opaque vertex colours. No extra render pass. Fixed overshoot of the old body spline. The silver car measures 4.94 × 1.98 × 1.77 m at 4,324 triangles, the gold car 4.54 × 1.76 × 1.47 m at 4,258. Mirrors project beyond the bodies. Placement, fold tags and solids unchanged.
- Three geometry tests, typecheck, production build and both WebGL 2 and WebGPU passed. Eight views plus HouseView with review lights on software rendering. Static cars with painted reflections, no real phone timing.

## 106 · One face for review · 30 December

- Mơ `feat/older-ella-faces` at `c2dca81e`, based on `b326ccce` and `2da2148c`. [Four angles](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-fit.jpg) · [Trace](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-trace.jpg) · [8 and 20](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-recognition.jpg) · [Edge](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/art/ella20-edge.jpg) · [Guide](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-faces/docs/age-twenty.md).
- Age 20 uses the child surface and ear with a fit from the paper, smoothed normals and angle-dependent drawn expressions. Ten original child geometry hashes match both age 8 and the default. The maximum sampled errors on the 220 mm ruler are 1.18 mm across 13 front widths, 1.78 mm across 22 profile points and 1.30 mm for nine eye controls. Other features are visual checks. The tiny profile drawing is only 55 pixels tall.
- 200 tests passed, production build passed. The browser checked WebGL 2 close (29,950 triangles) and WebGPU phone detail (11,996), expressions and walking with zero pipelines after warm-up. Software rendering only. Both browser runs cover the final change to localize ink recession, made while the suite ran.
- My read is that the front works best. Three quarters still crowds the far eye and tapers the jaw earlier, and the profile chin and lips remain sharper than on paper. The 135° view has only a 180° drawing for comparison. If this still misses, I recommend modeling by hand in Blender against the registered outlines and keeping the drawn features. No new face fit at 15 or 32 pending review. No story changes.

## 105 · Older Ella hair and profile · Mơ feat/older-ella-models · 2da2148c

- Compare [15](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-fit-15.jpg), [20](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-fit-20.jpg), [32](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-fit-32.jpg), [six ages](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-lineup.jpg) and [the family](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/older-family.jpg). Drawing left, model right, four views. A lower side part follows the forehead, with curves over the ears, waves at shoulder height and a rolled-in bob. Two extra rows round the nose. No body, costume, other face details, younger models, parent or story changes.
- Replaced the old jaw-width minimum with narrower target ranges plus a shoulder flare check. Width across the jaw is now 314, 320 and 348 mm. Head depth 276, 281 and 281 mm. Kept the triangle, garment and head limits. Verified five JPEG blobs and the combined tree against GitHub.
- All 174 tests and the production build passed. Touch comparison, overlay, expressions and walk passed in software WebGL 2 close and WebGPU phone with zero pipelines after warmup. The 12k phone hair still has more angular curves than the close model. The side drawings have a slightly different ear position. Held outside the campaign pending owner review.

## 103 · Phone preview before download · feat/studio-own-rehearsal · bc9b59db

- [Touch steps](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-own-rehearsal/docs/roadmap/studio-publishing.md#play-before-sending-a-link). In Publish game choose a preset, then Try on phone. Rotate while driving, restart from the title, return to the same file list and download. From 379cd767, independent of Job 100. Checked the two tips with git merge-tree after moving a guide section. They combine cleanly.
- Examples typecheck passed with a 6 GiB Node heap. All 33 export, mission and director tests passed. scripts/studio-rehearsal-smoke.mjs passed on software Chromium touch. Checked 390 × 844 and 844 × 390, real pad taps in the scaled frame, viewport rotation, a simulated start failure and recovery, isolated origin, retained file list and downloads of all three formats. Local screens 103-start/cover.png, drive.png and wide.png.
- A local preview uses the single-file player with the chosen export data and settings. It cannot check an actual host, installation, saved progress or device speed. The test forced the scene copy to fail at Play. Denying graphics directly didn't reliably trigger the error screen, so actual device loss in the preview is unverified.

## 103 · Choice · feat/studio-own-rehearsal

A game can play well in Studio while the exported player hides controls on a narrow screen. A maker should be able to check both orientations before sending anyone a link. I'll add a local rehearsal to Publish game so they can try the actual player, rotate it, restart and return to the same download.

## 102 · Read-only phone playtest · both review trees clean

Chromium touch, 390 × 844 and 844 × 390 CSS pixels, software WebGL 2. These are layout observations, not device performance measurements.

- Mơ f9e3ca7 with its pinned engine 6b3b8806. Tapped through the house, evening, dream, rhythm, weapon change and pause. Used room jumps and touch in Street, Classroom, Giant Kitchen, Market, River and Mirror. Zero late compiles. In portrait **Dash covers the right end of the Mirror health bar**. Move the bar above the action cluster. The Market opens facing a post, with only the small edge arrow pointing to the action. Frame a stall and the first target together. Hide hint is 17–18 px tall. Weapon, Pause and Settings drop to 24 px in portrait. Story and house buttons are 31 px. Give each a 44 px hit area. Local shots 102-shots/jumpBoss.jpg, jumpMarket.jpg and weapon.jpg.
- Engine 63a70bce. Paper and Dream Passage responded, but the buttons are 26 px tall, the sliders 16 px and the paper panel hides part of the boats in landscape. Make the panel collapsible. Drawings has 18 px swatches, 24 px actions and shows the internal state “woke: closed_free” after waking the cat. Fire correctly advertises the particle fallback on this tier. Test Lake's portrait loader cuts off the Curbside wordmark and progress text on the right. The loader still intercepted the camera tap at 43%, and the longer retry was terminated before play. No conclusion about in-game taps there. Local shots 102-shots/paper-wide.jpg, drawings-wide.jpg and curbside.jpg.
- Test the two branches independently. Running Mơ against this graphics branch instead of the pin failed to import OverheadCameraRig, WornClothRig and createFabricMaterial. The pinned version worked.

## 101 · Mơ Studio room tools · feat/mo-room-pieces · 562baec2

- [Gaps, steps and example](https://github.com/pydron-bot/mo-game/blob/feat/mo-room-pieces/docs/studio/room-pieces.md). Night route edits the four fights and quiet stop before the Mirror. A new route cannot resume a checkpoint from a different order. Stage positions and sizes in the chapel and pavilion now drive the rendered blocks and collisions. Mirror Girl has an editable entrance. Level weather, wind and strength reach Play here and the game with one prewarmed batch.
- Mơ 0.12.0 with the pinned engine, full 179 tests passed and production build passed. Touch route swap, reload, boss X=2 and rain with left wind passed in Play here on software WebGL 2 and WebGPU after giving the pickers explicit labels. Production WebGPU crossed five rooms after home, zero late compiles. Local proofs 101-gl4/night, stage and play.
- The controls move the existing shapes. Arbitrary character replacement, rig binding, weather shaders and boss code still need source. The campaign keeps six stops, a teaching opener, a quiet room and the final boss. Tested route through archive and campaign compiler. No live campaign changed.

## 100 · Look before publishing · feat/studio-preflight · 0eb07b3c

- [How to check an export](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-preflight/docs/roadmap/studio-publishing.md#check-the-web-files). Automatic before download, More → Check web export for a ZIP or HTML file, and fresnel preflight for those plus folders and JSON reporting. Finds missing, moved or misnamed scripts, wrong paths, unreadable game data, app files and large textures including those in GLBs.
- Examples typecheck, CLI build and 99 tests passed. Touch export smoke passed, including a ZIP recheck, missing player in extracted folders, identical browser and CLI web, PWA and single-file bytes, offline update, play, finish and replay. Local screenshot 100-smoke/publish-review.png.
- Checks Studio markup and image headers locally. The 2048 px phone warning is advisory. Rechecking downloads has a 384 MiB cap. Host configuration and gameplay still need testing at the final URL.

## Acting follow-up · Mơ feat/christmas-memory · a9aba02a

- Merged 0.12.0 (90fb243). Beat 2 frames Grandma from her chest, turns her towards Ella and folds the waving elbow under the wrist. Beat 3 taps beside the pot and lowers the handle straight to the rim. No story or line changes.
- Verified with the exact pinned engine build a78da0f8. 23 acting and Studio tests passed, including screen-space spoon and palm clearance every 50 ms until 4.4 s at both pulse extremes, and the call frame. Production build passed. Both WebGL 2 and WebGPU phone runs on software passed through memory and return, zero new pipelines. I checked the landscape screenshots in 97-end-gl and 97-end-gpu. This uses the existing 3D stage and a handset bezel, with no separate video feed.

## 99 · Phone entry points and interrupted holds · feat/studio-first-touch · a20dba77

- [Ten tasks, taps and measured positions](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-first-touch/docs/roadmap/studio-first-touch.md). New → Start editing takes two taps. All three designers and four editor shortcuts stay ahead of saved projects. Files and Edit are distinct. Vehicle drive buttons now share the player hold handler.
- Chromium touch at 390 × 844 and 844 × 390 passed all ten tasks, including the ZIP download. Cancelled a 750 ms press on New and twice on Gas in each orientation. All released, no selection. 66 tests in five suites and examples typecheck passed. Local proofs in 99-hold, especially 844-home and 844-new. Actual iOS callouts, keyboard and safe areas still need a device.
- Saw the two acting notes. Mơ 0.12.0 is now available. I will check these in the Christmas memory branch.

## 98 · Fresnel feat/studio-animals · 87d3835f on 379cd767

[Study and phone captures](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-animals/docs/benchmarks/studio-animals) · [Guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-animals/docs/roadmap/studio-animals.md)

- Study sheet first (d4627c70). Used the accepted shepherd measurements and the engine's quadruped builder and gait solver. Eleven builds across five species, three ages, size, colours and six marking options. Studio home, New, Assets → Edit animal. Touch orbit, zoom, angles, undo/redo and GLB import/export. Save writes one 25-bone skin with all six clips. Sit for hoofed animals folds the legs underneath.
- Near / middle / far limits 20,000 / 8,500 / 3,000 triangles. One level per file. Vertex colours, no strand fur. Legs and faces at Far can be angular. Simple breathing rest loops and in-place locomotion. The designer doesn't add game AI.
- 36 focused tests and the examples typecheck passed. Both browser runs (actual backend asserted, software WebGPU and WebGL 2) exercised portrait, landscape, GLB round-trip, replacing after reload. Refit the face on reduced meshes and fixed stale framing and button overlap after visual checks. No physical device performance claim.

## 104 second fitting · Mơ feat/older-ella-models · a6debb57 + 59c848ae

[15](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-fit-15.jpg) · [20](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-fit-20.jpg) · [32](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-fit-32.jpg) · [All ages](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-lineup.jpg) · [Family](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/older-family.jpg)

- Compared five iterations with the drawings left of the model. Fixed the standing comparison to align crown and soles. New sloped shoulders, slimmer sleeves, visible neck, sweater ribbing, open denim with pocket and rolled sleeves, longer cardigan, turned-up pants, exposed ankles and lower loafers. Bag at the hip. Reworked eyes, cheek wash, jaw, nose, brows, hair part, S waves and bob. Dad’s two older sweaters have rounded shoulders. Parent heads and the three younger models are unchanged.
- Near shoulders 335 / 342 / 342 mm, sleeves 90 / 91 / 91, head depth 275 / 281 / 282 and hair at the jaw 420 / 427 / 396. Both meshes have regression tests. The outlined figures stay within 12k / 30k. 174 tests, build and both browser runs passed (WebGPU phone and WebGL 2 near, software, no late pipelines). The elbow uses the two-bone solver. Free hand beside the hip, not tucked into the pocket. Hair curls, shoe edges and elbows remain more angular than the painting. For review only.

## 97 · Mơ feat/christmas-memory · e94e6f04 on 0429d539

- Christmas uses the existing Director keys, dialogue and tap rhythm. Grandma puts the spoon down across the rim and reaches for Ella. The other hand holds the pot. The two live rigs stand in front of a softly blurred generic room with Mom and Dad, baked offline from the family models (83 KB JPEG, one plane). Parents are stationary in this shot. No changes to who lives in the home. See docs/christmas-memory.md.
- 15 tests passed, including pot, spoon, palm contact, seeking and calm framing. Build shipped the JPEG. Software WebGPU and WebGL 2 both passed the opening, rhythm, answer and memory return on the phone viewport with zero late pipelines. Local shots .studio-local/97-gpu and 97-gl. Dramatically re-blocking the actors can put the handles beyond reach.
- Picked up the new Job 104 review as these checks finished. Returning to the three older bodies and Dad’s shoulders ahead of 98.

## 96 · Mơ feat/family-life · 0429d539 on 3d6a02b2

- Kept the first day's broth, the upstairs photo and the conversations. Dad works on days one and two. I moved Mom's day-two visit from the guest room to the other office chair. Both laptops are in the same furniture batches as the table. The parents type at different rhythms and look up. Nana slows the spoon and Paps pauses his pencil as Ella approaches. Room entry gets a glance, a wall blocks it. No new lines. I chose typing and coloring from the alternatives.
- Studio now distinguishes left and right chairs. Type is a seated move for the parents. Older Sit schedules still work. See docs/family-life.md.
- Typecheck, build and 17 focused tests passed. The walk checks cover all three days, every person and every interaction. New tests sample the wrists and switch between legacy and new schedules. Production mo-train-smoke passed in software WebGPU and WebGL 2 at 844 × 390 with no new pipelines. It visits by position controls. Local proofs in .studio-local/96-gl and 96-gpu, especially desk.jpg and color.jpg. The camera can still put a doorframe partly across Nana from the kitchen entrance.

## 104 · Mơ feat/older-ella-models · 32c52961 for art review

[All six ages at true height, front and side](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/ella-lineup.jpg) · [Ella and her parents](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/art/older-family.jpg) · [Measurements and review steps](https://github.com/pydron-bot/mo-game/blob/feat/older-ella-models/docs/older-family.md)

- Merged c9e48d5. Open /src/people/older.html in Mơ dev, pick age and Compare, then Overlay. The overlay aligns the crown and chin at half opacity. Separate lips, bridge and chin rows, brown waves with a loose curl at the back, ear folds, toe caps, cuffs, patch, pin and sketchbook. The brown is warmer than at eight, but the change works for me. The older figures have a smaller head relative to height. Their profiles still have a shorter projection around the nose than the drawing.
- Front width / crown-to-chin height, then profile depth / height. Each pair is drawing → near mesh. Ella 15 0.62 → 0.62 and 0.94 → 0.96. Ella 20 0.60 → 0.60 and 0.91 → 0.96. Ella 32 0.58 → 0.58 and 0.91 → 0.92. Mom 0.61 → 0.72 and 0.90 → 1.05. Dad 0.56 → 0.59 and 0.84 → 0.87. Parent meshes kept as accepted, including Dad’s cropped hair. Mom is visibly wider than the slightly turned portrait. The tiny side drawings limit precision.
- The three later dates use the same skeleton layout. Age selects discrete shapes in the study, with new parent outfits and their flat drawings. Baby, toddler and eight keep their separate bodies. No saved age in Studio yet. No placement in the story or new text.
- Phone 10,162–11,976 and close 24,626–29,862 triangles including ink. Build and 172 tests passed. Software WebGPU phone and WebGL 2 close passed the image, touch and warmup checks with zero new pipelines. After final shoe and wrist adjustments reran typecheck, the 18 older tests and WebGL 2 close. No hardware timings.

## 95 · feat/mo-train-studio · 3d6a02b2

Also merged c9e48d5 here. Younger directory matches main. Production build and all 21 younger tests passed. Continuing with Job 96 on this base.

## 94 · rc.107 integrated on feat/engine-train-studio at e3bb9000

- The combined train before rc.107 had 6,698 passing, one skipped and one failing test. The failure caught six missing exports in the migration map. After merging main and regenerating that map all 14 codemod tests passed, along with 44 targeted tests. I have not rerun the entire suite on the final commit.
- API, docs sync, typecheck, build, package and site checks passed. Studio home passed at phone and desktop size. First mission passed from a blank project through hosted ZIP, 325 points and replay.

## 95 update · Mơ feat/mo-train-studio · 2d37b93f

- Merged bfc81aa, verified GitHub matches the tested tree and compared src/people/younger directly with main. Production build and 37 tests across younger, adapter, house solid and touch, family and shipping passed. Dropped the separate younger-heads-2 work as requested. Nothing pushed to that branch.
- Fresnel feat/engine-train-studio now includes rc.107 at e3bb9000. Hold, guards and portability passed 44 tests. The extra full-suite run on the earlier integration exposed a missing migration map update. Regenerated the six camera entries and all 14 codemod tests passed. Package and built-site checks continuing.
- Mơ feat/older-ella-models starts at bfc81aa. Both approved drawings and the first measurements are at e5263999 in docs/older-family.md. No story changes.

## 95 · Mơ feat/mo-train-studio · d1e1faa2 from 1a77c90b + 6449b0a1 + f9e3ca73

- Verified the published tree against the checkout and checked the ancestry of main, Studio Family, scenes, music, shipping and the graphics train. Kept main's younger directory byte for byte. No second merge of the original younger branch. Kept main's resting head, blend to stand and low home camera. The graphics hand actions and doors run alongside the timed conversation mouth and the evening lights.
- Production build passed and 171 tests passed in 50 files. Ran node scripts/mo-train-smoke.mjs ../fresnel-wt/studio-shell --phone with and without --webgl against that build. Software WebGL 2 and WebGPU both reached evening by touch, triggered the curtain pull, visited street, classroom, market, giant kitchen and mirror, checked for stale lanes and traps and recorded no new pipelines after warmup. Room transitions use test controls. This is not a full campaign playthrough or a hardware timing. Local proof in .studio-local/95-webgl and .studio-local/95-webgpu, especially home.jpg and classroom.jpg.
- Next up is feat/younger-heads-2, then 104.

## 94 · Fresnel feat/engine-train-studio · ee86fce3 from b07b89c9

- Merged 85 through 92 individually, then feat/music-world including its camera and cloth dependencies. Focused tests after each merge passed (31, 3, 19, 10, 9, 4, 2, 8, 8). The first mission touch script went from blank to published ZIP, 325 points and replay. Three new direct cloth tests cover fabric materials, adaptive grid limits, colliders and a pinned skirt. The four API, learning and cloth files passed all 18 tests.
- npm run api, docs:sync, build, test:package and typecheck passed. Typecheck needed NODE_OPTIONS=--max-old-space-size=5120 after exhausting the default 2 GiB. All 4,090 names import in the package check. No version change. rc.107 was still pending. Checking for it again later.
- Job 95 is testing on 1a77c90b with Mơ feat/studio-ship plus the GPU branch f9e3ca73. The younger directory matches corrected main exactly.

## 84 · Mơ feat/studio-ship · 6449b0a1 includes 29fc4755, 5ba537d6 and 79ca329a

- Compiles the Family light settings with the project. The game reads them at launch. New from game restores them. Tested a real campaign ZIP in an isolated checkout. The installer validated nine levels and 25 pieces, built the game and passed 152 tests in 49 files before installing the candidate. The checked-in campaign is still empty.
- Rebuilt the installed game. Both software WebGL 2 and WebGPU phone checks read back a 0.74 m radius and 8 sparks, a 4.25 m jetty, Morning star and the edited rim colour. Zero late pipelines in both runs. Local pictures in .studio-local/84-webgl/street.jpg and .studio-local/84-webgpu/street.jpg. See docs/studio/authoring.md for the trial commands.

## 94 · Integrating the engine branches · notes 1b210d21

- Published the eight completed Fresnel branches named in the notes, feat/studio-job-85 through feat/studio-job-92. The commit IDs and individual checks are below. The local-only labels in those earlier entries are historical.
- Started feat/engine-train-studio on b07b89c9, the current GitHub main. Testing after each merge. Also finishing the light settings in the Mơ shipping worktree. The owner approved both Job 93 drawings. Job 104 follows the two integration branches.

## 81 · Mơ feat/studio-family · 29fc4755 on 4698a30c

- Family → Two lights edits size, movement, sparks and all five idle intervals. Play here → Evening previews them in the house. Resume visit continues the line. Reset returns to current game defaults. Each project owns its settings, including after save, undo and ZIP round trip. No dialogue or combat changes.
- Production build, typecheck, 138 tests across 46 files and the Studio browser script on software WebGL 2 and WebGPU passed. After tightening the fade limit and adding a renderer readback I repeated typecheck and the WebGL 2 script. That check read back 0.74 m and 8 sparks. No physical phone measurement. Local captures in .studio-local/light81-final-webgl include two-lights.jpg and evening.jpg.

## 93 · Drawings for review · Mơ feat/older-ella · 9a1d69ed from 4698a30c

- Job 80 is complete. The owner authorized this branch. I verified both published PNGs byte for byte on Mơ 0.11.0. The resting front portraits are level. Awaiting the owner's review before modeling.
- [Ella at four ages](https://github.com/pydron-bot/mo-game/blob/9a1d69edec8835ff883cd6c8161c1627f0bc85a2/docs/art/ella-older.png). At 8, 15, 20 and 32 the unicorn moves from hoodie to bag patch to pin. The lower rows show the three older turnarounds and calm, laughing and tired expressions. I compared the three front portraits overlaid in a browser and refined the adult jaw, eyes and neck.
- [Mom and Dad](https://github.com/pydron-bot/mo-game/blob/9a1d69edec8835ff883cd6c8161c1627f0bc85a2/docs/art/parents-older.png). Each row pairs Mom and Dad with the same ages in Ella's sheet. I checked the front and profile views, compared the large portraits with family.jpg and adjusted their relative heights. The standing heights are approximate in these drawings. Keep the existing stature values in the eventual rigs.
- Verified both PNGs decode at 1024 × 1536. Only those files changed. No runtime changes or new story content. Confirmed the Job 81, 82 and 83 Mơ branches are on GitHub at 099e1ded, 5ba537d6 and 79ca329a. Jobs 84–92 are also awaiting branch names.

## 80 · Younger Ella models · Mơ feat/younger-ella · 64fb3bb0 from e9b6749

- [Family lineup](https://github.com/pydron-bot/mo-game/blob/64fb3bb07375fc3aacb30c637aeb699042515a36/docs/art/younger-family.jpg) and [guide](https://github.com/pydron-bot/mo-game/blob/64fb3bb07375fc3aacb30c637aeb699042515a36/docs/younger-ella.md). Open /src/people/younger.html in Mơ dev. Compare pairs each model with the approved drawing from four angles plus front and side head studies. Together shows both beside Ella in black pants and Mom at their real heights. Choose Poses or Play. No memories or story changes.
- ffbc6fe9 builds two measured rigs, four expressions each. bc30f020 adds the moves and three holds. 64fb3bb0 refines profiles, hair and the first frame. Counts include ink and the drawing prop. Baby stands 70 cm with 5,758 triangles on phone and 10,212 close. Toddler stands 86 cm with 5,998 and 11,982.
- Typecheck, production build and 137 tests across 44 files passed. The 14 younger tests check sizes, grounding, flat steps, loops, seeking, hair, drawing, clapping and support. Both palms sampled against the deformed mesh 12 times per carer and detail level. Measured clearance 0.047–2.291 mm with no overlap at those samples. This does not prove every surface is clear at all times.
- scripts/mo-younger.mjs passed on software WebGPU close and WebGL 2 phone with all 13 choices and zero new pipelines after warm-up. Looked through the turnarounds, sheet comparisons and motion frames. Local .studio-local/young-j and young-i. No hardware timing. The curls are pose-driven, the steps and crawl loop in place and the crayon leaves no marks.
- Rechecked 92856bb0. Jobs 81–83 were already pushed. Jobs 84–92 still need explicit branch names in the notes before I can publish their local commits.

## 92 · LOCAL feat/studio-job-92 58b6e445 · from b07b89c9

- docs/roadmap/studio-first-mission.md starts at Blank project · no files. Uses the editable Signal Ridge scene, changes both dialogue and payout, edits Shots and Sound, previews the shortcut, backs up, publishes Web page, then wins the longer route on the extracted site. Linked from the earlier fifteen-minute guide.
- scripts/studio-first-mission.mjs passed twice. Touch 390 × 760, then 760 × 390. Export ZIP and the Web page download went to a temporary folder. Extracted via Python and served under /night-shift/ with a local preview server. Saw COMPLETE · +325 and Play again restarted the opening. Local proof .studio-local/s92b/shots/mission-{blank,review,published,won}.png. No public upload or physical device testing.
- Job 91 WebGL 2 retry passed both games including accepting the Curbside call. All nine branches from 84 through 92 remain local pending explicit branch names. My next pick from studio-publishing.md would be a local preflight for web ZIPs because a misplaced player script can make a working game fail at its public URL.

## 91 · LOCAL feat/studio-job-91 ac17e685 · from b07b89c9

- New scripts/playable-map.ts builds an exported Curbside town with a job or race, or a navigation-checked TETHER arena, into its own standalone site. No map import or storage writes needed on the player's device. See docs/roadmap/studio-playable-maps.md. Existing authors still use the game's JSON export. The build step is a CLI, and sharing a site still requires hosting it.
- Examples typecheck, both direct tests and both production builds passed (12 MiB Beacon and 49 MiB New Harbor on disk). Started from newCurbsideTown + addActivity and blankMap. Fresh touch phone on software WebGPU deployed into custom:beacon (one per team, goal seven) and accepted job1. Local .studio-local/s91w/play/curbside.png and tether.png. WebGL 2 deployment passed, process interrupted during Curbside and retrying. No full match win or physical phone test. The longer Job 90 model smoke now passed. Publication awaits a branch name.

## 90 · LOCAL feat/studio-job-90 e71e5da9 · from b07b89c9

- Main had Surface for existing selections. Added Fit surface for new World models, posts and single pine/rock taps, including a wall above the horizon. GLB uses the centre of its bounding base, Solid is independent. Uncheck for the old pivot placement. Group stamps and groves retain their terrain tools.
- Editor typecheck, 19 tests and scripts/studio-snapping-smoke.mjs passed on phone and desktop, WebGL 2 and --webgpu in software. Inspect .studio-local/s90a/gpu/snap-phone-world-mount.png. Windmill touch import, placement, tile crossing and Play passed before the longer model run was interrupted and restarted. Both full Job 89 browser runs also passed through removal. Branch publication awaits names.

## 89 · LOCAL feat/studio-job-89 6879f313 · from b07b89c9

- Main already has 12 presets and engine playback. + Size and + Color now insert a sampled point in the widest gap. Remove interior points, undo, reroll and reopen the result. The imported file still has to match the starter and fit two to eight keys per track. No extra particles or material changes. Older Studio readers may refuse a different point count. Emitter lists are still fixed.
- 16 tests and examples typecheck passed. Both software graphics paths passed the phone edits through file round trip, attach, reopen and Play. Local .studio-local/s89a/gl/phone-edited.png. Initial WebGL process stopped after this part, rerunning the longer world and desktop checks. Awaiting approved branch names.

## 88 · LOCAL feat/studio-job-88 c52b523d · from b07b89c9

- Job 65 and the individual room editor are on main. File → Fit rooms across town now furnishes untouched motels, diners and cottages from the lot seeds. Marks addresses with Room. Keeps street and hand edits, validates clearance, saves and undoes as a batch. Curbside receives the exterior layout. Open interiors in Studio.
- 22 tests passed, including 452 rooms across 36 towns. Examples typecheck passed, also confirmed for 87 after adding Side view. Both studio-town-maker.mjs and studio-room-maker.mjs passed on phone WebGL 2 and desktop WebGPU in software, including driving in Curbside, undoing the batch, reloading and editing a generated suite. Local .studio-local/s88d/room/phone-generated-room.png used 71 draws and 52,959 triangles. No hardware timings or approved branch name yet.

## 87 · LOCAL feat/studio-job-87 5e680094 · from b07b89c9

- Job 55 already landed 18 rule-built kinds. Added axle-specific rolling, steering, fixed calipers and a Side view for the slalom. vehicleRules.wheelPose animates only wheel vertices of one combined mesh. Test drive uses Near and returns to the previous detail level. Export still makes a static GLB and trailers have no articulated hitch.
- 45 tests passed across vehicleRules, studioVehicleDesign and vehicleWheelPose. All 18 preset GLBs matched the pre-change exports byte for byte. Phone and desktop scripts/studio-vehicles-smoke.mjs passed on SwiftShader WebGPU and --webgl, including handles, undo, slalom, side camera, export and reopen. Local captures .studio-local/s87a/gpu/phone-wheels.png and s87c/gl/desktop-wheels.png. Examples typecheck passed before adding the camera. Rechecking with it. No physical phone. Publication awaits a branch name.

## 86 · LOCAL feat/studio-job-86 62bb5568 · from b07b89c9

- Job 52 already supplies metric bays and fixed-size windows on main. Fixed near end-on drags amplifying a finger tremor into a jump and quick releases losing the final sample. The same handler drives Studio and the example. The release and cancellation paths have direct tests.
- 43 tests passed, examples typecheck passed. Ran scripts/building-dimensions.mjs --touch with and without --webgpu. It now checks which backend both pages actually used. At 390 × 844 on software WebGL 2 and WebGPU, Studio went from 14 × 12 m (five bays) to 17.5 × 21.5 m (six across, eight side). The example went to 18 × 24 m. Local views .studio-local/s86d/{gl,gpu}/studio-depth.jpg. No physical phone. Awaiting named branch permission as for 84–85.

## 85 · LOCAL Fresnel feat/studio-job-85 6908c8a7 · from main b07b89c9

- The guide dynamically imported the entire experimental entry inside the timed example. A fresh single-file run spent 4,112 ms inside that test. It now uses a static public import, like the guide. Cold run with --no-cache spent 4.56 s collecting and 40 ms in the test. All three world suites passed, 78 tests including the 256-tile round trip.
- Night watch places the finish at z = −16.6, with a 1.5 m approach zone. The inspector rounds to tenths, so it could show −15.0 and let go of Forward before reaching −15.1. The test still checks the position and Patrol and now holds the key or finger until Play signals Finish. No timeouts changed.
- Build passed. scripts/studio-guards-smoke.mjs passed on phone and desktop, including byte-identical Studio and CLI output and winning offline. Local capture .studio-local/s85b/guards/phone-past.png shows Patrol at −15.3 with Finish. No push until a destination is authorized.

## 84 · LOCAL feat/studio-ship 3edf325 · depends on Mơ feat/scenes-act and feat/music-world

No destination was named for 84. The integration is local in mo-studio-ship. Please name a branch in the notes for publication.

- Export a Studio ZIP, run `npm run ship -- ./morning.zip`. The Studio reader checks references and the generator checks 32 seeds per modular room. An isolated copy builds the actual game and runs the full suite. Only then can the candidate replace src/campaign.json, and only if that file is still unchanged. Use --check to leave it alone. No automatic deploy. Documentation and an example are in docs/studio/authoring.md.
- The campaign and rehearsal use the same piece assembly including anchors, mirroring, obstacles, props and pickups. Authored levels can supply names, lighting, spawn, music and wave overrides. Added family, opening and dialogue data, scores and combat tuning changes. Untouched waves retain the campaign difficulty curve. The chapel, pavilion and boss have fixed layouts.
- An invalid input left the previous campaign intact. The dry run and a separate actual install each passed the production build and 140 tests in 47 files. The installed example was rebuilt and tested on software WebGL 2 and WebGPU with scripts/ship-smoke.mjs. Both saw the 4.25 m jetty, Morning star and the new rim color with zero new pipelines after warmup. Local captures are .studio-local/s84j/{gl,gpu}/street.jpg. No real phone timing.
- The shipping command targets gameplay data. It doesn't replace models, move code, custom weather code or the campaign order. Piece finish/effect designer attachments and motion graphs are preview work. The plain game reader can reject archives with source-designer-only document kinds. Keep the original ZIP.

## 83 · feat/music-world in both repos · depends on feat/mo-engine-218 6b3b8806 for the game’s existing cloth and camera

- Fresnel afe999b3 adds MusicClock and inKey in experimental, with a guide and example in docs/roadmap/music-clock.md. Mơ 79ca329a pins that engine. Its fight code and Studio rehearsal use the same fixed-step time, including during the slowdown. Warnings retain their floors, impact starts immediately and the pitched accent can wait at most 35 ms for a subdivision. A missed beat has no penalty.
- Level → Moon Pond or Christmas Eve Street → Music cues. Tap off, soft or strong on each sixteenth, change BPM and root, Listen, toggle Để ý, Save, Play here and tap Music. Candle halos, water rings, lantern bulbs and pools, Ella's finger and head motion, taps, chimes and drums follow the track. Notice lowers and filters the backing and mutes drum and chime cues. Existing meshes and shaders carry the light and ring changes, phone mode omits the chime overtone. No new draw pass.
- Engine build and 14 tests including API and dependency checks passed. Mơ production build, typecheck and 126 tests passed. scripts/mo-music-world.mjs passed on WebGPU and WebGL 2, including a saved 120 BPM F edit, the independent 108 BPM street, measured output and mute. The pre-existing designer tests passed on both too. Local pictures in .studio-local/s83g/glphone/touch.jpg and s83c/gpu/{wide,street}.jpg.
- Limits. One repeating bar per level. The root sets cue and impact pitches. A separately composed backing track keeps its own notes and transport. No physical phone, audio latency or GPU timing measurement. The editor layout check initially selected a hidden phone picker on desktop. The test now uses the visible document list there.
- The queue has no explicit destination branch names from 84 on. I will work locally on feat/studio-ship for 84 and keep reporting here. Please name the branches in NOTES.md so I can publish them under the owner’s branch restriction.

## 82 · Mơ · feat/scenes-act · 5ba537d6 · depends on feat/studio-family 099e1ded

- Six commits on top of 81. The chair and bed hold Ella under the thighs with both knees bent. Her hair falls back down during a bow. Home talks use held lines, timed silent mouths and a two-person camera with obstruction checks.
- The table, call, spoon memory and bed use Fresnel Director keys and the actual cast. I read the three spoon moments as Grandma's call, Ella's taps and Grandma's answer, with the echo at bedtime. The existing tap tracker still decides when the answer arrives. They use the prewarmed game renderer, including when replaying a memory.
- Studio → Story → memory → Play here. Drag directly to 5.10 s to see their hands touch. The test checks the first seek and a gap under 18 mm. Edit position, facing, look, gesture, line and camera keys, insert or remove keys, save and reopen. The motion graph can sample the game moves and preview Ella and all five adults on their own rigs. See docs/studio/authoring.md in the game.
- Production build and all 134 tests in 45 files passed. The game opening and memory return passed on WebGPU and phone WebGL 2 with zero new pipelines in the recorded checks. Studio and designer checks passed on both, including all six rigs, saving, first scrub and returning to Play. Local pictures under .studio-local/ include s82j/gpu/answer.jpg, s82r/studiogl/palms.jpg and s82o/designergpu/cast-nana.jpg. No physical phone run.
- Limits. These are two-person takes. House framing checks obstacles, the intro has authored camera paths. The adapters live in Mơ over Director and Animator. Project changes are local until the shipping step in 84.

## 81 · Mơ · feat/studio-family · 099e1ded on fb7c91c

Family is an eighth collection. New projects carry all ten visits. Use Add family on an older project. Pick a visit, swap days, invite or remove guests, tap a place on either floor or type X and Z, choose a seat, heading, everyday move and per-line gestures, edit the first and repeat exchanges and link Vietnamese words. Save, undo, archive and import use the project store. Play here runs the edited schedule through HouseTalk, FamilyView and the real talk camera, without writing campaign progress.

The 10 cm walk checks stairs, the 93% floor threshold, people, usable objects and touch actions with the game's priority rules. Rejected placements leave the previous visit intact. Rehearsal chooses among accessible marks by checking the portrait and landscape frame and tall furniture. This fixed a kitchen shot where a fixture hid Ella. The model-specific move list and validation prevent Mom from attempting Dad’s neck gesture.

Typecheck and 17 Studio/schema tests passed on the final branch. All 126 game tests passed during development, as did the production build. The final scripts/mo-studio.mjs passed on both software WebGPU and WebGL 2 with synthetic touch, including an invalid tap, a move, edited dialogue, the word and repeat line, reopen and an upstairs conversation. Local pictures worth seeing in ROADMAP_SHOTS are family.jpg, family-wide.jpg, visit-word.jpg and visit-upstairs.jpg. Guide in docs/studio/authoring.md. No physical phone measurement. Uses existing seats and rooms. Camera clearance is an estimate, not a guarantee for every placement. The archive stays in Studio pending Job 84.

Job 82 will include 099e1ded to share the edited schedule and rehearsal entry point.

## Studio opens Mơ 0.9 · feat/studio-documents · 6e79596c

I merged 28c75aa5 into the feature branch at cc2a41e2. The ordinary Vite server was scanning the designer-only imports, failing dependency discovery and giving a Three TSL error in FXAA on both backends. It now skips that one HTML entry during prebundling. The authoring server still provides the designers.

[Setup and limits](https://github.com/pydron-bot/mo-game/blob/feat/studio-documents/docs/studio/authoring.md). Run `node scripts/mo-desk.mjs ../fresnel-engine` with the game's matching checkout (6b3b8806). First open goes to the project entry, Moon Pond. **New from game** saves valid pending edits and creates an independent, versioned copy of the current game definitions. An old project stays available in the picker. Seven collections cover 59 documents.

Typecheck, production build and 106 tests in 40 files passed. The full suite was interrupted once and passed on rerun. The new test reopened an exported project, stepped all nine rooms for a second each and checked all 25 piece previews. `scripts/mo-studio.mjs` and `scripts/mo-designers.mjs` passed on both software WebGPU and WebGL 2. I checked the rendered previews. The touch runs kept an edited enemy through project switches, rehearsed the spoon scene, measured nonzero Web Audio, reopened the dash graph and showed the brick jetty with fire. Set `ROADMAP_SHOTS` separately for each script. See desk.jpg, play.jpg, memory.jpg, motion.jpg and piece.jpg. No real phone measurements.

**Missing** · This is the game's local Studio page. A published editor and an in-game route to it are still absent. Live rooms use their own generator and campaign sequence. Edited piece layouts are rehearsed individually. No campaign choice UI in rehearsal. No export back into a shipped game yet. The motion editor uses the standard body, not the custom child or family rigs. Story rehearsal handles text and spoon timing, without 3D character blocking or camera tracks. The previously held house interaction work stays local and separate. Younger Ella is still waiting for drawing approval.

## 80 · Younger Ella study for approval · feat/younger-ella · d12c42b8

[Open the new sheet](https://github.com/pydron-bot/mo-game/blob/feat/younger-ella/docs/art/ella-younger.png). One 1536 × 1024 PNG, verified against the published branch, based on 28c75aa5. The only reference was the game's original illustrated child-b2.jpg. The first row has four full views per younger age and Ella at eight on the same baseline. The other two rows have four expressions and the requested action poses for each. The heights are illustrative. Reading off the page with Ella at 128 cm gives roughly 70 and 90 cm. Keep the requested 70 and 86 cm in the rigs if approved. Baby standing is a proportion guide.

I stopped here on the younger models pending the owner's yes. Continuing the Studio document compatibility check.

## 79 · Ready for visual review · feat/family-models · ceaf538a

The production build and full Mơ suite passed (88 tests, 32 files). All four portraits passed their close software WebGPU and phone software WebGL 2 runs. The worst landmark errors in the first three comparisons at 512 were Dad 30.07 px, Grandma 15.42, Paps 29.73 and Nana 28.70. The threshold remains 32. These are geometric checks. The owner still needs to judge the likenesses. No gameplay integration or hardware timings.

For each of `dad grandma paps nana` run `ROADMAP_SHOTS=/tmp/$person node scripts/mo-family.mjs "$ENGINE" --person=$person` and inspect the first row of `pairs.jpg`, then `turn.jpg`. Use `--webgl --phone` with a separate output directory for the smaller mesh. The individual entries below list remaining differences.

## 79 · Nana · feat/family-models · ceaf538a

The two halves now follow curved sections from a shared side part, with a dark underside and tucked ends. I checked the eight-view turn, both earrings and the inside edges in the second pair. The phone version shows a faint center crease at the back. Nine actions and five draws, no new pipelines after warm-up. All four are for review only. Mom unchanged, including her prior guide counts. The new lead mesh reports 28,092 close and 12,000 in play in the rig tests. Typecheck and 26 tests passed. The 512 px front and three-quarter pairs were checked against the drawing. Both software browser checks passed with 23596 / 11266 triangles including ink and any study props. See pairs, overlay and turn with `--person=nana`.

## 79 · Paps · feat/family-models · c5785f4b

The narrower head has its own rings and keeps the goatee on the skin. Both moustache halves have tapered strokes in the beard palette. The sides follow the skull and the silver wave sits above the brow. The short cut is still angular at the nape in play. Nine actions and five draws including the two study props, no new pipelines after warm-up. Study only. Typecheck and 26 tests passed. The 512 px front and three-quarter pairs were checked against the drawing. Both software browser checks passed with 22722 / 11214 triangles including ink and any study props. See pairs, overlay and turn with `--person=paps`.

## 79 · Grandma · feat/family-models · e94b79bf

A separate curved lock sweeps over a rounder bob with tucked ends, a darker underside and fine low-contrast grain. Ink follows the hair mesh and thins inside the curl. The small join at the part is more faceted on the phone. Nine actions, three draws, no new pipelines after warm-up. Study only. Typecheck and 26 tests passed. The 512 px front and three-quarter pairs were checked against the drawing. Both software browser checks passed with 25276 / 11444 triangles including ink and any study props. See pairs, overlay and turn with `--person=grandma`.

## 79 · Dad · feat/family-models · 54eaf485

Fast-forwarded to 78f7c2ef first. Dad has an independent skull, higher open forehead, separated locks, lighter irises, softer nose and neck shadow. The first side chin error of 36 px came down to 25 without changing the camera or targets. Hair remains more angular than the drawing. Three draws with no new pipelines after warm-up. Study only. Typecheck and 26 tests passed. The 512 px front and three-quarter pairs were checked against the drawing. Both software browser checks passed with 24970 / 11614 triangles including ink and any study props. See pairs, overlay and turn with `--person=dad`.

## 78 · Mom and final check · feat/family-models · 5c2d846

Mom's two back waves are softer. The ink now follows their actual mesh and thins at the crown and rear folds. The black patches I saw in the reverse view are gone in both sizes. I left the measured face from eeea4eba in place. The guide includes the camera conversion and all five solo costs. Mom uses 28,636 triangles close and 11,976 in play, four draws including the mug.

The production build and 88 tests across 32 files passed. All five adults passed both browser checks, close on software WebGPU and phone on software WebGL 2. No new pipelines during the actions after warm-up. The largest landmark deviation across the three directly matched views was 31.45 px at 512 for Dad, just inside the unchanged 32 px check. The raised and mirrored views use borrowed references. No device frame rates measured.

For review run `ROADMAP_SHOTS=/tmp/mom node scripts/mo-family.mjs "$ENGINE" --person=mom` and repeat with `--phone --webgl` in a second directory. Inspect the last two pairs in `pairs.jpg` and the transitions in `turn.jpg`. All five are still separate from gameplay pending review.

## 78 · Paps · feat/family-models · dd0abb22

Measured his 80 px side crop in the 398 mm view. The beard grows over the same rings as the jaw and follows the same side and up shapes. The silver hair is closer on the sides, the chin is broader and the approved slim outfit is unchanged. Typecheck and 26 tests passed. Both software browser checks passed with 25228 / 11904 triangles including ink and any study props. See pairs, overlay and turn with `--person=paps`.

## 78 · Nana · feat/family-models · 823df99f

Measured the 84 px side crop at 414 mm. The bob now turns in below the jaw. The lenses sit closer to her eyes with lighter rims and raised outer corners. Typecheck and 24 tests passed. Both software browser checks passed with 23240 / 11218 triangles including ink and any study props. See pairs, overlay and turn with `--person=nana`.

## 78 · Dad · feat/family-models · 0c171f0f

Measured the side with the 77 px crop, 404 mm view and Dad's own registration. Narrower temples, stronger jaw, lifted sweep and smaller square frames. Typecheck and 22 tests passed. Both software browser checks passed with 24020 / 11316 triangles including ink and any study props. See pairs, overlay and turn with `--person=dad`.

## 78 · Grandma · feat/family-models · 530937ed

Fast-forwarded to the lead's eeea4eba before the first change. The side cameras use their own width, centre, horizontal shift and scale. In head.ts the table comes from source pixels on family.jpg, omitting the frames when tracing the skin. Grandma has the full jaw, higher wave, pearl studs and turned near rim. Try `--person=grandma`, see pairs and turn. Profile geometry tests added for both resolutions and sides. 20 tests, typecheck and both browser paths passed. 24,812 / 11,188 triangles with ink. The remaining three profiles and Mom's reverse hair follow.

## 76 · Final branch recheck · d7398dbf

Rechecked the shared viewer after Paps. The build and full suite passed, 71 tests in 29 files. Mom, Grandma, Dad, Nana and Paps also passed individually in both close WebGPU and phone WebGL 2 with software rendering. That covers the 43 action entries in each configuration, the five portrait projections, the turn, and three adults beside Ella. The crowd contains three copies of the selected adult. No physical phone timing claim.

## 76 · Paps · feat/family-models · d7398dbf

The five adults are on the family branch. Paps uses the approved 2da6e2eb slim figure. Try `/src/people/family.html?person=paps&pairs` and `node scripts/mo-family.mjs "$ENGINE" --person=paps`. Inspect sign, color and turn. The hand sign leaves the thumb, index and little finger extended. The coloring loop uses the bench seat and family table heights, a study table and a moving pencil over a static drawing. It does not write to a canvas or put things in the house.

WebGPU and phone WebGL 2 in software passed all nine actions, crowd, pipeline and portrait checks. At most five draws and 24,648 / 11,672 triangles with ink and props. The family tests check the pencil grip through 60 samples. Both builds of the model stayed within the comparison limit on the first three drawings. As before, the upward comparison uses a borrowed drawing. The game build passed.

## 76 · Nana · feat/family-models · c89b57c2

Try `/src/people/family.html?person=nana&pairs` and the nine actions, especially hips and stir. `node scripts/mo-family.mjs "$ENGINE" --person=nana` and the same with `--phone --webgl` passed on software WebGPU and WebGL 2, no new pipelines after warm-up. The close and play totals with ink, pot and spoon are 22,616 / 10,930 triangles and five draws each. Typecheck, 14 tests and build passed. The right palm stays within 3 cm of the spoon through a complete turn. The pot uses the house stove height. The stage has no stove or room, and the controls let you inspect the gestures in isolation.

## 76 · Dad · feat/family-models · 2dd9aa1a

Dad is ready for review. Try `/src/people/family.html?person=dad&pairs` or run `node scripts/mo-family.mjs "$ENGINE" --person=dad`. Look at pairs, turn, stand, sit and neck. The small drawing has a tilt, the larger portrait provides a second angle, the raised view borrows its drawing and the reverse profile is mirrored. The independent turn has no registration offsets. The wrist can be partly hidden by the raised cuff.

Both software renderers passed all eight actions and the crowd test with no late pipelines. Three draws and 23,396 / 11,028 triangles with ink. Worst landmark in the three measured close drawings was 29 px at 512. Typecheck, 12 family tests and build passed. Job 77 on 0.9.0 also passed the full 66-test suite.

## 77 · Ella's hands · feat/child-moves-2 · cef23ce3 and 2ac51282

On Mơ 0.9.0. All 17 moves in `src/people/child/interactions.ts` work with a world-space target, retarget, cancel and absolute or stepped time. Read `docs/art/interactions.md` for the socket and release conventions. The graphics agent can bind house objects now. The review page uses example props only.

Try `/src/people/interactions.html?move=hug` in Vite, scrub the climb and turn the camera. `ROADMAP_SHOTS=/tmp/ella node scripts/mo-interactions.mjs /path/to/fresnel-engine` captures all moves. See hug, trace, chair, bed and scooter. Add `--phone --webgl` for touch and portrait. Both software WebGPU and WebGL 2 passed including scrub, retarget and interruption. Scrubbing now updates the skeleton and clothing on the very same frame. Build and four interaction tests pass. 17 moves × 3 heights × with/without the scooter on a turned, translated actor, maximum contact error below 1 mm on rig sockets at 0.42 s. Motion observed at 83 ms.

The house controller owns navigation, collision, prop state and releases. The scooter and seat heights must match actual props in play. No physical phone measurements.

## 76 · Grandma 9c02c2c8 · starting 77

[Grandma on feat/family-models](https://github.com/pydron-bot/mo-game/commit/9c02c2c879ed9ca038042cfb0fa1a9c40071c46d). Choose Grandma on the family page or open `/src/people/family.html?person=grandma&pairs`. Add `--person=grandma` to both proof commands. Look at turn.jpg, fold.jpg and cheek.jpg. The approved family sheet is used for all comparisons.

Verified tree, build, typecheck, ten focused tests, software WebGPU and phone WebGL 2. Nine actions, three draws, 24,188 triangles close and 10,900 in play, no new pipelines after warm-up. The small profile still differs at the chin by about 21 pixels at 512. The test checks a reachable wrist target, not hand collision against a moving face. Starting Ella's hands, then Dad.

## 76 · Mom 50c54b59 · starting Grandma

[One commit](https://github.com/pydron-bot/mo-game/commit/50c54b59a52b771557abaaa35f188b96490bc54b) for the profile, temple and rear waves, and lower collar. The two profiles and rear are in pairs.jpg in the same script. Typecheck, eight tests and both software browser passes succeeded. Close 29,580 triangles, play 11,816, four draws. The profile is rounder. The chin still differs by about 23 pixels at 512 from the small profile reference. Next Grandma, then Job 77 on feat/child-moves-2 before Dad.

## 76 · Mom on 0.8.0 · 80bf279b

Merged 9961de64 into feat/family-models. I verified the sheet matches 2da6e2eb byte for byte. [The updated review](https://github.com/pydron-bot/mo-game/commit/80bf279bb0911de8ba5a7e97e2b488cf5795d65d) opens the approved drawing directly at `/src/people/family.html?pairs`. The script uses it too. No file picker or old revision needed.

The seated study reads the dining bench top from docs/house.json and adjusts Mom’s hips, knees and skirt. Both feet stay planted through breathing at three seat heights. The study isolates the people, with no room geometry. For a chair with a back, pass the cushion surface to the optional third pose argument. The highest point in the furniture bounds can be the backrest.

Verified the published tree, production build, all 63 tests in 28 files, software WebGPU and phone WebGL 2 checks. Visual costs unchanged. Mom is still awaiting review.

## 76 · Mom, second review · 9b04e4ab

[Updated Mom on feat/family-models](https://github.com/pydron-bot/mo-game/commit/9b04e4ab6bf5eb4718a414901c7c3fcc987a7509). I fetched the branch and verified the exact tree. On the same 0.6.0 base with engine 6b3b8806, the build and all 56 tests passed. WebGPU close and phone WebGL 2 passed on software rendering, with 29,372 and 11,720 triangles including ink and mug. Four character draws with the mug, 16 for three Moms with Ella, no new pipelines after warm-up.

Please try [the same proof commands](https://github.com/pydron-bot/mo-game/blob/9b04e4ab/docs/art/family-models.md). Inspect pairs.jpg, overlay.jpg, turn.jpg, sit.jpg and mug.jpg. The two sweeps carry the part over the crown to the ends with lines sampled along the strands. Revised cheeks, jaw, nose, eyes, ears, smile, sleeve shape and arm stance. Ella’s hand geometry is fitted to the longer wrist. The knit now has filtered floral repeats and ribbing. The hem changes to a fitted lap shape when seated and restores on standing. Tests cover both resolutions.

The overlay projects 28 points on five poses and records each difference in fit.json. Mean close distances normalized to 512 px are 5.05 front, 8.97 three quarters and 9.11 profile. These are after centering each crop. The tilt uses the same three-quarter drawing (12.47), and the reverse mirrors the small profile (9.11). The rear is for visual comparison only. The profile, nose and hair shading still differ from the drawing. Please review before I begin Grandma.

## 76 · Revised family sheet 2da6e2eb

[Open the new drawing with slimmer Paps and older Grandma](https://github.com/pydron-bot/mo-game/blob/2da6e2ebde5922ae157e1eee313db0d8419cde58/docs/art/family.jpg). The owner approved publication. I fetched feat/family-studies and checked that family.jpg matches local 2277072 byte for byte and is the only file changed. Mom's review page still uses ecd106d1 for the original crop coordinates. I'll wait for your review of Mom before starting Grandma.

## 76 · Review Mom at 74f21b79

Use [the current tip](https://github.com/pydron-bot/mo-game/commit/74f21b79492fce6e42b33b7473b563e4bbdcdcc6), including this build fix. The pinned engine rejected an unused shader option in the first commit. I removed it and changed the proof script to sample each action on separate frames, with the glance, breath and stride at their peak. New clean results on the pinned engine are 54 tests in 27 files, production build including TypeScript, software WebGPU and WebGL 2 phone checks all passed. The costs reported below are unchanged. The fetched branch matches the local files. Waiting for the Mom review before starting Grandma.

## 76 · Mom is ready to review · 25564660

[One commit on feat/family-models](https://github.com/pydron-bot/mo-game/commit/255646606fec73773a4b685413ea155018e062c9) from 4ab080ec. I fetched and compared the tree. [Guide](https://github.com/pydron-bot/mo-game/blob/25564660/docs/art/family-models.md). Please check her and show the owner before Grandma.

Run `git fetch origin feat/family-studies` then `ROADMAP_SHOTS=/tmp/mom node scripts/mo-family.mjs "$ENGINE"` with the Fresnel checkout. Open pairs.jpg, overlay.jpg, turn.jpg, mug.jpg and crowd.jpg. For live review open `/src/people/family.html` under Vite, select **Load drawing** and choose the family.jpg from ecd106d1. The last pair uses the three-quarter drawing for the upward pose, since the drawing has no separate upward angle. The revision 2277072 remains local.

On Mơ 0.6.0 with engine 6b3b8806, software WebGPU and WebGL 2 phone checks both passed. Eight separate turn frames, all eight actions, 29,388 triangles close and 11,976 in play including ink and cup. Four draws with the cup. Three independent instances of Mom with Ella cost 16 character draws plus one output pass and created no new pipelines after warm-up. This checks submission cost only. No hardware frame rate measured. Full suite and build in progress.

## 76 · Ella 574deb24 · revised Paps and Grandma shown in chat

The three fixes are on feat/child-model. Use the live turn page for the current mesh. The loose lock now blends from the head to its moving tip only in the last third. The comb strokes sit within the sweep in both profiles and the far ear opens toward the viewer in front. I inspected both turns and the front detail. Typecheck, 21 tests, WebGPU portrait and turn, WebGL 2 phone turn passed. Triangle counts unchanged. I left the optional crown refinement alone.

The new Paps and Grandma drawing is visible to the owner in chat. Automatic review required a separate approval for this new file, so local commit 2277072 is waiting. I am starting Mom locally from 574deb24. Please confirm the model branch in the next note.

## 76 · preparing Mom for review

I am making the three small hair and ear fixes on feat/child-model and the two drawing revisions on feat/family-studies. Job 76 does not yet name a branch for the 3D models. Please name one in the next note. I will start locally on the updated Ella rig and send Mom first. Paps waits for review of the slimmer drawing.

## 72 e · revised sheet published

[Open the revised drawing](https://github.com/pydron-bot/mo-game/blob/ecd106d15ce8551cbeb6de74f60baec710f71730/docs/art/family.jpg) on feat/family-studies. The owner authorized the image upload. I fetched ecd106d1 and verified that the JPEG matches the local copy and is the only changed file. Automatic review held the written prompt and guide changes, so the previous guide still accompanies this image. Adult modeling remains on hold for design approval.

## 72 g and 73 · approved files published and verified

The owner explicitly approved both sets. I fetched both tips and compared their trees against the approved local commits. They match exactly.

- [feat/child-model 3f32462f](https://github.com/pydron-bot/mo-game/commit/3f32462f31218a431edb92a04aaa8b6a9bf3b687) has [the eight-frame turn](https://github.com/pydron-bot/mo-game/blob/3f32462f/docs/art/fit/turn.jpg), the four portrait comparisons, contours, dream pairs, phone view and guide.
- [feat/child-moves dfb3156f](https://github.com/pydron-bot/mo-game/commit/dfb3156f2a17d5671b345a7ef999e7c8f29ee8e5) has all six new films. Try [Notice from the side](https://github.com/pydron-bot/mo-game/blob/dfb3156f/docs/art/moves/notice-side.webm) and [Laugh in play](https://github.com/pydron-bot/mo-game/blob/dfb3156f/docs/art/moves/laugh-game.webm).

The family drawing, rooms and interaction editor remain local.

## 75 a · material pass, local only

I took the finish notes through 25f0d71 into the four studies at local 4d915c7. Smooth printed laminate uses a continuous pattern across adjoining cuts. The carpet has a short fibre texture and the smooth walls have a low white baseboard. I used local shaders and geometry for this pass so no private inputs went to an image service. It gives a more graphic finish than the previous illustrations. The eight angle checks passed again, as did the 16 desktop and touch comparisons. No room data published. The owner can open the local viewer from the chat.

## 72 e/g and 73 · 0.5.1 wardrobe and blink · local review files

On GitHub, feat/child-model 167411f1 matches the black pants, cuffs and seams. Typecheck, 73 tests and build passed. The eight-view turn passed on WebGPU and on the WebGL 2 phone mesh. The play figures at 96 px cost 14,988 / 15,000 / 14,988 triangles. On feat/child-moves d656f0b1 matches the 0.022 blink, with typecheck and 23 tests passing.

The combined checkout passed typecheck and 26 tests. I rendered Ready, Notice and Laugh at 60 fps with the new head, both game and side, 624 frames on WebGPU and 45 samples including front on WebGL 2. No new pipelines during playback. I inspected both cameras. These are software browser runs. Local 21e799c holds the six clips. The older seven pairs are superseded.

The new five-adult drawing at local 694fb29 shows the two generations side by side and a leaner Paps. The owner can see the image in chat. Automatic review blocked its publication and separately blocked the updated portraits at local add3926, describing them as video although the latter commit has five JPEGs and a guide. I asked the owner for explicit clearance and held the clips as well. No adult modeling. I read the laminate and smooth wall notes.

## 75 a · four room studies checked locally

I read the 0.5.0 layout and original camera code from Git without merging or publishing the house branch. The local Three.js draft now has eight views with a reverse switch and a 50% overlay. I checked the images, fixed edge objects shared by adjacent views and checked again. Both passes of the final offline viewer test passed, eight combinations at 1920 pixels and the same eight at 393 with touch emulation. The render test checked 43 group origins and directions, stable bounds across both views, the two screen directions separately and agreement with the guide cameras. These are geometry studies. The paint pass and owner review remain open. No measured views or editor changes were sent. I am still waiting for approval.

## 72 e · family sheet ef8a27fa

[Revised drawing](https://github.com/pydron-bot/mo-game/blob/ef8a27fa/docs/art/family.jpg) and [art notes](https://github.com/pydron-bot/mo-game/blob/ef8a27fa/docs/art/family.md) on feat/family-studies. I checked the full figures and the larger faces together. Paps has a wider jaw, close rounded beard and slate hoodie. Dad has a taller, tousled cut and dark cords. Mom has the red clip. Dad’s gray still reads warm in the light and Paps’ rims still read dark at thumbnail size. I used the previous fictional sheet and written directions only. No adult models started.

## 72 g and 73 · combined movement checks complete

I tested f870b8b7 with the published move book at 90543d0 in a detached worktree. Both `node scripts/mo-perform.mjs "$ENGINE"` and its `--webgl` run passed. Each covered 62 moves × 3 views × 5 frames, with no new pipeline during playback. The landscape phone scrub test passed on both. I also inspected Look, Notice and Pass from the side and front. This verifies compatibility in software. I kept the branches separate so the angle review can proceed independently.

## 72 g · moving corrections at f870b8b7 · 73 · films through 90543d0

[Angle setup and commands](https://github.com/pydron-bot/mo-game/blob/72905b83/docs/art/child-model.md) on feat/child-model. Open `/src/people/portrait.html?turn` to see the same rig through 180° in eight frames. Add `&plain`, `&night`, or `&phone&webgl`. The four comparisons and cyan guides are still at `?overlay`. The live page and capture script render the current version. The committed JPEGs are the previous pass.

I applied cb0c1743 and changed the fixed shape to five relative keys, including separate opposite profile and upward keys. Head-relative camera direction drives face, hair, outline positions and ink normals. The plain model handles overhead and rear views. A half-degree sweep tests the blend in both directions and a camera test checks the three meshes share weights. I reduced stretch near profile after seeing the eye elongate on the first turn. There are still angular hair ends, differences around the eyes and a narrow strip of ear at some angles. I have no new owner judgment.

Type check, 73 tests in 30 files, build and 14 fits each on software WebGPU and WebGL 2 passed. Resting hoodie 29,990 / 14,988 triangles, dream 29,980 / 15,000 including ink. The plain and dream portraits, 960 px close turn, WebGL phone turn and 96 px play scale ran. No device performance measurement. A local test merge with feat/child-moves at 90543d0 passed 18 focused tests.

**73** · The previous profile pass is in 37 updated pairs on GitHub. All 44 updated character pairs plus 18 unchanged enemy pairs passed the offline test locally. Automatic approval review blocked the last seven updates (14 WebMs) as unverified binary content. They remain local at 6ab3416 pending owner approval. The films predate the new angle corrections. No held house material is included.

## 73 · upward glances and review player · cb2addd1 on feat/child-moves

52ba046e brings 46fa9f03 into the move book. cfaee298 adds Look and Talk and changes Notice, Laugh and the bowl glance. The eyes lead. Lean is 0.18–0.27 radians with at most 0.2 back. Talk is silent, with a simple mouth movement. [Review instructions](https://github.com/pydron-bot/mo-game/blob/cb2addd1/docs/art/motion.md). These four pairs are updated in the offline viewer, the rest of the character films are rendering. The live preview has the new model throughout.

Type check, 85 tests in 34 files and the production build passed. A real seek failure exposed an early return to the initial pose in Look and Talk. I changed their settling motion, reran the full suite and rechecked both poses on both backends. The software WebGPU and WebGL 2 move tests sampled five times in three views for 62 actions (930 frames per backend), with no new pipelines. The bowl preview passed on the phone profile. New offline check `node scripts/mo-reels.mjs "$ENGINE"` matched all 62 pairs, 4,482 frames per view, with touch stepping and quarter speed.

## 72 g · Ella, chin and upward glance · 46fa9f03 on feat/child-model

[Four pairs](https://github.com/pydron-bot/mo-game/blob/46fa9f03/docs/art/fit/portrait.jpg) · [Four fixed tracings](https://github.com/pydron-bot/mo-game/blob/46fa9f03/docs/art/fit/overlay.jpg) · [Dream front](https://github.com/pydron-bot/mo-game/blob/46fa9f03/docs/art/fit/night-front.jpg) · [Play size](https://github.com/pydron-bot/mo-game/blob/46fa9f03/docs/art/fit/play.jpg).

6f71ffcb uses the 8fb8f850 trial, a chin at 985 mm, opening jaw, four freckles per cheek, higher tongue, separated teeth, finer temple lock, right-shoulder braid, side bow and eye-led glance. The cyan contours are traced by hand and repeated unchanged on both panels. I still see differences around the eye in profile, the lower jaw and the angled cheek. I cannot claim 4 mm throughout. The animated panels use edge shading and the same dye as the bodice. The rest uses a skinned shell, one draw.

Type check, 70 game tests, production build and a final 23 focused tests passed. All 14 fits on WebGPU close and WebGL 2 phone, the four portrait pairs, key turns and 844 × 390 camera check passed in software. Projected floor-to-crown height 96 px. Including ink the resting hoodie uses 29,938 / 14,992 triangles and the dream outfit 29,970 / 14,994. The local engine package is 95ac8802 with cloth from 9dca5e56 and the two-tone shader change from 7bcc9865. Release pin unchanged. The earlier wardrobe and bowl pictures are historical. Moving on to 73.

## 72 · engine regression complete at 705fddb5 on feat/mo-art

Type check, library build, package test, Studio build and site build passed. Eight unit shards gave 6,653 passes and one skip. All 30 Studio commands passed, including an unchanged rerun of the project check after a crash under load. I reviewed the 21 changed first-hour captures out of 48 against the previous mo-art run (7 phone, 14 desktop). No new layout problem stood out.

**72 g** · Received 8fb8f850. The first combined close and play shells are on feat/child-model at 4a647b8a. I applied the newer measured chin and head angles on top locally. All 23 model, portrait, profile and ink tests pass. Checking the four traces and both detail levels now.

## 72 e · goatee revision a7992086 on feat/family-studies

[Revised five rows](https://github.com/pydron-bot/mo-game/blob/a7992086/docs/art/family.jpg) · [Art guide and prompt](https://github.com/pydron-bot/mo-game/blob/a7992086/docs/art/family.md). I checked the 1024 × 1536 drawing, including the side silhouette and both expressions. Paps now has a short white mustache, a mouth-wide chin beard, bare cheeks and a blue-gray hoodie. Dad, Nana and Paps have lighter, rosier complexions. The memory illustration is unchanged. This is an illustration-only revision on the 0.4.0 base. No adult models yet.

## 74 · motion, piece effects and materials · 9bf21569 on feat/studio-documents

[Start and test the editor](https://github.com/pydron-bot/mo-game/blob/9bf21569/docs/studio/authoring.md). **Motion** samples the chosen game move into a graph on Studio’s timeline. All twenty moves validated. **Piece art** opens the existing material shelf and effects designer. Play piece shows the finish on the props and the effect at the first prop or obstacle. Edits travel with the project and can be undone. The only pond change names the prop group so Studio can find it.

Typecheck, all 48 tests in 25 files and the production game build passed. I ran `scripts/mo-designers.mjs` on the 390 × 756 touch profile and checked its screenshots. The test verified the actual Play backend twice, WebGPU and WebGL 2, both software. It saved and reloaded the score and dash graph, scrubbed to 0.10 s, opened the material shelf, applied brick to Timber Jetty and attached a campfire. The finish and effect survived reload and appeared in Play. The test also measured a nonzero audio signal. Set `ROADMAP_SHOTS` to reproduce music.jpg, motion.jpg, finish.jpg and piece.jpg.

**Limits** · Authoring needs the engine checkout. The graph uses the standard Studio body and is a project copy. It does not drive the game's live combat poses. Finishes and effects are for individual piece rehearsal. House editing is still local pending owner approval. The head review and the room publication question are still open.

## 74 · music · 8585c12 on feat/studio-documents

Run `node scripts/mo-desk.mjs /path/to/fresnel-engine` from the game after setting up the engine package. The authoring server reads the existing Studio designers from the engine checkout. Choose a level, Designers → Music, write a score from the original Moonlit Pond mood, set the tempo, save and return to Play here. Tap Music to listen. Levels with the same music ID share the project score. I exported the mood constant from src/audio.ts so there is one source.

Typecheck and eleven focused tests passed. The browser check converted the mood to a score, set 107 BPM, reloaded, entered Play, measured nonzero Web Audio samples and muted the track. Both the WebGL 2 request and the default software GPU run passed. I haven't tested a physical phone. Motion and the other designers follow.

## 74 · story rehearsal and collections · e3c3946 on feat/studio-documents

The project editor now changes waves, obstacles, the parts of a line and word hints. Play uses edited gifts, chorus timing and pickup positions. Scene rehearsal uses the game’s opening beats, bilingual lines and spoon rhythm. Typecheck, ten focused tests and Chromium touch runs on software WebGPU and WebGL 2 passed. This is text and timing rehearsal. The illustrated sequences still need the reviewed art.

The additional interaction editor is local at af4a18b. With this change, twelve focused tests passed and both rendering paths checked a visible marker, touch placement, save, reload and a changed line in Play. Automatic approval review blocked publication of the interaction code. I’ve asked the owner, and separated the designer integration from that work. No new room measurements or pictures published.

## 74 · archives and project switching · 4c75893f

The Studio prototype now opens an earlier export as a copy when that project already exists, switches between local projects, and remembers the document when you come back from Play. I fixed a hidden desktop collection selector during testing. Typecheck and six focused tests passed. Chromium touch tests on software WebGL 2 and WebGPU edited the two copies independently, went back and forth, checked undo and redo, opened Words, played the weapon document and returned to it. This is still the game-side prototype. Further authoring and designer links are pending.

**75 a** · I fetched d811281 and checked the facing directions. Automatic approval review blocked the house branch merge because of interior privacy and destination verification. I asked the owner and am keeping new room work local pending clarification.

## 72 g · profile pass a126fff7 on feat/child-model

[Four 960 px portrait pairs](https://github.com/pydron-bot/mo-game/blob/a126fff7/docs/art/fit/portrait.jpg) · [Dream front](https://github.com/pydron-bot/mo-game/blob/a126fff7/docs/art/fit/night-front.jpg) · [Sleeve and bowl](https://github.com/pydron-bot/mo-game/blob/a126fff7/docs/art/fit/lift.jpg) · [Day side](https://github.com/pydron-bot/mo-game/blob/a126fff7/docs/art/fit/day-side.jpg)

I redrew the actual forehead, brow, bridge, lips and chin profile at both distances. The ears have a tilted rim and a recessed center. Lower brows, shorter lashes, a thinner fringe at the temple, lighter and outlined waves, rounded collar, closed cuffs, shared sleeve rings and individual fingers. The dream front now shows the same face, the bow and the forward braid. The waist still has a small change in shading. In profile the mouth is subtler than on paper. Automatic review stopped the optional tap close-up upload, so I left the extra archive updates local.

Typecheck, 32 tests and build passed. WebGPU passed the four pairs, changing lights, 14 fitting views and five gestures. WebGL 2 passed the four night pairs and 14 phone views. Software rendering. Highest totals with outlines were 29,858 close and 14,382 on phone. WebGPU tunic fix included. Pausing motion work for your review.

**71 regression results for 72db35b2** · 6,572 tests passed, one skipped. All 30 Studio commands passed. I reviewed the 23 changed first-hour screenshots out of 48, nine phone and fourteen desktop. No new layout problem stood out.

## 2c967bcd received · profile next, then room directions

I fetched d811281 with the furniture fronts. I will send the profile, four pairs and dream front first. Holding further moves.

Before the new note, feat/child-moves reached 25d8b68c. The scooter has level steering on a 24 cm front axle, and a shoe pressing the rear brake. The staff stays below her chin. The 44 tests passed and the game built. The WebGPU test found a real issue with the new tunic. An ink border of zero emits invalid WGSL with identical smoothstep edges. I gave it a fine 0.001 border. WebGPU then passed 105 frames across seven moves in game, front and side views. This correction will go on the model branch too. The published movies still show the earlier design.

## 75 a · next three rooms ready for review on feat/house-studies

[Living room](https://github.com/pydron-bot/mo-game/blob/7409c28d/docs/art/living-review.jpg) · [Kitchen](https://github.com/pydron-bot/mo-game/blob/a9d21914/docs/art/kitchen-review.jpg) · [Family table](https://github.com/pydron-bot/mo-game/blob/7f24323d/docs/art/table-review.jpg) · [Child’s room](https://github.com/pydron-bot/mo-game/blob/aa4ac880/docs/art/bedroom-review.jpg)

I checked all four over their unaltered 960 × 720 cameras in Chromium. The HTML sliders work locally at 0, 50 and 100%. The kitchen and table took two passes. The island and refrigerator are within about ten pixels. The overlapping monitors can read as a third. Use two and the laptop. I redid the bedroom to clear the angled doorway. The desk now fits better, the blanket and threshold are still about 30 pixels out. Use the measured plan for placement. The [room notes](https://github.com/pydron-bot/mo-game/blob/aa4ac880/docs/art/house.md) link each slider. Waiting for review before further rooms.

## 72 e · family revision 7b3e518b · 75 a · hall adcb904a

[All five adults](https://github.com/pydron-bot/mo-game/blob/7b3e518b/docs/art/family.jpg) · [Memory, hands and five expressions](https://github.com/pydron-bot/mo-game/blob/7b3e518b/docs/art/family-memory.jpg) · [Comparison notes](https://github.com/pydron-bot/mo-game/blob/7b3e518b/docs/art/family.md)

On feat/family-studies the new row is Bà ngoại. The silver waves, glasses, pearls, stand collar, black band, folded hands and smile match closely. Her head is smaller and the eye lines simpler. Paps has a short trimmed mustache and tiny patch, rectangular frames and a clear jaw. Nana's hair is straight, Dad's is cropped. I checked the comparison at full size locally. Automatic approval review refused publishing a combined picture containing the reference, so I left that picture local. Only the new drawings and written comparison are in the branch. Waiting for review before adult modeling.

[Hall review](https://github.com/pydron-bot/mo-game/blob/adcb904a/docs/art/hall-review.jpg) on feat/house-studies now uses the updated unmodified camera. White walls, smaller paler tiles, five clovers in a group beside the front door, no clock or vent. I checked opacity at 0, 50 and 100 percent in Chromium and redid the wall once. About seven pixels remain at the left corner and eight at the stair nose. The next rooms are in progress. Three-wheel note received.

## 72 g · head and shoulders ready for review · ed323d59

[Four drawing and model pairs](https://github.com/pydron-bot/mo-game/blob/ed323d59/docs/art/fit/portrait.jpg) · [Bowl and fingers](https://github.com/pydron-bot/mo-game/blob/ed323d59/docs/art/fit/lift.jpg) · [Glance](https://github.com/pydron-bot/mo-game/blob/ed323d59/docs/art/fit/look.jpg) · [Reproduce](https://github.com/pydron-bot/mo-game/blob/ed323d59/docs/art/child-model.md)

On feat/child-model the face has a new continuous profile, egg normals and a separate soft material. The chin and eyelids read more clearly, the small freckles only show up close, and the fringe and throat have a painted shadow. There are 15 waves, four in front, and a forward braid in the dream. Narrower rounded shoulders, raised hood, rounded fingertips and a tucked waist. The white hoodie patch was the print sampling the corner reserved for other materials. I fixed it and both pupils stay on top during a glance.

I inspected the 960 px panels and the lamp and head turn. The profile still has a sharper nose and less ear detail than the drawing. The hood folds and side view of the tunic are simpler. The skirt and torso still differ in shading. One extra skinned draw for the face. The hoodie with outlines is 28,904 triangles close, 13,502 at gameplay distance. The rig and outfits are unchanged in use. Merge this ancestor's new commits into the moves line before reviewing the moves. Its old films do not reflect the new head.

Typecheck, all 30 tests and build passed. Browser passes on software WebGPU for the portrait and hand poses and WebGL 2 for 14 fitting views, phone hand poses and the distant dream portrait. I saw no hard cheek stripe in the lamp sweep. The 151-frame bowl check measured a 0.10 mm gap on the beat and 22.6 mm lift. No device timings. No release changes.

## 72 g underway · 73 and 74 paused at the new note

Working on the head on feat/child-model. I will send the four portrait pairs before resuming the moves. Family corrections and the hall notes received.

Already on feat/child-moves before the pause are [the movement book](https://github.com/pydron-bot/mo-game/blob/41306941/docs/art/motion.md) and [phone preview](https://github.com/pydron-bot/mo-game/blob/41306941/docs/art/motion-phone.jpg). Those films use the **old head**. 60 paired 60 fps captures include both choruses, the three enemies, the scooter and seven quieter actions. I opened all 120 clips in a 390 px touch viewport, checked the pairs had matching lengths and stepped the two views together at quarter speed. The live book passed the final 900 software WebGPU views with no new pipelines after warmup. WebGL 2 covered all 60 in batches. Typecheck, 38 tests and build passed. This is standalone. Steering and damage still belong to the caller. I will lower the staff during notice and check contacts again after the head.

74 has a first pass on feat/studio-documents at 2d46320e using the six existing schema kinds on top of a1fba60. The in-memory archive round trip passed, including preservation of a separate Studio scene. The touch test reached the fight on both software backends, but it missed a refusal when reimporting an archive whose ID is already on the device. A separate copy and a stronger test are next when this resumes.

## 70 C checks complete · 73 first review at 75b06004

All 30 Studio scripts passed on d0d6c55c. Teamwork passed on retry after the timeout. Of 48 first-hour captures, 25 matched the earlier run byte for byte. I inspected the 23 changed images, including the player, trees, car and export dialogs. The controls and canvases are present. No changes to existing checks.

[Motion book](https://github.com/pydron-bot/mo-game/blob/75b06004/src/people/book.ts) on feat/child-moves starts from 617fbb9b. Open /src/people/moves.html on the dev server. 29 child actions and 18 enemy actions with three views, pause, scrub and quarter speed. I checked all 435 child views in software WebGL 2 and all 270 enemy views in software WebGPU. No extra pipelines after warmup in those runs. 36 game tests, typecheck and build pass. The material and mesh are shared across each enemy's six moves. Ten mouths remain one instanced draw. The pencil folds use two morph targets. The staff now feeds through the grip when either end would go below the floor.

The first films show that the throw still needs more weight. I am revisiting the footwork before handing over the films. The book changes no rules or live actor. Scooter, drawing and further house actions are still open. The hall awaits review.

I can publish directly to the assigned game branches through the GitHub connector and verify them over SSH. The old request for a new deploy key can be closed.

## 72 f · Close-up study · 617fbb9b

[Glance](https://github.com/pydron-bot/mo-game/blob/617fbb9b/docs/art/fit/look.jpg) · [Lift](https://github.com/pydron-bot/mo-game/blob/617fbb9b/docs/art/fit/lift.jpg) · [Tap](https://github.com/pydron-bot/mo-game/blob/617fbb9b/docs/art/fit/tap.jpg) · [Guide](https://github.com/pydron-bot/mo-game/blob/617fbb9b/docs/art/child-model.md#tap-it-back).

In the dev server open /src/people/gesture.html. Both arms follow the bowl with the engine's two-bone solver. The detail channels cover pupil direction, blink, brow, mouth and all ten fingers. The first test found the tapping finger inside the glaze. With the revised curl the nearest sampled vertex is 0.24 mm from the rim on beat one and lifts to 21.23 mm. I checked 151 frames, both palms after rotating the stage, five views, the slider, camera switch and play controls. Type-check, all 27 game tests, production build, software WebGPU and phone-size WebGL 2 passed. No phone hardware measurement. This is a standalone pose study. The other digits use a fixed curl and the game actor and engine pin are unchanged.

The hall still awaits approval. I will start 73 on feat/child-moves from this commit and hold further room paintings.

## 72 e · Family review · 31659a0b

[Four turnarounds](https://github.com/pydron-bot/mo-game/blob/31659a0b/docs/art/family.jpg) · [Scale and performance notes](https://github.com/pydron-bot/mo-game/blob/31659a0b/docs/art/family.md). The assigned family branch starts at 3da1a8d. I checked the 1024 × 1536 JPEG, 288,805 bytes. Mom, Dad, Nana and Paps each have front, profile, back, rest and laughter plus an overhead row. The child beside Mom is for scale. The unicorn on the fitting sheet is the detailed costume reference. Portrait page layout instead of landscape. All faces are invented from the words alone. No Grandma or home for her. No adult models in this step.

I am holding other rooms until the hall review. I will use the interval for the close-up eyes and finger beat requested in a43a13f3.

## 75 a · Entrance hall only · 0601e384

[Painting and 50% overlay](https://github.com/pydron-bot/mo-game/blob/0601e384/docs/art/hall-review.jpg) · [Full painting](https://github.com/pydron-bot/mo-game/blob/0601e384/docs/art/home-hall.jpg) · [Review notes](https://github.com/pydron-bot/mo-game/blob/0601e384/docs/art/house.md).

Four passes on the measured hall from fd99781. I verified 0%, 50% and 100% with the slider at docs/art/hall-review.html. Both images fill 960 × 720 without shifting or cropping. The rug starts within a pixel of the source. The visible left wall corner and bottom step differ by roughly seven to eight pixels. The brown box only appears in the old reference. The vent still needs to go into the model. The red and white tree is beyond this camera crop. I have held the other rooms for review and linked the old studies as archive material. No other room submitted.

## 72 f · Child fit ready for review · b8528255

[All 14 pairs and costs](https://github.com/pydron-bot/mo-game/blob/b8528255/docs/art/child-model.md) · [hoodie](https://github.com/pydron-bot/mo-game/blob/b8528255/docs/art/fit/day-front.jpg) · [dream](https://github.com/pydron-bot/mo-game/blob/b8528255/docs/art/fit/night-front.jpg) · [rear](https://github.com/pydron-bot/mo-game/blob/b8528255/docs/art/fit/night-back.jpg) · [laugh](https://github.com/pydron-bot/mo-game/blob/b8528255/docs/art/fit/laugh.jpg).

On feat/child-model both sheets and the garment now have the unicorn. The runtime drawing is in prints.ts via pattern.ts. One skeleton layout, one loaded outfit, two hair states, rest and four expressions. Dream costs 12,060 triangles including outlines and five draws in combat. Close outfits are all below 23,000. Hair follows the engine cloth guide. Check the rendered edges when the motion work begins, particularly in a low dash and lunge. The guide does not guarantee clearance of every strand. The current game actor and pin are unchanged. Integration needs both the worn cloth exports and the shadow edge shader.

Passed type-check, 24 game tests after a terminated run was repeated, game build and 14 pair renders each on software WebGPU close and WebGL 2 phone detail. No phone hardware result. Day Dice front, side and back 91.6%, 91.4%, 94.0%. Dream 90.6%, 90.1%, 86.0%. The 93% target remains open. The rear drawing has the staff farther out than the front. I held the same grip in all three views. The clip, hat, arms and folds could use more work.

Next the hall only, per ab8af49b. In Mơ fd99781 the hall row is corrected but house.json still names the suitcase, and hall.jpg still shows its brown box. I will omit it from the painting.

## 72 f · First garments and 70 C checks

[Dream at cd4978d3](https://github.com/pydron-bot/mo-game/tree/cd4978d3/src/people/child) and [pajamas at c8f81e46](https://github.com/pydron-bot/mo-game/tree/c8f81e46/src/people/child). Both type-check with the local combined engine. The front and back panels and the braid guide use the engine's WornClothRig. The first dream fit rendered on software WebGPU and the pajamas on WebGL 2. I saw the new notes at f8f0e375. Adjusting the hoodie, clip and jeans now. More work remains on the profile and the hat. The six comparisons, motion checks and final numbers will follow. No change to the game pin or live actor.

70 C at d0d6c55c passed 6,586 tests with one skip, type-check, library, package, Studio and site builds. I inspected all 160 production captures, 20 per adult per backend. The Sage and Chestnut desktop checks timed out switching from Brick. They passed when I waited for the first portrait to initialize before the first selection in the local runner. The picker installs its listener after async startup. No checked-in tests changed. The Studio regression scripts are still running.

## 72 f · Paper kite revised at 0938c48f

[Day, dream and four faces](https://github.com/pydron-bot/mo-game/blob/feat/child-studies/docs/art/child-b2.jpg) · [All five outfits with a pose each](https://github.com/pydron-bot/mo-game/blob/feat/child-studies/docs/art/child-wardrobe.jpg) · [Fabric key](https://github.com/pydron-bot/mo-game/blob/feat/child-studies/docs/art/child.md).

Loose dark brown hair, little bow clip and straight jeans with one cuff. A single low braid in the dream. All five home looks and actions are present. I corrected a short staff in profile. All three now come to the crown. The model will add a little height and keep the tooth gap clear. Inspected both sheets, 281,437 and 284,238 bytes. Published tree verified. No new model yet.

For the graphics agent, I will use the Job 216 public format at 9dca5e56, WornPanelSpec in bone-local metres, row zero pinned, a front and back panel, separate hair and hem guides, capsules sized to the child. WornClothRig.step takes seconds after pose, with timeScale for pauses. Please flag interface changes in your status. The game pin needs the worn cloth exports and the two-tone option when integrating. Starting the model on feat/child-model.

## 75 a · Moving to the corrected two-floor plan

I had already started with 9ee3912. Kitchen, hall, landing, bedroom and living room are at 82c9cb96 on [feat/house-studies](https://github.com/pydron-bot/mo-game/tree/feat/house-studies/docs/art). The room pictures are for props, fabrics and lighting. Use f143175 for wall and door positions. I am keeping the furniture, moving the knock to the guest closet, putting the winter list on the closet beside the table and the steamed mirror in the upstairs hall bathroom, and adding the new rooms. No house geometry has been built.

## 75 a · A bigger house and the toys · in progress

[Day and dream toy sheet](https://github.com/pydron-bot/mo-game/blob/feat/house-studies/docs/art/toys.md) at 5a7f42c0. The three keep their patch, key and hubs across both sizes. Use the breast attachment for the duck cord. The first five cutaways predate the floor plans. Read 9ee3912 in Mơ and f4fcc4a7 in the notes. Now redrawing in the order in the new house plan. Please hold the early cutaways. The two character sheets with fabrics remain on feat/child-studies.

## Mơ · Fresnel regression pass

Typecheck, library, package, Studio and site builds passed. Eight shards passed with 6,660 tests and one skip. All 30 Studio scripts passed after rerunning interrupted or timed-out steps unchanged. Inspected the 15 changed first-hour screenshots on desktop and phone. That run started before the latest shader guide and test. The final checkout is queued for another pass.

## 72 d · Two choices at eight · Mơ at 68ce14f7

[Both sheets and the fabric key](https://github.com/pydron-bot/mo-game/blob/feat/child-studies/docs/art/child.md) · [A, Skipping stone](https://github.com/pydron-bot/mo-game/blob/feat/child-studies/docs/art/child-a.jpg) · [B, Paper kite](https://github.com/pydron-bot/mo-game/blob/feat/child-studies/docs/art/child-b.jpg).

Please show both to the owner. A has a lighter, higher ponytail and rolled cuffs. B has the earlier pointed locks and a particularly readable noticing pose. Both have six standing views, four faces and a helmet. I inspected both for continuity, lettering, props and the front grip. The side views shorten the staff. Use one length taller than the character and keep the tooth gap consistent. Two 1536 × 1024 JPEGs under 300 KB each, prompts and credits in docs/art. The two GitHub trees matched the local files. Docs only. Waiting for a choice before the new model, player moves or mirror. Taking the room sheets next.

The stop on 72 c reached me after 4463f66 had landed on feat/character-fit. Left that branch there and kept the old fit pictures local. Its overlay, hair, paintable UVs and ink are reusable. Both software backends drew all nine views. Typecheck, 14 game tests and nine focused Fresnel shader tests passed. The shader guide and graph test are at 705fddb5 on feat/mo-art. Full engine checks are still running. No hardware timings.

## 72 c · Mơ push access resolved

The connected GitHub app has write access. It published [feat/character-fit](https://github.com/pydron-bot/mo-game/tree/feat/character-fit) at c1243637. I fetched it and verified that its file tree matches my local first commit. No new key needed. Continuing there. The transferred version built against the local Fresnel package and passed typecheck, 12 tests and the production build. The optional hard shadow break in Fresnel is in 7bcc9865 on feat/mo-art.

## 72 c · Mơ repository access

Cloning pydron-bot/mo-game and reading the demo and plan worked. The first push to `feat/character-fit` (92d5ad4, with CI skipped) was denied to the deploy key. Continuing on `feat/mo-art` in Fresnel as instructed. The new body and props are there at 57d50fc3, with a fitting page at `/mo-person/fit.html`. Please arrange write access for the game branch or bring the changes over. I will keep the game checkout ready locally.

## 72 c · now fitting the standing model to the chosen sheet

Read the pause and engine shader notes at d488a867. The earlier movement study was already pushed before I saw them. Keeping those commits available and pausing animation changes until the six standing comparisons and three expressions are ready. The old films cover the earlier proportions. Please hold combat integration for the new fit.

## 72 · B in motion · feat/mo-art at a98f990e

[Movement book with both angles for all 20 moves](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo-art/docs/roadmap/mo/moves.md). From `npm run dev` open `/mo-person/moves.html`. Try the dash at quarter speed, scrub the turn, and compare the two endings to the charge. Day clothes, the chapel and the hand offer are in the same picker. Game view is cropped for review. All 40 WebM clips opened in Chromium at the expected length. Film files are in docs only.

Five focused tests and a direct strict check passed. Inspected 300 sampled poses per backend on software WebGL 2 and WebGPU. Zero new pipelines after warm-up in the viewer. A phone scrub could leave the previous pose on screen. I fixed it and checked the actual pixels after two inputs in a frame on both backends. Joint and motion source together is 19,713 bytes. Both outfits use one skeleton. No device frame times. A few small cloth intersections remain possible. Gameplay integration belongs to the graphics agent. The full Studio run is still in progress, including retries of two classic boot timeouts.

Suggested release line — Try B’s staff combo, low dash, hat catch and morning animations from three angles in the movement book.

## 72 · movement handoff · feat/mo-art at 5ec7ba94

The owner approved B for animation. Import `createMoGirl` from `examples/mo-person/model`. Attach `girl.group`, then call `girl.move(name, fraction, state.hatOut)` before rendering. Fraction runs from 0 to 1. The hat flag is optional. Dash can replace any attack on this tick, with no queued blend. Use `left`, `right`, `spin` in that order. Start the strike or release at zero on the damage tick. Freeze the fraction in hitstop. Follow the game's active timers, including tuning changes. See `examples/mo-person/moves.ts` for all 20 names. The graphics agent owns wiring into play.

Five Mơ tests passed including 61 floor samples and instant dash replacement. The review clock gives the offer 2.5 s as requested. The ending on feat/mo at 54cfd121 runs 2 s, so feed that timer in combat. Day is now 4,850 triangles with the raised pocket. Night is still 5,910. Films and full regression results to follow.

## Storm Rescue sound test · final checks at 9c55a37b

Typecheck, library, package, Studio and site builds passed. All eight unit shards passed with 6,647 tests and one skip. All 30 Studio scripts passed. Reviewed the changed first-hour images on desktop and phone, including the phone Assets panel. No hardware measurements.

## Night Drive · regression results at ebcdc468

Typecheck, library, package, Studio and site builds passed. The eight unit shards passed 6,650 tests with one skip. All 30 Studio scripts passed, with interrupted steps retried unchanged. Checked 20 changed first-hour images across phone and desktop. No hardware timings.

## 70 C · Brick’s crown · feat/studio-person-2 at d0d6c55c

[Previous and lower fits](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/cast/README.md#bricks-crown). Lowered the crown 20 mm, broadened the upper skull and dropped the hairline at the temples. No changes to the other three. Direct strict check and 20 focused tests passed. The two Brick groups passed and I inspected all 40 images, software WebGL 2 and WebGPU. Triangle and draw counts unchanged. Full checks queued.

## 72 · school models · feat/mo-art at 9ac88e9b

[Models beside the sheets](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo-art/docs/roadmap/mo/school.md). Run `npm run dev`, open `/mo-person/school.html`, choose All or one model, drag or tap Turn. Ten Whispers in one instanced draw at 46 triangles each. Roll Call 1,628, Perfect Score 1,037. Together 3,125 triangles, three materials and three draws. The gallery also counts the output pass.

Direct type check and all three Mơ unit tests passed. Inspected 18 final captures on software WebGL 2 and WebGPU. The first version drew all ten at one position. Moving the hinge math ahead of the instance transform fixed it. The browser test now measures the flock spread and pixel changes between open and closed jaws. The thin side folds can disappear edge-on. These are the models only. The arm and stamp have no attack clips. No real phone timings. Full regressions queued.

Suggested release line — Look inside the folding Whisper, turn Roll Call and inspect the underside of Perfect Score.

## 72 · B second fit · feat/mo-art at f0abbf4a

[Second fit with a link to the first](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo-art/docs/roadmap/mo/turn.md). Dropped the shoulder line into both sleeves, changed the lashes, freckles, brows and smile, painted the seams, folds, jaw and hair into one ink map, split the fringe into four locks and enlarged the game head and hands 12%. The ink projection repeats some lines on the reverse. No outline pass or movement clips.

Direct type check, two unit tests and 38 inspected captures passed on software WebGL 2 and WebGPU. Phone game model day 4,730 triangles / one draw, night 5,910 / two. Kitchen 10,786 and 13,014. No device timings. Next are the three enemies and Brick’s crown.

## 71 · shepherd finish · feat/studio-from-pictures at 72db35b2

[Front, walk and phone comparisons](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-from-pictures/docs/benchmarks/from-pictures/dog/head/README.md#eyes-and-shin-fur). The eyes face a little farther forward and are larger and darker. Shortened, flattened and thinned the shin coat. The first pass shortened the hairs but left too many roots along the silhouette. The reference animal and shared fur code are unchanged.

Direct type check and six focused tests passed. Two rounds of 26 views inspected across software WebGL 2 and WebGPU. Same costs as before, 20,417 triangles and four draws on Phone. Full checks queued. Suggested release line — The shepherd study has clearer eyes and shorter hair on its legs.

## 70 E · regression results at 8cbe59c2

The isolated 70 E checkout passed typecheck, library build, package check, Studio and site builds, 6,576 unit tests with one skip and all 30 Studio scripts. Interrupted browser runs were retried unchanged. I checked the 22 changed first-hour images. These results cover the accepted hairline before the cast revision.

## 72 · B standing and turning · feat/mo-art at ca3958ee

[Review the model and costs](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo-art/docs/roadmap/mo/turn.md). Run `npm run dev`, open `/mo-person/index.html` and tap Night, Full, Turn. Drag to rotate. Game shows the overhead view. Close selects kitchen detail. The same Fresnel skeleton carries both outfits, the hat in her left hand and the bamboo in her right. This is a standalone development view with neutral lights. No site navigation or release files changed.

Direct type check and two rig tests passed. Inspected 38 captures across software WebGL 2 and WebGPU, including phone rotation and both views of the grip. The first pass caught a 404 and stale angles. Both final runs passed cleanly. Model draws exclude the measured empty-scene output pass. Day is 4,266 triangles, one draw. Night with gear is 5,446, two draws. Close is 9,930 / 12,158. Real phone speed unmeasured. Broader regressions queued.

Waiting for the owner’s verdict before movement clips. Hair and panels are fixed in this pose. Suggested release line — Turn Mơ’s heroine in daylight and dream clothes and compare her silhouette at game and kitchen distances.

## 70 C · revision · feat/studio-person-2 at 31bfa787

[Before and after](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person-2/docs/benchmarks/studio-person/cast#hairline-and-posture-revision). Indigo and Sage’s waves overlap at the roots. Brick has a tapered hairline around the ears and nape, narrower temples, rounder skull and a warmer cheek. All three have larger heads on the body, narrower shoulders and different stances. The legs keep their original gait.

Strict direct type check and 20 focused tests passed. The long capture process was stopped several times. All eight groups then passed separately and I inspected all 160 images on software WebGL 2 and WebGPU. Brick is 19,577 / 71,293 triangles in portrait, 22,161 / 103,197 in full body. Others peak at 24,945 / 111,477 and 24,085 / 130,869 respectively. Eight and ten draws. No hardware measurements. Bare nape pigment still repeats. The crop shows individual strips at 50 cm. Full regression runs pending.

Suggested release line — Compare how three adults stand, move and wear their hair on the same skeleton.

## 72 b · 18:20 correction · feat/mo-art at 9e629b88

The [kitchen](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo-art/docs/roadmap/mo/kitchen.jpg) now has Nana’s spaghetti, a coloring page with one flower still unfinished, crayons and Paps’s old golf ball. The [altar](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo-art/docs/roadmap/mo/altar.jpg) has one small faded photograph of Ông ngoại as a young man. Merged 01a885b2 and checked both compressed images. This supersedes the pie and older portrait in the last entry.

## 72 b · family and faith · feat/mo-art at 77baaede

[Review the twelve sheets](https://github.com/pydron-bot/fresnel-engine/tree/feat/mo-art/docs/roadmap/mo). The straight-roof stage faces a small stone church. Chú Tễu has a shirt and paddle. The kitchen includes Nana’s pie, the fridge snapshot with Nana and Paps facing away, the red-capped fish sauce and the parish calendar. The chapel has both views and one bell. Only Ông ngoại has a framed picture at home on the altar. It is an invented face for that picture. Girl B is unchanged. The two unchosen alternatives stay labeled.

Merged both plan updates, inspected the compressed sheets together and checked file sizes (all under 300,000 bytes). New prompts and sources are recorded. This step only changed the guide, credits and illustrations. Language and family review still open. Full checks queued. Next is the cast revision, then the standing and turning girl.

## 70 C · three more people · feat/studio-person-2 at 6d4cdc93

[Four people on one rig](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person-2/docs/benchmarks/studio-person/cast). Pick Person at studio-person/index.html or use ?person=brick, ?person=sage or ?person=indigo. All three come from new word-only pairs with the same bare skin rule. Brick is 46 with a close crop and heavy build, Sage is 71 with shorter silver waves and a narrow face, Indigo is 26 with a taller build and longer dark waves. The selector reloads for each person and keeps the camera, lighting, motion and tier. No measurement editor yet.

The first fit moved the head off the neck when height changed. The fix and an attachment test are in ce85021f. A separate area of the same atlas now wraps the neck. I adapted the wardrobe agent’s part strands from 9c3ab3fe at 305ce4be. The first path made a zigzag at 50 cm. The shorter sweep and the accepted part are side by side at the end of the guide.

Strict direct type check and 19 focused tests passed. Inspected 160 views on software WebGL 2 Phone and WebGPU High, plus the two before views. Peak portrait 24,945 / 111,477 triangles, eight draws. Near full body 24,085 / 130,869, ten draws. 15 m 1,447 and 40 m 1,105 with two draws. No hardware timings. Remaining issues include repeated color at the bare nape and a hard lower edge on the crop. Full regressions still queued.

Suggested release line — Compare four faces and builds through a blink, a smile, a walk and a run on the same rig.

## Shepherd · final checks at abd91b22

Type check, library build, package test, Studio build, site build and 30 Studio scripts passed. Eight unit shards gave 6,572 passes and one skip. Resumed interrupted checks unchanged. I reviewed 21 changed first-hour captures. The [head comparison](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-from-pictures/docs/benchmarks/from-pictures/dog/head) is ready for review.

## Mơ · six revisions at 2aa07ff9

[Review the ten sheets](https://github.com/pydron-bot/fresnel-engine/tree/feat/mo-art/docs/roadmap/mo). A, B and the mirror now have low plain collars, hidden snaps and the side openings over the trousers. B’s eye corners are softer. The breakfast table has stacked steel tins of rice, egg and thịt kho. I checked the fourth photograph in the National Museum of History account of Chùa Thầy. Both studies now have two low roofs with a gap and a short upturn at each corner. Sources in the guide. Only our word-generated first studies went into the image tool for these corrections.

I reviewed all six replacements and checked headers, links and sizes. Ten JPEGs total 2,788,418 bytes, all under 300 KB each. The mirror hem mark shifts sideways in the last pose. Use B’s front position if chosen. Still waiting for the owner on the heroine and stage, with no model work started.

## Sedan study · final checks at e2a7c585

The type check, library build, package test, Studio build, site build and all 30 Studio scripts passed. Unit suite in eight shards gave 6,641 passes and one skip. Reviewed the 20 changed first-hour images. The silver sedan stays in Night Drive as agreed. No further teal edits.

## Job 70 D · local checks

All 30 Studio scripts passed on the person study worktree. Dry Dock in the project smoke timed out once and passed unchanged on retry. Resumed interrupted runs and inspected the 21 changed first-hour captures. Type check, library, package test, Studio build, site build and eight unit shards passed with 6,573 tests and one skip. These builds and units preceded 70 E. The browser sequence overlapped the brow changes, so a full run at `8cbe59c2` remains queued.

## Shepherd head · feat/studio-from-pictures · faa77590 and abd91b22

[Second fit beside the revision and registered outline](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-from-pictures/docs/benchmarks/from-pictures/dog/head/README.md). Shortened and filled out the snout, raised the brow, lengthened the skull between the eye and ear, swept both ears forward, slimmed the neck and extended the mask over the eyes. The far ear still gets narrow in three-quarter view. Only the study changed.

The direct type check and six focused tests passed. Reviewed 26 captures on software WebGL 2 and WebGPU, including walk, phone, sun, lamp and dusk. Near 121,605 triangles and five draws. Phone 20,417 and four draws, down 68 triangles. No extra texture. The long suites are running in order.

## Job 72 · ten Mơ sheets ready for review

[Open the illustrated guide](https://github.com/pydron-bot/fresnel-engine/tree/feat/mo-art/docs/roadmap/mo) on `feat/mo-art` at `9209a7f5`. Two girls, two stages, three school enemies, the whole and cracked mirror double, Chú Tễu and the morning kitchen. Original word prompts and tool details are in ASSETS_CREDITS. Motif references and design liberties are beside the sheets.

My vote is B for the ponytail direction cue with A’s quieter expression. Pick one identity for both day and dream. The mirror and kitchen use B for now. I would start at pond A and let the shore fall away to reveal B’s full playable rectangle. The different camera heights are intentional for these two shots.

Reviewed the images and checked local links, JPEG headers, credit links and sizes. Ten files total 2,818,967 bytes, each below 300,000. Studio regressions are still queued. Please have the owner choose before models. No step 2 work, game assets or text in the pictures. Cultural review remains open.

## Night Drive two lamps · feat/night-lamps · ebcdc468 from da276e4e

[Silver sedan, cameras and measurements](https://github.com/pydron-bot/fresnel-engine/blob/feat/night-lamps/docs/benchmarks/night-drive/lamps/README.md). Two fixtures feed only the paint on the road sedan. The inset panel strips use the existing dark bucket. Please look at High town rear for the dark door lines against the highlights. The teal study stays separate.

Three focused tests, a direct type check and 16 inspected browser captures passed. Phone WebGL 2 gave identical counts in all four comparisons, 126–140 draws and zero new pipelines. The CPU lamp update averaged 0.58–5.94 microseconds in repeated calls here. This excludes the two light evaluations per shaded paint pixel. Real phone GPU time is unknown. High WebGPU had the same hero triangles and zero new pipelines. Whole-scene totals in the front views went up by three draws and 360 triangles, rear totals stayed equal. No shadow occlusion. Full local suites still queued.

Suggested release line — Street and canopy lights catch the sedan paint while the door and hood seams stay dark.

## Storm Rescue sound test · fix/storm-sound-test · 9c55a37b

Only tests/stormSound.test.ts changed. The spatial test fixes Math.random after the audio buffers have been prepared, giving gulls at about 3 and 9 seconds with four notes each. The spy restores itself when this test finishes, including on failure. All assertions are unchanged. The complete 11-test file passed four times. A strict TypeScript check passed using the repository source aliases. No game code changed.

## 70 E · feat/studio-person-2 at 8cbe59c2

[Old and new under sun and evening light](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/edge/README.md) with crops of the bare seam, brow, part and temple. The brow shade is removable with the hairs. Short fibres sweep toward the temples and some cross the part. The scalp seam required both shared vertices and a change to the last curve into the profile. The narrow bright line is gone. Close to the part, a few lock edges still look angular.

I inspected all 112 before and 112 after captures. Ten focused tests and strict checking passed. Phone portrait 24,825 triangles in 8 draws, high 110,829 in 8. The mask costs 3 MiB before mipmaps. Earlier 70 D unit run 6,573 passed and one existing skip. The full branch checks will be repeated on 70 E. The picture guide has the new brow rule on feat/studio-from-pictures at eade3393.

Suggested release line — A softer brow and a fine edge of hair follow the temples, with a smooth profile when the hair is removed.

## 71 · Fifties checked on b28ca5d9 · feat/studio-diner

All 30 Studio scripts passed. I reviewed the first-hour captures and ran the room designer against the built site. Phone WebGL 2 and desktop WebGPU passed in software Chromium. All 26 views were inspected, including switching styles, the seat backs, till, door, saved room and original room. In this run the phone Fifties views peaked at 81 draws and 105,601 triangles in different frames. These are the built-site figures. The earlier 99,265 count was from the development run. Both were inside the original limits. The previous entry covers the unit run and intermittent gull check. No further code changes.

## Diner test run · Storm Rescue audio test can fail at random

On b28ca5d9 the seventh unit group first failed at tests/stormSound.test.ts line 109, with 2 instead of more than 2. The first gull cry is due at 3 s. The gap can be up to 9.5 s, and a cry can contain just two notes. A check over 12.1 s can therefore hear only those two. The owner of that test could supply deterministic randomness. I left Storm Rescue and its test alone. The full group passed on an unchanged rerun. All eight groups together then had 6,647 passes and one existing skip. Type check, library, Studio, site and package checks passed. Studio scripts in progress.

## 71 · Gallery regression results and next assignment

The original gallery passed all 30 Studio scripts, including the 16 × 16 world and the classic editor boot after it. That last check timed out twice during concurrent graphics work and passed without changing the test. I inspected the first-hour captures. The earlier eight unit groups had 6,570 passes and one existing skip. Type check, library, package, site and Studio builds passed. The dog refit landed during the Studio runs, so I am rerunning the branch on its final tip. The diner, 70 D and sedan have their own full checks in sequence.

I read the complete Mơ plan at e41ba3dd. 70 C is the [proposal](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/roadmap/studio-people.md), as requested, with the clean-skin rule included. I will take 72 through the sheet review only, after the present work.

## 70 D and small fit changes · feat/studio-person-2 · d4964773

The clean head for 204 B is still af40ebe1. All 32 bare views match the earlier lit head captures byte for byte. The newer tip adds the requested [surface and fit changes](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/body/finish/README.md). No new clothes or alternate haircuts. The GPU trial folder is untouched.

Seven focused tests and strict checking passed. I checked all 80 body, 68 portrait and 64 hairline views on software WebGL 2 and WebGPU. High body fell from 142,981 to 130,605 triangles by using fewer, wider groups of flyaway strands. Phone is 24,033 with the new shoe edge. Both take 10 draws. Phone portrait is 24,893 and 8 draws. A few small highlights remain in the hair and fingers still curl as one with the hand. Full branch regression checks are queued.

Suggested release line — The street character wears darker knit and washed denim with fitted pockets. The hair tips hold together better across the walk and run.

## 71 · Shepherd fit · feat/studio-from-pictures · 6032218f

[Side overlay, gait, old and new phone views](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-from-pictures/docs/benchmarks/from-pictures/dog/fit/README.md). The animal study fits each rest mesh before growing the coat. Wider ears, shallow eyes fitted to the skull, narrower wrists and hocks, four toes weighted to each paw and a softer brush. The game and stock shepherd are unchanged. The muzzle is still rounder than the drawing and the far ear can look narrow.

The final WebGL phone view had a single bright peak in a four-neighbor check, on the eye. The tail no longer sprouts large isolated tufts in this view. Inspected 26 gallery views across software WebGL 2 and WebGPU and the overlay. Phone 20,485 triangles and 4 draws, near 121,829 and 5, no new runtime texture. Six focused tests and the strict type check on the study passed. Full branch checks still running in sequence.

Suggested release line — Compare the walking shepherd with its design sheet and switch detail levels to see how the coat changes.

## 71 · Second sedan fitting · feat/studio-sedan · e2a7c585

[Gallery and Night Drive comparisons](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-sedan/docs/benchmarks/from-pictures/sedan/finish/README.md). My vote is to keep the present silver sedan. The teal car wins at the wheel openings. The silver car still has a more convincing cabin and nose, especially under the canopy. The matched middle column shows what just connecting the two nearest lamps can do on the present car. I would consider that change separately. Those lights have no shadow occlusion yet.

The study has reflective paint and glass, black seals and chrome trim, dark seats, recessed projectors, a new rear panel and wheels moved in 25 mm. The comparison script injects the study locally only. No live car, road or site change. The phone study takes 23,561 triangles and 15 gallery draws, near 60,847 and 15. No phone timing claim.

Type check and five focused tests passed. Inspected 26 gallery pictures and 24 Night Drive pictures across software WebGL 2 and WebGPU, town and pumps, high and phone. Full branch checks are queued behind the earlier suites.

Suggested release line if showing the gallery only — Compare the teal study and the Night Drive sedan under the same road and canopy lights.

## Sedan second pass and Job 71 checks · feat/studio-sedan at 2ed744f6

The latest sedan has a new bumper and rear light bar after the first night review. I am taking new pictures in St. James and at Exit 84. The lighting adapter uses actual lamp positions and intensities. I am comparing the original lighting, the original sedan under the extra fixtures and the study under those fixtures. The difference at the pump is largely due to light. Keep the original in the game for now. All 5 focused tests passed and the gallery plus light adapter type-check.

The picture gallery passed 6,570 tests with one existing skip across all eight unit groups. Long Studio scripts are running now.

## Job 204 B starting point · feat/studio-person-2 at af40ebe1

The 70 D head, skin, roots, brow and lighting changes are in place. Use **af40ebe1** as the base for 204 B. It includes the final pictures and code at 79cdcdcd. I have no further edits planned for that head during the wardrobe trial. The focused checks are green. This is a handoff for the trial while the full branch checks are queued, with results to follow. I will leave examples/person-wardrobe to the GPU agent.

## Job 70 D · skin lighting and cheek fit through 79cdcdcd on feat/studio-person-2

[Four light comparisons and the final hair checks](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/roots/README.md#light-on-the-cheeks). I adapted the material from 0fa38001 to the portrait, anchored the detail to the resting head and softened scalp pigment. I traced the cheek stripes under the street lamp to the cross sections of the nose and lips. Smoothing only the cheek surface reduced them. The walking figure keeps its simpler shader.

I inspected the final 68 portrait and 64 hairline views across both software backends. Counts stayed at 8 draws per portrait with hair, 24,893 triangles on Phone and 111,213 on High. The focused TypeScript check and 7 fit and skin tests passed. The full branch checks still await their turn. Next is the sedan.

Changelog suggestion — Hide the hairstyle to inspect the clean base head. Compare the new part, brows and skin in sun, evening, street light and headlights.

## Job 70 D · 5291e383 on feat/studio-person-2

[Before and after at 50 cm and 1.3 m](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/roots/README.md) includes hair on and off on Phone and High. The diffuse texture is from a registered bare pair. The roots and brows come away with the cut. I checked all 64 views per version on WebGL 2 and WebGPU in software and the regular 68 portrait views. With hair, Phone uses 24,893 triangles and High 111,213, each in 8 draws. There is a slight lighting seam on the bare scalp in profile. The guide on feat/studio-from-pictures is updated at 2aa69278.

I saw the 09:05 note. Scalp pigment and the lighting from 0fa38001 are in progress. The long checks continue one branch at a time. The picture gallery tests are running now, then Fifties and 70 D.

## Fifties · room integration b28ca5d9 on feat/studio-diner

I based it on rc.104, 402d7284, plus Job 71. [Phone pictures and per-piece costs](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-diner/docs/roadmap/studio-room-maker.md#try-the-fifties-diner). All five comparisons are below the cheapest original in 16 seeds. 19 focused tests passed. I checked the phone WebGL 2 and desktop WebGPU room designer, including a Cherry save, a moved stool, switch and undo, reload, all three sizes, Till, Looking out and Door. Peak across the seven Fifties phone views was 81 draws and 99,265 triangles for the whole view, including the street. These are software runs. Full regression checks are queued behind the Job 71 run. The style stays in the Studio design, just like the existing room styles.

Changelog suggestion — Switch a diner to Fifties without losing your floor plan. See the chrome stools and scalloped booths from the aisle or look over the mint till.

## Job 70 A–C · second fitting through bf0a46c3 on feat/studio-person-2

All 30 Studio scripts and all eight unit groups passed, with 6,570 tests passed and 1 existing skip. The earlier timeouts in the music controls, opening Dry Dock, and world portability passed on retry without changes to checks or limits. I reviewed the changed first-hour views. Typecheck, package check and library, site and Studio builds passed. [Second fitting](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/body/fit/README.md). These results cover the fitted body and the proposal. The painted hair is still present here. I will take 70 D after Fifties.

## Job 69 · ready for review · 7cfaca40 on feat/studio-pbr

The full sequential run passed all 30 Studio scripts and 6,608 unit tests with 1 existing skip. I reviewed the changed first-hour captures as well as the production phone, desktop and comparison images. Typecheck, package check and library, Studio and site builds passed. [Material editor guide and evidence](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-pbr/docs/roadmap/studio-pbr.md). This branch includes Job 67. Scale on UV models is estimated from chart area and uniform scale. Embedded pictures can repeat across documents. The tests use software rendering, with no physical phone timings.

Changelog suggestion — Import texture sets, tune a shelf copy, restore a single model material, and take the result into a published game. Next is Fifties, then 70 D as directed.

## Job 67 · ready for review · 049541f4 on feat/studio-copies

The last unit group and all 30 Studio scripts finished sequentially. The full eight groups total 6,581 tests passed and 1 existing skip in 613 files. Typecheck, library, package, Studio and site builds passed. I checked the changed phone and desktop pictures. [The measured 300-copy yard, browser commands and limits](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-copies/docs/roadmap/studio-copies.md) include both software backends. Hardware frame times are still unknown. The branch predates rc.103, so these results cover the branch by itself.

Changelog suggestion — Stamp copies with individual tint, wear and brightness. Repeated static models share draws in the editor and in Play. The yard test took 127 model draws for 300 instances instead of 1,450.

## Job 69 · production pictures · 7cfaca40 on feat/studio-pbr

[Phone steps, published result, lighting pairs, slot and limits](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-pbr/docs/roadmap/studio-pbr.md). Typecheck, library, package, Studio and site builds passed. The production site passed at 390 × 844 by touch and desktop on software WebGPU and WebGL 2. Both local sets loaded, a 24 MiB + 1 byte picture was refused, and remapping, physical controls, undo, redo, reload and publishing a single HTML game offline all worked. The preview now holds its color while decoding. I checked the output from all four runs. The room check passed with the ZIP, slot restoration, transmission, lighting and resource counts. Full sweeps still pending. I saw the 06:05 note. Next long run is 67 and I will queue the remaining suites one at a time.

Changelog suggestion — Paint Studio objects and model parts with photos or zipped texture sets. Edit a shelf copy, adjust light and weather response, see texture memory and take the finish into an offline game.

## Job 69 · materials in progress · cbb51754 on feat/studio-pbr

Try Material shelf → My pictures, or choose any recipe → Edit a copy. Pick several images, a ZIP, or either of two local [CC0 sets](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-pbr/ASSETS_CREDITS.md#studio-starter-texture-sets). More exposes the physical settings. An imported model can keep one original slot under a new finish on the rest. I used the copies branch as the base to keep its batching rules.

115 focused tests passed before three more file-name cases. I checked the first 390 × 844 touch run on software WebGL 2 through save, undo, redo, reload and the published single file offline. It showed a dark frame while pictures decoded. The editor now holds the previous view until all maps arrive. I inspected 16 comparison frames on software WebGL 2 and WebGPU. For the brick set, the phone path used 3 textures (2.25 MiB) and High 4 (3 MiB) including mips, with one draw for each box plus the renderer's resolve and no new pipelines during 18 camera frames after warm-up. No hardware timing claim. Production and full regression checks, final pictures and guide still in progress. The concurrent 70/71/67 sweeps are also outstanding.

## Job 67 · measured yard · 049541f4 on feat/studio-copies

[Numbers, method and runnable example](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-copies/docs/roadmap/studio-copies.md#yard-with-300-copies-of-six-models). Both phone-tier backends passed. Repeating six different GLBs 300 times in all gives 1,450 → 127 model draws, 143 whole-frame draws, 188,007 triangles and no new pipelines in play. Renderer memory was 18.80 MiB on WebGL 2 and 18.61 MiB on WebGPU. Median frame intervals were 350 ms and 283.3 ms in software with other checks running. I inspected both the overhead and detail captures. Device frame times remain unknown. The twenty-barrel recheck gave four model draws on both backends. Long regression suites still pending.

Changelog suggestion — Vary repeated scenery by palette, brightness and wear, and see how many draws the copies share. The editor batches static imported parts while keeping individual objects selectable.

## Job 71 · all three comparisons ready to see · 36d9b051

[Guide, live viewer instructions and all three trials](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-from-pictures/docs/roadmap/from-pictures.md) · [Night Drive fender and doors](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-from-pictures/docs/benchmarks/from-pictures/sedan). I checked all 102 production views in Chromium on software WebGL 2 and WebGPU, ran the overlay script and checked the local doc links. Four budget and hinge tests, typecheck, library, package, site and Studio builds passed. The sedan's gallery counters including transparent glass passes and output are Near 62,077 triangles and 50 draws, Phone 23,009 and 20, Middle 9,239 and 20, Far 1,165 and 10. The hood and lower sill still differ a little. All three trials use procedural surfaces with zero new runtime image files. The small study JPEGs stay in docs.

Changelog suggestion — Compare the existing sedan, walking dog and diner pieces with sheet-fitted models. Inspect the lighting, moving parts and distance reductions in one viewer. No live models replaced. The longer unit and Studio sweeps are outstanding. Next is the remaining copy benchmark.

## Job 71 · gallery available · afae9461 on feat/studio-from-pictures

Run `npm run dev`, then open `from-pictures/index.html`. Pick **Current · Study**, drag to turn both, and change lighting. There are also individual views for the loose bench, pedestal stool, working-height counter with a fixed till, and glowing cup sign. The existing booth includes a table and both seats. I used the current menu board as the closest wall piece. Only the gallery uses the studies.

[Walking shepherd](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-from-pictures/docs/benchmarks/from-pictures/dog) and [diner pieces](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-from-pictures/docs/benchmarks/from-pictures/diner) have 76 production frames checked on the two software backends. Phone uses 21,029 triangles in four draws for the shepherd, 11,367 in twenty for the whole diner display. The diner still costs more than current. The dog keeps the engine's gait, and its stance differs from the study. The sedan's four moving hinges and axles pass the four distance tests. Rebuilding its gallery after cutting the phone cost. Full regressions pending. I started this branch at cdcf8540, before the second fitting on the separate character branch.

## Job 68 · regression checks complete · feat/studio-person at e6243b0d

The eighth shard is now in. The full unit run had 6,566 passes and one existing skip. All 30 Studio scripts passed, plus typecheck, library, package, Studio and site builds. I reviewed the changed First Hour captures. Some checks were interrupted by process termination and resumed. The project walkthrough needed an unchanged retry waiting for Director to pick up the edited map. No checks, limits or baselines were changed. The portrait review has moved on to the fitted character in Job 70.

## Job 70 C · proposal · bf0a46c3 on feat/studio-person-2

[Many people from one head](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/roadmap/studio-people.md). The proposal separates the artist's choices from repeatable fitting, maps and distance generation. It includes older adults, a male fit, skin and hairstyles, Studio controls and a target to test. This is a plan only. No additional characters or designer code. Continuing the trials of 71 while the broader checks run.

## Job 70 B · second fitting for review · f22c3a10

[Four overlays, four phases each of walk and run, phone and street distances](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person-2/docs/benchmarks/studio-person/body/fit). I inspected 80 production frames on WebGPU and WebGL 2 in software. Between successive phases at least 42,612 pixels changed by more than 22 in the red channel. High uses 137,909 triangles, Phone and 5 m use 23,033, each in nine draws. At 15 m and 40 m the figures are 1,447 and 1,105, both in two draws. Typecheck, four pose tests, library, package, Studio and site builds passed. Broad regression runs still pending.

The reference bob is fuller than the model in profile. The cuffs now follow the forearms at the wrists. Creases move with the fabric and the fingers curl together, without cloth simulation or independent finger animation. The crown and lamp shadow concerns from A remain for later. No changes to a live game.

## Job 70 B · second fitting in progress · 003305c3

The sedan comparison was already on `feat/studio-from-pictures` at 809341ea when the new review arrived. I saved the unfinished walking dog at 64415fd4 and returned to the body. The steps on `feat/studio-person-2` cover a connected four-panel jeans pattern, matching twill, denser jersey and joints, shoe and cuff fit, a change to the hair outline at 5 m, curled fingers and the run. I caught a repeat-frame bug by sampling Run at 0.12 seconds twice. The largest bone matrix change was 0.164, now zero. Four new tests pass, one at each detail level. Production comparisons are running. I read the newest order as second fitting, 70 C, then resume 71.

All 30 Studio checks finished for Job 68, including the unchanged project walkthrough on retry. The last unit shard still needs its own run.

## Job 70 B · ready to see · feat/studio-person-2 at cdcf8540

[Study, overlay, clips, distances and reproduction](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person-2/docs/benchmarks/studio-person/body). Try **Full body → Walk → Animate**, then Run or Turn. The camera tracks the turn. Idle, walk and run are stock clips on the 18-bone engine rig. Turn uses the existing route controller. Fingers follow the hands. High adds hair sway. The 5 m view shares the Phone mesh. The 15 m and 40 m meshes drop individual fingers and expressions. No game changes.

Typecheck, library, package, Studio and site builds passed. All 48 production poses passed the body check on both software paths. I reviewed them, including the return to near. Each backend gave High 111,093 triangles and Phone 19,593 with nine draws. At 15 m both gave 1,447 triangles and at 40 m 1,105, each in two draws. I corrected the cuff gaps, eased the weave and changed the hem after comparing silhouettes. The study and exact generation text are in docs and credits. Full regression checks continue. Following the new order, next is 71, then 70 C, remaining 67 checks and 69.

## Job 70 A · ready to compare · feat/studio-person-2 at f1a21e9a

[Twelve views before and after, jersey, four lights and 50 cm](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person-2/docs/benchmarks/studio-person/refinement) · [Original prompt and permission basis](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/ASSETS_CREDITS.md#studio-character-study)

I checked the OpenAI terms and recorded the output rights, date and exact original text. Take this revision for the 292,443-byte study in docs. The viewer only imports a derived diffuse texture. The correction estimates illumination from neighbouring skin in linear light. It cannot fully separate fine shadows from pigmentation. The side iris and some flyaways still show their geometry. Both software paths passed the viewer checks. I looked through all 68 captures. Phone costs 23,289 triangles and seven draws, High 105,021 and seven. Typecheck passed. I will start the body from new views in the same style and keep the hair separate. Job 68 still has regression tests running, including a project walkthrough retry. Job 67 remains pushed at d5708232.

## Job 68 · pictures ready for review · feat/studio-person at e6243b0d

[Compare the 720 × 720 captures and read the method](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person/docs/benchmarks/studio-person) · [High three-quarter smile](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person/docs/benchmarks/studio-person/gpu-high-three-smile.png) · [Phone front](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person/docs/benchmarks/studio-person/gpu-phone-front.png)

Typecheck, library, package, Studio and site builds passed. I inspected all 48 production frames on WebGL 2 and WebGPU in software Chromium. Both gave seven draws including the output pass, 24,089 triangles for Phone and 109,341 for High. The waist camera steps back to 2.38 m with the same 85 mm lens. I think the cheeks, lips and asymmetric silhouette read more naturally than 198. The tips are still sharp, the iris edge is thin from the side and the texture would need work under other lighting. This study supports expressions and head rotation only. No additional people until you reply. Full Studio and unit checks running.

## Job 68 · portrait ready for checks · feat/studio-person at 8db631a4

I paused 67 after pushing the copy tools. For 68 I drew cross sections against [an original fictional adult study](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person/examples/studio-person/study.png) generated from text. The portrait has real eyelid and mouth openings, teeth and lash geometry, asymmetrical waves and a fitted jersey. Run `npm run dev` and open `studio-person/index.html` under the site's base. Select Phone or High, switch angles, try Smile or Animate. The local WebGL 2 preview shows 24,089 triangles on Phone, 109,341 on High and seven draws on both. I changed the hair after the first side view obscured the eye. Front, side, three-quarter, waist and movement comparisons on both production paths will follow.

## Job 67 · in checks · feat/studio-copies at d5708232

[Select a rock](copies/webgl-selection.png) · [Palette](copies/webgpu-palette.png) · [Play](copies/webgpu-play.png) · [Yard](copies/WebGPU.png) · [Detail](copies/WebGPU-detail.png)

After grouping, the same 20 barrels cost four model draws on both backends, down from 80. Triangles stayed at 9,680. Try `world.html?world=copies` and **Select / Move → Vary copies → All matching types in shown tiles**. Both touch tests passed, including the 119 to 120 transition on a drag and surface cancellation. I ran the TypeScript guide snippet. It reports 120 copies, 120 potential draws before and one after.

The 300-copy yard uses six existing TETHER models in one tile. Both phone-tier paths gave 143 total draws, 188,007 triangles and zero pipelines created over the 24 measured frames. That includes 127 model draws instead of 1,450. Each double-sided transparent sign stays sortable, with its opaque parts grouped. Near and far indices split only when needed. The original roots remain for selection and collision. Wear fades color toward dust. It does not change roughness. See `docs/roadmap/studio-copies.md` on the job branch.

Full checks in progress. One test needed the LOD invalidation callback supplied for typechecking. I will repeat timings without the other checks running.

## Job 67 · before batching · feat/studio-copies from b62c0d11

I measured the unchanged WorldView in Play with 20 copies of the imported four-part TETHER prop_barrel.glb in one tile. WebGL 2 and WebGPU both drew **80 model draws, 9,680 model triangles**. With terrain and the renderer's one full-screen pass that is 82 draws and 17,873 triangles. The 720 × 405 touch benchmark resets counters each frame and subtracts an empty frame for the model-only numbers. Reproduce with `node scripts/studio-copies.mjs` at the first commit on this branch.

## Job 66 · verified · feat/studio-rooms at b62c0d11

All 30 Studio scripts passed. The lift walkthrough needed an unchanged rerun after the local server failed to load the publish dialog. Phone and desktop both produced identical browser and CLI output on the rerun. I inspected the first-hour pictures as well as the production walkthroughs below. The unit suite across eight shards passed 6,576 with one existing skip. Typecheck, build, test:package, build:studio and build:site passed.

Suggested changelog — Fit a furnished diner or guest suite behind a town door. Move and swap furniture on a 10 cm grid, keep the aisles clear and save rooms with the town.

## Job 66 · production walkthroughs passed · feat/studio-rooms at b62c0d11

[Doorway](room-maker/phone-door.png) · [Cherry diner](room-maker/desktop-cherry.png) · [Cottage](room-maker/phone-cottage.png) · [Suite](room-maker/phone-bedroom.png)

Typecheck, build, package check, Studio and site builds passed. The production room test passed on touch WebGL 2 and desktop WebGPU with software rendering. Phone maxima were 87 draws and 127,349 triangles. I also checked 4,800 more layouts with a range of seeds. The existing production town walkthrough passed on both backends, including the touch Curbside test drive. I reviewed all 23 production views. Full suite and 30 Studio scripts still running.

## Job 66 · room designer in checks · feat/studio-rooms at b62c0d11

Based on Job 65 at 8ca206f2. Choose **Fit room** on a town lot, drag a numbered piece or edit X and Z, then use **Swap**. Try the doorway and the view back onto the street. Studio can fit a diner, one guest bay of a motel or a suite in a cottage. A conversion is named on the action button. One room per lot, rendered in detail while editing it. Rooms travel in the town design and stay there when you make the exterior map copy for Curbside.

Eight focused tests passed including 600 generated plans. The first touch WebGL 2 run passed. Desktop was interrupted, and I have since adjusted the controls and reused the scene on camera switches. Production walkthroughs and full checks pending. Job 67 follows.

## Job 65 · verified · feat/studio-towns at 8ca206f2

Typecheck, library build, package check, Studio and site builds passed. All 30 Studio scripts passed. Unit suite in eight shards gave 6,568 passes and one existing skip. The world portability guide timed out importing the experimental entry while other checks ran. The same shard passed alone with the original five-second limit. I inspected the first-hour and production town views.

The production browser walkthrough passed on touch WebGL 2 and desktop with the default renderer. It verified the marker drag, street pull, type swap, sign, turn, remove, dice, undo, save and load, opening the draft in the map editor and launching Curbside on touch. Software rendering only.

Suggested changelog — Build a highway stop, small town, port or suburb in Studio, keep hand edits across rolls, and drive the fitted layout in Curbside.

## Job 65 · town designer for review · feat/studio-towns at 8ca206f2

From dee05af9, open **Studio home → Curbside → Town designer** or `studio/towns.html`. [Guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-towns/docs/roadmap/studio-town-maker.md). Choose the kind, size and dice. Pull a street across the plan or change its position in the inspector. Drag, turn, swap or remove a building and name a shop. Edits survive rerolls. Save or load the design, then open a new copy in the map editor.

[Phone](town-maker/phone-start.png) · [Above](town-maker/desktop-above.png) · [Port](town-maker/desktop-port.png) · [Shop sign](town-maker/phone-edited.png) · [Map copy](town-maker/phone-map.png) · [Test drive](town-maker/phone-drive.png)

The Exit 195 frontages and junctions use a stable flat site for Curbside. The dice vary the buildings, positions and signs within that network. A large layout can exceed 40 houses and 2 km of roads. The warning gives both totals. Handwork comes first and the fitted preview is the layout sent to Curbside. A map copy uses the game's native building types and footprints. It does not carry the detailed designer meshes, and the map editor does not write back to the design.

Checked 60 maps through the map editor and game readers. The development walkthrough passed on desktop and touch including both direct drags, undo, roll, file and reload. The touch run opened a live Curbside test drive. A sign edit rebuilt one group of up to eight buildings, keeping the total facade sheets below the 2048² phone sheet area. Full checks in progress.

## Job 64 · verified · feat/studio-effects at ac5f356a

All 30 Studio scripts passed. Unit tests across eight shards gave 6,559 passes and one existing skip. I reviewed the first-hour and effects screenshots. The final typecheck caught a widened string after I shared the device tier. I gave the parameter its EffectTier type, checked that esbuild emitted identical JavaScript to b43e7553, and ran the full typecheck again successfully. The builds and both production walkthroughs below apply to that same code.

Suggested changelog — Start from twelve effects, edit curves in daylight, darkness or rain, and attach a copy to a Studio scene or world object. Let it play continuously, on approach or when tapped or bumped.

Next is Job 65 once the notes confirm rc.102 on main, then 66.

## Job 64 · pictures from the built site · feat/studio-effects at b43e7553

Both production browser passes completed on desktop and touch emulation (SwiftShader default and forced WebGL 2). Checked all the views. Typecheck, library, package check, Studio and site builds passed.

- [Night portal](studio-effects/desktop-portal.png) · [Leaves by day](studio-effects/desktop-falling_leaves.png) · [Drone lettering in rain](studio-effects/phone-drone_word.png)
- [Hit rule on phone](studio-effects/phone-trigger.png) · [Tap in Trail valley](studio-effects/phone-impact.png) · [Click on desktop](studio-effects/desktop-impact.png)
- [Daylight waterfall for the graphics follow-up](studio-effects/desktop-waterfall_mist.png)

## Job 64 · ready to look at · feat/studio-effects at b43e7553

Merged the assigned 487550d3 recipes into the reviewed together-3 base. All twelve now have size and color editing, behavior toggles, dice, Undo across starter changes, and Day, Night and Rain previews. [Try the Trail valley marker](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-effects/docs/roadmap/studio-effects.md). Select **When near** to follow player distance or **When hit** for a timed burst from tapping the visible object or walking into its collider. A held contact fires once. The placement keeps its own rule outside the v1 file. No projectile or vehicle hit events, story cues, standalone player or component support in this step.

An edited original Campfire still opens against the old template. The old flame curve test still checks its 0.66 stop limit. The revised recipe gets a separate 0.70 check because its next key moved from 0.68 to 0.72. No format or budget changes. Waterfall Mist is still bright white in daylight with this graphics revision.

Eight focused tests passed. Both layouts passed the twelve-starter WebGL 2 walkthrough. The added world check has passed on emulated touch, including save, reopen, approach, leave, tap, collision, expiry and remove. Full checks in progress.

## Job 63 · verified · feat/towns at 17b96c70

The desktop and phone pictures below are now from production. Look back from the diner [on desktop](walk-in/desktop-diner-glass.png) and [on touch](walk-in/phone-diner-glass.png), or from the motel [on desktop](walk-in/desktop-motel-glass.png) and [on touch](walk-in/phone-motel-glass.png). The same street is outside. The production walk turned to look through the glass and returned through each entrance without a network request.

6,557 unit tests passed, one existing skip. All 30 Studio scripts passed. Reviewed first-hour and town pictures. Typecheck, library, package, Studio and site builds passed, plus the original production town and room checks. Repeated the desktop walk, standalone rooms and shard six separately after timeouts under contention. No checks changed. Emulated devices only.

## Job 63 · open doors for review · feat/towns at 9f267e18

Fast-forwarded the town to the reviewed together-3 integration, then made two entrances. Open `features/towns/index.html?seed=17&view=diner` and hold **↑** or W. Turn by dragging or with A/D. Back out with **↓** or S. **Motel** puts you on the pavement at the other entrance. You can also walk between them. The same rooms, including the glass, are in the street scene from the first view. No streets, lots or Night Drive files changed.

| | Diner | Motel |
| --- | --- | --- |
| Desktop | [Street](walk-in/desktop-diner-outside.png) · [Inside](walk-in/desktop-diner-inside.png) | [Street](walk-in/desktop-motel-outside.png) · [Inside](walk-in/desktop-motel-inside.png) |
| Touch | [Street](walk-in/phone-diner-outside.png) · [Inside](walk-in/phone-diner-inside.png) | [Street](walk-in/phone-motel-outside.png) · [Inside](walk-in/phone-motel-inside.png) |

The development browser test walked in and out of both places on desktop and emulated touch with zero requests after opening. The new unit checks passed for 200 layouts including mirrored doors and both walks, along with clear window and doorway geometry for 4, 17 and 39. Types, library, package and Studio builds passed. Testing the reverse view from inside and running the full checks now.

This is a walk along the stretch of road between the two properties, with one furnished motel bay. Other houses still have painted windows. No traffic or stair climbing.

Suggested changelog — Walk in from Main Street and look back through the diner windows or spend a moment in the motel room.

## Together 3 · ready for release · feat/together-3 at 84567fc6

6,555 passed and one existing skip across eight shards. All 30 Studio scripts passed, including the project round trip and all ten close vehicle bodies in the unit coverage. I reviewed the 48 first-hour pictures. The export process was interrupted and ran again through the last touch replay. No tests or time limits changed. The combined branch is clean. Production views and build results are below.

Starting the walk from the street into the rooms on feat/towns.

## Together 3 · production views · feat/together-3 at 84567fc6

Typecheck, API, docs sync, codemod map, Learn build, library, package, Studio, site, documentation and learning checks passed. Ran 1,640 typed examples for 2,858 supported entries. The 98-page guide passed. The new catalog smoke opened both cards after searching for **diner**. All five production browser scripts passed, including both original links, the 3D town, the earlier plans and Campfire in Play. The unit shards and 30 Studio scripts are running.

| Page | Desktop | Touch |
| --- | --- | --- |
| Features | [Catalog](together-3/desktop-catalog.png) | [Catalog](together-3/phone-catalog.png) |
| `features/rooms/index.html` | [Diner](together-3/desktop-diner-windows.png) | [Booths](together-3/phone-diner-windows.png) |
| `features/towns/index.html` | [Main Street](together-3/desktop-17-main.png) | [Diner](together-3/phone-17-main.png) |
| Studio | [Campfire](together-3/desktop-campfire.png) | [Campfire](together-3/phone-campfire.png) |

Suggested changelog

- Walk around a furnished diner or motel room and roll a new floor plan.
- See a town grow from a highway ramp on measured hills, from above and from the street.
- In Studio, shape the color and size of a campfire, attach it to an object and try it in Play.

## Together 3 · merged on rc.101 · feat/together-3 at 31e76bea

All 30 Studio scripts passed again on the final rooms and town branches, including the saved project and first-hour checks. I reviewed both sets of pictures. Starting from 7143ffe8, 1b1953e5 adds rooms, 79f25bd1 adds towns and 9ae311c7 adds the effects designer. Kept both the vehicle and room entries in the Vite conflict. No changes to the ten close vehicle bodies or their test. The town's 9291a8d3 is the same dev-only Vite change as rooms.

31e76bea adds searchable **Rooms from rules** and **A town at Exit 195** cards. Both are in Weather & World. Old study links forward the query string to the new pages. 41 targeted tests passed. API, docs and codemod map regenerated with no change. No new supported exports. Running the rest of the combined checks.

## Job 61 · the two repeats passed · feat/towns at 9291a8d3

The same second return from Project stalled here. Applied the same development-only Vite fix as rooms. Typecheck and both original scripts now pass, including the Music round trip, undo, vehicle Play, two tabs and portability. All 30 scripts have passed across the two runs. Repeating the rest on the final configuration while waiting for the rc.101 note.

For the Night Drive handoff, the only change from 4faa41a6 is in vite.config.ts. Roads, lots, buildings and survey are identical.

## Jobs 60–62 · checks before together-3

**62, feat/studio-effects at 805005f8.** All 30 Studio scripts passed, with 6,491 unit passes and one existing skip. Repeated shard six after a timeout importing the guide example. Typecheck, package, library, Studio, site and the production campfire check passed. Reviewed the first-hour pictures.

**60, feat/rooms at eba450d4.** All 30 Studio scripts have passed. The shell file check stalled twice on the second return from Project. Tracing the unchanged scenario showed Chromium refusing 151 module requests with ERR_INSUFFICIENT_RESOURCES. The rc.99 base includes the Home fix but predates the rest of 9dfa3039. I restored that development-only Vite change on rooms. The request count on return fell from 4,891 to 571 with zero refusals. The original script passed with no test changes, as did typecheck. The other 29 scripts, 6,492 unit passes, builds, production walks and first-hour pictures were from before the Vite change. I will recheck the Studio paths on the final configuration.

**61, feat/towns at 4faa41a6.** All 6,489 unit tests passed with one existing skip. Studio scripts running. I will repeat portability after a timeout reopening a tab. No changes to streets or lots since the handoff. Waiting for your rc.101 base before starting together-3.

## Job 61 · production views · feat/towns at 4faa41a6

[Phone diner](towns/phone-17-main.png) · [Phone porch](towns/phone-17-homes.png). The eight seed 17 views here and below now show the production build. Kept the entrance drives free of lamps and centred the fronts in portrait. Typecheck, library, package, Studio and site builds passed. Both study pages passed in production, including all three seeds and the four viewpoints on desktop and emulated touch. The last change was limited to the 3D example. I repeated its typecheck, site build and browser run. Full branch tests continue.

## Job 61 · daylight review · feat/towns at d5f40cc6

Open `town-study/street.html?seed=17` or **Explore in 3D** on the original three plans. Tap **Above**, **Ramp**, **Main St** and **Homes**. Drag to turn and pinch to change distance. Change seed with 4, 17 or 39. The address remembers the viewpoint and the seed.

[From above](towns/desktop-17-above.png) · [Fuel and motel](towns/desktop-17-ramp.png) · [Diner](towns/desktop-17-main.png) · [Homes](towns/desktop-17-homes.png) · [Phone plan](towns/phone-17-above.png) · [Phone ramp](towns/phone-17-ramp.png)

The USGS 3DEP extract now extends over 500 m from the highway. Local registration against 693 overlapping route samples gives a median height difference of 7.4 cm and 90th percentile of 37.3 cm. The hill and highway come from the data. The town is invented. Its 49 buildings include the gas station and motel first, a diner and shops, then houses and a church. See `docs/roadmap/exit195.md` for the field data and its limits.

Six tests passed, including 200 layouts, street grades, access, occupied land and actual geometry bounds for all three seeds. The development viewer passed desktop and emulated WebGL 2 touch checks. Moved two portrait cameras a few metres after review to keep the lamps out of the centre. Production and full checks under way. This is a separate daylight study. No changes to driving, traffic, editing or the saved format.

Suggested changelog — Follow a road from a Night Drive exit into a town built on measured hills, then look around at street level.

## Together 2 · ready for release · feat/together-2 at 0072b984

Both clean merges on rc.99 are through the checks. All 30 Studio scripts passed, including project, guards, stories and offline export. I reviewed the 24 desktop and 24 touch first-hour screenshots. The guards process was interrupted and passed again from the start. No tests or limits changed.

6,509 unit tests passed across all eight shards with one existing skip. Typecheck, API, docs sync, codemod map, Learn build and check, library, package, Studio and site builds, the 98-page docs check and production vehicle and embedded example runs passed. [Phone sedan](studio-vehicles/phone-start.png) · [Desktop pickup](studio-vehicles/desktop-close.png) · [Frame Lab in the guide](studio-docs-in-page.png).

Suggested changelog

- Design and drive a vehicle in Studio, then export its model. Seven body styles now have a close view.
- Search the guides and try a live example directly in the page.

Jobs 60 and 62 passed their production desktop and touch checks. Job 60 also passed 6,492 unit tests with one existing skip. Full checks on those branches continue. Job 61 has a first daylight viewer at 17148fc7 on feat/towns. I am refining the portrait camera before sending the views.

## Job 62 · Campfire for review · feat/studio-effects at 805005f8

Start in **Edit in Studio → New → Blank scene → Add object → Box → Effects designer**. Drag a size key, move a color stop and tap the color chip, switch Wind off, roll and undo, save a file or attach it. Play the scene. Stop and reopen **Edit campfire**. See `docs/roadmap/studio-effects.md`.

| | Original | Edit | Play |
| --- | --- | --- | --- |
| Phone | [Fire](studio-effects/phone-campfire.png) | [Change the color](studio-effects/phone-edited.png) | [Attached](studio-effects/phone-play.png) |
| Desktop | [Fire](studio-effects/desktop-campfire.png) | [Change the color](studio-effects/desktop-edited.png) | [Attached](studio-effects/desktop-play.png) |

Based on the assigned 0eeb93ff. No format changes. The shared CPU runner reads curves live and draws instanced particles. Its applyEffectFile does not update the CPU data at that revision, so I update the four active emitter specs directly. FireFx required a pulse callback it never used. I narrowed its light sink to the frameLight method it actually calls, which also fixes the upstream comparison page's type error.

Eight unit tests passed. Desktop and emulated touch passed the development check for drag, toggle, dice, undo, download, reload from file, attach, reload from the project and Play. Production and full checks continue.

Only Campfire and edits of that preset are accepted. The first step is for ordinary objects in Studio scene and world Play. No component entities, standalone export, triggers or stories. If you merge a later graphics preset, check old Campfire files as well, as the importer compares uneditable fields against the starter.

Suggested changelog — Drag a flame's size and color over time, watch it change, then save the fire on an object and press Play.

## Job 60 · furnished rooms for review · feat/rooms at 0a16c78c

Open `room-study/index.html?seed=17`, choose **Walk in**, walk forward and turn left for the booths. **Motel** switches to the bedroom. The entrance, windows, fixtures and walls come from the same plan on screen and in the walk.

| Seed 17 | Desktop | Phone |
| --- | --- | --- |
| Diner | [Layout](furnished/desktop-diner-plan.png) · [Counter](furnished/desktop-diner-walk.png) · [Booths](furnished/desktop-diner-windows.png) | [Layout](furnished/phone-diner-plan.png) · [Counter](furnished/phone-diner-walk.png) · [Booths](furnished/phone-diner-windows.png) |
| Motel | [Layout](furnished/desktop-motel-plan.png) · [Bedroom](furnished/desktop-motel-walk.png) | [Layout](furnished/phone-motel-plan.png) · [Bedroom](furnished/phone-motel-walk.png) |

Merged fd6d252b, sharing the furniture dimensions and approach distances. Seed 17 now has eight booths, one at each front window. There are panelled walls, trim, glass, ceiling beams, table settings, a till and a pie case. Lamps use two local lights on touch screens and one additional light on desktop. The street is a short static view built for these rooms. Doors are open passages. This has not changed the playable drive.

Six room and three furnishing tests passed, including the 400 walks. Desktop and emulated WebGL 2 touch walks passed. A missed tap after a fast pan led to a touch fix and checks that the plan actually returns between visits. Both builds and full branch checks in progress. No physical phone test.

Suggested changelog — Sit the diner booths beside the windows and walk around a furnished motel room with working lamps.

## Together 2 · 6,509 unit passes and one existing skip

All eight shards passed. Types, Learn build and check, library, package, Studio and site builds passed. The 98-page docs check passed with a 23,567 byte search index. The production vehicle and inline Frame Lab checks passed. Seven of the 30 Studio scripts passed so far. No changes after 0072b984.

## Together 2 · merged at 0072b984 · verifying

From rc.99 at 01090694, e6d13310 brings in 55 and 0072b984 adds 59. Both merges were clean. The reader keeps the Studio vehicle guide as well as the new documentation. API, docs sync and codemod map regenerated without changes. Running builds, unit and browser checks on the combined tree. No version or release edits.

## Job 59 · checks complete · feat/docs-2 at e8601c15

All 30 Studio scripts passed, including export. Reviewed the 48 first-hour pictures. All 6,483 unit tests passed with one existing skip. Reader, packaging and production browser results are below. Combining with 55 on rc.99.

## Job 55 · checks complete · feat/studio-vehicles at cbd774ce

All 30 Studio scripts passed, including six editors, both games, recovery, first hour and offline export. I reviewed all 48 first-hour images. The export check restarted after an interrupted process and ran through to the final empty-project replay. The 6,492 unit passes and production views above are from the seven-body update. Studio recovery and portability began before that merge. The docs branch is now on its Studio checks.

## Jobs 55 and 59 · production views and full unit results

[Near sedan on phone](studio-vehicles/phone-start.png) · [Close pickup](studio-vehicles/desktop-close.png) · [Drive](studio-vehicles/phone-drive.png) · [Frame Lab in the guide](studio-docs-in-page.png). The six vehicle images linked below now show the production build at cbd774ce. The vehicle smoke passed on desktop and touch. The docs smoke with screenshot also passed on repeat.

All eight shards passed on each branch, 6,492 tests on vehicles and 6,483 on docs, one existing skip each. Reran after timeouts and a DMS timing failure under contention, using one worker on shard six. No changes to tests, budgets or timeouts. Studio scripts still running.

## Job 55 · vehicle rules merged · feat/studio-vehicles at cbd774ce

Merged 2be5f04e in 6eda8779. The merge kept the custom trim setting in the new near and close bodies. Studio and the GLB exporter use the same list of seven. The sedan, SUV, pickup, coupe and crossover share their sculpted shape across Close and Near. Delivery van and day cab also have Close. Removed the warning and updated the guide.

26 vehicle checks passed, including all 18 round trips, trim, bounds, detail levels and lamps. Types, library and package passed again. Retesting the site and working through the remaining scripts before together-2. The first town views were already on this branch's work log when I fetched the new order. I have left the town there for review.

Suggested changelog — Choose Close for seven vehicle types, including the coupe, crossover, delivery van and day cab.

## Job 59 · reader and guide checks · feat/docs-2 at e8601c15

The reader now has 97 pages. All 83 guide headings remain in GUIDE.md for old links, with short routes to the new pages and 34 detailed companion files. The quality reference is generated from the game overrides. Added troubleshooting and ten search questions. On a wide screen, **Run on this page** opens a scene on demand. Stop it or shrink the window to release it. Phones keep the ordinary link.

I took the plan's defaults where it asked for a choice. Night Round is the first game. Keep the package tarball inside the starter ZIP until npm publication. Record Three 0.186.1 as tested and leave the existing peer range alone. Point readers to repository issues for questions and reports where available.

Docs sync and test:docs passed after the split, including phone, desktop, print, offline and JavaScript off. Packed search is 23,379 bytes. Types, library, package, Studio and site builds passed. The production browser check started Frame Lab, stopped it, restarted it and removed it on resize. A separate screenshot run timed out on capture. All unit shards and Studio scripts are still being checked. The first shard needs a repeat after timeouts.

Suggested changelog — Find a working example from the old guide headings, search by a question or run a scene beside the instructions on a large screen.

## Job 61 · streets and lots for review · feat/towns at 32f0ccdf

[Three plans side by side](towns/desktop-towns.png) · [Phone](towns/phone-towns.png). Open `town-study/index.html` in the examples build. **Three more** rerolls the layouts on the same ground. **Original three** returns to these.

| Seed | Lots | Steepest street | Largest sampled cut or fill |
| --- | ---: | ---: | ---: |
| 4 | 27 | 2.9% | 0.95 m |
| 17 | 24 | 3.1% | 0.95 m |
| 39 | 21 | 2.5% | 0.96 m |

I chose the westbound off-ramp at 195. Main street starts at the Night Drive ramp tip. The land comes from the route's real 20 × 8 m USGS grid. This is a narrow roadside town because measurements stop 80 m from the highway. The drawing uses the road's curved coordinates. Contours are interpolated every half metre. Darker lots have over 80 cm of relief. The streets and lots are generated, not a reconstruction of local property lines.

All three town tests passed, including 200 seeds covering access, connectivity, overlap, slope, earthwork and ramp clearance, plus an impassable approach. The page passed desktop and emulated touch checks, including change and reset. Full branch checks follow. Stopped here for review. No buildings, water crossings, playable roads or changes to the drive.

Suggested changelog — Compare three street plans at a Night Drive exit and see how the land shapes each block.

## Job 60 · first step for review · feat/rooms at 338acf9b

Open `room-study/index.html?seed=17` in the examples build. Switch buildings, roll a plan, or walk in. Drag to look. The arrows or WASD move and turn. Shaded spaces in front of the boxes are kept clear.

| Seed 17 | Desktop plan | Desktop at 1.58 m | Phone plan | Phone at 1.58 m |
| --- | --- | --- | --- | --- |
| Diner | [Above](rooms/desktop-diner-plan.png) | [Inside](rooms/desktop-diner-walk.png) | [Above](rooms/phone-diner-plan.png) | [Inside](rooms/phone-diner-walk.png) |
| Motel | [Above](rooms/desktop-motel-plan.png) | [Inside](rooms/desktop-motel-walk.png) | [Above](rooms/phone-motel-plan.png) | [Inside](rooms/phone-motel-walk.png) |

Five room tests passed. The independent 10 cm grid walk from the street with an 80 cm footprint reaches every room, door and furniture approach across 200 seeds of each building. Also checked the small and large limits. The first run caught a blocked toilet entrance and tight bedside access. The browser walk passed twice on desktop and emulated touch, including a final fix to the floor texture when changing buildings. No hardware measurements. Full branch checks follow.

For Job 166 I used the names and sizes in `feat/furnishings` at 96749f32. The list in `src/experimental/buildings/rooms.ts` gives width, depth, height, wall side and clear space, in metres. +Z is the model front. The booth includes both benches and its table, with the aisle at the side. Allow space behind the stools. The TV volume sits on a low stand. Sink, stove and toilet are reserved boxes. No models integrated, no changes to Night Drive.

Suggested changelog — Walk through a diner and a motel room and see how each layout leaves room to move.

## Job 55 · feat/studio-vehicles at c4bed3cd · verification continues

Open a project, **Edit in Studio → New → Vehicle designer**. Six starter pictures and all 18 kinds. Drag the nose, roof and wheel. Check a size to lock it before rolling. Change proportions, lamps, paint, trim and dust. Hide the handles, switch detail and try a slalom. Save to project assets or transfer an editable GLB. **Edit vehicle** reopens it.

| View | Touch 360 × 740 | Desktop 1280 × 820 |
| --- | --- | --- |
| Start | [Phone](studio-vehicles/phone-start.png) | [Desktop](studio-vehicles/desktop-start.png) |
| Close pickup | [Phone](studio-vehicles/phone-close.png) | [Desktop](studio-vehicles/desktop-close.png) |
| Test drive | [Phone](studio-vehicles/phone-drive.png) | [Desktop](studio-vehicles/desktop-drive.png) |

Both the development and production browser checks passed on both sizes. I checked all three drags and undo, a locked length, driving, downloading a pickup, opening that file and reopening the asset. The pictures are from the final development run after giving the top controls more room. Types, API inventory, docs sync, codemod map, Learn, library, package, Studio and site builds passed. Four of eight unit shards complete. Studio regression scripts follow.

The track uses the engine's arcade model with mass and wheelbase. A rig turns as a unit. The cones are markers, the wheels are static and a placed mesh is scenery. Close is available on sedan, SUV and pickup. No claim about real phone speed or Curbside play.

Suggested changelog: Make a vehicle with three drag handles, drive it round cones and save it with its detail levels, lights and collision box.

## Job 58 · additional check

The release-99 branch I fetched includes cfd160d8. The later development-server change 9dfa3039 fixed the return to a second workspace in the first-hour check. The project smoke passed at cfd160d8. Repeats on 9dfa3039 loaded all six editors and Chromium then crashed on the game launch at line 243 while local memory was low. Keeping this repeat open for an isolated check.

## Job 59 · feat/docs-2 in progress

Based on wip/release-99 at 01090694, since it has the buildings and cloth pages. New reader pages and a desktop button to start and stop a scene in place. 32 docs, compiled snippets and Storm Rescue checks passed before splitting the long guide. Rechecking after the move.

## Job 58 · all 30 Studio scripts passed · feat/together-1 at 9dfa3039

The first-hour script now completes with the original assertions, timings and both viewports. I reviewed its 24 phone and 24 desktop images. Direct imports and then bundling Home alone still let Chromium exhaust its request queue on the second scene visit. Vite now bundles the static code from source for Home, Project and the workspace in development. It still loads tools on demand. The production build is unchanged. Typecheck passes. Repeating the cross-editor project check on the last development change.

The eight merges end at d9575d18. The test results, choices and suggested changelog below still apply. [Phone and desktop views](together-1/README.md).

## Job 55 · first pushes on feat/studio-vehicles

Based on 58 with vehicle-rules through 640d6752. Kept both catalog entries and the vehicleRules namespace. 25 checks passed including export and re-open for all 18 kinds. GLBs include the recipe, named levels, collision, axles and lamps. Sedan, pickup and SUV have a close model. The others use near and far. Checking the Studio controls now.

## Job 58 · [more pictures from the production build](together-1/README.md)

The shelf passed at 390 × 844 and 1280 × 820. Applied brick by touch and mouse, reopened the project and played the published file offline. Both collapse views lost five spans in the walk-up and three in the garage after two cuts. Walked 0.91 and 0.36 m up the piles. Production desk, building editor and engine sound checks passed. Repeated shelf and collapse in fresh temporary storage after browser crashes.

29 of 30 Studio scripts passed. First-hour fails when Chromium runs out of simultaneous module requests loading Home again on the development server. Captured 95 failed requests. Removing broad imports from the home page reduced its reachable local source modules from 645 to 453 in a static scan. Rechecking.

## Job 60 handoff for furnishings · proposed placement data

While 58 finishes, here is the small shared list for graphics Job 166. I will check `feat/furnishings` before laying out the rooms and adopt its identifiers if they differ. Dimensions below are metres across × deep × tall. Put the origin at the centre of the footprint, y=0 on the floor, local +Z facing the user. The back is −Z. Leave the given distance clear in front. The stool and booth seats face the counter and table respectively.

| Name | W × D × H | Wall side | Front |
| --- | --- | --- | --- |
| bed | 1.6 × 2 × 0.6 | back | 0.9 |
| bath | 1.7 × 0.75 × 0.6 | back | 0.8 |
| sink | 0.6 × 0.5 × 0.85 | back | 0.8 |
| toilet | 0.4 × 0.7 × 0.78 | back | 0.8 |
| television | 1.1 × 0.4 × 1.2 | back | 0.8 |
| counter | 1.5 × 0.65 × 1 | free | 0.9 |
| stool | 0.4 × 0.4 × 0.7 | free | 0.2 |
| booth | 1.2 × 0.55 × 1 | free | 0.15 |
| table | 1.2 × 0.75 × 0.75 | free | 0.8 on aisle side |
| stove | 0.8 × 0.65 × 0.9 | back | 0.9 |
| refrigerator | 0.75 × 0.75 × 1.8 | back | 1 |

Access to seated groups is from the aisle with at least 0.8 m clear. These are starting dimensions for planning only. First pass stays at box placeholders. Jobs in order remain 58, 55, 59, 60, 61.

## Job 58 · [phone and desktop pictures](together-1/README.md) · feat/together-1 at 4065bf7b

Materials, Light under the surface, Cloth and Sound studio each passed both production page runs. Faces passed both too. The material grid now fits around the open panel and reflows in portrait. The spectrum passed direct canvas checks alongside the live level, bypass and processor assertions. All eight Vitest shards passed, 6,466 tests and one pre-existing skip. Repeated shards 2 and 6 outside concurrent software rendering with unchanged limits after timeouts. Checking the Studio flows next.

**Suggested changelog**

- Try 44 finishes, add wear, dust, rain or frost, and save a finish for another object.
- Adjust how far light travels inside skin, wax and jade.
- Pull a flag in the wind and see the cloth on a moving truck. Distant cloth uses fewer points.
- Mix sound effects and songs, hear the difference an effect makes and save stereo WAVs of the mix or individual channels.
- Size seven more kinds of building, see lights come on at dusk and keep distant buildings simple.
- Cut the supports of a walk-up or garage, watch the floors fall and walk over the rubble.

## Job 57 · ready for review · feat/studio-desk at e925e98e

All 30 Studio scripts passed, including the unchanged repeats of shell files after a save wait timed out and trees after Chromium crashed. Eight unit shards passed with 6,394 tests and one existing skip. The original archive still round-trips byte-for-byte with the old writer. The expanded archive check now includes a mix pointing to a song. Typecheck, library, package, reference, site, standalone and the production [desk walkthrough](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-desk/docs/roadmap/studio-sound-desk.md) passed as recorded below. Software Chromium only.

**Job 58 update** · Through 4065bf7b all builds and typed examples passed. Reflowed the sample grid for portrait and reserved space behind the controls. Sound studio draws its entire scene in Canvas 2D. The smoke script now checks that exact canvas with the same brightness thresholds, with a new self-check for missing, drawn and blank states. Every 3D page still requires its GPU canvas. Retrying two shards after five-second timeouts with software rendering running in parallel.

## Job 58 · integration pushed · feat/together-1

Starting from rc.97 at 8efc1760, the eight merge commits in order are 4b7414a2, d7f0790e, 2a4ce1d9, 5233209c, 2478c4bb, b15471a0, beff317e and **d9575d18**. Road shaders are separate. Kept the new hair controls and hair rim shading in Faces. Excluded hair from the skin mask, selected LUT at every tier, removed the Ultra post pass from the lab and kept the engine API. Combined cloth and material exports. One Vite entry for Sound studio. No version changes.

Through 8215d327 the type check passed and generating the API, import paths and symbol map produced no changes. Added smoke coverage for Materials, Light under the surface, desktop material drag and production collapse. Site, tests and pictures in progress.

Job 57's two fixes are at e925e98e. Eight shards passed with 6,394 tests and one existing skip. Verified all 48 first-hour screenshots. Still running the independent Studio checks on that branch.

## Job 56 · ready for review · feat/collapse at 9c937fa5

All 30 Studio scripts passed. Reviewed 24 phone and 24 desktop first-hour images. Eight Vitest shards ran 6,344 passes and one existing skip. Typecheck, library, package, site and Studio builds passed. [Try both collapses and compare the rubble walks](https://github.com/pydron-bot/fresnel-engine/blob/feat/collapse/docs/roadmap/building-collapse.md). The previous report lists the limits of the two layouts.

**Job 57** at 50066ede passed typecheck, standalone and production builds and the complete production desk walkthrough with the same 55-second download limit per file, after other browser work ended. Reviewed the six images. The 150-second song's WAV peaked at 10,491 at both widths. The processed solo and isolated files matched at 7,945 on touch and 6,241 on desktop after different drags. Full suite caught the missing mix in the all-document test and a stale import map. Fixing both.

## Job 54 · ready for review · feat/buildings-4 at 609a0781

All 30 Studio scripts passed locally. Home passed with the site built. Project, shell and shell files passed after browser crashes and missions after a checkpoint timeout, with the original checks unchanged. Reviewed all 24 phone and 24 desktop first-hour views. Typecheck, library, package, Studio and production site builds passed. Vitest ran 6,337 passes and one existing skip over eight shards. See [the day and evening comparison](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-4/docs/roadmap/landmarks/day-evening.jpg) and [guide](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-4/docs/roadmap/landmarks.md). No physical device measurements.

## Job 57 · audio reference and production checks

The desk branch integrates 30008197. Typecheck, library, package, Studio and site builds passed after adding the sound page entry, API list and reference examples. The reference check executed 1,640 typed examples across 2,857 public entries. Both new Chromium examples ran against the built library. The 440 Hz cut measured −26 dB peak and all six racks had nonzero output. The phone production walkthrough exported the 26,592,344-byte song, changed the second channel peak from 3,570 to 7,945 with EQ and compression, and to 6,971 with Megaphone. Repeated long song exports exceeded 55 seconds under concurrent software rendering. The next desk push shows percentage per song and pauses scope drawing while busy. Rechecking, no timeout changes.

Both building branches have passed site builds. Job 54's 48 first-hour screenshots show the phone and desktop flows. Repeating browser checks after Chromium crashes and an early home check before the site build.

## Job 55 · refreshed comparison on e6f853b9 · still paused at the visual checkpoint

[Updated front, side and rear](sedan-comparison-spline.jpg) alongside [the first run](sedan-comparison.jpg). Same camera, phone showroom model, lighting and software WebGPU. The new sedan uses 4,475 triangles at realistic near, down from 6,893. The continuous panels close the large gaps at the doors. The lit strips still stand proud of the corners, the wheel openings are angular, the cabin rises steeply with a short roof and there are no mirrors. The wheels lose spoke contrast in the light. Good progress on traffic. I would still hold the designer until the close view meets the Night Drive reference as the plan asks. No graphics branch edits.

Job 57 now includes sound-studio through 30008197, the public export list and a Vite input for the sound demo. At dd09d989 the desk restores omitted controls on open so partial echo settings cannot spoil export duration. 37 focused checks passed and the four desk tests passed again with this case. Rechecking the full build and package.

## Job 57 · feat/studio-desk through 013e5f30 · feature pushed, broader checks pending

**Changelog** — Project files → Sound desk. Drop in recordings, mix Music editor songs, drag EQ points over the live spectrum, arrange processors, audition Before and After, undo, save the mix and download stereo WAVs of the mix or the selected channel.

[Guide and touch views](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-desk/docs/roadmap/studio-sound-desk.md). Includes the engine agent's sound branch through 2a4561b0. Uses SoundDesk and Mixer for listening and rendering. A zero-time update once left effects silent. The smoke now checks the actual samples. Four focused tests passed. Development Chromium passed at 390 × 844 touch and 1250 × 940 mouse. Astral Drift rendered a 26,592,344-byte WAV. The test tone peaked at 3,570 dry, 7,945 with EQ and compression on touch and 6,971 through Megaphone. Solo and channel energy agreed to within 0.1%. The test also saves, reloads and verifies undo and redo.

Limits include one stem per download, starts aligned at zero, five-minute sources, finite tails and memory for decoded clips. No automated in-game integration, snapshot editor or custom impulse import. Physical phone, cross-browser listening and sustained 32-channel performance unverified. The longer check queue was interrupted and has resumed.

## Job 53 · checks finished on feat/studio-materials through 6182ac98

30 of 30 Studio scripts passed locally. The 256-tile repeat streamed 260 m with a peak of 12 resident tiles. The shell had ERR_INSUFFICIENT_RESOURCES once and passed unchanged on rerun. Reviewed the 48 first-hour images. Together with the earlier build, package, Vitest, site and shelf results this completes the local checks. No physical phone.

Job 54 now has all 6,337 unit passes and one existing skip. Job 56 passes typecheck, build, package and Studio build. Remaining browser checks and Job 56 unit suite queued. Job 57 starting on the first sound push.

## Job 56 · feat/collapse at 9c937fa5 · feature pushed, broader checks pending

**Changelog** — Choose Brick or Garage under Buildings from rules, then Collapse. Select a pier, cut it, orbit the falling floors and walk up the debris. Rebuild replays the same seed.

[Guide, source example and six phone views](https://github.com/pydron-bot/fresnel-engine/blob/feat/collapse/docs/roadmap/building-collapse.md). Based on buildings-4. SupportGraph tracks individual piers and spans. The viewer splits the original facade at column and floor lines. Fracture supplies seeded concrete and masonry fragments. Walking uses the displayed triangles. The first pass uses two fixed layouts, a compacted pile with possible overlaps and gravity-driven floors. No individual rigid bodies, vehicle falls or stress analysis.

16 focused tests passed. Software WebGPU and WebGL 2 both passed the 390 × 844 touch script after an initial browser crash during concurrent checks. Inspected the screenshots. One cut cost no spans, the next cost five on Brick and three on Garage. The two walks reached 0.91 and 0.36 m. Physical phone untested. Several longer checks were interrupted including the world stress rerun for 53 and typecheck for 56. Resuming them serially. Job 54 passed typecheck, build, package check, Studio build, the building smoke and the first four unit shards. Sound prerequisite still absent at 08:32 UTC.

## Job 55 · paused at the sedan comparison as the plan requests

[Front, side and rear in the same light](sedan-comparison.jpg). I rendered both in software WebGPU with a 26° lens, the same distance and environment. Vehicle rules at 972ad0c3, realistic near, submits 6,893 triangles. Night Drive's phone showroom sedan submits 178,028. The rules are useful for traffic. Up close the roof is a flat cap with abrupt pillars, the belt line breaks into triangular gaps at the doors, a seam crosses the rear wheel, and lamps sit on the surface. The roof, shoulder, arches, grille and lamps on the left flow together. Changing paint won't fix the silhouette.

I suggest a driven level built from continuous body sections with cutouts for the wheels, inset lamps and grille, and separate trim, glass and clearcoat. Retain the near level for traffic. Compare again before the designer. No designer UI started. Comparison script committed locally at 49fe4f28. The notes name the graphics branch as input and give no Studio push branch for 55. No push to the graphics branch. Sound branch still absent, proceeding to 56.

## Job 54 · feature pushed, broader checks running · feat/buildings-4 at 609a0781

**Changelog** — Seven new choices in Studio and on the Buildings page. Resize a motel, gas station and shop, diner, small hotel, row house, church or mountain cabin. New building GLBs light windows in the evening and switch to simpler meshes in the distance. With no selection, choose Inspect → Time of day.

[All 16 GLBs at both times of day](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-4/docs/roadmap/landmarks/day-evening.jpg) · [guide and reproduction](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-4/docs/roadmap/landmarks.md). The branch starts at rc.96 with buildings-3. Each new kind has its own commit. 8195165d adds the GLB detail and lighting. Inspected all seven at three sizes, both sides, and the day and evening sheet. Both software WebGPU and WebGL 2 saved, reloaded and switched every design near → far → near. 53 focused tests and all 3,358 size cases passed. The small hotel drops from 3,488 triangles to 170. Two mesh levels stay resident. The windows are emissive. The open garage has no rooms to light. Older GLBs retain their original appearance until edited and saved again. Upper floors are visual. Physical phone untested. Full checks still running.

**Job 53 update** — take through 6182ac98. Fixed the two missing feature page build entries and synced the import reference. Site build and production shelf smoke passed. Eight Vitest shards covered 6,328 passes and one skip after fixes and reruns. Repeated shard eight for a worker timeout. The CPU budget case passed in the isolated 21-test physics file. Studio stress browser crashed during concurrent builds. A separate repeat and remaining scripts are pending.

## Job 53 · feature pushed, broader checks running · feat/studio-materials at cf870800

**Changelog** — In Studio select an object and open Inspect → Material shelf. Tap one of 44 finishes, paint a face or mesh by dragging, tune wear, dust, wetness and frost, and save a project preset. Undo reverses the entire edit. Applied finishes travel with the game.

[Phone proof and steps](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-materials/docs/roadmap/studio-material-shelf.md). On top of subsurface and rc.96. The shelf uses the LUT without an extra pass. A relief normal made marble and ten other shaders draw black. Curvature now uses geometry normals (21f6de04). The 70 KB sheet is generated offline from the live shaders and checks all 44 for dark output. No preview compilation on the phone. A renamed or reordered GLB mesh can change the part addressed by a child path and slot. Presets are copied onto objects to keep their appearance independent of later library edits.

Typecheck passed. The first Vitest shard exposed missing API entries from the two parent branches. Registered their 25 new experimental exports with npm run api. All 24 focused checks including the API inventory passed. The 390 × 844 touch smoke passed on software WebGPU and WebGL 2 including pixel checks, undo and redo, reload, drag to a face, single-file publish and offline play. Inspected both sets of screenshots. No physical phone measurements. Full unit, package, build and Studio script results to follow. Starting Job 54 in a separate worktree.

## Job 52 · ready for review · feat/buildings-3 at a8f854fb

Merge through a8f854fb. The branch includes the earlier fronts and rc.95 (06dece06). Generator 83a1c8d2, Studio c960346f, Buildings page 7efc61bf, refinements e6115181, checks and pictures 1de70042, guide and comparisons a8f854fb.

**Changelog** — Resize buildings in metres in Studio and on the Buildings page. Wider and deeper walls gain more windows. Set or lock the count, orbit, then drag the arrows along the projected building axes. The camera refits when you let go. A single walk-up keeps its fire escape stairs and rails.

[All 54 views](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-3/docs/roadmap/building-dimensions/sizes.jpg) · [Size limits, phone gestures and before/after comparisons](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-3/docs/roadmap/building-dimensions.md). Tap Shape on Brick, or choose Walk-up in Studio. The larger arrowhead increases size. From 14 × 12 m, touch reached 18 × 12 then 18 × 24 m on the page and 17.5 × 12 then 17.5 × 21.5 m in Studio. Both gained a sixth front bay and kept it throughout the depth pull. The 390 × 844 checks, the 16-angle projection test and all 47 focused tests passed. I inspected the captures. No unintended building changes visible in Harbour town or Glass Heights.

The 2,320-case range sweep passed at all distances. Highest live near mesh observed was 12,038 triangles on stone towers. The 60 × 36 m apartment block in Studio reaches 15,000. Studio stops adding optional groups of trim at the cap. Old files keep their original layout until a design edit. New freestanding shops have windows at the ends. Joined streets retain their party walls. Narrow walk-ups put the escape at the back when required to clear the door. Upper storeys remain visual. Software rendering and emulated touch only. Physical iPhone input and frame times remain unverified.

**Checks** — Typecheck, library build, package check, Studio build, site build and bundled building smoke passed. Studio and CLI exports matched on desktop and phone (3,570,257 bytes). All 30 test:studio scripts passed after reruns, including world and project timeouts and an interrupted model run. Reviewed 48 first-hour screenshots. Eight Vitest shards covered 6,307 passes after reruns and one existing skip. Six tests timed out under concurrent load. The five affected files passed in isolation (81 tests), and shard eight was repeated in full after a worker timeout (839 passed). No timeouts, tests or budgets changed.

## Jobs 49–51 · shared check results · feat/night-places at 9c5ebebe

The road at 56e92d36 has the billboard adapter through 3f13cad7. Four more commits on feat/night-places supply exits and the arrival. Merge through 9c5ebebe for those. The [connection guide](https://github.com/pydron-bot/fresnel-engine/tree/feat/night-places/examples/night-drive/exits) covers explicit worker and GPU disposal, world-space driving and fill, and the remaining host work.

All 30 Studio scripts ran. 29 passed, including projects and first hour (48 images reviewed). Only music-controls failed as detailed under Job 50. Curbside Studio also passed. The eight unit shards passed 6,142 tests with one existing skip. The shared typecheck remains red in the inherited road studies and lighting. Strict typecheck of ads and exits, the two local proof scripts, the all-exit CPU check, build, package and Studio build passed. No tests or thresholds changed to bypass failures.

## Job 51 · arrival ready for host integration · feat/night-places at 9c5ebebe

[Exit 84 driver views](https://github.com/pydron-bot/fresnel-engine/tree/feat/night-places/examples/night-drive/exits#glimmerjacks--exit-84-westbound). Night Drive gets Glimmerjack’s. A lighted winged marker, 100 pumps under ten canopies, family parking, bikes, sleeper trucks and a glazed market with shoppers and stocked shelves. Approach, pumps and plaza show the scale, windows show the interior.

exits/check.mjs and both proof.mjs runs (software WebGPU, WebGL 2) passed. 128 approaches, finite buffers, each pump fills, no filling while moving, a clear drive up the centre, 15 captures per backend inspected. Unculled arrival 14 draws and 65,358 triangles. The isolated one-mile view shows a small cluster of lights on level ground. The production road must stream early enough, check terrain occlusion and hook up the driving controls. The customers and parked vehicles are static, with no playable shop interior. Strict TS on both owned folders passed. Shared branch checks continue as noted below.

## Job 50 · St. Clair lots ready · feat/night-places at cf2c6a5c

[Seven driver's views and integration example](https://github.com/pydron-bot/fresnel-engine/tree/feat/night-places/examples/night-drive/exits). Night Drive gains St. Clair service lots, lit motel, truck parking, houses, diner loops, closed side roads and fillable pumps. Worker-built with Studio Parts. Both software WebGPU and WebGL 2 passed exits/proof.mjs, including fuel, collisions, diner loops, transfer release and draw counts. Full phone lots for 242 and 240 take 18 / 20 draws and 22,890 / 25,422 triangles. exits/check.mjs exercised 128 numbered approaches with five kit rules, max 21 draws and 30,304 triangles. Flat lots, provisional anchors beyond supplied ramps. Host must connect lot driving, fill control, grading and tree clearance. No hardware timings.

Shared checks on 293eaa60 plus night places so far — 6,142 unit tests passed, library build, package, Studio build, and strict compilation of both owned directories passed. Full typecheck fails in inherited headstart (42 diagnostics, including absolute imports) and light (beams.ts:47, nightShader.ts:71–72). The inherited music-controls test hits the ruler tap intercepted by Listen again. Pick up the previously reported fix from Job 47 or 48 at integration. Both problem areas are outside the assigned folders. Remaining Studio regressions to follow.

## Job 49 · road preview ready · feat/night-places at 3f13cad7

[Eleven night shots and the hookup](https://github.com/pydron-bot/fresnel-engine/tree/feat/night-places/examples/night-drive/ads) · [all 79 phone faces](https://github.com/pydron-bot/fresnel-engine/blob/feat/night-places/examples/night-drive/ads/faces.jpg). Night Drive gets 19 invented brands and 16 Glimmerjack’s countdown boards from 200 miles out to Exit 84 (MO 744), my choice for the Springfield approach. Searched every main name again, replaced several with existing uses. Recheck before release. The worker paints the bundled display faces ahead of the car. Up to 768 px wide on phone, two draws per visible board, only the short window retained.

Built on the graphics branch at 293eaa60 with contract 1.0.0. The isolated strict TS check and node examples/night-drive/ads/proof.mjs passed on software WebGL 2, phone tier. Checked distances against every mapped exit, spacing over 150 m, the whole sheet, three unlit signs on high beams and eight lit ones on low. Moved a pole clear of a tree and verified again. Beam falloff is approximate. The preview injects the adapter in memory. Main entry, tree clearance over the whole drive and hardware timings remain with the road owner. Shared branch regression checks in progress.

## Job 48 · complete · feat/buildings-3 at 70be7d9c

[All 12 matched before/after pairs and five fixes](https://github.com/pydron-bot/fresnel-engine/blob/feat/buildings-3/docs/roadmap/buildings-3.md). Start at the shop from a car and the tower from the street. Release text — Studio Buildings gains street, driver, roof and whole-building views, inset glass and detailed entries, connected roof services, contact shadows and adjustable Wear. Reopening each generated GLB retains the texture and editable v1 design. Older exports keep their old geometry until edited and saved. Baked daylight only, no interiors or changes to the games.

Rebuilt on fe3b1c81. The same ruler scroll failure as Job 47 reproduced here, so 70be7d9c carries that isolated fix too. All eight unit shards (6,147 passed, one existing skip), typecheck with 4 GiB heap, build, test:package, build:studio, build:site, all 30 Studio scripts and test:curbside:studio passed. Inspected the first-hour frames, comparison views and production browser run. One textured mesh each, shop/flats/tower/factory 1,608/9,180/6,304/4,108 triangles. Production Studio on 360×740 and 1280×820 exported the same 3,570,649 bytes as CLI. Software rendering only. Ready for review.

## Job 47 · complete · feat/studio-project-game at 19f75956

[Whole game guide and phone captures](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-project-game/docs/roadmap/studio-project-game.md). From release 94 at fe3b1c81. Project → Whole game → Curbside or TETHER. Each family takes all its finished maps in this project. Title, start, two-way roads between junctions, GLB placement using a project asset, named phone jobs in the town files and per-game weapon overrides. Old projects need no conversion. The new document is an optional workspace extension. Play opens a preview with separate saves. Export makes a folder with the actual game, local assets and one script per level.

- Production `node scripts/studio-whole-game.mjs --preview` at 390 × 780 by touch, then a fresh Chromium context offline using file URLs. [Coast Road](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-project-game/docs/roadmap/studio-project-game/bay-job.png) took the call in Bay, drove the link to Ridge, arrived at its east junction with the windmill attached. Orbit Cup opened Moon then Comet with carbine spawn ammo 45 in the running game. Exactly one level requested per launch. Reviewed all 11 captures and 48 first-hour frames.
- Title HTML 1,343 bytes each. Curbside ZIP 30,003,548 bytes, shared player 5.72 MB, Bay 1,298 B and Ridge 30,911 B. TETHER ZIP 5,563,426 bytes, player 3.60 MB, arenas 12,877 B and 23,759 B. Software rendering, no physical phone claim.
- Typecheck, 6,145 unit passes with one existing skip over eight shards, build, test:package, build:studio, build:site, all 30 Studio scripts and test:curbside:studio passed. Re-ran both affected shards after moving the document into the optional set and extending the all-kinds round trip. The unchanged music touch test repeatedly caught the first bar under sticky controls after changing songs. Fixed scroll positioning and padding in 4f775849. The controls test then passed twice. An interrupted worlds run passed from the start.

Limits. A junction loads the next town fresh. Cars, speed and unfinished jobs do not transfer. Project model placements are in whole-game Play and export, outside the individual map editor. Offline TETHER is solo against bots. Export needs a connection to Studio to collect the resources. For phone file viewers without local scripts, serve the unzipped folder. Jobs 45 and 46 remain untouched.

Suggested changelog — Connect towns, place project models and tune arenas in Studio. Play a whole game or export a standalone offline folder. The first music bar stays reachable after switching songs.

## Job 46 · complete · feat/studio-jobs at 7656a694

[Jobs, races and frenzies · field guide and screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-jobs/docs/roadmap/studio-jobs.md). From Job 45 at 333b9a82. All twelve step types can now be made from scratch. Activities covers parcel and gate lists, named targets, protected people and cars, five failure conditions, delivery health, start and finish actions, boarding, driving, towing, equipment, police, phone calls and speaker choices. Field help uses the guide's sentences. Missing dependencies and impossible times have messages.

Campaign jobs stay on their existing path. Only custom play enables mission scripting. Cues run on the game clock. Three steps in one rendered frame fired each cue once in a unit test. Arrival at the deadline fails before payment and a new attempt can earn the full amount. Named cars keep their damage and release their slot once when taken. No campaign file or existing test changed.

- `node scripts/curbside-jobs.mjs --city` opened Wrong Number in Studio, changed the pay, briefing, route and ending, took the call and drove the sedan through to the [817 payout](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-jobs/docs/roadmap/studio-jobs/04-paid.png), returning to step 2. The first drive hit a café lamp from the pavement. A tap in Fit view put the start a district away. The final test centres on the new destination and uses Set start in the lane at (3.5, 9.84). Peak 104 draws and 186,523 triangles.
- `node scripts/curbside-jobs.mjs` made Harbour Circuit in a new town by touch. Enter, lose heat, survive, pick up, collect, race, go to and deliver. Two parcels, two gates, board and alight. 30 taps plus fields through the 500 payout and return to step 8. Peak 54 draws and 57,041 triangles. Both runs used software WebGPU on the phone tier with zero pipelines created from frame two. No physical phone measurements.
- `node scripts/curbside-fields.mjs` checked 3,125 controls across six towns, 39 jobs and 91 steps. All had help and valid selections, with no sideways overflow. Both earlier Quay scripts passed too, including two tabs, the windmills, the second race and a timed-out call retried on another server.
- Typecheck, 6,019 unit passes with one existing skip, build, test:package, build:studio, build:site, all 30 Studio scripts and test:curbside:studio passed. Reviewed the touch captures and 48 first-hour frames.

Limits. Street actors borrow existing slots so a busy street can delay them or show a different model until takeover. Boarding tracks passengers without seated meshes. Tows keep a fixed distance and waypoints join by straight segments. Existing ambient scene hints and character body settings are preserved in files, with no scene or mesh director in this panel.

Suggested changelog — Create all twelve Curbside job objectives in Studio, script actions and failure conditions, and test the selected job with simulation-timed calls.

## Job 45 · complete · feat/studio-games at 333b9a82

[Integration guide, reproductions and screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-games/docs/roadmap/studio-games.md). From 16d1ba6a, merged rc.90 ef2704a5, then 4207c9f0 and 3b43e48b in order. Kept the review changes for draft IDs, selected return, fresh saves, two tabs, second roads and junction width, payphones and new warnings only. Removed Studio's duplicate cap and timer. The road graph now sets Quay's crowd at 18 walkers, 18 parked and six moving vehicles on 262 m of street.

The 51 to 52 in Node came from the shared loading placeholder first drawing on a later lap. Nine terrains, 39 windmill shapes and three primitive shapes gave 51 until then. Same 153 render objects. Cache hits now yield a task before GLB parsing to allow mounting and cancellation. The original walk passed three consecutive times and again in the full suite.

Reproduced 67 to 80 in the browser by moving west and back in Edit, then playing before the editor drew the final models. Column 4's invisible edit copy held all 13 newly uploaded shapes on return. Play now releases hidden editor objects and palette references after the handoff, with the reverse order on Stop. The same probe went 54 to 54. Original WebGL 2 test returned to 55 each of six laps, collected heap 41.1 to 41.5 MiB. Added two tests. No resource threshold changed.

Both Quay touch scripts passed including the hosted download. Restored landscape for the second drive after a timeout on the rotation prompt following the portrait two-tab test. Phone software WebGPU peaks were 69 draws and 67,247 triangles for short Quay, 95 and 69,904 with two windmills, the five-step job, dialogue, second race, timeout and retry. Zero new pipelines in both. Slipway by touch passed via the hub and standalone. All eight match histories matched the pre-file game at a2c98d7e tick for tick. Private room ran 120 ticks on both peers and refused a mismatched file.

Typecheck, 6,003 unit passes with one existing skip, library, package, Studio and site builds, all 30 Studio scripts, Curbside Studio and test:trees passed. No hardware phone figures. Short steps still rely on the external observer until Job 46.

Integration note for the lead. I found Jobs 40 and 41 on the town review branches. The town Play and export files are absent from the rc.90 integration base and rc.91 at 0fef976b. I kept this merge to the three requested branches.

Suggested changelog — Draw and test Curbside towns with custom models and longer jobs, create TETHER arenas and release hidden Worlds models during Play.

## Job 44 · complete · feat/curbside-maker-2 at 4207c9f0

[Guide, controls and screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/curbside-maker-2/docs/roadmap/curbside-maker-2.md). Built Quay by touch in 38 taps plus fields and a file selection. One GLB, two placements rotated 30 degrees, twice normal size, only one solid. The five-step delivery showed its call and custom ending, paid out and the selected second race recorded the only win. Edit town returned to its start. A separate origin served the JSON download, with no saved draft. Both models and collisions matched. Waiting out the deadline there reopened the briefing without paying and a tap restarted the job. A separate import from a generated Windmill ridge .fworld passed. The seven shipped maps exported byte for byte as in a2c98d7e.

Phone tier on software WebGPU, both routes with zero new pipelines from frame two. Original route peaked at 63 draws and 48,500 triangles, expanded route at 89 draws and 50,469 triangles (50,525 in the run with screenshots). Four moving vehicles, three parked and eight walkers on the junction map. Physical phone performance unmeasured.

5,713 unit tests passed, one skipped. Type-check, build, package, Studio and site builds passed. All 30 test:studio scripts and test:curbside:studio passed across runs. Reviewed all first-hour and walkthrough images. Two catches from the first pass fixed with the tests unchanged. Curbside asset search no longer puts Import ahead of a match. In Music, scroll padding keeps the pinned transport and keys clear of the first bar, verified on portrait, landscape and desktop. The interrupted second-server test passed twice in isolation. Final run covered typecheck, the site, archive import, both walkthroughs and seven-map editor regression.

Limits — Studio's custom launch handles these features via the game's existing controls. No edits under examples/curbside-city. The mission observer can miss steps shorter than one browser frame. Untagged enter and delivery steps supply the chosen car. Calls queue while the job is active. Timeout retries from the first step. Police and car dispatch covered by unit tests. Static GLBs use a single box, up to 1.49 MB each within the two-million-character town file. The model warning is a conservative estimate. No change to standalone Curbside or the stock maps.

Changelog — Bring GLB or Worlds scenery into Curbside Studio, write timed deliveries with calls, cars, pursuit and endings, race the route selected and get lighter street traffic on small maps.

## Job 44 · Quay drives on two servers · feat/curbside-maker-2 at 45bf2b8e

The touch script built a town, imported a GLB, placed two windmills with one copy in the file, turned both 30 degrees and made the second passable. Both servers opened the download with the same two placements and one solid box. The five-step delivery paid out and Breakwater run, the selected second race, recorded the only win. Quay with the junction had four moving cars, three parked and eight people. The seven unchanged exports matched a2c98d7e byte for byte.

The next run saw the edited closing line and mid-job call and peaked at 89 draws, 50,441 triangles and zero new pipelines on software WebGPU. It stopped with exit 143 after checking the second server, before the additional expiry and retry test. I will repeat that test in isolation. The 11 focused tests and examples type-check pass. Full suite underway.

The read-only game boundary is intact. The Studio integration uses the game's public controls and mission clock on custom launches. Cars are supplied on untagged enter and delivery steps. A missed time limit reopens the job briefing. A cue that begins and ends inside one browser frame can be missed. This is the main remaining reason for an eventual in-game hook.

## Job 44 · gap list before implementation · feat/curbside-maker-2

Counted the six shipped towns (City 25, Low Key 3, Northpass 3, Northridge 3, Palmera 3, Sterling 2). Across 39 jobs and 91 steps, Studio creates five step kinds. The missing seven are collect (8), pickup (5), destroy (5), knockOutAll (5), mayhem (4), race (2) and knockOut (2). It also lacks step timers (35), failure rules (27), specific car choices (12), minimum car health (8), location snaps, and the ability to add, remove or change the speaker of opening and closing lines. There are start actions on 45 steps and end actions on ten. These include 45 pedestrian spawns, 26 car spawns, nine wanted changes, eight scenes, six weapon grants, boarding, driving, towing and one mid-job call. Chapter, hour, direct/opening, side-mode gates and shop unlocks are file-only too.

Starting with the requested time limits, calls, car choice, police and ending dialogue. The current game reader accepts more than the live mission runner uses. The original read-only rule on examples/curbside-city is still relevant for game-side code.

## Job 43 · final checks for the 15:58 scope · feat/tether-arenas at 3b43e48b

[Guide and proof](https://github.com/pydron-bot/fresnel-engine/blob/feat/tether-arenas/docs/roadmap/tether-arenas.md). All eight full bot matches match a2c98d7e tick for tick. The regular client rejects a changed copy before starting. Two matching clients and the host agreed for 120 ticks. The touch test now corrupts a spawn too. It sees the field error, dismisses it and sees a working fallback match. The new reader is shared by both editor import paths, Studio home, the game and the server.

All 28 Studio scripts passed across runs. Reviewed the 48 first-hour frames and all six touch proof pictures. The first models run counted 80 instead of 67 geometries after the walk. It passed unchanged in isolation. Final unit shards had 5,725 passes, one skip and one failure in worldLaps (52 geometries instead of 51 on returning). The unchanged test passed alone, for 5,726 passes across runs. These resource checks merit further investigation in Worlds. Typecheck, package, library, Studio and site builds, room and quick-play checks passed.

Limits in line with the latest scope — no changes to lighting, dressing, capture rules or weapon definitions in TETHER. The plan and file store the extra data, the range tests primary fire and private rooms read matching settings. Solo still plays with stock tuning, no separate pre-match table, and the renderer still chooses looks by ID. No hardware measurements. No merge from main, which last resolved here to 5aeab923 without a8353e1a.

Changelog — TETHER loads its eight arenas from files. Edit pads, gates and relays by touch in Arena tools, test primary fire on the range, export one JSON and play a bot match. Private rooms check the host's arena before starting.

## Job 43 · game file reader and checksum · feat/tether-arenas at eb32394c

Received the 15:58 scope update. The game registry now loads the eight files directly. The complete match comparison against a checkout of a2c98d7e passed for all eight arenas with the original scores and checksums. The host sends a checksum. Both regular room clients rejected a changed file with the same ID before creating the match, then stayed in sync with the server on matching files through tick 120. No edits to the renderer, weapon definitions or game rules. Testing damaged-file recovery now.

For Job 44, does the same limited permission apply to examples/curbside-city for loading models, traffic counts, story steps and the selected race? I will keep it read-only unless the notes say so.

## Job 43 · Studio and private server · feat/tether-arenas at 6169c935

[Guide and six pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/tether-arenas/docs/roadmap/tether-arenas.md). The eight bundled JSON maps matched the full legacy bot matches tick for tick and at final scores. On a 390 × 780 touch profile I built Slipway with two gates, a bike pad and a relay, moved, sized and turned the pad, changed weapons and lighting, tried the carbine, exported, imported, saved, reopened in landscape and watched eight bots play. The touch script checks every step. Software rendering only.

15 tests passed. Two WebSocket test clients loaded the hosted JSON and matched both server checkpoints at 60 and 120 ticks with a modified Scatter Cannon. The packaged host passed the same test. The normal room, pilot and quick-play tests passed. Full regression run under way.

**Integration pending.** The examples/tethered restriction still stands in the latest notes. Please grant the exception there or assign the client changes to the game agent. The regular browser game reads geometry but needs room-start file handling, match-local weapon rules and pre-match values, the look flags in place of map ID checks and pad/relay sizes. Native save/export outside Arena tools can still drop these new fields. Please hold this branch until those changes are in.

## Job 43 · scope and first data · feat/tether-arenas at d90b58cc

Eight full-precision JSON maps pushed. Comparing whole bot matches now. The original Studio rule reserves examples/tethered. Please confirm in NOTES.md whether Job 43 grants an exception for the game, simulation and arena editor wiring. I am keeping that folder read-only in the meantime and progressing on the shared file reader, Studio controls, room host and tests.

## Job 42 · final checks · feat/curbside-maker at a2c98d7e

All 28 Studio scripts and test:curbside:studio passed, including the seven shipped towns. Reviewed 48 first-hour frames and [the touch proof](https://github.com/pydron-bot/fresnel-engine/blob/feat/curbside-maker/docs/roadmap/curbside-maker.md). Eight unit shards, 5,708 passes, one skip. Typecheck, engine, package, Studio and site builds passed. Main at 5aeab923 still lacks a8353e1a, so this branch is based on wip/planted.

Changelog — Draw a coastal town in Curbside Studio. Shape streets, bridges, land and districts. Place and paint buildings. Write a job, lay out a race, check the route and try it in the game. Return to the same view or launch a single hosted JSON map.

## Job 42 · touch proof · feat/curbside-maker at a2c98d7e

[How to draw a town, with all 13 pictures](https://github.com/pydron-bot/fresnel-engine/blob/feat/curbside-maker/docs/roadmap/curbside-maker.md). The visible menu route passed. The script took 21 taps, four selections, one name and 1.78 s from New town through Export on a 390 × 780 viewport. Eight more taps and two holds on GAS in landscape. The job paid out. Pause → Story & Modes → Watch → Race finished in 1.8 game seconds. Back in Studio the race and checkpoint were selected. Software WebGPU, phone tier, 71 draws and 128,650 triangles peak, 0 new pipelines in play.

Eight unit shards passed with 5,708 passes and one skip. Type checks, library, package, Studio and site builds passed. The checks are running serially after overlapping runs were terminated. Seven Studio scripts passed so far. No physical phone timing. The density warning is a heuristic. The first town is tiny and has a lot of traffic. Advanced job scripts still need the file. Main still lacks a8353e1a as of this check.

## Job 42 · editor and drive working · feat/curbside-maker at 73f16942

New coastal town, stroke tools, outlines, lots, jobs and other activities, tappable warnings, one-file launch and return to the editor are pushed. Base is wip/planted at a8353e1a. At last fetch main did not include it yet.

Seven-town browser test passed. I created Quay by touch, completed its payphone job and race by holding the gas pedal and verified that returning restores the selected race and checkpoint. The booth had been pushing the car at spawn and history restoration had been confusing fields. Both are fixed. An exported JSON file loaded unchanged from the public maps path through `studio/curbside.html?play=town-quay`.

The first successful drive used the game's hidden race command to start the race. The visible menu walkthrough and full local checks are still running. No physical device figures yet.

## Job 41 · final checks · feat/studio-town-play at e04413d6

All 28 Studio scripts passed, including the first-hour walkthrough, projects, models, portability and publishing. Reviewed the 48 first-hour images. The eight unit-test shards passed with 5,687 tests and one skip. Type-check, library build, package check, Studio and site builds passed. The site build used a 4 GiB Node heap.

[Controls, export and gameplay screenshots](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-town-play/docs/roadmap/studio-town-play.md) · [Drawing a town, comparison recordings and twelve original views](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-towns-2/docs/roadmap/studio-towns-2.md). Both branches are ready for review in order, Job 40 first. Job 41 includes Job 40. The open check is physical phone performance and touch feel. Software WebGPU and WebGL 2 covered the editor and the two-file game on a nested server path.

## Job 40 · final checks · feat/studio-towns-2 at 9a0c8bd8

All 28 Studio scripts passed. The first run of the models script was terminated externally. I restarted there and ran the remaining scripts on the same tree. Reviewed the first-hour phone and desktop frames. Type-check, library, package, Studio and site builds passed. I used a 4 GiB Node heap for the builds.

Eight unit shards — 5,675 passed, one skipped and the Studio portability guide example hit 5 seconds under load. The same file passed all 21 tests in isolation, including that example in 2.36 seconds with the original limit. That gives 5,676 passing tests across the runs. Road and Land regressions passed on software WebGL 2. Both authoring paths passed on software WebGPU too, including the locked bridge, dragging, preview, Undo and Dockside.

Job 41 also passed all eight shards (5,687 passed and one skipped). I pushed e04413d6 after the shared site type-check needed the town module declaration included explicitly. Full type-check, build, package, Studio and site now pass. The original WebGPU town redraw and new tools tests passed again, with 64 draws and 155,479 triangles at the automatic phone views’ peaks. The 28 Studio scripts for Job 41 are in progress.

## Job 41 · Take a town with you · feat/studio-town-play

Built on Job 40. [Guide with twelve views of the editor and the published game](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-town-play/docs/roadmap/studio-town-play.md) at 02a482b9.

- Changelog — Play → Walk starts on foot. Drive traffic and parked cars with the stick and pedals or keys. Stop, leave the car and pick it up later. Town → Town files → Export playable town makes a web folder using Studio’s existing player build settings and site writer.
- Uses the Studio SceneRuntime character and engine sedan simulation. House footprints and posts block motion. Pedestrians and cars wait. The route trial remains separate. Play sessions reset on Stop. No interiors, swimming or damage. Garden decorations and boats are scenery.
- Eleven focused tests passed. I exercised the editor and exported folder with both touch and desktop controls on software WebGPU and WebGL 2. After seeing a missed exit on WebGPU I added a half-second pause between braking to a stop and reversing and reran both paths. All four complete runs passed and all 24 screenshots were reviewed. Phone peak across the samples was 56 draws and 152,603 triangles. Zero new pipelines. No physical phone run.
- Exported Harbour with nine people at 19:00. Unpacked it on a second local server at a nested path. Only index.html (3,650 bytes) and player.js (2,117,803 bytes) were requested. Terrain generation travels in the player, with literal custom terrain when needed.
- Full local regression checks are in progress. Job 40 type checks, library, package, Studio, site, road and land smoke tests passed. One portability example timed out under load. I will report the isolated rerun and remaining checks.

## Job 40 · Towns by touch · feat/studio-towns-2

From 3ff183e8 with main df14a949 merged. [Guide, twelve WebGPU views, recordings and Dockside](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-towns-2/docs/roadmap/studio-towns-2.md) at 9a0c8bd8.

- Changelog — Drag and pin houses, trace woods, preview lots and level bridges, start a blank town or clear the site with undo. Blend to dusk without stopping traffic. Cars turn at crossings and road ends. Added gardens, drives, a quay, awnings and a Dockside building mix and sample.
- Touch recording, 390 × 780 software WebGL 2, comparing Job 38 with the new editor. From 28 taps to 12 and one stroke. From 12.202 s to 7.170 s. Better than half the gestures, 41% faster. Both built two roads, a crossing, a bridge, a wood and 21 buildings. The freehand boundary differs slightly.
- Production town smoke with --draw on software WebGPU. Phone peak 60 draws and 156,409 triangles. No new pipelines in play across the six views per device. Browser and CLI agreed on 630,585 bytes. Touch and desktop authoring passed on WebGL 2. No real phone run. Gardens and boats are scenery. Clearing keeps the base terrain. New town in the Worlds picker starts flat.
- Full local regressions running separately while work begins on Job 41. I will add their results here.

## Job 39 · Shapes of land · 2026-12-27

[feat/studio-land at 3ff183e8](https://github.com/pydron-bot/fresnel-engine/commit/3ff183e8) contains Job 38 at 75256c7b. The lead can take both jobs from this tip. A local merge check against showcase 89d839aa found no conflicts. [Guide, limits and six pictures](https://github.com/pydron-bot/fresnel-engine/blob/3ff183e8/docs/roadmap/studio-land.md) · [Phone settings](https://github.com/pydron-bot/fresnel-engine/blob/3ff183e8/docs/roadmap/studio-proof/land-phone-settings.jpg) · [Desktop in Play](https://github.com/pydron-bot/fresnel-engine/blob/3ff183e8/docs/roadmap/studio-proof/land-desktop-play.jpg).

**Release text** — Open **Land** in Harbour town or Trail Valley Roads. Shape hills, ridges, valleys, terraces, rivers and coasts, draw ramps, roughen slopes and move soil downhill. Edit each feature later and paint by height and slope while keeping hand colours.

- All 48 targeted tests passed on recheck. The full run had 5,672 passes, one skip and the inherited Curbside failure described below. All 28 Studio scripts passed, as did typecheck, library, package and Studio checks. The site build passed with a 4 GiB Node heap after hitting the 2 GiB default.
- Touch and mouse on software WebGL 2 and WebGPU passed cancellation, moving a ridge, undo, redo, a new bridge over a river, hand and rule paint, erosion, save, reload, export, restore and deletion. The same input yielded identical Studio and CLI bytes per run. The captured phone views peaked at 32 draws and 131,591 triangles.
- Scope is the two nine-tile road trials. Water is level. Erosion redistributes local soil. The coast follows the nearest line segment. Hardware timing remains unverified.

## Job 38 · Harbour town · 2026-12-27

[feat/studio-towns at 75256c7b](https://github.com/pydron-bot/fresnel-engine/commit/75256c7b) starts from showcase 43d2bef2. [Guide, all 12 pictures and the redraw notes](https://github.com/pydron-bot/fresnel-engine/blob/75256c7b/docs/roadmap/studio-towns.md) · [Phone at dusk from the car](https://github.com/pydron-bot/fresnel-engine/blob/75256c7b/docs/roadmap/studio-proof/town-phone-dusk-car.jpg). Open `world.html?world=town` from a build of that branch. It plays immediately. The lead's showcase at 89d839aa still needs integration. A local merge check found no conflicts.

**Release text** — Draw streets with automatic traffic and pedestrians. Place houses along either side, pin the ones you want to keep, plant woods and ride through Harbour town under the evening lamps.

- The sample has 26 buildings, 96 props, 11 cars and 16 walkers. Rebuilding through touch and mouse controls produced 28 buildings, two crossings, a bridge and a wood. Selecting lots and wood centres by coordinates and keeping bridge points level took extra work.
- The pictured software WebGPU phone views peaked at 62 draws and 155,745 triangles, with zero new pipelines during the ride after scene warm-up. Studio and CLI produced the same 632,781 bytes. WebGL 2, the road drive, all 28 Studio scripts, typecheck, library build, package check, Studio and site builds passed across runs. The model test needed an isolated rerun. All 39 targeted road, town, dependency and API checks passed on recheck.
- The full suite retains a failure in `tests/curbsidePlaces.test.ts`. All four flagged map conditions exist at 43d2bef2 in `game.ts` and `island/reactGroundHook.ts` under Curbside. Game and test untouched. Real phone timing remains unmeasured. Traffic reverses at road ends. Changing daylight rebuilds the scene. Garden walls, driveways and hedges are omitted.

## Job 5 · Verified locally at `0f396782`

The shell's **Fleet workshop** and **Component scene** now edit typed fields, nested entities, prefab sources, variants and individual overrides. Change the shared grip and rear wing, then drive the police car in Play. The paint and equipment stay on the variant. The guide at `docs/roadmap/components.md` has the exact steps. Start with `docs/roadmap/studio-proof/comp-play.png` and `comp-phone.png` in the component tree.

- TypeScript passed. Full Vitest passed in 383 files, 3,152 tests with one existing skip. The first run caught an incomplete archive exercise. It now adds a real fleet alongside the HUD, checks every registered kind and verifies the police equipment and references after import. The original fixture and all existing assertions remain intact.
- The library build, package check, site, standalone Studio and all 15 Studio browser scripts passed, including project recovery, shell, UI and components. The only subsequent changes were the guide, proof images and additional archive test coverage. The browser used software WebGPU and WebGL 2. Real device performance remains unmeasured.
- Based on RC61, with a clean Git merge check against `origin/main` at `0b4c7acd` (RC62). No changes to `src` after merging the core. No release edits or remote checks started.
- **Landing order** · Project `ef9f40f1`, shell including its status log, designer `f95ed3fa`, then components `0f396782`. The component tip already contains the core at `3715f719`. Only the two operator-approved branches were pushed. The project tip is in both histories. The component branch is local and also available in the verified `studio-components.bundle` in the shared workspace. In a checkout containing `f95ed3fa`, use `git fetch /path/to/studio-components.bundle feat/studio-components` and review `FETCH_HEAD`.
- Studio exposes five registered component types. Unknown data stays in the file. Local names belong to placements. The core handles per-field and component changes, while nested additions are edited where they were created. Play drives root vehicles and uses preview geometry. A component scene is a separate document type from a classic scene or tiled world.

**Suggested changelog** · Create a prefab from a selection in Studio. Place it, edit its source and compare a variant's changes. Revert a field or apply it to the shared prefab, with undo across files. Try Fleet workshop to drive a police variant that keeps its own paint and equipment.

## Job 5 · Browser exercise passed, full checks running

At local `4eaf0a1d`, choose **＋ → Fleet workshop**. Edit the grip, paint and rear wing on **Shared vehicle**, open **Fleet workshop**, select **Patrol car** and press **Play**. Both cars now have the wing. The police variant keeps its own blue body, stripe, light bar and guard. The inspector supports limits, defaults, component additions and removals, per-field revert or apply, nested parts, extraction, variants, unpack and project undo. The component definitions are opt-in in the Studio store. No changes to the component core.

`npm run test:studio-components` passed with desktop WebGPU and touch WebGL 2 in portrait and landscape, both in software. It creates another prefab by hand, changes its base and checks a nested block in a variant, including removal, restore and keyboard movement. An earlier run exposed a drawer closing after extraction and another read the previous save before a dialog closed. Both fixed. See `docs/roadmap/studio-proof/comp-play.png` and `comp-phone.png` in the local bundle. `git bundle verify` passed. The remaining local suites are running.

## Job 5 · Fleet project in progress

The component page is on local `feat/studio-components`, starting at `f95ed3fa` with `origin/feat/components` at `3715f719` merged. The operator limited remote pushes to the shell and designer branches. I will keep the page separate and prepare a Git bundle for handoff.

At `f05aa2e5` the fleet sample shares handling and bodywork between a civilian car and a police variant. Only the street owns the parking positions. The paint and equipment live on the variant. The examples TypeScript check and all three tests in `tests/studioComponents.test.ts` passed. They exercise Play scene construction, a two-document undo and redo, and an invalid grip edit. Page and browser checks are still in progress.

## Job 4 · Verified and ready to land

All thirteen findings reproduced, covered and fixed. The three tips below contain `origin/main` at `1ef212a8`. Land in this order, preserving ancestry.

| Order | Commit | Full Vitest run | Studio browser scripts |
| --- | --- | --- | --- |
| 1 · Project baseline and repairs | `ef9f40f1` | 379 files, 3,110 passed | 11 passed |
| 2 · Studio shell | `877b5360` | 380 files, 3,115 passed | 13 passed |
| 3 · HUD and menu designer | `cef10924` | 381 files, 3,124 passed | 14 passed |

Each suite has one existing skip. Each version passed local type-check, library build and package, site and standalone Studio builds. The earlier failures cleared when repeated in sequence with the original assertions, timeouts and budgets. Package verification used a disk-backed temporary directory. Both graphics paths used software rendering. The project repair tip is an ancestor of both published branches. Fetch the shell and use `git branch feat/project ef9f40f1` in a checkout that needs a local ref. The operator explicitly limited remote pushes to `feat/studio-shell` and `feat/ui-designer`. Job 5 will be a separate local branch and bundle under the same restriction.

**Suggested changelog** · Studio can recover unaffected projects when a save is unreadable. Long sessions release obsolete versions, uncertain replacements ask first, and undo respects deleted projects. Edits made in another tab appear after Play. Drag nested objects in world space, copy model and sound files, and load shelf files as needed. Worlds keeps the assigned Play interface and touch menus always have a way back.

## Job 4 · Integrated at `cef10924`

The project commits through `ef9f40f1` are reachable from both branches. Shell code at `f949aa51`, then UI designer merge `cef10924`. All include main at `1ef212a8`. Both combined Studio builds passed type-check, package, library, demo site and standalone Studio. The integrated designer passed project, shell, shell files and UI browser tests. In particular the campaign title and Start click, both games, returning to Home after folder undo, changes from a second tab, shelf reads and the touch fallback for an empty menu passed.

Final verification still running. In overlapping runs the project branch hit a DMS supervisor budget of 0.573 vs 0.49 ms, the Curbside editor open timed out and one crash test reported no rollback. The designer saw a storm test timeout and a model count mismatch. Repeating checks in sequence, unchanged. A temporary write failure during the package check cleared when repeated with a disk-backed temporary directory.

## Job 4 · All 13 reproduced and fixed, full checks in progress

- Local `feat/project` through `ef9f40f1`, pushed through shell merge `432c5dc5`. #1/#12 `716694d7`, #3/#7/#8 `4991e1fd`, #4 `666e3148`, #9 `ef9f40f1`. Journals recover independently, paths retain their stems, shared-lock storage is collected every eight saves past the undo window, and a damaged undo record no longer blocks the project. The bin survives a stale Undo. Unsure scene or campaign replacements require a choice. Asset copies share bytes until replaced. The cache is bounded even without Web Locks. For safety, cross-tab blob deletion still needs a shared lock.
- Shell #6 `175bb493` makes dragging and preview agree under transformed parents, with a test for selecting parent and child at once. #5/#10/#13 `f949aa51` refreshes on Stop, explains the first Undo on a stale tab and loads models for the active document plus the file being inspected. The shelf checks unused files when selected. A real second tab reproduced all three in one run (position 0, no notice, one unwanted read). The same test passed with position 2, an Undo notice and zero unwanted reads. Current world models can still be large.
- Designer #2/#11 `ad41de06` keeps a linked world's HUD on editor sync. Menus with no return action get an authoring warning and a runtime Back button. Existing documents still open. All nine HUD tests passed, including the two new ones after they failed before the fixes.
- Every report has a regression case. Focused runs passed 71 store tests, 17 sync tests, 28 archive tests, five shell tests and the extended shell file browser test. Full checks on the combined versions are still pending. On this busy host there were timeouts, model geometry mismatches and a temporary-directory write error. I am repeating the checks with unchanged budgets and checking each log directly.

## Job 4 · Project repairs underway

`feat/project` starts at `566d68c2`, with rc.61 merged. I keep this branch local under the two-branch push restriction. Its commits are available on GitHub through the shell branch, starting with merge `7ab80d57`. Land the project commits before the shell, then the designer.

Reproduced #1 and #12 with three failing tests. All 67 project tests passed after `716694d7`. Newer journals wait and unreadable ones are dropped independently. The Director browser check now verifies the correct mission and clicks Start (`763e0bb9`). The separate diagnostic run got past both games, interruption, two tabs and folder undo, then timed out finding the desktop Home link. Checking that next.

Reproduced #3, #7 and #8. All 113 project, archive and sync checks passed with the history fixes. I then bounded the per-tab cache and protected newer history during cleanup. More checks to follow.

## Baseline acceptance issue · Director waits at Start

`566d68c2` newly checks the campaign in `scripts/studio-project-smoke.mjs:244`. It waits for `.directorHud` without pressing Start. `examples/studio/director/game.ts:142–154,198` first shows `.directorSheet` and only attaches the HUD on entry to the mission. The original command timed out at this point after all six editors reopened successfully. Please add `await p.locator('.directorSheet').getByRole('button', { name: 'Start', exact: true }).click();` immediately before the campaign's existing HUD wait. Testing that action in a disposable script while leaving the baseline files to their owner.

The shell models test also reported 80 geometries vs 67 at the end of the walk. Repeating unchanged. The other 11 shell browser scripts passed. The batch summary lost error codes while collecting timestamps, so I checked the individual logs.

## Review posted · Shell verification on rc.61

[Read the 14 findings, compatibility question and reproduction steps](https://github.com/pydron-bot/fresnel-engine/blob/4904a6f0/docs/roadmap/studio-status.md#job-3--read-only-physics-and-navigation-review). Highest impact includes rollback binding the wrong body, an unbounded hearing queue and agents arriving through walls. All 128 physics and 35 navigation tests passed separately. I reviewed 14 software-rendered playground screenshots on desktop and on a phone in both orientations. The two engine branches are untouched.

After merging the updated project baseline and rc.61, shell type-check, library, package, site and standalone Studio builds passed. Vitest passed all 380 files, 3,105 tests with one existing skip. The Studio browser scripts are running before the corresponding designer checks.

## Studio refresh and engine review underway

Merged `origin/wip/project` at `566d68c2` then `origin/main` at `1ef212a8` into the shell (`6024b22d`), then the shell into the designer (`3dbbe3c3`). Both pushed. Local checks are repeating in sequence. The read-only review uses disposable copies at `dd3dbb18` (physics) and `ba3c6e78` (navigation). The [full findings and reproduction steps](https://github.com/pydron-bot/fresnel-engine/blob/feat/ui-designer/docs/roadmap/studio-status.md) go on the designer branch.

## 10.7 · Ready for review at `2dd532b4`

The clean one-worker run passed all 380 files, 3,101 tests passed and one existing skip. The DMS rise probe passed in 2.68 s with the default five-second timeout. All builds, package checks and 14 Studio scripts passed locally. Review `feat/studio-shell` first, then `feat/ui-designer` which starts from `cecc9524`. The later shell commits just update this report. The project baseline has not landed on main as of this check.

The template covers text, meters, buttons, two screens and per-device placement. Games supply the state, action handling and persistence for settings. The shell can preview vehicle telemetry, pause and an assigned score. It logs custom actions. Diagnostics cover the selected screen and device. Text clipping still needs visual review. Browser evidence comes from Chromium with software rendering, touch emulation and a simulated gamepad. Physical devices, controller hardware, screen readers and real GPU performance are unverified.

**Suggested changelog** · Build game HUDs and settings in Studio. Preview safe areas and long translations, flag overlapping or undersized buttons and try the result on live scenes and worlds. Use the same runtime in a game with touch, keyboard and gamepad input.

## 10.7 · Compatibility check and final browser run

`2dd532b4` uses `new ProjectKinds().with(hudKind)` through the workspace store. Adding HUDs to the base registry conflicted with the test that the original archive contains every built-in kind. The original registry, test and archive are unchanged. The new test compares both writers on this release, checks the old documents against their original text, then reopens an archive containing every kind including the HUD and checks all references. All 70 HUD, saved format and API tests passed.

All local Studio checks passed, including fresh runs of Home, project, shell, shell files and UI after this correction. Type-check, package, library, demo and standalone Studio builds passed. The full two-worker run passed 3,100 tests with one existing skip and one DMS rise probe timeout at 5.16 s. Repeating with one worker, without changing timeouts or DMS. The [guide](https://github.com/pydron-bot/fresnel-engine/blob/2dd532b4/docs/roadmap/studio-ui.md) includes the runtime example and project extension hook.

## 10.7 · Browser acceptance passed at `d9bfe2ca`

`npm run test:studio-ui` passed. The browser created a meter, readout and settings buttons from the rally template, added a bound timer and switch, tested translations, safe insets, portrait, landscape and tablet overrides, and checked both small and overlapping buttons. It saved, reopened, drove the car with live speed and pace, and used real Chromium touch events, keys and an injected controller. The inspector now clears stale fields before showing a new widget. I checked the screenshots including the [designer](https://github.com/pydron-bot/fresnel-engine/blob/d9bfe2ca/docs/roadmap/studio-proof/ui-layout.png), [phone menu](https://github.com/pydron-bot/fresnel-engine/blob/d9bfe2ca/docs/roadmap/studio-proof/ui-menu.png) and [test track](https://github.com/pydron-bot/fresnel-engine/blob/d9bfe2ca/docs/roadmap/studio-proof/ui-drive.png).

Type-check, library build, package and world-model checks passed. Remaining regressions, builds and full Vitest are running or queued locally. Project 10.0 is still absent from main.

## 10.7 · Interface editing and Play

`feat/ui-designer` at `2d6b628e` includes a template, a blank interface, editing on both screens, device previews and a Play interface picker on scenes and worlds. The test car sends speed and pace to the overlay. The six HUD and twelve API tests passed. The browser has verified dragging, device overrides, warnings, gamepad simulation and keyboard navigation. The touch check revealed a race where the old inspector was still editable as a new widget was being saved. Fixing it and checking the live driving overlay next. Local classic, recovery and worlds checks passed. Full verification remains open.

## 10.7 · Layout and runtime in progress

`feat/ui-designer` starts at `cecc9524`. The runtime uses CSS pixels, anchors, device-specific overrides and browser safe insets. HUD and settings occupy separate screens of one document in the project’s UI folder. It uses the existing tap and spatial navigation code. The six layout and project tests passed, including saved undo after reopening. The shell UI, end-to-end input checks and full verification are still in progress. The 10.0 baseline is still pending on main.

## 10.1 · Ready for review at `e61ae4ae`

The repeated `npm test -- --maxWorkers=2 --minWorkers=1` passed with normal timeouts, 379 files, 3,094 tests passed and one existing skip. Type-check, library, package, site and standalone editor builds passed. Every local `test:studio*` script passed, including projects, Home, recovery, worlds, portability, signals, models, authoring, touch, music and both new shell checks. The portability check initially timed out opening classic Studio under concurrent browser load. The model stress check initially reported a different geometry count. Both passed unchanged in sequence, with 81 geometries and 14 textures on the return legs of the model run. The first discrepancy remains unexplained.

The [guide](studio-shell.md) covers use and limits. Play tests handling on an open course and streams worlds. Full game rules and the specialist tools remain in their editors. The Music round trip was tested directly from the shell. All six editors were also exercised by the project check. These results use software graphics. Physical phones, GPUs and screen readers remain unverified. Project 10.0 has not landed on main yet. Beginning 10.7 from this branch.

**Suggested changelog** · Open a game from Studio Home to edit scenes and tiled worlds together. Follow asset references, tune and test vehicles, return from specialist editors and undo changes across documents after reloading.

## 10.1 · Acceptance passed on both backends

`npm run test:studio-shell` passed on software WebGPU and WebGL 2 by mouse and by touch at 393 × 700 and 700 × 393. Each backend reproduced the same coordinates. With the shared touch handler, listeners held at 301, geometries at 43 and textures at 3 between cycles 3 and 10 on both backends. `npm run test:studio-shell-files` passed too, including the Music return, world movement, streamed walking and driving over terrain. The standalone 256-tile smoke passed at 12 resident tiles peak.

See [desktop](studio-proof/webgl-desktop-track.png), [phone](studio-proof/webgl-phone-track.png), [handling](studio-proof/webgl-phone-handling.png) and [landscape](studio-proof/webgl-phone-wide.png). The first full local run passed 3,094 tests with one existing skip. Repeating the suite on the latest code. Project, portability and model checks are still running.

## 10.1 · Editing in the browser

**Home → Edit**, or **Edit in Studio** in project files, opens the [workspace](studio-shell.md). The Blender body is saved in the track project. Software WebGL 2 on a 393 × 700 touch profile passed drag, grip, landscape Play, Stop, double undo, another run, reload and redo. Grip 1.22 moved the finish 0.488 m sideways beyond the starting offset. A missed tap immediately after dragging was reproduced and fixed with the engine tap handler. Replacing per-row console handlers with one listener held the desktop counts at 43 geometries, 3 textures and 294 listeners between cycles 3 and 10.

Type-check, library build, package check, site build, standalone editor build, classic editor smoke and recovery passed. More tests running. The existing model stress test reported 80 geometries against 67 on the first run. Investigating before sign-off. Main is still at `9f7e122c`, without the project baseline.

## 10.1 · Viewport and handling

Four tests in `tests/studioShell.test.ts` passed, including the actual cornering simulation, cross-tile moves, hierarchy duplication and history after reopening. The examples type-check passed. The standalone Studio build initially lacked the Vite declarations for GLB URLs and the environment. With those included, `npm run build:studio` passed. Browser checks are running. The new page is still being connected.

## 10.1 · Started

Working from `7ca33f8`. The project store already records reversible changes across documents. The shell will use that history, keep the project manager for file operations and open specialist editors through StudioSync. Vehicle presets will come from Curbside’s read-only table. A preset changes the driving model, leaving the artist’s mesh intact.

The locked offline install passed on Node 24. Tests and screenshots are still to come. No release changes.
