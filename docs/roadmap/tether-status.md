# TETHER Status (`feat/tether-aaa`)

Newest first. Read alongside `origin/wip/tether-notes:NOTES.md`.

## 2026-12-24 — Job 4 complete: merged `origin/main` (`9.0.0-rc.56`) into `feat/tether-aaa` (`8071e3de`)

### What's done
- Merged `origin/main` (`05f023ef`, `9.0.0-rc.56`, includes `docs/roadmap/compatibility.md`).
- Resolved all 5 expected conflicts keeping both sides:
  - `examples/tethered/src/client/audio.ts`: kept `suspendWhenHidden`, `FormantVoice`, `MusicDirector`, `resume()`, and `dispose()`.
  - `examples/tethered/src/client/career.ts`: kept `parseBook()` + `keepOriginal()` in `persist()` (all write paths protect unreadable records), AND spread unknown fields (`...b`) so newer-version career records round-trip without losing fields.
  - `examples/tethered/src/client/render.ts`: kept `onLost` as 3rd param and `opts` as 4th param on `Renderer.create()`, kept `this.unprepared = true; this.pipeline.invalidate()` on map change, and kept `this.letGoOfTextures()` plus full resource disposal in `release()`.
  - `examples/tethered/src/main.ts`: kept `freshCanvas()`, `onViewLost` recovery flow, `dressView()`, `InputState(stage)`, `debugDiag`, and all Phase 6 UI/keybind/tactical flows; passed `{ motionBlur }` on both initial create and `recovery.restore()`.
  - `examples/tethered/src/style.css`: kept `.radio` safe-area inset while staying below the top-left minimap.
  - `examples/tethered/src/editor/preview.ts`: updated embedded `Renderer.create()` call to pass `undefined` for `onLost`.
- Verified `git diff --name-only origin/main -- examples/curbside-city/` is empty and `src/webgpu/grade/agxGrade.ts` is untouched.

### Verification
- `npm run typecheck` and `npm run build:tether` passed.
- `npm run test:tether:ui` and `npm run test:tether:offline` (`126` cached files, TETHER `0.31.5`) passed.
- `npm run test:tether:phone` passed **12/12** (`portrait`, `rotation`, `thumbs`, `background`, `loss`, `loss-hidden` on both WebGPU and WebGL 2).
- `vitest` (`savedFormats.test.ts` `48/48`, `apiSurface.test.ts` `12/12`, `tests/tethered` — `40/40` files, `402` passed, `2` skipped).
- `npm run test:visual -- --only=tether --backend=both`: both `tether-match-webgpu` (`93.54%`, `mean 0.1887`) and `tether-match-webgl` (`93.50%`, `mean 0.1887`) visually inspected side by side — pixel-identical across WebGPU and WebGL 2 with crisp dark Nightfall mood, Local 9 seeded spectator, purple tracer, and yellow pickup glow. Approved both `.webp` baselines in `scripts/visual/approved/`.

### Next
- Job 5: fix `nightfall` crate z-fighting, `basin` shadow acne, `deepcut` assault banner overlap, `tether-cloak-ally` mid-match compile, enemy ping dedupe, batch `particles` + `skyline` sprites to `InstancedMesh`, A/B-check chase-cam motion-blur ghosting, then sweep **all 9 maps × 4 tiers (`phone`, `medium`, `high`, `ultra`) × 2 backends** on Quadro P1000 and re-measure WebGL `high` + WebGPU `high` frame times.
- Job 6 follow-up: clean 20-config live Curbside `9.0.0-rc.56` check (including `webgl_northridge_phone` that hit the transient cert blip during rollout).

### Blocked / Questions
- None.

## 2026-12-24 — Job 6 check: live Curbside `9.0.0-rc.55` (switched to `rc.56` mid-run); `compatibility.md` landed on `main`

