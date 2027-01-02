# Dense Rock Cliff (`feat/dense-rock` @ `390685b67`) — Quadro P1000 Benchmark

Job 356 part 1. Measured on Linux, NVIDIA Quadro P1000 (`vendor: "nvidia", architecture: "pascal"`), hardware Vulkan WebGPU & WebGL 2 via Chromium (`headless: false`, `xvfb-run`).
Page: `examples/features/dense-scenery/index.html?scene=gorge`

## Results (`gorge`, 65 steady-state frames per cell)

| Tier / Viewport | Backend | Mode | View | Median | p95 | CPU | Drawn Tris | Clusters | Calls | GPU VRAM Δ | JS Heap | Errors |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `phone` (`844×390`) | WebGPU | `regular` | `ground` | `16.7 ms` | `17.5 ms` | `1.0 ms` | `503,901` | — | `208` | `+131 MiB` | `41.0 MB` | `0`\* |
| `phone` (`844×390`) | WebGPU | `regular` | `path` | `16.8 ms` | `17.3 ms` | `1.5 ms` | `503,901` | — | `436` | `+130 MiB` | `44.5 MB` | `0`\* |
| `phone` (`844×390`) | WebGL 2 | `regular` | `ground` | `16.6 ms` | `17.5 ms` | `0.7 ms` | `503,901` | — | `205` | `+99 MiB` | `40.0 MB` | `0` |
| `phone` (`844×390`) | WebGL 2 | `regular` | `path` | `16.8 ms` | `17.3 ms` | `1.6 ms` | `503,901` | — | `403` | `+99 MiB` | `43.2 MB` | `0` |
| `high` (`1280×720`) | WebGPU | `meshlets` | `ground` | `16.7 ms` | `17.5 ms` | `3.0 ms` | `394,816` | `6,169` | `274` | `+207 MiB` | `105.7 MB` | `0` |
| `high` (`1280×720`) | WebGPU | `meshlets` | `path` | `16.7 ms` | `17.4 ms` | `1.5 ms` | `540,480` | `8,445` | `570` | `+207 MiB` | `113.5 MB` | `0` |
| `high` (`1280×720`) | WebGPU | `clusters` | `ground` | `16.7 ms` | `17.4 ms` | `1.3 ms` | `394,816` | `6,169` | `769` | `+199 MiB` | `133.9 MB` | `0` |
| `high` (`1280×720`) | WebGPU | `clusters` | `path` | `16.8 ms` | `17.4 ms` | `0.9 ms` | `559,552` | `8,743` | `988` | `+194 MiB` | `137.7 MB` | `0` |
| `high` (`1280×720`) | WebGL 2 | `regular` | `ground` | `16.8 ms` | `17.2 ms` | `1.6 ms` | `920,761` | — | `205` | `+144 MiB` | `63.7 MB` | `0` |
| `high` (`1280×720`) | WebGL 2 | `regular` | `path` | `16.8 ms` | `17.3 ms` | `1.4 ms` | `920,761` | — | `439` | `+143 MiB` | `62.0 MB` | `0` |
| `ultra` (`1280×720`) | WebGPU | `meshlets` | `ground` | `16.7 ms` | `17.2 ms` | `1.8 ms` | `394,816` | `6,169` | `267` | `+174 MiB` | `125.0 MB` | `0` |
| `ultra` (`1280×720`) | WebGPU | `meshlets` | `path` | `16.6 ms` | `17.4 ms` | `1.9 ms` | `540,288` | `8,442` | `531` | `+173 MiB` | `120.5 MB` | `0` |
| `ultra` (`1280×720`) | WebGPU | `clusters` | `ground` | `16.7 ms` | `17.2 ms` | `1.2 ms` | `394,816` | `6,169` | `734` | `+175 MiB` | `141.0 MB` | `0` |
| `ultra` (`1280×720`) | WebGPU | `clusters` | `path` | `16.8 ms` | `17.3 ms` | `2.4 ms` | `558,976` | `8,734` | `935` | `+172 MiB` | `133.7 MB` | `0` |
| `ultra` (`1280×720`) | WebGL 2 | `regular` | `ground` | `16.8 ms` | `17.4 ms` | `1.5 ms` | `920,761` | — | `205` | `+144 MiB` | `64.0 MB` | `0` |
| `ultra` (`1280×720`) | WebGL 2 | `regular` | `path` | `16.6 ms` | `17.4 ms` | `1.6 ms` | `920,761` | — | `409` | `+143 MiB` | `61.5 MB` | `0` |

\* Only console entry on the first context (`phone-webgpu`) was a `/favicon.ico` 404; zero shader, WebGPU, or JS errors across all 16 combinations.
Source scene detail: `fullDetailTris = 257,998` (`phone`), `5,114,988` (`high`/`ultra`, `regularBudgetTris = 402,700`). Build time: `~20 ms` (`phone`), `~79–81 ms` (`high`/`ultra`). Cold load time: `1.15–2.61 s`.

## May the Page Be Listed?

**Yes — as a feature/experiment page with its own limits (not under Curbside's phone budget):**
- Every mode/tier/backend hits VSync (`16.6–16.8 ms` median, `17.2–17.5 ms` p95) on the Quadro P1000 with zero shader errors.
- WebGPU meshlets cuts `5.11M → 395k` triangles (`-92%`) on the ground view (`6,169` clusters) and `540k` on the flyover (`8,445` clusters).
- **Limits needed:**
  - **VRAM:** `+99 MiB` (`phone-webgl`), `+131 MiB` (`phone-webgpu`), `+144 MiB` (`high/ultra-webgl`), `+174–207 MiB` (`high/ultra-webgpu`).
  - **Phone:** `504k` rendered tris (including shadows) and `208` (`ground`) / `436` (`path`) draw calls — exceeds Curbside's `165` draw / `310k` tri phone ceiling.
  - **High / Ultra:** `267–570` draw calls (`meshlets`), `734–988` in debug `clusters` view, `921k` rendered tris on WebGL 2 `regular` (with shadows).

## Visual Notes

- WebGPU `high` (`meshlets`) and WebGL 2 `high` (`regular`) match closely in silhouette, lighting, and boulder contact.
- Cluster colors (`?clusters=1`) render cleanly with clear cluster size grading toward the gorge walls and ground plane.
- Minor polish opportunities seen on screen: slight gravel texture stretching on the steep left cliff face, and a somewhat dark cast shadow behind the foreground left boulder.
