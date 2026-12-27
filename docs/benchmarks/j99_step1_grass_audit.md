# Job 99 — Step 1: Today's Grass Audit & Target Look (`feat/better-grass`)

Branch: `feat/better-grass` (from `origin/main` `58a9f957` / `9.0.0-rc.85`).

## Today's Grass — One-Line Critique per Location

- **Low Key garden:** Flat painted green lawn with zero standing blade silhouette and a hard flat edge against the sidewalk/curb.
- **Testlake park:** Brushed green wallpaper with streaked directional noise and isolated sparse tufts floating on a completely flat plane.
- **Northridge verge:** Featureless painted olive-green strip beside the curb and houses with no height, no wind wave, and no clump breakup.
- **Northpass meadow:** Nice dry orange bush clumps sit directly on a flat featureless matte-green plane with no connecting grass bed or blade backlight.
- **Palmera lawn *(coordinate note)*:** `(-60, -45)` landed on the mosaic promenade rather than the botanical/land lawn; Step 3 will place the camera directly in Palmera's `botanical` park lawn and garden beds.
- **Render Lab meadow *(capture note)*:** Still showed `"Compiling shaders..."` at `2 s` after loader hide; Step 3 will wait for `Compiling shaders` to clear before snapping the reference meadow (`src/webgpu/foliage/grass.ts` uses 3-segment curved blades, uniform Fisher-Yates strand LOD, and rounded normals, but lacks per-clump direction/height sharing, 5 named grass kinds, and ground-reaction window coupling).

## Target Look

[j99_target_look.jpg](j99_proof/j99_target_look.jpg) — Warm painterly stylized grass inspired by *Ghost of Tsushima*'s flowing clump architecture, matching Curbside's warm sunlit palette: curved tapered folded blades grouped into clumps that share direction/height/shade, ground-matched root color so distant paint takes over invisibly, sun backlight translucency + soft gust sheen + shadows + headlights, shared wind waves, 5 grass kinds (mown lawn, verge, meadow with flowers/seed heads/dry stalks, beach grass tufts, snow stalks), and tire/foot bending from `reactingGround`.

## Today's Grass Proof Sheet

- [j99_s1_today_grass.webp](j99_proof/j99_s1_today_grass.webp): Eye height, chase, and overhead views across Low Key, Testlake, Northridge, Northpass, and Palmera.