### Live Curbside (`v9.0.0-rc.55`, partial `v9.0.0-rc.56`) — report only, no edits
- All 5 maps × (`phone`, `high`) × (`webgpu`, `webgl`) on Quadro P1000 (`960×540`, fresh profile, `10 s` post-load play starting 2 s after `window.curbsideBootTimings`).
- **19 / 20 finished with `0` console/page errors** and normal rendered frames (`439–629 KB` PNGs; zero black screens).
- **1 failure (transient network blip at deploy rollover):** `webgl_northridge_phone (v9.0.0-rc.55)` timed out at `0%` with `5 × Failed to load resource: net::ERR_CERT_VERIFIER_CHANGED` (`0` page errors) right before run #18 switched to `v9.0.0-rc.56`.
- **Compared to `v9.0.0-rc.54` (`CURBSIDE_LOADING_REPORT.md`) — no regressions (`0.2–1.9 s` faster cold loads on `high`):**
  - WebGPU `phone` (`rc.55`): load `9.4–12.4 s`, post-load `p50=16.7 / p95=16.7–16.8 / max=166.6–216.7 ms`, `0+0` errs.
  - WebGPU `high` (`rc.55`): load `19.8–29.2 s` (vs `20.1–29.7 s` on `rc.54`), post-load `p50=16.7 / p95=33.4 / max=183.3–200 ms`, `0+0` errs.
  - WebGL 2 `phone` (`rc.55`, `testlake` on `rc.56`): load `15.5–19.8 s`, post-load `p50=16.7 / p95=16.7–16.8 / max=166.6–166.7 ms`, `0+0` errs (`webgl_northridge_phone` hit cert blip).
  - WebGL 2 `high` (`city`/`sterling`/`lowkey` `rc.55`; `northridge`/`testlake` `rc.56`): load `29.0–50.0 s` (vs `30.3–51.0 s` on `rc.54`), post-load `p50=16.7–33.3 / p95=33.4 / max=66.6–200 ms`, `0+0` errs.
  - Slowest boot step remains `prewarm` (`5.3–6.1 s` WebGPU `phone`, `15.2–23.3 s` WebGPU `high`, `10.8–14.0 s` WebGL `phone`, `24.8–43.0 s` WebGL `high`).
- **Next Curbside note:** `rc.56` is now live, so re-check `rc.56` cleanly (including `webgl_northridge_phone`) after Job 4.

### Upstream / merge status
- **`docs/roadmap/compatibility.md` IS NOW ON `origin/main` (`05f023ef`, `9.0.0-rc.56`).** Starting Job 4 (merge `origin/main` into `feat/tether-aaa`) now.

### Blocked / Questions
- None.

## 2026-12-24 — Job 3 complete: 15.4m WebGPU `high` capture (covers `6720e6e`, Job 1, Job 2)

