# Fresnel documentation

[Current plan](../plan.md) · [Repository home](../README.md) · [Release notes](../CHANGELOG.md) · [Historical archive](archive/README.md)

## Start with a task

| I want to… | Start here |
|---|---|
| Build a game | [First game](roadmap/first-release.md) · [API reference and examples](roadmap/learning.md) · [Developer guide](GUIDE.md) · [Local setup](roadmap/README.md#start-locally) · [Compiled examples](../tests/docs/) |
| Understand the runtime | [Architecture](ARCHITECTURE.md) · [WebGPU modules](WEBGPU_MODULES.md) · [Core and kit dependency rules](SPLIT_7_0.md) |
| Author content | [First Studio game](roadmap/studio-first-game.md) · [Walk to a bench](roadmap/studio-motion.md) · [Write a behavior](roadmap/studio-behaviors.md) · [Build a story](roadmap/studio-stories.md) · [Merge two versions of a project](roadmap/studio-teamwork.md) · [Studio handbook](../tools/editor/README.md) · [Worlds, materials, music and Director](roadmap/README.md#studio-and-assets) |
| Add a feature | [Examples by subsystem](roadmap/README.md#integrate-by-feature) · [Rigid bodies, joints and characters](roadmap/physics-world.md) · [Navigation and behaviour](roadmap/navigation.md) · [Animation](roadmap/animation.md) · [Things that break](roadmap/fracture.md) · [Flocks](roadmap/flocks.md) · [Liquids](roadmap/liquids.md) · [Baked light](roadmap/baked-light.md) · [A planet](roadmap/planet.md) · [Scans made of splats](roadmap/scans.md) · [Open water](roadmap/open-water.md) · [Fur](roadmap/fur.md) · [Several players](roadmap/replication.md) · [Character simulation](DMS.md) · [Cloud formations](cloud-formations.md) · [Lively faces](roadmap/faces.md) |
| Work on a game | [Curbside, TETHER and Bay](roadmap/README.md#games-and-showcases) · [Porting guidelines](PORTING_1TO1_GUIDELINES.md) · [Exo Genesis proposal](roadmap/exogenesis-port-plan.md) |
| Measure a device | [Session capture](roadmap/support.md#measure-a-device) · [Hardware and profiling](roadmap/README.md#hardware-and-profiling) · [WebGPU comparison](WEBGPU_PERF_INVESTIGATION.md) · [Occlusion measurements](OCCLUSION_STUDY.md) |
| Ship or upgrade | [Release checks](roadmap/README.md#verify-a-release) · [Picture comparison](roadmap/support.md#compare-pictures) · [Package checks](roadmap/packaging9.md) · [A whole game on the package](roadmap/external-game.md) · [Compatibility](roadmap/compatibility.md) · [6.x to 7.x migration](MIGRATION_7_0.md) · [Supported formats](roadmap/support.md#saved-files) |

## Planning and reference

The [root plan](../plan.md) sets priorities. The [production specification](roadmap/production-plan.md) defines milestone acceptance tests. The [support matrix](roadmap/support.md) records coverage and gaps. For historical results, including the original fourteen checkpoints, use the [archive](archive/README.md).

- **Research** · [Rendering and gameplay ideas](GDC_FEATURE_IDEAS.md) · [Cloud and fog research](SKY_CLOUDS_TODO.md) · [DMS experiments](dms/ROADMAP.md)
- **Curbside implementation** · [Places: one file per map](curbside-places.md) · [Events and everyday life](curbside-events.md) · [Interface](CURBSIDE_INTERFACE.md) · [Map fidelity](MAP_FIDELITY.md) · [Explosions, smoke and fire](VFX_EXPLOSIONS_INTEGRATION.md) · [Vehicle and map editing](roadmap/curbside-studio.md) · [A richer picture on stronger machines](roadmap/curbside-richer.md)
- **Asset sources** · [Asset credits](../ASSETS_CREDITS.md) · [Render Lab credits](../examples/public/assets/render-lab/CREDITS.md) · [Surface tiles](../scripts/blender/source/README.md) · [Shop interiors](../scripts/blender/shops/README.md) · [Motion data](dms/references/cmu/README.md)
- **Release history** · [Fresnel](../CHANGELOG.md) · [Curbside](../examples/curbside-city/CHANGELOG.md) · [TETHER](../examples/tethered/CHANGELOG.md)
