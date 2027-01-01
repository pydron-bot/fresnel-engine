# Ray Tracing Comparison Page — Job 274 (`feat/rt-page`)

Branched from `origin/feat/rt-trial` (`4e0e552a3`, Job 97). Opens at `examples/features/rt-trial/index.html?tier=ultra&mode=split&freeze=1`.

## Verdict for Curbside's Ultra

**Not worth it for Curbside's Ultra today:** software compute-shader BVH tracing costs `2.31 ms` GPU (`+1.70 ms` for a single 4-tap soft shadow alone) and `1.1–1.2 ms/frame` CPU dynamic BVH rebuild on only `1,368` box triangles — far below Curbside's real city and traffic geometry — while SSR + shadow maps already run in `0.31 ms` without blocky half-res silhouettes; revisit only for hardware ray queries (`ray_query`/TLAS) or as a reflections-only (`~0.3 ms`) coarse-proxy test on RTX 5070 Laptop.

## What was added on top of Job 97

- **One soft ray-traced directional shadow (`streetBvhRt.ts`):** 4-tap stratified cone shadow rays (`~3.1°` half-angle penumbra) against the same dual SAH BVHs (`staticBvh` + `dynamicBvh`) into a half-res `rgba16float` `shadowTex`, aligned to the same directional light vector (`(18, 22, 12)`) as the `2048×2048` `PCFSoftShadowMap` baseline.
- **Schlick Fresnel clearcoat on car roofs** (`0.04 + 0.96 * (1 - N·V)^5`) fixing Job 97's flat `0.62` lavender mirror look.
- **Cached WebGPU bind groups** keyed on `(tPos, tNorm, tCol, tDepth)` — zero per-frame bind group allocations.
- **Live Split Compare mode (`?mode=split`)**: left half = Today (`SSR + PCFSoftShadowMap`), right half = `RT Reflections + 4-tap RT Soft Shadow`, with a 2 px divider (`painted`, `ssr+smap`, `rt+shadow`, `split`).

## Quadro P1000 measurements (`1280×720`, WebGPU Vulkan, `0` errors)

Half-res trace grid: `640×360` (`230,400` pixels/frame). `staticBvh`: `984` tris / `703` nodes (`14.1–18.1 ms` once). `dynamicBvh`: `384` tris / `287` nodes (`1.0–2.0 ms/frame`). VRAM: **`5.61 MiB`** (up from `3.85 MiB` with `shadowTex`).

| Mode / Camera | `ssrMs` | `rtMs` | Total RT Pass | Frame med / p95 | `rtDownloaded` |
| --- | ---: | ---: | ---: | ---: | --- |
| Hero `painted` | `0.000` | `0.000` | `0.000 ms` | `16.7 / 133.4 ms` | `true` |
| Hero `ssr+smap` (today) | `0.311` | `0.105` | **`0.417 ms`** | `16.7 / 249.9 ms` | `true` |
| Hero `rt+shadow` | `0.301` | **`2.013`** | **`2.314 ms`** | `16.7 / 300.1 ms` | `true` |
| Hero `split` (L today \| R RT) | `0.282` | `1.895` | `2.177 ms` | `16.7 / 266.6 ms` | `true` |
| Side `rt+shadow` | `0.287` | `1.819` | `2.105 ms` | `16.7 / 266.6 ms` | `true` |
| Drive `rt+shadow` | `0.249` | `1.638` | `1.887 ms` | `16.7 / 116.7 ms` | `true` |
| Guard: `high` WebGPU | — | — | — | `16.7 / 166.7 ms` | **`false`** |
| Guard: `ultra` WebGL 2 | — | — | — | `16.7 / 33.3 ms` | **`false`** |

*(Frame p95 reflects cold startup spikes inside the first 40 rAF frames; GPU pass numbers are hardware timestamp queries.)*

## Proof sheet

- [`docs/proof/j274/j274_rt_page_proof.jpg`](../proof/j274/j274_rt_page_proof.jpg) (`136 KB`, `0` errors) — painted baseline, today (`SSR + ShadowMap`), `RT + Soft Shadow`, `Split (L Today | R RT)`, side view, and drive motion.
