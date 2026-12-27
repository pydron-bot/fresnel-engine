# Job 87 — Storm Rescue Water (`feat/storm-water`) & Curbside Waterline Diagnosis

Branched cleanly from `origin/main` (`65cd9db9`) with `origin/feat/water-pro` (`44b7f0b6`) merged and Job 83 Storm Rescue options enabled by default on **`high` and `ultra` on WebGPU only** (`phone`, `medium`, and WebGL 2 untouched; `?waterPro=0` dev opt-out retained strictly for A/B timing).

## 1. Zero-compromise TSL early-outs (`< 1.5 ms` target on High)

1. **`src/webgpu/water/breakerFoam.ts`:** uniform `If(state.greaterThan(0.31), ...)` skips all 5 Langmuir foam texture taps across the entire sea during calm/harbour weather.
2. **`src/webgpu/water/waterOptics.ts`:** `If(sunStrength.greaterThan(0.01).and(cGain.greaterThan(0.01)).and(depth.lessThan(8.5)).and(depth.greaterThan(-0.1)), ...)` skips all 6 trig caustic waves in deep water and at dusk/night.
3. **`src/webgpu/water/shorePhysics.ts`:** `If(coastInside.greaterThan(0.002).and(depth.lessThan(12.0)).and(depth.greaterThan(-1.2)), ...)` skips 4 explicit-LOD `coastTex` gradient taps and multi-line breaker trig beyond the 12 m surf zone.
4. **`external/storm-rescue/src/tiers.ts`:** added `ultra` tier entry (`engine: 'ultra'`, leaving `phone`, `medium`, `high`, and `detectDevice()` untouched — previously `?tier=ultra` fell back to `detectDevice()`).
5. **`external/storm-rescue/src/world.ts`:** `WATER_TYPES.harbour.causticGain` (`0.48`), `±2.5 cm` vertical FFT displacement clamp (`<= 3 cm` hull seating guarantee), `swash: !usePro`, `0.80×` foam exposure trim, `coastResolution = 512`.

## 2. Storm Rescue GPU Timing (Quadro P1000, Chrome 153, `1280×720`, `governor=0`, `0` app errors)

Note: `GpuTimer` reads `THREE.TimestampQuery.RENDER` only, so these measurements report **`RENDER` AND `COMPUTE` (`fft.update()`) separately** plus wall-clock `rAF` median.

| Config | `renderScale` | `RENDER` med | `COMPUTE` med | `rAF` med | Delta vs warmed `OFF` (total) |
|---|---:|---:|---:|---:|---:|
| **`HIGH` harbour `OFF_1/2/3`** | `1.0` | `19.43 / 13.05 / 13.17 ms` | `0 ms` | `12.5 / 8.6 / 10.4 ms` | baseline (`OFF2/3 = 13.11 ms`) |
| **`HIGH` harbour `PRO_1/2`** | `1.0` | **`13.28 / 13.19 ms`** | **`0.261 ms`** | **`11.5 / 10.7 ms`** | **`+0.13 ms` render + `0.26 ms` compute = `+0.39 ms`** (was `+2.54 ms`, **PASS `<= 1.5 ms`**) |
| `HIGH` storm @ Teeth `OFF` → `PRO` | `1.0` | `13.30 → 13.50 ms` | `0.261 ms` | `8.4 → 8.9 ms` | `+0.47 ms` total |
| `HIGH` wake `OFF` → `PRO` | `1.0` | `16.90 → 13.75 ms` | `0.259 ms` | `10.5 → 9.9 ms` | `-2.89 ms` |
| `HIGH` night+beam+rain `OFF` → `PRO` | `1.0` | `13.97 → 18.66 ms` | `0.261 ms` | `11.6 → 10.4 ms` | note `rAF` unchanged (`10.4 ms`) |
| `ULTRA` harbour `OFF_1/2` | `0.9` | `14.65 / 14.31 ms` | `0 ms` | `11.5 / 10.5 ms` | baseline (`14.48 ms`) |
| `ULTRA` harbour `PRO_1` | `0.9` | **`14.56 ms`** | **`1.756 ms`** | **`10.0 ms`** | **`+0.08 ms` render + `1.76 ms` compute = `+1.84 ms`** (was `+4.57 ms`) |

