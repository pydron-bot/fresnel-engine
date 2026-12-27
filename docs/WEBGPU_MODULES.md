# WebGPU / TSL modules (`fresnel-engine/webgpu`)

The engine's rendering is **WebGPU-native**: three r186 `WebGPURenderer` + TSL node materials, with three's built-in
WebGL 2 backend (`forceWebGL`) as automatic fallback. The modules under `src/webgpu/` are a 1:1 port of
[Render Lab](https://deeek.org/render-lab/) (v1.8.2), decoupled from its scene. The demo
`examples/render-lab/` reproduces Render Lab on top of them.

> The 4.x WebGL/GLSL render path (`src/render/**`, `SkyAtmosphere`, `VolumetricCloudLayer`, …) was removed in 6.0.0;
> games render through `GamePipeline` / `GameSky` (`src/webgpu/game/`), which are built on these modules.

## Importing

```ts
// Subpath (preferred): only the WebGPU pipeline.
import { createGpuRenderer, createWorldQuery, buildCrestWater, PRESETS } from 'fresnel-engine/webgpu';

// Or through the main entry, as the `gpu` namespace (the engine's own world modules use some of the same
// names, e.g. WindField, so the library is namespaced; GamePipeline and GameSky are also top-level exports).
import { gpu } from 'fresnel-engine';
const { renderer, isWebGPU } = await gpu.createGpuRenderer();
```

`package.json` exports `"./webgpu"` → `dist/webgpu/index.js`; `vite.lib.config.ts` builds it alongside the main entry
and the kits. Since 7.0 the Sign Off stylized modules (`stylized/*`) are imported from `fresnel-engine/stylized`
and the wet-road neon (`grade/neonReflect`) from `fresnel-engine/urban`; they are no longer in
`fresnel-engine/webgpu` or `gpu.*` ([MIGRATION_7_0.md](MIGRATION_7_0.md)).
Every module imports `three/webgpu` and `three/tsl` explicitly (no `three` → `three/webgpu` alias is needed or
allowed: the WebGL demos in the same build still use `WebGLRenderer`). three addons that import `'three'`
(`GLTFLoader`, `KTX2Loader`, `BufferGeometryUtils`, …) interoperate because `three` and `three/webgpu` share
`three.core.js`.

## Bootstrapping

```ts
import { createGpuRenderer, setGpuAssetBase, PRESETS, DEFAULTS } from 'fresnel-engine/webgpu';

const gpu = await createGpuRenderer({
  forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
  onFatal: (msg) => alert(msg), // or a message of your own
});
// gpu.renderer, gpu.isWebGPU, gpu.backendName ('WebGPU' | 'WebGL 2'), gpu.backendWhy,
// gpu.stageBindingLimit (cap point-light shadows on 16-unit GPUs), gpu.requiredLimits, gpu.fellBack
setGpuAssetBase('/assets/render-lab/'); // where textures/, textures-ktx2/, models/, basis/ live
const settings = { ...DEFAULTS, ...PRESETS.High };
```

`createGpuRenderer` negotiates up to 32 sampled textures / samplers per stage (clamped to the adapter), retries
on the WebGL 2 backend when WebGPU init fails, reports device / context loss, and installs the three r186 leak
workarounds (`installGpuLeakWorkarounds`, idempotent; opt out with `leakWorkarounds: false`).

## World coupling: `WorldQuery`

Render Lab's modules imported `heightAt`, `LAKE`, `WATER_Y`, `PLAZA_TOP`, `PLAZA_HALF`, `MUD` and the stream spline
from its `world.ts`. In the engine every module that needs them takes a `WorldQuery` (first argument of the
`build*` functions):

```ts nocheck: the type, and one made from your own scene
interface WorldQuery {
  heightAt(x: number, z: number): number;          // ground height, m
  waterY: number;                                  // lake level, m
  lake:  { x: number; z: number; r: number };      // basin centre / radius (z squashed by 0.8)
  plaza: { half: number; top: number };            // square plaza at the origin
  mud:   { x: number; z: number; half: number; y: number };
  stream: StreamSpline;                            // points, sample(t), infoAt(x, z)
}

const world = createWorldQuery({
  heightAt: myTerrain.heightAt, waterY: -0.8,
  lake: { x: 0, z: 78, r: 58 }, plaza: { half: 12, top: 0.25 },
  mud: { x: -20, z: 2, half: 6, y: 0.08 },
  stream: [[58, 7, 3.25, 1.05], /* [x, z, waterY, halfWidth] … */],
});
const water = buildCrestWater(world, scene, waterNormals, notInMirror, boat.wake);
```

Omitted fields default to a flat, empty world (no lake, plaza, mud or stream), so modules degrade to open terrain.
Other scene couplings became options: `buildProbe({ scene, hide, hideWhileCapturing, showWhileCapturing, sky, home })`,
`buildGiSystem(world, scene, sdf = createPlazaGlobalSdf(world))` (pluggable analytic Global SDF),
`buildCharacterSystem(world, scene, { obstacles, patrol })`, `buildComputeGpu(renderer, scene, isWebGPU, world,
{ bvh, spheres })` (generic `buildTriangleBvh` + `traceBvhCpu`). `buildCharacterSystem` and `buildComputeGpu` belong to
Render Lab (`examples/render-lab/exhibits/`), not to the package. Render-layer conventions (`NO_DEPTH = 1`,
`TRANSMISSIVE = 2`) and `holdShadows(scene)` live in `core/world.ts`.

Still Render Lab-specific by design (they *are* the showcase exhibits, positioned relative to `world.plaza`):
the plaza exhibits of `advancedMaterials`, `carShowcase`, `perfLab`, the pavilion (`PAVILION`), the campfire
position (`CAMPFIRE_POS`, mutable) and the 1400 m terrain extent (`TERRAIN_SIZE`).

## Quality tiers

`core/features.ts` is the source of truth for the GPU pipeline's settings: `GROUPS` (every control with label,
explanation, "seen in", cost and cost rationale), `DEFAULTS`, and `PRESETS` `Phone` / `Low` / `Medium` / `High` /
`Ultra`. `buildPost(world, renderer, scene, camera, settings, …)` and the systems read the flat settings object,
so UI, URL switches (`?preset=`), diagnostics and benchmarks never drift apart.

