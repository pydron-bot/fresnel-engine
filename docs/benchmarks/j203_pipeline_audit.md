# Job 203 — Curbside Start Pipeline & `NodeBuilder` Audit (`rc.104` / `402d7284`)

Read-only capture of Curbside Phone WebGPU start (`curbside-city/index.html?play=1&view=chase&tier=phone&backend=webgpu`, `844×390`, `NVIDIA Quadro P1000`, `rc.104` / `402d7284` — `git diff 7e3eb40a..402d7284 -- examples/curbside-city src/webgpu src/world` is empty).

- **Instrumented hooks (in-flight only, zero repo edits):** `WebGPUPipelineUtils.createRenderPipeline`, `Nodes.getForRender` (both sync and async `NodeBuilder.build()` CPU ms + exact WGSL source), and `GPUDevice.prototype.createRenderPipeline(Async)`.
- **Totals:**
  - `GPUDevice.createRenderPipeline(Async)`: **201** (`193` async, `8` sync; includes `3` `mipmap-*` pipelines).
  - `WebGPUPipelineUtils.createRenderPipeline`: **186** (**172** Curbside + **14** engine/PMREM/foliage-RT/post; matches `bootNotes.pipelines = 176` minus `4` pre-warm/engine overlaps).
  - `Nodes.getForRender` `NodeBuilder.build()` calls: **206** (`0` async), producing **161** unique raw `(vHash, fHash)` WGSL pairs and **`45` redundant builds** that emitted **byte-for-byte identical WGSL**.
  - **Total `NodeBuilder.build()` CPU time (unthrottled):** **`3,703.7 ms`** (`~14.8–15.6 s` at `4×` CPU throttle).
  - **`prewarm` span (unthrottled):** **`6,152.9 ms`** (`prewarm: main-thread build = 5,588.0 ms`, `prewarm: compile wait = 9.5 ms` thanks to `ShaderBook` pre-compiling 135 pipelines!).
  - **Key realization:** `ShaderBook` already solved GPU compilation (`9.5 ms`). The entire half-minute start wall at `4×` CPU is **JavaScript `NodeBuilder` CPU (`3,605 ms` unthrottled in prewarm ≈ `63%`) plus `recordFrame` / binding / cache-key / `batches=6` overhead (`~2,108 ms` unthrottled ≈ `37%`)**.

## 1. All 186 Start Pipelines Grouped by Differentiator

