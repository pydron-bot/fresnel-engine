# Job 124 — `origin/wip/rev-fire` (`6c01a511`) vs Job 115 (`411b5644`), Read-Only

Measured on the real Quadro P1000 (Vulkan / ANGLE, headless Chromium, `1920×1080`, WebGPU, `governor=0`, `0` edits to `rev-fire`, `0` errors, `0` in-play pipeline compiles across all 10 configs).

## Verdict

**Much closer and all three Job 115 bugs are fixed — smoke no longer clips at a hard vertical edge, `80 m` blasts/burns allocate `0` voxels and `0 MiB`, and total voxels cap cleanly at `256,000` (down from `384,000`).** Two remaining visual/cost trade-offs to weigh before shipping on Ultra by default:
1. A steady burning car now fills `210k–225k` voxels (up from `52k–54k` in Job 115), adding `+5.2–5.5 ms` GPU time in Curbside City Ultra (`20.78 → 25.98 ms` day, `22.52 → 28.02 ms` night) and raising `features/fire-volume` burn frames to `50.0 ms` (vsync-quantized; ~20 fps vs `24.5–27.0 ms` in Job 115).
2. Noticeable half-resolution ray-march stipple/dithering appears inside dense close-up orange flame and thin smoke (`city_ultra_*_blast`, `fv_night_8m_stipple`).

## Side-by-Side Comparison: Job 115 (`411b5644`) vs Job 124 (`6c01a511`)

