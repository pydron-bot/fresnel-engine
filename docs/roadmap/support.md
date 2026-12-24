# Support matrix

The RC48 audit established this matrix. See the [current plan](../../plan.md) for RC50 follow-up and the [release criteria](production-plan.md#90-stable-decision) for 9.0. **Checked** means the check runs on every push to `main` and every pull request. **By hand** means the command exists and someone has to run it. **Not measured** means nobody has yet. A [unit test](../../tests/supportMatrix.test.ts) keeps every command and file named here real.

The repository owner owns every row until it is given to someone else.

## Devices

No row here is verified on hardware. Software-rendered runs in CI say whether a page works, never how fast it is.

| Target | Goal | State |
|---|---|---|
| iPhone 15 Pro, Safari | 30 fps on `phone`, held for 15 minutes | Safari qualification pending. The [short Chrome run and startup reports](../../CHANGELOG.md#900-rc50) do not cover a sustained Safari session. |
| Midrange Android phone, Chrome | 30 fps on `phone`, held for 15 minutes | Not measured |
| Integrated-graphics laptop | 60 fps on `medium` | Not measured |
| Gaming laptop | 60 fps on `high` | Not measured |
| Any phone, layout and touch | Nothing hidden or overlapping, two thumbs | By hand: `npm run test:curbside:detail`, `npm run test:tour`. Known failure: a second thumb's tap on Curbside's camera button is missed in the first. |

### Measure a device

1. Open the game with `?fresneldev=1` ([Curbside](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&fresneldev=1)). Add `&gputime` in Curbside for GPU time, on a browser that offers it. Play for 15 minutes, screen on.
2. Press **🐞 Debug** (or F3), then **📈 Save session**. A phone offers its share sheet, a computer downloads the file.
3. `npm run session -- fresnel-session-….json --fps=30 --minutes=15` prints the report and says whether it held.

The file holds the browser, GPU, screen size, page address, quality tier, timings and errors. It stays on the device until you send it. If the tab was dropped, open the game again and save: the report includes the session that was cut short, up to its last half minute.

## Renderers and pages

| Claim | Check | Limits |
|---|---|---|
| Every page of the showcase starts, takes input and logs no error, on WebGPU and on WebGL 2 | Checked: `npm run test:smoke` | Software rendering at 640×360, about six seconds a page |
| There is a picture on the 3D canvas, not only a HUD | Checked: `npm run test:smoke`, and the check itself by `npm run test:scene` | Finds a flat canvas. A wrong picture passes until RC52. |
| Curbside on `phone` draws at most 165 calls and 310k triangles, and compiles nothing in play | Checked: `scripts/bench.mjs`, seven scenes on both renderers | |
| What traffic, people, police and DMS characters cost the processor, by system | By hand: `npm run bench:sim` | One build machine, nothing drawn. [Figures](simulation-cost.md) compare two versions, not phones. |
| Curbside comes back after losing the renderer | Checked: [unit tests](../../tests/curbsideGpuRecovery.test.ts) of the decision | TETHER and the other pages only show the error. RC50. |
| An offline edition opens the newest downloaded release at the next launch, and a window that is already open keeps its own files | Checked: `npm run test:offline:update` and `npm run test:external` | Tiny releases around the real worker, and Storm Rescue with two releases, in Chromium. Not on an iPhone. |
| Curbside and TETHER play offline and update | By hand: `npm run test:curbside:offline`, `npm run test:tether:offline`, `npm run test:curbside:upgrade` | Planned for CI |
| A game built outside this repository, from the packed library, plays to the end on both renderers, plays offline, updates and rolls back with its checkpoint | Checked: `npm run test:external` ([what it does](external-game.md)) | Software rendering at 640×360. The game's own pilot sails it. Not on a device. |
| Sound starts on touch, and stops for pause and mute | By hand: `npm run test:curbside:sound` | Never heard on a phone by a check |

Baseline for RC47, `phone` tier, software rendering: the busiest scene peaked at 140 draw calls and 301k triangles on WebGL 2, 137 and 278k on WebGPU. `high` idles at 214 calls and 1,377k triangles and has no budget.

## Package

| Entry point | Standing | Check |
|---|---|---|
| `fresnel-engine`, `/webgpu`, `/urban`, `/vehicles`, `/characters`, `/combat`, `/stylized` | Supported. A name may still change before 9.0, with a changelog entry. | Checked: `npm run test:package` installs the packed library and compiles against it as NodeNext and Bundler |
| `fresnel-engine/offline`, `/vite` | Supported. New in the 9.0 release candidates. Offline play and updates, and the Vite plugin for them (Node only). | Same check, and `npm run test:external` |
| `fresnel-engine/experimental` | Experimental: worlds, projects, Director, replication, weather, relays. Changes without notice. | Same check. |

The [symbol map](../../scripts/codemod-7.0/symbol-map.json) lists the exported names. A unit test fails when it no longer matches.

## Studio

| Editor | Check |
|---|---|
| Home | By hand: `npm run test:studio:home` |
| Scenes and materials | By hand: `npm run test:studio`, `npm run test:studio-recovery` |
| Worlds | By hand: `npm run test:studio-worlds`, `npm run test:studio-models`, `npm run test:studio-portability` |
| Curbside maps | By hand: `npm run test:curbside:studio`, `npm run test:curbside:campaign` |
| Director | By hand: `npm run test:director` |
| Music | By hand: `npm run test:studio-music` |

Reading and writing the files is checked by unit tests. Browser checks for the editors remain manual pending the CI work in the plan.

## Saved files

| Format | Version | A newer one | Tests |
|---|---|---|---|
| Studio project, `fresnel-project-v2` (reads v1) | 2 | Refused | [project](../../tests/project.test.ts) |
| Material preset, `fresnel-material-v1` | 1 | Refused | [materials](../../tests/studioMaterials.test.ts) |
| World, `fresnel-world-v1`, and its archive | 1 | Refused | [portability](../../tests/studioWorldPortability.test.ts) |
| Director campaign, `fresnel-director` | 1 | Refused | [publishing](../../tests/directorPublish.test.ts) |
| Curbside map, `curbside-map` | 1 | Refused, with the reason | [workshop](../../tests/curbsideWorkshop.test.ts) |
| Curbside progress and shared wallet | 1 | Read. What isn't known is kept and written back. | [story](../../tests/storyLogic1to1.test.ts) |
| `SaveStore`, for any game | Set by the game | Set aside, and picked up again by the version it belongs to | [rollback](../../tests/sessionReport.test.ts) |

Until RC48 a `SaveStore` save from a newer version was replaced with a new game. An old version still running in someone's browser does that; updating it first is the only cure.
