# Job 88 — Towers & City Block on a Real GPU (`origin/feat/buildings` @ `e9617ef3`, report only)

**Zero changes made to `feat/buildings`.** Measured on **NVIDIA Quadro P1000** (Chrome 153, Vulkan WebGPU + WebGL 2, `--disable-gpu-vsync --disable-frame-rate-limit`).

- **Note on tiers:** `examples/features/buildings/districtPage.ts` (`skyline` & `city`) does **not** branch on `?tier=` — it uses fixed `setPixelRatio(Math.min(devicePixelRatio, 1.3))` (only `examples/features/buildings/main.ts` reads `?tier=phone`). All 5 tiers were measured as viewport/DPR presets: `phone` (`844×390@1`), `low` (`960×540@1`), `medium` (`1280×720@1`), `high` (`1280×720@1.3`), `ultra` (`1920×1080@1`).
- **Errors:** **`0`** console/page/shader/WGSL errors across all **28** runs. (One harmless Vite pre-scan warning for optional `three-mesh-bvh` imported by `tools/editor/picking.ts`, unrelated to `buildings`.)

## 1. Cost & Draw Matrix (Quadro P1000)

| Style | Backend | Tier preset | Time | Draws | Triangles | `rAF` med | `rAF` p95 | Errors |
|---|---|---|---|---:|---:|---:|---:|---:|
| `skyline` (60 lots) | WebGPU | `phone` | dusk / noon | 4 / 4 | 20,959 / 18,175 | 1.1 / 0.8 ms | 3.1 / 1.6 ms | 0 |
| `skyline` (60 lots) | WebGPU | `low` | dusk | 4 | 19,645 | 1.4 ms | 2.8 ms | 0 |
| `skyline` (60 lots) | WebGPU | `medium` | dusk | 4 | 19,645 | 1.1 ms | 2.2 ms | 0 |
| `skyline` (60 lots) | WebGPU | `high` | dusk / noon | 4 / 4 | 19,645 / 16,861 | 1.7 / 0.8 ms | 3.7 / 2.2 ms | 0 |
| `skyline` (60 lots) | WebGPU | `ultra` | dusk | 4 | 19,645 | 1.9 ms | 3.6 ms | 0 |
| `skyline` (60 lots) | WebGL 2 | `phone` | dusk / noon | 4 / 4 | 20,959 / 18,175 | 1.9 / 1.2 ms | 4.4 / 2.3 ms | 0 |
| `skyline` (60 lots) | WebGL 2 | `low` | dusk | 4 | 19,645 | 1.6 ms | 3.3 ms | 0 |
| `skyline` (60 lots) | WebGL 2 | `medium` | dusk | 4 | 19,645 | 1.3 ms | 4.6 ms | 0 |
| `skyline` (60 lots) | WebGL 2 | `high` | dusk / noon | 4 / 4 | 19,645 / 16,861 | 1.0 / 0.8 ms | 4.2 / 1.1 ms | 0 |
| `skyline` (60 lots) | WebGL 2 | `ultra` | dusk | 4 | 19,645 | 1.1 ms | 2.0 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGPU | `phone` | noon / dusk | 7 / 7 | 44,323 / 44,323 | 2.2 / 1.8 ms | 3.9 / 2.6 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGPU | `low` | noon | 7 | 44,323 | 1.2 ms | 2.7 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGPU | `medium` | noon | 7 | 44,323 | 1.8 ms | 3.6 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGPU | `high` | noon / dusk | 7 / 7 | 44,323 / 44,323 | 1.5 / 1.9 ms | 3.3 / 3.1 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGPU | `ultra` | noon | 7 | 44,323 | 1.7 ms | 3.2 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGL 2 | `phone` | noon / dusk | 7 / 7 | 44,323 / 44,323 | 1.6 / 2.0 ms | 2.3 / 3.7 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGL 2 | `low` | noon | 7 | 44,323 | 2.0 ms | 3.5 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGL 2 | `medium` | noon | 7 | 44,323 | 1.5 ms | 4.0 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGL 2 | `high` | noon / dusk | 7 / 7 | 44,323 / 44,323 | 1.6 / 0.7 ms | 3.5 / 1.7 ms | 0 |
| `city` (32 lots + 8 cottages) | WebGL 2 | `ultra` | noon | 7 | 44,323 | 1.2 ms | 3.3 ms | 0 |

## 2. Visual, Flicker & LOD Findings

- **Backend parity:** WebGPU and WebGL 2 look **identical** across `skyline` and `city`, noon and dusk, phone and high ([j88_noon_dusk_compare.webp](./j88_proof/j88_noon_dusk_compare.webp), [j88_phone_compare.webp](./j88_proof/j88_phone_compare.webp)).
- **Facade flicker / moiré:**
  - **Mid / close (`skyline` `f3–f5`, all `city` views):** solid panes, mullions, and frames — **zero z-fighting or facade flickering**.
  - **Far `skyline` dusk (`380 m` / `phone` `844×390`):** **mild subpixel aliasing/speckle** on the narrowest lit window bands where 1–2 px bright rectangles sit between dark spandrels. Water reflections stay clean and sparse.
- **LOD transitions (`j88_motion_strips.webp`, 6 consecutive dolly frames):**
  - **`skyline` (`380 m → 125 m`):** **`4` draws constant**; triangles stepped smoothly `21,995 → 22,895 → 23,229 → 23,747 → 24,265 → 24,727` (`~+500` tris/step, **zero visible pop**).
  - **`city` (`36 m → 140 m`):** triangles stepped `44,323 → 43,147 → 35,759 → 32,859 → 31,267 → 30,593` (`draws`: `7 → 7 → 8 → 6 → 6 → 6`, one ~7.4k tri step between `f1` and `f2` and `+1` transient draw on `f2`). (Note: `f1`'s dark brown left half is a foreground corner building our dolly camera briefly grazed.)
- **Minor demo-page notes (report only):**
  - The `<` back button slightly overlaps the top-left `Skyline · 60` / `City block` header text at `844×390` (`j88_phone_compare.webp`).
  - Pulling back past the end of `city` avenue shows the road strip terminating squarely against the olive ground plane (`f2–f5`).