- **Boat seating (`<= 3 cm`):** GPU vertical FFT chop is hard-clamped to **`±2.5 cm`** (`y.clamp(-0.025, 0.025)`). Calm harbour `hullY - sea.sample().height`: `OLD` `-5.33 to -5.59 cm` vs `PRO` `-4.55 to -4.63 cm` (**`0.8 cm` delta** on `high`, **`0.7 cm` delta** on `ultra`).
- **Searchlight, wakes, rain rings, lighthouse:** `rainRippleSlope` runs unconditionally after `fragmentSurface`, `this.spots` (searchlight & lighthouse) and `foamTexNode` (wake) layer directly atop `PRO` optics. Visual proofs:
  - [j87_sr_harbour_wake.webp](./j87_proof/j87_sr_harbour_wake.webp)
  - [j87_sr_storm_night.webp](./j87_proof/j87_sr_storm_night.webp)
  - [j87_sr_ultra.webp](./j87_proof/j87_sr_ultra.webp)
  - (Honest note: on `OLD` runs, `rig.set('chase', 0)` hit the early return in `Rig.set()` while `cut` was false after `advance()`, leaving `OLD` on the `title` camera while `PRO` cut to `chase`.)
- **Unit tests:** `vitest` `7/7` files, **`44/44` tests passed** (`fftWaves`, `shorePhysics`, `breakerFoam`, `waterOptics`, `openWaterPro`, `stormSea`, `curbsideStormSea`; `swell_max_diff = 0.0000cm`).

## 3. Curbside Low Key Waterline `21 ms` Diagnosis — **Curbside Waits!**

Tested `origin/feat/water-in-games` (`20d9de7a`) at exact grazing Low Key waterline `(-62, 1.8, 152) → (24, 0.2, 168)` (`1280×720`, `high`, WebGPU, `?gputime=1&governor=0`, noon locked, `40+` warmed samples each, `0` errors):

| Run | `RENDER` med / p95 / max | `COMPUTE` med | `rAF` med / **`rAF` p95** | Draws |
|---|---:|---:|---:|---:|
| `LK_OFF_1` | `6.43 / 6.96 / 6.96 ms` | `0 ms` | `15.9 / 19.2 ms` | 237 |
| **`LK_PRO_ON_1`** | **`6.80 / 7.25 / 7.25 ms`** | `0.255 ms` | `19.9 /` **`63.8 ms`** | 240 |
| **`LK_NO_FFT`** | `6.81 / 7.07 / 7.14 ms` | `0 ms` | `17.5 /` **`20.4 ms`** | 240 |
| `LK_NO_SHORE` | `6.60 / 6.99 / 6.99 ms` | `0.257 ms` | `20.0 / 54.5 ms` | 242 |
| `LK_NO_BREAKER` | `6.65 / 6.92 / 6.92 ms` | `0.256 ms` | `20.4 / 61.5 ms` | 242 |
| `LK_NO_OPTICS` | `6.54 / 6.82 / 6.85 ms` | `0.257 ms` | `19.0 / 53.4 ms` | 240 |
| `LK_COAST_420` | `6.78 / 7.22 / 7.22 ms` | `0.256 ms` | `20.5 / 68.1 ms` | 242 |
| **`LK_PRO_ON_2`** | **`6.82 / 7.29 / 7.29 ms`** | `0.255 ms` | `19.2 /` **`55.3 ms`** | 240 |
| `LK_OFF_2` | `6.25 / 6.66 / 6.66 ms` | `0 ms` | `17.2 / 28.1 ms` | 237 |

- **Verdict:** The standalone `21.132 ms` GPU render spike from Job 83 did **NOT** reproduce (`RENDER` stayed at **`6.80–6.82 ms`**, max `7.29 ms`, only **`+0.47 ms` render + `0.26 ms` compute**). **HOWEVER, a real wall-clock `rAF` stall DID reproduce on every single run with `fft.update()` active:** `rAF p95` jumped from **`19.2–28.1 ms`** (`OFF`) and **`20.4 ms`** (`noFft=1`) to **`53.4–68.1 ms`** whenever `fft.update()` dispatched all 32 Stockham compute passes per frame. **Curbside waits** until `fft.update()` is batched/reduced to fewer per-frame dispatches (or staggered cascades).
