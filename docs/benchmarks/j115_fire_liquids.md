# Job 115 — `rev-fire` (`411b5644`) & `rev-liquids` (`2fd72ede`) on Quadro P1000

Read-only measurements on the real GPU (Vulkan / ANGLE, headless Chromium, `0` edits to either branch).

## 1. `origin/wip/rev-fire` @ `411b5644` (WebGPU, `ultra`, `1920×1080`)

**Plain verdict:** **Not quite ready for `ultra` by default yet** — `0` errors, `0` in-play pipeline compiles, and screen-sized slice memory frees cleanly after `10 s` idle, **but** a distant burning car (`80 m` away) still spawns the `31.6 MiB` volume (`carFire` skips `VOLUME_BLAST_REACH`), `features/fire-volume` runs at `24.5–27.0 ms` burning / `43 ms` blast (`max 77.8 ms`) / `56 ms` double-blast (`384k` voxels), and the blast plume clips vertically at the bounding box edge (`fv_night_blast.webp`).

| Surface / Scenario | GPU / Frame Med (ms) | Worst (ms) | Active Voxels | Slice Mem | Pipelines Δ | Errors |
| --- | ---: | ---: | ---: | ---: | :---: | :---: |
| Curbside City Day — idle | 24.40 | 25.07 | 0 | 0 | 302 → 302 (0) | 0 |
| Curbside City Day — blast | 24.55* | 24.55* (`dt 30.1`) | 210,944 | 31.6 MiB | 0 | 0 |
| Curbside City Day — burn (wreck) | 22.42* | 22.42* (`dt 32.4`) | 0 | 31.6 MiB | 0 | 0 |
| Curbside City Day — 2 blasts < 4 s | 23.80* | 23.80* (`dt 29.6`) | 138,752 | 31.6 MiB | 0 | 0 |
| Curbside City Night — idle | 25.85 | 27.06 | 0 | 0 | 302 → 302 (0) | 0 |
| Curbside City Night — blast | 26.23* | 26.23* (`dt 33.1`) | 208,896 | 31.6 MiB | 0 | 0 |
| Curbside City Night — burn (wreck) | 24.49* | 24.49* (`dt 49.2`) | 0 | 31.6 MiB | 0 | 0 |
| Curbside City Night — 2 blasts < 4 s | 28.97* | 28.97* (`dt 35.9`) | 154,624 | 31.6 MiB | 0 | 0 |
| **Isolated `80 m` blast** (City Night) | — | — | **29,696** | **31.6 MiB** | 0 | 0 |
| `features/fire-volume` Day — idle | 4.30 (`dt`) | 19.8 | 0 | 0 | 93 → 93 (0) | 0 |
| `features/fire-volume` Day — burn | **27.00** | 32.2 | 51,712 | 31.6 MiB | 0 | 0 |
| `features/fire-volume` Day — blast | **43.20** | 57.3 | 174,080 | 31.6 MiB | 0 | 0 |
| `features/fire-volume` Day — 2 blasts | **56.00** | 71.2 | 384,000 | 31.6 MiB | 0 | 0 |
| `features/fire-volume` Night — idle | 3.30 (`dt`) | 17.9 | 0 | 0 | 92 → 92 (0) | 0 |
| `features/fire-volume` Night — burn | **24.50** | 30.9 | 53,760 | 31.6 MiB | 0 | 0 |
| `features/fire-volume` Night — blast | **43.00** | **77.8** | 255,488 | 31.6 MiB | 0 | 0 |
| `features/fire-volume` Night — 2 blasts | **55.20** | 59.7 | 384,000 | 31.6 MiB | 0 | 0 |
| `features/fire-volume` `out` @ `t=10 s` | — | — | **0** | **0** (`6.4 MiB` total) | 0 | 0 |

*\*Only `1–2` `gpuTimer` callbacks resolved during short `45`-frame windows, so `dt` max is shown alongside. `governor.level` is a read-only getter, so synthetic handover forcing was skipped (code inspection confirms `curbsideFx.ease(governor.enabled && governor.level > 0, dt)` with `VOLUME_CALM = 20 s` doubling to `320 s`).*

**Visual faults:** Hard vertical clipping of the dense black blast smoke plume on the right edge of `fv_night_blast.webp`. Note also `carFire` (`curbsideFx.ts:340`) starts `this.volume.start(...)` without checking `VOLUME_BLAST_REACH = 60`, so an `80 m`-away burning car allocated `29,696` voxels and `31.6 MiB` slices.

