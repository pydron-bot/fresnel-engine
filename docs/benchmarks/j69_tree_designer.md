# Job 69 — Tree Designer (`origin/feat/tree-designer` @ `c9e9a813`) on Quadro P1000

Measured on NVIDIA Quadro P1000 (Chrome 153 Vulkan, Linux) against `examples/features/tree-designer/index.html` (default 30-kind orchard) and `?forest=2000`.

- Host load during capture: `6.63 → 9.08` (external CPU activity; `p50`/`p95` CPU frame times are fine, note caveats below).
- **`tier=ultra` currently equals `tier=high`:** `examples/features/tree-designer/main.ts` (lines 17 and 290) only branches on `tier === 'phone'`, passing `{ tier: phone ? 'phone' : 'high' }` and identical `pixelRatio` (`1.6`), `draws`, `triangles`, and LOD counts.
- **GPU timer caveats:** `timestamp-query` returned `6–13` samples on `phone` and only `1–2` samples on `high`/`ultra` (overlapping `mapAsync`); WebGL 2 did not expose a GPU timer (`supported: false`).
- **Proof sheet:** [`j69_proof/j69_forest_walk_and_loss.webp`](j69_proof/j69_forest_walk_and_loss.webp)

## 12-Config Results

| Config | Viewport | Load (ms) | Draws | Tris | LOD counts (`near/mid/dist/pic`) | Frame p50 / p95 / max (ms) | GPU ms (samples) | Geom / Tex / JS Heap | Errs |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | --- | ---: |
| `default_phone_webgpu` | 390×844 | 14,995 | 43 | 31,633 | `14/20/0/146` | 2.4 / 6.0 / 16.1 | 0.98 / 1.49 / 1.49 (6) | 123 / 125 / 76.2 MB | 0 |
| `default_high_webgpu` | 1280×720 | 24,011 | 59 | 199,765 | `18/33/46/83` | 3.1 / 6.9 / 10.0 | 4.80 (2) | 123 / 125 / 157.0 MB | 0 |
| `default_ultra_webgpu` | 1280×720 | 23,518 | 59 | 199,765 | `18/33/46/83` | 2.8 / 7.0 / 9.2 | 7.43 (1) | 123 / 125 / 170.2 MB | 0 |
| `default_phone_webgl` | 390×844 | 6,028 | 43 | 31,633 | `14/20/0/146` | 2.9 / 6.7 / 9.7 | n/a | 123 / 125 / 95.3 MB | 0 |
| `default_high_webgl` | 1280×720 | 13,662 | 59 | 199,765 | `18/33/46/83` | 3.2 / 8.1 / 10.1 | n/a | 123 / 125 / 167.5 MB | 0 |
| `default_ultra_webgl` | 1280×720 | 13,542 | 59 | 199,765 | `18/33/46/83` | 3.4 / 7.6 / 9.5 | n/a | 123 / 125 / 160.6 MB | 0 |
| `forest2000_phone_webgpu` | 390×844 | 3,713 | 19 | 53,371 | `16/34/70/1880` | 3.3 / 6.4 / 9.6 | 1.20 / 1.21 / 1.21 (13) | 22 / 30 / 38.1 MB | 0 |
| `forest2000_high_webgpu` | 1280×720 | 6,426 | 20 | 533,919 | `41/88/221/1650` | 3.8 / 8.1 / 243.1 | 11.55 (2) | 22 / 30 / 65.1 MB | 0 |
| `forest2000_ultra_webgpu` | 1280×720 | 6,066 | 20 | 533,919 | `41/88/221/1650` | 3.0 / 13.4 / 263.6 | 9.97 (2) | 22 / 30 / 55.9 MB | 0 |
| `forest2000_phone_webgl` | 390×844 | 1,755 | 19 | 53,371 | `16/34/70/1880` | 2.5 / 3.7 / 4.6 | n/a | 22 / 30 / 35.3 MB | 0 |
| `forest2000_high_webgl` | 1280×720 | 4,340 | 20 | 533,919 | `41/88/221/1650` | 3.0 / 8.6 / 226.9 | n/a | 22 / 30 / 61.8 MB | 1* |
| `forest2000_ultra_webgl` | 1280×720 | 4,405 | 20 | 533,919 | `41/88/221/1650` | 3.0 / 9.7 / 225.8 | n/a | 22 / 30 / 68.4 MB | 0 |

\* The single error in `forest2000_high_webgl` was emitted during the intentional lost-context test (`"THREE.THREE.WebGPURenderer: WebGL Device Lost:\n\nMessage: Unknown reason"`).

Notes on frame time & load time:
- Default orchard grows 30 tree kinds CPU-side (`13.5–24.0 s`, `123` geometries, `125` textures, `157–170 MB` heap on `high`/`ultra`).
- `?forest=2000` grows 5 kinds (`1.8–6.4 s`, `22` geometries, `30` textures, `56–68 MB` heap on `high`/`ultra`).
- All four `forest=2000` `high`/`ultra` runs hit a single `225.8–263.6 ms` max frame while steady `p50` stayed `3.0–3.8 ms`.

## Walk-Back LOD Transition (`forest2000_high_webgpu`, `z = 60 → 220`)

| Step | `z` | Draws | Tris | `near / mid / dist / pic` |
| --- | ---: | ---: | ---: | --- |
| 0 | 60 | 20 | 599,993 | `41 / 88 / 221 / 1650` |
| 1 | 76 | 20 | 599,863 | `24 / 104 / 318 / 1554` |
| 2 | 92 | 20 | 562,941 | `6 / 65 / 293 / 1636` |
| 3 | 108 | 16 | 338,845 | `0 / 24 / 238 / 1738` |
| 4 | 128 | 14 | 175,337 | `0 / 4 / 147 / 1849` |
| 5 | 152 | 12 | 86,285 | `0 / 0 / 54 / 1946` |
| 6 | 182 | 9 | 30,873 | `0 / 0 / 11 / 1989` |
| 7 | 220 | 8 | 9,481 | `0 / 0 / 0 / 2000` |

Visual notes (see proof sheet):
- Mesh-to-picture handoff (`z = 60 → 220`) blends smoothly through fog with consistent crown colour and silhouette; at `z = 220` all 2,000 trees render as picture impostors in `8` draws / `9,481` triangles.
- Minor demo polish items observed:
  1. Initial `?forest=2000` camera starts inside/right against a tree crown on both `phone` and `high`.
  2. The `330×330` ground plane edge is visible as a flat sky band along the bottom of the frame once the camera pulls back to `z = 220`.

## Lost Device in `?forest=2000` (`high`)

`tree-designer/main.ts` constructs a bare `new T.WebGPURenderer(...)` with no `onLost` / `GamePipeline` recovery handler, so neither backend recovers:

- **WebGPU (`device.destroy()`):** `dev.lost` fired (`eventFired: true`), `0` console errors, 2D canvas readback (`drawImage(canvas)`) returned `meanLuma: 0`, and the page screenshot stayed **frozen** on the last presented frame (`7 draws · 4,003 triangles · 0 / 0 / 0 / 2000` in the HUD pill) — silently dead.
- **WebGL 2 (`WEBGL_lose_context`):** `webglcontextlost` fired (`eventFired: true`), 1 console error (`WebGL Device Lost`), `lostLuma: 0`, and after `restoreContext()` + 1.2 s the canvas stayed permanently **black** (`restoredLuma: 0`, `0 draws · 0 triangles`).
