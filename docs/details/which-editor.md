# Which editor changes what · integration notes

[Current guide](../studio/which-editor.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

## 10. Reference games (recipes)

Each demo is a complete game on the engine. They all accept `?backend=webgl`. All except Render Lab render through
`GamePipeline`, and most read `?tier=`. Sign Off picks its tier from the device; Render Lab takes `?preset=`.

| Recipe | Source | What to copy from it |
| --- | --- | --- |
| Minimal setup | [`examples/gpu-starter/main.ts`](../../examples/gpu-starter/main.ts) | `GamePipeline` + `GameSky` + `EngineLoop` + `QualityManager`, cloud shadows on a node material, the `__fresnel` automation hook |
| Open-world sandbox | [`examples/alpine-sandbox/main.ts`](../../examples/alpine-sandbox/main.ts) | Terrain, lake, boat, car and character with interpolation; weather driving sky, terrain and SSR; `setQuality(tier, keep)`; exposure bias over auto-exposure; `hideFromPrePass` / `hideInReflection` |
| Broadcast fighter | [`examples/signoff/main.ts`](../../examples/signoff/main.ts) | A bare pipeline (`toneMap: 'none'`) with `BroadcastPost` as a post effect; `setView` for the TV room; `renderToTarget`; banded rim, outlines, planar reflections; `FormantVoice` |
| Open-world city | [`examples/curbside-city/main.ts`](../../examples/curbside-city/main.ts) | `MapCityBuilder`, `TrafficProfile` / `CrowdProfile` / species tables kept in the game folder, `CharacterBodies`, `VehicleGlbLibrary`, `CrestOcean`, radar and world map, `?tier=phone` budgets, load-time `prewarm` with a pool of combat FX, `GameBenchmark` scenarios (`bench.ts`, `?bench`) |
| Boat rescue, as its own project | [`external/storm-rescue/`](../../external/storm-rescue/README.md) | A game built only from the installed package: `StormSea`, `FoamField`, `BuoyantHull`, biomes on an island, `CharacterBodies` riding a boat, a `MusicDirector` score that follows the story, `SaveStore` checkpoints, offline play and updates |
| Arena FPS | [`examples/tether-arena/main.ts`](../../examples/tether-arena/main.ts) | `FirstPersonViewModelRig`, game-owned arsenal (`arsenal.ts`), hitscan and swept rockets, bots, `createWorldQuery` for height-aware fog |
| Colony RTS | [`examples/exogenesis/main.ts`](../../examples/exogenesis/main.ts) | GLB materials converted to node twins so `print-cut` and `flash-lights` stack; `PrintedConstruction`, `ShieldDomes`, `MusicDirector` |
| Collision lab | [`examples/collision-arena/main.ts`](../../examples/collision-arena/main.ts) | `CollisionWorld` raycasts, `AutopilotDriver`, `EventBus`, `SceneManager` |
| Render Lab | [`examples/render-lab/`](../../examples/render-lab/) | Every TSL technique wired to a scene through `WorldQuery`, `buildPost` driven directly, `?diag`, `?bench` |