| Curbside City Day (blast) | `features/fire-volume` Day (blast) | `features/fire-volume` Night (blast) |
| --- | --- | --- |
| ![](j115_proof/city_day_blast.webp) | ![](j115_proof/fv_day_blast.webp) | ![](j115_proof/fv_night_blast.webp) |

## 2. `origin/wip/rev-liquids` @ `2fd72ede` (WebGPU + WebGL 2)

**Plain verdict:** **Not quite ready yet** — `0` errors, the WebGL 2 sunken-object ghost fix works cleanly, and `honey`/`slime`/`snow`/`sand` look great and settle quietly on `high`, **but** on `ultra` `water` and `ultra` `sand`, floating objects still get launched near the top rim (`crate y = 1.212` in `ultra` water, `duck y = 1.14 / vy = +1.633` in `ultra` sand, and the duck keeps bouncing at `t = 10 s` with `y = 0.527 / vy = −0.871` before settling onto the floor at `t = 12.5 s`).

| Tier | Material | Particles | Sim (ms) | Surface (ms) | Total GPU (ms) | Duck `(y, vy)` @ `4.5 s` | Crate `(y, vy)` @ `4.5 s` |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `phone` | water | 16,384 | 0.52 | 0.03 | 2.07 | `(0.167, +1.135)` | `(0.503, +0.162)` |
| `phone` | honey | 16,384 | 0.34 | 0.26 | 2.39 | `(0.115, +0.065)` | `(0.190, −0.170)` |
| `phone` | slime | 16,384 | 0.56 | 0.19 | 2.39 | `(0.307, −0.066)` | `(0.142, −0.028)` |
| `phone` | snow | 16,384 | 0.56 | 0.16 | 2.37 | `(0.145, −0.071)` | `(0.135, +0.009)` |
| `phone` | sand | 16,384 | 0.27 | 0.18 | 2.20 | `(0.115, +0.035)` | `(0.173, +0.028)` |
| `high` | water | 65,536 | 1.94 | 0.05 | 5.08 | `(0.318, +0.963)` | `(0.340, +0.164)` |
| `high` | honey | 65,536 | 0.71 | 3.81 | 8.24 | `(0.180, −0.013)` | `(0.161, −0.049)` |
| `high` | slime | 65,536 | 1.94 | 3.75 | 9.36 | `(0.115, +0.002)` | `(0.135, +0.003)` |
| `high` | snow | 65,536 | 1.95 | 2.83 | 8.25 | `(0.115, +0.024)` | `(0.135, +0.036)` |
| `high` | sand | 65,536 | 1.96 | 2.64 | 8.08 | `(0.115, +0.036)` | `(0.135, +0.036)` |
| `ultra` | water | 163,840 | 6.20 | 0.06 | 9.50 | `(0.389, +0.127)` | **`(1.212, +0.157)`** |
| `ultra` | honey | 163,840 | 1.27 | 7.93 | 12.83 | `(0.177, +0.019)` | `(0.178, −0.009)` |
| `ultra` | slime | 163,840 | 2.13 | 6.11 | 11.69 | `(0.115, +0.036)` | `(0.135, +0.036)` |
| `ultra` | snow | 163,840 | 6.03 | 4.88 | 14.22 | `(0.115, +0.036)` | `(0.135, +0.036)` |
| `ultra` | sand | 163,840 | 1.17 | 5.92 | 10.55 | **`(1.140, +1.633)`** | `(0.158, −0.449)` |

- **15 s `ultra` water trace:** `t=2.5s (0.347, -0.04)`, `t=5.0s (0.344, -0.654)`, `t=7.5s (0.342, -0.134)`, `t=10.0s (0.527, -0.871)`, `t=12.5s (0.115, +0.036)`, `t=15.0s (0.115, +0.036)`.
- **WebGL 2 (`high` water, `3,000` CPU particles, `5.90 ms`):** `errs = 0`, zero pale ghost around the sunken crate.

| `high` Water | `ultra` Water (duck launched near rim) | `high` Honey | WebGL 2 Water (no pale ghost) |
| --- | --- | --- | --- |
| ![](j115_proof/liq_high_water.webp) | ![](j115_proof/liq_ultra_water.webp) | ![](j115_proof/liq_high_honey.webp) | ![](j115_proof/liq_webgl_water.webp) |
