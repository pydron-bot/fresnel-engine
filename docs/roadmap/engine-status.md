# Engine agent: status

Newest first. For the lead; not part of the documentation. Jobs 1 and 2 are reported in this file on `feat/physics-world`.

## Job 7: boats in Curbside (2026-12-25, in progress)

`feat/curbside-boats`, with `feat/blackout`, `feat/curbside-sea` (9e9448e3, the second pass), `wip/curbside-rel` (e7201fbb) and the new boarding for Storm Rescue (58d38309) merged in, and `main` (rc.65). Reported here from now on, because `feat/animation` is to stay as it is. That branch got one more commit after eead8bb7, 96970f4b, before I had read that; it changes only this file.

**No commit is ready to land yet:** six tests fail that come from other branches (below), and points 3 to 5 of the notes are open.

**The first boat is ready to be looked at: the rescue boat.** On `?map=lowkey` two are moored. Go up to one, ENTER (E), then steer it like a car. It has its place in the game, its camera, wake, engine sound, damage and save.

### Boarding, new

One now climbs into a boat and out of it, with the passages of `wip/boarding-merged`: along the pier and over the side, up or down as the boat lies; out of the water over the rail; back onto the pier; off the edge into the water. Hands and feet stay on the boat and the pier while both move. The game has the player aboard from the first moment, so an arrest, an explosion or a save on the way needs no care. The helm answers as soon as they hold on to nothing ashore: about 1.5 to 3.5 s.

- `examples/curbside-city/boatBoarding.ts`, `tests/curbsideBoarding.test.ts`: five boats, both sides, pier and water, calm and swell; no hand, foot or hip jumps, and they end at the helm or where the game has them.
- **For every game:** `CharacterActor.poseAs(rig)` in `src/physics/character.ts` shows the player as a `HumanoidPuppet` stands.
- **A fault that was there before:** on a pier the player walked 0.75 m below the planks, with their legs hidden. They stand on them now (`pierHeight` in `harbour.ts`). Cars and pedestrians are as they were.
- Seen in the game on Low Key with the rescue boat, jet ski, speedboat and fishing boat. The police launch only in tests. The jump into the water, too.
- The cabins of the rescue boat, fishing boat and police launch are open aft and at the sides now, so one walks in and can be seen.

### People at sea, new

- **Crews** (`boatCrew.ts`): somebody sits at the helm of every boat that sails, an officer in the police launch. They are bodies of the game's crowd, so no draw of their own, with random numbers of their own, so the crowd ashore stays the same.
- **Overboard** (`overboard.ts`): take a boat from somebody and they go over the side, come up, wave and swim for the shore. A blow of 6 m/s on a jet ski or 10 m/s in the speedboat throws whoever steers over the bow, the player too; a cabin holds them. Nobody comes down where a hull is; on a pier or sand the player tumbles as after a car crash.
- Those who wait to be picked up in the rescue are swimmers who wave.
- **First person at the helm**: from the seat, the head turns as far as in a car.
- Seen in the game on Low Key: a speedboat taken from its helmsman, a jet ski crashed so that the player landed on the pier and got up again, first person, all four other boats with crews: 92 draws and 93,000 triangles on the phone tier. Being thrown into the water was seen once, before the landing was made to keep clear of hulls; since then only in tests.
- `tests/curbsideCrew.test.ts`, `tests/curbsideBoatsPlace.test.ts`.
- A swimmer far out on Low Key is still food for the game's shark, thrown off or not.

### Tried in the running game

Software rendering, phone tier. No page errors in any of these.

- **By touch, Low Key, the rescue boat:** ENTER, GAS (13 m/s after 9 s), the stick to both sides, BRAKE until it goes astern, let go. After a reload it lay within a few centimetres of where it was left. 38 to 47 draws and 58,000 triangles at most while aboard.
- **By keys, the speedboat:** board, drive, turn, get off on Low Key, City, Port Sterling and Test Lake after the first merge, at most 86 draws and 136,000 triangles. On Test Lake it ran into something in the turn and lost 8 of 90 health. Palmera and WebGL 2 were tried before the merge, not since.

### Not tried

Nobody has listened to the engine sound. Also untried in the game: a gamepad, a whole race, a whole rescue, an arrest at sea, driving to another place and back with a boat left behind (only in tests), the busiest scene on a phone. The GPU agent has measured boats on a real GPU in its Job 42; the new parts have not been.

### What is there

- Five boats (rescue boat, speedboat, jet ski, fishing boat, police launch), each with its own numbers for `BuoyantHull`, built in code in Curbside's style. They bounce off piers and each other, run aground, take damage, burn and sink; moored ones pull at their ropes.
- Traffic along lanes that keep clear of the coast, giving way to each other; a police launch that comes when one flees by sea; boats, buoys and people in the water on the radar.
- A buoy race with a best time, and one job at sea: bringing people ashore.
- A boat's state belongs to its place. A place built ahead takes up the save when it is entered.

### Not finished

- Rescue Seven's own model, and a camera closer to Storm Rescue's.
- Boats on Northpass's lake; anglers, sails, a coastguard; boats on the big map.
- Traffic on Test Lake, which is narrow, still bumps now and then.

### Tests

With crews: 4,198 passed, 6 failed, 1 skipped. Typecheck passes. On the first merge, 150c7155, `npm run build` passes. **`npm run test:package` fails**: `fresnel-engine/urban` exports the blackout's names for headlights and the power grid (`HEADLIGHT_HALF_W`, `setCityGlow` and others), and `scripts/api/api.json` doesn't list them. `apiSurface` fails for the same reason. `npm run api` would list them; I left it, as that approves public names that aren't mine.

The same six tests fail in this branch, and none of them comes from the boats. I have not changed them:

- `apiSurface`, `storyLogic1to1` (26 jobs, 25 expected), `curbsideInPageSwitch`, `curbsideWorldFx1to1` (the firework's flash on the road at 0.11 m, 0.06 expected) and `curbsidePlaces` fail on `origin/feat/blackout` alone. `wip/curbside-rel` alone passes them all. In `curbsidePlaces`, nine lines compare a map's name, in `game.ts` for the blackout and in `curbsideSea.ts`.
- `curbsideNightSky` (the aurora, GLSL) passes on `wip/curbside-rel` and fails once the new sea is merged with it. It fails in the GPU agent's own merge too.

### For the GPU agent

Your `island/sky.ts` and `island/islandLook.ts` are taken as they are in 9e9448e3. The aurora test in `curbsideNightSky` still fails with them.

### Changelog text

> **Boats.** Every coast in Curbside now has boats to take: a rescue boat, a speedboat, a jet ski, a fishing boat and the police launch. Climb aboard from a pier or out of the water, throw their crew off, steer like a car, race round the buoys or bring people ashore. They ride the waves, can be wrecked, and are still there when you come back.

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