## Module map

| Render Lab | Engine module | Main exports |
| --- | --- | --- |
| `main.ts` (renderer setup) | `core/renderer.ts` | `createGpuRenderer`, `negotiateGpuLimits`, `isWebGpuBackend`, `stageBindingLimitOf` |
| `world.ts` (imports) | `core/world.ts` | `WorldQuery`, `createWorldQuery`, `createStreamSpline`, `holdShadows`, `NO_DEPTH`, `TRANSMISSIVE` |
| `features.ts` | `core/features.ts` | `GROUPS`, `DEFAULTS`, `PRESETS`, `Settings` |
| `shaderfx.ts` | `core/shaderfx.ts` | `fx`, `fxNoise`, `fxHash`, `registry` |
| `gpu-leaks.ts` | `core/gpuLeaks.ts` | `installGpuLeakWorkarounds` |
| `timing.ts` | `core/timing.ts` | `GpuTimer` |
| `bluenoise.ts` | `core/bluenoise.ts` | `blueNoiseNode`, `advanceBlueNoise` |
| `tex.ts` | `core/tex.ts` | `makeWaterNormals`, `makeDetail`, `makeGlow`, `makeRing`, `tileFbm`, `hash2` |
| — | `core/assets.ts`, `core/appInfo.ts` | `setGpuAssetBase`, `gpuAssetUrl`, `setAppInfo` |
| `post.ts` | `post/post.ts` | `buildPost`, `CHAIN_KEYS` |
| `history.ts` | `post/history.ts` | `TemporalHistory`, `upsampleByDepth` |
| `bloom.ts` | `post/bloom.ts` | `EnergyBloomNode` |
| `hiz.ts` | `post/hiz.ts` | `HizPyramid` |
| `ssr.ts` | `post/ssr.ts` | `RefinedSSRNode`, `dfgApprox` |
| `camera-i.ts` | `post/cameraOptics.ts` | `CinematicDofNode`, `LocalTonemapNode`, `Fsr1Node`, `TaauNode` |
| `volumetric.ts` | `post/volumetric.ts` | `VolShadow`, `VolumetricLightNode` |
| `topdown.ts` | `post/topdown.ts` | `buildWorldOcclusion` |
| `probe.ts` | `post/probe.ts` | `buildProbe` |
| `atmosphere.ts` | `sky/atmosphere.ts` | `buildAtmosphere` |
| `clouds.ts` | `sky/clouds.ts` | `buildCloudSystem`, `VolumetricCloudsNode`, `CLOUD_PRESETS` |
| `froxels.ts` | `sky/froxels.ts` | `FroxelFogNode`, `buildCampfire`, `buildTerrainShadowMap` |
| `skylight.ts` | `sky/skylight.ts` | `skyLit` |
| `water.ts` | `water/water.ts` | `buildCrestWater`, `evalWaterHeight` |
| `water-mesh.ts` | `water/waterMesh.ts` | `WaterMesh` |
| `boat.ts` | `examples/render-lab/exhibits/boat.ts` (moved out of `src/` in the 7.0 split) | `buildBoat` |
| `stream.ts` | `water/stream.ts` | `buildStream` |
| `ripples.ts` | `water/ripples.ts` | `rainRippleSlope` |
| `mud.ts` | `water/mud.ts` | `buildMud` |
| `fluid3d.ts` | `water/fluid3d.ts` | `buildFluid3D`, `sampleFluid3D` |
| `terrain-lod.ts` | `terrain/terrainLod.ts` | `buildTerrainMaps`, `buildQuadtreeTerrain`, `evalTerrainBiome` |
| `terrain-vt.ts` | `terrain/terrainVt.ts` | `buildTerrainVT` |
| `surface.ts` | `terrain/surface.ts` | `attachTerrainSurface`, `attachPlazaDetails`, `attachRockSurface`, `applySpecularAa` |
| `pbr-textures.ts` | `terrain/pbrTextures.ts` | `buildPbrLibraryAsync`, `buildPbrLibrary` |
| `trees.ts` | `foliage/trees.ts` | `buildForest` |
| `grass.ts` | `foliage/grass.ts` | `buildGrass` |
| `impostor.ts` | `foliage/impostor.ts` | `buildOctImpostor`, `hemiOctEncode`, `hemiOctDecode` |
| `wind.ts` | `foliage/wind.ts` | `buildWind` |
| `clusters.ts` | `foliage/clusters.ts` | `buildHeroClusters` |
| `gi.ts` | `lighting/gi.ts` | `buildGiSystem`, `createPlazaGlobalSdf`, `ScreenSpaceGiNode` |
| `lights-e.ts` | `lighting/advancedLights.ts` | `buildExtraLights`, `RestirDiNode` |
| `vsm-pages.ts` | `lighting/virtualShadowMaps.ts` | `buildVirtualShadowMap` |
| `interior.ts` | `examples/render-lab/exhibits/interior.ts` (moved out of `src/` in the 7.0 split) | `buildPavilionInterior`, `PAVILION` |
| `materials-g.ts` | `examples/render-lab/exhibits/advancedMaterials.ts` (moved out of `src/` in the 7.0 split) | `buildBatchG` |
| `car-showcase.ts` | `examples/render-lab/exhibits/carShowcase.ts` (moved out of `src/` in the 7.0 split) | `buildCarShowcase` |
| `cloth.ts` | `examples/render-lab/exhibits/cloth.ts` (moved out of `src/` in the 7.0 split) | `buildClothSystem` |
| `character-ik.ts` | `examples/render-lab/exhibits/characterIk.ts` (moved out of `src/` in the 7.0 split) | `buildCharacterSystem`, `plazaObstacles` |
| `compute-gpu.ts` | `examples/render-lab/exhibits/computeGpu.ts` (moved out of `src/` in the 7.0 split) | `buildComputeGpu` |
| `bvh-rt.ts` | `compute/bvhRt.ts` | `buildTriangleBvh`, `traceBvhCpu`, `buildPlazaTriangleBvh` |
| `perf-h.ts` | `examples/render-lab/exhibits/perfLab.ts` (moved out of `src/` in the 7.0 split; `SoftwareVrsNode` in `post/vrs.ts`) | `buildBatchH`, `SoftwareVrsNode` |
| `diagnostics.ts` | `tools/diagnostics.ts` | `Diagnostics` |
| `benchmark.ts` | `examples/render-lab/exhibits/benchmark.ts` (moved out of `src/` in the 7.0 split) | `BenchmarkRunner`, `BENCH_TARGETS` |
| `fxpanel.ts` | `tools/fxPanel.ts` | `buildFxPanel` |
| — (engine) | `game/gamePipeline.ts`, `game/gameSky.ts` | `GamePipeline` (+ `addPostEffect` / `removePostEffect` / `setView`), `PostEffectStack`, `GameSky` |
| Sign Off `setFlash.ts` | `stylized/flashLights.ts` | `DynamicFlashLights` (shaderfx `flash-lights`; GLSL path for classic materials) |
| Sign Off shaders | `stylized/stylizedShaders.ts` | `applyBandedRimShader`, `BandedLambertLightingModel`, `addStylizedOutline`, `addPlanarReflection` |
| Sign Off post | `stylized/broadcastPost.ts` | `BroadcastPost`, `BroadcastNode` (Dual-Kawase bloom + VHS/CRT/impact composite) |
| `world.ts`, `world-polish.ts`, `ui.ts`, `tour.ts`, `touch-controls.ts`, `audio.ts`, rest of `main.ts` | `examples/render-lab/` | demo scene & app glue |

