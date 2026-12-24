# Hardware GPU Test & 15-Minute Session Report — Quadro P1000

- **Date:** 2026-12-24
- **Branch:** `feat/tether-aaa`
- **Hardware GPU:** NVIDIA Quadro P1000 (`4096 MiB`, driver `580.196.07`, WebGPU adapter `nvidia pascal`, WebGL `ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Quadro P1000 (0x00001CB1)), NVIDIA)`, `software=false`)
- **Browser:** Chromium `153.0.8010.12` (windowed via `xvfb-run -a`, `headless: false`, Vulkan backend)
- **Viewport:** `1280×720` at DPR `1×`
- **Host:** Linux x86_64, 6 cores, 16 GB RAM, Node `v20.20.2`

> `/tmp` was 80% full (6.0/7.5 GB used by unrelated directories), causing initial Chromium `FILE_ERROR_FAILED` / `ERR_INSUFFICIENT_RESOURCES` / `SIGSEGV` crashes and Vitest `EDQUOT`. All browser and test runs below used `TMPDIR=/dev/shm/pw-tmp`.

---

## 1. Branch Verification (Step 1)

- **GitHub Actions workflow (`Build, Test & Deploy to GitHub Pages`):** Not dispatched remotely because `gh` CLI and `GITHUB_TOKEN`/`GH_TOKEN` are unavailable in this environment.
- **`npm run typecheck`:** Passed (0 errors).
- **`npm run test:tether:ui`:** Passed (0 errors).
- **`npm run test:tether:offline`:** Passed (125 cached files after Step 2 build, manifest, installability, offline gameplay, `editor.html`, `lab.html`, `anim.html`, independent root install).
- **`npm test` (full 361-file suite):** 360/361 passed (2,738 passed | 2 skipped) on initial run; `tests/dmsLearnedPolicy.test.ts` hit parallel CPU contention (`0.456 ms` vs `0.45 ms`) and passed 8/8 solo.
- **`npm run test:tether:online`:** Blocked on this host — requires `node:sqlite` (Node 22.5+ / Node 24 in CI; host has `v20.20.2`).

---

## 2. TETHER Real-GPU Matrix — Before & After Step 2 Fixes

Commit `c64e29f` fixed:
1. **`webgpu_ultra` black screen (Tint IR crash):** Materialized `.rgb.toVar()` / `hSharp.toVar()` in `TaauNode` (`src/webgpu/post/cameraOptics.ts`).
2. **Ultra volumetric whiteout:** Added `volumetric: false` in `examples/tethered/src/client/render.ts` alongside `fog: false, froxelFog: false, farFog: false`.
3. **Floodlight floating cones & harsh top edge:** Added top fade `smoothstep(1.0, 0.86, v)`, `pow` NaN guards, reduced `peakOpacity` (`0.085` / `0.13` storm), and anchored every lamp with instanced industrial housings, emissive lenses, and masts (`floodlights.ts`).
4. **Basin rim vertical stripes:** Replaced per-cell `hash(ix, iz)` white noise with smooth multi-octave trig ridges and disabled terrain shadow casting (`render.ts`).
5. **`.weapon` HUD occlusion:** Removed the `592×215 px` opaque card behind `.weapon` and added tight backing pills for `.wname`/`.wammo`/`.walt`/`.wnade`/`.wability` (`lobby.css`).
6. **Live tier-switch freezes (2.8–7.2 s → 101–200 ms) & post-boot Deploy overlay:** Re-enabled `asyncApply: true`, moved pre-pass-hidden map objects under one persistent `prePassHidden` group, removed redundant `pipeline.invalidate()` on map change, and passed initial `motionBlur` into `Renderer.create()` so high/ultra compile once during boot prewarm.
7. **Other:** Disabled shadow casting on GLB decals/banners/glows/visors/lights (`assets.ts`), tightened bullet decals, fixed `release()` cleanup leak, and mounted `DebugDiagnostics` (`F3` → **Save session**) behind `?fresneldev=1` (`main.ts`).

