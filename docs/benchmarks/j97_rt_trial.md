# Job 97 — Half-Resolution Dual-BVH Reflection Ray Tracing Trial (`feat/rt-trial`)

Branch: `feat/rt-trial` (Step 1: Render Lab trial only, strictly guarded to **WebGPU + Ultra** — never touches Curbside).

## URL, Switches & RTX 5070 Laptop Instructions

Open on the deployed or local dev build:

```text
examples/features/rt-trial/index.html?tier=ultra&mode=ssr+rt
```

Switches:
- `?tier=ultra` *(required for RT; `high` WebGPU and `ultra` WebGL 2 never download `streetBvhRt.js`)*
- `?mode=painted|ssr|ssr+rt` *(live HUD buttons toggle without shader recompiles)*
- `?cam=hero|side|drive` *(default `hero`; `drive` moves the camera down the wet neon street)*
- `?freeze=1` *(locks cars & camera for exact A/B screenshots)*
- `?backend=webgl` *(verifies WebGL 2 guard)*

**RTX 5070 Laptop test steps:**
1. Open Chrome with hardware WebGPU enabled at `examples/features/rt-trial/index.html?tier=ultra&mode=ssr+rt&cam=drive` (`1920×1080` or native resolution).
2. Wait ~2 s for the HUD counters to settle, click **Copy numbers**, and repeat for `mode=ssr` and `mode=painted`.
3. Paste the three copied lines (plus browser version, GPU string, and window size) back into notes/status.

## What Changed During P1000 Verification

- **`src/experimental/rtTrial/streetBvhRt.ts`**:
  - Packed `12` separate BVH storage buffers into **`4` interleaved buffers** (`sNodes`, `sTris`, `dNodes`, `dTris` — strictly within WebGPU's `8`-buffer baseline stage limit; previously failed `createComputePipelineAsync` with `12 > 8` on default device limits).
  - Pre-allocated `nodesCpu`/`trisCpu` staging arrays inside `BvhGpuBuffers` (zero per-frame allocations on `updateDynamic`) and guarded `skyColor`'s `pow(max(1.0 - up, 0.0001), ...)` against `0`-base NaNs.
- **`examples/features/rt-trial/main.ts`**:
  - Fixed G-buffer alpha bug discovered via `copyTextureToBuffer` on `rtTrial-refl` (`[0.002, 0.003, 0.007, 0]`): `MeshBasicNodeMaterial` forces `DiffuseColor.w = 1.0` when `transparent: false`, causing non-reflective occluders to write `w = 1` (tracing unnecessary rays) and `makeMaskNrmMat(0.14)` to write `roughness = 1.0` (`glossy = 0`). Switched all 4 G-buffer materials to `outputNode` with `fog: false, toneMapped: false, transparent: true, blending: THREE.NoBlending`.

## Quadro P1000 Measurements (`1280×720`, WebGPU `ultra`, `ERRS []`)

| Case | `ssrMs` | `rtMs` | Total RT Pass | `frameMed` / `p95` | `staticBvh` (once) | `dynamicBvh` (/frame) | VRAM |
|---|---|---|---|---|---|---|---|
| Hero `painted` | 0.000 | 0.000 | **0.000 ms** | 3.50 / 4.20 ms | 984 tris / 703 nodes (`10.4 ms`) | 384 tris / 287 nodes (`1.0 ms`) | 3.85 MiB |
| Hero `ssr` | 0.271 | 0.116 | **0.387 ms** | 3.50 / 4.20 ms | `10.4 ms` | `1.0 ms` | 3.85 MiB |
| Hero `ssr+rt` | 0.272 | 0.313 | **0.586 ms** | 3.50 / 4.10 ms | `10.4 ms` | `1.0 ms` | 3.85 MiB |
| Drive `ssr+rt` | 0.247 | 0.298 | **0.545 ms** | 4.20 / 5.20 ms | `10.3 ms` | `1.2 ms` | 3.85 MiB |

Half-res trace grid: `640×360` (`230,400` rays/frame max, `<= 0.25` ray per full pixel, `gpuTimestamps: true`).

**Guards verified:**
- `guard_high_webgpu` (`?tier=high`): `{ "rtDownloaded": false, "rtLoaded": false }`
- `guard_ultra_webgl` (`?tier=ultra&backend=webgl`): `{ "rtDownloaded": false, "rtLoaded": false }`

## Proof Sheets

- [j97_rt_compare.webp](j97_proof/j97_rt_compare.webp) — `painted`, `ssr`, `ssr+rt` (hero + side view), and `high` WebGPU guard.
- [j97_moving_sequence.webp](j97_proof/j97_moving_sequence.webp) — 4 drive frames (`t=0, +20, +40, +60`), zero Monte Carlo sparkle or temporal smearing.

## Honest P1000 Verdict

**Promising enough to advance to a polish & Curbside-scale benchmark step — NOT ready to drop into Curbside as-is.**
- **What works:** At **`0.55–0.59 ms` GPU** and **`3.85 MiB` VRAM** on the P1000, `ssr+rt` cleanly fills the entire off-screen amber/cyan gantry, left/right neon signage, night sky gradient, and moving car reflections wherever SSR misses, with zero temporal sparkle in motion and zero RT download outside WebGPU Ultra.
- **Honest flaws to fix next:**
  1. **Car roof Fresnel is way too flat/strong** (`0.62` constant mix instead of angle-dependent Schlick Fresnel), making car roofs look mirror-lavender instead of painted clearcoat.
  2. **Rippled road reflections show blocky half-res silhouettes** on sharp rectangular neon signs (needs a lightweight bilateral/roughness blur).
  3. **CPU `dynamicBvh` rebuild (`1.0–1.2 ms` for only `384` tris)** won't scale to full Curbside traffic without a TLAS/BLAS or instanced box-proxy list, and `staticBvh` was only tested on `984` tris.
  4. **Bind groups in `dispatch()`** are currently created per frame; cache them keyed on texture views for zero per-frame allocations before shipping.
