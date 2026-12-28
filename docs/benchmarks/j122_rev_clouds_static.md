# Job 122 — Static Paired 3D Clouds Benchmark (`origin/wip/rev-clouds` @ `e0540d0f`)

Read-only, Quadro P1000 (`nvidia pascal`, WebGPU / Vulkan, `1920×1080`, `deviceScaleFactor: 1`, `governor=0`, `seed=42`, `tier=high`). **Camera standing still** at two City locations, **5 interleaved pairs (`0, 1, 0, 1, 0, 1, 0, 1, 0, 1`)** per location & weather, `0` console/WebGPU errors across all `40` runs.

**Plain verdict:** **PASS — all 4 static tests are `+0.10` to `+0.35 ms` (well under `1.0 ms`), so no ablation was needed.** Job 119's earlier `+1.68 ms` on `city_storm` High was caused by driving traffic/geometry variance (`891k → 1,058k` tris), not the 3D clouds.

## Summary

| Scenario | Static spot | `med(c0)` | `med(c1)` | `Δ med` | `Δ pair mean` | Tris range (`c0` / `c1`) |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `city_storm` High (`h=14.0, rain=1, wet=1`) | `spot1_avenue` | 22.04 ms | 22.20 ms | **+0.17 ms** | **+0.16 ms** | 1,083k–1,095k / 1,074k–1,103k |
| `city_storm` High (`h=14.0, rain=1, wet=1`) | `spot2_junction` | 18.47 ms | 18.57 ms | **+0.10 ms** | **+0.12 ms** | 1,088k–1,111k / 1,088k–1,120k |
| `city_night` High (`h=22.5, rain=0, wet=0`) | `spot1_avenue` | 23.56 ms | 23.84 ms | **+0.28 ms** | **+0.35 ms** | 1,368k–1,373k / 1,372k–1,389k |
| `city_night` High (`h=22.5, rain=0, wet=0`) | `spot2_junction` | 19.33 ms | 19.64 ms | **+0.30 ms** | **+0.31 ms** | 1,343k–1,354k / 1,346k–1,351k |

## Per-Pair Measurements (`rawMed`, triangles, draws)

### `city_storm` — `spot1_avenue` (`cam [9.5, 3.2, 28] → [9.5, 6, -45]`)
| Pair | `c0` ms (tris / draws) | `c1` ms (tris / draws) | `Δ` ms |
| --- | ---: | ---: | ---: |
| 0 | 22.20 (1,088,662 / 324) | 21.92 (1,102,602 / 325) | -0.28 |
| 1 | 22.07 (1,094,676 / 322) | 22.20 (1,074,402 / 320) | +0.13 |
| 2 | 21.95 (1,084,372 / 324) | 22.49 (1,082,528 / 321) | +0.54 |
| 3 | 21.87 (1,094,886 / 322) | 22.30 (1,076,634 / 321) | +0.43 |
| 4 | 22.04 (1,082,708 / 321) | 22.01 (1,079,194 / 321) | -0.03 |

### `city_storm` — `spot2_junction` (`cam [-52, 2.5, 16] → [12, 5.5, -24]`)
| Pair | `c0` ms (tris / draws) | `c1` ms (tris / draws) | `Δ` ms |
| --- | ---: | ---: | ---: |
| 0 | 18.47 (1,088,175 / 339) | 18.60 (1,103,648 / 339) | +0.13 |
| 1 | 18.44 (1,088,145 / 339) | 18.54 (1,102,983 / 340) | +0.10 |
| 2 | 18.52 (1,110,571 / 340) | 18.67 (1,120,297 / 340) | +0.15 |
| 3 | 18.49 (1,110,525 / 337) | 18.57 (1,098,181 / 339) | +0.08 |
| 4 | 18.41 (1,098,205 / 339) | 18.55 (1,088,223 / 339) | +0.14 |

### `city_night` — `spot1_avenue`
| Pair | `c0` ms (tris / draws) | `c1` ms (tris / draws) | `Δ` ms |
| --- | ---: | ---: | ---: |
| 0 | 23.57 (1,371,576 / 344) | 23.84 (1,371,588 / 345) | +0.27 |
| 1 | 23.56 (1,370,284 / 345) | 23.81 (1,371,788 / 345) | +0.24 |
| 2 | 23.58 (1,372,616 / 346) | 23.98 (1,376,336 / 346) | +0.40 |
| 3 | 23.46 (1,372,692 / 346) | 23.93 (1,389,004 / 349) | +0.47 |
| 4 | 23.48 (1,367,840 / 345) | 23.83 (1,371,588 / 345) | +0.35 |

### `city_night` — `spot2_junction`
| Pair | `c0` ms (tris / draws) | `c1` ms (tris / draws) | `Δ` ms |
| --- | ---: | ---: | ---: |
| 0 | 19.29 (1,353,582 / 358) | 19.64 (1,351,154 / 354) | +0.34 |
| 1 | 19.34 (1,343,108 / 353) | 19.64 (1,345,512 / 357) | +0.30 |
| 2 | 19.31 (1,346,546 / 353) | 19.61 (1,348,734 / 357) | +0.30 |
| 3 | 19.33 (1,346,746 / 352) | 19.65 (1,350,116 / 352) | +0.32 |
| 4 | 19.33 (1,347,856 / 354) | 19.63 (1,349,196 / 358) | +0.30 |
