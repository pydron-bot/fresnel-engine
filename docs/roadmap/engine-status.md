# Engine agent: status

Newest first. For the lead; not part of the documentation. Jobs 1 and 2 are reported in this file on `feat/physics-world`.

## Job 7: boats in Curbside, playable

`feat/curbside-boats`, with `feat/blackout` and `feat/curbside-sea` merged in, so the boats float on the sea that is drawn.

**In the game now**
- Five boats lie at the piers, or off the shore on maps without any: rescue boat, speedboat, jet ski, fishing boat, police launch. The enter key or button takes one, from a pier, the sand or the water, and leaves it again onto something dry if there is any, else into the sea. A boat left at a pier is tied up.
- The car's keys, pad and touch controls steer them, in the chase and the overhead view. Wakes go into the sea's foam, masts light the water at night.
- Two or three boats sail by themselves and give way to each other. When you are wanted at sea, a launch comes and arrests you if it lies alongside while you hardly move.
- A buoy race with a best time, and three people in the water to bring ashore. Both end by themselves.
- Boats on the radar and in the save. An older save has none, so the map's boats stay.

**Tried in the running game, software rendering, `phone`:** taking, steering, turning and leaving a boat on Low Key (WebGPU and WebGL 2) and Palmera; the race's start, the launch's coming, and a reload that kept a boat where it was left, on Low Key. No page errors. 42 to 84 draws at sea. The arrest, a whole race and the rescue only have tests of their rules, or none for the arrest.

**Tests:** 45 of its own. All Curbside tests ran just before the last change to the helmsmen: 847 passed and 4 failed. One was that change's reason and passes now. **The other three fail without my code too, and came with the merged branches:** `curbsideInPageSwitch`, `curbsidePlaces` (keeps every map to its own file) and `curbsideWorldFx1to1` (fireworks). I left them alone.

**Not done yet**
- Climbing aboard is a jump cut: the stances of `wip/boarding-merged` are not used. Nobody can be thrown off or falls off, and traffic sails without a visible crew.
- Boats are simple models made in code. Rescue Seven's own model is not used.
- The camera is the car's, framed for a boat, not Storm Rescue's own.
- No anglers, sails or coastguard, no boats on the big map, no engine sound.
- First-person view at a helm, driving speed in software and the busiest phone scene have not been checked. On Test Lake the traffic still bumps now and then.

## Job 6: incremental reimport (row 10.3)

`feat/reimport`, from `feat/components` with `feat/studio-shell` and also `origin/main` (rc.64) merged in, which holds the physics shapes it builds. The guide is `docs/roadmap/model-import.md` there.

Done: a setup document with stable part IDs that keeps only what somebody set; finding parts again by ID, name, shape and place; pivots and points that follow a moved, scaled, renamed or re-originned part; a question instead of a guess where parts look alike; file and setup as one undo step; who uses what in a project; levels of detail, collision shapes, smaller numbers and texture packing as steps that run again only for what changed; and `npm run model -- import | build | list | watch` on a project folder.

**Tried with real Blender files:** a car reshaped, repainted, one wheel renamed, one with its rotation applied, one with its origin moved. All pivots and springs stayed on their spots to the millimetre. meshoptimizer's encoder was tried by hand, and three.js loads the result.

**Ran, on the build machine at 9d0460f:** `npm test` (3,549 passed), `build`, `test:package` and `typecheck` all pass.

**Not done or not known:** no picture encoder comes with it, so KTX2 is only tested with a stand-in. No Blender add-on and no Studio page. Nothing switches levels in a game by itself.

**Changelog text**

> ### Models that come in again (experimental)
>
> - Export a changed model over the old one and keep its pivots, points, damage parts, materials and game settings, also when parts were renamed or moved. A build makes levels of detail and collision shapes again only for what changed. In code or with `npm run model`. [Guide and limits](docs/roadmap/model-import.md).

## Job 5: animation (row 10.5)

`feat/animation`, on rc.64. [Guide, cost and limits](animation.md). Page: `examples/features/animation`.

**Found and kept:** the mixer state machine, `locomotion`, `FootLock`, `createRouteLocomotion`, the baked clips of `CharacterBatch` (its `bakeTrack` moved to a file of its own and is shared), the BVH bone names, DMS. **Built:** motions with travel and marks, graphs of states, blends and layers, changes that take over pose and speed, retargeting between any two skeletons, IK without garbage, feet that hold and step, glides to a spot, riding on a frame, and `AnimPhysics` into DMS and back.

**Acceptance:** a test plays walk, handle, door, in, seat, out, push, stumble and stand, and follows every bone. Outside physics no bone's speed changes by more than 2.6 m/s from one frame to the next; the standard walk clip alone does more than 3 at its old speed. The hand stays within 1.5 cm of the moving handle. The same steps happen at 30, 60 and 120 frames a second.

**Changed in DMS, for you to look at:** `ArticulatedHumanoid.matchBones` and `DmsSupervisor.resetInPose` are new. Without the second, balance pulled the legs straight at once when it took over. Nothing that was there behaves differently, and its tests and baselines pass unchanged.

**Ran, on the build machine:** `npm test`: all 3,552 pass on the final code. `build`, `test:package` and `typecheck` pass. Smoke of the page passes on WebGPU and WebGL 2 in software.

**Not finished or not known**
- A save under physics keeps pose and speed, but DMS starts its balance afresh.
- Pushed while walking, about 2 in 12 fall at 30 N·s and get up again. This is with the supervisor's usual help from outside.
- Not tried on a phone, only at 393 × 700 in software.
- `tests/dependencyRules.test.ts` and `standing.mjs` each got a line for the new file, `kits/characters/animatedPerson.ts`.

**Changelog text**

> ### Animated people (experimental)
>
> - `Animator` plays state machines, blends and layers from plain data, and a change never jumps, also in the middle of the last one. `AnimCharacter` ends a motion exactly on a spot, keeps hands and feet where they belong and rides on what moves. `retargetClip` takes motions of other skeletons. `AnimPhysics` hands the body to DMS and takes it back. [Guide and limits](docs/roadmap/animation.md).
> - A [page](https://deeek.org/fresnel-engine/features/animation/index.html) among the feature pages, and `npm run bench:animation`.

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

Not done: a page in Studio, a component for a place in space, and moving a prefab's entity under another parent within one instance.

Changelog text:

> ### Components and prefabs (experimental)
>
> - `component()` defines typed, versioned data for a game's entities. Prefabs can hold instances of other prefabs, and an instance keeps what is different about it when the prefab changes. [Guide](docs/roadmap/components.md).
> - `EntityEditor` changes many documents of a project in one step that can be undone, and `EntityScene` plays them.
