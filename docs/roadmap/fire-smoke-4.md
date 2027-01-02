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
