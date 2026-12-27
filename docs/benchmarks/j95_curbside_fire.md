# Job 95 — Curbside Fire Side-by-Side, Rain Steam & In-Smoke Budget (`feat/curbside-fire`)

Branch: `feat/curbside-fire` (with `origin/main` `58a9f957` / `9.0.0-rc.85` merged cleanly).  
Hardware: Quadro P1000, Chromium Vulkan WebGPU, `1280×720` (`deviceScaleFactor: 1`, `?governor=0&gputime=1`, `useF16: false` automatic `f32` pressure fallback).

## Changes

- **`src/experimental/fireVolume/fireVolume.ts`:**
  - Raised `baseBrightness` (`0.82 → 1.18`) and `temperature` (`2450 → 2550`) so night flames and fireballs match or exceed the existing flipbook brightness and scale.
  - Tightened `fireRainResponse(rain01)`: heavy rain knocks flames down (`flameMul: 1 - r * 0.82`, `heatMul: 1 - r * 0.80`), suppresses internal soot glow (`sootGlowMul: 1 - r * 0.94`) to eliminate the orange cloud over wet wrecks, and turns emission into cool white-grey steam (`smokeMul: 1 + r * 1.15`, `steamBlend: r * 0.92`, `#d8dfe6`).
  - Applied `resp.sootGlowMul` in `setRain()` and `resp.flameMul` / `resp.heatMul` / `resp.smokeMul` in `trigger()`.
- **`src/experimental/fireVolume/library/SceneVolumeRenderer.ts`:**
  - Added smooth proximity LOD when the camera approaches or enters the active volume AABB (`outDist` `6.0 m → 0.5 m` smoothstep `inSmoke`): ramps `effectiveSteps` from `raySteps` (`32`) down to `6`, switches `effectiveFilter` to `trilinear` (`0`) above `inSmoke > 0.35`, and enables `effectiveHalfRes` (`halfResolution || inSmoke > 0.05`). Calls `this.fit()` before computing `inSmoke` and retains slice targets via `wantHalfRes`.
- **`examples/curbside-city/curbsideFx.ts`:**
  - Switched `halfResolution: false → true` so half-res depth slices are screen-rect culled at distance (`sliceFrac: 0.03–0.16` at `20 m`).

*(Correction from the review: the slices are not made behind the loading screen, but when the first fire is drawn. The memory figures hold for 1280×720 only; see "Memory" in `docs/roadmap/fire-volume.md`.)*

## Detonation-Synced Benchmarks (`1280×720`, Quadro P1000, `ERRS []`)

Same seed (`42`), exact same traffic car at `(-2.6, -28)`, camera locked straight down its road axis (`y = 3.2`) at `10 m` and `20 m`, `t0` anchored at the exact frame `target.wrecked === true` (CDP capture latency adds ~`0.5 s`, so `+0.3 s` landed at `0.78–1.00 s` post-detonation in both `OFF` and `ON` alike).

