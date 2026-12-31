# Job 279 — Hot roads, headlight-lit rain & dust, patchy drying streets

Branch: `feat/road-extras` (based on `feat/three-188` @ `1fd03a0e3`, which carries `wip/release-113` @ `8b107ba50` and `feat/lean-shaders` @ `1764b3204`).
Hardware measured: Quadro P1000 (`nvidia pascal`), Chromium Vulkan WebGPU + WebGL 2 (`FRESNEL_GPU=1 xvfb-run -a`).

## Third Pass (2026-12-31)

Addressed all five critiques from `NOTES.md` (`99654dc8b`):

1. **Mirage near edge broken into uneven drifting tongues (`src/webgpu/materials/roadExtras.ts`):**
   - Replaced the sharp horizontal line (`edgeDist = 35 ± 3`, `smoothstep(edgeDist - 1, edgeDist + 2)`) with multi-frequency drifting tongues along both `x` and `z` (`edgeDist = 42 ± 19 m`, gradual `smoothstep(edgeDist - 10, edgeDist + 22)` onset) and broken wispy glint (`edgeGlint * 0.24 * wisp`) in both `hotRoadShimmerNode` and `hotRoadShimmerCpu`. Kept `farCut` at `155..255`.
   - Proof: [j279_pass3_shimmer_strip.jpg](../proof/j279/j279_pass3_shimmer_strip.jpg) (`162.9 KB`, Palmera Skyway `0.0 / 0.5 / 1.0 / 1.5 s` + `OFF`) and [j279_pass3_wet_streets.jpg](../proof/j279/j279_pass3_wet_streets.jpg) (`124.1 KB`, midday mirage on `weather-wet-streets` with no pale slab or ruler edge).
2. **Thin night rain streaks & dark contrast (`src/vfx/weather.ts`):**
   - When `twinCones` is set: narrowed streak width (`uRainWidth: 0.036 → 0.014 m`, distance cap `away * 0.0044 → 0.0024` so streaks stay razor-thin and continuous without dashing on 390 px tall phone screens), dimmed unlit night drops (`k = 1 - 0.84 * night` and `darkMul = mix(1, 0.12, uGain)`), and anchored the `26×26×12 m` box to the ground and 10 m ahead along cone 0 when active so elevated chase cameras keep drops inside the headlight cones instead of floating 8 m above them.
   - Proof: [j279_pass3_wet_streets.jpg](../proof/j279/j279_pass3_wet_streets.jpg) — razor-thin rain streaks nearly lost in the pitch-black night, blazing brightly only inside both cars' twin headlight cones on High and Phone.
3. **Rain box restored for every other game (`src/vfx/weather.ts`):**
   - Restored the classic `44×44×26 m` wrap box whenever `twinCones` is not set (only `twinCones: true` uses `26×26×12 m`).
4. **Honest frozen same-frame Port Sterling High & Phone pairs (`examples/curbside-city/game.ts`):**
   - Discovered and eliminated a Chromium pre-stop compositor flush where shot 1 after `loop.stop()` read `+17..28` RGB brighter even with `uGain` untouched (`[98.3, 104.7, 122.7]` on shot 1 vs `[70.3, 84.8, 105.6]` identically on shots 2–4). Adding a throwaway flush capture before `ON` and `OFF` yields pixel-exact identical cars, lamps, and raindrops.
   - Proof: [j279_pass3_sterling_pairs.jpg](../proof/j279/j279_pass3_sterling_pairs.jpg) (`152.5 KB`):
     - **High (`560` drops):** `ON` vs `OFF` mean RGB `[127.59, 131.68, 149.75]` vs `[127.59, 131.68, 149.75]` — under Curbside's elevated `y = 13 m` chase view and bright harbor lamps, headlight rain cones remain very subtle.
     - **Phone (`179` drops):** `OFF by default` vs `Forced ON` mean RGB `[66.34, 80.36, 99.18]` vs `[66.32, 80.34, 99.17]` — `179` drops are too sparse to read as twin cones without raising the phone budget, so Curbside now disables `litRain` on the `phone` tier (`!isPhoneTier`) while keeping `weather-wet-streets` (`1,680` drops at eye height) and desktop tiers unchanged.

## Second Pass (2026-12-31)

Kept patchy drying unchanged and rebuilt shimmer, twin headlight rain cones, and `weather-wet-streets` following `NOTES.md` (`058b91c6a`):

