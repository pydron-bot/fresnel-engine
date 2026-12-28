# Job 71 — Hierarchical Cauliflower Cumulus Heaps (`feat/curbside-clouds`)

## Goals Checked
1. **Sizes (~1 : 5.5 ratio):** Replaced the `cells: 6` jittered grid with hierarchical free-space clustering on a `19.6 km` periodic tile (`weatherScale: 19600`):
   - **6 hero complexes** (`r = 0.044–0.059`, `1.7–2.3 km` base width, `h = 0.86–1.00`, 1 main core + 4–5 stepped asymmetric turret/shoulder lobes).
   - **11 mid clusters** (`r = 0.022–0.033`, `0.86–1.3 km`, `h = 0.48–0.72`, 2–3 daughter lobes).
   - **24 small torn scraps** (`r = 0.009–0.015`, `0.35–0.59 km`, `h = 0.16–0.28`, `d = 0.56–0.74`, extra edge tear via `scrapTear`) — roughly `1 : 5.5` smaller than hero complexes.
2. **Uneven spacing:** Heroes `2` and `4` pair closely (`0.94–1.30 × (rA + rB)`) beside earlier heroes to form loose groups that nearly touch while enforcing `1.75 ×` clearance for unpaired heroes, leaving wide open blue lanes. Two-thirds of mid clusters and 72% of scraps cluster loosely around existing complexes.
3. **Flat base, heaped cauliflower top:**
   - Removed the Job 71 draft's saucer-skirt terms (`baseWide` flare, `billowBase = 0.90`, `detStrength = 0`) after visual review showed smooth UFO rims under cauliflower chimneys.
   - Restored v3-style sculptural carving right down to the rim (`hFlat = smoothstep(0, 0.065, h)`, `hTop = 1 - smoothstep(0.28 * heapH, heapH, h)`, `env = clamp(heapCov * 1.48, 0, 1) * hFlat * hTop`, `shapeScale = 1950`, `detailScale1 = 560`, `detailScale2 = 240`, `detStrength = mix(0.10, 0.36, smoothstep(0.06, 0.34, h)) + scrapTear`, inner-only `coreFloor` gated on `heapCov > 0.70` and `baseCap`).
   - Kept clean cool slate-grey undersides (`baseSmooth` across `h = 0.05..0.20`, `sunODEff` mix `0.55`).
4. **Apparent width:** `altitude = 1580–1680 m`, `depth = 1460–1600 m` (Sterling included). Distant heroes span roughly `20–30%` of frame width; overhead heroes stay under `~25%` (`noon_city` / `sunset_city` top-left heap is partially clipped near the top frame edge at `+18°`).
5. **Day-to-day variety:** `cloudHeapTransformFor(mapId, day)` returns deterministic `dayCover ∈ [0.26, 1.00]` (`B` channel `dayRank` gate, zero re-bake; `?day=N` and `?cloudCover=X` overrides). The City `day=9` (`dayCover=0.328`) shows a single hero heap plus a few distant scraps across a wide blue sky; `day=3` (`dayCover=0.926`) fills the sky with grouped heroes, mid heaps, and torn scraps.

## Proof Sheets (Quadro P1000, Chrome 153 Vulkan WebGPU, `1920×1080`, `+0.31 rad` / `+18°` pitch, `day=3`)
- `docs/benchmarks/j71_proof/j71_noon_vs_v3.webp` — All 5 towns at noon (`hour = 12.5`): LEFT = Job 65 v3 (`6daed937`), RIGHT = Job 71.
- `docs/benchmarks/j71_proof/j71_sunset_and_days.webp` — All 5 towns 1 h before sunset (`hour = 18.35`) beside v3, plus bottom strip: The City `day=9` (`dayCover=0.328`), The City `day=3` (`dayCover=0.926`), and The City storm (`?rain=storm`, `heapMix=0`).

## Measurements & Checks
- `vitest`: `tests/cachedSkyClouds.test.ts` + `tests/curbsideSky3d.test.ts` — `11/11` passed.
- `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.examples.json && tsc -p tools/editor`) — passed.
- `vite build` — clean (`47.42 s`).
- Console / page errors across all 13 captures (`5 noon + 5 sunset + day=9 + day=3 + storm`): **`0`**.
- Fair-weather HUD FPS (`1920×1080`, P1000 WebGPU `high`): `49–60 fps` (`noon_city` `52`, `noon_sterling` `55`, `noon_lowkey` `49`, `noon_palmera` `50`, `noon_northridge` `60`, `city_day3_many` `60`).
- Storm (`view=chase`, `?rain=storm`, `heapMix=0`): `35.3 fps` (`p50 = 28.3 ms`).

## Honest Notes
- **Palmera `observe=1` spawn bug (existing in Curbside, not modified here):** Entering `?observe=1` on `palmera` logs `camera.rotation = [0.31, 0, 3.14]` (`rot.z = π`, inverted image), whereas the other 4 towns log `rot.z = 0`. In both proof sheets, the Palmera tiles are rotated `180°` in the composer and explicitly labeled.
- **Port Sterling at `day=3`:** At that seed's town offset/angle, the `+18°` view points along a wide open blue lane with one hero entering the right frame edge and distant horizon scraps — good demonstration of uneven spacing, though fewer full heaps in center frame than Low Key or The City.
- **Storm FPS:** Measured `35.3 fps (28.3 ms)` under full `?rain=storm` `view=chase` (vs `~38–48 fps` in Job 65 v3). Storm mode uses `heapMix = 0` (`clouds.ts` overcast deck).
- **Mid-frame sky halo:** The faint pale ring around the outer sky in `observe=1` screenshots comes from Curbside's existing sky/fog/AgX pipeline, not the cloud heap pass.
- Shared `src/webgpu/sky/clouds.ts`, `phone`, `low`, `medium`, and WebGL 2 are untouched.

## Since then (before the release)
What the notes above say of the following no longer holds:
- **More heaps:** 9 great ones, 24 middling and 44 small on a `17 km` tile (they were 6, 11 and 24 on `19.6 km`), and `dayCover ∈ [0.45, 1.00]`. About a quarter of the sky between 8° and 36° up, and some cloud in every direction of every town. The frame rates above were measured with the fewer heaps.
- **No whole picture in play:** weather, midnight and a new town come in with the next strips and fade in. Only an hour set by hand, or a place far off, draws three strips a frame until the new sky is there. `isCut` is gone.
- **Shadows on the ground** come from the same heaps as the sky (`CachedSkyClouds.updateShadow`: `256²` over `1800 m`, drawn every 10th frame, drifting in between), and the sun's glare is dimmed by the clouds on screen.
- **From above** a strip is drawn every 8th frame, for the reflections. It was none.
- **WebGL 2** keeps its painted clouds. The richer ones are there to compare with `?richClouds=1`; `?clouds3d=0` shows the painted ones on WebGPU.
- **Memory** is `14.0 MiB`, given back when the level goes below High.
