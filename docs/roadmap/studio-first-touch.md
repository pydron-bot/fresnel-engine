# Finding tools on a phone

Start at [Studio home](../../examples/studio/home.html). Pick a designer to make a model.
Choose the project that will keep it. With an empty library, Studio makes **My models**
and opens the designer immediately. **Edit** opens your workspace, **Files** opens the
project manager and **Export** downloads the editable project ZIP.

## Thirteen tasks from home

The combined branch adds Animals, Languages and Faces to the original ten tasks. There is no usage tracking.
The measurements use Chromium touch emulation with a 390 × 844 viewport and its reverse,
one local project after creation and no imported maps. Each pair is portrait / landscape.
Taps count from a fresh visit to home, excluding scrolling and typing. The editor links
stop at navigation. The designer tasks stop at the open dialog.

| Task | rc.107 before | After | Bottom of target before (px) | After (px) |
| --- | --- | --- | --- | --- |
| New blank project into workspace | 3 / 3 | 2 / 2 | | |
| Reopen workspace | 1 / 1 | 1 / 1 | 355 / 146 | 625 / 321 |
| Export project ZIP | 1 / 1 | 1 / 1 | 355 / 146 | 625 / 321 |
| Tree designer in project | 2 / 2 | 2 / 2 | 590 / 400 | 185 / 125 |
| Building designer in project | 2 / 2 | 2 / 2 | 590 / 400 | 185 / 125 |
| Vehicle designer in project | 2 / 2 | 2 / 2 | 642 / 400 | 235 / 125 |
| Animal designer in project | — | 2 / 2 | — | 235 / 125 |
| Languages | — | 1 / 1 | — | 295 / 188 |
| Director | 1 / 1 | 1 / 1 | 1456 / 1186 | 295 / 188 |
| Scene | 1 / 1 | 1 / 1 | 1581 / 1186 | 295 / 188 |
| Worlds | 1 / 1 | 1 / 1 | 1682 / 1314 | 345 / 188 |
| Music | 1 / 1 | 1 / 1 | 1783 / 1314 | 345 / 188 |
| Faces | — | 1 / 1 | — | 345 / 188 |

The saved list used to push every designer down with each new project. The designers now
stay above that list. The first project's actions move down but still fit both screens.
The editor shortcuts come from the existing links, whose descriptions and drafts remain
further down. A project used to open to files through a button called Open, alongside
another called Edit. The two destinations are now distinct. **Start editing** in the new
project sheet skips the trip through Files. **Create** still opens Files.

## Repeat the check

Run `ROADMAP_SHOTS=/tmp/studio-touch node scripts/studio-first-touch.mjs`. To repeat the
baseline, copy the script to the scripts directory of a clean 379cd767 checkout and add
`--baseline`. Both runs check the width, count taps and record the target positions.
The current run also checks the first screen and interrupts Gas twice in the vehicle test
drive after holding it for 750 ms each time. Each cancellation must release the pedal and
leave no selected text. The New project button must work immediately after cancellation.
Inputs retain editing and copying. Check device callouts, keyboards, larger system fonts
and browser chrome separately on an actual phone.