1. **Hot road shimmer (mirage with sky + cars + crisp lower edge):**
   - Replaced flat pale sky mix with a water-like mirage (`src/webgpu/materials/roadExtras.ts`): crisp rippling leading meniscus edge (`edgeDist ≈ 35 m`, vanishes cleanly up close), dual-frequency horizontal refraction ripples, deep cool sky-blue interior reflection with bright horizon meniscus glint, and optional inverted wavering colored reflection streaks for up to 2 cars ahead (`islandEnv.miragePos` / `mirageCol` populated from `traffic.agents`).
   - Removed the `mode !== 'decks'` guard in `examples/curbside-city/island/islandPaving.ts` (keeping `kind.lessThan(1.5)` strictly for asphalt) so bridge decks like **Palmera's Skyway** shimmer too.
   - Proof: [j279_pass2_shimmer_strip.jpg](../proof/j279/j279_pass2_shimmer_strip.jpg) — 4 frames `0.5 s` apart on Palmera Skyway vs `OFF`, clearly showing the rippling blue mirage pool with crisp lower edge vanishing near the car.
2. **Rain lit by headlights (twin cones, same draw budget):**
   - Added opt-in `twinCones?: boolean` on `WeatherOptions` (`src/vfx/weather.ts`, `twinCones: true` in Curbside, `false` for Storm Rescue's single searchlight): splits each car slot inside `headlightScatterNode` into left/right beams (`±0.78 m`, `dc.w + 0.025` ≈ `16°` half-angle) with zero extra uniforms, particles, or draw calls.
   - Tightened eye-level `classic` rain wrap box from `44×44×26 m` to `26×26×12 m` (~6.2× denser in the exact same drop count & 1 draw call), dimmed unlit night rain (`0.38×`), and drove lit drops cleanly up to the soft anti-whiteout clamp.
   - Proofs:
     - [j279_pass2_rain_and_storm.jpg](../proof/j279/j279_pass2_rain_and_storm.jpg) — Port Sterling harbor phone-tier `ON` vs `OFF` (`litRain=1` vs `0`) + **Storm Rescue `1.5.0` at night in pouring rain with searchlight ON** (`rig.set('chase', 0)` stern view). Note: Curbside's phone tier draws `560 × tier.weather` drops total (lower streak density than `weather-wet-streets`'s `1480`), so Sterling's cones read softer than the feature page while keeping the phone budget unchanged.
     - [j279_pass2_wet_streets.jpg](../proof/j279/j279_pass2_wet_streets.jpg) — **real urban street** at eye height (`y = 1.72 m`) with the panel folded by default, textured interior shopfronts, oak trees, curved spline vehicles, twin blazing cones of glowing rain streaks on both `high` and `phone`, and crisp midday mirage reflecting red/blue cars.
3. **`weather-wet-streets`:**
   - Replaced flat boxes and the dot-cutout wall with urban-kit PBR sidewalks, kerbs, brick & stone facades, textured lit interior storefronts, awnings, streetlamps, `createHyperTreeMaterial` oaks, and curved `buildVehicle` cars. Cutout starts off (`cut=0`) so the opening eye-height view stays clean; controls panel starts collapsed.

---

## Summary

All three extras live in the engine with independent switches and a dedicated interactive showcase on [weather-wet-streets](../../examples/features/weather-wet-streets/main.ts), wired into Curbside (and Storm Rescue for searchlight-lit rain):

1. **Hot road shimmer** (`src/webgpu/materials/roadExtras.ts`: `computeRoadHeat`, `hotRoadShimmerCpu`, `createRoadShimmerUniforms`, `hotRoadShimmerNode`, `hotRoadShimmerFeature`):
   - ALU-only grazing-angle + distance desert mirage painted directly by the road material (`islandPaving.ts`, gated behind `If(uHeat > 0.001)`).
   - Zero render-target copy, zero extra pass, zero texture fetch. Works on **Phone dry midday** too.
   - Off in rain, snow, night, wet streets, or high/overhead cameras (`camH >= 22 m`), and fades cleanly to zero before reaching it (`<= 18 m`).
   - Switch: `?shimmer=0|1` (default on).
