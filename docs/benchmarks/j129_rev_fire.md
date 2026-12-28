# Job 129 — `origin/wip/rev-fire` (`e1dd1d33`) Read-Only Timing & 3 s Smoke Check

Measured on the real **Quadro P1000** (Vulkan / ANGLE, headless Chromium, `1920×1080`, WebGPU, `--disable-gpu-vsync`, `0` edits to `rev-fire`, `0` errors across all completed runs).

## Plain Answers

1. **Does a car burning close by settle well under the `256,000` ceiling now?**
   - **Yes.** At `+6 s` settled burn on `features/fire-volume` Ultra (`15 m` day, `15 m` night, `8 m` night), `activeVoxels` settled cleanly at **`139,264` voxels** (`49–54%` of the `256,000` cap, down from **`210,432–225,280`** in Job 124!).
2. **Is the near fire's cost on Ultra acceptable?**
   - **No for 60 fps on a Quadro P1000; usable only as an opt-in Ultra feature on much faster GPUs (e.g. RTX 5070 class).** One burning car lifts `features/fire-volume` from **`5.1–6.5 ms`** idle (`~155–195 fps`) to **`31.5–34.5 ms`** (`~29–32 fps`, **`+25–29 ms`** delta on Quadro P1000; blast peaks reach **`34.4–46.5 ms`** median, **`80–87.5 ms`** worst frame).
3. **Is the smoke of a near blast still dark enough three seconds in?**
   - **No.** In `fv_day_blast_decay_strip.webp` (exact `fireLab.time` sim-clock on bright Day sky), **`+0.83 s`** shows thick rich dark blast smoke (`137,728` voxels on HUD, `slice 74%`). By **`+3.66 s`**, even though **`222,208–240,128` voxels (`slice 100%`, `34 MiB`)** remain allocated, **the smoke is ~99% invisible** against both the bright sky and the red reference car! `e1dd1d33`'s `smoothstep(0.05, 0.065, density)` + `weight * weight` edge fade still clears out the rising plume far too early visually while paying the full voxel memory & GPU ray-march cost.

## Side-by-Side Comparison: Job 124 (`6c01a511`) vs Job 129 (`e1dd1d33`)

*`fire-volume` measured with `--disable-gpu-vsync` (unquantized `rAF` `dt` median / max ms; Job 124 was quantized to 16.7 ms vsync steps).*

| Surface / Scenario | Tier | J124 (`6c01a511`) `dt` (ms) | J129 (`e1dd1d33`) `dt` Med / Max (ms) | J124 → J129 Voxels | Slice Mem (MiB) | Errs |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `fire-volume` Day `15 m` — idle / burn6s / blast / 2b | High | 33.3 (vsync) | 4.6 / **22.8** (41.9) / **24.1** (39.0) / **23.8** (34.4) | 0 (particles) | 0 | 0 |
| `fire-volume` Night `15 m` — idle / burn6s / blast / 2b | High | 33.3 (vsync) | 8.0 / **23.3** (47.5) / **24.3** (35.2) / **25.0** (42.7) | 0 (particles) | 0 | 0 |
| `fire-volume` Day `15 m` — idle | Ultra | 33.3 / 49.9 | **5.8** / 34.8 | 0 → 0 | 0 | 0 |
| `fire-volume` Day `15 m` — burn (settled 6 s) | Ultra | 50.0 / 66.7 | **33.4** / 51.8 | 210,432 → **`139,264`** | 25.3 | 0 |
| `fire-volume` Day `15 m` — blast | Ultra | 50.1 / 83.4 | **34.4** / 87.5 | 256,000 → 134k–240k\* | 31.6 | 0 |
| `fire-volume` Day `15 m` — 2 blasts | Ultra | 50.0 / 83.3 | **26.5** / 38.6 | 256,000 → fallback\* | 31.6 | 0 |
| `fire-volume` Night `15 m` — idle | Ultra | 33.3 / 66.7 | **5.1** / 36.2 | 0 → 0 | 0 | 0 |
| `fire-volume` Night `15 m` — burn (settled 6 s) | Ultra | 50.0 / 83.4 | **34.5** / 51.7 | 225,280 → **`139,264`** | 25.3 | 0 |
| `fire-volume` Night `15 m` — blast | Ultra | 50.0 / 66.8 | **43.1** / 56.1 | 256,000 → 174k–256k\* | 31.6 | 0 |
| `fire-volume` Night `15 m` — 2 blasts | Ultra | 50.0 / 83.2 | **25.6** / 47.5 | 163,840 → **88,064** | 31.6 | 0 |
| `fire-volume` Night `8 m` — idle / burn6s / blast / 2b | Ultra | 50.0–50.1 | 6.0 / **31.5** (58.9) / **46.5** (80.0) / **27.6** (82.3) | burn: 222,720 → **`139,264`** | 31.6 | 0 |
| `fire-volume` Night `60 m` — idle / burn6s / blast / 2b | Ultra | 33.3–49.9 | 6.5 / **25.1** (40.5) / **24.6** (36.3) / **26.6** (36.7) | burn **`0`** / blast `33,792` / 2b `36,352` | 0 / 2.0 | 0 |

*\*Blast voxels peak briefly at `174k–240k` and return to `0` by `+6.25 s` sim-time. Note: the 4 `curbside-city` dev-server cases could not complete here because `vite.config.ts` build failed on `tools/editor/picking.worker.ts` missing `three-mesh-bvh` in the shared `node_modules` and dev-server `curbsideBootPending` exceeded 90 s (diagnostic confirmed `curbsideDemo` mounted cleanly with `errs=[]` at `9.5 s` at step `"fx atlases, see-through, lights"`).*

## Proof Images (`docs/benchmarks/j129_proof/`)

- `fv_day_blast_decay_strip.webp` — exact `fireLab.time` sim-clock progression (`+0.83 s`, `+3.66 s`, `+6.25 s`) showing smoke already ~99% gone at `+3.66 s` while `222k–240k` voxels remain allocated.
- `fv_night_15m_burn_settled.webp` — burning car settled cleanly at **`139,264` voxels** (`49 MiB`, `25 fps`) with soft unclipped smoke edge and mild half-res stipple in close-up orange flame.
