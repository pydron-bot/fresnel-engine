# Release 115 picture review

See the [shadow and grass follow-up](r188-fixes.md) for the repairs and how to check them.

The candidate is `68220b373` with three 0.188.0. The control is the published revision `6360a9ea6` built locally with 0.186.1. Both use the same unchanged visual tests, approved pictures, Chromium, SwiftShader and DejaVu Sans. This is a correctness check. It says nothing about hardware speed. No replacement pictures have been approved.

**Result.** All 68 control pictures passed. The candidate passed 22. Of 46 flags, four show the shadow fault below and 42 look like changes to lighting. The same views failed on WebGPU and WebGL 2. Do not accept the four foliage pictures. Review the lighting separately, especially wet Northridge. It changed across a quarter of the frame on both backends, concentrated on the road.

The twelve High diagnostic frames for motion, surface normals and roughness passed. Neither the day nor night samples suggest a missing model. The [small model check](small-models.md) also tested the selected models before the renderer upgrade. The cloud fix resets history after prewarming, whereas the largest night change here is below the horizon. I found no separate missing asset or black sky in these captures. I have not isolated every merged branch independently.

## Hold the foliage shadows

In the tropical scene, look along the bottom right. A solid wedge covers ground where light reached between the palm leaves. The palm itself still has gaps. The columns below show the approved view, the candidate and the difference.

![Palm shadows on sand with the newly solid areas marked in red](r188-review/tropical-fault.png)

