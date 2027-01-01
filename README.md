# Fresnel Engine

![A turquoise sports car on a neighborhood street in Curbside, a game made with the engine](examples/docs/pictures/readme.jpg)

Fresnel is a game engine for the browser, written in TypeScript on top of [three.js](https://threejs.org). It draws with WebGPU, or with WebGL 2 where there is none, and brings the loop, input, physics, people, traffic, sound and an editor that a game needs.

| | |
| --- | --- |
| **Write code** | [Documentation](https://deeek.org/fresnel-engine/docs/index.html): lessons, guides and examples you can run. [The first lesson](https://deeek.org/fresnel-engine/docs/night-round-1.html) starts Night Round, a small game, from [a starter to unzip](https://deeek.org/fresnel-engine/get/first-game.zip). |
| **Use Studio** | [Open Studio](https://deeek.org/fresnel-engine/studio/home.html) in your browser and make a game without code. [Your first game](https://deeek.org/fresnel-engine/docs/first-studio-game.html) takes you through it. |
| **Change a game** | Play [Curbside](https://deeek.org/fresnel-engine/curbside-city/index.html), then [make a town of your own](https://deeek.org/fresnel-engine/docs/make-a-town.html) in the browser, or [a mission](https://deeek.org/fresnel-engine/docs/director.html). |

**Status.** This is a release candidate of version 9 ([what changed](CHANGELOG.md)). Most of it is supported, and what sits in `fresnel-engine/experimental` may change in any release: [what is promised](docs/reference/import-paths.md). The engine is not on npm. Its three.js is `0.188.0`. Speed on real phones and graphics cards is [measured only in part](docs/roadmap/support.md).

**License.** The engine and its tools are under the [MIT License](LICENSE). The full games, their songs and what others made are [not](#license).

[All demos](https://deeek.org/fresnel-engine/) · [Developer Guide](docs/GUIDE.md) · [API reference](https://deeek.org/fresnel-engine/learn/index.html)

## What is in it

Rendering uses `WebGPURenderer` and TSL node materials; on
browsers without WebGPU, the same renderer falls back to its WebGL 2 backend automatically (add `?backend=webgl` to any
demo to compare). Alongside the renderer it ships the runtime pieces games need: a fixed-step loop with render
interpolation, ECS, scenes, input, cameras, collision and vehicle/character physics, traffic and crowd AI, procedural
audio and music, and asset tooling.

## Using it in a game

The code uses `await` outside a function. Vite's default build target refuses that, so set `build: { target: 'es2022' }`
in `vite.config.ts`.

```ts
import * as THREE from 'three/webgpu';
import { EngineLoop, GamePipeline, GameSky, QualityManager } from 'fresnel-engine';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 2000);
const pipeline = await GamePipeline.create(scene, camera);   // WebGPU, or WebGL 2 fallback
const sky = new GameSky(scene, pipeline, { hour: 16.5 });     // sky, sun/moon shadows, IBL, clouds, fog
const quality = new QualityManager({ initial: pipeline.tier, onChange: (t) => pipeline.setQuality(t) });

new EngineLoop({
  onFixedUpdate(dt) { /* simulation at a fixed 60 Hz */ },
  onRender(dt, alpha, frameMs) {
    /* actors: interpolate(alpha) */
    sky.update(camera.position, dt);
    pipeline.render(dt);
    quality.sample(frameMs);
  },
}).start();
```

The core is `fresnel-engine` (with the TSL library also at `fresnel-engine/webgpu`). Genre features are opt-in
kits: `fresnel-engine/urban`, `/vehicles`, `/characters`, `/combat` and `/stylized` (7.0; coming from 6.x, see
[docs/MIGRATION_7_0.md](docs/MIGRATION_7_0.md), which has a codemod).

`examples/gpu-starter/` is this setup as a runnable page. Materials that should pick up engine effects (cloud shadows,
flash lights, wetness) are node materials (`MeshStandardNodeMaterial`, …); classic materials still render because three
converts them. Effects stack through the `shaderfx` feature layer (`fx(material).add(…)`), not `onBeforeCompile`.

## Work on the engine

```sh
npm ci
npm run dev          # demo hub at http://localhost:5181
npm run typecheck    # engine + demos + tests
npm test             # unit tests (Vitest)
npm run build        # npm library -> dist/ (ESM, all ten import paths)
npm run build:demo   # all demos -> dist-demo/
npm run test:smoke   # after build:demo: drives every demo headlessly on WebGPU and WebGL 2
npm run bench:ci     # after build:demo: short Curbside benchmark; fails if play compiles pipelines
npm run verify       # typecheck + tests + both builds
```

## Demos (`examples/`)

| Demo | What it exercises |
| --- | --- |
| `render-lab/` | Every Render Lab technique on the engine's WebGPU modules, each toggleable, presets Phone → Ultra (`?preset=`, `?diag`, `?bench`). |
| `gpu-starter/` | The minimal game setup above, with adaptive quality. |
| `curbside-city/` | Open world on 7 data-driven maps: GPU-skinned crowds, GLB traffic with right-of-way, police AI, day/night, rain, ocean (`?bench` runs its benchmark scenarios). |
| `tether-arena/` | First/third-person arena shooter: viewmodels, ballistics, 5v5 bots, floodlights, seeded RNG (`?seed=`). |
| `signoff/` | 2.5D fighter: banded toon shading, skinned outlines, planar reflections, VHS/CRT broadcast post, TV-room mode. |
| `exogenesis/` | Colony RTS: 3D-print construction shader, shield domes, flash lights, bioluminescence, adaptive music. |
| `alpine-sandbox/` | Car, boat and IK/ragdoll character in an alpine valley with Gerstner water and weather. |
| `collision-arena/` | Lidar raycasts, spatial-hash collision, autopilot steering, event bus, scene switching. |

## Engine layout (`src/`)

| Area | Modules |
| --- | --- |
| `core/` | `EngineLoop`, `GameWorld` (ECS with typed components), `SceneManager`, `EventBus`, `InputManager`, `GameCameraRig`, `SaveStore`, `QualityManager`, `SeededRandom`, `AudioBus` |
| `webgpu/game/` | `GamePipeline` (renderer bootstrap, quality tiers, full post chain, custom post effects), `GameSky` |
| `webgpu/**` | The TSL rendering library (atmosphere, clouds, froxel fog, water, terrain, foliage, GI, lights, shadows, materials, post, compute, tools). Module map: [docs/WEBGPU_MODULES.md](docs/WEBGPU_MODULES.md) |
| `world/` | Terrain, foliage, Gerstner water, wind, procedural and data-driven cities, prop instancing |
| `physics/` | `CollisionWorld` (2.5D spatial hash, swept circles, 2D/3D raycasts), arcade vehicle integrator + multi-circle car contacts and PIT credit, vehicle/boat/IK-ragdoll actors, debris, cloth/smoke/mud sims, render interpolation |
| `ai/` | Road graph + A*, traffic, sidewalk crowds, steering, autopilot, flow fields, wildlife |
| `assets/` | GLB library, GPU-skinned character batches, GLB vehicles |
| `audio/` | Procedural music engine and director, drums, formant voice |
| `vfx/`, `combat/`, `animation/`, `ui/` | Particles, decals, weather, shields, swarm; weapons and ballistics; animation state machine; HUD, radar, world map, touch controls, profiler, diagnostics |

The engine contains mechanisms; game content (crowd profiles, traffic mixes, wildlife species, music presets,
arsenals, map styles) lives with each game in `examples/`. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quality and backends

- Tiers `phone | low | medium | high | ultra` map onto render presets (`src/webgpu/core/features.ts` documents every
  setting, its options and cost). `?tier=` picks one; `QualityManager` adapts at runtime.
- WebGPU limits are respected by construction: at most 16 samplers per shader stage and 8 vertex buffers per
  pipeline; tests compile the engine's node materials to WGSL and GLSL and check both.
- Device or context loss is reported through `GamePipeline`'s `onFatal` instead of leaving a black canvas.

## Testing

- `npm run typecheck` covers the engine, every demo and the tests.
- `npm test` runs the unit tests, including seeded golden-snapshot tests that pin simulation behavior, CPU/GPU parity
  checks (Gerstner waves), and WGSL/GLSL compilation of node materials.
- `npm run test:smoke` serves the built demos and drives each one with scripted input in headless Chromium, on
  WebGPU (SwiftShader) and on the WebGL 2 backend, failing on any console error, WebGPU validation error or failed
  request. `npm run bench:ci` runs a short Curbside benchmark (`?bench`, docs/GUIDE.md §11.3) on both backends and
  fails when gameplay compiles a pipeline or rebuilds the post chain after warm-up. CI runs all of the above on every
  push and pull request.

## Documentation

- [Developer guide](docs/GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [WebGPU module map](docs/WEBGPU_MODULES.md)
- [Porting guidelines](docs/PORTING_1TO1_GUIDELINES.md)
- [Changelog](CHANGELOG.md)

Showcases: **[Curbside Street Detail](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1) · [Edit a world](https://deeek.org/fresnel-engine/studio/world.html?world=sample) · [Drive into a tornado](https://deeek.org/fresnel-engine/curbside-city/index.html?map=city&tornado=1)** · [Fly a storm front](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1) · [Explore Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html) · [Compare performance](https://deeek.org/fresnel-engine/bay/index.html?benchmark=1) · [Try the roadmap lab](https://deeek.org/fresnel-engine/features/roadmap/index.html) · [Open Studio](https://deeek.org/fresnel-engine/studio/home.html) · [Check showcase deployment](https://github.com/pydron-bot/fresnel-engine/actions/workflows/pages.yml)

[Current plan](plan.md) · [Documentation index](docs/README.md) · [Release support](docs/roadmap/support.md) · [Scene gallery](https://deeek.org/fresnel-engine/#field-guide) · [Try the showcase milestones](https://deeek.org/fresnel-engine/#milestones) · [Bay walkthrough and code](docs/roadmap/bay.md) · [Studio and roadmap guide](docs/roadmap/README.md) · [Milestone archive](docs/archive/roadmap/ENGINE_ROADMAP_PROGRESS.md) · [DMS evaluation](docs/roadmap/workbench.md)

Third-party asset credits for the Render Lab demo: `examples/public/assets/render-lab/CREDITS.md`.

## License

The engine and its tools are under the [MIT License](LICENSE): use them in your own games, free or paid, and keep the
license text with the code.

Code, models, textures and fonts from other people keep their own licenses, listed in
[ASSETS_CREDITS.md](ASSETS_CREDITS.md). The full games (Curbside, TETHER and Storm Rescue) and the Exo Genesis songs
aren't covered, except for the files that ASSETS_CREDITS.md marks as MIT.
