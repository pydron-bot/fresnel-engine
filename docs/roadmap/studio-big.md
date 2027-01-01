# A large Studio project

Run `node scripts/studio-big.mjs` from the repository root with Chromium installed for Playwright.
Set `ROADMAP_SHOTS` to an existing directory for a view of the depot. This uses a temporary browser context and a local Vite server. It never opens a personal project.

## What the clock covers

- The scene has 5,000 individually selectable boxes at distinct positions. The project also has 200 material presets, each with its own generated 256 × 256 PNG label. They are on the shelf. This does not measure 200 textures visible at once.
- The fixture commits the layout, then 40 different edits into IndexedDB. The timestamps advance one minute per edit. Browser timings use the real performance clock. This exercises retention over a simulated 40 minutes of editing, without a 40-minute heat soak.
- Opening runs from navigation to the workspace reporting Saved with 5,000 hierarchy rows. It includes Vite module delivery and renderer startup on a previously visited origin. The separate store open measures opening the same project again with a new backend and no view.
- Selection clicks a hierarchy button and waits for synchronous layout. Move changes Position X and waits through the save and redraw. Undo waits through the redraw too. Each is repeated on three different objects. A separate save measures committing an edited scene through the project API with no workspace.
- Export writes the project ZIP. The script then reads it back outside the timer and checks both counts. The heap and backing stores are measured separately after forced garbage collection, in MiB. They exclude GPU and browser process memory.
- The interruption test stops the page inside the store's commit hook after the journal and changed document are durable. The script closes the tab, opens the workspace afresh in the same browser, checks the last row, document and object counts and undo history, then checks the previous name after Undo. An edit interrupted before the journal transaction completes cannot be recovered.

## What changed

The file shelf reads cached reference summaries in batches of at most 24. A missing summary still reads one full document at a time. Hierarchy buttons keep their identity while selection and transforms change. A flat scene of ordinary boxes reuses its meshes for transform edits and Undo. Changes to hierarchy, materials, models or the terrain take the full rebuild path. ZIP export overlaps up to eight small compression jobs with disk reads and writes their results in path order. Files over 128 KiB are compressed individually.

The focused tests are in `tests/studioBig.test.ts`. They check picking after transforms, full fallback before an unsafe update, cache misses, ordering, progress, byte stability and mixed file sizes.

## Measurements on the shared test machine

Medians from three alternating runs per checkout, in milliseconds, on headless Chromium with software WebGPU and a 1280 × 800 viewport. The before checkout was `846255238` with the same measurement script except for the button-identity assertion. The editing rows report the median of each run's three samples and then the median across runs.

| Operation | Before | After |
| --- | ---: | ---: |
| Open workspace, including Vite | 6,497 | 5,834 |
| Portion after DOMContentLoaded started | 1,320 | 957 |
| Open the store alone again | 137 | 110 |
| Select | 231 | 19 |
| Move through the inspector | 796 | 300 |
| Undo | 445 | 86 |
| Standalone scene save | 146 | 133 |
| Export ZIP | 573 | 553 |

The two slowest actions were opening and moving. Long hierarchies now defer offscreen layout in groups of 40 without dropping keyboard targets. Moving reuses buttons and ordinary box meshes. Typed edits and undo still go through the same store. The harness focuses the last row and checks its selection, then checks the visible name and the inspector there after recovery.

Post-GC JavaScript heap at home, open and after editing and exporting went from 6.25 / 27.16 / 59.66 MiB to 6.66 / 27.48 / 59.53 MiB. Memory is effectively flat between builds. Export took 374–687 ms after and 537–633 ms before. Those ranges overlap, so the small median difference is inconclusive. Navigation also varied with server load. These figures are neither device budgets nor measurements of a shipping build.

All six recoveries ended with 5,000 objects, 201 documents and 42 undo entries. The recovered name was “Last delivery”. One Undo brought back “Parcel 4999”.