**Where it goes wrong.** In [hyperTrees.ts](../../src/webgpu/foliage/hyperTrees.ts#L1471) the tree material discards the gaps between leaves and fading levels of detail in the colour calculation at line 1487. The hero meshes cast shadows at line 1580. In three 0.188.0, `src/renderers/common/Renderer.js` lines 3867 to 3871, `_getShadowNodes` takes `material.colorNode` only for transparent, alpha-tested or alpha-hashed materials. The opaque tree material falls outside that set. The shadow pass therefore draws the whole card. Check the similar discards at lines 859 and 1292 when repairing this. An explicit `maskShadowNode` using the same cutout is a route to test.

**Control.** In one isolated WebGPU browser I intercepted the built three module in memory. I removed only the `usesAlpha &&` condition in the `hasColorNode` assignment, restoring the old colour-node path. All other code and assets stayed at the candidate revision. On the tropical view the changed area against the approved picture fell from 9.66% to 0.0054% and the worst block from 100% to 2.08%. This diagnostic image is separate from both test runs. No fix to the renderer is in this branch.

![Light passing through palm leaves with only the colour-node guard removed](r188-review/tropical-control.png)

The same diagnostic brought the mountain view from 2.55% changed area to 0.00%, and the worst block from 98.61% to 0.00%. Both fresh r186 views pass.

![Mountain ground and tree shadows after the same isolated check](r188-review/mountain-control.png)

## How to read the results

Each link opens a contact sheet. The columns show the original approved WebP, the actual r188 frame, and the existing test's difference map. Red means the local colour change exceeds the perceptual threshold. Yellow frames the worst 12 by 12 block. The sheet is for viewing only. Measurements use the original lossless captures before making the sheet.

- **114** and **115** give the percentage of changed pixels against the same approved picture on each build. **Block** is 115's worst block percentage. **Direct** compares the two fresh PNGs to each other with the same algorithm. A displayed 0.00 can include changes smaller than 0.005%.
- **Light** is the r188 environment and material response. Three changed the roughness prefilter from a packed texture to native cubemaps and changed how the indirect specular term weights multiple scattering in `nodes/functions/PhysicalLightingModel.js`. [The engine's bake](../../src/webgpu/game/environmentBake.ts) now captures six faces into a cube target. The surfaces in the table change in brightness while the object boundaries line up. This attribution is to the upgrade as a whole. The pictures alone cannot apportion a pixel between those two lighting calculations.
- **Fault** is a failed cutout in the shadow pass, with the isolated control above. Keep these out of the lighting approval.
- **Pass** means the original tolerances held. Approval remains with the release owner.

### Repeat on one machine

Use a clean build for each revision, with its own lockfile. Run `npm run build:site` then `npm run test:visual -- --backend=both --keep=frames --out=diffs`. Use separate output folders. For these runs the same suite was split by page with `--shard=1/17` through `--shard=17/17` for each backend. Pin the same DejaVu Sans font on both runs. Keep the PNGs for the direct comparison with [compare.mjs](../../scripts/visual/compare.mjs), including the scene-specific limits from [scenes.mjs](../../scripts/visual/scenes.mjs). The standard command returns a failure when a picture differs.

## Phone shader book

The default recorder used to miss Test Lake. It now covers seven towns. The two profiles differ in whether the adapter allows filtering 32-bit float textures. A fresh browser started each town with the book disabled for recording, then another run collected the pipelines again for `--check`. The check compares shader source, layout and pipeline state with the new file. Every observed pipeline was present in both profiles.

| Build | Towns | Pipelines | Shader sources | Raw bytes | Gzip bytes at level 9 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Published 114 | 6 | 299 | 371 | 3,677,696 | 657,110 |
| Incoming 115 | 6 | 300 | 356 | 2,672,725 | 407,902 |
| 115 rebuilt | 7 | 308 | 367 | 2,788,737 | 425,248 |

Adding Test Lake costs 17,346 compressed bytes compared with the incoming book. The result is 231,862 compressed bytes smaller than the published book. The counts below include pipelines shared by several towns.

| Town | Filtering available | Filtering unavailable |
| --- | ---: | ---: |
| City | 118/118 | 118/118 |
| Palmera | 111/111 | 111/111 |
| Low Key | 101/101 | 101/101 |
| Port Sterling | 109/109 | 109/109 |
| Northridge | 103/103 | 103/103 |
| Northpass | 112/112 | 112/112 |
| Test Lake | 99/99 | 99/99 |

Repeat with `npm run build:games`, then `npx vite-node scripts/curbside-shader-book.mjs --dir=dist-demo/curbside` to write the file and the same command with `--check` to verify it. Here the build used one `--part` per town and combined them with `--from` in the default order. The picture comparison uses the incoming build, separate from the shader recording. No phone timing was measured.

## Comparison table

68 of 68 paired views documented.

| View | 114 (%) | 115 (%) | Block (%) | Direct (%) | Finding |
| --- | ---: | ---: | ---: | ---: | --- |
| [render-lab-plaza · WebGPU](r188-review/lab-webgpu-1.jpg) | 0.00 | 0.70 | 96.53 | 0.66 | Light. Dark patch under the knot clears, plaza reflections shift |
| [render-lab-plaza · WebGL 2](r188-review/lab-webgl-1.jpg) | 0.00 | 0.71 | 95.14 | 0.66 | Light. Dark patch under the knot clears, plaza reflections shift |
| [foliage-mountain-hero · WebGPU](r188-review/foliage-webgpu-1.jpg) | 0.00 | 2.55 | 98.61 | 2.55 | Fault. Solid leaf shadows on the ground |
| [foliage-mountain-hero · WebGL 2](r188-review/foliage-webgl-1.jpg) | 0.00 | 2.56 | 98.61 | 2.56 | Fault. Solid leaf shadows on the ground |
| [foliage-tropical-hero · WebGPU](r188-review/foliage-webgpu-1.jpg) | 0.00 | 9.66 | 100.00 | 9.61 | Fault. Solid palm shadows on the sand |
| [foliage-tropical-hero · WebGL 2](r188-review/foliage-webgl-1.jpg) | 0.00 | 9.67 | 100.00 | 9.61 | Fault. Solid palm shadows on the sand |
| [curbside-city-day · WebGPU](r188-review/town-webgpu-1.jpg) | 0.01 | 2.56 | 82.64 | 2.32 | Light. Car trim and right-hand glass |
| [curbside-city-night · WebGPU](r188-review/town-webgpu-1.jpg) | 0.04 | 0.47 | 54.17 | 0.39 | Light. Rear window and lit shop fronts |
| [curbside-city-day · WebGL 2](r188-review/town-webgl-1.jpg) | 0.07 | 3.31 | 98.61 | 2.36 | Light. Car trim and right-hand glass |
| [curbside-city-night · WebGL 2](r188-review/town-webgl-1.jpg) | 0.04 | 0.52 | 61.81 | 0.43 | Light. Rear window and lit shop fronts |
| [curbside-lowkey-day · WebGPU](r188-review/town-webgpu-1.jpg) | 0.01 | 2.86 | 100.00 | 2.73 | Light. Rear trim and pale house on the right |
| [curbside-lowkey-night · WebGPU](r188-review/town-webgpu-1.jpg) | 0.01 | 0.46 | 63.19 | 0.40 | Light. Glass and road sheen behind the car |
| [curbside-lowkey-day · WebGL 2](r188-review/town-webgl-1.jpg) | 0.01 | 2.88 | 100.00 | 2.72 | Light. Rear trim and pale house on the right |
| [curbside-lowkey-night · WebGL 2](r188-review/town-webgl-1.jpg) | 0.02 | 0.49 | 67.36 | 0.42 | Light. Glass and road sheen behind the car |
| [curbside-northridge-day · WebGPU](r188-review/town-webgpu-2.jpg) | 0.00 | 7.67 | 100.00 | 7.53 | Light. Broad sunlit wall right of the arch |
| [curbside-northridge-night · WebGPU](r188-review/town-webgpu-2.jpg) | 0.00 | 0.67 | 60.42 | 0.60 | Light. Arch posts and rear window |
| [curbside-northridge-day · WebGL 2](r188-review/town-webgl-2.jpg) | 0.00 | 7.58 | 100.00 | 7.53 | Light. Broad sunlit wall right of the arch |
| [curbside-northridge-night · WebGL 2](r188-review/town-webgl-2.jpg) | 0.00 | 0.72 | 67.36 | 0.65 | Light. Arch posts and rear window |
| [curbside-testlake-day · WebGPU](r188-review/town-webgpu-2.jpg) | 0.01 | 1.70 | 84.72 | 1.54 | Light. Rear fascia and distant façades |
| [curbside-testlake-night · WebGPU](r188-review/town-webgpu-2.jpg) | 0.01 | 1.52 | 75.00 | 1.55 | Light. Rear glass and the houses on the right |
| [curbside-testlake-day · WebGL 2](r188-review/town-webgl-2.jpg) | 0.01 | 1.73 | 82.64 | 1.54 | Light. Rear fascia and distant façades |
| [curbside-testlake-night · WebGL 2](r188-review/town-webgl-2.jpg) | 0.01 | 1.87 | 78.47 | 1.78 | Light. Rear glass and the houses on the right |
| [curbside-sterling-day · WebGPU](r188-review/town-webgpu-3.jpg) | 0.07 | 6.90 | 100.00 | 6.36 | Light. Container stack, crane and warehouse |
| [curbside-sterling-night · WebGPU](r188-review/town-webgpu-3.jpg) | 0.07 | 2.35 | 75.00 | 2.22 | Light. Warehouse and sides of containers |
| [curbside-sterling-day · WebGL 2](r188-review/town-webgl-3.jpg) | 0.06 | 6.92 | 100.00 | 6.42 | Light. Container stack, crane and warehouse |
| [curbside-sterling-night · WebGL 2](r188-review/town-webgl-3.jpg) | 0.07 | 2.20 | 75.00 | 2.07 | Light. Warehouse and sides of containers |
| [curbside-northpass-day · WebGPU](r188-review/town-webgpu-3.jpg) | 0.05 | 0.40 | 22.92 | 0.37 | Light. Car and timber trim on the lodge |
| [curbside-northpass-night · WebGPU](r188-review/town-webgpu-3.jpg) | 0.03 | 1.37 | 69.44 | 1.15 | Light. Roof beams and wall between lit windows |
| [curbside-northpass-day · WebGL 2](r188-review/town-webgl-3.jpg) | 0.06 | 0.44 | 24.31 | 0.36 | Light. Car and timber trim on the lodge |
| [curbside-northpass-night · WebGL 2](r188-review/town-webgl-3.jpg) | 0.02 | 1.33 | 73.61 | 1.16 | Light. Roof beams and wall between lit windows |
| [curbside-palmera-day · WebGPU](r188-review/town-webgpu-4.jpg) | 0.01 | 4.26 | 100.00 | 4.20 | Light. Side of van and the apartment block |
| [curbside-palmera-night · WebGPU](r188-review/town-webgpu-4.jpg) | 0.02 | 0.62 | 58.33 | 0.64 | Light. Hotel windows and rear glass |
| [curbside-palmera-day · WebGL 2](r188-review/town-webgl-4.jpg) | 0.01 | 4.23 | 100.00 | 4.25 | Light. Side of van and the apartment block |
| [curbside-palmera-night · WebGL 2](r188-review/town-webgl-4.jpg) | 0.02 | 0.65 | 66.67 | 0.64 | Light. Hotel windows and rear glass |
| [curbside-city-high-drive · WebGPU](r188-review/high-webgpu-1.jpg) | 0.02 | 3.14 | 100.00 | 3.08 | Light. Drift plume over the road arrow, rear of the car and shop trim |
| [curbside-city-high-wet-night · WebGPU](r188-review/high-webgpu-1.jpg) | 0.00 | 4.32 | 100.00 | 4.22 | Light. Shop reflections on wet asphalt at the right |
| curbside-city-high-velocity · WebGPU | 0.40 | 0.40 | 51.39 | 0.00 | Pass |
| curbside-city-high-normals · WebGPU | 0.07 | 0.07 | 12.50 | 0.00 | Pass |
| curbside-city-high-roughness · WebGPU | 0.47 | 0.47 | 59.72 | 0.00 | Pass |
| [curbside-city-high-drive · WebGL 2](r188-review/high-webgl-1.jpg) | 0.08 | 3.39 | 100.00 | 3.26 | Light. Drift plume over the road arrow, rear of the car and shop trim |
| [curbside-city-high-wet-night · WebGL 2](r188-review/high-webgl-1.jpg) | 0.01 | 4.28 | 100.00 | 4.21 | Light. Shop reflections on wet asphalt at the right |
| curbside-city-high-velocity · WebGL 2 | 0.25 | 0.25 | 25.00 | 0.00 | Pass |
| curbside-city-high-normals · WebGL 2 | 0.07 | 0.07 | 12.50 | 0.00 | Pass |
| curbside-city-high-roughness · WebGL 2 | 0.46 | 0.46 | 59.72 | 0.00 | Pass |
| [curbside-northridge-high-drive · WebGPU](r188-review/high-webgpu-1.jpg) | 0.07 | 2.57 | 100.00 | 2.44 | Light. Smoke, wall and arch posts |
| [curbside-northridge-high-wet-night · WebGPU](r188-review/high-webgpu-1.jpg) | 0.02 | 25.41 | 100.00 | 25.09 | Light. Much brighter wet street, especially beneath the arch |
| curbside-northridge-high-velocity · WebGPU | 0.27 | 0.27 | 47.92 | 0.00 | Pass |
| curbside-northridge-high-normals · WebGPU | 0.05 | 0.05 | 11.11 | 0.00 | Pass |
| curbside-northridge-high-roughness · WebGPU | 0.00 | 0.00 | 0.69 | 0.00 | Pass |
| [curbside-northridge-high-drive · WebGL 2](r188-review/high-webgl-1.jpg) | 0.07 | 2.85 | 100.00 | 2.73 | Light. Smoke, wall and arch posts |
| [curbside-northridge-high-wet-night · WebGL 2](r188-review/high-webgl-1.jpg) | 0.02 | 25.40 | 100.00 | 25.20 | Light. Much brighter wet street, especially beneath the arch |
| curbside-northridge-high-velocity · WebGL 2 | 0.09 | 0.09 | 26.39 | 0.00 | Pass |
| curbside-northridge-high-normals · WebGL 2 | 0.05 | 0.05 | 11.11 | 0.00 | Pass |
| curbside-northridge-high-roughness · WebGL 2 | 0.00 | 0.00 | 0.69 | 0.00 | Pass |
| tether-match · WebGPU | 0.02 | 0.05 | 11.11 | 0.01 | Pass |
| tether-match · WebGL 2 | 0.02 | 0.06 | 13.19 | 0.01 | Pass |
| bay-marina · WebGPU | 0.00 | 0.00 | 0.00 | 0.00 | Pass |
| bay-moon · WebGPU | 0.00 | 0.00 | 0.00 | 0.00 | Pass |
| bay-marina · WebGL 2 | 0.00 | 0.00 | 0.00 | 0.00 | Pass |
| bay-moon · WebGL 2 | 0.00 | 0.00 | 0.00 | 0.00 | Pass |
| [studio-scene-viewport · WebGPU](r188-review/lab-webgpu-1.jpg) | 0.00 | 0.76 | 66.67 | 0.60 | Light. Upper windows catch more light, street and pier stay aligned |
| [studio-scene-viewport · WebGL 2](r188-review/lab-webgl-1.jpg) | 0.00 | 0.76 | 71.53 | 0.60 | Light. Upper windows catch more light, street and pier stay aligned |
| studio-world-viewport · WebGPU | 0.00 | 0.00 | 0.00 | 0.00 | Pass |
| studio-world-viewport · WebGL 2 | 0.00 | 0.00 | 0.00 | 0.00 | Pass |
| [studio-director-take-1.6s · WebGPU](r188-review/lab-webgpu-1.jpg) | 0.00 | 0.92 | 72.92 | 0.92 | Light. Windshield, bonnet and roof of the green car brighten |
| studio-director-take-4.4s · WebGPU | 0.00 | 0.05 | 19.44 | 0.05 | Pass |
| [studio-director-take-1.6s · WebGL 2](r188-review/lab-webgl-1.jpg) | 0.00 | 0.96 | 70.83 | 0.92 | Light. Windshield, bonnet and roof of the green car brighten |
| studio-director-take-4.4s · WebGL 2 | 0.00 | 0.04 | 20.14 | 0.05 | Pass |