*City times are `gpuTimer` medians (ms); `features/fire-volume` times in Job 124 are `requestAnimationFrame` `dt` medians/maxes (quantized to 16.7 ms vsync steps — noted where exact sub-vsync GPU time wasn't exposed). High tier uses `FireFx` particles on both surfaces.*

| Surface / Scenario | Tier | J115 (`411b5644`) Med / Worst (ms) | J124 (`6c01a511`) Med / Worst (ms) | J115 → J124 Voxels | J115 → J124 Slice Mem | Pipes Δ / Errs |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Curbside City Day — idle | High | — | 20.60 (`dt 33.3`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Day — blast | High | — | 21.41 (`dt max 66.7`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Day — burn | High | — | 23.10 (`dt max 66.7`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Day — 2 blasts < 4 s | High | — | 22.49 (`dt max 50.1`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Night — idle | High | — | 22.47 (`dt 33.3`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Night — blast | High | — | 23.90 (`dt max 50.0`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Night — burn | High | — | 24.75 (`dt max 50.1`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Night — 2 blasts < 4 s | High | — | 24.24 (`dt max 66.7`) | 0 (particles) | 0 | 0 / 0 |
| Curbside City Day — idle | Ultra | 24.40 / 25.07 | 20.78 (`dt 33.3`) | 0 → 0 | 0 → 0 | 0 / 0 |
| Curbside City Day — blast | Ultra | 24.55\* / `dt 30.1` | 26.87 (`dt max 66.6`) | 210,944 → **256,000** | 31.6 → 31.6 MiB | 0 / 0 |
| Curbside City Day — burn (wreck) | Ultra | 22.42\* / `dt 32.4` | 25.98 (`dt max 66.7`) | 0 → **237,056** | 31.6 → 31.6 MiB | 0 / 0 |
| Curbside City Day — 2 blasts < 4 s | Ultra | 23.80\* / `dt 29.6` | 23.13 (`dt max 50.1`) | 138,752 → **113,664** | 31.6 → **6.0 MiB** | 0 / 0 |
| Curbside City Night — idle | Ultra | 25.85 / 27.06 | 22.52 (`dt 33.3`) | 0 → 0 | 0 → 0 | 0 / 0 |
| Curbside City Night — blast | Ultra | 26.23\* / `dt 33.1` | 25.84 (`dt max 66.7`) | 208,896 → **252,928** | 31.6 → 31.6 MiB | 0 / 0 |
| Curbside City Night — burn (wreck) | Ultra | 24.49\* / `dt 49.2` | 28.02 (`dt max 66.7`) | 0 → **256,000** | 31.6 → 31.6 MiB | 0 / 0 |
| Curbside City Night — 2 blasts < 4 s | Ultra | 28.97\* / `dt 35.9` | 24.83 (`dt max 50.1`) | 154,624 → **256,000** | 31.6 → **4.5 MiB** | 0 / 0 |
| **Isolated `80 m` blast** (City Day & Night) | Ultra | — | — | 29,696 → **`0`** | 31.6 → **`0 MiB`** | 0 / 0 |
| **Isolated `80 m` burn** (City Day & Night) | Ultra | — | — | — → **`0`** | — → **`0 MiB`** | 0 / 0 |
| `fire-volume` Day `15 m` — idle / burn / blast / 2b | High | — | `dt` 33.3 / 33.3 / 33.3 (50.1) / 33.3 | 0 (particles) | 0 | 0 / 0 |
| `fire-volume` Night `15 m` — idle / burn / blast / 2b | High | — | `dt` 33.3 / 33.3 / 33.3 (50.1) / 33.3 | 0 (particles) | 0 | 0 / 0 |
| `fire-volume` Day `15 m` — idle | Ultra | 4.30 / 19.8 | 33.3 / 49.9 (`dt`) | 0 → 0 | 0 → 0 | 0 / 0 |
| `fire-volume` Day `15 m` — burn | Ultra | **27.00** / 32.2 | **50.0** / 66.7 (`dt`) | 51,712 → **210,432** | 31.6 → 31.6 MiB | 0 / 0 |
| `fire-volume` Day `15 m` — blast | Ultra | **43.20** / 57.3 | **50.1** / 83.4 (`dt`) | 174,080 → **256,000** | 31.6 → 31.6 MiB | 0 / 0 |
| `fire-volume` Day `15 m` — 2 blasts | Ultra | **56.00** / 71.2 | **50.0** / 83.3 (`dt`) | 384,000 → **256,000** | 31.6 → 31.6 MiB | 0 / 0 |
| `fire-volume` Night `15 m` — idle | Ultra | 3.30 / 17.9 | 33.3 / 66.7 (`dt`) | 0 → 0 | 0 → 0 | 0 / 0 |
| `fire-volume` Night `15 m` — burn | Ultra | **24.50** / 30.9 | **50.0** / 83.4 (`dt`) | 53,760 → **225,280** | 31.6 → 31.6 MiB | 0 / 0 |
| `fire-volume` Night `15 m` — blast | Ultra | **43.00** / **77.8** | **50.0** / 66.8 (`dt`) | 255,488 → **256,000** | 31.6 → 31.6 MiB | 0 / 0 |
| `fire-volume` Night `15 m` — 2 blasts | Ultra | **55.20** / 59.7 | **50.0** / 83.2 (`dt`) | 384,000 → **163,840** | 31.6 → 31.6 MiB | 0 / 0 |
| `fire-volume` Night `8 m` — burn / blast / 2b | Ultra | — | 50.0 / 50.0 (66.7) / 50.1 (83.3) | 222,720 / 256,000 / 256,000 | 31.6 MiB | 0 / 0 |
| `fire-volume` Night `60 m` — burn / blast / 2b | Ultra | — | 33.3 / 49.9 (66.7) / 33.4 | **`0`** / 113,664 / 113,664 | 0 / 6.0 / 4.0 MiB | 0 / 0 |
| `fire-volume` `out` @ `t = 10 s` (Day / Night) | Ultra | — | — | 0 → **`0`** | 0 → **`0`** (`6.5–6.7 MiB` base) | 0 / 0 |

*\*Job 115 had only 1–2 `gpuTimer` callbacks per 45-frame window; Job 124 captured full `~1.4–2.2 s` windows.*

## Smoke Edge-Clipping Check

- **Job 115 (`411b5644`):** hard vertical cut on the right edge of dense black blast smoke (`fv_night_blast.webp`).
- **Job 124 (`6c01a511`):** **no hard bounding-box clipping remains.** In `fv_day_blast.webp`, `fv_night_blast_06.webp`, `fv_night_blast_20.webp`, and both unobstructed Curbside City Ultra blast frames (`city_ultra_day_blast.webp`, `city_ultra_night_blast.webp`), the smoke fades softly across the outer brick. `fv_night_2blast.webp` cleanly hands the second blast off to particle fallback without popping or hiding the volumetric plume.
- **Note:** ray-march dithering/stipple noise is visible in dense close-up flames (`city_ultra_*_blast.webp`, `fv_night_8m_stipple.webp`).

| City Ultra Day (blast +2.2 s) | City Ultra Night (blast +2.2 s) |
| --- | --- |
| ![](j124_proof/city_ultra_day_blast.webp) | ![](j124_proof/city_ultra_night_blast.webp) |

| `fire-volume` Ultra Day 15 m (+2.0 s, soft edge) | `fire-volume` Ultra Night 15 m (+0.6 s) |
| --- | --- |
| ![](j124_proof/fv_day_blast.webp) | ![](j124_proof/fv_night_blast_06.webp) |

| `fire-volume` Ultra Night 15 m (+2.0 s) | `fire-volume` Ultra Night 15 m (2 blasts) |
| --- | --- |
| ![](j124_proof/fv_night_blast_20.webp) | ![](j124_proof/fv_night_2blast.webp) |

| `fire-volume` Ultra Night 8 m (stipple detail) |
| --- |
| ![](j124_proof/fv_night_8m_stipple.webp) |