| Group | Pipes | Builds | Build ms (1×) | Share | Uniq VF | Main Differentiators | Est. Savings (1×) |
|---|---:|---:|---:|---:|---:|---|---:|
| **G01. Plain `MeshStandardNodeMaterial` (`worldLight` only)** | 24 | 31 | 775.3 | 20.9% | 20 | `envMap` split (`m.envMap` vs `scene.environment`), `hasIdx`, `vc`, `inst`, `ic`, `side`, `metalness`/`emissive` `0 vs >0`, unused `uv` | **~600 ms** (`24 → ~4–6`) |
| **G11. Specialized `MeshStandardNodeMaterial` (maps/nodes)** | 16 | 18 | 579.0 | 15.6% | 16 | Custom `colorNode`/`normalNode`/`roughnessNode`/`positionNode` (`road-signs`, `RUSTWATER DOCKS`, `curbside-boats`, `police-helicopter`, `curbside-own-pieces`, `event-flood`, `neon-instance-colored`, etc.) | ~90 ms (dedupe `f71a84` 3×, `envMap`) |
| **G02. Plain `MeshStandardMaterial` (no `worldLight`/maps)** | 11 | 13 | 334.2 | 9.0% | 7 | `hasIdx`, `uv`, `metalness`/`emissive` `0 vs >0`, `inst`, `ic`, `vc`, `side` (`dogs-standing`, `scene-cones`, `seagulls`, `fresnel-debris`, `ambient-pigeons`, etc.) | **~220 ms** (`11 → ~2–4`) |
| **G04. City facades (`glass`/`bldg`/`brick` PBR-AO)** | 3 | 3 | 247.6 | 6.7% | 3 | Three 80 KB shaders (`fragJaccard 0.962–0.968`) differing only by `street-masonry` vs `street-glazing` vs plaster | **~160 ms** (`3 → 1`) |
| **G05. Island paving & ground decks** | 4 | 4 | 218.5 | 5.9% | 4 | `curbside-paving-{streets,decks,walks}` (`67–89 KB` frag, `Jaccard 0.53–0.65`) + `curbside-island-ground` (`93 KB`) | ~60–100 ms (mode uniform?) |
| **G10. Causeways, ramps & kerbs** | 4 | 4 | 211.1 | 5.7% | 4 | `curbside-causeway` (static vs instanced), `curbside-ramps`, `fe-kerb` | ~40 ms (`causeway` shape) |
| **G06. Vehicle body/traffic/debris decoders** | 6 | 6 | 208.1 | 5.6% | 4 | `fe-glb-traffic-dec` & `LOD1` (`hasIdx` only!), `fe-civic-batch-dec` & `LOD1` (`hasIdx` only!), `fe-single-car-dec`, `fe-car-debris` | **~65 ms** (`hasIdx` twins!) |
| **G20b. Transparent/UI `MeshBasicNodeMaterial` (Front/Double)** | 27 | 29 | 138.0 | 3.7% | 26 | Custom TSL HUD/FX/world overlays (`rain`, `snow`, `steam`, `motes`, `glows`, `halos`, `chevrons`, `decals`, `spout`, `particles`, etc.) | ~30 ms (`particles` 2×) |
| **G07. Neon tubes, awnings, trim & roofs** | 4 | 4 | 125.0 | 3.4% | 4 | Share `[aNeon, aTint, normal, position, uv]` + `envMap` (`awnings` vs `trim` `fragJaccard=0.934`) | ~45–65 ms |
| **G08. Weapons & pickups (bumped gunmetal)** | 2 | 3 | 106.9 | 2.9% | 2 | `pistol` built twice (`#41` vs `#73`, `fragJaccard=0.940`) + `ammo_box` (`pickups`, identical VF to `#73`) | **~55 ms** (`2 → 1`) |
| **G13. Vehicle `MeshPhysicalNodeMaterial` (paint/retro)** | 4 | 4 | 103.3 | 2.8% | 4 | `paint` / `retroreflective` / 2 unnamed (`#123` vs `#125` `fragJaccard=0.950`, `#120` vs `#123` `0.864`) | ~40 ms |
| **G12. Player skinned `MeshStandardMaterial`** | 4 | 4 | 89.7 | 2.4% | 4 | `player_{hair,lens,skin,shirt}` (`bumpMap`/`map`/`roughnessMap`, `vc`) — `lens` vs `skin` differs only by `vc` (`3` frag lines!) | ~25 ms |
| **G03. `ShadowMap` `NodeMaterial` passes** | 20 | 28 | 81.4 | 2.2% | 12 | Skipped by `twinShape.ts` (`isShadowPassMaterial===true`); 13+ duplicate builds across `static`/`inst`/`skin`/`custom` | **~45–55 ms** (`20 → ~4–6`) |
| **G17. Skinned characters, weapons & foliage (Lambert)** | 5 | 5 | 76.9 | 2.1% | 4 | `characters-ped_slim-far` vs `characters-vex` (identical VF! only unused `uv`), `held-weapons`, `foliage` + `pictures` | **~22 ms** (`uv` dedupe) |
| **G14. Engine: Post-process / FXAA / lens-flare RT** | 7 | 7 | 74.2 | 2.0% | 7 | Full-screen MRT/FXAA/lens-flare passes | 0 ms (required) |
| **G20a. Transparent `MeshBasicNodeMaterial` (BackSide half)** | 6 | 6 | 66.4 | 1.8% | 6 | BackSide pass of DoubleSide transparent materials (`storm-sea`, `delivery-beacon`, `rain`, `motes`, `chevrons`, `spout`) — differs only by `normalView` sign | ~30 ms (`isFront` vs `-1.0`) |
| **G15. Engine: PMREM / `cubeUv`** | 4 | 4 | 62.1 | 1.7% | 3 | `PMREM_ggx` built twice (`7.1 ms` dup) | ~7 ms |
| **G09. City zones (park / paved)** | 2 | 2 | 58.8 | 1.6% | 2 | Identical attrs `[aZone, aZoneFount, aZoneKind, normal, position]`, `fragJaccard=0.830` | ~25 ms |
| **G18. Sky & celestial `MeshBasicNodeMaterial`** | 8 | 8 | 54.5 | 1.5% | 8 | `Star field`, `Comets`, `Meteors`, `Contrails`, `heads`, `aircraft`, `Lightning`, `curbside-island-sky` | 0 ms (distinct) |
| **G21. Plain `MeshBasicMaterial` (unlit props/shadows/FX)** | 13 | 11 | 33.4 | 0.9% | 11 | `side=1/0`, `bl=1/2`, `map`, `nofog`, `inst`, `vc` | ~10 ms |
| **G19. VFX particles & `sfxlab` flipbooks** | 5 | 5 | 23.6 | 0.6% | 5 | `sfxlab` `{explosion, burning, sparks, muzzle}` differ by **2–4 frag lines** (`fragJaccard=0.938–0.968`!) | ~9 ms (`4 → 1`) |
| **G11b. Mapped `MeshStandardMaterial`** | 1 | 1 | 18.0 | 0.5% | 1 | `bumpMap, map, roughnessMap` instanced | 0 ms |
| **G16. Engine: Startup checks & foliage RT** | 3 | 3 | 12.5 | 0.3% | 3 | `texture check`, `foliage-picture`, `foliage-picture-facts` | 0 ms |
| **G22. Lines & Points (spray/debug)** | 3 | 3 | 5.2 | 0.1% | 2 | `LineBasicMaterial` (`dw0` vs `dw1`), `city-fountain-spray` | ~1.4 ms |
| **TOTAL** | **186** | **206** | **3,703.7** | **100.0%** | **161** | — | **~1,400–1,600 ms (1×) ≈ 5.6–6.4 s (4×)** |

