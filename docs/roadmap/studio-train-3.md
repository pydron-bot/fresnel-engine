# Studio integration review

Start at [Studio home](../../examples/studio/home.html) with `npm run dev`. On a fresh profile, open Animal designer and choose Deer. Return home, create a Driving game, then choose Publish game → Web page → Try on phone. The car should appear after Start. Use Rotate to check the HUD.

Branch `feat/studio-train-3` starts from `bcbab64b1` (9.0.0-rc.109). The table follows merge order. All nine engine features are included. The Mơ room pieces (101) live in the game repository and the playtest (102) produced findings only. The private Ella model stays outside the engine. The motion preview accepts a local file.

## Evidence and size

The first four rows show the combined branch in Chromium at 390 × 844 with touch and 1360 × 860 with a mouse. The remaining pairs come from the individual feature checks. These are software-rendered browser captures. Phone hardware, iOS gestures, heat and frame rates still need a device pass.

- Run `node scripts/studio-train-smoke.mjs` for the combined path and `node scripts/studio-first-touch.mjs` for portrait and landscape. Set `ROADMAP_SHOTS` to a fresh folder to save pictures.
- Run `node scripts/studio-download-size.mjs` at the root. For comparisons copy that script to the same path in each listed revision with the same dependencies installed. It bundles home, project, workspace and any Languages and Faces entries with esbuild, counts shared chunks once and gzips each minified output, HTML file and linked stylesheet at level 9. Subtract the preceding total. The final mobile grid adds another 34 bytes, counted under phone home.
- The estimate grows from 2,164,961 to 2,252,747 bytes (**+85.73 KiB**). This includes on-demand editors. First navigation loads a subset. Generated offline players, game assets and maps are outside this comparison. Actual network bytes vary with hosting, caching and compression.

## What to try

| Feature and merge | Where to find it | Phone | Computer | Extra gzip | Remaining work |
| --- | --- | --- | --- | ---: | --- |
| [Rigged animals](studio-animals.md) · `ea991a52c` | Home → Animal designer | [Deer](studio-proof/train/phone-animal.jpg) | [Deer](studio-proof/train/desktop-animal.jpg) | 24.88 KiB | One detail level per GLB. Locomotion plays in place. Game code provides behavior. |
| [Phone home](studio-first-touch.md) · `fcb8f924e` | Home → Designers, Projects → Start editing | [Shortcuts](studio-proof/train/phone-home.jpg) | [Home](studio-proof/train/desktop-home.jpg) | 0.92 KiB | Repeat interrupted holds on iOS. The layout check covers one saved project. |
| [Web file checks](studio-publishing.md) · `336c26146` | Files → Publish game or More → Check web export | [Files](studio-proof/train/phone-review.jpg) | [Files](studio-proof/train/desktop-review.jpg) | 2.11 KiB | Rechecks are limited to 384 MiB. Test host headers and offline caching on the final site. |
| [Phone rehearsal](studio-publishing.md) · `db5f6d0a4` | Publish game → Web page → Try on phone | [Portrait](studio-proof/train/phone-rehearsal.jpg) | [Landscape](studio-proof/train/desktop-rehearsal.jpg) | 1.09 KiB | The sandbox checks controls and playback. Test save persistence and installation separately. |
| [Logic graphs](studio-logic.md) · `7134f98a6` | Workspace → ＋ → Bell walk → Bell gate | [Live wires](studio-proof/logic-phone-live.png) | [Editor](studio-proof/logic-desktop-editor.png) | 13.60 KiB | Three sound cues. Level changes keep one control mode and exclude mission directors. |
| [Animation graphs](studio-animation-graph.md) · `24045f55a` | Workspace → ＋ → Park walk → Walk and sit | [Ella](studio-proof/motion-phone-ella.png) | [Curbside](studio-proof/motion-desktop-curbside.png) | 4.04 KiB | The previews simplify materials and cloth. Game code sets custom blend parameters. |
| [Screens and lists](studio-ui.md) · `7df0b7e0e` | Workspace → ＋ → HUD & menu → New screen | [Chapters](studio-proof/chapters-phone.png) | [Design](studio-proof/chapters-design.png) | 2.36 KiB | Up to 32 extra screens and 128 rows per list. The game handles choices. Authors resolve overlaps. |
| [Languages](studio-languages.md) · `fd624f7d7` | Home → More editors → Languages | [Vietnamese](studio-proof/languages-vi.png) | [Plurals](studio-proof/languages-plurals.png) | 7.00 KiB | Standalone tables. Open the original Mơ source in each tab to lock Vietnamese. English needs review. |
| [Faces](studio-faces.md) · `77b4c9d42` | Home → More editors → Faces | [Controls](studio-proof/faces-phone.png) | [Vowel](studio-proof/faces-open.png) | 29.72 KiB | One silent, timed line per JSON file. Approximate letter timing. Project attachment and imported rigs remain open. |
