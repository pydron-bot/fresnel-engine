# Live Curbside 50-Config Shader & Picture Audit — Quadro P1000

- **Date:** 2026-12-23
- **Target:** Live Curbside `v9.0.0-rc.53` (`https://deeek.org/fresnel-engine/curbside-city/index.html?map=<map>&tier=<tier>&backend=<backend>&play=1&view=chase&fresneldev=1`)
- **Browser / GPU:** Chromium `153.0.8010.12` (Playwright `chromium-1243`, `xvfb-run -a`, `headless: false`, Vulkan), NVIDIA Quadro P1000 (`nvidia` / `pascal`)
- **Hold duration:** ~42 s active driving after canvas creation (~45–50 s total per config, 50/50 sequential)
- **Raw JSONL:** [curbside-matrix-quadro-p1000.jsonl](curbside-matrix-quadro-p1000.jsonl)
- **No Curbside or engine files were modified.**

## Key Findings

1. **All 5/5 WebGPU `ultra` configs render a black 3D world** (only HUD + post-TAA explosion/smoke FX sprites appear; `63.2%–76.7%` black pixels). Each emits **2×** `renderPipeline_NodeMaterial_*` Tint IR error (`error: swizzle view instruction still has usages after lowering`) — matching the `TaauNode` WebGPU Ultra black-screen bug fixed on `feat/tether-aaa` in `c64e29f` (`src/webgpu/post/cameraOptics.ts`). On **The City**, the 4 `hyper-impostor:*` errors also fire (`6` total). Evidence: [curbside-fault-city-ultra-black.png](curbside-fault-city-ultra-black.png), [curbside-fault-lowkey-ultra-black.png](curbside-fault-lowkey-ultra-black.png). *(Note: a 60 s idle follow-up probe without driving inputs did not trigger `NodeMaterial_2238` on `sterling` `ultra`, so that shader module itself was not re-captured during the follow-up.)*
2. **The City WebGPU `low`, `medium`, `high` (`phone` clean):** each emits the 4 `hyper-impostor:oak/birch/spruce/maple` Tint IR swizzle errors documented in [CURBSIDE_TINT_SWIZZLE_REPORT.md](CURBSIDE_TINT_SWIZZLE_REPORT.md) (`decodeHemi(nd.xy)` at `src/webgpu/foliage/hyperTrees.ts:1033`). All other maps (`sterling`, `lowkey`, `northridge`, `testlake`) are clean (`0` errors) on WebGPU `phone`–`high`.
3. **All 25/25 WebGL 2 configs:** `0` console, page, or GPU errors. However, `webgl_northridge_high` and `webgl_northridge_ultra` (`hud=no`, mean `15.9`) were still on `Building shaders 6 / 8… 59%` after ~46 s — see [curbside-fault-northridge-webgl-ultra-compiling.png](curbside-fault-northridge-webgl-ultra-compiling.png).

## Full 50-Config Matrix

