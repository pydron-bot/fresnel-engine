# Occlusion culling study (2026-12-15)

Does GPU (Hi-Z) occlusion culling pay for Curbside? Measured before building anything, on hive1's Quadro P1000
(WebGPU, headed Chromium under Xvfb, 1280×720, Curbside on the `phone` tier). Probe: `scripts/occlusion-probe.mjs`
(+ `scripts/occlusion-probe-page.js`).

## Method

- A hook on three's `backend.draw` records every draw of the camera pass (the post chain's scene pass), with its exact
  triangle count.
- The same frame's depth buffer is read back. Each drawn object, and each instance of an instanced batch, is tested
  with its CPU bounding box: **hidden** = every depth texel under its screen rectangle is nearer than the box's
  nearest corner. That's an oracle: the best any occlusion culler could do. A Hi-Z style test (max-depth mip with the
  rectangle ≤ 4 texels a side) is reported too and finds ~95% of the same.
- **GPU cost**: frames alternate between normal, *hidden removed* (hidden objects switched off and hidden instances
  compacted out of their batches) and *off-screen removed* (instances outside the view that are still drawn). The
  three are compared by GPU timestamps of the camera pass. That's a perfect culler with zero overhead, so it's an
  upper bound on the saving.
- Views: the bench scenarios' setups (`idle`, `chase`, `fpview` at the spawn and the map edge, `hoodview`,
  `chaseview`), plus two downtown street spots (the road nodes with the most downtown building height around them),
  on foot and in the chase camera. Northridge too, plus Render Lab's forest and Cloud Lab for contrast.
- Noise floor of the A/B timing: about ±0.05 ms (Cloud Lab has nothing to cull and still moves that much).

## Curbside City, phone tier

| View | Draws (all / camera) | Camera tris | Hidden tris | Camera ms | Hidden removed | Off-screen removed |
|---|---|---|---|---|---|---|
| idle (overhead) | 97 / 85 | 167k | 0 (0%) | 2.00 | 2.02 | **1.80** |
| chase (overhead) | 88 / 76 | 170k | 0.4k (0%) | 2.07 | 2.07 | **1.60** |
| fpview | 105 / 89 | 190k | 13k (7%) | 2.00 | 1.96 | 1.93 |
| fpview, map edge | 75 / 65 | 136k | 5k (3%) | 1.58 | 1.57 | 1.54 |
| hoodview | 92 / 81 | 175k | 12k (7%) | 1.78 | 1.76 | 1.75 |
| chaseview | 98 / 84 | 185k | 15k (8%) | 2.41 | 2.39 | 2.36 |
| downtown street 1, on foot | 102 / 90 | 170k | 19k (11%) | 2.25 | 2.21 | 2.21 |
| downtown street 2, on foot | 95 / 81 | 160k | 12k (7%) | 2.20 | 2.19 | 2.18 |
| downtown street 1, chase cam | 94 / 82 | 179k | 19k (11%) | 2.19 | 2.15 | 2.13 |

- Whole draws hidden: 0–8 per frame. Occlusion culling would not move the draw budget (≤105 of 165 used).
- Hidden instances are mostly small props (the 80- and 96-triangle batches, roofs, awnings, neon), and a few people
  and cars behind buildings.
- Whole frame (all passes): 2.7–3.6 ms. Shadows are ~1.2 ms of it.

**Northridge** (phone): 1–4% of camera triangles hidden; savings ≤ 0.03 ms, within noise.

## Contrast

| Scene | Camera tris | Hidden | Camera ms → hidden removed |
|---|---|---|---|
| Render Lab forest, from 3 clearings | 800–856k | 55–73% | 10.9–13.1 → 8.3–10.1 (**−2.6 to −3.3 ms, 20–26%**) |
| Render Lab meadow | 680k | 19% | 16.8 → 16.0 |
| Render Lab overview | 552k | 6% | 14.8 → 14.7 |
| Cloud Lab (ground, below, looking down) | 206k (2 draws) | 0% | no change |

## Verdict: no-go for Curbside, for now

- With a perfect, free culler, Curbside City at street level would save 0.00–0.04 ms of a ~2 ms camera pass, below
  the noise floor. A real two-phase Hi-Z culler costs more than that: a pyramid build on the phone tier (which
  doesn't build one today), a compute test, indirect draw arguments, and a second draw phase. It would also bring pop
  risk and work for shadows, probes and top-down views.
- It does pay in dense forest: about 3 ms of 12 in Render Lab. Worth revisiting for a forest-heavy game or tier,
  aimed at the tree batches only.
- **What does pay in Curbside is per-instance frustum culling** of a few city-wide instanced batches that are drawn
  whole wherever the camera is. In the overhead and chase views, removing the off-screen instances saves
  0.2–0.47 ms of 2.0 ms (10–23%) and 30–95k triangles. At street level the saving is 0.02–0.05 ms. The biggest
  offenders:
  - an unnamed 80-triangle batch, 302 instances, whose bounding sphere (814 m) covers the whole City;
  - the traffic car batches (`fe-glb-traffic-dec`, `frustumCulled = false`, ~800 triangles a car);
  - an unnamed 96-triangle batch (3114 capacity);
  - `groundRibbons` (5k triangles, all off-screen from overhead);
  - `curbside-city-roofs`.

  Chunking these into cells (as the forest's 32 m cells do) or compacting visible instances on the CPU is cheap, has
  no pop risk, and works on WebGL 2 too.

Caveat: a desktop GPU at 1280×720. A phone's absolute times differ, but the hidden share is a property of the scene
and holds on any GPU.