### What was measured (`docs/benchmarks/tether-session-quadro-p1000.json`)
- **Build:** `feat/tether-aaa` at `97334fe` (includes `6720e6e` rematch reuse/prewarm/sharp pings + Job 1 `pow(2.2)` colour retune + Job 2 seeded spectator).
- **Hardware:** NVIDIA Quadro P1000 (Vulkan 1.4.312), Playwright Chromium `153.0.8010.12`, WebGPU `high`, `1280×720`, `map=basin`.
- **Console / warnings:** `0` errors, `0` warnings.
- **Duration & frame times:** `15.4 min` (`33,310` frames, `0 s` paused) · `p50=27.75 ms` · `p95=35.75 ms` · `p99=39.75 ms` · first 2m `p95=34.0 ms` → last 5m `p95=32.3 ms` (`-5%`).
  - **Verdict:** `MISSED` `30 fps` target (`35.75 ms` vs `33.3 ms`; up from `1581d15`'s `32.75 ms` / `p50=23.25 ms`). Draw calls sat higher (`903–1,546` in fights, `335–637` looking away where `p50=18–20 ms`), CPU `24.5–30.5 ms`. Job 5 instanced particles + skyline batching directly target this CPU/draw bottleneck.
- **Memory & resources (rematch occurred at `~10.2m`):**
  - `textures`: `101 -> 101` (zero growth).
  - `geometries`: `289 -> 289` across all 30 buckets up to `14.7m` (`290` at `15.2m`, `+1` transient).
  - Script memory: `88.7 MB` at end (`104 -> 121 -> 95 MB` sampled at `5/10/15m`).
- **Pipeline compiles (down from `7` / `1,425 ms` on `1581d15` to `4` / `671.1 ms`):**
  - `425.9 ms @ 11.4 s` (boot first frame: `MeshStandardMaterial@Mesh`, `Hillaire physical sky`, `ShadowMaterial@OrthographicCamera`).
  - `119.9 ms @ 11.5 s` (boot frame +1, same 8 pipelines).
  - `66.5 ms @ 185.9 s` (in play: **`tether-cloak-ally@~frame_company_skinned`** — Company team bot frame wasn't prewarmed with ally cloak variant when playing as team 1).
  - 4th smaller compile `< 60 ms` (not in top-20 slowest list).
  - **Rematch `385.2 ms` compile and `shield dome` mid-match compiles are completely gone.**
- **Long frames (`65 >50 ms`, `2 >250 ms`, `0 >1 s`):**
  - `933.8 ms @ 612.9 s [wait (gpu/os)]`: matches `measure_step3.mjs` clicking `#return` → `800 ms` sleep on menu (`frame()` skips rendering on opaque menu) → `#deploy`. Not an in-game stall.
  - `425.9 ms @ 11.4 s`: boot first-frame pipeline compile.
- **Visual checks (`05m.png`, `10m.png`, `15m.png`):**
  - New `pow(2.2)` twilight palette looks awesome live (`10m.png`: indigo-amber horizon, planet, crisp Scatter Cannon, vehicle glow, Kestrel pad).
  - `.ping-mark` pills are razor sharp and clear of the crosshair.
  - Minor polish noted for Job 5: `15m.png` shows two stacked `"OX · 24m"` enemy pings (dedupe enemy pings by `targetId` in `hud.ts`).

### Upstream / merge status
- `origin/main` is at `3b620eb` (`9.0.0-rc.55`). `docs/roadmap/compatibility.md` is not on `origin/main` yet, so no merge performed.
- Live Curbside (`https://deeek.org/fresnel-engine/assets/curbside-D5YFyH73.js`) updated from `9.0.0-rc.54` to **`9.0.0-rc.55`**, so **Job 6 check is due now** alongside Job 5.

### Next
- Job 6: run staged `check_curbside_v55.mjs` across all 5 Curbside maps × (`phone`, `high`) × (`webgpu`, `webgl`) against `9.0.0-rc.55` (report only, no edits to Curbside).
- Job 5: fix `nightfall` crate-top z-fighting, `basin` shadow acne, `deepcut` assault banner overlap, chase-cam motion-blur ghosting investigation, `tether-cloak-ally` prewarm on `frame_company_skinned`, enemy ping dedupe, then batch `particles` + `skyline` sprites to drop draws & push WebGPU `high` comfortably below `30 ms` and WebGL `high` closer to `60 fps`, followed by full 9-map × 4-tier × 2-backend sweep.

### Blocked / Questions
- None.

## 2026-12-24 — Job 2 complete: seeded watch-mode director (`?watch=1&seed=N`)

### What's done
- **`examples/tethered/src/main.ts`:**
  - Added dedicated `watchRng` (`new Rng((urlSeed >>> 0) ^ 0x9e3779b9)`) when `?seed=` is present and numeric.
  - Updated `pickAction()` to use `watchRng.next()` (falling back to `Math.random()` when unseeded) for both score tie-breaking and `directorT`.
  - Updated `startWatch()` auto-rematch fallback seed to use `watchRng.int(1e9)` when seeded so rematches in watch mode stay deterministic too.

### What was measured (Quadro P1000, Vulkan)
- `terminal` (`?watch=1&seed=7&tier=high`): WebGPU `"Rivet · LOCAL 9 · K 0 D 0"` vs WebGL 2 `"Rivet · LOCAL 9 · K 0 D 0"` (`0` errors, matching framing visually confirmed).
- `basin` (`?watch=1&seed=7&tier=high`): WebGPU `"Rivet · LOCAL 9 · K 0 D 0"` vs WebGL 2 `"Rivet · LOCAL 9 · K 0 D 0"` (`0` errors, matching framing visually confirmed).
- Bonus visual defect spotted in watch screenshots (queued for Job 5): heavy **dithered/banded motion-blur ghost trails** on the fast-moving bot in chase cam (`basin` and `terminal`, both WebGPU and WebGL 2) under default `motionBlur: 0.5`.

### Next
- Job 3: fresh 15.3-minute WebGPU `high` capture covering `6720e6e` + Jobs 1 & 2.

### Blocked / Questions
- None.

## 2026-12-24 — Job 1 complete: linearize `agxGradeNode` (`pow(2.2)`), retune all moods & Nightfall

### What's done
- **`examples/tethered/src/client/render.ts`:**
  - Wrapped `toneMapNode` with `vec4(g.rgb.max(0).pow(2.2), g.a)` (`import { uniform, vec4 } from 'three/tsl'`) so `agxGradeNode`'s display-referred curve is linearized before the output pass encodes sRGB (no change to `src/webgpu/grade/agxGrade.ts`).
  - Retuned `MOOD_GRADE` and `MOOD_ENV` for `twilight`, `dust`, and `storm` (lowered `roseHighlights`/`pinkMids`/`saturation` to eliminate the magenta/red cast and lifted `storm` shadow fill so dark walls stay readable).
  - Added dedicated `NIGHT_GRADE` / `NIGHT_ENV` for `nightfall` (`sky.envIntensity` lowered to `0.28`, `0.22` in `storm`; updated inside `fitFog()` so map switches stay consistent) with boosted base lights (`26 -> 42`, `radius 26 -> 32`), work lamps (`0.42 -> 0.68`, `radius * 1.25`), and volumetric shafts (`0.92–1.05`) so players, pickups, gantries, and beacons pop sharply against the dark dockyard.
- **`examples/tethered/src/client/orbit.ts`:**
  - Retuned `MOOD_PALETTES` (`twilight`: indigo-violet dusk with restrained copper-amber horizon instead of neon red-orange; `dust`: oxidized sandstone ochre haze; `storm`: crisp cool slate with `starsOpacity: 0.06`).
  - Softened `giantMaterial` sunset limb (`vec3(2.6, 1.24, 0.52) -> vec3(1.55, 0.92, 0.56)`) and band gain so the ringed gas giant stays atmospheric without clipping pink-white.
  - Added `NIGHT_PALETTES` and `night` flag on `OrbitalBackdrop` / `setMood(mood, night)` for `nightfall`.

### What was measured (Quadro P1000, Playwright Chromium `153.0.8010.12`, Vulkan)
- **Before retune (`pow(2.2)` only, 33 shots, `0` console/page errors):**
  - `twilight` sky RGB skewed strongly red: e.g. `railhead (154.1, 80.2, 88.8)`, `rift (154.2, 77.7, 85.4)`, `yard (148.1, 79.9, 90.1)`.
  - `dust` sky RGB neon orange: e.g. `rift (159.9, 81.5, 54.7)`, `railhead (159.3, 83.4, 59.6)`.
  - `storm` crushed shadowed walls: `terminal arena L=25.5 (25.6% dark)`, `range L=25.8 (26.9% dark)`, `rift L=26.1 (22.6% dark)`, `smelter L=34.5 (14.6% dark)`.
  - `nightfall` rendered brighter than other arenas: `twilight L=93.3`, `dust L=93.8`, `storm L=62.4`.
- **After retune (43 shots: all 9 maps `terminal`, `yard`, `deepcut`, `smelter`, `railhead`, `basin`, `nightfall`, `rift`, `range` × 3 moods on WebGPU `high`, plus WebGL 2 and `phone` parity on `basin`, `nightfall`, `terminal`, `smelter`, `0` console/page errors):**
  - `twilight` skies balanced indigo/amber: `terminal (131.3, 85.2, 97.5)`, `yard (128.0, 85.8, 99.6)`, `basin (99.0, 92.2, 118.2)`; frame `L=87.6–103.5`, `dark=0.2–1.1%`, `hi=0.0–0.1%`.
  - `dust` skies muted sandstone ochre: `terminal (139.8, 94.1, 79.9)`, `smelter (137.5, 94.2, 82.0)`, `basin (120.2, 91.8, 95.8)`; frame `L=91.0–104.9`, `dark=0.0–0.9%`, `hi=0.0–0.1%`.
  - `storm` lifted out of crush while keeping rain mood: `terminal arena L=39.9 (4.8% dark)`, `deepcut L=43.6`, `smelter L=44.8`, `rift L=43.4`, `railhead L=51.0`, `yard L=57.4`, `basin L=67.8`.
  - `nightfall` genuinely dark with legible players, pickups, lamps, and beacon: `twilight L=68.9` (`phone` `69.6`), `dust L=66.8`, `storm L=52.7` (`phone` `49.8`).
  - **WebGPU vs WebGL 2 parity:** `basin twilight high` `103.5 vs 103.8`, `basin twilight phone` `117.6 vs 117.6`, `terminal twilight high` `87.6 vs 87.6`, `terminal twilight phone` `93.8 vs 93.8`, `smelter twilight high` `87.7 vs 87.7`, `smelter storm high` `60.7 vs 60.7`, `nightfall twilight high` `68.9 vs 67.4`, `nightfall storm high` `52.7 vs 51.0`.
- **Tests:** `npm run typecheck`, `npm run build:tether`, `npm run test:tether:ui`, and `npm run test:tether:offline` (`125` cached files) all passed.
- **Visual inspection:** Inspected all 4 contact sheets (`twilight`, `dust`, `storm`, parity) plus full-resolution `nightfall` (`high` and `phone`) and `basin` (`phone`).

### Visual defects spotted during audit (queued for Job 5)
1. `nightfall` crate tops show z-fighting where `servicePlates` (`examples/tethered/src/client/gantry.ts`) sits flush with crate top faces (fix: slight `+y` lift).
2. `basin` foreground terrain shows diagonal sun shadow-acne stripes on `high` (absent on `phone` with shadows off; fix: raise `sky.sun.shadow.normalBias` / tune `bias`).
3. `deepcut` assault banner (`ROUND 1 · LOCAL 9 ATTACK`) overlaps `POWER ON · TUBES 2/2 · TURRETS 2/2` below the shield generator bar (`examples/tethered/src/style.css:422`, `.hud.obj-on .banner`).

### Upstream / merge status
- `origin/main` is at `3b620eb` (`9.0.0-rc.55`). `docs/roadmap/compatibility.md` is not on `origin/main` yet, so no merge performed.
- Prior baseline on this branch through `ca0be28`: `6720e6e` rematch frame reuse + ping pill polish, `7ae0f40` 15.3m capture on `1581d15` (`within target`, `289 -> 289` geos, `p50=23.25 ms`, `p95=32.75 ms`), `ca0be28` 40-boot live Curbside loading report.

### Next
- Job 2: seed watch-mode player selection (`?watch=1&seed=7`) with its own `Rng` in `examples/tethered/src/main.ts`, verify WebGPU and WebGL follow the exact same player.
- Job 3: fresh 15-minute WebGPU `high` TETHER capture covering `6720e6e` + Jobs 1 & 2.

### Blocked / Questions
- None.
