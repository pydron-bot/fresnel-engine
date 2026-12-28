# Rendering modules · integration notes

[Current guide](../WEBGPU_MODULES.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 2.9 The TSL library (`fresnel-engine/webgpu`)

`src/webgpu/**` is a port of Render Lab (v1.8.2). Its scene coupling is replaced by `WorldQuery`
(`createWorldQuery({ heightAt, waterY, lake, plaza, mud, stream })`, where omitted fields mean a flat, empty world)
and by options. `docs/WEBGPU_MODULES.md` has the module map. The groups:

- **Core:** `createGpuRenderer`, `WorldQuery`, `features` (`GROUPS`, `DEFAULTS`, `PRESETS`), `shaderfx`, `GpuTimer`,
  blue noise, texture generators, `setGpuAssetBase`.
- **Post:** `buildPost` and its nodes: `EnergyBloomNode`, `RefinedSSRNode`, `HizPyramid`, `CinematicDofNode`,
  `LocalTonemapNode`, `Fsr1Node`, `TaauNode`, `TemporalHistory`, `VolumetricLightNode`, `buildProbe`.
- **Sky:** `buildAtmosphere`, `buildCloudSystem`, `FroxelFogNode`, `skyLit`.
- **Water:** `buildCrestWater` (the lake, with wake sim and underwater view), `CrestOcean` (open sea, one draw, CPU
  `sample()` for physics), `WaterMesh`, `buildStream`, `buildMud`, `buildFluid3D`.
- **Terrain:** `buildQuadtreeTerrain` (CDLOD), `buildTerrainVT`, `attachTerrainSurface`, `buildPbrLibraryAsync`.
- **Foliage:** `FoliageField` (a place's plants, see below), `buildHyperForest`, `buildForest`, `buildGrass`,
  `buildOctImpostor`, `buildWind`, `buildHeroClusters`.
- **Lighting:** `buildGiSystem`, `buildExtraLights` / `RestirDiNode`, `buildVirtualShadowMap`.
- **Materials:** `toNodeMaterial`. Render Lab's advanced materials, car paint, cloth and walking figures are not in the
  package: copy them from `examples/render-lab/exhibits/`.
- **Compute:** `buildTriangleBvh` / `traceBvhCpu`, `SoftwareVrsNode`. The compute exhibits are in the same folder.
- **Stylized:** see below.
- **Tools:** `Diagnostics`, benchmark types and baselines (`BENCH_TARGETS`, `formatBenchReport`), `buildFxPanel`.
- **Game:** `GamePipeline`, `PostEffectStack`, `GameSky`.

`examples/render-lab/` assembles all of them into Render Lab. It drives `buildPost` directly instead of going through
`GamePipeline`, and it is the reference for wiring the heavier systems (GI, VSM, festoon lights) through `deps`.

Some of these techniques are expensive, and the catalogue in `features.ts` gives each one a cost class with a reason.
Treat `very high` entries as showcase or Ultra-only. Several are deliberately reference implementations: the BVH path
tracer, the white-furnace test and the debug views.

**Open sea.** `CrestOcean` is a sea surface whose CPU sampling matches the GPU:

```ts
// CPU wave sampling that matches the TSL surface (boats, buoyancy, predators).
const ocean = new CrestOcean({ waterLevel: -0.35, chopScale: 0.45 });
return ocean.sample(boatX, boatZ, time).height;
```

**A place's plants.** `FoliageField` draws any mix of the kinds in `FOLIAGE_KINDS`, by the tens of thousands, with
two materials on both renderers. Trees go from three meshes to one picture as they get further off, ground cover grows
near the camera, and the distances draw in when a view holds more triangles than its budget:

```ts
const wind = buildWind();
const field = new FoliageField({
  budget: FOLIAGE_BUDGETS.phone, // or low, medium, high, ultra
  plants: [{ kind: 'maple', x: 4, y: 0, z: -12, turn: 0.6, scale: 1, seed: 0.42 }],
  season: 'autumn',
  wind,
});
scene.add(field.group);
field.prepare(renderer); // the trees' pictures: once, behind the loading screen, before the prewarm
// (while a game is being played: `for (const step of field.prepareSteps(renderer)) { step(); await nextFrame(); }`)

// Each frame, before rendering:
wind.update(dt, time, 0.8, camera, new THREE.Vector4());
field.light({ dir: sunDir, color: sunColor });
field.weather(snowCover, wetness);
field.update(camera, renderer.domElement.height);
```

A `scale` of 1 is the height in `FOLIAGE_KINDS[kind].height`. `cover` returns the grass, ferns and flowers of one 32 m
cell when it is asked for, so they are never stored. `field.stats` has the draws, triangles and texture bytes. Trees
throw shadows from `medium` up.

**Stylized toolkits.** These come from `fresnel-engine/stylized`, except `ShieldDomes`, which is in
`fresnel-engine/combat`.

- **`DynamicFlashLights`** gives four view-space point lights for explosions, muzzle flashes and lightning. Changing
  them never recompiles a shader; selecting the brightest four sources is done on the CPU each frame.
  ```ts
  const flashes = new DynamicFlashLights();
  flashes.injectMaterial(terrainMat); // once per material (idempotent)
  // A decaying burst: position, colour, power, reach (m), duration (s), flicker.
  flashes.flash(0, 2, 0, '#62f4ff', 2.0, 10, 0.25, 'electric');
  // A light for this frame only (projectile, torch); cleared by update().
  flashes.addFrameLight(4, 1, 0, '#ff8833', 1.4, 5.5, 'fire', 7);
  flashes.update(camera, dt, time); // after moving the camera, before rendering
  ```
- **Sign Off look:** banded Lambert lighting with a rim and VHS wear (`applyBandedRimShader` on a
  `MeshLambertNodeMaterial`), welded constant-pixel outlines that also work on skinned meshes, and planar
  reflections that need no render target. The reflection is a second, mirrored draw of the model that shares its
  skeleton.
  ```ts
  const rim = createStylizedRimController(0xbfd8ff, 0.58, 0.72);
  const wear = { value: 0 }; // 0 = clean, 1 = heavy signal damage
  applyBandedRimShader(fighterMat, rim, { wear, flashes });
  setStylizedOutlineSize(innerHeight);
  addStylizedOutline(fighter, 0x07060c);
  const floor = createReflectionPlane([0, 1, 0], 0, 1.8);
  floor.strength.value = 0.55;
  addPlanarReflection(fighter, floor);
  ```
- **`BroadcastPost`** is a broadcast composite: a 4-level Dual-Kawase bloom, YIQ chroma smear, tracking tears, RGB
  split, shockwave, zoom blur, an impact frame, and optional CRT curvature. Use it as a pipeline post effect, or
  render a scene through it into a `RenderTarget` with `renderToTarget(renderer, scene, camera, target, scale)`.
  Sign Off plays a live match on a TV in a room this way.
  ```ts
  const pipeline = await GamePipeline.create(scene, camera, {
    // BroadcastPost does its own bloom and grading in linear light: run the pipeline without a tone curve.
    settings: { toneMap: 'none', bloom: 'off', grade: 'off', lens: false, hdrClamp: 64 },
  });
  const post = new BroadcastPost();
  pipeline.addPostEffect('broadcast', post.effect());
  post.shock = 0.7;
  post.impact = 0.8;
  post.update(performance.now()); // push the fields into the uniforms
  pipeline.render(dt);
  ```
- **`PrintedConstruction`** shows a model being 3D-printed: node-material copies with a `print-cut` feature, an
  additive wireframe twin and spark sprites. **`ShieldDomes`** are additive Fresnel lattice domes that flash
  automatically when `charge` drops.
  ```ts
  const printed = new PrintedConstruction(model.clone(), '#5ff4ff', { glow: 3 });
  scene.add(printed.root);
  printed.setProgress(progress01, time);

  const shields = new ShieldDomes({ color: '#72f0ff', heightAt });
  scene.add(shields.group);
  shields.sync([{ id: 'base-1', x: 0, z: 0, radius: 14, charge: 0.85, up: true }], time, dt);
  ```

Two name collisions to be aware of:

- `THREE.RenderPipeline` from `three/webgpu` is three's post-processing class (formerly `PostProcessing`). It is
  unrelated to the engine's removed `RenderPipeline`.
- `ComputeSwarmField` (main entry) is a swarm **stepped on the CPU** and drawn as one instanced node-material batch.
  A swarm in compute shaders is part of Render Lab (`examples/render-lab/exhibits/computeGpu.ts`) and runs on WebGPU only.
