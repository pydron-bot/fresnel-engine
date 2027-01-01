# What is left before Fresnel 9.0

Review of the RC120 source at `2a7142302`, 1 January 2027.
[Release conditions](production-plan.md#90-stable-decision) · [Request list](requested-features.md) · [Device matrix](support.md#devices)

**Hold the stable release.** The two mobile routes, sustained hardware results, and evidence for the exact candidate across upgrade and rollback matter more than adding another feature. Keep the original Curbside available. “Before” below means a release condition. “Later” keeps an item on the request list without making 9.0 wait for it. “Drop” retires a proposed approach or a completed tracking item.

## Package and game dependencies

[All names, entry points, kinds, source files and lines](nine-api.md). The compiler resolved aliases and direct imports to the declarations in the [published inventory](../../scripts/api/api.json). It counted references in source, including optional paths and tools. A name can be in more than one game or entry. For example, `snowSparkle` has two public spellings.

| Source tree | Function spellings | Other value spellings | Before |
| --- | ---: | ---: | --- |
| Curbside | 20 | 20 | Check the weather, traction and body pipeline on the release drive. Exercise the optional fracture, snow and foliage paths separately. |
| TETHER | 3 | 3 | Keep the weather switch, ghosts, positional sound and capture working in a match and after restarting. |
| Night Drive | 12 | 4 | Keep the study pinned to its tested build. Identify animal, vehicle, camera, street and vegetation experiments in the release notes. |
| Storm Rescue | 7 | 11 | Test sound, biome, glass and weathering against the packed build away from the repository. This is the independent consumer. |

- **Before** — pin the build each game consumes and disclose the dependencies in the release notes. Exercise them in the game checks on the final candidate. Keep the [compatibility promise](compatibility.md) for supported exports. Compare signatures as well as names. The automated inventory cannot tell if changing an argument broke a caller.
- **Later** — promote individual names only after documenting the contract, limits, examples and compatibility tests. Game use by itself does not grant support. For each row in the linked inventory, retaining and testing current use is due before release, promotion can wait.
- **Drop** — a removal round for 9.0. There are zero public declaration deprecations and zero records in [changes.json](../../scripts/api/changes.json), hence no deadline for callers. The warning helper is infrastructure. After 9.0 a supported export deprecated in 9.x can go no earlier than a major release, with the replacement and date recorded first.

## Skipped checks

- **Drop the mirror requirement for the assault map only.** [The mirror check](../../tests/tethered/map.test.ts#L37) is conditional on the map having no assault stages. [Deepcut Station](../../examples/tethered/src/sim/map.ts#L1427) deliberately gives attackers and defenders different routes. Keep the guard and the other reachability and objective checks. This is the single skip seen on Node 24.
- **Before** — keep [Copy as TypeScript](../../tests/tethered/editor.test.ts#L163) running on a Node version that provides `stripTypeScriptTypes`. It skips on older runtimes. Use the release Node version when counting results. Calls to `skip()` on mission timelines skip dialogue, not tests.

## Release evidence

| Decision | Item | Evidence needed to close |
| --- | --- | --- |
| Before | Physical devices | [Record](support.md#measure-a-device) iPhone 15 Pro Safari, midrange Android Chrome, integrated and gaming laptops. Include OS, browser, backend, cold load, warm reload, first frame and first input. Run 15 minutes and judge the final five as well. Use the [frame targets](production-plan.md#hardware-and-release-checks). A short Chrome run on iPhone does not qualify Safari. |
| Before | Mobile recovery | Check repeated taps, portrait startup, rotation before and after the first frame, two thumbs, interruption, sound resume and graphics loss. Repeat City → Port Sterling → third town. Save the device report after a stall or shutdown. See [arrival work](arrival-work.md) and [memory](lean-memory.md). |
| Before | Persistent data | Reopen old projects, models, missions, worlds, game progress and scores. Interrupt a save and an import. Install an update offline, then go back one build. A newer file must survive an older reader. Follow [saved files](support.md#saved-files) and [Curbside migration](curbside-standalone.md). |
| Before | Packed consumer and checks | On the release commit run the [release commands](README.md#verify-a-release), package checks, Studio checks, mobile smokes, visual comparisons, `npm run test:external` and `npm run test:offline:update`. Preserve the independent Storm Rescue checkpoint through update and rollback. Archive each result with its commit. A workflow definition alone is insufficient evidence. |
| Before | Release communication | State limits of each supported entry, supported file versions, remaining issues, migration and rollback. Check runnable examples with `npm run build:learn`. Verify the deployment revision before associating device results with it. |
| Later | Replacement of the original game | Separate decision after physical device migration and rollback, including a player who had the old game installed. Keep both playable during 9.0 qualification. |

## Pages and older guides

| Decision | Finding at RC120 | How to verify |
| --- | --- | --- |
| Before | Three missing Compare sets. [Game Feel](../../examples/features/game-feel/index.html), [Burning](../../examples/features/burning/index.html) and [Decals](../../examples/features/decals/index.html) have pages but no entry in the [picture index](../../examples/public/quality/index.json). Burning's Off can ignite on initial control setup. | Integrate the [Compare fixes](https://github.com/pydron-bot/fresnel-engine/tree/feat/compare-120), refresh the Decals pictures after the street changes and repeat the Off test. Verify 67 complete sets at five levels. |
| Before | Live light has different Phone and desktop framing. The measured dense scenery view still shows the earlier geometry. | Align the camera and remeasure both on the reference machine, or explicitly label and withhold stale comparisons. Keep measured costs and their original pictures together. Software previews cannot replace those numbers. |
| Before | A first visit to Studio cannot add a sound at a location on plain ground or put the watch sample in the same scene. A turned cottage can hide the first view. | Re-run the [two visits](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-stranger/docs/roadmap/studio-stranger.md) against the combined build, including offline Play. Check keyboard and touch operation separately. |
| Before | The [root plan](../../plan.md) still presented RC50 as current and treated Storm Rescue as future work. The [support matrix](support.md) pointed to RC50 follow-up. The [request list](requested-features.md) still called Dense unlisted and seven shipped pages absent. | Corrected those pointers and the review order here. The independent build has an [existing exercise](external-game.md). Its public deployment and device evidence are separate. |
| Before | First-game setup and Studio lessons need a clean checkout pass. The first placed object can fall out of the visible Tree. | Use [the lesson corrections](https://github.com/pydron-bot/fresnel-engine/tree/feat/docs-4). Test a narrow screen with no existing data and repeat after placing, copying and importing. Filtering by name is a workaround. |
| Later | Cosmetic page framing beyond the known mismatches and readability failures. | Review the first ten seconds of each page on touch and desktop. Treat a missing scene, broken control or unreadable primary instruction as a release fault. |
| Drop | Retrofitting old release reports. | Keep dated measurements and archived procedures as history. Link to the active walkthrough instead. |

The [feature catalog](../../examples/features/catalog.ts), feature folders and [Vite entries](../../vite.config.ts) agree on 67 slugs. RC120 has 64 complete picture sets, of which 49 are software previews and 15 have hardware records. The feature HTML files had no missing relative file targets in the static check. The front page also links to Docs, both installed games and Storm Rescue. Those require the separate site and external builds. A plain Vite build alone is insufficient to judge them. Static checks do not verify rendered pixels, phone input or the live deployment.

## Request decisions

These groups cover the rows above Live in [Everything that was asked for](requested-features.md). Keep the detailed measurements there. A decision to defer still leaves the request open.

| Decision | Requests | Next check or reason |
| --- | --- | --- |
| Before | Fast taps and the offline player, Curbside startup, third-town shutdown and stutter, browser memory and graphics work limits | Repeat in Safari as well as the Home Screen app. Capture the current build's shader and load report. Do not treat one observed cutoff as a guaranteed limit. |
| Before | Compare, seven feature pages, dense scenery, decals, layered materials and buildings through time | Do the page checks above. Review the replacement cliff, worn materials and [Sterling marks](https://github.com/pydron-bot/fresnel-engine/tree/feat/street-marks-2). Keep game changes optional while judged. |
| Before | Whole-game projects, publishing, animal rig checks and Beacon Run | Reopen and publish the project, then test two real phones on local Wi-Fi and a reconnect. Do not promise internet hosting under the local test. |
| Before | Sound spaces, room effects, impacts, tunnel response, mix limits and hearing | Verify the shipped examples by listening on speakers and headphones. Check mute, interrupted audio and resume, including in the exported player. |
| Before | Visual logic, animation graphs, screens, languages, faces, recordings, motion matching, size reductions, speed-based detail, loading ahead, inter-town roads and street minds | Keep the shipped paths in regression tests. Check the size changes against dark windows, material detail and phone load times. Test transitions both ways. |
| Later | Measured body, strand hair and its second pass, wardrobe, close-up skin and four integrated people | Review the combined result on the chosen body at both levels before promising it in gameplay. Preserve the current lighter people. |
| Later | Road shimmer and headlight particles, folded fire, early input on other buttons and the nine game-feel techniques | Review individual trials against the same camera and input. Patchy drying is already present. |
| Later | HDR, a single streaming city and new town boundaries | Compare the HDR split on a real HDR screen. Measure a block-streaming prototype and resident memory before committing to a town conversion. |
| Later | Helper joints, automatic hand clearance, video motion for exits, vans and props, and smarter pedestrians in Curbside | The engine tools and proofs do not imply game adoption. Inspect contact frames, memory and cost on the actual cast. |
| Later | Game integration in Curbside, TETHER, Storm Rescue, Night Drive and Mơ | Keep the trials separate until reviewed. Decide per title which effects, people, weather, sound and multiplayer paths can fit. Mơ has its own repository. |
| Later | Six hundred years finale | Keep the study separate. Time the live 1440p route on the specified laptop, then provide the recording for smaller devices. No 60 fps claim from a software renderer. |
| Drop | Moving the next town to the tested worker, adding the trial normal maps by default, promoting the present ray tracing trial or requiring variable rate shading | The worker comparison regressed the worst frame from 150 to 367 ms. The maps cost an extra 4.7 MB for little visible change. Revisit the GPU trials only with the hardware interfaces they need. |
| Drop | Duplicate delivery tickets for r188, volume conservation, finer character assets and the rim control | Already recorded as delivered. Keep the tests and sample links. Do not reopen an implementation task just because it is above the Live heading. |
