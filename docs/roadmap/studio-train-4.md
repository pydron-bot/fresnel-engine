# Studio integration review

The base is `wip/release-113` at `87b466ebf`. The seven merges below retain the logic documents from rc.112 as well as the whole-game documents. In Studio home, Beacon Run sits after Profiler and Faces. The projects under Review in [requested features](requested-features.md) still need release-owner review.

## Try it at phone width

The linked pictures are Chromium touch views of each feature at 390 CSS pixels. The tap picture shows the offline test fixture and its recorded counters. None measures a physical phone.

| Feature and guide | Try this | Picture |
|---|---|---|
| [Sound](sound-complete.md) | Bounce the ball, change the room, then switch reflections off. | [Tunnel](studio-proof/sound/phone-room-sound.jpg) |
| [Playing together](together-phones.md) | In Studio home open Beacon Run, invite the second device and return its answer. | [Two boats](studio-proof/together/phone-playing.jpg) |
| [Whole game](studio-project-game.md) | Create a project, choose Whole game and play the combined project. | [Game menu](studio-project-game/both-menu.png) |
| [Street minds](street-minds.md) | Trigger an incident and follow the response through the crowd. | [Reaction](street-minds/phone-impact.png) |
| [Building ages](building-ages.md) | Change the year and upkeep while keeping the building seed. | [Designer](building-ages/phone-designer.png) |
| [Layered materials](layered-materials.md) | Paint through one layer into the next and undo a stroke. | [Mask](studio-proof/layers/phone-paint.png) |
| Exported players | Run `ROADMAP_SHOTS=tmp node scripts/studio-publish-taps.mjs`. Each control receives three presses. Repeated touches in the text field stay native. | [Tap counters](studio-proof/phone-published-taps.png) |

The sound experiments and the two-device session start after user input. For physical Wi-Fi testing, use a shared HTTPS origin, keep both tabs visible and use a network that permits peer connections. Hosting an internet relay is a separate decision.

## Integration checks

Use the production build for these checks. In development the building preview could pass even with the shared tree stylesheet overriding its height in production. Both orientations now reserve an extra row for the building styles. The phone check verifies the size of the preview, edits the station hall and checks the saved design after reopening.

```sh
npx vite build
node scripts/building-ages.mjs --phone --preview
node scripts/studio-layers.mjs --preview
node scripts/studio-whole-game.mjs --both --preview --shots=tmp/combined
```

The combined offline test exported a 38,823,475-byte archive. It opened Cedar Bay, played project music, entered a room and switched to [Comet](studio-project-game/both-arena.png). The test waits until at least one second of match time has passed, the renderer is ready and the loading overlay is hidden. A custom map ID alone used to produce a screenshot during setup. The test then checks that the menu offers the return trip.

For the shader and load comparison, build both checkouts with `npx vite build --config vite.curbside.config.ts`. Run the book check in each checkout and the last command from this branch.

```sh
npx vite-node scripts/curbside-shader-book.mjs --check
node scripts/studio-first-loads.mjs ../studio-rc112-check/dist-curbside
```

Each first load uses a new Chromium process with software WebGPU, the Phone preset and the same seed. The order alternates between maps. Transfer counts are uncompressed JavaScript response bodies on the local server at first play. The boot timer runs from session start to playable. Single runs on a shared CPU under varying load are useful for finding missing resources and comparing pipeline counts. They cannot establish a phone timing regression or improvement.

| Map | Book matches per GPU profile, both builds | Boot pipelines, both builds | JS bytes rc.112 → train | Seconds rc.112 → train |
|---|---:|---:|---:|---:|
| city | 159 of 159 | 170 | 5,252,410 → 5,292,823 | 64.4 → 71.1 |
| sterling | 141 of 141 | 154 | 5,265,907 → 5,306,320 | 63.6 → 60.3 |
| palmera | 144 of 144 | 157 | 5,291,632 → 5,332,045 | 93.6 → 65.6 |
| lowkey | 134 of 134 | 146 | 5,262,801 → 5,303,214 | 49.6 → 66.7 |
| northridge | 132 of 132 | 147 | 5,252,410 → 5,292,823 | 78.6 → 82.8 |
| northpass | 145 of 145 | 160 | 5,274,929 → 5,315,342 | 71.1 → 97.7 |

Each map gained 40,413 JavaScript bytes at first play (under 0.8%). All six shader sets matched rc.112 both with and without float32 filtering. The total pipeline count at boot also stayed unchanged in each town.
