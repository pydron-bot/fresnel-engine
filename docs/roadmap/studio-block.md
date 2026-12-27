# One City block in Curbside

Six downtown lots, b778 through b783, shown from the same cameras. The left image shows the buildings that ship with the game. The right shows two apartment blocks, two brick walk-ups and two shops made with the Studio generators. Open a picture for the full view. The numbers run from existing to trial.

This is a local comparison from the buildings branch, using a disposable build with a query switch. It changes the visible buildings on these lots and keeps the original map and collisions. Width, depth and height were fitted to each lot. Shop fronts, signs, roof kits and lights from the existing buildings were excluded on the trial lots. The pictures compare entire treatments. A façade-only change would cost and look different.

Both tiers use Chromium, software WebGL 2 and an 844 × 390 viewport. The City seed is 17, the weather dry, and the clocks set to 13:00 and 20:00. These are full-frame renderer counts with traffic still running. Memory is JavaScript heap after forced collection alongside renderer resource counts. GPU bytes were unavailable. First frame means elapsed page time to the first render call returning. One load per build and tier on this machine is too noisy for a device loading budget.

## Phone

The first frame took 40.50 seconds with the existing block and 48.65 seconds with the trial.

| View | Existing | Studio trial | Draw calls | Triangles | JS heap (MiB) | Geometries | Textures |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Driver | [![Existing Driver](studio-proof/block-phone-stock-drive.jpg)](studio-proof/block-phone-stock-drive.jpg) | [![Trial Driver](studio-proof/block-phone-trial-drive.jpg)](studio-proof/block-phone-trial-drive.jpg) | 89 → 83 | 172,432 → 172,815 | 80 → 82.1 | 571 → 572 | 102 → 103 |
| On foot | [![Existing On foot](studio-proof/block-phone-stock-foot.jpg)](studio-proof/block-phone-stock-foot.jpg) | [![Trial On foot](studio-proof/block-phone-trial-foot.jpg)](studio-proof/block-phone-trial-foot.jpg) | 85 → 86 | 175,863 → 173,270 | 80.9 → 83 | 571 → 572 | 102 → 103 |
| Above | [![Existing Above](studio-proof/block-phone-stock-top.jpg)](studio-proof/block-phone-stock-top.jpg) | [![Trial Above](studio-proof/block-phone-trial-top.jpg)](studio-proof/block-phone-trial-top.jpg) | 81 → 75 | 153,028 → 147,461 | 81.2 → 83.2 | 571 → 572 | 102 → 103 |
| Night | [![Existing Night](studio-proof/block-phone-stock-night.jpg)](studio-proof/block-phone-stock-night.jpg) | [![Trial Night](studio-proof/block-phone-trial-night.jpg)](studio-proof/block-phone-trial-night.jpg) | 99 → 96 | 176,687 → 184,370 | 81.8 → 84 | 571 → 572 | 102 → 103 |
