# Get the engine · integration notes

[Current guide](../start/get-the-engine.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 1.1 Install

The engine is not on npm. The quick way is [Night Round](https://deeek.org/fresnel-engine/get/first-game.zip), a small
game with the engine inside: unzip it, run `npm install` and `npm run dev`.

For a project of your own, pack the engine in a copy of this repository:

```bash
npm ci
npm run build
npm pack --ignore-scripts   # writes fresnel-engine-<version>.tgz
```

Then, in your project:

```bash
npm install <path to>/fresnel-engine-<version>.tgz three@0.188.0
npm install -D vite@6.4.6 typescript@5.9.3 @types/three@0.188.0
```

`three >= 0.188.0` is a peer dependency. The package is ESM-only and ships `dist/` with type declarations. Since 7.0
it has a core, five opt-in genre kits, an entry point for parts that may still change, and two for publishing a game.
[Import paths and what is promised](../reference/import-paths.md) lists them with the promise for each (6.x code: [MIGRATION_7_0.md](../MIGRATION_7_0.md)):

| Import | Contains |
| --- | --- |
| `fresnel-engine` | Runtime (loop, ECS, input, scenes, saves, quality), world systems (terrain, water, wind, foliage, weather, time of day), generic physics and AI, assets, audio and music, UI. The TSL library is also available here as the `gpu` namespace. |
| `fresnel-engine/webgpu` | The TSL library: `GamePipeline`, `GameSky`, `createGpuRenderer`, `shaderfx` (`fx`), quality presets (`PRESETS`, `GROUPS`), `WorldQuery`, and the Render Lab modules (atmosphere, clouds, water, terrain, foliage, GI, post nodes …). |
| `fresnel-engine/urban` | Cities and map builders, road graphs, sidewalks, traffic and crowds, props, knockables, poles, breaches, rubble, radar and world map, wildlife, neon on wet roads. |
| `fresnel-engine/vehicles` | Arcade and suspension vehicles, damage and wear, two-wheelers, ramps, stunts, nitro, stingers, boats, vehicle GLBs and shading, car VFX and engine audio, the autopilot. |
| `fresnel-engine/characters` | The 18-bone humanoid rig and body, poses and clips, `CharacterActor`, the active ragdoll, `CharacterBatch`. |
| `fresnel-engine/combat` | Hitscan and ballistic weapons, player health, shield domes. |
| `fresnel-engine/stylized` | The Sign Off / Exo Genesis toolkits: banded rim and outline shaders, planar reflections, flash lights, broadcast post, printed construction, formant voice. |
| `fresnel-engine/experimental` | New parts that may change in any release: rigid bodies, navigation, `Animator`, several players, Studio's project format, open water, fur, flocks, scans, a planet, buildings. |
| `fresnel-engine/offline` | `installOffline`: the game starts without a network, and a new release starts on the next launch. `InstallOffer`, `fillHomeScreen`, `drawLaunchImages`: installing it, on an iPhone too (§1.4). |
| `fresnel-engine/vite` | `offlineApp`: the build plugin that goes with it. Runs in Node, never in the page. |

Import three from `three/webgpu`, and TSL from `three/tsl`. Addons that import `'three'`, such as `GLTFLoader`, still
work, because `three` and `three/webgpu` share `three.core.js`. Do not alias `three` to `three/webgpu`.

```ts
import * as THREE from 'three/webgpu';
import { uniform, vec4 } from 'three/tsl';
import { EngineLoop, InputManager, gpu } from 'fresnel-engine';
import { GamePipeline, GameSky, fx } from 'fresnel-engine/webgpu';
```

A few names mean different things in `fresnel-engine` and `fresnel-engine/webgpu`. Main `WindField` is the world wind used by foliage;
the TSL `WindField` is a type returned by `buildWind`. Because of these clashes, the main entry has the whole TSL library
as the `gpu` namespace, and only `GamePipeline`, `GameSky` and a few names that belong to them under their own names too.

### 1.2 Working in this repository

```bash
npm ci
npm run dev           # demo hub on http://localhost:5181 (examples/index.html)
npm run typecheck     # tsc over src/, then src + examples + tests (tsconfig.examples.json)
npm test              # Vitest (tests/**/*.test.ts), runs in Node, no GPU
npm run build         # library: Vite ESM build + declarations into dist/ (all ten entry points)
npm run build:demo    # typecheck, then build the hub and every demo into dist-demo/
npm run test:smoke    # headless Chromium on dist-demo/, WebGPU (SwiftShader) and WebGL 2; see §11
npm run verify        # typecheck + test + build + build:demo (CI additionally runs test:smoke)
```
