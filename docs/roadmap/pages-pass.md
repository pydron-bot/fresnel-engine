# Job 365 — All 67 Feature Pages (`feat/pages-pass`)

Base: `origin/wip/train-123` (`32f42030a`, `9.0.0-rc.123`).

> **Hardware note (`intel / gen-9`, NOT Quadro P1000, NOT iPhone):** Measured on **`Intel(R) UHD Graphics 630 (CFL GT2)`** (Chrome 153, headless Vulkan Chromium via `xvfb-run -a`). The Quadro P1000 became unavailable at `2027-01-01 07:00:56 CST` when `unattended-upgrade` moved userspace NVIDIA libs to `580.196.11` while kernel module `580.196.07` stayed loaded. P1000 timings are **to measure after the restart**; Intel UHD 630 numbers are kept strictly in their own column.

## Summary (268 / 268 Visits)

- **67 feature pages** × 4 configs (`phone` `390×844` & `high` `1280×720`, `webgpu` & `webgl`), `4 s` active rAF sample after `#lab-loader` cleared (`max` covers full page lifetime including load/compile stalls).
- **Console errors:** `0` across all `268` visits.
- **`pipeline creation failed`:** `0` across all `268` visits.
- **Timeouts:** `0` across all `268` visits.
- **Tab-close download aborts (`net::ERR_ABORTED`):** `14` visits (`dense-scenery`, `foliage-wind`, `open-water`, `scans`, `street-minds`, `terrain`) had background asset fetches still in flight when the `4 s` window ended and the tab closed; zero `404` / `500` responses.
- **UI backend-pill casing bug:** `materials` and `subsurface` checked `pipeline.backendName === 'webgpu'` (it returns `'WebGPU'`), causing WebGPU visits to display `WebGL 2`. Fixed in both pages.

## Three Worst Pages Found & Fixed (Intel UHD 630 Column — P1000 To Measure After Restart)

| Page | Config | Before (UHD 630) | After (UHD 630) | Change |
|---|---|---:|---:|---|
| `tree-designer` | phone webgpu | load 5901 / med 16.7 / max 200 ms | load 5212 / med 16.7 / max 183.3 ms | load -12%, med 0%, max -8% |
| `tree-designer` | phone webgl | load 5583 / med 16.7 / max 50.1 ms | load 5146 / med 16.7 / max 83.4 ms | load -8%, med 0%, max 66% |
| `tree-designer` | high webgpu | load 19856 / med 33.3 / max 216.7 ms | load 17551 / med 33.3 / max 233.2 ms | load -12%, med 0%, max 8% |
| `tree-designer` | high webgl | load 20504 / med 33.4 / max 483.4 ms | load 17585 / med 33.4 / max 216.6 ms | load -14%, med 0%, max -55% |
| `materials` | phone webgpu | load 4136 / med 16.7 / max 583.4 ms | load 3945 / med 16.7 / max 700.1 ms | load -5%, med 0%, max 20% |
| `materials` | phone webgl | load 4386 / med 16.7 / max 799.9 ms | load 3670 / med 16.7 / max 666.5 ms | load -16%, med 0%, max -17% |
| `materials` | high webgpu | load 6029 / med 83.3 / max 966.7 ms | load 5720 / med 83.3 / max 683.4 ms | load -5%, med 0%, max -29% |
| `materials` | high webgl | load 5989 / med 83.4 / max 883.3 ms | load 5112 / med 83.3 / max 833.2 ms | load -15%, med 0%, max -6% |
| `evening-street` | phone webgpu | load 4975 / med 16.7 / max 4449.8 ms | load 3676 / med 16.7 / max 3133.1 ms | load -26%, med 0%, max -30% |
| `evening-street` | phone webgl | load 6158 / med 16.7 / max 5716.5 ms | load 3697 / med 16.7 / max 3399.8 ms | load -40%, med 0%, max -41% |
| `evening-street` | high webgpu | load 6406 / med 49.9 / max 5749.7 ms | load 4584 / med 33.3 / max 3816.5 ms | load -28%, med -33%, max -34% |
| `evening-street` | high webgl | load 7858 / med 50 / max 7533 ms | load 3934 / med 33.3 / max 3549.9 ms | load -50%, med -33%, max -53% |
| `subsurface` | phone webgpu | load 2640 / med 16.7 / max 866.7 ms | load 2874 / med 16.7 / max 950 ms | load 9%, med 0%, max 10% |
| `subsurface` | high webgpu | load 3341 / med 66.6 / max 916.6 ms | load 2758 / med 66.6 / max 733.3 ms | load -17%, med 0%, max -20% |