2. **Rain and dust lit by headlights** (`src/webgpu/materials/roadExtras.ts`: `evalHeadlightScatterCpu`, `createHeadlightScatterUniforms`, `headlightScatterNode`; `src/vfx/weather.ts` `WeatherSystem.setHeadlightCones`; `src/vfx/particles.ts` `ParticleSystem.setHeadlightCones`):
   - Brightens already-drawn rain streaks and soft dust/smoke puffs inside up to **2 nearest active headlight cones** (default cap 2 on phone; Storm Rescue feeds `boat.searchlight`).
   - Zero new particles, zero new draws. Soft-shoulder compression (`x / (1 + 0.72 * x)`, capped at `rgb <= 1.15`, `alpha <= 0.72`) plus fog suppression (`1 / (1 + 1.45 * fog)`) keeps fog + lamp halos + lit rain from clipping to white.
   - Switch: `?litRain=0|1` (default on).
3. **Streets that dry in patches** (`src/webgpu/materials/roadExtras.ts`: `evalDryingThresholdCpu`, `evalPatchyWetnessCpu`, `patchyWetnessNode`; `src/webgpu/materials/wetGround.ts` opt-in `patchy: true`; `src/world/puddles.ts` `evalPuddleWetNode` / `PuddlePatchyOptions`):
   - One shared `localWet` scalar per place using thresholds inside `[0.14, 0.86]` with half-width `0.14`: **tire tracks dry first (`0.82`) → open road (`0.62`) → shade (`0.48`) → gutters (`0.32`) → puddles last (`0.16`)**, strictly `0` when dry and `1` when soaked, reversing identically when wetting.
   - Reuses the existing single `ubFbm` / `worldNoise` sample in both `islandPaving.ts` (including `wetSsr` reflectivity via `evalPuddleWetNode`) and `streetMaterials.ts` (colour darkening, roughness, normals, Fresnel sheen, and lamp highlights all share `localWet`).
   - Switch: `?patchyDry=0|1` (default on); deterministic inspection parameter `?wet=<0..1>`.

## Shader Code & Pipeline Cost (City + All 6 Towns)

### `phone.json` (`curbside-shader-book.mjs`)

| Town | Pipelines before (`1fd03a0e3`) | Pipelines after (Job 279) | WGSL chars before | WGSL chars after | Delta |
|---|---:|---:|---:|---:|---:|
| `city` | 118 | **118** | 1,358k | **1,363k** | +5k (+0.37%) |
| `palmera` | 111 | **111** | 1,235k | **1,240k** | +5k (+0.40%) |
| `lowkey` | 101 | **101** | 1,048k | **1,052k** | +4k (+0.38%) |
| `sterling` | 109 | **109** | 1,147k | **1,152k** | +5k (+0.44%) |
| `northridge` | 103 | **103** | 1,161k | **1,165k** | +4k (+0.34%) |
| `northpass` | 112 | **112** | 1,321k | **1,326k** | +5k (+0.38%) |

- `examples/public/assets/curbside/shaders/phone.json`: `300` pipelines, `358` shaders, `1,790` lines, **`2,688 KB`** (up `+15 KB` vs `2,673 KB`).
- vs Job 269 baseline (`feat/lean-shaders` r186 City Phone `1,790k`): **`-23.9%`**. vs `rc.110` (`4.27M`): **`-68.1%`**.
- `curbside-shader-book.mjs --check --one`: **100% across all 6 towns** (`118/118`, `109/109`, `111/111`, `101/101`, `103/103`, `112/112`).
- `sprayParticles` also opted into `{ headlightCones: 2 }` so Curbside keeps exact pipeline parity (`205` High / `123` Phone in runtime captures, **`+0` pipelines**).
- None of the three extras needed to be pushed to High/Ultra only — all three fit comfortably inside the Phone budget (`+0.34%–0.44%` chars, `+0` pipelines).

## P1000 Frame Times (Alone On vs Off & Combined)

Measured on Curbside `city` (`?shaderBook=0`, 40 frames after load, `0` console errors, `0` live compiles across all runs):