## 2. All 45 Redundant `NodeBuilder` Cache Misses (Byte-for-Byte Identical WGSL = `686.5 ms` / `18.5%`!)

| Identical `(vHash, fHash)` | Builds | Wasted ms (1×) | Material / Objects | Exact Cache-Key Blocker |
|---|---:|---:|---|---|
| `c2612c/10752d` | 5× | **90.3** | `MeshStandardNodeMaterial` (non-instanced, `worldLight`) | Non-instanced (`!eligible()`), `metalness 0 vs >0`, `emissive 0 vs >0`, `hasIdx` |
| `f71a84/36af80` | 3× | **65.8** | `MeshStandardNodeMaterial` (non-instanced, `colorNode+worldLight`) | Non-instanced (`!eligible()`), `emissive 0 vs >0` |
| `2c100b/9e564d` | 3× | **60.0** | `MeshStandardMaterial` (`scene-cones`, `dogs-standing`, `<Mesh>`) | `hasIdx`, unused `uv`, `metalness 0 vs 0.05` |
| `009d1e/496d7c` | 2× | **57.1** | `MeshStandardNodeMaterial` (`inst+ic`, `worldLight`) | `emissive` `ffe4b5` vs `ff1e1e` (or `customKey`) |
| `457be4/dd4635` | 3× | **55.8** | `MeshStandardMaterial` (`seagulls` + 2 `<Mesh>`) | `hasIdx`, unused `uv`, `metalness 0 vs 0.6`, `emissive 0 vs >0` |
| `26e3f3/2e8b51` | 3× | **52.2** | `curbside-fracture-{TornSkin,SafetyGlass,Spall}` | `emissive` / `customKey` (actually identical WGSL) |
| `64b36b/d8300f` | 2× | **45.8** | `batch (view culled LOD1)` vs `<Mesh>` | **`hasIdx` (`true` vs `false`) ONLY!** |
| `69bfb2/24c700` | 2× | **40.7** | `fe-glb-traffic-dec` vs `batch (view culled LOD1)` | **`hasIdx` (`false` vs `true`) ONLY!** |
| `847e62/4609fa` | 3× | **34.1** | `MeshStandardMaterial` (non-instanced) | Non-instanced, `hasIdx`, `metalness`, `emissive` |
| `6ab506/c7f3a8` | 2× | **24.1** | `fe-civic-batch-dec` vs `batch (view culled LOD1)` | **`hasIdx` (`true` vs `false`) ONLY!** |
| `dae35f/61f05b` | 2× | **22.0** | `characters-ped_slim-far` vs `characters-vex` | Unused `uv` attribute ONLY! |
| `946a26/a0ff95` | 2× | **20.5** | `searchlight bases` vs `searchlight lamps` | `metalness 0.2 vs 0`, `emissive 0 vs dfe8ff` |
| `b503ec/ed134b` | 2× | **19.3** | `pistol` (`weapons`) vs `ammo_box` (`pickups`) | Non-instanced, `metalness 0.42 vs 0`, `castShadow` |
| `f7b7ff/6767a1` | 2× | **18.7** | `rubble` vs `<Mesh>` | Unused `uv`, `metalness 0.62 vs 0` |
| `3cc9c3/c3646e` | 2× | **17.9** | `flourish:casings` vs `<Mesh>` | `hasIdx` (`false` vs `true`) |
| `ShadowMaterial` (7 clusters) | 19× | **41.1** | `ShadowMap` pass (`9bf0a`, `9165f`, `3acc5`, `dcf3f`, `a772b`, `4f36e`, `3edbf`) | `twinShape.ts:106` skips `isShadowPassMaterial === true` |
| `particles` / `PMREM` / `rain` / `LineBasic` | 10× | **19.5** | `soft smoke`/`additive glow`, `PMREM_ggx`, `rain` `s=1/0`, `LineBasic` `dw0/dw1` | Blending/side/depthWrite in `nodeBuilderCache` key (WGSL identical!) |
| **TOTAL** | — | **686.5** | — | **`18.5%` of all `NodeBuilder` CPU (`~2.75 s` at `4×` CPU)** |

