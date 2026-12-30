# Moving from 6.x · integration notes

[Current guide](../MIGRATION_7_0.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

## 12. Migrating from 4.x / 5.0

The full list is in `CHANGELOG.md` under *Migrating from 4.x*. The main changes:

| 4.x | 5.0 |
| --- | --- |
| `new RenderPipeline(scene, camera, opts)` | `await GamePipeline.create(scene, camera, opts)` |
| `new SkyAtmosphere(scene, renderer, opts)` | `new GameSky(scene, pipeline, opts)`, then `sky.update(cameraPos, dt)` before `pipeline.render(dt)` |
| `pipeline.setGtao(...)`, `setSsr(strength, steps)`, `setDof(s, focus, range)` | `pipeline.set('ao', bool)`, `setSsr(s)`, `setDof(s, focus)`; any `features.ts` key through `set()` |
| `createAdaptivePipeline`, `probeWebGpuLimits`, `src/render/**` GLSL passes/helpers | Removed: `GamePipeline` always uses `WebGPURenderer` with the WebGL 2 fallback; `createGpuRenderer` negotiates limits |
| `VolumetricCloudLayer`, `CrestWaveField`, `QuadtreeTerrain` / `OctahedralImpostorAtlas` / GLSL Render Lab modules | `GameSky` clouds, `CrestOcean`, and the TSL modules in `fresnel-engine/webgpu` (§2.9) |
| `onBeforeCompile` material patches | `fx(material).add({ id, slots })` on node materials (§2.6) |
| String component keys with `getComponent<T>(id, 'hp')` casts, allocating `query()` | `defineComponent<T>()` typed keys (string keys still work), `queryInto` / `each`; `SceneManager.transitionTo` + `load()` |
| `CurbsideCrowdSim` / `CurbsidePed` / `NorthridgeWildlifeSystem` / `OffshoreSharkSystem` | `SidewalkCrowdSim` / `SidewalkPed` / `WildlifeHerdSystem` / `OffshorePredatorSystem`; game tables live in `examples/<game>/` |
| Key names (`'w'`) | Physical codes (`'KeyW'`); legacy names still accepted |
| Camera following `actor.position` | `actor.interpolate(alpha)` then `actor.renderPosition` / `renderYaw` |