| Backend | Map | Tier | p50 (ms) | p95 (ms) | Mean / Black% | HUD | Errors | Status / Notes |
|---|---|---|---|---|---|---|---|---|
| webgpu | city | phone | 16.7 | 16.8 | 129.6 / 0% | yes | 0 | OK: clean |
| webgpu | city | low | 16.7 | 16.8 | 136.4 / 0% | yes | 4 | **ERR**: renderPipeline_hyper-impostor:oak_322, renderPipeline_hyper-impostor:birch_328 (+2) |
| webgpu | city | medium | 16.7 | 16.8 | 104.1 / 0% | yes | 4 | **ERR**: renderPipeline_hyper-impostor:oak_336, renderPipeline_hyper-impostor:birch_342 (+2) |
| webgpu | city | high | 16.7 | 199.9 | 119.2 / 0% | yes | 4 | **ERR**: renderPipeline_hyper-impostor:oak_364, renderPipeline_hyper-impostor:birch_370 (+2) |
| webgpu | city | ultra | 33.3 | 200 | 8.1 / 76.7% | yes | 6 | **BLACK**: renderPipeline_NodeMaterial_2290, renderPipeline_hyper-impostor:oak_392 (+3) |
| webgpu | sterling | phone | 16.7 | 16.8 | 121.1 / 0% | yes | 0 | OK: clean |
| webgpu | sterling | low | 16.7 | 16.8 | 124.5 / 0% | yes | 0 | OK: clean |
| webgpu | sterling | medium | 16.7 | 16.8 | 123.7 / 0% | yes | 0 | OK: clean |
| webgpu | sterling | high | 16.7 | 116.7 | 133.8 / 0% | yes | 0 | OK: clean |
| webgpu | sterling | ultra | 16.7 | 133.3 | 12.4 / 71.1% | yes | 2 | **BLACK**: renderPipeline_NodeMaterial_2238 |
| webgpu | lowkey | phone | 16.7 | 16.8 | 149 / 0% | yes | 0 | OK: clean |
| webgpu | lowkey | low | 16.7 | 16.8 | 152.6 / 0% | yes | 0 | OK: clean |
| webgpu | lowkey | medium | 16.7 | 16.8 | 154.6 / 0% | yes | 0 | OK: clean |
| webgpu | lowkey | high | 16.7 | 183.3 | 110.2 / 0% | yes | 0 | OK: clean |
| webgpu | lowkey | ultra | 16.7 | 183.2 | 20.4 / 63.2% | yes | 2 | **BLACK**: renderPipeline_NodeMaterial_2287 |
| webgpu | northridge | phone | 16.7 | 16.8 | 147 / 0% | yes | 0 | OK: clean |
| webgpu | northridge | low | 16.7 | 16.8 | 120.9 / 0% | yes | 0 | OK: clean |
| webgpu | northridge | medium | 16.7 | 16.8 | 120.2 / 0% | yes | 0 | OK: clean |
| webgpu | northridge | high | 16.7 | 200 | 124.1 / 0% | yes | 0 | OK: clean |
| webgpu | northridge | ultra | 16.7 | 200 | 12.1 / 74.2% | yes | 2 | **BLACK**: renderPipeline_NodeMaterial_2786 |
| webgpu | testlake | phone | 16.7 | 16.8 | 147.8 / 0% | yes | 0 | OK: clean |
| webgpu | testlake | low | 16.7 | 16.8 | 135.2 / 0% | yes | 0 | OK: clean |
| webgpu | testlake | medium | 16.7 | 16.8 | 118 / 0% | yes | 0 | OK: clean |
| webgpu | testlake | high | 16.7 | 66.7 | 144.7 / 0% | yes | 0 | OK: clean |
| webgpu | testlake | ultra | 16.7 | 100 | 16.3 / 67.1% | yes | 2 | **BLACK**: renderPipeline_NodeMaterial_2218 |
| webgl | city | phone | 16.7 | 16.8 | 140.1 / 0% | yes | 0 | OK: clean |
| webgl | city | low | 16.7 | 33.4 | 118.2 / 0% | yes | 0 | OK: clean |
| webgl | city | medium | 16.7 | 100 | 120.6 / 0% | yes | 0 | OK: clean |
| webgl | city | high | 33.3 | 216.8 | 131.7 / 0% | yes | 0 | OK: clean |
| webgl | city | ultra | 16.8 | 233.3 | 140.4 / 0% | yes | 0 | OK: clean |
| webgl | sterling | phone | 16.7 | 16.8 | 142 / 0% | yes | 0 | OK: clean |
| webgl | sterling | low | 16.7 | 33.3 | 108.6 / 0% | yes | 0 | OK: clean |
| webgl | sterling | medium | 16.7 | 33.4 | 140.7 / 0% | yes | 0 | OK: clean |
| webgl | sterling | high | 16.7 | 216.7 | 49.9 / 0% | yes | 0 | OK: clean |
| webgl | sterling | ultra | 16.7 | 216.7 | 50.3 / 0% | yes | 0 | OK: clean |
| webgl | lowkey | phone | 16.7 | 16.8 | 111.5 / 0% | yes | 0 | OK: clean |
| webgl | lowkey | low | 16.7 | 33.3 | 122.1 / 0.1% | yes | 0 | OK: clean |
| webgl | lowkey | medium | 16.7 | 33.4 | 42.9 / 0% | yes | 0 | OK: clean |
| webgl | lowkey | high | 33.3 | 216.7 | 136.8 / 0% | yes | 0 | OK: clean |
| webgl | lowkey | ultra | 33.3 | 216.7 | 143.8 / 0% | yes | 0 | OK: clean |
| webgl | northridge | phone | 16.7 | 183.3 | 125.3 / 0% | yes | 0 | OK: clean |
| webgl | northridge | low | 16.7 | 199.9 | 124.2 / 0% | yes | 0 | OK: clean |
| webgl | northridge | medium | 16.7 | 200 | 128.7 / 0% | yes | 0 | OK: clean |
| webgl | northridge | high | 16.7 | 233.4 | 15.9 / 0% | no | 0 | SLOW BOOT: still compiling shaders (6/8, 59%) |
| webgl | northridge | ultra | 16.7 | 233.3 | 15.9 / 0% | no | 0 | SLOW BOOT: still compiling shaders (6/8, 59%) |
| webgl | testlake | phone | 16.7 | 16.8 | 121.1 / 0% | yes | 0 | OK: clean |
| webgl | testlake | low | 16.7 | 16.8 | 134.9 / 0% | yes | 0 | OK: clean |
| webgl | testlake | medium | 16.7 | 33.4 | 125.1 / 0% | yes | 0 | OK: clean |
| webgl | testlake | high | 16.7 | 216.6 | 130.3 / 0% | yes | 0 | OK: clean |
| webgl | testlake | ultra | 16.7 | 216.6 | 140.4 / 0% | yes | 0 | OK: clean |