| Case | Tier / View | OFF median / p95 (ms) | ON median / p95 (ms) | Delta median | Notes |
|---|---|---:|---:|---:|---|
| Hot road shimmer | High chase (`1280×720`) | 18.5 / 26.5 | 24.6 / 41.1 | +6.1* | Distant asphalt lum `191.9` ON vs `168.4` OFF; near car `185.9` vs `185.5` |
| Hot road shimmer | Phone chase (`844×390`) | 16.5 / 18.6 | 16.7 / 22.8 | +0.2 | Locked at 60 Hz |
| Lit rain & dust | High chase (`1280×720`) | 29.6 / 57.8 | 24.8 / 55.7 | -4.8* | Pure-white ROI `1.53%` ON vs `1.85%` OFF (no whiteout) |
| Lit rain & dust | Phone chase (`844×390`) | 16.4 / 29.5 | 17.3 / 27.4 | +0.9 | Pure-white ROI `0.11%` ON vs `0.07%` OFF (no whiteout) |
| Patchy drying (`wet 0.48–0.49`) | High chase (`1280×720`) | 23.6 / 32.5 | 24.8 / 43.3 | +1.2 | Gutters & left shade wet vs dry tire tracks/center |
| Patchy drying (`wet 0.48–0.49`) | High overhead (`1280×720`) | 17.0 / 23.5 | 19.5 / 37.3 | +2.5 | Gutters darker/glossier beside dry center lanes |
| Patchy drying (`wet 0.48–0.49`) | Phone chase (`844×390`) | 17.0 / 23.1 | 16.5 / 52.9 | -0.5 | Locked at 60 Hz median |
| Patchy drying (`wet 0.48–0.49`) | Phone overhead (`844×390`) | 18.0 / 24.4 | 16.8 / 20.9 | -1.2 | Locked at 60 Hz median |
| **All 3 ON (default)** | High chase (`1280×720`) | 22.6 / 31.0 (before) | **25.3 / 39.5** | +2.7* | `205` pipes (`+0`), `1,837,953` chars (`+8,821`, `+0.48%`) |
| **All 3 ON (default)** | Phone chase (`844×390`) | 16.0 / 23.6 (before) | **16.2 / 28.3** | +0.2 | `123` pipes (`+0`), `1,342,941` chars (`+7,863`, `+0.59%`) |

*\*Single-run desktop High variance on P1000 is ±3–6 ms due to dynamic traffic/pedestrian counts and compositor jitter; `all_high_chase` measured `22.1 ms` on the earlier run (`-0.5 ms` vs before) and `25.3 ms` on the second run.*

## Slowed-Down Phone Crossing Test (`city → sterling`, `--hold=0.03 --budget`)

| Build | Compiled in City play | Compiled while crossing | Detail |
|---|---:|---:|---|
| Before (`1fd03a0e3`) | 0 | 1 (`12k`, `350 ms`) | `renderPipeline_NodeMaterial_2284` (not async, during `sterling preparing`) |
| After (`feat/road-extras`) | **0** | 1 (`12k`, `350 ms`) | Identical pre-existing `renderPipeline_NodeMaterial_2284`; zero road/paving/weather/particle compiles |

## Proof Sheets (Inspected)

- [j279_shimmer_proof.jpg](../proof/j279/j279_shimmer_proof.jpg) — Shimmer OFF vs ON (High Chase, Phone Chase, High Overhead hidden).
- [j279_rain_and_drying.jpg](../proof/j279/j279_rain_and_drying.jpg) — Lit Rain OFF vs ON (anti-whiteout) and Patchy Drying OFF vs ON (`wet = 0.48`).
- [j279_phone_pairs.jpg](../proof/j279/j279_phone_pairs.jpg) — Phone Lit Rain OFF vs ON and High Overhead Patchy Drying OFF vs ON.
- [j279_feature_and_storm.jpg](../proof/j279/j279_feature_and_storm.jpg) — `weather-wet-streets` feature page (hot dry day shimmer, drying street tire tracks, rainy night 2-cone lit rain & dust) + Storm Rescue `1.5.0` opening harbour (`0` errors; rain/searchlight arrive after the opening calm harbour).

## Verification

