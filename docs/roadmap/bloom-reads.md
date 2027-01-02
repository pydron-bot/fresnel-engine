# Bloom Reads Timing Test (`feat/bloom-reads`)

Measured on **NVIDIA Quadro P1000** (Pascal, Vulkan WebGPU, `1920×1080`, Curbside `map=city`, `tier=high`, `view=chase`), **3 interleaved rounds** (`128 → 130-nocopy → 130-copy`, Day `hour=13, rain=0` and Wet Night `hour=22, rain=0.85`). All `18` runs: `208` pipelines, `0` console errors, `pipeline creation failed = false`.

## Verdict: **Bring the copy back**

Leaving out the full-size `late layer: scene colour` copy is **NOT** at least `0.3 ms` faster — in fact, **`130-nocopy` is `~0.14 ms` SLOWER than `130-copy`** on `late layer: scene colour + bloom: level 0` because the 36-tap `readsOfCopy` costs **`+0.945 ms`** while skipping the copy saves only **`-0.806 ms`**.

| Condition | Mode | `lsc` med (ms) | `bloom: level 0` med (ms) | **`lsc + bl0` (ms)** | Whole frame med (ms) |
|---|---|---:|---:|---:|---:|
| **Day** | `57587aea9` (rc.128) | `0.817` | `1.011` | `1.828` | `22.530` |
| **Day** | `7ddaacdcb` (`130-nocopy`, 36-tap) | `0.014` | `1.733` | `1.747` | `22.443` |
| **Day** | `7ddaacdcb` (`130-copy`, forced ON) | `0.820` | **`0.788`** | **`1.608`** | **`22.323`** |
| **Wet Night** | `57587aea9` (rc.128) | `0.820` | `1.011` | `1.831` | `24.612` |
| **Wet Night** | `7ddaacdcb` (`130-nocopy`, 36-tap) | `0.015` | `1.735` | `1.750` | `28.260` *(r2: `24.588`)* |
| **Wet Night** | `7ddaacdcb` (`130-copy`, forced ON) | `0.820` | **`0.792`** | **`1.612`** | **`24.379`** |

- **`130-nocopy` vs `130-copy` (`lsc + bl0`):** **`+0.139 ms` slower** (Day) and **`+0.138 ms` slower** (Wet Night).
- **`130-copy` vs `rc.128` (`lsc + bl0`):** **`-0.220 ms` faster** (Day) and **`-0.219 ms` faster** (Wet Night) — `bloom: level 0` itself is `0.223 ms` faster on `7ddaacdcb` (`0.788` vs `1.011 ms`) when reading from the copy!
- **Whole-frame medians:** Day `22.443 ms` (`nocopy`) vs `22.323 ms` (`copy`, **`+0.120 ms` slower**). Wet Night clean runs (r2): `24.588 ms` (`nocopy`) vs `24.379 ms` (`copy`, **`+0.209 ms` slower**).

## Raw Interleaved Runs (15-frame median each)

| Round | Mode | Condition | Whole frame (ms) | `bloom: level 0` (ms) | `late layer: scene colour` (ms) |
|---:|---|---|---:|---:|---:|
| 1 | `128` | day | `22.537` | `1.011` | `0.819` |
| 1 | `128` | wet_night | `24.612` | `1.015` | `0.820` |
| 1 | `130-nocopy` | day | `22.640` | `1.730` | `0.014` |
| 1 | `130-nocopy` | wet_night | `28.260` | `1.735` | `0.014` |
| 1 | `130-copy` | day | `25.952` | `0.786` | `0.821` |
| 1 | `130-copy` | wet_night | `24.303` | `0.792` | `0.820` |
| 2 | `128` | day | `22.474` | `1.001` | `0.817` |
| 2 | `128` | wet_night | `24.590` | `1.011` | `0.820` |
| 2 | `130-nocopy` | day | `22.443` | `1.733` | `0.014` |
| 2 | `130-nocopy` | wet_night | `24.588` | `1.735` | `0.014` |
| 2 | `130-copy` | day | `22.083` | `0.788` | `0.816` |
| 2 | `130-copy` | wet_night | `24.379` | `0.792` | `0.818` |
| 3 | `128` | day | `22.530` | `1.016` | `0.817` |
| 3 | `128` | wet_night | `24.621` | `1.007` | `0.821` |
| 3 | `130-nocopy` | day | `22.402` | `1.733` | `0.014` |
| 3 | `130-nocopy` | wet_night | `28.448` | `1.735` | `0.015` |
| 3 | `130-copy` | day | `22.323` | `0.790` | `0.820` |
| 3 | `130-copy` | wet_night | `27.851` | `0.790` | `0.818` |

*(Pass timings `lsc` and `bloom: level 0` were rock-steady to `±0.004 ms` across all 18 runs; four runs saw transient `+3.5 ms` whole-frame spikes outside those two passes — r1 `130-copy` day, r1/r3 `130-nocopy` wet, r3 `130-copy` wet.)*

## `scripts/bloom-taps-smoke.mjs` on Quadro P1000

Exited **`0`** on both **WebGPU** and **WebGL 2**:
- `one pixel`: `worst = 0.00098` (WebGPU & WebGL)
- `at the edges`: `worst = 0.00195` (WebGPU) / `0.00391` (WebGL)
- `on the box`: `worst = 0.00391` (WebGPU) / `0.00073` (WebGL)
- `not a number`: `worst = 0.00098` (WebGPU & WebGL)
- `odd size`: `worst = 0.04688` (WebGPU & WebGL)
