# Open Water Pro — Job 75 Fix & Real-GPU Verification Report

- **Branch:** `feat/water-pro` (commits `4d67a6a1` → `729eee7f`; **not merged** into `main`)
- **Base:** `9.0.0-rc.81` (`e60b7c67`) / Job 74 (`cc6b12c7`)
- **Hardware:** NVIDIA Quadro P1000 (Pascal, driver `580.196.07`), Chrome 153, real Vulkan WebGPU (`vendor: "nvidia"`, `architecture: "pascal"`, **not** SwiftShader)
- **Reference target (descriptive only — zero paid code/shaders/assets copied or committed):** [Water Pro v4](https://threejsroadmap.com/assets/water-pro-v4)
- **Console hygiene:** `0` errors and `0` shader/WGSL warnings across all 12 `timestamp-query` benchmarks and all captures (`favicon.ico` answered `204`).
- **Unit tests:** `vitest run` — all 6 core water suites passed (`17/17` assertions; `tests/kelvinWake.test.ts` updated crest foam decay `0.048 → 0.035` after catching a contrast shortfall at 15 kt).
- **Zero-regression note:** `src/webgpu/water/stormSea.ts` changes only apply when `proExt` is supplied (`baselineOnly` / `phone` / WebGL 2 stay identical).

## Proof Sheets (`docs/benchmarks/j75_proof/`)

- [j75_quad_compare.webp](./j75_proof/j75_quad_compare.webp) — **4-way side-by-side (`OLD | Job 73 | Job 74 | NEW Job 75`)**, identical cameras across `Open sea`, `Island & quay`, `Boat top`, and `Underwater`
- [j75_wind_foam_sweep.webp](./j75_proof/j75_wind_foam_sweep.webp) — Identical noon camera, frozen `t = 8.5 s`: `0, 4, 10, 17, 25 m/s`, `Foam only` (`10` & `25 m/s`), and night quay lamps
- [j75_shadows_and_surf.webp](./j75_proof/j75_shadows_and_surf.webp) — Top-down shadows (`Job 73`, `Job 74`, `NEW`), hero 3-line surf & rock foam, moving sun (`-140°` vs `-40°`), moving boat shadow (`autoUpdate=false` vs `needsUpdate=true`)
- [j75_wake_and_drops.webp](./j75_proof/j75_wake_and_drops.webp) — Calm `5 / 15 / 30 kt` Kelvin V-wake from above, stern 3D chase (`22 kt`), and 4-frame surfacing lens drop sequence (`t + 0.1..1.6 s`)

---

## All 7 Job 75 Items — What Changed & Honest Visual Verdict

| # | Item | Fix | Measured / Visual Result | Verdict |
|---|---|---|---|---|
| **1** | **Island tree shadows lost** | Found root cause in Three.js r186 `WebGPURenderer`: `ShadowNode` checks **`light.shadow.autoUpdate` / `light.shadow.needsUpdate`**, **ignoring** `renderer.shadowMap.autoUpdate`. Set `sun.shadow.autoUpdate = false`, baked shadows first with `dryOnlyGroup.visible = true`, paused `sun.shadow.needsUpdate` during `refractRT` & `lensRT`, and added `webglcontextrestored` + `rebakeShadows()`. | Tree-ROI dark pixels (`lum < 68`): `NEW = 11,955 (9.61%)` vs `OLD = 11,746 (9.44%)` (matches Job 73 visually). **Moving sun** (`-140° → -40°`) shifts shadows cleanly (`centroid x: 224.8 → 229.4`, `y: 184.2 → 189.4`). **Moving boat shadow on quay** stays frozen with `autoUpdate=false` (`x = 185.2`) and jumps cleanly when `sun.shadow.needsUpdate = true` (`x = 201.5`, `+16.3 px`). **Lost device:** `webglcontextrestored` sets both flags; WebGPU `device.lost` requires full renderer recreation in Three r186. | **Fixed & Verified** |
| **2** | **Foam nearly gone** | Lowered FFT Jacobian breaking threshold (`0.76 → 0.83`), gated open-sea foam smoothly off at `0–4 m/s`, balanced torn 3-scale wisps (`pow 1.12`, `core 0.54..1.08`, `cover 1.0..1.48`), and tuned wind-aligned Langmuir lanes (`streakMask 0.49..0.83`, gain `0.86`). | Lower-half bright % (`lum > 185`) at identical noon camera/time: **`0 m/s: 3.85%`** (glint only, 0% foam) → **`4 m/s: 4.15%`** → **`10 m/s: 7.31%`** (`foam_10 = 3.49%` whitecaps on every few crests) → **`17 m/s: 19.07%`** (widespread whitecaps + wind lanes) → **`25 m/s: 37.23%`** (`foam_25 = 40.8%` gale lanes over dark troughs). | **Fixed & Verified** |
| **3** | **Beach & rock surf** | Upgraded `shorePhysics.ts` to **3 distinct breaker zones** (`3.5–6.7 m`, `1.85–4.0 m`, `0.2–1.95 m`) warped with multi-frequency azimuthal crest breakup (`arcBreak1/2`) so breakers form natural rolling arcs rather than a smooth ring; dropped `stormSea` baseline `surfGain` to `0.14` under `proExt` to avoid double-whiteout aprons; raised lacy rock/piling collars (`r = 3.4 m`). | Distinct rolling white arcs separated by clear turquoise troughs + visible white foam hugging coastal boulders and swash on the wet sand. Still trails photorealistic plunging curl geometry/barrels from the target video. | **Improved (Close / not yet equal on curl tubes)** |
| **4** | **Caustics too dim** | Lifted `causticWebNode` halfway between Job 73 (`0.85`) and Job 74 (`0.56` heavy atten): gain `0.56 → 1.08`, `patchMod` floor `0.16 → 0.36`, peak focus bell across **`1.0–3.2 m`** (`sm(0.05, 0.85, d) * exp(-max(d - 1.0, 0) * 0.24)`), keeping depth defocus blur, organic warping, chromatic dispersion, and `0.00` quay shade mask. | Clearly visible organic sunlit net at `1–3 m` between the boulders & kelp in `j75_shadows_and_surf.webp` (`NEW · 3-line surf & rock foam`) and `j75_quad_compare.webp`, fading smoothly shallow/deep and zero under quay shade. | **Fixed & Verified** |
| **5** | **Underwater shafts dim & over budget** | Replaced `18` huge crossed `24 m × 7.6 m` additive planes with **`6` slim, brighter Gaussian beams** (`0.75..2.5 m × 15.5 m`, gain `0.085 → 0.30`) near the surface. Also skipped unused `refractRT` when fully submerged (`y <= -0.35`), wrapped overlay `If(uDrops > 0.01)` inside `Fn()` with `.level(0)`, and hid the full-screen overlay quad when `uSplitV >= 1.08 && dropWet <= 0.01`. | Narrow sunlit beams glow softly from Snell's window with zero hard edges. GPU cost at `1080p` dropped **`6.99 → 5.81 ms`** (`+2.55 ms`, **0.05 ms over `+2.50 ms` budget** on `high`; **`5.41 ms` (`+2.15 ms`)** on `ultra`, **PASS** `<= +5.0 ms`). | **Improved (High `+2.55 ms` vs `+2.50 ms` limit — hairline over)** |
| **6** | **Kelvin V-wake painted turquoise & missing 5 kt V** | Replaced neon `uScatter` wash in `stormSea.ts` `foamLight` with pale aerated sky-white (`foamVeil`). Narrowed `armWidth` (`0.85 → 0.62`), raised `outerWave` trough (`-0.48 → -0.60`), steepened crest height (`0.72 → 0.88`), amplified slope `1.5 → 2.9`, tightened `crestCap = ridgeEnv³` (decay `0.035`), and used `pow(spd / 13, 0.72)` for low-speed wake scaling. | In `Stern 3D chase · calm 22 kt`, painted turquoise bands are **gone** — raised 3D wave arms catch sunlight on one slope and shadow on the other, with foam strictly on breaking crests near the boat and narrow turbulence down the middle. `15 kt` & `30 kt` top views show crisp V geometry with dark gap. **Honest limit:** `Calm · 5 kt` is still very subtle from `56 m` overhead (`top` view). | **Mostly Fixed (`5 kt` subtle from high altitude)** |
| **7** | **Drops identical pear rows** | Replaced 2 unrotated row-aligned grids with **4 rotated non-grid scatter layers** (`+27°`, `-41°`, `+13°`, `-3.4°`) using independent hash `h0` for horizontal jitter and per-drop eccentricity (`aspectX 0.84..1.18`): **~75% small/medium still beads** + **~25% sparse running drops** with curved trails & convex lens refraction (`bendScale 0.032..0.058`, rim `0.58`, glint `1.75`). | Rows and uniform pear shapes are gone. Running drops slide downward across `t + 0.1..1.6 s` visibly bending horizon clouds; small still beads linger around the upper frame. **Honest note:** tiny mist beads read faint against bright midday clouds. | **Fixed (subtle micro-beads in bright sky)** |

---

## Real-GPU `timestamp-query` Benchmark (`Quadro P1000`, `60–73` samples)

| Scene | Res | Tier | `OLD` GPU (ms) | `NEW` GPU (ms) | Delta | Limit | Draws (`main / refr`) | Tris | Status |
|---|---|---|---:|---:|---:|---:|---|---:|---|
| `sea` | `1280×720` | `phone` | — | **1.44** | — | untouched | `3` (`3 / 0`) | 4,069 | **PASS** |
| `sea` | `1920×1080` | `high` | 3.21 | **4.33** | **`+1.12`** | `<= +2.50` | `3` (`3 / 0`) | 8,309 | **PASS** |
| `sea` | `1920×1080` | `ultra` | 3.21 | **4.22** | **`+1.01`** | `<= +5.00` | `3` (`3 / 0`) | 11,084 | **PASS** |
| `island` | `1920×1080` | `high` | 3.24 | **5.00** | **`+1.76`** | `<= +2.50` | `80` (`61 / 19`) | 80,953 | **PASS** |
| `boat` | `1920×1080` | `high` | 3.20 | **4.85** | **`+1.65`** | `<= +2.50` | `29` (`29 / 0`) | 32,691 | **PASS** |
| `boat` | `1920×1080` | `ultra` | 3.20 | **5.07** | **`+1.87`** | `<= +5.00` | `26` (`26 / 0`) | 57,478 | **PASS** |
| `underwater` | `1920×1080` | `high` | 3.26 | **5.81** | **`+2.55`** | `<= +2.50` | `32` (`32 / 0`) | 55,481 | **+0.05 ms over** |
| `underwater` | `1920×1080` | `ultra` | 3.26 | **5.41** | **`+2.15`** | `<= +5.00` | `32` (`32 / 0`) | 65,433 | **PASS** |

*Note:* All `frameMedMs` values stayed pinned at **`16.7 ms` (60 Hz vsync)**. `underwater` `high` measured `5.81 ms` while `ultra` measured `5.41 ms` under the exact same shader (P1000 clock/boost jitter is ~`±0.3 ms`); we report the exact `high` reading honestly as `+0.05 ms` over budget.

## Next Step
- **Job 76** (`feat/water-in-games` throwaway measurement branch, **zero** game changes on `main`): plug `OpenWaterPro` options into **Storm Rescue** and **Curbside** (`high` & `ultra` only, `phone` untouched), capture `calm`, `storm`, `night`, and `at the pier` each, record GPU time before/after, and write an honest list of everything that breaks.