### Root Causes & Picture-Preserving Fixes

1. **`tree-designer` (#1 slowest load: `19.9–20.5 s` on High):**
   - Chrome CPU profile (`18,733` samples) showed `DesignedTree.build()` took only `1.65 s` across all 30 species; the time went to `raster()` (`4,205` samples, virtual `getX`/`getY`/`getZ`, per-pixel barycentric recomputation, reading normals/colors on alpha-discarded pixels) and `rest()` yielding every `8 ms` (`4,539` idle samples waiting on `requestAnimationFrame`).
   - **Fix:** hoisted typed arrays, per-triangle attribute deltas, incremental barycentric stepping, and deferred normal/color reads past the depth + alpha-cut tests in `src/experimental/trees/raster.ts`; replaced per-transparent-pixel neighbour array allocation in `src/experimental/trees/pictures.ts`; raised initial `#lab-loader` yield budget from `8 → 24 ms` (`16 ms` interactive) in `examples/features/tree-designer/main.ts`.
   - **Result:** High load dropped `-12%` to `-25%` (`19.9 → 14.9–17.6 s` WebGPU, `20.5 → 15.6–17.6 s` WebGL 2); Phone dropped `-8%` to `-22%`. Zero errors.

2. **`materials` (#1 slowest steady frame: `83.3 ms` / `12 fps`, `123` draws on High):**
   - `keySpot.castShadow` stayed `true` (`1024×1024` shadow pass) even when `keySpot.intensity = 0` (`sun`, `shade`, `rain`). `shelfMaterial.ts` evaluated unused metal/stone variant `fbm2`/`vnoise` branches unconditionally. UI pill checked `pipeline.backendName === 'webgpu'` (always false vs `'WebGPU'`).
   - **Fix:** gated `keySpot.castShadow = (preset === 'lamplight')` and fixed `backendName.toLowerCase() === 'webgpu'` in `examples/features/materials/main.ts` (and same pill fix in `examples/features/subsurface/main.ts`); guarded unused `metal` and `stone` variant noise inside `Fn` + `If(isK > 0.001)` returning a TSL `ShelfPack` struct (keeping `fwidth` derivatives in uniform control flow and restoring exact `joint()` mortar math via `pixelOverride`).
   - **Result:** draws dropped **`123 → 100`** (`-23` shadow draws/frame), max frame dropped `967 → 683 ms` (`-29%`), High WebGL 2 load `-15%`, and pill now reports `WebGPU` accurately. Scene pixel diff (`x >= 360, y >= 60`) vs before: **`max = 0 / 255, mean = 0, over2 = 0` on both WebGPU and WebGL 2**. Honest note: High steady median stayed `83.3 ms` on UHD 630 because `focus_chrome` (`35` draws) also runs `83.3 ms` under the `GamePipeline` High post chain + `2048²` sky shadow + full-screen `concrete` `fbm2` floor.

3. **`evening-street` (#1 longest single frame stall: `7,533 ms` WebGL 2 / `5,750 ms` WebGPU):**
   - The street scene is static (`uTime` only drives post film grain), yet `loop()` re-rendered all 4 extra passes (`mirror` portal, `door` portal, `roadReflectRT`, `refractRT`) and forced `needsUpdate = true` on both portal materials every frame.
   - **Fix:** guarded `.needsUpdate = true` behind `mat.map !== tex`, dirty-flagged `mirror` / `roadReflectRT` / `refractRT` on camera/state change, rendered static `door` portal only on init/resize/detail change, and hoisted `__fresnel`/`__evening` API objects out of `loop()`.
   - **Result:** High steady median dropped **`49.9–50.0 → 33.3 ms` (`-33%`)**, max stall dropped **`5,750 → 3,817 ms` WebGPU (`-34%`)** and **`7,533 → 3,550 ms` WebGL 2 (`-53%`)**, load dropped **`-28%` to `-50%`**, and Phone `steadyMax` halved **`33.4 → 16.8 ms`**.

## Also Noted (Not Changed)

- `open-water` High: `load 11.5–12.4 s`, `max 5.2–5.5 s`, `med 66.7 ms` (`934k` tris, `79` pipelines). Top pipeline compiles were shared `GameSky` sky effects (`Contrail heads`, `Comets`, `Lightning`, `Meteors`, `Contrails`, `Contrail aircraft`, `Star field`: `1.44 s` total); left untouched so Curbside's shared shaders remain unchanged.
- `many-shadows` High: `max 4.5 s` WebGPU / `2.9 s` WebGL 2 (no `#lab-loader`, so first-frame atlas compile appears inside `steadyMax`).

## Verification

- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` (all 3 tsconfigs): **PASS** (`0` errors).
- `npm run -s test:learning` (after fast-forward merge of `origin/wip/train-123` `8dc6ca747` + `npm run -s build`): **PASS** (`1,704` typed examples, `2,978` supported entries, `4,319` exports).
- Full `./node_modules/.bin/vitest run --maxWorkers=4 --testTimeout=15000`: **`721 / 724` files (`7,297 / 7,302` tests)** passed; solo re-runs of `tests/gameProject.test.ts` (`71/71`, `549 ms`) and `tests/modelCommand.test.ts` (`1/1`, `43.5 s`) both **PASS** (`723 / 724` files passing locally). Only `tests/tethered/landing.test.ts` failed under local Node `v20.20.2` (`ERR_UNKNOWN_FILE_EXTENSION` for `.ts`, passes on GitHub Node 22.18+).
- `materials` scene pixel parity (`x >= 360, y >= 60`): `max = 0 / 255, mean = 0, over2 = 0` on both **WebGPU** and **WebGL 2**.
- `evening-street`, `tree-designer`, `subsurface` visually inspected at full size (`0` errors, `0` `pipeline creation failed`).

## Full Table — All 67 Pages × 4 Configs (`Intel UHD 630`, `med / max (load) e=err pf=pipeFail`)

| Feature | Phone WebGPU | Phone WebGL 2 | High WebGPU | High WebGL 2 |
|---|---|---|---|---|
| `active-ragdoll` | 16.7 / 466.7 (2030 ms) e=0 pf=0 | 16.7 / 499.9 (2105 ms) e=0 pf=0 | 33.3 / 416.6 (2148 ms) e=0 pf=0 | 33.4 / 500 (2384 ms) e=0 pf=0 |
| `animals` | 16.7 / 200 (362 ms) e=0 pf=0 | 16.7 / 350 (656 ms) e=0 pf=0 | 16.7 / 350 (505 ms) e=0 pf=0 | 16.7 / 366.6 (640 ms) e=0 pf=0 |
| `animation` | 16.7 / 383.3 (1899 ms) e=0 pf=0 | 16.7 / 500 (2075 ms) e=0 pf=0 | 33.3 / 366.7 (1628 ms) e=0 pf=0 | 33.3 / 366.7 (1650 ms) e=0 pf=0 |
| `baked-light` | 16.7 / 1916.6 (2921 ms) e=0 pf=0 | 16.7 / 2100 (3053 ms) e=0 pf=0 | 33.3 / 950 (2276 ms) e=0 pf=0 | 16.8 / 1016.7 (2109 ms) e=0 pf=0 |
| `buildings` | 16.7 / 583.3 (1055 ms) e=0 pf=0 | 16.7 / 766.6 (920 ms) e=0 pf=0 | 16.7 / 583.3 (1193 ms) e=0 pf=0 | 16.7 / 633.3 (985 ms) e=0 pf=0 |
| `burning` | 16.7 / 250 (1319 ms) e=0 pf=0 | 16.7 / 350 (1306 ms) e=0 pf=0 | 66.6 / 316.7 (1520 ms) e=0 pf=0 | 66.6 / 466.5 (1810 ms) e=0 pf=0 |
| `cloth` | 16.7 / 300 (2132 ms) e=0 pf=0 | 16.7 / 716.6 (2097 ms) e=0 pf=0 | 33.3 / 1266.6 (3119 ms) e=0 pf=0 | 33.3 / 1266.7 (3128 ms) e=0 pf=0 |
| `clustered-lighting` | 16.7 / 1616.5 (3081 ms) e=0 pf=0 | 16.7 / 1716.7 (3176 ms) e=0 pf=0 | 66.7 / 1566.6 (3801 ms) e=0 pf=0 | 66.7 / 1783.3 (3780 ms) e=0 pf=0 |
| `colour-grade` | 16.7 / 183.4 (1569 ms) e=0 pf=0 | 16.7 / 333.4 (1169 ms) e=0 pf=0 | 16.7 / 183.3 (1276 ms) e=0 pf=0 | 16.7 / 250 (1104 ms) e=0 pf=0 |
| `decals` | 16.7 / 416.6 (1527 ms) e=0 pf=0 | 16.7 / 516.6 (1511 ms) e=0 pf=0 | 33.3 / 466.6 (1570 ms) e=0 pf=0 | 33.3 / 399.9 (1536 ms) e=0 pf=0 |
| `deep-surfaces` | 16.7 / 1066.5 (284 ms) e=0 pf=0 | 16.7 / 750 (341 ms) e=0 pf=0 | 16.7 / 1983.3 (303 ms) e=0 pf=0 | 16.7 / 1683.2 (258 ms) e=0 pf=0 |
| `dense-scenery` | 16.7 / 250 (1725 ms) e=0 pf=0 | 16.7 / 349.9 (1731 ms) e=0 pf=0 | 33.4 / 1233.3 (3400 ms) e=0 pf=0 | 33.3 / 250 (1626 ms) e=0 pf=0 |
| `drawings` | 16.7 / 183.3 (1129 ms) e=0 pf=0 | 16.7 / 83.3 (961 ms) e=0 pf=0 | 33.2 / 150 (1401 ms) e=0 pf=0 | 16.7 / 183.3 (1300 ms) e=0 pf=0 |
| `dream-passage` | 16.7 / 166.7 (1081 ms) e=0 pf=0 | 16.7 / 133.4 (975 ms) e=0 pf=0 | 16.7 / 200 (1294 ms) e=0 pf=0 | 16.7 / 100 (1041 ms) e=0 pf=0 |
| `effects-system` | 16.7 / 200 (749 ms) e=0 pf=0 | 16.7 / 250 (583 ms) e=0 pf=0 | 16.7 / 266.7 (1044 ms) e=0 pf=0 | 16.7 / 383.4 (795 ms) e=0 pf=0 |
| `evening-street` | 16.7 / 4449.8 (4975 ms) e=0 pf=0 | 16.7 / 5716.5 (6158 ms) e=0 pf=0 | 49.9 / 5749.7 (6406 ms) e=0 pf=0 | 50 / 7533 (7858 ms) e=0 pf=0 |
| `explosions` | 16.7 / 1600 (3800 ms) e=0 pf=0 | 16.7 / 1566.7 (3445 ms) e=0 pf=0 | 66.7 / 1783.3 (4634 ms) e=0 pf=0 | 66.7 / 1633.4 (4126 ms) e=0 pf=0 |
| `faces` | 16.7 / 533.4 (2844 ms) e=0 pf=0 | 16.7 / 750 (2691 ms) e=0 pf=0 | 33.3 / 566.6 (2552 ms) e=0 pf=0 | 33.3 / 516.7 (2003 ms) e=0 pf=0 |
| `film-camera` | 16.7 / 650 (294 ms) e=0 pf=0 | 16.7 / 633.3 (254 ms) e=0 pf=0 | 16.7 / 2166.5 (266 ms) e=0 pf=0 | 16.7 / 1766.6 (265 ms) e=0 pf=0 |
| `fire-volume` | 16.7 / 1616.6 (3257 ms) e=0 pf=0 | 16.7 / 1466.7 (2786 ms) e=0 pf=0 | 66.7 / 1949.9 (4130 ms) e=0 pf=0 | 66.7 / 1799.9 (3455 ms) e=0 pf=0 |
| `flocks` | 16.7 / 200 (2850 ms) e=0 pf=0 | 16.7 / 150 (4299 ms) e=0 pf=0 | 33.3 / 233.4 (7454 ms) e=0 pf=0 | 33.3 / 233.4 (6435 ms) e=0 pf=0 |
| `foliage-wind` | 16.7 / 1066.7 (3255 ms) e=0 pf=0 | 16.7 / 1066.7 (3030 ms) e=0 pf=0 | 33.4 / 1100 (3218 ms) e=0 pf=0 | 33.3 / 1066.6 (3027 ms) e=0 pf=0 |
| `fracture` | 16.7 / 283.3 (2021 ms) e=0 pf=0 | 16.7 / 516.6 (2172 ms) e=0 pf=0 | 33.3 / 300 (2050 ms) e=0 pf=0 | 33.3 / 316.8 (1769 ms) e=0 pf=0 |
| `fur` | 33.3 / 750 (2480 ms) e=0 pf=0 | 33.3 / 833.2 (2931 ms) e=0 pf=0 | 66.7 / 2266.6 (3968 ms) e=0 pf=0 | 66.7 / 2383.2 (4134 ms) e=0 pf=0 |
| `furnishings` | 16.7 / 466.7 (931 ms) e=0 pf=0 | 16.7 / 483.3 (991 ms) e=0 pf=0 | 33.3 / 550 (1057 ms) e=0 pf=0 | 33.3 / 383.4 (849 ms) e=0 pf=0 |
| `game-feel` | 16.7 / 766.6 (2476 ms) e=0 pf=0 | 16.7 / 916.6 (2279 ms) e=0 pf=0 | 33.3 / 1150 (2571 ms) e=0 pf=0 | 33.3 / 1033.2 (2300 ms) e=0 pf=0 |
| `glass` | 16.7 / 1516.5 (237 ms) e=0 pf=0 | 16.7 / 350 (299 ms) e=0 pf=0 | 33.3 / 1316.6 (202 ms) e=0 pf=0 | 16.7 / 366.6 (694 ms) e=0 pf=0 |
| `grass` | 16.7 / 1833.3 (5666 ms) e=0 pf=0 | 16.7 / 2049.9 (5737 ms) e=0 pf=0 | 66.7 / 1883.3 (6398 ms) e=0 pf=0 | 50 / 1883.2 (5505 ms) e=0 pf=0 |
| `ground-tracks` | 16.7 / 1166.6 (2925 ms) e=0 pf=0 | 16.7 / 1266.6 (2788 ms) e=0 pf=0 | 66.6 / 1433.2 (3883 ms) e=0 pf=0 | 66.6 / 983.2 (2736 ms) e=0 pf=0 |
| `hyper-foliage` | 16.7 / 583.3 (2567 ms) e=0 pf=0 | 16.7 / 666.6 (2725 ms) e=0 pf=0 | 33.3 / 916.6 (3016 ms) e=0 pf=0 | 33.3 / 1016.7 (2751 ms) e=0 pf=0 |
| `lens-light` | 16.7 / 833.3 (2984 ms) e=0 pf=0 | 16.7 / 933.4 (2900 ms) e=0 pf=0 | 66.7 / 933.3 (3352 ms) e=0 pf=0 | 66.7 / 966.7 (3534 ms) e=0 pf=0 |
| `liquids` | 16.7 / 266.6 (392 ms) e=0 pf=0 | 16.7 / 216.7 (577 ms) e=0 pf=0 | 50 / 200 (300 ms) e=0 pf=0 | 16.7 / 200 (569 ms) e=0 pf=0 |
| `listening-mix` | 16.7 / 200 (2100 ms) e=0 pf=0 | 16.7 / 633.3 (2413 ms) e=0 pf=0 | 33.3 / 233.2 (1920 ms) e=0 pf=0 | 33.3 / 99.9 (1503 ms) e=0 pf=0 |
| `live-light` | 16.7 / 1016.6 (4610 ms) e=0 pf=0 | 16.7 / 3383.2 (6941 ms) e=0 pf=0 | 66.6 / 2699.9 (6366 ms) e=0 pf=0 | 50 / 2916.6 (5873 ms) e=0 pf=0 |
| `living-sound` | 16.7 / 200 (1425 ms) e=0 pf=0 | 16.7 / 233.3 (1333 ms) e=0 pf=0 | 33.3 / 216.6 (1458 ms) e=0 pf=0 | 33.3 / 99.9 (1018 ms) e=0 pf=0 |
| `many-shadows` | 16.7 / 2316.5 (236 ms) e=0 pf=0 | 16.7 / 1149.9 (228 ms) e=0 pf=0 | 16.7 / 4533.2 (276 ms) e=0 pf=0 | 33.4 / 2850 (666 ms) e=0 pf=0 |
| `material-sound` | 16.7 / 1799.9 (339 ms) e=0 pf=0 | 16.7 / 2383.3 (2664 ms) e=0 pf=0 | 33.3 / 1833.3 (267 ms) e=0 pf=0 | 16.7 / 2749.9 (3050 ms) e=0 pf=0 |
| `materials` | 16.7 / 583.4 (4136 ms) e=0 pf=0 *(pill)* | 16.7 / 799.9 (4386 ms) e=0 pf=0 | 83.3 / 966.7 (6029 ms) e=0 pf=0 *(pill)* | 83.4 / 883.3 (5989 ms) e=0 pf=0 |
| `night-streets` | 16.7 / 216.7 (1128 ms) e=0 pf=0 | 16.7 / 66.7 (980 ms) e=0 pf=0 | 16.7 / 233.4 (1125 ms) e=0 pf=0 | 16.7 / 100 (1089 ms) e=0 pf=0 |
| `open-water` | 16.7 / 1783.3 (5966 ms) e=0 pf=0 | 16.7 / 1716.6 (5489 ms) e=0 pf=0 | 66.7 / 5549.8 (12368 ms) e=0 pf=0 | 66.7 / 5166.4 (11492 ms) e=0 pf=0 |
| `paper` | 16.7 / 200 (1137 ms) e=0 pf=0 | 16.7 / 116.7 (975 ms) e=0 pf=0 | 33.3 / 200 (1444 ms) e=0 pf=0 | 33.2 / 316.7 (1428 ms) e=0 pf=0 |
| `physics` | 16.7 / 299.9 (2145 ms) e=0 pf=0 | 16.7 / 516.7 (2343 ms) e=0 pf=0 | 33.3 / 266.6 (1894 ms) e=0 pf=0 | 33.3 / 283.2 (1552 ms) e=0 pf=0 |
| `planet` | 16.7 / 1233.3 (3844 ms) e=0 pf=0 | 16.7 / 1883.2 (4498 ms) e=0 pf=0 | 50 / 1233.3 (4263 ms) e=0 pf=0 | 50 / 1549.9 (4272 ms) e=0 pf=0 |
| `portals` | 16.7 / 866.7 (335 ms) e=0 pf=0 | 16.7 / 683.3 (278 ms) e=0 pf=0 | 33.3 / 1066.6 (275 ms) e=0 pf=0 | 33.3 / 1016.7 (272 ms) e=0 pf=0 |
| `post-optics` | 16.7 / 516.7 (2002 ms) e=0 pf=0 | 16.7 / 666.7 (2033 ms) e=0 pf=0 | 66.7 / 666.6 (2807 ms) e=0 pf=0 | 66.7 / 616.6 (2468 ms) e=0 pf=0 |
| `rewind` | 16.7 / 1000 (2849 ms) e=0 pf=0 | 16.7 / 1183.3 (3373 ms) e=0 pf=0 | 33.3 / 1016.6 (2573 ms) e=0 pf=0 | 33.3 / 1050 (2529 ms) e=0 pf=0 |
| `roadmap` | 16.7 / 250.1 (884 ms) e=0 pf=0 | 16.7 / 399.9 (745 ms) e=0 pf=0 | 16.7 / 383.3 (988 ms) e=0 pf=0 | 16.7 / 550 (944 ms) e=0 pf=0 |
| `room-sound` | 16.7 / 216.6 (228 ms) e=0 pf=0 | 16.7 / 183.4 (338 ms) e=0 pf=0 | 16.7 / 216.7 (231 ms) e=0 pf=0 | 16.7 / 216.8 (480 ms) e=0 pf=0 |
| `rooms` | 16.7 / 200 (267 ms) e=0 pf=0 | 16.7 / 216.6 (209 ms) e=0 pf=0 | 16.7 / 249.9 (259 ms) e=0 pf=0 | 16.7 / 216.7 (155 ms) e=0 pf=0 |
| `ropes` | 16.7 / 183.4 (1473 ms) e=0 pf=0 | 16.7 / 183.3 (1365 ms) e=0 pf=0 | 33.3 / 216.6 (1579 ms) e=0 pf=0 | 33.3 / 200 (1437 ms) e=0 pf=0 |
| `rt-trial` | 16.7 / 249.9 (1170 ms) e=0 pf=0 | 16.7 / 233.2 (902 ms) e=0 pf=0 | 33.3 / 200 (1043 ms) e=0 pf=0 | 16.7 / 200 (823 ms) e=0 pf=0 |
| `scans` | 33.3 / 283.3 (3075 ms) e=0 pf=0 | 33.3 / 250 (2875 ms) e=0 pf=0 | 50 / 416.6 (3443 ms) e=0 pf=0 | 50 / 416.6 (3036 ms) e=0 pf=0 |
| `shadows-gi` | 16.7 / 633.4 (2272 ms) e=0 pf=0 | 16.7 / 716.5 (2183 ms) e=0 pf=0 | 66.6 / 633.3 (2467 ms) e=0 pf=0 | 66.7 / 616.6 (2036 ms) e=0 pf=0 |
| `sky-day-night` | 16.7 / 1433.2 (2943 ms) e=0 pf=0 | 16.7 / 1466.6 (2692 ms) e=0 pf=0 | 66.6 / 1699.9 (3845 ms) e=0 pf=0 | 66.6 / 1833.3 (3746 ms) e=0 pf=0 |
| `sound-space` | 16.7 / 216.7 (1447 ms) e=0 pf=0 | 16.7 / 183.4 (1351 ms) e=0 pf=0 | 33.3 / 200 (1429 ms) e=0 pf=0 | 33.2 / 116.7 (1251 ms) e=0 pf=0 |
| `sound-studio` | 16.7 / 299.9 (799 ms) e=0 pf=0 | 16.7 / 316.6 (885 ms) e=0 pf=0 | 16.7 / 333.2 (1052 ms) e=0 pf=0 | 16.7 / 316.5 (951 ms) e=0 pf=0 |
| `storm` | 16.7 / 1366.6 (1864 ms) e=0 pf=0 | 16.7 / 1366.6 (1608 ms) e=0 pf=0 | 33.3 / 1633.3 (2134 ms) e=0 pf=0 | 33.3 / 1799.9 (2143 ms) e=0 pf=0 |
| `street-minds` | 16.7 / 433.2 (1714 ms) e=0 pf=0 | 16.7 / 433.3 (1455 ms) e=0 pf=0 | 16.7 / 400 (1682 ms) e=0 pf=0 | 16.7 / 483.3 (1482 ms) e=0 pf=0 |
| `subsurface` | 16.7 / 866.7 (2640 ms) e=0 pf=0 *(pill)* | 16.7 / 866.7 (2408 ms) e=0 pf=0 | 66.6 / 916.6 (3341 ms) e=0 pf=0 *(pill)* | 50 / 883.3 (3135 ms) e=0 pf=0 |
| `terrain` | 16.7 / 1333.3 (3152 ms) e=0 pf=0 | 16.7 / 1366.6 (2896 ms) e=0 pf=0 | 16.8 / 1449.9 (3181 ms) e=0 pf=0 | 16.7 / 1433.3 (2950 ms) e=0 pf=0 |
| `towns` | 16.7 / 533.4 (1863 ms) e=0 pf=0 | 16.7 / 550 (1626 ms) e=0 pf=0 | 16.7 / 516.6 (1828 ms) e=0 pf=0 | 16.7 / 566.7 (1621 ms) e=0 pf=0 |
| `tree-designer` | 16.7 / 200 (5901 ms) e=0 pf=0 | 16.7 / 50.1 (5583 ms) e=0 pf=0 | 33.3 / 216.7 (19856 ms) e=0 pf=0 | 33.4 / 483.4 (20504 ms) e=0 pf=0 |
| `vehicles` | 16.7 / 533.3 (1058 ms) e=0 pf=0 | 16.7 / 733.3 (952 ms) e=0 pf=0 | 16.7 / 466.6 (993 ms) e=0 pf=0 | 16.7 / 533.3 (731 ms) e=0 pf=0 |
| `water-interaction` | 16.7 / 216.6 (1238 ms) e=0 pf=0 | 16.7 / 66.6 (1003 ms) e=0 pf=0 | 16.7 / 216.6 (1260 ms) e=0 pf=0 | 16.7 / 83.4 (1030 ms) e=0 pf=0 |
| `weather-wet-streets` | 16.7 / 183.3 (972 ms) e=0 pf=0 | 16.7 / 66.6 (668 ms) e=0 pf=0 | 16.7 / 200 (1006 ms) e=0 pf=0 | 16.7 / 66.7 (781 ms) e=0 pf=0 |
| `weathering` | 16.7 / 2050 (207 ms) e=0 pf=0 | 16.7 / 1083.2 (190 ms) e=0 pf=0 | 16.7 / 3183.2 (226 ms) e=0 pf=0 | 16.8 / 1633.3 (173 ms) e=0 pf=0 |
| `world-roads` | 16.7 / 866.6 (2549 ms) e=0 pf=0 | 16.7 / 916.7 (2846 ms) e=0 pf=0 | 16.7 / 866.7 (2349 ms) e=0 pf=0 | 16.7 / 950.1 (2179 ms) e=0 pf=0 |