| Config | Boot | p50 (ms) | p95 (ms) | Errors | Notes |
|---|---|---|---|---|---|
| `webgpu_phone` | 6.6 s | 16.7 | 33.4 | 0 | Clean, `>50=0` |
| `webgpu_low` | 6.7 s | 16.7 | 33.4 | 0 | Clean, `>100=0` |
| `webgpu_medium` | 6.9 s | 16.7 | 33.4 | 0 | Clean, `>50=0` |
| `webgpu_high` | 12.0 s | 33.4 | 50.0 | 0 | Down from 50 / 116.7 ms |
| `webgpu_ultra` | 12.1 s | 33.3* | 33.4* | 0 | *After `volumetric: false` (`check_ultra.mjs`); was black screen + 6 Tint IR errors |
| `webgl_phone` | 6.9 s | 16.7 | 33.4 | 0 | Clean, `>50=0` |
| `webgl_low` | 7.1 s | 33.3 | 33.4 | 0 | Clean, `>50=0` |
| `webgl_medium` | 7.3 s | 33.3 | 33.4 | 0 | Clean, `>50=0` |
| `webgl_high` | 13.2 s | 66.6 | 66.7 | 0 | Draw-call bound on Quadro P1000 |
| `webgl_ultra` | 13.4 s | 50.0* | 66.7* | 0 | *After `volumetric: false`; was 83.3 / 100 ms |

Verified visual parity captures:
- [tether-webgpu-ultra-verified.png](tether-webgpu-ultra-verified.png)
- [tether-webgl2-ultra-verified.png](tether-webgl2-ultra-verified.png)

---

## 3. 15-Minute Session Measurements (`npm run session -- <file> --fps=30 --minutes=15`)

Both games were captured sequentially (never concurrently) via `fresnel-session-v1`:
- **TETHER:** [tether-session-quadro-p1000.json](tether-session-quadro-p1000.json)
- **Live Curbside (`v9.0.0-rc.53`):** [curbside-session-quadro-p1000.json](curbside-session-quadro-p1000.json)

| Metric | TETHER Before (`570e87a`, `high`) | TETHER After (`2e2a3e4`, `high`) | Live Curbside (`9.0.0-rc.53`, `high`) |
|---|---|---|---|
| URL | `index.html?map=basin&fresneldev=1` | `index.html?map=basin&fresneldev=1` | `https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&fresneldev=1` |
| Backend / Tier | WebGPU / `high` | WebGPU / `high` | WebGPU / `high` |
| Played | 15.7 min (20,036 frames, 0 s paused) | 15.3 min (36,639 frames, 0 s paused) | 15.1 min (46,048 frames, 0 s paused) |
| First frame / ready | 13,522 ms / 13,792 ms | 11,579 ms / 11,701 ms | 7,843 ms / 27,815 ms |
| **Median (`p50`)** | 48 ms | **25.25 ms** (−47%) | 18.75 ms |
| **p95 / p99** | 56.5 ms / 62 ms (MISSED) | **32.5 ms / 36.5 ms** (last 5m p95: 33.5 ms, +0.2 ms over) | 25.75 ms / 38.75 ms (within target) |
| Drift | 58.8 → 53.4 ms (`-9%`) | 31.0 → 33.5 ms p95 (`+8%`) | 27.4 → 21.8 ms (`-20%`) |
| Long frames (>50 / >250 / >1000 ms) | 6,819 / 3 / 1 | **34 / 3 / 0** (−99.5% `>50 ms`) | 26 / 0 / 0 |
| Pipeline compiles / Shader builds | 18 (`3,578 ms`) / 53 (`4,014 ms`) | **6 (`1,425 ms`) / 2 (`128 ms`)** | 2 early (`170.9`, `101.9 ms`) |
| Worst stalls | `1,297.3 ms` @ 13.5 s (compile), `976.2 ms` @ 616.7 s (wait), `913 ms` @ 617.6 s (compile) | `916.8 ms` @ 613.1 s (wait), `662.7 ms` @ 11.6 s (compile), `319.1 ms` @ 613.5 s (compile on rematch) | `170.9 ms` @ 27.7 s (compile), `101.9 ms` @ 27.8 s (compile), `99.7 ms` @ 611.3 s (wait) |
| Draws / Tris | 1,096–2,743 draws / 371k–486k tris | **351–1,300 draws** / 292k–477k tris | 128–356 draws / 439k–1,194k tris |
| Textures (end) | 231.4 MB (94 → 95 tex) | 233.4 MB (101 → 101 tex) | 268.1 MB (146 → 146 tex) |
| Script memory (end) | 150.9 MB | **116.1 MB** (−23%) | 299.9 MB |
| Geometries | 339 → 447 (+108) | 313 → 357 (flat 4.7–9.7m) → 415 on rematch* | 544 → 546 (+2) |
| Console errors | 0 | 0 | 4 before fix → **0 after live `flatSwizzles.ts` fix** |

