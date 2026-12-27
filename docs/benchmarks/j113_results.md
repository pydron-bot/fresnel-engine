# Job 113 — Baked Ground & Grass Noise Tiles (`feat/curbside-lighter-2`)

Branch: `feat/curbside-lighter-2` (branched from `origin/feat/curbside-lighter` @ `24de944d`).
GPU: Quadro P1000 (GP107, Vulkan / ANGLE), headless Chromium WebGPU (`?play=1&seed=42&backend=webgpu&wetSsr=1&view=chase&governor=0&gputime=1`, `1920×1080` High/Ultra, `390×844` Phone). Zero changes to shared `src/`, resolution, windows, or `phone`/`low`/`medium`.

> **Not shipped.** Review took both tiles out again, because the picture does not stay the same:
> - The baked fBm is another noise: octaves at 2x and 4x in place of 2.13x and 4.37x (a tile must repeat), two texels to a
>   cell, straight lines between them. Compared at 200,000 points it follows the old one with a correlation of 0.66. Clouds
>   turned blurred and angular, puddles, dry grass and cloud shadows moved, and the picture comparison failed for the City
>   and Northridge on High, driving and on a wet night (2.3 to 9.0 % changed, limit 1.2 %), on both renderers. With the
>   tiles off, all of it passed on WebGL 2.
> - The game works out on the processor where a wave stands on the beach with the old noise (`waterline.ts`): the drawn
>   waterline lay up to 1.6 m from it.
> - The grass tile alone gained about 0.1 ms (experiment C against B) for 0.16 s more loading and a detail repeating every 6 m.
>
> What follows is the report as measured. Its verdict that the pictures match is wrong: they showed the old picture on one
> half and the new one on the other, so a change of shape or place could not be seen, and they are no longer kept here.

## 1. What Shipped vs What Was Tested & Rejected

Four experiments were built and measured end-to-end on real silicon:

1. **Experiment A — `1024×1024 RGBA8` mipmapped `bakedNoise` (`bakeFbm = false`, `+5.33 MiB`) — REJECTED:**
   Replacing `worldNoise` (already a `256×256 R8`, `64 KB`, L1-resident `.level(0)` texture in `src/world/worldLight.ts`) with an `85×` larger `1024×1024 RGBA8` mipmapped tile added L1/L2 cache pressure while leaving `ubFbm` at 3 fetches, regressing High by `+0.17` to `+0.50 ms` (and `+2.19 ms` on `northridge_wet`).
2. **Experiment B — `512×512 RGBA8` mipmapped `bakedFbm` (`ubNoise` kept on `64 KB` `worldLight.noise`, `+1.33 MiB`) — KEPT:**
   Collapses `ubFbm` from 3 fetches + 3 cubic-UV computations down to 1 hardware-mipmapped fetch (`0.60·n(p) + 0.28·n(2p+17) + 0.12·n(4p+41)`, seamless period `256`), beating `base_v2` on 9/10 scenes (`−0.04` to `−0.73 ms`).
3. **Experiment C / Final — `+ 512×512 RGBA8` seamless `6 m` `bakedGrassDetail` tile (`+2.67 MiB` total) — KEPT:**
   Replaces 13 `ubNoise` fetches + 3 `mat2` rotations inside `islandGrass()` (`tuft`, `clover`, `wt`, 3-direction `big` and `small` blades) with 1 hardware-mipmapped `RGBA8` fetch using exact Pythagorean integer-basis directions (`(4, 3)`, `(1, 3)`, `(-3, 4)`) so edges wrap `C¹`-seamlessly with zero visible seams or tiling. Macro `patchy`/`hue`/`dry`/`weedy`, animated `gust`, and flowers remain procedural. Optimized with a shared cached PCG lattice and bitwise `& 255` wrapping.
4. **Experiment D — Raw hardware bilinear `ubNoise` (`worldLight.noise.sample(p / 256).level(0).r`, `+0.00 MiB`) — REJECTED:**
   Only saved `0.00` to `0.29 ms` over Experiment C, and shifted/erased the asphalt crack loops in `city_day` due to omitting the `+0.5` texel center offset and cubic slope. Reverted.

## 2. Benchmark Results (`gpuMed` ms across all experiments)

