# Job 200 — Pluggable Artist Hair Cards & Close-Skin Burley SSS on Studio's Woman

Base branch: `origin/feat/studio-person` (`e6243b0d`).
**`examples/studio-person/{head,body,mesh,hair,main}.ts` and `study.png` are 100% untouched** (zero conflict with Studio Job 70).
All new code lives as standalone plug-ins under [`examples/studio-person-look/`](../../../examples/studio-person-look/):

- **`hairLook.ts`** — `createArtistHair('hazel' | 'ashley', phone, opts)`: loads verified `CC-BY` artist hair cards (`Elvaerwyn`, MakeHuman Community `hair02_ccby.zip`, aligned via `.mhclo` barycentric weights against CC0 `hm08`, welded radial normals, lossless stripped `iCCP` chunk), shaded with linear-calibrated dual-lobe Kajiya-Kay / Chiang hair reflection (R + TRT + backlit TT) modulated per strand. High uses 2-pass (`alphaTest` core + feathered `transparent` fringe); Phone uses 1-pass `alphaTest`.
- **`skinLook.ts`** — `createStudioSkinMaterial(atlas, opts)`: drop-in `MeshPhysicalNodeMaterial` replacing `complexion(atlas)`, reusing `src/experimental/subsurface/lut.ts` (pre-integrated Burley curvature LUT) + seamless `256×256` cellular dome & pore micro-relief tile + anatomical nose/cheek/lip sheen + backlit thin-slab ear/nose/rim SSS & vellus peach fuzz. Reacts physically to arbitrary scene lights with zero shader recompiles. (In `main.ts`, Studio's `neck` mesh also switches to a lit `MeshStandardMaterial` when SSS is active so neck matches face under dark/sunset/night rigs.)
- **Search & per-file license audit:** [../j200_assets_and_licenses.md](../j200_assets_and_licenses.md) (lists all verified `CC0`/`CC-BY` candidates **and** the 8 excluded `AGPL3`/unknown-author traps).

## Side-by-Side Comparisons (`720×720`, `85 mm`, `1.3 m`, `#f2eae0`)

- ![Front High](compare_front_high.jpg)
- ![Three-quarter High](compare_three_high.jpg)
- ![Profile High](compare_profile_high.jpg)
- ![Front Phone](compare_front_phone.jpg)
- ![Side & Sunset SSS](compare_lights_sss.jpg)
- ![Night SSS & Smile](compare_night_and_smile.jpg)
- ![Waist & WebGL 2 Parity](compare_waist_and_gl.jpg)

## Real-GPU Benchmark (`NVIDIA Quadro P1000`, Vulkan `580.196.07`, `FRESNEL_GPU=1 xvfb-run -a`)

60 measured frames after 10 warm-up frames at `720×720` (rotating rigid head transform per frame; Studio's own CPU `mesh.ts:pose()` `computeVertexNormals()` cost is timed once and reported separately as `cpuPoseMs`).

| Backend | Config | Tris | Draws | Median ms | p95 ms | FPS | `cpuPoseMs` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| WebGPU (`nvidia`) | `1× High Hazel` | 62,748 | 9 | **16.7** | 17.5 | **59.9** | 18.7 |
| WebGPU (`nvidia`) | `8× High Hazel` | 411,169 | 57 | **16.7** | 18.0 | **59.9** | 22.2 |
| WebGPU (`nvidia`) | `1× Phone Hazel` | 17,358 | 7 | **16.7** | 18.1 | **59.9** | 5.8 |
| WebGPU (`nvidia`) | `8× Phone Hazel` | 116,537 | 41 | **16.8** | 20.1 | **59.5** | 4.3 |
| WebGPU (`nvidia`) | `1× High Ashley` | 75,606 | 9 | **16.7** | 17.8 | **59.9** | 18.6 |
| WebGPU (`nvidia`) | `8× High Ashley` | 488,632 | 54 | **16.7** | 17.8 | **59.9** | 17.7 |
| WebGL 2 (Quadro P1000) | `1× High Hazel` | 62,748 | 9 | **16.8** | 18.0 | **59.5** | 10.6 |
| WebGL 2 (Quadro P1000) | `8× High Hazel` | 411,169 | 57 | **16.7** | 17.7 | **59.9** | 10.6 |
| WebGL 2 (Quadro P1000) | `1× Phone Hazel` | 17,358 | 7 | **16.8** | 17.4 | **59.5** | 2.6 |
| WebGL 2 (Quadro P1000) | `8× Phone Hazel` | 116,537 | 41 | **16.6** | 17.4 | **60.2** | 2.8 |
| WebGL 2 (Quadro P1000) | `1× High Ashley` | 75,606 | 9 | **16.6** | 17.9 | **60.2** | 10.2 |
| WebGL 2 (Quadro P1000) | `8× High Ashley` | 488,632 | 54 | **16.6** | 17.5 | **60.2** | 13.2 |

All configurations hit **V-sync locked 60 fps** with zero console/validation/TSL errors. Both cuts stay well inside budgets:
- High `<= 150,000` tris (`Hazel 62,748`, `Ashley 75,606`).
- Phone `<= 25,000` tris & `<= 12` draws (`Hazel 17,358 / 7`, `Ashley 21,644 / 7`).

## Honest Notes & Limits

- **Cut 2 description:** `elvs_ashley_may_hair` is a voluminous swept-back wavy low updo/bob (not a tight ballerina bun; `elvs_braid_bun` looked like a knit sock texture up close and sat near the 25k Phone cap).
- **Backlit forehead seam:** under extreme backlit `sunset`, three faint vertical streaks appear on the central forehead (Studio's face mesh/atlas texture stays untouched; softer `transSss` or Studio Job 70's clean unlit albedo will remove them).
- **No hair physics yet:** hair tracks Studio's rigid head pivot identically to `Surface.build(..., follow = 1)`.
- **Raw data:** `bench.json`. Reproduce with `FRESNEL_GPU=1 xvfb-run -a node scripts/studio-person-look.mjs`.