*\*Post-capture follow-up patched uncached `bladeGroup()`/`shieldBubble()` geometries in `models.ts`, disposed `shield.material` in `releaseFrames()`, and prewarmed `cloakMat` on a `SkinnedMesh` (`render.ts`). Verified baseline `277` geos, `beaconDelta: +1`, `rematchDelta: 0`, `test:tether:ui` & `test:tether:offline` passed.*

### Faults Recorded — TETHER (open follow-ups)
1. **Draw-call bottleneck (`2,017–2,743` draws on `high`):** Primarily unmerged bot frame GLB sub-meshes + uninstanced props, holding `p50` at 48 ms (~21 fps) on Quadro P1000 instead of 60 fps.
2. **In-play pipeline compiles:** `1,297.3 ms` @ 13.5 s (`scatter_cannon`, `Open reflex • charge rail`, `forearmR_5`, `SpriteMaterial`) and `913 ms` @ 617.6 s (`ShadowMaterial@forearmL_2` on rematch) because not all weapon/frame/sprite materials are prewarmed at boot.
3. **Geometry growth (`339 → 447`, +108 over 15.7 min):** Steady small leak across spawns/rematch worth auditing (`dispose` on dynamic pickups/beams/rematch frames).
4. **Overlapping world-space `RALLY` / teammate markers:** Multiple callout diamonds stack on top of each other without spacing — see [tether-fault-15m-rally-overlap.png](tether-fault-15m-rally-overlap.png).

### Faults Recorded — Live Curbside `v9.0.0-rc.53` (reported only; Curbside NOT modified)
1. **4 WebGPU Tint IR shader pipeline errors at 22.8 s** (red `Debug (4)` badge all session):
   `renderPipeline_hyper-impostor:oak_364`, `birch_370`, `spruce_376`, `maple_382`:
   `An error occurred while generating Tint IR: error: swizzle view instruction still has usages after lowering`
2. **Bus-stop awning camera clip + dithered stripe artifact:** At 5 min, the chase/on-foot camera clips inside a `CITY BUS STOP` awning with speckled orange/white dithered stripes cutting through building geometry — see [curbside-fault-05m-tint-and-clip.png](curbside-fault-05m-tint-and-clip.png).
3. **Early in-play pipeline compiles:** `170.9 ms` @ 27.7 s and `101.9 ms` @ 27.8 s (`MeshBasicNodeMaterial@Mesh [OrthographicCamera]`).
4. **Left-side HUD card (`CURBSIDE · THE CITY`) starts expanded** even with `?play=1&view=chase`, obscuring ~25% of the left viewport; minor stop-sign back/bar alignment visible in [curbside-fault-end-dbg4.png](curbside-fault-end-dbg4.png).

---

## 4. Merge `main` (Step 4)

Checked `origin/main` repeatedly (latest fetch: `9e916b9`, `release: 9.0.0-rc.53`). Neither `origin/wip/reliability-merged` nor `origin/wip/compat-merged` is an ancestor of `origin/main` yet, so `main` was **not** merged into `feat/tether-aaa`. Once those branches land on `main`, merge `origin/main`, resolve expected conflicts in `examples/tethered/` (`src/main.ts`, `src/style.css`, `src/client/render.ts`, `src/client/audio.ts`, `src/client/career.ts`), and re-verify legacy career loading and lost-device GPU recovery.