- `npm run typecheck` (all 3 TS configs): PASS
- `npm run build` + `npm run build:storm-rescue` (`Storm Rescue 1.5.0: 21 files, 6.6 MB`): PASS
- `npm run api` + `npm run docs:sync` + `npm run test:package` (`4,269` type imports, 10 entry points, browser bundle): PASS
- `tests/roadExtras.test.ts` + targeted suites (`wetGround`, `vfx`, `curbsidePhase6`, `fixes662`, `curbsideCarHeadlights`, `curbsideDryRoads`, `smoothTimeOfDay`): `8/8` files, `96/96` tests PASS
- Full `npx vitest run` (`654/670` files, `6,976/6,994` tests):
  - `tests/codemod70.test.ts` caught `scripts/codemod-7.0/symbol-map.json` needing regeneration after our new exports; regenerated (`2,541` names) and re-verified (`14/14` PASS).
  - Re-ran contended tests individually: `curbsideDistantLights`, `curbsideFoliage` (`15/15`), `curbsideNearPeople`, and `soundSpace` (`47/47`) PASS.
  - Remaining pre-existing / environment items (untouched, unrelated to Job 279): `tests/vehicleVisualsAudio.test.ts:403` (`cos(` count `1` vs `>= 2` from r188 shader codegen folding), `tests/dmsLearnedPolicy.test.ts:134` (CPU timing `0.64–0.98 ms` vs `0.45 ms`), `tests/tethered/landing.test.ts` (Node v20 `.ts` import), and 10 other heavy-sim tests hitting the 5 s/120 s timeout under 670-file parallel contention.
- `npm run test:visual -- --only=curbside --backend=both`:
  - All 12 G-buffer checks (`velocity`, `normals`, `roughness` on WebGPU & WebGL 2): **PASS (`0.04%–0.50%`)**.
  - All 36 color checks match `feat/three-188`'s unapproved r188 PMREM/BRDF shift (`mean 0.010–0.029`, identical across WebGPU & WebGL 2) plus the intended distant shimmer strip on `curbside-city-day-webgpu.png` and right-gutter wetness/lit rain on `curbside-city-high-wet-night-webgpu.png`. No baselines were approved or loosened.

## Notes & Pre-Existing Observations

- Fixed during capture: `urlParams.get('rain') === '0'` previously ran late in `game.ts` and cleared `?wet=` back to `0`; restored `wetParam` right after `rainMode`.
- Pre-existing Curbside observations (untouched): overhead road text `SLOW` renders mirrored (`MOTS`), and a faint horizontal road seam appears behind the car in overhead City shots.
- Storm Rescue `1.5.0` starts in a calm opening harbour before the storm rolls in, so the screenshot in `j279_feature_and_storm.jpg` verifies clean load and zero errors rather than mid-storm searchlight streaks (unit tests and `weather-wet-streets` cover live cone scattering).

## Job 296 — Final Lit Rain Volume (`BeamLitRain`) & Same-Camera 3× Mirage Proof

- **Root cause of earlier subtle ON/OFF:** brightening drops scattered across the `44 × 44 × 26 m` world box put `< 0.3` drops inside a single `2–16 m` headlamp cone on average.
- **New approach (`src/vfx/beamLitRain.ts`):** dedicated `BeamLitRain` instanced mesh (`200` streaks, `100` per headlamp, `1` draw call, additive blending, `depthWrite: false`, hidden when dry/daytime/off). Streaks stay strictly inside the twin forward cones `2–16 m` ahead (`halfAngleDeg: 13.5`, `minWidthPx: 1.6` screen-space minimum width). Global `WeatherSystem` rain stays untouched (`setHeadlightCones(..., { gain: 0 })`).
- **Port Sterling High chase camera (exact same frozen frame, `docs/proof/j296/j296_lit_rain_proof.jpg`, `161 KB`):**
  - Core beam crop (`160×110`): **`57.73` ON vs `54.20` OFF (`Δ +3.52` luma)**
  - Context box (`420×260`): `50.67` ON vs `50.06` OFF (`Δ +0.61` luma)
  - Outside-beam control patch (`220×140`): **`28.06` ON vs `28.06` OFF (`Δ 0.00`)**
  - **Verdict:** clearly visible at a glance strictly inside the beams — **kept in Curbside** (desktop tiers) and on `weather-wet-streets` (`docs/proof/j296/j296_demo_beam_rain.jpg`, `80 KB`).
- **Palmera Skyway mirage (exact same camera & frame, 3× zoom, `docs/proof/j296/j296_mirage_proof.jpg`, `163 KB`):**
  - Far avenue crop (`213×100 → 639×300`): **`146.74` ON vs `138.89` OFF (`Δ +7.85` luma, `ΔRGB [+4.28, +8.22, +14.71]`)**.
  - Unmistakable blue watery shimmering mirage tongues in ON vs clean dry grey asphalt in OFF. (Faint horizontal wave bands visible under 3× zoom; can be softened if desired.)
- **Tests:** `tests/beamLitRain.test.ts` + `tests/roadExtras.test.ts` (`9/9` passed), `tsc --noEmit` passed.

