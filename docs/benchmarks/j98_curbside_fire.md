# Job 98 — Curbside Volumetric Fire, Pure Volume Attempt (`feat/curbside-fire`)

Branch: `feat/curbside-fire` (based on `origin/main` `58a9f957` / `9.0.0-rc.85`, Ultra WebGPU only).

## What Changed

- **`examples/curbside-city/curbsideFx.ts`**:
  - When volumetric fire owns a detonation (`carExplosion` / `blast`), **removed the flipbook fireball and rolling sprite smoke outright** (keeping only painted debris) so the volume takes the whole explosion (`radius: 1.65`, `outwardSpeed: 10.2`, `heat: 4.6`, `smoke: 0.95`, `fuel: 1.15`, `lightRadius: 24`).
  - Raised `maxVoxels` cap from `384,000 → 256,000` (`~34–35.5 MiB` max at 1280×720; about 18 MiB more at 1920×1080).
  - Enlarged burning-wreck emitters (`size: 3.2`, `y + 0.58`) and disabled duplicate sprite smoke whenever `usingVol` is true.
- **`src/experimental/fireVolume/fireVolume.ts`**:
  - Dialed back night fireball brightness while raising soot contrast and burst life (`baseBrightness: 1.15`, `baseSootGlow: 0.55`, `life: 9.0`), added multi-window wreck flames and flicker light.
  - **Bug fixed during Job 98 P1000 capture:** `setRain(0.9)` computed `baseSmokeDensity * resp.smokeMul = 10.5 * 2.035 = 21.37`, throwing `smoke.density must be a finite number from 0 to 20.` Clamped to `Math.min(20, ...)` — verified `ERRS []` and cool billowing steam on re-capture.
- Tests: `tests/fireVolume.test.ts` (**9/9 passed**).

## Quadro P1000 Verification (`1280×720`, WebGPU `ultra`, `f32` fallback, `ERRS []`)

Same seed, tick, car, and camera, `OFF` (flipbooks/sprites) vs `ON` (pure volume). `delta` is measured above each page's pre-blast baseline GPU time (`baseGpu`).

| View | Time | OFF `delta` (ms) | ON `delta` (ms) | Net ON−OFF (ms) | ON Voxels | ON VRAM (MiB) | `sliceFrac` |
|---|---|---|---|---|---|---|---|
| Day `20 m` | `+0.3 s` | +0.81 | +1.21 | **+0.40** | 238,592 | 34.11 | 0.243 |
| Day `20 m` | `+1.0 s` | +0.94 | +1.25 | **+0.31** | 256,000 | 35.50 | 0.266 |
| Day `20 m` | `+3.0 s` | +1.07 | +1.38 | **+0.31** | 256,000 | 35.52 | 0.290 |
| Day `20 m` | `+8.0 s` | +1.27 | +0.98 | **-0.29** | 0 | 21.45 | 0.030 |
| Night `20 m` | `+0.3 s` | +1.25 | +1.25 | **+0.00** | 233,472 | 34.11 | 0.243 |
| Night `20 m` | `+1.0 s` | +1.41 | +1.50 | **+0.09** | 256,000 | 34.11 | 0.264 |
| Night `20 m` | `+3.0 s` | +1.64 | +1.59 | **-0.05** | 256,000 | 34.11 | 0.264 |
| Night `20 m` | `+8.0 s` | +1.53 | +0.94 | **-0.59** | 0 | 20.05 | 0.055 |
| Night `10 m` | `+0.3 s` | +1.69 | +2.66 | **+0.97** | 159,232 | 32.07 | 0.869 |
| Night `10 m` | `+1.0 s` | +2.21 | +3.13 | **+0.92** | 256,000 | 34.11 | 0.869 |
| Night `10 m` | `+3.0 s` | +2.32 | +3.50 | **+1.18** | 256,000 | 34.12 | 0.961 |
| Night `10 m` | `+8.0 s` | +1.81 | +3.03 | **+1.22** | 0 | 20.05 | 0.135 |
| Rain `20 m` (`0.9`) | `+1.0 s` | +1.03 | +1.31 | **+0.28** | 182,272 | 32.07 | 0.249 |
| Rain `20 m` (`0.9`) | `+3.0 s` | +1.42 | +1.52 | **+0.10** | 256,000 | 34.11 | 0.360 |
| Strip `12 m` | `+0.05 → +3.0 s` | +1.00..+1.69 | +1.90..+3.00 | **+0.90..+1.43** | 99.8k→256k | 32.07→34.12 | 0.49→0.78 |

*(Post-fix `rain20_ON` re-run: `ERRS []` across the whole series.)*

## Proof Sheets

- [j98_day20_timeline.webp](j98_proof/j98_day20_timeline.webp)
- [j98_night20_timeline.webp](j98_proof/j98_night20_timeline.webp)
- [j98_night10_rain.webp](j98_proof/j98_night10_rain.webp)
- [j98_strip12_8frames.webp](j98_proof/j98_strip12_8frames.webp) — 8 frames over `3.0 s` from `12 m` (`OFF` row above `ON` row).

## Honest Drive-Past Verdict

**Would a player driving past see the difference? YES — unmistakably during the blast (`+0.05` to `+2.0 s`) and in rain.**

- Replacing the sprites outright eliminated the flat washed-out orange cotton-ball look: **`ON` (`+0.3` to `+1.55 s`) renders a crisp, three-dimensional billowing amber fireball wrapped in folding black soot**, rising cleanly above the streetlamps at **`+0.0` to `+0.4 ms` net at `20 m`** (`+0.9–1.4 ms` at `10–12 m`).
- In **heavy rain (`0.9`)**, `ON` produces a **towering cool blue-white steam cloud** instead of an orange fire puff (`+0.10–0.28 ms` net).

**Honest flaws still worth fixing before enabling by default in Curbside:**
1. **`+3.0 s` at `10 m`:** the thin fading flame plume shows **speckled/pixelated orange voxel noise** from `halfResolution` stepping at low density rather than smooth licking window tongues.
2. **`+8.0 s` lingers shorter than `OFF`:** `activeVoxels` drops to `0` by `+8.0 s` while `OFF` keeps a faint dark smoke column (`smokeSeconds: 12`), leaving the wreck visually bare early.
3. **Vertical smoke column:** wind drift is weak relative to buoyancy so the black smoke rises straight up like a chimney.
4. **Heavy rain steam opacity:** clamping at `density = 20` makes the steam plume slightly too solid/opaque white-blue.
5. **Footprint:** `~34–35.5 MiB` VRAM, Ultra WebGPU only (`~+1.0–1.4 ms` close up).