| Scene | `base_v2` (ms) | Exp A (`1024` noise) | Exp B (`+bakedFbm`) | Exp C (`+bakedGrass`) | Exp D (`+raw bilin`) | **Final (`exp_c` opt.)** | **Δ vs `base_v2`** | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `city_day` (`high`) | 23.23 | 23.72 (+0.49) | 23.00 (−0.23) | 23.12 (−0.11) | 23.04 (−0.19) | **23.10** | **−0.13 ms** | 0 |
| `city_wet` (`high`, h=22 rain=1) | 26.11 | 26.28 (+0.17) | 25.49 (−0.62) | 25.37 (−0.74) | 25.64 (−0.47) | **25.78** | **−0.33 ms** | 0 |
| `city_drive` (`high`) | 18.07 | 18.38 (+0.31) | 18.09 (+0.02) | 18.00 (−0.07) | 17.73 (−0.34) | **17.80** | **−0.27 ms** | 0 |
| `northridge_day` (`high`) | 16.96 | 17.46 (+0.50) | 16.86 (−0.10) | 16.64 (−0.32) | 16.48 (−0.48) | **16.56** | **−0.40 ms** | 0 |
| `northridge_wet` (`high`, rain=1) | 17.83 | 20.02 (+2.19) | 17.10 (−0.73) | 17.13 (−0.70) | 16.84 (−0.99) | **17.00** | **−0.83 ms** | 0 |
| `lowkey_day` (`high`) | 17.10 | 17.28 (+0.18) | 17.00 (−0.10) | 16.79 (−0.31) | 16.76 (−0.34) | **16.79** | **−0.31 ms** | 0 |
| `palmera_day` (`high`) | 19.56 | 19.93 (+0.37) | 19.31 (−0.25) | 19.22 (−0.34) | 19.19 (−0.37) | **19.39** | **−0.17 ms** | 0 |
| `city_ultra_day` (`ultra`) | 22.50 | 22.49 (−0.01) | 22.26 (−0.24) | 22.21 (−0.29) | 22.27 (−0.23) | **22.39** | **−0.11 ms** | 0 |
| `city_ultra_wet` (`ultra`) | 25.09 | 25.06 (−0.03) | 25.05 (−0.04) | 24.82 (−0.27) | 25.08 (−0.01) | **24.94** | **−0.15 ms** | 0 |
| `city_phone_day` (`phone`, 390×844) | 1.95 | 1.95 | 1.93 | 1.69 | 1.70 | **1.70** | **untouched** | 0 |

*Every High and Ultra scene improved over `base_v2` (and `base`: `23.22 / 25.99 / 18.15 / 19.21 / 18.07 / 17.21 / 19.58 / 22.38 / 25.29 / 1.97`). `0` in-play pipeline compiles (`city_day 262→262`, `city_wet 260→260`, `northridge_day 217→217`, `lowkey_day 215→215`, `palmera_day 233→233`, `city_ultra 255→255`, `city_phone 171→171`).*

## 3. Memory, Load Time, and Backend Parity

- **GPU texture VRAM (`createTexture` sum, incl. mips):**
  - `high` / `ultra`: **`+2.67 MiB`** (`+1.33 MiB` `512×512 RGBA8` `bakedFbm` + `+1.33 MiB` `512×512 RGBA8` `bakedGrassDetail`). Example: `city_day` `544.15 → 546.82 MB`, `northridge_day` `486.03 → 488.70 MB`.
  - `phone`: **`+0.00 MiB`** (`127.29 → 127.29 MB`, untouched).
- **CPU tile bake time (once at load on `high`/`ultra` only):**
  - Before optimization: `591.4 ms` (`46.9 ms` fBm + `544.4 ms` grass).
  - After shared lattice + bitwise `& 255` wrap: **`178.8 ms`** (`15.0 ms` fBm + `163.8 ms` grass).
  - `wallLoadMs`: `base` `12.7–16.5 s`, `base_v2` `11.1–14.9 s`, `final` `12.7–16.0 s` (`~+0.2 s` bake cost, inside normal headless variance).
- **WebGL 2 smoke check (`backend=webgl`, `high`):** `city` day, `city` wet night, and `northridge` day all loaded cleanly with **`WEBGL_ERRS=0`**.

## 4. Honest Assessment: Why `−0.11` to `−0.83 ms`, Not `−4 ms`

- Toggle probes confirmed total mesh cost on `city_day` is `island-paving −3.72 ms` and `island-ground −1.65 ms` (`northridge_day`: `island-ground −3.14 ms`, `island-paving −0.22 ms`; `palmera_day`: `island-ground −2.44 ms`, `island-paving −2.74 ms`).
- However, `worldLight.noise` is **already** a `64 KB` L1-resident `R8` texture (`level(0)`), and removing `feWorldNoiseUv`'s cubic-Hermite ALU (`exp_d`) only saved `0.00–0.29 ms`.
- Therefore, the bulk of `island-paving` / `island-ground`'s remaining `~3–4 ms` comes from base PBR shading, PCF shadows, `streetLight` lamp-grid loop, `headlightWash`, `puddleOverlay`, and `84–89 KB` uber-shader fill at `1920×1080` — not `worldNoise` lookups alone.
- **Visual verdict:** Across 7 split-screen comparisons (`1:1` unscaled pixels, left = `BASE 24de944d`, right = `FINAL`), standing and driving, dry and wet, asphalt cracks, puddles, clouds, sidewalks, and grass lawns match cleanly with zero seams, zero tiling, and zero shifts. Only moving traffic/pedestrians/falling leaves differ between runs.
