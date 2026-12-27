# Job 92 — Fused 1-Pass Workgroup FFT & Same-Camera Proofs (`feat/storm-water`)

## 1. Root cause & fix (`src/webgpu/water/fftWaves.ts`)

Previously `FftWaveCascades.update()` queued **`32` separate TSL compute nodes on `high`** (`2 × 128²`) and **`50` on `ultra`** (`256² + 2 × 128²`) through Three.js's per-node JS `nodeFrame` / `bindings` / `pipelines` loop every frame, lifting Curbside's `rAF p95` to `53–68 ms` and Storm Rescue `ultra`'s `p95` by `+4.65 ms`.

Replaced the steady-state WebGPU path with **one fused native `GPUComputePass` (`specAndRowFft` + `colFftAndPack`)** using `var<workgroup>` shared-memory Stockham 1D FFT (`4 KB` SRAM for `128`, `8 KB` SRAM for `256` — reusing `ping`/`pong` for `buf0` then `buf1`, fitting well under WebGPU's `16 KB` guaranteed minimum):
- **`High`:** `32` dispatches → **`4` dispatches** in **1 compute pass, 1 `queue.submit`**.
- **`Ultra`:** `50` dispatches → **`6` dispatches** in **1 compute pass, 1 `queue.submit`**.
- Zero Three.js per-frame `nodeFrame`/binding overhead; all cascades still update every frame at full rate.
- Rebuilds cleanly if `GPUDevice` or `StorageTexture` handles change (lost device); destroys all native `GPUBuffer`s on `dispose()`.
- Falls back cleanly to existing TSL nodes before Three.js allocates `StorageTexture`s on frame 0 or when not on WebGPU.
- `vitest`: `fftWaves.test.ts` + `openWaterPro.test.ts` **`6/6` passed** (`swell_max_diff = 0.0000cm`).

## 2. 60-Second Continuous Driving Frame Gaps (Quadro P1000, `1280×720`, `governor=0`, `pilot=1`, `0` errors)

### Before (`bced64fd` — 32/50 TSL dispatches per frame)

| Run | Frames | `med` | `p95` | `p99` | `max` | `gpuMed` | `gpuP95` |
|---|---:|---:|---:|---:|---:|---:|---:|
| `HIGH_OFF_1` | 4,443 | 11.3 ms | 25.0 ms | 48.0 ms | 309.8 ms | 13.31 ms | 14.08 ms |
| `HIGH_PRO_1` | 4,253 | 11.6 ms | 26.3 ms | 49.9 ms | 265.3 ms | 13.54 ms | 16.47 ms |
| `HIGH_OFF_2` | 4,412 | 11.8 ms | 24.6 ms | 48.3 ms | 327.6 ms | 13.00 ms | 14.96 ms |
| `ULTRA_OFF_1` | 4,059 | 12.7 ms | 25.7 ms | 52.7 ms | 167.0 ms | 14.07 ms | 16.19 ms |
| **`ULTRA_PRO_1`** | 3,606 | 13.9 ms | **`31.0 ms`** (`+4.65 ms`) | 53.0 ms | 126.5 ms | 14.44 ms | 15.73 ms |
| `ULTRA_OFF_2` | 4,013 | 13.0 ms | 27.0 ms | 46.7 ms | 106.5 ms | 14.49 ms | 15.88 ms |

### After (Fused 1-pass WGSL workgroup Stockham — 4/6 dispatches per frame)

| Run | Frames | `med` | `p95` | `p99` | `max` | `gpuMed` | `gpuP95` |
|---|---:|---:|---:|---:|---:|---:|---:|
| `HIGH_OFF_1` | 4,457 | 11.1 ms | 25.0 ms | 52.4 ms | 169.8 ms | 13.05 ms | 13.88 ms |
| **`HIGH_PRO_1`** | 4,297 | **11.3 ms** (`+0.15 ms`) | **`26.4 ms`** (**`+1.0 ms` vs avg OFF**) | 52.9 ms | 216.0 ms | 13.98 ms | 16.04 ms |
| `HIGH_OFF_2` | 4,368 | 11.2 ms | 25.8 ms | 47.9 ms | 199.5 ms | 12.94 ms | 14.41 ms |
| `ULTRA_OFF_1` | 4,008 | 12.7 ms | 27.2 ms | 42.7 ms | 156.0 ms | 14.21 ms | 15.30 ms |
| **`ULTRA_PRO_1`** | 3,820 | **13.1 ms** (`+0.25 ms`) | **`28.3 ms`** (**`+1.2 ms` vs avg OFF**) | 52.9 ms | 281.0 ms | 14.33 ms | 15.81 ms |
| `ULTRA_OFF_2` | 3,974 | 13.0 ms | 27.0 ms | 44.0 ms | 191.4 ms | 14.75 ms | 18.19 ms |

- **`HIGH` `Δ p95`:** **`+1.0 ms`** (`26.4` vs `25.4` avg OFF) — **PASS (`≤ +2.0 ms`)**.
- **`ULTRA` `Δ p95`:** **`+1.2 ms`** (`28.3` vs `27.1` avg OFF, down from `+4.65 ms`) — **PASS (`≤ +2.0 ms`)**.
- Note: Curbside Low Key `rAF p95` should be re-checked with this fused FFT before Curbside water lands (this branch keeps `feat/storm-water` scoped strictly to Storm Rescue + `fftWaves.ts`).

## 3. Exact Same-Camera Proofs (`OLD` vs `PRO`)

[j92_sr_same_camera.webp](./j92_proof/j92_sr_same_camera.webp) — identical camera, boat, seed, wave clock, mood, and lighting on both sides (`0` errors, `0` WGSL validation warnings):
- **Harbour (`cam [17, 3.3, 196.8]`, `t = 1.16–1.17 s`):** crisper fine ripples along jetty pilings and hull, matching exposure and waterline (`boatY = -0.04 m` on both).
- **Wake at `19.2 knots` (`cam [17.4, 5.8, 287.6]`, `t = 2.62–2.65 s`):** richer multi-cascade wavelets, deeper blue-teal troughs, sunlit crests, crisp foamy V-wake behind twin outboards (`boatY = 0.01 vs 0.02 m`, `1 cm` diff).
- **Storm at the Teeth (`cam [170, 5.4, 417]`, `t = 1.16–1.18 s`):** sharper choppy faces and crest lighting (`boatY = -1.34 vs -1.32 m`, `2 cm` diff).
- **Night + rain + harbour lamps (`cam [17, 3.3, 196.8]`, `rain = 0.85`, `hour = 21.8`):** **long warm golden streaks beneath every harbour lamp** preserved in full across the rippled rain-struck water (`boatY = -0.05 m` on both).
