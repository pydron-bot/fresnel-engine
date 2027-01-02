# Job 437 — Fire, Last Round (`feat/fire-smoke-4`)

Merged `feat/fire-smoke-3` (`3eef1aa59`) cleanly onto `origin/feat/train-129-mends` (`c75bb736c`), keeping `compileAtOnce` from `train-129-mends`. Tested on **NVIDIA Quadro P1000** (Pascal, Vulkan WebGPU, `1920×1080`, Ultra tier) across **`3, 6, 12, 20, and 40 m` × `3` moments (`t = 3, 6, 9 s`)**.

## Fixes Made

1. **Removed the faint upright seam at `12 m` (`src/experimental/fireVolume/engine/shaders/volumeBricks.ts`):**
   - Widened outer-box open-face fade (`boxMargin`) from `1.5` to `3.5` voxels (`~0.77 m` smoothstep, keeping `y <= 0.01` flush on the ground/emitter), while leaving missing-neighbor active-brick face fade at `1.5` voxels. The vertical seam on the far right of `12 m` is completely gone across `t = 3, 6, 9 s`.
2. **Removed the loose bright spot at `3 m` (`src/experimental/fireVolume/engine/shaders/volumeMarch.ts`, `fireVolume.ts`):**
   - Lowered `baseSootGlow` from `0.65` to `0.28` (aligned with `train-129-mends`'s `0.22`) and cooled eroded rim wisps faster (`sy = fIn.y * (1.0 - billow * flameRim * 0.72)` instead of `0.42`) so detached wisps fall back into dark charcoal smoke instead of glowing as stray bright spots.
3. **Restored strong flames at `20 m` (and `40 m`) (`src/experimental/fireVolume/engine/shaders/fireEmission.ts`, `fireVolume.ts`):**
   - Adjusted negative-side Planck log2 slope from `0.72` to `0.50` below `1800 K` (keeping `850 K` soot black with zero pink haze while lifting `1400–1750 K` orange-red tongues), raised `baseBrightness` from `1.20` to `1.45`, and balanced `baseSmokeDensity: 8.6` / `dissipation: 0.045`.

## 5 Distances × 3 Moments (Quadro P1000, Ultra WebGPU, `1920×1080`)

Proof sheet: [fire_5dist_3moments.jpg](../proof/j437/fire_5dist_3moments.jpg) (`0` console errors, `pipeFail = false` across all 15 shots).

| Distance | `t = 3 s` (mean / p50 / half ms) | `t = 6 s` (mean / p50 / half ms) | `t = 9 s` (mean / p50 / half ms) | Active Voxels |
|---:|---|---|---|---:|
| **`3 m`** | `44.11 / 43.5 / 2.470` | `45.00 / 44.8 / 2.474` | `44.24 / 45.9 / 2.599` | `47,616` |
| **`6 m`** | `41.78 / 43.0 / 2.781` | `43.24 / 42.8 / 2.643` | `41.24 / 42.7 / 2.346` | `47,616` |
| **`12 m`** | `40.00 / 39.6 / 1.393` | `41.31 / 41.7 / 1.324` | `40.15 / 41.0 / 1.426` | `47,616` |
| **`20 m`** | `40.57 / 40.1 / 1.808` | `41.35 / 41.6 / 1.779` | `41.12 / 41.7 / 1.856` | `47,616` |
| **`40 m`** | `37.38 / 37.9 / 0.667` | `37.37 / 38.2 / 0.652` | `36.05 / 36.1 / 0.633` | `20,992` |

- **Cost vs `feat/fire-smoke-2` `burn_6m` (`42.32 ms` mean, `1.570 ms` half):** `burn_6m` now measures **`41.24–43.24 ms` mean** (`-1.08` to **`+0.92 ms`**, **PASS `<= +1.5 ms`**) and **`2.346–2.781 ms` half** (`+0.78` to `+1.21 ms`, **PASS `<= +1.5 ms`**).
- **Visual check across all 15 frames:** crisp sculpted tongues and charcoal billows at `3/6 m`, zero loose bright spot at `3 m`, zero faint upright seam at `12 m`, clearly visible bright orange flames above the car box at `20 m` in all 3 moments, and a clean lit ember/smoke plume at `40 m`.

## Verification

- `npx vitest run tests/fireVolume.test.ts tests/fireVolumeLayer.test.ts` → **38/38 passed**.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → **0 errors** across all 3 `tsc` projects.

## Mended after the review

1. **The solver keeps to the clock again (`fireVolume.ts`).** The 30 Hz gate handed over at most `1/24 s` and dropped the rest, so fire and smoke ran at 0.52 of real time at 31 fps, 0.67 at 40, 0.83 at 50 and 0.68 at 61. It now steps on the last frame before more than a step would be owed and keeps what is over: within 1% of real time from 30 to 240 fps, with 30 to 38 steps a second from 58 fps up, also when long and short frames take turns (`tests/fireVolumeTime.test.ts`). The timings above were taken below 30 fps, where the gate took nothing extra away. `simHz` is 30 at the least, and `maxSubsteps: 2` and `timeMode: 'slow'` do what they say again.
2. **The last smoke clears (`fireVolume.ts`, `FireSimulation.ts`).** After a burst was over only the dissipation of `0.045` a second was left. Without mixing, smoke of density 0.5 stayed 37 s. It is gone in 13 s now, and density 8 in 19 s. That is worked out, not seen on a graphics card.
3. **No pulse in the detail close by (`volumeMarch.ts`).** The phase left out still weighed 8%, so every thin rim jumped twice in 1.8 s. It now weighs nothing where it is left out, for the same share of the time.

**Still open:** a lone blast's smoke does not last to 11 s in the volume. On the feature page's settings the grid is empty at 6 s, counted on a software GPU: the smoke spreads below the cutoff and the ceiling refuses 10,456 bricks. That part of the run is before the new clearing starts, so it was so before. (`?auto=blast` also lights the car, and that fire keeps the voxels full.) Curbside draws smoke sprites from 4.4 to 12 s for it.