Engine modules added on top of the Render Lab port:

| Module | Main exports | Notes |
| --- | --- | --- |
| `water/ocean.ts` | `CrestOcean`, `DEFAULT_OCEAN_CASCADES` | Open sea for games: the former WebGL `CrestWaveField` (same CPU `sample()` for boats / sharks / physics) with a TSL surface (one draw, no samplers). The lake water above stays `buildCrestWater`. |
| `sky/cloudSheet.ts` | `CloudSheet`, `cloudSheetTexture` | Clouds for a phone: one dome, three texture reads, coloured by the sky's own light; `coverage` runs from broken cloud to a dark deck. Use it where `GameSky` runs with `clouds: false`. |
| `water/stormSea.ts` | `StormSea`, `SeaWave`, `SeaSample`, `SeaLighting`, `SeaSpot`, `SeaLamp`, `ringGrid` | Open sea for boat games with a `state` from calm to storm, a coast (depth, shelter, surf), searchlights and lamps on the water. One draw. CPU `sample()` / `heightAt()` match the surface. [Guide](GUIDE.md#an-open-sea-and-a-boat). |
| `water/foamField.ts` | `FoamField`, `WakeInput` | Wakes and churned water round a focus point, drawn by `StormSea`. |
| `water/waterWakes.ts` | `WaterWakes`, `WakeBody`, `WakeSpray` | What cars, hulls, swimmers and buoys do to water: tyre spray, bow wave, V wake along the path driven, lapping foam, splashes. Lays foam in a `FoamField`; you draw the spray. |
| `foliage/hyperBiomes.ts` | `buildBiomeSystem`, `buildBiomeTextureLibrary`, `BiomeLayout`, `BiomeSystem` | Pines, snags, palms, undergrowth and boulders with four levels of detail and impostors. See below. |
| `foliage/hyperTrees.ts`, `foliage/hyperUndergrowth.ts` | `buildHyperForest`, `buildHyperUndergrowth` | Broadleaf woods and forest floor of the same family. |
| `foliage/foliageField.ts` | `FoliageField`, `FOLIAGE_BUDGETS` | A place's plants by the tens of thousands: 32 m cells, two materials and one draw a kind and level, pictures past the last mesh, ground cover grown near the camera, a triangle budget. `buildHyperForest` stays for a handful of hero trees. |
| `foliage/foliageKinds.ts` | `FOLIAGE_KINDS`, `layFoliageGeometry` | 35 kinds, each at three levels: broadleaves, conifers, palms, shrubs, hedges, flowers, ferns, grass, boulders, logs. |
| `foliage/foliageTiles.ts` | `FOLIAGE_TILES`, `bakeFoliageTiles`, `buildFoliageTileTextures` | Their bark, rock and leaves, painted at load into one array texture. |

### Biomes (hyper foliage)

`buildBiomeSystem` draws whole woods from a list of places. The game decides where things grow; the system picks a
level of detail per tree from its size on screen, fades between levels, and draws the far ones as impostors.

```ts with=scene
import { buildBiomeSystem, buildBiomeTextureLibrary, buildWind, type BiomeLayout, type BiomeOptions } from 'fresnel-engine/webgpu';

const layout: BiomeLayout = { trees: [], sagebrush: [], tropical: [], agave: [], boulders: [] };
const [x, z] = [12, -8];
layout.trees.push({ x, y: heightAt(x, z), z, rotY: 1.2, scaleXZ: 0.9, scaleY: 1, species: 'pine' }); // or snag, palm, fanPalm
layout.boulders.push({ x: x + 6, y: heightAt(x + 6, z), z, rotY: 0, scale: 1.5 });

const wind = buildWind();
const woods = buildBiomeSystem(layout, wind, buildBiomeTextureLibrary(256, 256), pipeline.renderer);
scene.add(woods.group);

// Each frame. The Vector4 is something that parts the grass: x, z, heading, speed.
wind.update(dt, time, 1, camera, new THREE.Vector4(1e6, 1e6, 0, 0));
declare const options: BiomeOptions; // the list below
woods.update(camera, options);
```

- `options` is a `BiomeOptions`: `season`, `sunDir`, `sunColor`, `windAnim`, `snow`, `wetness` and `sssStrength` are
  required. `gameBudget: true` and a `lodBias` below 1 keep a phone inside its triangles; `impostors: false` drops the
  far trees altogether.
- Texture size is the memory knob: `buildBiomeTextureLibrary(128, 128)` for a phone.
- A pine's needles always lie along a branch that is drawn, at every level of detail, and one wind moves the whole tree:
  trunk, then boughs, with their needles on them. `wind.setDirection(x, z)` says which way.
- `update` sorts every tree, so a game with a slow camera can call it a few times a second.
- Try every option live in the [foliage page](../examples/features/hyper-foliage/main.ts).

Game modules converted to node materials (they import `three/webgpu` + `three/tsl` and render through
`GamePipeline`, on WebGPU or the WebGL 2 backend):

| Module | What the shading became |
| --- | --- |
| `src/assets/characterBatch.ts` | `CharacterBatch`: one `MeshLambertNodeMaterial` draw per body; the vertex stage `textureLoad`s bone matrices, palette, look bits and the instance transform from the crowd data texture (row = `instanceIndex`), the fragment stage shades the 6 shirt patterns (`crowdPattern`), hit flash and sky/lamp rim. Shadows reuse `positionNode` (no custom depth material). `ContactShadows` / `HeldWeapons` are node materials too. `characterSharedUniforms` are TSL uniforms (`.value`). |
| `src/assets/carShading.ts` | `CarPartMaterial` + part-kind helpers for vertex-tagged vehicle geometry (paint/decals, per-part roughness/metalness/emission, wheel steering before instancing). |
| `src/assets/vehicleGlb.ts` | Archetype geometry part tags interleaved in ONE vertex buffer (WebGPU's 8-buffer limit); hero/civic cars use `CarPartMaterial`; the decal paint of the clone fallback is a `shaderfx` feature. |
| `src/ai/traffic.ts` | GLB archetype batches: `CarPartMaterial`, per-instance brake/siren/steer/headlight interleaved in one instanced buffer. |
| `src/world/cityShading.ts` | `shaderfx` features: wet asphalt (`addWetAsphalt`), facade ground AO, instance-tinted neon; `createPointSprites` (instanced size-attenuated sprites replacing `THREE.Points`, which are 1 px on WebGPU). |
| `src/world/{cityMap,city,propInstancer}.ts` | Node materials + the features above. |

Demo: `examples/curbside-city/` (every town, `?map=`, `?tier=`, `?backend=webgl`, `?view=tilt|overhead|chase`, `?hour=`, `?rain=`).
Unit tests compile these materials to WGSL and GLSL in Node (`tests/fixtures/nodeShaders.ts`).

Every system that owns GPU resources has an idempotent `dispose()`.

## Game post effects (`GamePipeline.addPostEffect`)

Games add their own TSL stages to the pipeline without forking `buildPost`:

```ts with=scene
import { screenUV, vec4 } from 'three/tsl';

pipeline.addPostEffect('broadcast', (input, ctx) => {
  const src = ctx.toTexture(input);            // sampleable (reuses SMAA/TRAA output, else an owned RTT copy)
  const c = ctx.toLinear(src.sample(screenUV).rgb);
  return vec4(ctx.toDisplay(c.mul(1.2)), 1);    // a little brighter; replaces the image
}, /* order */ 0);
pipeline.removePostEffect('broadcast');
```

`input` is the finished display-referred frame (after tone mapping, output transform, grade, AA and lens), and the
result goes straight to the canvas. Effects run by ascending `order` (ties by insertion); adding/removing one
rebuilds the chain on the next frame. `ctx` also gives `renderer`, `scene`, `camera`, `settings`, `isWebGPU`, the raw
linear `sceneColor`, and `own(disposable)` for resources freed with the chain. `toLinear`/`toDisplay` invert only the
output transfer (sRGB), so effects that grade in linear light should run with `toneMap: 'none'` (Sign Off does; it
also sets `hdrClamp` so the scene's HDR range up to 64 reaches its bloom). `setView(scene, camera)` switches what the
pipeline renders (Sign Off's TV room), and `BroadcastPost.renderToTarget` renders a scene through its own chain into a
`RenderTarget`.

## Engine game modules on TSL (migration wave A)

These main-entry modules now build three node materials (they need `WebGPURenderer`, i.e. `GamePipeline`; three's
WebGL 2 backend of it is the fallback) and compose through `core/shaderfx` features instead of `onBeforeCompile`:

| Module | TSL approach | Reused / extracted |
| --- | --- | --- |
| `world/terrain.ts` `TerrainSystem` | `'terrain-surface'` feature: biome vertex colours, hex-tiled grain, wet shore, rain wetness + puddles, snow cover, Kaplanyan roughness; `setWetness()`, `setSnowCover()`; option `swash` with `setShoreSwash()` | `sampleHexTiled` / `hexTileTaps` (extracted from `terrain/surface`), `applySpecularAa` |
| `world/foliage.ts` `FoliageSystem` | `'conifer-wind'` / `'grass-wind'` position features (world-space wind from per-instance roots), `'conifer-lit'` / `'grass-lit'` (AO, backlit transmission); `setLighting()` | grass B6 transmission from `foliage/grass` |
| `world/wind.ts` `WindField` | `uniforms` are TSL uniform nodes (still `{ value }`-shaped) | — |
| `world/water.ts` `WaterSurface` | `GERSTNER_WAVES` + generic `evalGerstner(math, …)` run with `NUMBER_WAVE_MATH` (CPU `waveHeightAt`) and `NODE_WAVE_MATH` (GPU displacement); `reflector` planar mirror, optional baked depth (`heightAt`) | `rainRippleSlope`, `holdShadows`, `NO_DEPTH` |
| `vfx/decals.ts`, `vfx/particles.ts` | `MeshBasicNodeMaterial`, per-instance attributes read with `attribute()`, camera billboards (`billboardCorner`) | — |
| `vfx/particles.ts` `PointSpriteCloud` | world-size point sprites (WebGPU draws `Points` 1 px wide) | — |
| `vfx/weather.ts` `WeatherSystem` | instanced rain streak quads (`WeatherOptions.rainStyle`: classic or fine), snow `PointSpriteCloud`, new `snowCover` | — |
| `webgpu/stylized/printedConstruction.ts` `PrintedConstruction` | `'print-cut'` feature on node-material copies (discard above the cut, cut band + back-face interior glow via `frontFacing`), additive wireframe twin, `PointSpriteCloud` sparks; shared `uniforms` (`cut`, `base`, `up`, `time`, `color`, `glow`) | `toNodeMaterial` |
| `vfx/shieldDome.ts` `ShieldDomes` | `createShieldMaterial`: additive two-sided `MeshBasicNodeMaterial`, world-space Fresnel + object-space lat/long lattice; `hitLevel()`, `uniformsOf()` | — |
| `vfx/swarmField.ts` `ComputeSwarmField` | one instanced additive `MeshBasicNodeMaterial` (`material.opacity`) | — |
| `webgpu/materials/toNodeMaterial.ts` | `toNodeMaterial(src)`: classic mesh material → node twin (class `copy` carries every property); node materials cloned with their features | `cloneFeatures` |
| `physics/vehicle.ts` `VehicleActor` | clearcoat/iridescent `MeshPhysicalNodeMaterial` + `'metamaterial-paint'`, `'retroreflect'` features; `setPaintMode()` | `metamaterialPaintColor`, `retroreflectEmissive` (extracted from `materials/carShowcase`) |
| `assets/gltfLibrary.ts` | `applySilhouetteRim` → `'silhouette-rim'` feature on node materials (`cloneFeatures` carries it onto clones); classic materials get an `emissiveNode` (kept by WebGPURenderer's conversion) | `silhouetteRimFeature` |
| `ui/viewmodel.ts` `FirstPersonViewModelRig` | Muzzle flash on `MeshBasicNodeMaterial`; the rig stays ordinary camera-parented scene geometry (scaled inside the player's collision radius, near plane ≤ 5 cm), so no separate viewmodel pass is needed: it gets the scene's shadows/IBL/lights and consistent depth for the post chain | — |
| `ui/debugDiagnostics.ts` `DebugDiagnostics` | Takes any `DiagnosticsPipeline`-shaped facade, i.e. `GamePipeline` (backend name + device limits) | — |

`materials/surfaceFx.ts` holds the TSL versions of the former GLSL surface helpers (hex tiling, specular AA, puddles, rim).

## Demo and checks

`examples/render-lab/index.html` (hub card "Render Lab (WebGPU-native)") supports `?backend=webgl`,
`?preset=Phone|Low|Medium|High|Ultra`, `?diag`, `?bench`, `?reset=1`, and exposes
`globalThis.__fresnel.stats()` → `{ backend, fps, draws, triangles, frames, preset }` for automation.
Assets live in `examples/public/assets/render-lab/` (see its `CREDITS.md`: Lee Perry-Smith head scan by
Infinite-Realities, CC BY 3.0, via three.js examples).

Headless Chromium can run the WebGPU backend on SwiftShader, but the canvas swap chain only presents with ANGLE on
Vulkan: launch with `--enable-unsafe-webgpu --use-angle=vulkan --use-vulkan=swiftshader --enable-unsafe-swiftshader
--use-webgpu-adapter=swiftshader --enable-features=Vulkan --ignore-gpu-blocklist` (with `--use-angle=swiftshader`
the device is destroyed after the first presented frame). Expect ~0.1 fps; give screenshots a long timeout.

Further reading: Render Lab's knowledge base (`docs/kb/*.md` in the Render Lab repository) — WebGPU/TSL traps
(sampler limits, WGSL `smoothstep`/`pow`, uniformity, nested passes on Safari, …) and per-domain playbooks.