## 3. Non-`NodeBuilder` Time Inside `prewarm` (`~2,108 ms` unthrottled)

During `prewarm` (`t=7,791..13,504 ms`, span `5,713 ms`), `NodeBuilder.build()` accounts for `3,605 ms` (`63%`). The remaining **`~2,108 ms` (`37%`)** includes large gaps between consecutive `nodeBuilds` (`397 ms` `fresnel-instanced-decal → event-flood`, `293 ms` `awnings → building-trim`, `207 ms` `fe-glb-traffic-dec → LOD1`, `79 ms` `RenderPipeline → Star field`) caused by `batches=6` re-scanning the scene, `forcePrewarmState()`, `getCacheKey()`/`twinKey()`, `bindings` creation, and `setTimeout(0)` yields. Profiling and tightening that loop sits alongside material consolidation.

## 4. Planned Order of Commits (Lowest Risk / Highest Savings First)

1. **`src/webgpu/core/{instanceTwins,twinShape}.ts`:**
   - Drop `hasIdx` (`"index,"`) from `twinKey` (WebGPU WGSL/pipeline does not depend on `geometry.index`).
   - Share builds for **non-instanced** meshes (`c2612c`, `f71a84`, `847e62`, `b503ec`) when `materialShape` matches.
   - Ignore `metalness`/`emissive` `0 vs >0` in `STOCK` shape keys (only where verified identical in `twins=check` / WGSL) and share `ShadowMaterial` (`isShadowPassMaterial`) builds across identical shadow layouts.
2. **`src/world/skylight.ts`:** stop setting `m.envMap = env` when `scene.environment === env` (keep `m.envMapIntensity = 0.16` uniform), collapsing G01's `envMap` split (`35` YES vs `30` NO).
3. **Plain PBR consolidation (G01 + G02):** unify unused `uv`, `vc`, `ic`, and `DoubleSide` differences across plain `MeshStandardNodeMaterial`/`MeshStandardMaterial` props.
4. **Facade unification (G04):** merge `fe-city-{glass,bldg,brick}-pbr-ao` (`3 → 1`, three 80 KB shaders with `fragJaccard 0.962–0.968`).
5. **High-similarity shader groups (G08 `pistol`/`pickups`, G09 `zones`, G07 `neon/awnings/trim`, G13 `physical`, G19 `sfxlab`, G20a `DoubleSide` transparency)** + `prewarm` loop & `ShaderBook` JS build-skip investigation.