| Case | `OFF` GPU (`delta` vs pre-blast) | `ON` GPU (`delta` vs pre-blast) | Net `FireVolume` | Voxels | `sliceFrac` | Mem (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Day `20 m` `+0.3 s` | `10.69` (`+0.61`) | `10.66` (`+0.48`) | **`-0.13 ms`** | `64,512` | `0.117` | `25.82` |
| Day `20 m` `+1.0 s` | `10.78` (`+0.70`) | `10.90` (`+0.72`) | **`+0.02 ms`** | `70,656` | `0.130` | `25.82` |
| Day `20 m` `+3.0 s` | `10.86` (`+0.78`) | `11.09` (`+0.91`) | **`+0.13 ms`** | `53,760` | `0.117` | `25.82` |
| Day `20 m` `+8.0 s` | `10.97` (`+0.89`) | `10.82` (`+0.64`) | **`-0.25 ms`** | `0` | `0.034` | `11.76` |
| Night `20 m` `+0.3 s` | `11.51` (`+0.71`) | `11.49` (`+1.13`) | **`+0.42 ms`** | `29,696` | `0.059` | `25.82` |
| Night `20 m` `+1.0 s` | `11.67` (`+0.87`) | `11.78` (`+1.42`) | **`+0.55 ms`** | `45,056` | `0.091` | `25.82` |
| Night `20 m` `+3.0 s` | `11.95` (`+1.14`) | `12.10` (`+1.74`) | **`+0.60 ms`** | `34,304` | `0.093` | `25.82` |
| Night `20 m` `+8.0 s` | `11.75` (`+0.95`) | `11.84` (`+1.48`) | **`+0.53 ms`** | `0` | `0.040` | `11.76` |
| Night `10 m` `+0.3 s` | `12.06` (`+1.11`) | `12.90` (`+2.43`) | **`+1.32 ms`** | `67,072` | `0.596` | `27.90` |
| Night `10 m` `+1.0 s` | `12.35` (`+1.41`) | `13.46` (`+3.00`) | **`+1.59 ms`** | `64,512` | `0.522` | `27.90` |
| Night `10 m` `+3.0 s` | `12.59` (`+1.64`) | `13.53` (`+3.07`) | **`+1.43 ms`** | `44,544` | `0.568` | `27.90` |
| Night `10 m` `+8.0 s` | `12.00` (`+1.06`) | `12.35` (`+1.89`) | **`+0.83 ms`** | `0` | `0.224` | `13.84` |
| Rain `20 m` `+0.3 s` | `10.92` (`+0.85`) | `10.93` (`+0.70`) | **`-0.15 ms`** | `71,168` | `0.115` | `27.90` |
| Rain `20 m` `+1.0 s` | `11.03` (`+0.96`) | `11.23` (`+1.00`) | **`+0.04 ms`** | `81,920` | `0.164` | `27.90` |
| Rain `20 m` `+3.0 s` | `11.49` (`+1.42`) | `11.38` (`+1.14`) | **`-0.28 ms`** | `35,328` | `0.090` | `27.90` |

### Camera Inside Smoke Plume

| Configuration | Baseline (ms) | In-smoke (ms) | Delta (ms) | Voxels | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Job 90 (`halfResolution: false`, `32` steps) | `11.59` | `18.99` | **`+7.40`** | `52,736` | Full-res raymarch |
| `effectiveSteps: 7`, `halfResolution: false` | `11.04` | `18.84` | **`+7.80`** | `48,640` | Full-res still dominated cost |
| `effectiveSteps: 5`, `halfResolution: true` (rejected) | `10.93` | `15.00` | `+4.07` | `56,320` | Active `volFires: 1 + exps: 1`; visibly speckled |
| **`effectiveSteps: 6`, `halfResolution: true` (final)** | **`10.75`** | **`13.12`** | **`+2.37`** | `47,616` | **Clean smooth haze, under `3.0 ms` target** |

*(Honest note: the `5`-step trial was tested while both `volFires: 1` and `exps: 1` were simultaneously active and showed visible jitter speckle plus `+4.07 ms`; restoring `6` steps eliminated the speckle and landed at `+2.37 ms` for `exps: 1` smoke. Expect up to `~3.5–4.1 ms` in the brief overlap when a continuous car fire and full explosion coexist while the camera sits inside the plume.)*

## Visual Proof Sheets

- [j95_day20_timeline.webp](j95_proof/j95_day20_timeline.webp): Day `20 m` `OFF` vs `ON` at `+0.3 s`, `+1.0 s`, `+3.0 s`, `+8.0 s` post-detonation.
- [j95_night20_timeline.webp](j95_proof/j95_night20_timeline.webp): Night `20 m` `OFF` vs `ON` — equal or brighter/taller volumetric fireball and rising flame tongue at every active step; both settle to the same lingering `FireFx` smoke column at `+8.0 s`.
- [j95_night10_rain_smoke.webp](j95_proof/j95_night10_rain_smoke.webp): Night `10 m` `OFF` vs `ON` (`+0.3 s`, `+1.0 s`, `+3.0 s`), heavy rain `20 m` `OFF` vs `ON` (`+1.0 s`, `+3.0 s` — billowing cool white-grey steam and low dampened flames with zero orange cloud), and `In-smoke 6-step (+2.37 ms delta)` with clean atmospheric haze.

## Tests

- `npx vitest run tests/fireVolume.test.ts`: **9/9 passed**.
