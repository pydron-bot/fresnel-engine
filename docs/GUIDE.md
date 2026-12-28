# Fresnel Engine Developer Guide

**New here? Start with the [documentation](https://deeek.org/fresnel-engine/docs/index.html): lessons, guides and examples you can run, with search.** This
page is the long reference behind it, one section for each part of the engine.

[First game from an empty folder](roadmap/first-release.md) · [Search the API offline and run examples](roadmap/learning.md)

[Replay and runtime tools](roadmap/playback.md) · [Curbside driving, impact physics and campaign](roadmap/curbside.md) · [TETHER deployment, maps and controls](roadmap/tether.md) · [9.0 walkthrough](roadmap/release9.md) · [Support matrix](roadmap/support.md) · [Compiled examples](../tests/docs/release9.ts) · [Package integration](roadmap/packaging9.md)

[Fresnel Bay](roadmap/bay.md) walks through a complete district and its [compiled example](../tests/docs/bay.ts). The [roadmap guide](roadmap/README.md) covers the editor, project files, performance traces, streaming, physics, procedural motion, multiplayer, game examples and DMS.

> Written for 6.10 and updated since: sections added later name the release they arrived in (for example §11.6, 6.17.1).
> Moving to 7.0? See [MIGRATION_7_0.md](MIGRATION_7_0.md).

Fresnel Engine (`fresnel-engine`) is a TypeScript game runtime and renderer on three.js r186. Fresnel renders with
three's `WebGPURenderer` and TSL node materials. Where WebGPU is unavailable, the same renderer runs on three's
WebGL 2 backend. This guide covers how to build a game on it, from setup to verification.

> **Most samples are compiled.** Most code blocks in §1–§12 are functions in
> [`examples/_docs/guideSamples.ts`](../examples/_docs/guideSamples.ts), and every 6.1–6.8 snippet in §13 is a
> compiled module in [`tests/docs/`](../tests/docs/) verified by [`tests/docsSnippets.test.ts`](../tests/docsSnippets.test.ts)
> and `npm run typecheck` (`tsconfig.examples.json`). In that config, `fresnel-engine` and `fresnel-engine/webgpu`
> resolve to `src/`. If you change a sample here, change it there too.

> **Core vs. Genre Kits (`7.0` split).** Sections below are tagged **`core`** (`fresnel-engine`,
> `fresnel-engine/webgpu`) or **`kit:<name>`**: imported from `fresnel-engine/<name>` (`urban`, `vehicles`,
> `characters`, `combat`, `stylized`; §1.1) per [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md) and enforced by
> [`tests/dependencyRules.test.ts`](../tests/dependencyRules.test.ts).

Related documents:

- [`CHANGELOG.md`](../CHANGELOG.md): what changed in 6.0.0, plus *Migrating from 4.x / 5.0*.
- [`docs/WEBGPU_MODULES.md`](./WEBGPU_MODULES.md): the TSL module map, Render Lab provenance, and `WorldQuery`.
- [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md): how the engine is structured.
- [`docs/PORTING_1TO1_GUIDELINES.md`](./PORTING_1TO1_GUIDELINES.md): rules for porting an existing game 1:1.

---

## Contents

1. [Setup](#1-setup)
2. [Rendering (WebGPU-first)](#2-rendering-webgpu-first)
   1. [Backends and fallback](#21-backends-and-fallback) · 2. [`GamePipeline`](#22-gamepipeline) ·
   3. [Quality tiers](#23-quality-tiers) · 4. [`GameSky`](#24-gamesky) ·
   5. [Node materials vs classic materials](#25-node-materials-vs-classic-materials) ·
   6. [Shader features (`shaderfx`)](#26-shader-features-shaderfx) · 7. [Custom post effects](#27-custom-post-effects) ·
   8. [GPU limits: 16 samplers, 8 vertex buffers](#28-gpu-limits-16-samplers-8-vertex-buffers) ·
   9. [The TSL library](#29-the-tsl-library-fresnel-enginewebgpu)
3. [Core runtime](#3-core-runtime) (input: [§3.5](#35-input-actioninput-virtualcontroller-inputmanager-touchcontrols))
4. [World and environment](#4-world-and-environment)
5. [Physics, actors and combat](#5-physics-actors-and-combat)
6. [AI](#6-ai)
7. [Assets and animation](#7-assets-and-animation)
8. [Audio](#8-audio)
9. [UI and tools](#9-ui-and-tools)
10. [Reference games (recipes)](#10-reference-games-recipes)
11. [Performance and verification](#11-performance-and-verification)
12. [Migrating from 4.x / 5.0](#12-migrating-from-4x--50)
13. [6.1–6.10 Systems Reference (Core vs. Kits)](#13-61610-systems-reference-core-vs-kits)

---

## 1. Setup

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
npm install <path to>/fresnel-engine-<version>.tgz three@0.186.1
npm install -D vite@6.4.6 typescript@5.9.3 @types/three@0.186.0
```

`three >= 0.186.0` is a peer dependency. The package is ESM-only and ships `dist/` with type declarations. Since 7.0
it has a core, five opt-in genre kits, an entry point for parts that may still change, and two for publishing a game.
[Import paths and what is promised](reference/import-paths.md) lists them with the promise for each (6.x code: [MIGRATION_7_0.md](MIGRATION_7_0.md)):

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

### 1.3 A minimal game

The smallest complete setup is [`examples/gpu-starter/main.ts`](../examples/gpu-starter/main.ts). The
version below adds a terrain, a drivable car and a chase camera. It uses `await` outside a function, which Vite's
default build target refuses, so set `build: { target: 'es2022' }` in `vite.config.ts` (§1.4).

```ts
import * as THREE from 'three/webgpu';
import { EngineLoop, GameCameraRig, GamePipeline, GameSky, InputManager, TerrainSystem } from 'fresnel-engine';
import { VehicleActor } from 'fresnel-engine/vehicles';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.15, 900);

// WebGPU where available, WebGL 2 backend otherwise (or with ?backend=webgl). Appends the canvas to <body>.
const pipeline = await GamePipeline.create(scene, camera, {
  exposure: 1.0,
  onFatal: (msg) => console.error(msg), // device lost, context lost, frame errors
});
const sky = new GameSky(scene, pipeline, { hour: 16.5 });

const heightAt = (x: number, z: number) => Math.sin(x * 0.04) * Math.cos(z * 0.04) * 2.2;
const terrain = new TerrainSystem(scene, { size: 320, segments: 128, waterLevel: -4, heightAt });
sky.clouds?.injectCloudShadows(terrain.material);

const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0));
const rig = new GameCameraRig(camera, heightAt);
let snap = input.poll();

const loop = new EngineLoop({
  onFixedUpdate(dt) {
    car.update(dt, { throttle: snap.moveY, steer: snap.moveX, handbrake: snap.handbrake, boost: snap.boost }, sky.sunDir, sky.sunColor, sky.night);
  },
  onRender(dt, alpha) {
    snap = input.poll(dt);
    car.interpolate(alpha); // draw between the last two fixed steps
    rig.update(dt, { position: car.renderPosition, yaw: car.renderYaw, speed: car.speed }, snap.lookX, snap.lookY, snap.zoomDelta);
    sky.update(camera.position, dt);
    pipeline.render(dt);
  },
});
loop.start();
```

Every frame does the same three steps in this order: interpolate the actors, update the sky with the camera
position, then render.

### 1.4 Publish a game that plays offline

Two calls. The Vite plugin writes the web app manifest and a service worker that stores every file of the build:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { offlineApp } from 'fresnel-engine/vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  build: { target: 'es2022' }, // for `await` outside a function
  plugins: [
    offlineApp({
      id: 'my-game', // names the caches: two games on one origin need two ids
      version: pkg.version,
      manifest: {
        name: 'My Game', short_name: 'My Game', description: 'What you do in it.',
        id: '/my-game/', // its path at your address
        start_url: './', scope: './', // never change these three once somebody has installed the game
        display: 'fullscreen', orientation: 'landscape',
        background_color: '#0b1a26', theme_color: '#0b1a26', // the first colour the page draws
        icons: [
          { src: './icon-180.png', sizes: '180x180', type: 'image/png' },
          { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: './icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
```

```ts
// The game, as early as possible, in the built version only.
import { installOffline, offlineText } from 'fresnel-engine/offline';

if (import.meta.env.PROD) void installOffline({ onChange: (status) => showOffline(offlineText(status), status.updateReady) });
```

- **First visit.** Every file is stored in the background. `state` goes from `installing` to `ready`, also on the page
  as `<html data-offline="ready">`. After that the game starts without a network. `offlineText(status)` says it in
  words, with the size: “Ready to play offline · 64 MB”. `watchOffline` follows the same
  `OfflineStatus` from a settings screen.
- **When it goes wrong.** A download that broke off goes on where it stopped, with the next connection or launch. A
  file the browser has cleared is fetched again. With no space left, `state` is `unavailable` and `why` is `full`.
- **A new release.** Publish the new build over the old one. It is downloaded while the player plays on
  (`updateReady`), and starts on the next launch, a reload included. A window that is already open keeps the files of
  the release it was opened with, so two windows can run two releases for a while.
- **A roll back** is a release like any other: publish the old build again.
- **Saves.** Keep them in `SaveStore` (§3.4). It carries an old save forward through `migrate`, and an older build sets
  a newer save aside instead of overwriting it.

Serve over HTTPS or localhost, let `sw.js` be revalidated, and answer missing files with a 404, not with the page.
Another build tool can write the worker itself with `offlineWorkerSource({ id, revision, files })`.

**On the Home Screen.** Installed, a game has its own icon, the whole screen and storage the browser doesn't clear.

```ts
import { drawLaunchImages, fillHomeScreen, InstallOffer, installSteps } from 'fresnel-engine/offline';

fillHomeScreen(); // the strips an iPhone leaves free when a game is turned, and touches that land beside their button after a turn
void drawLaunchImages(); // the game's colour and icon while an iPhone opens it, instead of white

const offer = new InstallOffer('my-game.install'); // as the page starts: browsers make their offer once
offer.onChange(() => showInstall(offer.way, offer.suggest));
```

- `homeScreenReport()` says in one line how often either was put right, for a bug report. It is empty in a browser tab.
- `offer.way` is null when there is nothing to offer: hide the button. For `prompt`, the button calls
  `offer.install()`, which opens the browser's dialog. For every other way show `installSteps(offer.way)`: Share and
  Add to Home Screen on an iPhone or iPad, Add to Dock in Safari on a Mac, the menu in Firefox on Android, and “open
  this page in Safari” inside another app.
- `offer.suggest` is true on an iPhone or iPad, where the browser gives no sign of its own, until the player closes the
  card (`offer.dismiss()`). Show it on the title screen, never over play.
- An iPhone keeps the installed game's storage apart from Safari's: it downloads the game once more and starts with
  new saves. Offer it early.

**The checklist.** The build prints what is missing (`manifestProblems`):

| What | For |
|---|---|
| `name`, `short_name` (12 letters at most), `description` | the install dialog and under the icon |
| `id`, `start_url`, `scope`, and an address that stays | the same app after every release: change one and players have two |
| An `id` that no other game at the address has: `/my-game/`, not `./`, which is the address's root whatever folder the game is in | two games side by side: with one `id`, installing the second replaces the first in Chrome and Edge |
| `display: 'fullscreen'`, `orientation`, `viewport-fit=cover` in the page | no browser bars, the way round you want, and the corners of a phone |
| `background_color`, `theme_color` as the first colour drawn | no flash at launch |
| Icons of 192 and 512 pixels, and a `maskable` one of 512 with its picture in the middle 80% | Android, Windows, macOS |
| A 180×180 icon without transparency | iPhone and iPad (`apple-touch-icon`, which the plugin adds) |
| `apple-mobile-web-app-capable`, which the plugin adds | the launch picture on an iPhone, instead of a white screen |
| `screenshots`, `form_factor` `wide` and `narrow`, not stored for offline play | Chrome's larger install dialog; optional |
| Nothing fetched from another server, and plain words where a part needs a network | play without one |

[Storm Rescue](../external/storm-rescue/README.md) is a complete game set up this way, outside this repository's build.

---

## 2. Rendering (WebGPU-first)

### 2.1 Backends and fallback

`GamePipeline.create` calls `createGpuRenderer` from `fresnel-engine/webgpu`, which does the following:

1. **Limit negotiation.** It probes the adapter and requests up to 32 sampled textures and samplers per shader stage,
   clamped to what the adapter reports. WebGPU's default is 16. Some drivers, such as NVIDIA on Vulkan/D3D12, cap
   samplers at 16 even when they allow more sampled textures.
2. **Automatic fallback.** If `WebGPURenderer.init()` fails (no `navigator.gpu`, no adapter, a blocklisted driver),
   it retries on three's WebGL 2 backend of the same renderer. The scene, node materials and post chain stay the
   same: TSL compiles to WGSL on WebGPU and to GLSL ES 3.00 on WebGL 2.
3. **Failure reporting.** Device loss (WebGPU) and context loss (WebGL 2) call `onFatal`, so you get an error message
   instead of a black canvas. `onLost` is called as well. Nothing is drawn after it, so start the renderer again.

**Coming back from a lost GPU.** Phones take the GPU from a page when memory runs low. `RendererRecovery` holds the
rules: progress is kept first, recovery happens once by itself, a second loss soon after asks the player
(`showRendererLost`), and a page that is hidden waits until it is shown. You supply the steps.

```ts
import { RendererRecovery, recoveryStores, releaseThenGo, showRendererLost } from 'fresnel-engine';

const recovery = new RendererRecovery({
  key: 'mygame.recovered',
  stores: recoveryStores(),
  stop: () => loop.stop(),
  keep: () => save(),
  cover: () => showLoading(),
  restore: () => releaseThenGo(loop, pipeline, () => location.reload()),
  giveUp: (why) =>
    showRendererLost(document, {
      title: 'The picture stopped',
      text: 'Your progress is saved.',
      why,
      actions: [{ label: 'Try again', run: () => recovery.retry() }],
    }),
});
// GamePipeline.create(scene, camera, { onLost: (why) => recovery.lost(why) })
```

`restore` can also build a new pipeline on a new canvas, as TETHER does, and keep the page. `FirstPicture` checks that
the canvas shows something once a menu has uncovered it.

To check what you got, read `pipeline.backendName` (`'WebGPU' | 'WebGL 2'`), `pipeline.isWebGPU`, and
`pipeline.info`:

- `backendWhy`: one sentence explaining the choice. The demos show it as a tooltip.
- `fellBack`: true if WebGPU was attempted and failed.
- `requiredLimits`: the limits that were requested.
- `stageBindingLimit`: textures per stage actually available.

`?backend=webgl` forces the fallback (`backendFromUrl()`), so you can compare backends on one machine. Every demo
supports it, and the smoke test runs every page both ways.

Things that differ between the backends:

- **Compute shaders run only on WebGPU.** The compute modules (`buildFluid3D`, Render Lab's own swarm) check `isWebGPU`
  and fall back to fragment or CPU paths, or hide themselves.
- **Screen-space contact shadows band on sloped surfaces on the WebGL 2 backend.** The alpine demo sets
  `contactShadows: false` when `!pipeline.isWebGPU`.
- **`THREE.Points` draw 1 px wide on WebGPU.** Use `PointSpriteCloud` instead (§4.4).

### 2.2 `GamePipeline`

`GamePipeline` (`src/webgpu/game/gamePipeline.ts`) is the game-facing renderer. It wraps Render Lab's post chain
(`buildPost`): a scene pass, an optional depth/normal pre-pass, GTAO, SSGI, Hi-Z SSR, energy-conserving bloom, height
and froxel fog, volumetric clouds, god rays, bokeh DoF, motion blur, local tonemapping, grade, lens, and
SMAA/FXAA/TAA/TAAU/FSR 1. On top of that it adds engine quality tiers, resize handling and a post-effect hook.

```ts
const pipeline = await GamePipeline.create(scene, camera, {
  tier: 'medium', // default: ?tier= / ?preset= from the URL, else phone → 'phone', iPad → 'medium', else 'high'
  backend: 'auto', // 'webgl' forces three's WebGL 2 backend; default reads ?backend=webgl
  exposure: 1.05,
  bloomStrength: 0.36, // energy-conserving bloom mix = 0.3 × this; 0 turns bloom off
  settings: { grade: 'cinematic', aa: 'SMAA' }, // any key of src/webgpu/core/features.ts
  world: createWorldQuery({ heightAt: (x, z) => Math.sin(x * 0.03) * 3, waterY: 0 }),
  container: document.getElementById('game'), // default document.body; null = do not attach
});
console.info(pipeline.backendName, pipeline.info.backendWhy, pipeline.info.fellBack);
```

**Settings.** All settings live in one flat object, `pipeline.settings`. `src/webgpu/core/features.ts` is the
catalogue: `GROUPS` lists every control with a description, typical games that use it, a cost class (`free` …
`very high`) and the reason for that cost. Change settings with `set(key, value)`. What a change costs depends on the
key:

- **`CHAIN_KEYS`** (`shadows`, `aa`, `ao`, `giMode`, `ssr`, `dof`, `bloom`, `clouds`, `fog`, `froxelFog`,
  `volumetric`, `godrays`, `contactShadows`, `grade`, `lens`, `motionBlur`, `upscaler`, `mobileBandwidth`, `view` …)
  mark the chain dirty. The next `render()` disposes the post graph, builds a new one, and draws the scene once
  directly so shadow maps exist before the pre-pass binds them. New shader variants then compile, so expect a hitch.
  Do not toggle these keys every frame.
- **`exposure`, `toneMap`, `shadows`** also update the renderer immediately.
- **`renderScale`** resizes the drawing buffer.
- **Any other key** is stored. It takes effect only if something reads it (see §2.3).

```ts
// Uniform-only settings apply immediately; CHAIN_KEYS ('ssr', 'aa', 'bloom', 'dof', …) rebuild the graph next frame.
pipeline.set('exposure', 1.1);
pipeline.setSsr(wetness > 0.3 ? 1 : 0);
pipeline.setDof(1, /* focus distance, m */ 14);

// Transparent/additive things must not write the depth/normal pre-pass (AO, SSR, fog read it).
pipeline.hideFromPrePass(...particles.meshes);

// What SSR reflects: a material takes part through `userData.reflectivity` (0..1; 0 or unset skips the trace).
floorMat.userData.reflectivity = 0.8;          // a number or `float(0.8)`: a per-material uniform
puddleMat.userData.reflectivity = wetMask.mul(0.9); // a TSL node graph: compiled into the pre-pass shader
waterMat.userData.ssrRoughness = 0.08;         // optional: the roughness SSR blurs by (default: see below)

// `extra` overrides post inputs for this frame (fog multiplier, underwater amount, focus …).
pipeline.render(dt, undefined, { fogMul: 0.6 });

const { draws, triangles } = pipeline.stats;
```

SSR reads two values per material in the pre-pass. **Reflectivity** is `userData.reflectivity`: a number or a
`float(…)` constant reaches the shader as a per-material uniform, so materials that differ only in it share one
program, and changing it needs no rebuild. A node graph (a puddle mask, a Fresnel term) is compiled into the
pre-pass shader instead: the engine adds the graph to the material's program key, so each graph gets its own
program, and changing it needs `material.needsUpdate = true`. **Roughness** is `userData.ssrRoughness` if set,
else `clearcoatRoughness` when `clearcoat > 0.5`, else `roughnessNode`, else `roughness`; per material too.
(Up to 6.24 both were baked in when a shader was built, so plain materials with the same settings could get the
first one's reflectivity and roughness.)

The convenience setters map onto `set()`:

| Setter | Effect |
| --- | --- |
| `setExposure(v)` | Sets `exposure`. |
| `setBloom(strength)` | Sets the strength, and `bloom` to `'energy-conserving'` or `'off'`. |
| `setSsr(s)` | Turns `ssr` on when `s > 0` (on tiers that allow it), then fades the reflections by `s` (0..1) through the `uSsrStrength` uniform. Once on, SSR stays compiled: later values, 0 included, only change the uniform, with no rebuild. |
| `setDof(s, focusM)` | Turns `dof` on or off and sets the focus distance. |
| `setMotionBlur(s)` | Turns `motionBlur` on or off. |
| `setAntiAliasing(on)` | Picks AA for the current tier: FXAA, SMAA or TAA. |

The rest of the API:

| Member | Purpose |
| --- | --- |
| `render(dt, sunDir?, extra?)` | Draw one frame. Reads the sun, fog and rain from the attached `GameSky`. `extra: Partial<PostFrame>` overrides inputs for this frame, e.g. `fogMul`, `underwater`, `fireIntensity`, `snow`. |
| `hideFromPrePass(...objs)` | Keep particles, sprites, decals, rain and UI meshes out of the depth/normal pre-pass and the volumetrics. Otherwise GTAO, SSR and fog treat them as solid surfaces. Rebuilds the chain. |
| `setView(scene, camera)` | Render another scene or camera through the same chain from the next frame. Sign Off uses this for its TV room. Rebuilds the chain. |
| `addPostEffect` / `removePostEffect` / `hasPostEffect` / `postEffectIds` | Game post stages (§2.7). |
| `setDeps(deps)` | Attach Render Lab scene systems: terrain shadow map, extra lights, GI, VSM pages, fluid. This re-enables the post features that need them. |
| `world` (option) | A `WorldQuery` for height-aware effects: froxel fog ground, lake mist, AO lakebed mask. Default: a flat, dry world. |
| `invalidate()` | Force a chain rebuild, e.g. after swapping many materials. |
| `stats` | `{ draws, triangles }` of the last frame, all passes included. |
| `postNodes` | The named nodes of the current graph, for inspection. |
| `dispose()` | Releases the chain, the post effects, the resize listener, the canvas and the renderer. Idempotent. |

The canvas follows the visual viewport through `bindViewportResize`, which is safe for the iOS URL bar. On every
resize the pipeline recomputes the pixel ratio as `computeSafePixelRatio(device, renderScale)`: capped at 2 on
desktop, 1.85 on 3× iPhones and 1.5 on iPads. Moving the window to another monitor therefore picks up the new DPR.

### 2.3 Quality tiers

Engine tiers are `'phone' | 'low' | 'medium' | 'high' | 'ultra'` (`QualityTier`). Each tier maps through
`TIER_PRESET` to a Render Lab preset in `PRESETS`: `Phone`, `Low`, `Medium`, `High`, `Ultra`. The live settings are
built in four layers, later layers winning:

```
DEFAULTS  →  PRESETS[tier]  →  GAME_SETTING_OVERRIDES  →  your options.settings
```

`GAME_SETTING_OVERRIDES` turns off features whose inputs exist only in Render Lab's own scene: festoon and area
lights, probe GI, the path-trace reference, campfire and fluid smoke, terrain shadows, the compute swarm and software
VRS. It also sets `grade: 'off'`, `sssMode: 'wrap'` and `mobileBandwidth: true`. With `mobileBandwidth`, the chain
reuses the scene pass depth instead of running a depth pre-pass whenever no effect needs normals. Tiers whose
effects need normals (AO, SSR) still run the normals pre-pass, which is a second draw of the scene. To re-enable GI
or the lights, provide the systems through `setDeps` and then call `set()`.

Switch tiers at runtime with `pipeline.setQuality(tier, keep?)`. It applies the tier preset and the game overrides,
then re-applies your explicit overrides: the `options.settings` you passed to `create()`, every key you changed with
`set()` (and the setters built on it), and `keep`, which becomes an override too. `clearOverrides(...keys)` hands keys
back to the preset. A look set once therefore survives tier changes:

```ts
// The game's look is an explicit override: setQuality() re-applies it after the tier preset.
const LOOK = { grade: 'cinematic' };
const quality = new QualityManager({
  initial: pipeline.tier,
  adaptive: params.get('adaptive') !== '0',
  notifyInitial: false,
  onChange: (tier: QualityTier, reason) => {
    pipeline.setQuality(tier, LOOK);
    console.info(`quality → ${tier} (${reason})`);
  },
});
// call quality.sample(frameMs) once per rendered frame; quality.setTier('low') from a menu
```

`QualityManager` is independent of the renderer. Its behaviour, with the defaults from
`src/core/qualityManager.ts`:

- **Initial tier:** `defaultTierFor(detectDevice())`: phone → `phone`, iPad → `medium`, anything else → `high`.
- **Smoothing:** an EMA of frame time.
- **Downgrade:** after 2.5 s above 1.18 × the target (16.7 ms).
- **Upgrade:** after 8 s below 0.72 × the target.
- **Cooldown:** 4 s at start-up and after every change. Frame samples are clamped to 250 ms, so a single long hitch
  counts as 250 ms.
- **No oscillation:** after a downgrade it will not climb back above the tier that failed until you call
  `resetCeiling()`.

`setTier()` is the manual override.

Only some settings do anything in a game. A key takes effect only if `buildPost`, the renderer or `GameSky` reads
it:

- **Read by `buildPost`:** `aa`, `ao`, `bloom`, `clouds`, `contactShadows`, `dof`/`dofFstop`/`dofBlades`, `fog`,
  `froxelFog`, `godrays`, `grade`, `lens`, `localTonemap`/`localContrast`, `motionBlur`, `nightLook`, `ssr`/
  `ssrQuality`, `sssMode`, `toneSpace`, `upscaler`/`fsrSharpness`, `volumetric`/`volQuality`, `whiteBalance`,
  `mobileBandwidth`, `softwareVrs`, `hdrClamp`, `view`. Also `giMode`, `festoonLights`, `areaLights` and
  `pathTraceRef`, which need the systems from `setDeps`.
- **Read by the renderer and `GamePipeline`:** `toneMap`, `exposure`, `shadows`, `renderScale`.
- **Read by `GameSky`:** `clouds`, `cloudShadows`.

The remaining keys in `DEFAULTS` configure Render Lab's own scene. Examples: `grass`, `water`, `hour`. Through
`GamePipeline` they do nothing. Cascaded shadows and dynamic resolution are Render Lab app features the game path
does not implement, so `GAME_SETTING_OVERRIDES` forces `csm` and `dynRes` off: adapt with `QualityManager` and
`renderScale`, and see §2.4 for shadows. With the TAAU upscaler the canvas stays at native resolution and the post
chain renders the scene at `renderScale` internally.

### 2.4 `GameSky`

`GameSky` (`src/webgpu/game/gameSky.ts`) adds the lighting environment to the scene and registers itself with the
pipeline. It consists of:

- **Physical sky.** A Hillaire 2020 atmosphere with transmittance and sky-view LUTs, multiple scattering, moon, stars
  and rainbow. The dome follows the camera and is scaled to fit inside its far plane.
- **Sun and moon key light.** A shadow-casting `DirectionalLight` with **one** orthographic shadow map. The map is
  centred on the camera (`shadowHalfSpan`, default 58 m) and snapped to texels in light space, so shadows do not
  swim. At night a dim blue moon light replaces the sun. There are no cascades: shadows end beyond the span.
- **Ambient light.** A `HemisphereLight`, plus `scene.environment` set to a PMREM of an analytic sky. The PMREM bake
  removes the sun disc and includes a ground disc. It is **re-baked whenever the sun moves more than
  `envRefreshDegrees`** (default 2°), spread over some 15 frames: a face of the cube or a part of the filtering in each. When
  the clock is set (more than 20° at once) or `invalidateEnvironment()` asks for it, it is baked in one frame.
- **Fog.** The post chain draws the fog. `sky.fog` (a `FogExp2`) is only the control: its density drives `fogMul`.
  It is deliberately not set as `scene.fog`, which would fog the scene twice. With `froxelFog` on (Medium and up) the
  froxel volume covers the first 180 m and, since 6.25, `farFog` ray-marches the same medium past it at half
  resolution (lit through the cloud and terrain shadows). The medium is a ground mist plus a haze layer e-folding
  every 1.2 km, both × `fogMul`; without froxels the analytic height fog runs instead.
- **Sky irradiance probes** (6.25, with volumetric clouds). A 32×32 grid of probes 256 m apart follows the camera, each
  the sky light at the ground through the clouds. Materials passed to `sky.clouds?.injectCloudShadows(material)` get
  the local sky light relative to the camera's on their `ao` slot (indirect light only), and the fog's ambient term
  uses it, so ground under a thick cloud is greyer and sunlit gaps brighter. `sky.cloudSystem.quality.skyProbes =
  false` turns them off; `sky.cloudSystem.skyAmbientAt(positionWorld)` gives the factor to custom node materials.
- **Clouds** (optional, `clouds: true` by default). Nubis-style volumetric clouds are ray-marched by the post chain
  when the `clouds` setting is `'volumetric'`. The Medium and higher presets use that; Phone (`'flat'`) and Low
  (`'off'`) draw none in a game: add a `CloudSheet` there, one dome lit with `sky.skyHorizon` and `sky.skyZenith`. Drifting cloud shadows reach any node material that you pass to `sky.clouds?.injectCloudShadows(material)`.
  Their look beyond coverage is `sky.cloudLook` (type, density, silver, cirrus, altitude, phase, noise; 6.12; 6.13
  adds the low deck's depth / shape scale / detail, cumulonimbus `towering` + `towerTop`, a `mid` (alto) deck and the
  high layer's `cirrocumulus` / `cirrostratus`). `sky.setCloudType('Cumulonimbus')` applies one of `CLOUD_TYPES`
  (every WMO genus plus mixed skies). Phase `'Dual-lobe HG'` is the textbook energy-normalised two-lobe phase function.
  `sky.sunOverride = { azimuth, elevation }` pins the sun (degrees); `null` follows `hour`. Their
  cost is `sky.cloudSystem.quality` (6.12, `CloudQuality`): `block` (`'auto'` = one ray per 4×4 block per frame, 2×2
  near or inside the deck), `lightMap` (precomputed sun optical depth instead of 6 taps per step), `lod` (detail
  fades with distance, far steps lengthen) and `skyMask` (covered pixels skip the resolve; frames with no sky in
  view skip the clouds entirely). The default is all on; `CLOUD_QUALITY_CLASSIC` restores the 6.11 path. Cloud Lab
  (`examples/cloud-lab`) shows each one and times them. Note: the post chain treats depth ≥ 0.9995 as sky, about
  2000 × the camera's near plane with a standard depth buffer, so a far view needs a near plane to match.

```ts
const sky = new GameSky(scene, pipeline, {
  hour: 17.4,
  cloudCoverage: 0.3,
  shadowMapSize: 2048, // 0 = no sun shadows; default 1024 on phone/low tiers, else 2048
  shadowHalfSpan: 58, // camera-centred shadow frustum half-size, m
  autoExposure: false, // true: exposure follows sky luminance
});
// Per frame, before pipeline.render():
sky.rain = weather.rainIntensity;
sky.wind = wind.strength;
sky.cloudCoverage = 0.3 + 0.5 * weather.rainIntensity;
```

The fields you read and write:

- **Read by game code:** `sunDir`, `sunColor`, `night` (0–1), `skyHorizon`, `skyZenith`. Vehicles, water and
  foliage take these as inputs.
- **Writable:** `hour`, `rain`, `wind`, `cloudCoverage`, and the light scales `sunIntensity`, `envIntensity`,
  `hemiIntensity`.
- **Methods:** `setShadowMapSize(n)`, `invalidateEnvironment()` (force a re-bake after a large weather change),
  `dispose()`.

The field names match the removed `SkyAtmosphere`.

#### Night sky objects, eclipses and contrails (6.19)

On top of 6.16's stars, Milky Way and phased moon (`date`, `latitude`, `sunPath`, `moonPhase`, `lightPollution`),
`GameSky` draws the rest of what's up there. The maths lives in `src/world/` (pure, tested, no three.js); the
drawing in `src/webgpu/sky/nightSky.ts` and `contrails.ts`.

- **Planets** (`planets: true`): Mercury to Uranus from JPL's Keplerian elements, at their real magnitudes and
  colours, through the stars' own shader (so they come out in twilight by the same sky-brightness test). Venus is
  often up by day. `sky.planetBrightness` scales them; `sky.planetPositions` has each one's direction and magnitude.
- **Comets** (`comets`, default `GREAT_COMETS`): coma, a straight blue ion tail and a curved dust tail, both pointing
  away from the sun, from conic orbits. Each shows only within `window` days of its perihelion. Add your own: any
  `CometElements` (a made-up comet for a story is just numbers).
- **Meteors** (`meteorRate`, default 1 = real): the ten major showers by date (Perseids, Geminids, …) and sporadics,
  at the rates a real observer sees (radiant altitude, light pollution, moonlight). Real rates are low (a Perseid
  night is about one a minute), so games use 10–60. `sky.spawnMeteor({ shower: 'PER' })` or `{ mag: -6 }` (a
  fireball, with a glowing train) for scripted ones; `sky.activeMeteorShowers` and `sky.meteorRates` for HUDs.
- **Eclipses** (`eclipses: true`): solar eclipses where the date and place really have one (the moon covers the
  sun, the sky darkens, the corona and prominences show in totality, `night` rises so lamps come on), and lunar
  eclipses (penumbral shading, the copper umbra with its turquoise edge, moonlight dimmed). The dome's sun is drawn
  ~3.7× its real size, so near an eclipse the moon is drawn to the same scale: the discs keep their real ratio.
  `sky.findNextEclipse({ kind: 'solar' })` and `sky.setInstant(e.maxMs)` jump to one; `sky.eclipseOverride =
  { kind: 'solar', progress }` (−1 … 1) plays one at any time. `sky.eclipse` says what is happening.
- **Contrails** (`contrails: { traffic, humidity }`, off until `traffic` > 0): aircraft at 9–12 km crossing the sky,
  each trail forming a few hundred metres behind the engines, spreading with age, drifting with the cloud wind and
  fading. `humidity` 0 gives trails gone in seconds; 1 persistent ones that spread a kilometre wide over half an
  hour. `sky.contrails.addAircraft(camera.position, { heading, offset })` sends one over. Trail bodies are aged on
  the GPU; the CPU builds only each aircraft's head (0.15 ms a frame for a full sky of 32).

```ts
const sky = new GameSky(scene, pipeline, {
  sunPath: 'astronomical', latitude: 42.34, longitude: -3.7, date: '2026-08-12', // Burgos
  meteorRate: 30, contrails: { traffic: 20, humidity: 0.7 },
});
const e = sky.findNextEclipse({ kind: 'solar' }); // 2026-08-12 18:29 UTC, total
if (e) sky.setInstant(e.maxMs);
```

Cloud Lab (`examples/cloud-lab`) has a control for each (`?meteors=`, `?contrails=`, `?humidity=`, `?eclipse=solar`).

**Weather (6.20).** Rain (`sky.rain`) darkens and thickens the clouds and the haze and, under a low sun, makes a
double rainbow; `sky.snow` hazes and whitens the light. The falling drops and flakes, splashes and the wet / snowy
ground scalars are `WeatherSystem` (`src/vfx/weather.ts`; drive it from the same values). Storms flash inside the
clouds (C7) and, since 6.20, strike the ground: `sky.lightning` draws bolts with branches and restrikes, lights the
scene (`sky.lightningFlash`), and calls `sky.lightning.onStrike` for thunder. `WeatherSound` (`src/audio/weatherSound.ts`)
plays rain, wind and thunder:

```ts
const weatherSound = new WeatherSound(audio.context!, audio.output!); // after a user gesture
sky.lightning.onStrike = (s) => weatherSound.thunder(s.distance);       // heard distance / 343 s later
// per frame
weatherSound.rain = sky.rain; weatherSound.wind = sky.wind; weatherSound.update(dt);
```

Thunder and wind can come from their own side: see [3D sound](#3d-sound).

Cloud Lab's 🎬 Observe cycles through all of it (`?observe=1`).

### 2.5 Node materials vs classic materials

`WebGPURenderer` draws node materials (`MeshStandardNodeMaterial`, `MeshPhysicalNodeMaterial`,
`MeshLambertNodeMaterial`, `MeshBasicNodeMaterial` …). Classic materials such as `MeshStandardMaterial` still render,
because three converts them to node materials the first time it draws them. The difference is in what you can attach
to them:

| | Node material | Classic material |
| --- | --- | --- |
| Renders on both backends | yes | yes (converted) |
| `fx(material).add(feature)` (§2.6) | yes | no: `fx()` reports "is not a node material" (throws in development) |
| `sky.clouds.injectCloudShadows` | yes | skipped, with a console warning |
| `DynamicFlashLights.injectMaterial` | yes (a feature) | yes (sets `emissiveNode`) |
| `AssetLibrary.applySilhouetteRim` | yes (a feature) | yes (sets `emissiveNode`) |
| `onBeforeCompile` | — | ignored by `WebGPURenderer` (it is a `WebGLRenderer` hook) |

Use node materials for anything you want to extend. To convert a loaded model's materials, use
`toNodeMaterial(src)`. It returns the node twin, with every property copied; given a node material, it returns a
clone that keeps its features.

```ts
// Node material: takes shaderfx features (cloud shadows, flash lights, your own).
const ground = new THREE.MeshStandardNodeMaterial({ color: 0x6d7a5e, roughness: 0.92 });
sky.clouds?.injectCloudShadows(ground);
flashes.injectMaterial(ground);

// Classic material: WebGPURenderer converts it when it first draws it. It renders, keeps `emissiveNode`
// (flash lights work), but cannot take features (fx() requires a node material).
const crate = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
flashes.injectMaterial(crate);

// GLTFLoader returns classic materials: convert the ones you want to extend.
gltfRoot.traverse((o) => {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || Array.isArray(mesh.material)) return;
  const node = toNodeMaterial<THREE.MeshStandardNodeMaterial>(mesh.material);
  sky.clouds?.injectCloudShadows(node);
  mesh.material = node;
});
```

The engine's own world systems already use node materials: terrain, foliage, water, decals, particles, weather, the
vehicle paint, city maps, character batches and the stylized toolkits.

### 2.6 Shader features (`shaderfx`)

Up to 5.0, games patched GLSL strings with `onBeforeCompile`. Since 6.0, `fx(material)` from `fresnel-engine/webgpu` keeps
an ordered list of **features** per node material. A feature fills **slots** with TSL:

| Slot | Contents |
| --- | --- |
| `position` | Object space, after skinning and instancing. |
| `color` | Base colour, vec4, including `map`. |
| `normal` | View space, including `normalMap`. |
| `ao` | Multiplies indirect light. |
| `output` | The final lit colour. |
| `roughness`, `metalness`, `emissive` | The matching material properties. |
| `clearcoat`, `clearcoatRoughness`, `clearcoatNormal` | `MeshPhysicalNodeMaterial` only. |

Each slot is a chain: a feature receives the node so far and returns the new one, so features stack.

```ts
const wetness = uniform(0); // a TSL uniform: change `.value` at runtime, no recompile
fx(material).add({
  id: 'my-wet',
  slots: {
    // Each slot receives the node so far (three's default or the previous feature's) and returns the new one.
    color: (prev) => vec4(prev.rgb.mul(mix(float(1), float(0.55), wetness)), prev.a),
    roughness: (prev) => mix(prev, float(0.08), wetness),
  },
});
```

```ts
const set = fx(material);
set.add({ id: 'grime', slots: { color: (prev) => vec4(prev.rgb.mul(fxNoise(vec2(screenUV.x, screenUV.y).mul(40)).mul(0.3).add(0.7)), prev.a) } });
console.info(set.ids(), set.slots()); // ['grime'], [['grime', ['color']]]
set.remove('grime'); // slots are rebuilt from the material's own nodes: nothing is left behind

// Material.clone() copies the composed nodes but not the feature list: carry it explicitly.
const copy = material.clone();
cloneFeatures(material, copy);
```

Rules for writing features:

- **Ids are unique per material.** Adding the same id twice is reported, and in a development build it throws
  (`IS_DEV`). Engine features use fixed ids: `flash-lights`, `silhouette-rim`, `banded-rim`, `print-cut`,
  `terrain-surface`, `grass-wind` …. `fx(m).has(id)` makes your own helpers idempotent.
- **Set the material's own nodes first.** The first `fx(material)` call records `material.colorNode` and the other
  slot nodes as the base of each chain, and every add or remove rebuilds the chains from that record. A node you
  assign directly to a slot property after that point is overwritten at the next rebuild.
- **Clones forget the feature list.** `Material.clone()` copies the composed nodes, so the clone renders with the
  features, but it does not copy the list. Without `cloneFeatures(src, dst)`, removing a feature from the clone is
  impossible and re-adding one applies it twice. `toNodeMaterial()` and `AssetLibrary` clones call
  `cloneFeatures` for you.
- **Use the shared TSL helpers.** `fxNoise(vec2)` and `fxHash(vec2)` are emitted once per shader.
- **Inspect features in the debug view.** `registry` holds every material with features, and the setting
  `view: 'shader features'` lists them.
- **Features cost compile time, not frame time, when you change them.** Each add or remove sets
  `material.needsUpdate`, so the material compiles again. Change values through uniforms instead of adding and
  removing features.

### 2.7 Custom post effects

`addPostEffect(id, effect, order)` appends a TSL stage to the **finished, display-referred** image: after tone
mapping, output transform, grade, anti-aliasing and lens, right before the canvas. Effects run in ascending `order`,
ties in insertion order. Adding or removing an effect rebuilds the chain on the next frame.

```ts
const damage = uniform(0);

// A red vignette that grows with `damage`, applied in linear light.
const hurt: PostEffect = (input, ctx) => {
  const lin = ctx.toLinear(input.rgb);
  const edge = smoothstep(0.25, 0.75, screenUV.sub(0.5).length()).mul(damage);
  return vec4(ctx.toDisplay(mix(lin, lin.mul(vec4(1.0, 0.25, 0.2, 1).rgb), edge)), 1);
};
pipeline.addPostEffect('hurt', hurt, /* order */ 10);

// An effect that reads the image at other UVs needs a texture: ctx.toTexture() reuses the AA output when it is one,
// else makes a render-to-texture copy owned by the chain (one extra full-screen pass).
pipeline.addPostEffect('wobble', (input, ctx) => {
  const tex = ctx.toTexture(input);
  const uv = screenUV.add(vec2(screenUV.y.mul(40).sin().mul(0.002), 0));
  return tex.sample(uv);
}, 20);

console.info(pipeline.postEffectIds); // ['hurt', 'wobble']
pipeline.removePostEffect('wobble');
```

`ctx` (`PostEffectContext`) provides:

- `renderer`, `scene`, `camera`, `settings` and `isWebGPU`.
- `sceneColor`: the raw linear HDR scene pass, for masks and glow sources.
- `toTexture(node)`: a sampleable texture of `node`.
- `toLinear` / `toDisplay`: these invert and re-apply **only the sRGB output transfer**, not the tone curve. An
  effect that grades in linear light should therefore run with `toneMap: 'none'`.
- `own(disposable)`: registers a resource to be freed with the chain.

`BroadcastPost` (§2.9) is a complete example. Sign Off runs it with `toneMap: 'none'` and `hdrClamp: 64`, so the
scene's full HDR range reaches the broadcast bloom.

You can unit-test the ordering and composition in Node with `PostEffectStack`, as
`tests/gamePipelineEffects.test.ts` does. The graph itself needs a GPU; the smoke test covers it (§11).

### 2.8 GPU limits: 16 samplers, 8 vertex buffers

The two WebGPU limits that games run into, and how to stay within them:

| Limit | Guaranteed default | How the engine stays inside it |
| --- | --- | --- |
| Sampled textures / samplers per shader stage | 16 | `createGpuRenderer` requests up to 32 where the adapter allows. The game-path materials of Curbside, Exo Genesis and Tethered are compiled in tests and kept within 16 (some within 8 or 12). Render Lab's Ultra configuration is designed to use the negotiated headroom. `pipeline.info.stageBindingLimit` reports the real number; `GamePipeline` and `GameSky` do not adapt to it themselves, so cap point-light shadows and texture layers yourself. |
| Vertex buffers per render pipeline | 8 | Per-instance and per-vertex extras are interleaved into **one** buffer: `TrafficSystem` per-instance car state, `VehicleGlbLibrary` part tags, character data read from a data texture by `instanceIndex`. |

How vertex buffers add up: every non-interleaved `BufferAttribute` is one buffer. An `InstancedMesh` adds one for
`instanceMatrix` and one more for `instanceColor`. A plain textured instanced mesh with colours (position, normal,
uv, matrix, colour) therefore uses 5 already. Pack your extras into one buffer:

```ts
// Four per-instance floats in ONE vertex buffer instead of four (WebGPU: at most 8 vertex buffers per pipeline;
// position/normal/uv, instanceMatrix and instanceColor already use 5).
const state = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 4), 4, 1).setUsage(THREE.DynamicDrawUsage);
geometry.setAttribute('aBrake', new THREE.InterleavedBufferAttribute(state, 1, 0));
geometry.setAttribute('aSiren', new THREE.InterleavedBufferAttribute(state, 1, 1));
geometry.setAttribute('aSteer', new THREE.InterleavedBufferAttribute(state, 1, 2));
geometry.setAttribute('aLight', new THREE.InterleavedBufferAttribute(state, 1, 3));
return new THREE.InstancedMesh(geometry, material, count);
```

Textures add up just as fast: shadow maps, the cloud-shadow map, IBL, PBR layers and data textures all count
against the 16. Over the limit, pipeline creation fails on strict GPUs only, so it can pass on your desktop and fail
on a user's. Check in a Node test. `tests/fixtures/nodeShaders.ts` builds a material to WGSL and GLSL exactly as the
renderer would, including instancing, attributes, lights and shadows:

```ts
/** In a Vitest test (Node, no GPU): build the material to WGSL and GLSL and count what it binds. */
export function shaderLimitCheck(mesh: THREE.Mesh, scene: THREE.Scene, camera: THREE.Camera) {
  compileNodeMaterial(mesh, scene, camera, 'glsl'); // throws on TSL errors for the WebGL 2 backend
  const wgsl = compileNodeMaterial(mesh, scene, camera, 'wgsl');
  return {
    buffers: vertexBufferCount(mesh), // expect ≤ 8
    vertexInputs: wgslVertexInputs(wgsl.vertex), // @location inputs (WebGPU default limit 16)
    fragmentTextures: wgslTextureBindings(wgsl.fragment), // expect ≤ 16 (the default per-stage limit)
  };
}
```

`tests/curbsideNodeMaterials.test.ts` and `tests/exogenesisNodeMaterials.test.ts` use this pattern for real scenes,
with a lit scene that includes a shadow-casting sun. Node compilation does not cover driver-side pipeline validation;
the smoke test does (§11).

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

---

## 3. Core runtime

### 3.1 `EngineLoop` and render interpolation

`EngineLoop` runs the simulation at a fixed step and renders at the display rate. Each frame it passes `alpha`, the
fraction of a step accumulated since the last fixed step. To keep the loop from falling further and further behind,
it clamps long frames (`maxFrameDt`) and caps substeps (`maxSubSteps`); when it drops steps it keeps the fractional
remainder, so `alpha` does not jump back.

```ts
const loop = new EngineLoop({
  fixedStep: 1 / 60, // simulation step, s
  maxFrameDt: 0.1, // longer frames are clamped (tab switch)
  maxSubSteps: 5, // spiral-of-death guard
  onFixedUpdate(dt) {
    world.fixedUpdate(dt); // physics, AI, timers
  },
  onRender(dt, alpha, emaMs) {
    car.interpolate(alpha);
    boat.interpolate(alpha);
    world.renderUpdate(dt, alpha);
    sky.update(camera.position, dt);
    pipeline.render(dt);
  },
});
loop.start();
```

`loop.step(nowMs)` advances one frame by hand, for deterministic tests and benchmarks.

`VehicleActor`, `BoatActor` and `CharacterActor` keep the pose from the start and the end of their latest fixed step.
`interpolate(alpha)` places the `group` between the two and updates `renderPosition` and `renderYaw`. Feed cameras
and render-rate effects from `renderPosition`/`renderYaw`, never from the simulation `position`. Otherwise a frame
that runs 0 or 2 steps judders. After a teleport, call `resetInterpolation()`:

```ts
car.position.set(10, 0, 10);
car.yaw = Math.PI / 2;
car.resetInterpolation(); // otherwise the jump is smeared across one rendered frame
```

Your own actors can use `InterpolatedPose`:

- `capturePrevious()` at the start of each fixed step.
- `commit(pos, quat, yaw)` at its end.
- `apply(object, alpha)` once per rendered frame.
- `snap()` after a teleport.

`lerpAngle` interpolates angles along the shortest arc.

### 3.2 `GameWorld` (ECS)

```ts
interface Health { current: number; max: number }
const Health = defineComponent<Health>('health');
const Position = defineComponent<{ x: number; z: number }>('position');

const world = new GameWorld();
const player = world.createEntity();
world.addComponent(player, Position, { x: 0, z: 0 });
world.addComponent(player, Health, { current: 60, max: 100 });

const scratch: number[] = []; // reused by queryInto: no per-frame allocation
const regen: GameSystem = {
  name: 'regen',
  fixedUpdate(dt, w) {
    // Typed payload, no casts; `also` filters to entities that have Position too.
    w.each(Health, (_id, hp) => { hp.current = Math.min(hp.max, hp.current + 2 * dt); }, [Position]);
    for (const id of w.queryInto([Health, Position], scratch)) {
      if (w.getComponent(id, Health)!.current <= 0) w.destroyEntity(id);
    }
  },
};
world.addSystem(regen);
```

Notes on the API:

- **Systems need a unique `name`.** Their hooks are `fixedUpdate(dt, world)` and
  `renderUpdate(dt, alpha, world)`; the world comes last. `removeSystem(name)` disposes the system.
- **Queries:** `query()` allocates a new array. `queryInto()` and `each()` do not.
- **Deleting inside `each()` is safe** for the visited entity: `destroyEntity` and `removeComponent` work.
- **String keys work but are untyped.** `addComponent(id, 'hp', …)` still compiles; `defineComponent` keys carry
  the payload type.
- **`dispose()`** disposes the systems in reverse registration order.

### 3.3 `SceneManager`

`SceneManager<Ctx>` manages the game's scenes (states):

- **One scene is active at a time.** The old scene's `onExit` always runs before the new scene's `onEnter`.
- **A failing `onEnter` leaves no half-active scene.** The scene's own `onExit` runs, no scene is active, and the
  error is rethrown.
- **Re-entrant calls are queued.** `switchTo` or `back` called from inside a hook runs after the current transition
  finishes.

```ts
const scenes = new SceneManager<Ctx>(ctx);
const menu: GameScene<Ctx> = {
  id: 'menu',
  onEnter(c) { c.scene.background = new THREE.Color(0x101820); },
  onExit(c) { c.scene.background = null; },
};
const match: GameScene<Ctx> = {
  id: 'match',
  // Runs while 'menu' is still active; an abort means a newer transition superseded this one.
  async load(c, signal) {
    await c.assets.loadManifest('./assets/models/', ['arena', 'bot']);
    if (signal.aborted) return;
  },
  onEnter(c) { const arena = c.assets.clone('arena'); if (arena) c.scene.add(arena); },
  onFixedUpdate(dt) { void dt; },
  onExit() { /* remove what onEnter added */ },
};
scenes.register(menu).register(match);
scenes.switchTo('menu');
await scenes.transitionTo('match'); // resolves null if superseded; rejects (menu stays) if load() throws
scenes.back(); // history: back to 'menu'
```

Drive the active scene from the loop with `scenes.fixedUpdate(dt)` and `scenes.renderUpdate(dt, alpha)`.
`dispose()` exits the active scene and then calls every scene's optional `dispose(ctx)`.

### 3.4 `EventBus`, `SaveStore`, `SeededRandom`

```ts
type GameEvents = { hit: { targetId: number; damage: number }; checkpoint: { gate: number; time: number } };
const bus = new EventBus<GameEvents>();
const off = bus.on('hit', ({ targetId, damage }) => console.info(targetId, damage));
bus.once('checkpoint', ({ gate }) => console.info('first gate', gate));
bus.emit('hit', { targetId: 4, damage: 35 });
off();
```

`SaveStore` wraps `localStorage` with an in-memory fallback, for Node or private browsing. Its behaviour:

- **Copies in and out.** Data is deep-copied both ways, so callers can never mutate the cache or the defaults.
- **Per-field validation.** Each loaded field is checked against the type of its default; a field of the wrong type
  falls back to the default.
- **Migration.** A version change runs `migrate(old, fromVersion)`. Without it, or when it returns `null`, the save
  resets.
- **Reported write failures.** Failed writes show up in `persisted` / `lastError`.

```ts
// v2 renamed `best` to `bestLap`: migrate v1 saves instead of resetting them.
const store = new SaveStore('my-game', 2, { bestLap: 999, unlocked: [] as number[] }, {
  migrate: (old, fromVersion) => (fromVersion === 1 ? { bestLap: Number(old.best ?? 999) } : null),
});
const data = store.data; // deep copy; mutating it does not touch the store
data.unlocked.push(3);
store.save({ unlocked: data.unlocked, bestLap: 41.7 });
if (!store.persisted) console.warn('save failed', store.lastError); // quota / private mode
```

`SeededRandom` is a mulberry32 generator: the same seed gives the same sequence on every platform. It is not
cryptographically secure. Pass it where a system accepts an RNG: `DebrisSystem({ rng })`,
`TrafficSystem(…, { rng: () => r.next() })`, `SidewalkCrowdSim(…, { rng })`, `MusicDirector(…, { rng })`. Then a
fixed-step simulation is reproducible.

```ts
const rng = new SeededRandom(1234);
const spread = rng.range(-0.02, 0.02);
const debrisRng = rng.fork(7); // independent child stream, same for the same parent state + seed
const saved = rng.getState();
const a = rng.next();
rng.setState(saved);
console.assert(rng.next() === a); // replayable
```

### 3.5 Input: `ActionInput`, `VirtualController`, `InputManager`, `TouchControls`

`InputManager` tracks keys by **physical code** (`KeyboardEvent.code`), so WASD keeps working on AZERTY and Dvorak
layouts, and a key released while Shift is held is still released. `isDown` and `consumeEdge` accept a code
(`'KeyW'`, `'Space'`, `'ShiftLeft'`) or a legacy name (`'w'`, `' '`, `'shift'`, `'arrowup'`); legacy names map to
the US-layout codes. It also handles:

- **Mouse buttons**, including chorded presses that arrive as `pointermove`.
- **Interruptions.** Window blur and tab hide release every key and button (`releaseAll()`). `pointercancel` and
  lost pointer capture end a mouse drag.
- **Gamepad.** The sticks use a radial deadzone, and right-stick look is scaled by `dt`.

```ts
const input = new InputManager();
input.attach(canvas);
const snap = input.poll(dt); // dt scales gamepad look
if (input.consumeEdge('KeyR')) console.info('reload'); // physical key code…
if (input.isDown('shift')) console.info('sprint'); // …or a legacy name ('shift' = ShiftLeft | ShiftRight)

const touch = new TouchControls(
  [
    { id: 'fire', label: 'Fire', hold: true, accent: true },
    { id: 'jump', label: 'Jump', hold: true },
    { id: 'cam', label: 'Cam', onPress: toggleCamera },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 20 },
);
const moveX = THREE.MathUtils.clamp(snap.moveX + touch.state.moveX, -1, 1);
const firing = !!touch.state.holds.fire;
```

`poll()` returns the following and then resets the look and zoom deltas, so call it once per frame:

- `moveX`, `moveY`, `lookX`, `lookY`, `zoomDelta`.
- `jump`, `boost`, `handbrake`, `ads`.
- The edge flags `interactPressed` (E), `ragdollPressed` (F), `gustPressed` (G) and `cameraTogglePressed` (V).

`requestPointerLock()` and `exitPointerLock()` are for first-person games. A `TouchActionDef` with `aimStick: true`
turns that button into a twin-stick aim pad (`state.aimX`, `state.aimY`, `state.aimActive`).

#### The virtual-controller system (`src/input`)

`InputManager` and `TouchControls` stay for simple games. For a full phone-and-pad control scheme the engine ships
Original Curbside's control system, generalised (the Curbside demo uses it: `examples/curbside-city/controls/`):

- **`ActionInput<Hold, Press>`** — the per-device action layer. A game declares its held actions, its press actions
  and the default bindings (`ActionBindings`: keyboard codes, mouse buttons and wheel, `PAD.*` gamepad buttons, each
  optionally only in a *context* such as `'foot'` / `'car'`). Every device writes its own `ControlSource`
  (`keyboard`, `mouse`, `touch`, `gamepad`); reads merge them: `readVehicle(car, dt)` (strongest steer / throttle,
  any handbrake; the touch stick as point-to-steer when `steering === 'point'`), `readMove()` (the most-deflected
  vector, any sprint), `readAim()` (touch aim stick, right stick, or the mouse — whose `mouse.aimX/aimY` the game
  writes with `aimToward` / `groundUnderCursor`), `isHeld(h)`. Presses are counters consumed once (`consume`,
  `consumeOnce`); auto-repeat never counts. `lastDevice` follows the device in use (a drifting stick doesn't steal
  it); `consumeNav()` gives menu commands (`NavCommand`) from keys and the D-pad / left stick with hold-to-repeat. `resetAll()`
  (blur, pause, resume) forgets everything held and runs reset hooks; keys still held must be pressed afresh.
  `setContext()` + `resetContextActions()` on a foot ↔ car switch drop pending presses and make held action keys and
  buttons need a fresh press (Space as handbrake must not become gunfire).
- **`VirtualController`** — the touch layer over the canvas, written into `input.touch`: a floating move stick under
  the thumb (walk with continuous walk → run via `footScale`, or drive: classic steer with expo plus the shaped
  direction for point-to-steer), an aim stick (twin-stick fire past `fireAt`, tap to fire, with a throwable
  `setAimMode(armed, true)` the release throws once), a pedal pad (one element tracking every finger: slide
  GAS ↔ BRAKE, the GAS + HAND band presses both), buttons (`press` counters, `hold`s, optional `dragAim`), modes,
  left-handed mirroring (`setLeftHanded`, mirrored to `body[data-hand]` for the HUD), safe-area insets, pointer
  capture with `pointercancel` / `lostpointercapture`, and haptics. `reset()` releases everything; a thumb still down
  takes its stick back when it moves. A finger whose release never reaches the page (a system gesture, an alert) is
  noticed at the next touch anywhere, by the browser's own list of fingers, and lets go of what it held; one that
  only rests keeps its control. A stick comes up under the thumb and at rest
  (within 0.6 of its radius of the screen's edge it is held in, so there is room to push that way). Over the controller's buttons, and over your own where `avoid: () => document.querySelectorAll('…')` names
  them, it has the class `over` and is drawn fainter. The pedals are read out to the glass beside and below them,
  up to 72 px past the pad, if your skin lets those touches reach it (as the default skin does: a `::before` with a
  negative `inset`). The layout and look are CSS
  (`installControllerSkin(css)`); the engine's `DEFAULT_CONTROLLER_SKIN` is neutral (six `vc-slot-*` button spots), a game ships its own. The layer covers the whole
  screen at `z-index: 10`: put your own buttons above it, and where a drag should still reach the canvas (a free
  camera), add `.touch-layer { pointer-events: none } .stick-zone, .pedal-pad { pointer-events: auto }`.
- **Pure helpers** (unit-testable, the same numbers as Curbside): `shapeStick`, `shapeAxis`, `followThumb`,
  `clampToRect`, `footScale`; `directionalControls` (point-to-steer over the arcade `VehicleState`: lifts for sharp
  turns, brakes into corners, three-point turns, backs off a wall); `pedalsAt`, `chordBetween`; `aimToward`,
  `approachAngle`, `groundUnderCursor`.
- **`TuningRegistry`** — named values with defaults, ranges and steps, clamped and snapped, persisted under a
  game-chosen key (only the changed ones), applied only while `setEnabled(true)` (a debug overlay), with `changed()` /
  `summary()` to report the numbers to bake in. `createTouchTuning(key)` builds one from `TOUCH_TUNING_SPECS` (stick
  and aim radius, deadzones, steer gain / expo, pedal reach and size); `createTuningPanel()` is a −/+ sheet for it.
- `Haptics` (gamepad rumble, Android vibrate, the iOS 18 switch tick from inside a touch), `blockBrowserGestures`
  (pinch, double-tap zoom, callouts), `safeInsets`, `padLines` (gamepad readout).
- **Buttons under a second thumb.** A browser sends `click` only for a lone finger. Bind HUD buttons with `onTap`, or
  call `delegateTaps(root)` once for a page that already uses `click`. Both time a tap by the browser's own stamps
  (`eventTime`), so a slow frame doesn't turn it into a long press.
- **What counts as a press.** A `<button>` bound with either fires when the finger lifts on or near it, however the thumb
  rolled and however long it stayed, as a phone's own buttons do. In a list that scrolls, a push up or down is a scroll.
  Anything else (a map's canvas) takes only a short, still tap. For a button on the driving display pass
  `onTap(el, fn, { hud: true, press: () => haptics.touch(true) })`: it answers 12 px beside itself (`--tap-reach`, or
  `--tap-top` … `--tap-left`, in CSS), the nearer of two wins, the phone's own gestures are kept off it, a short press
  the phone takes away still counts, and a finger that lands beside it and rolls on to it presses it. A thumb that goes
  down beside it and pushes away, or is still there after 600 ms, gets the stick. An element with `overflow: hidden`
  clips what it answers beside itself. `press` runs as the finger goes down. Every pressed control has the class
  `tap-pressed`, at once and for at least 120 ms: style that rather than `:active`, which iOS may not show.
  `tapCounts()` has each control's presses, and those that did nothing by why.

```ts
type Hold = 'fire' | 'handbrake' | 'sprint' | 'boost';
type Press = 'shoot' | 'use' | 'pause';
const input = new ActionInput<Hold, Press>(
  {
    holds: ['fire', 'handbrake', 'sprint', 'boost'],
    presses: ['shoot', 'use', 'pause'],
    keyboard: {
      up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
      bindings: [
        { codes: ['Space'], hold: 'handbrake' },
        { codes: ['Space'], hold: 'fire', press: 'shoot', context: 'foot' }, // Space fires only on foot
        { codes: ['ShiftLeft', 'ShiftRight'], hold: ['sprint', 'boost'] },
        { codes: ['KeyE'], press: 'use' },
        { codes: ['Escape'], press: 'pause' },
      ],
      contextResetKeys: ['Space'],
    },
    mouse: { primary: { press: 'shoot', hold: 'fire' } },
    gamepad: { buttons: [{ button: PAD.A, hold: ['handbrake', 'sprint'], nav: 'confirm' }, { button: PAD.X, hold: 'fire', press: 'shoot' }] },
    vehicle: { handbrake: 'handbrake', boost: 'boost' },
    move: { sprint: 'sprint' },
  },
  window,
  { tuning: tune.values, context: 'foot' }, // tune = createTouchTuning('mygame.tune', localStorage)
);
const pad = new VirtualController<Hold, Press>({
  root: document.body, out: input.touch, tuning: tune, modes: ['foot', 'car'],
  stick: { roles: { foot: 'walk', car: 'drive' }, walk: { walkSpeed: 2.4, runSpeed: 6, sprint: 'sprint' } },
  aim: { modes: ['foot'], tapPress: 'shoot' },
  pedals: { modes: ['car'], hand: 'handbrake', gas: { label: 'GAS', icon: '' }, brake: { label: 'BRAKE', icon: '' }, handPedal: { label: 'HAND', icon: '' } },
  buttons: [{ id: 'fire', className: 'vc-slot-1', html: '<b>FIRE</b>', modes: ['foot'], press: 'shoot', hold: 'fire' }],
});
input.addResetHook(() => pad.reset());
// Per frame / step: input.pollGamepad(); input.readVehicle(car, dt); input.readMove(); input.readAim(); input.consume('use')
```

The full sample is `virtualControllerSample` in `examples/_docs/guideSamples.ts`. Curbside's own bindings
(`CURBSIDE_BINDINGS`, `CurbsideInput` with the original's `consumePunch` / `consumeCycle` / … API) and pad
(`mountCurbsidePad`) are in `examples/curbside-city/controls/`; `tests/controls*.test.ts` are the original's tests.

### 3.6 `GameCameraRig`

`GameCameraRig` has four modes: `'chase'`, `'thirdPerson'`, `'firstPerson'` and `'orbit'`. It provides:

- **Spring-damped follow**, with terrain clearance through the optional `heightAt` passed to the constructor.
- **Speed-dependent FOV**, plus an aim-down-sights FOV.
- **Trauma shake** through `addShake(amount)`.

Call `rig.update(dt, target, lookX, lookY, zoomDelta)` each rendered frame. `target` is a `CameraTargetState` built
from the **interpolated** pose (§3.1): `position`, `yaw`, `speed`, plus the optional `eyeHeight`, `cockpitForward`
and `ads`.

---

## 4. World and environment

### 4.1 Terrain, water, wind, foliage, weather

These systems take the inputs `GameSky` produces (`sunDir`, `sunColor`, `night`, `skyZenith`, `skyHorizon`). Wire
them once, then update them every frame:

```ts
const heightAt = (x: number, z: number) => Math.sin(x * 0.03) * Math.cos(z * 0.03) * 3 - 1;
const wind = new WindField();
const terrain = new TerrainSystem(scene, { size: 420, segments: 192, waterLevel: 0, heightAt });
const water = new WaterSurface(scene, { size: 96, segments: 96, waterLevel: 0, center: [36, 28], heightAt });
const foliage = new FoliageSystem(scene, wind, { heightAt, waterLevel: 0, treeCount: 280, grassCount: 4000, exclude: (x, z) => Math.hypot(x - 36, z - 28) < 34 });
const weather = new WeatherSystem(scene, 520, 380);
const particles = new ParticleSystem(scene, 420, 420);
const decals = new DecalSystem(scene, 320);
sky.clouds?.injectCloudShadows(terrain.material);
pipeline.hideFromPrePass(decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
water.hideInReflection(foliage.grassMesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
weather.setMode('rain');

// Each frame (dt, time):
wind.update(dt);
weather.update(dt, camera.position, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
terrain.setWetness(weather.wetness);
terrain.setSnowCover(weather.snowCover);
sky.rain = weather.rainIntensity;
sky.wind = wind.strength;
foliage.setLighting(sky.sunDir, sky.sunColor, sky.night);
water.update(time, wind.strength, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog, weather.rainIntensity);
particles.update(dt, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
decals.update(dt);
```

**`TerrainSystem`** is one mesh with a `'terrain-surface'` feature: biome vertex colours, hex-tiled grain (3 taps),
wet shore, rain puddles, snow cover and Kaplanyan specular AA. `normalAt(x, z)` gives the surface normal for placing
decals.

**`WaterSurface`** is a planar Gerstner lake:

- **Shared wave table.** CPU and GPU evaluate one table, `GERSTNER_WAVES`, through `evalGerstner` with
  `NUMBER_WAVE_MATH` and `NODE_WAVE_MATH` respectively. `waveHeightAt(x, z, t, wind)` therefore matches the drawn
  surface, and `BoatActor` uses it for buoyancy.
- **Mirror reflection.** By default the scene is rendered a second time into a half-resolution target
  (`reflectionScale` 0.5). Use `hideInReflection(...)` for things that should not appear in it, and
  `reflections: false` to reflect the sky colours only.
- **Shoreline.** Passing `heightAt` bakes a depth map, which gives shallow-water tint and shore foam.

**`WindField`** holds a direction, a strength and radial gusts (`triggerGust(x, z, amplitude)`). Its `uniforms` feed
the foliage features. `sampleAt(x, z)` returns the wind vector for CPU code.

**`FoliageSystem(scene, wind, opts)`** draws instanced conifers (trunks and crowns) and grass. Wind sway is computed
on the GPU from per-instance roots. It exposes `treeColliders` (`[x, z, r][]`) for `CollisionWorld`.

**`WeatherSystem`** has the modes `'clear' | 'rain' | 'storm' | 'snow'` and ramps between them;
`setMode(m, instant)` skips the ramp. It draws instanced rain streaks and snow sprites, and exposes `rainIntensity`,
`snowIntensity`, `wetness`, `snowCover` and `lightningFlash` for the other systems.

**Colours and extent.** `TerrainSystem` takes a `palette` (`bed`, `shore`, `grass`, `meadow`, `rock`, `snow`), a
`snowLine` (`[from, to]` metres above the water, or `null`), `rockAt(x, z)` (0–1 bare rock where slope alone gives none:
a breakwater, a skerry) and a `floor`: cells wholly below that height are left out, so a seabed nobody sees costs no
triangles. With `swash: true` waves run up the shore: call `terrain.setShoreSwash(time, strength)` each frame, from 0 (still)
to 1.5 (heavy surf). `new WeatherSystem(scene, drops, flakes, { rainStyle: 'fine' })` draws shorter, thinner streaks of
varied brightness for rain at eye height; use two or three times the drops.

For an open sea, use `CrestOcean` (§2.9), or `StormSea` when the weather should change during play and a boat sails on
it (below). For woods on a bigger scale than `FoliageSystem`, use `buildBiomeSystem`
([WEBGPU_MODULES.md](WEBGPU_MODULES.md#biomes-hyper-foliage)). For the Render Lab lake with wake simulation and an underwater view, use
`buildCrestWater(world, …)`.

#### An open sea and a boat

`StormSea` is one draw from the camera to the horizon, with a single `state` from calm (0) to storm (1). Its `sample`
and `heightAt` give physics the surface that is drawn (any `HullWater`, an object with `heightAt(x, z)`, will do for a
hull). `FoamField` holds the foam that boats leave, and `BuoyantHull` (`fresnel-engine/vehicles`) floats, planes, slams
and turns on it.

```ts
import { FoamField, StormSea } from 'fresnel-engine/webgpu';
import { BuoyantHull, LIFEBOAT_HULL } from 'fresnel-engine/vehicles';

const foam = new FoamField({ span: 170 });
const sea = new StormSea({ windAngle: -38, depthAt: (x, z) => -heightAt(x, z) });
scene.add(sea.createMesh({ foam }));
const hull = new BuoyantHull(LIFEBOAT_HULL);
hull.place(0, sea.heightAt(0, 0), 0, 0);

// Each fixed step.
sea.state = stormStrength; // ease this over seconds
sea.time += dt;
hull.update(dt, { throttle, steer, boost }, sea, { x: windX, z: windZ });
foam.wake({ x: hull.position.x, z: hull.position.z, yaw: hull.yaw, speed: hull.speed, length: 9.4, beam: 3.3 }, dt);
if (hull.slam) splash(hull.slam);

// Each frame.
hull.interpolate(alpha);
boat.position.copy(hull.renderPosition);
boat.quaternion.copy(hull.renderQuaternion);
sea.setLighting({ sunDir: sky.lightDir, sunColor, horizon: sky.skyHorizon, zenith: sky.skyZenith });
sea.update(0, camera.position);
foam.update(dt, boat.position.x, boat.position.z);
```

`depthAt` and `shelterAt` bend the sea to a coast: waves flatten in the shallows and behind a breakwater, and surf runs
along the shore. Take contacts from any collision system and hand them to `hull.push(nx, nz, depth)`, which returns the
speed of the hit. At night, `sea.setSpot(0 | 1, …)` lights the water with a searchlight or a lighthouse and
`sea.setLamps(…)` mirrors a few lamps in it. Far water fades into the sky's horizon; `sea.setFog(color)` gives it another
colour. To hide the line where a stormy sea meets the sky, create the pipeline with `settings: { horizonHaze: true }`
and set `sky.horizonHaze` (0 to 1) and `sky.horizonHazeColor`.

For short waves worked out on the graphics card, waves that break on a beach, a wake that lifts the water, and a camera
that goes under, see [Open water](roadmap/open-water.md) (experimental, built on `StormSea`).

For a town by the sea, where people stand at the water's edge, `StormSea` takes these options as well. Left out, the
sea looks and costs as before.

- `softShore: true`: the edge runs up the sand and drains back, and the sand shows through the first half metre. It
  needs a seabed drawn under it. `clipLand: true` drops the sea under the land, for a camera that can go below it.
- `waveScale`, `surfScale`, `facetScale`: lower waves for a lake, a narrower band of surf, finer ripples for a low camera.
- `collarAt(x, z)`: 0 to 1, foam round what stands in the water. `deckMaskAt(x, z)`: 0 under a road that lies close to
  the water, so that no wave comes through it.
- `sea.setFogRange({ near, far, away, toward, sunXZ })` follows a `THREE.Fog` and the sky's edge, `sea.setLevelOffset(y)`
  a world that moves up and down (`WorldLift`), `sea.setStormSurge(m)` sends the wash further up a beach,
  `sea.setSurfaceTone(reflection, foam)` dims both at night, and `sea.setFoam(field)` changes the foam field in play.

`WaterWakes` covers whatever else gets wet: cars at the water's edge, hulls, swimmers, buoys. You give it the depth
of the water and a list of bodies; it lays the foam (its `field` is a `FoamField`) and throws the spray to you. Where
`depth` is 0 nothing happens, so a car with two wheels in the sea sprays on that side only.

```ts
import { WaterWakes } from 'fresnel-engine/webgpu';

const wakes = new WaterWakes({
  depth: (x, z) => Math.max(0, -heightAt(x, z)),
  spray: (d) => particles.emit({ ...d, gravity: -9.8, sizeStart: d.size, sizeEnd: d.size + d.grow, rgb: daylight }),
  splash: (x, z, strength) => playSplash(x, z, strength),
});
// Each frame: every body in or near the water, by name.
wakes.step(dt, player.x, player.z, [{ id: 'car', kind: 'wheels', x, z, yaw, vx, vz, length: 4.5, beam: 1.9 }]);
```

The water's shader reads `wakes.field.texture`: red is how much foam lies there, green how much air is under it.

### 4.2 Cities

> **7.0 Split Note:** Urban city builders (`CityBuilder`, `MapCityBuilder`, `PropInstancer`, `urbanTextures`, `worldLight`, `lampField`, `poles`, `knockables`, `breaches`) moved to the **`fresnel-engine/urban`** kit in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

**`CityBuilder(scene, graph, { cols, rows, spacing, collisionWorld })`** builds a procedural grid city with 5
districts, signals, lamps and neon. **`MapCityBuilder(scene, mapJson, collision, { districtStyles, lotWallPalette })`**
builds a city 1:1 from a JSON map (`CityMapFile`: road nodes/edges, areas, surfaces, lots, props). It creates its own
`RoadGraph` and `AreaMap`, and a `PropInstancer` that batches props by type. Both use node materials with wet asphalt
and ground AO, and both are updated with `update(simTime, wetness, night)`.

The procedural PBR texture generators (`createAsphaltPbrMaps`, `createFacadePbrMaps`, … ,
`createAlienRegolithPbr`) build textures on a canvas at load time; they need no asset files.

`examples/curbside-city/` is the reference. It covers seven maps (`?map=`), district styles in `mapStyle.ts`, and
traffic and crowd profiles.

#### Hills under a flat game

`WorldLift` (`fresnel-engine/urban`) draws a flat world as land in relief. Traffic, crowds and physics stay on their
plane; every vertex of the scene is raised by the land's height at its own x and z, so what is on the land rides it.

```ts
const lift = new WorldLift({ minX: -500, minZ: -500, cell: 4, cols: 251, rows: 251, heights });
lift.install(scene, renderer);                       // before anything in the scene is compiled
lift.asGround(groundMaterial);
const ground = new THREE.Mesh(liftedGroundGeometry(), groundMaterial);
ground.frustumCulled = false;
scene.add(ground);

const flat = cullOn(lift);                           // culling follows the land while this scene draws
lift.release(camera);                                // each frame, before the game moves its camera
lift.focus(player.x, player.z);                      // each frame: the land here is drawn at 0
lift.carry(camera);                                  // the camera climbs with it, and stays out of the hillside
renderer.render(scene, camera);
flat();
```

`height(x, z)` and `slope(x, z, dx, dz)` read the land for physics, and `at(x, z)` says where a thing there is drawn,
for labels on screen. Pass `ground` as well where a bridge leaves the land below it. A material opts out with
`userData.unlifted`. Only corners are raised, so pass long flat geometry such as a street through
`lift.drape(geometry)`: it cuts the triangles until they lie on the land. A box on a slope leans with it, unless its
material says where it stands: `userData.standsAt`, a node with the x and z of its foot. Trees do this already. Limit:
one road can't cross over another. Curbside's Northpass is the reference (`island/terrain.ts`).

### 4.3 Wildlife

> **7.0 Split Note:** Urban/coastal fauna (`DogPackSystem`, `SeagullFlockSystem`, `OffshorePredatorSystem`, `WildlifeHerdSystem`) moved to **`fresnel-engine/urban`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

`DogPackSystem`, `SeagullFlockSystem`, `OffshorePredatorSystem` and `WildlifeHerdSystem` are instanced ambient
fauna. The species data comes from your game: `WildlifeHerdSystem(scene, graph, enabled, { species })` takes
`WildlifeSpeciesDef[]`. Curbside's species table is in `examples/curbside-city/wildlifeProfile.ts`. Set the predator's
`lead` to swim it somewhere yourself, and give the gulls' `update` a `startled(x, z)` to have a bang send them up.

### 4.4 Particles, decals, sprites

```ts
particles.burst({ x, y, z, count: 16, colorStart: 0xffd26a, colorEnd: 0xff5a1a, additive: true });
const n = terrain.normalAt(x, z);
decals.spawn({ kind: 'scorch', x, y: y + 0.02, z, nx: n.x, ny: n.y, nz: n.z, width: 3, life: 24 });

// THREE.Points draw 1 px wide on WebGPU: use world-sized sprites instead.
const embers = new PointSpriteCloud(64, { color: 0xffb347, size: 0.09, additive: true, glow: true });
embers.positions.set([x, y + 1, z], 0);
embers.count = 1;
embers.commit();
scene.add(embers.mesh);
```

`ParticleSystem` uses two instanced batches, soft and glow. Particles are simulated on the CPU and billboarded in the
vertex shader. Presets: `emitTireSmoke`, `emitNitroFlame`, `emitWaterSpray`. `DecalSystem` is one instanced batch
whose decals fade out over their `life`. All three are transparent: pass their meshes to `hideFromPrePass`.

`GlowSprites` draws every halo, beam and light pool of a frame in one additive batch. Fill it anew each frame:

```ts
const glows = new GlowSprites(256);
scene.add(glows.mesh);
// Each frame: shapes are GLOW.disc, cone, ring, chevron, bar, beam and search.
glows.setEye(camera.position.x, camera.position.y, camera.position.z);
glows.begin();
glows.addFlat(x, 0.05, z, 0, 4, 4, 1, 0.6, 0.25, GLOW.disc); // a pool of light on the ground
glows.end();
```

`LensFlares` is what a strong light does to the camera: a soft glow with a few uneven rays, a thin streak for
headlights, and for the strongest a few faint reflections. Any number of lights share one draw. Offer every light each
frame; the strongest are drawn, and none of them pops in or out:

```ts
const flares = new LensFlares({ tier: pipeline.tier });
pipeline.setLateLayer(flares); // before prewarm()
// Each frame, before pipeline.render():
flares.begin();
flares.offer({ key: 'sun', kind: FLARES.sun, far: true, x: sun.x, y: sun.y, z: sun.z, level: clearSky, r: 1, g: 0.9, b: 0.75 });
flares.offer({ key: car, kind: FLARES.headlight, x, y: 0.7, z, dx: dirX, dy: 0, dz: dirZ, level: 1, r: 1, g: 0.92, b: 0.8 });
flares.update(dt, camera);
```

- **Kinds.** `FLARES` has `sun`, `headlight`, `lamp` and `spotlight`. Each is a `FlareKind`: spread one and change what
  you like (size, glow, rays, streak, reflections, how far it carries, how wide its beam is). What you offer is a
  `FlareLight`; reuse one object for all of them, its values are read at once.
- **Hidden lights.** The GPU looks at the scene's depth round each light. A house or a car in front hides the glare in
  about 0.1 s, and a light half hidden glares half as much. `clear` is the room its own glass and body need. The volumetric
  clouds of `GameSky` count for the sun by themselves; for clouds of your own give `sky` a node. The CPU doesn't know
  which lights are hidden, so they still count among the lights drawn at once: don't offer one you know to be behind
  something.
- **Two lamps side by side.** A car's two headlights look alike from close by if you work out `flareBeam` once, from
  between them, and give it as the `level` of both, with a kind whose `beam` is null.
- **Bloom.** The heart of a glare is brighter than white, so bloom takes it up where it is on. Without bloom the glare
  gives the same impression for a fraction of a full-screen pass.
- **Settings.** `strength` is the player's, `calm` is for reduced motion, `air` for rain and mist, `exposure` for a
  grade whose exposure moves. `setCameraStrength(camera, 0)` keeps one view clean. Lights seen from high above, from
  behind their beam or from far off have no glare.
- **With other effects.** A pipeline has one late layer. Beside an `EffectsSystem`, make the flares with
  `sceneDepth: effects.sceneDepth, sceneClouds: effects.sceneClouds` and call `effects.addExtra(flares, flares.mesh)`; it then updates them for you.
- **Cost.** Two draw calls, one of them a strip of a few pixels, and the late layer's pass: a target of
  `resolutionScale` times the picture's size (half on phones) and its blend over the picture. Without other effects in
  that layer the flares bring that pass with them; it rests while no light is strong enough to glare. `FLARE_TIERS` holds
  the lights and the share of the picture their quads may cover on each quality level. Past that they shrink, the
  strongest last; lights out of sight take no room.

---

## 5. Physics, actors and combat

### 5.1 `CollisionWorld`

`CollisionWorld` is a 2D spatial hash of boxes, circles and oriented boxes. Each collider has a height
(`height`, `baseY`). It provides:

- **Movement:** wall-sliding circle resolution, and a swept variant against tunnelling.
- **Raycasts:** a 2D ray against footprints, and a 3D ray that respects collider heights.

```ts
const collision = new CollisionWorld(16); // cell size, m
collision.addBoxCenter('wall-1', 10, 0, 6, 2, 'wall', 1.2, 0); // id, cx, cz, width, depth, tag, height, baseY
collision.addCircle('pillar-1', -8, 4, 1.2, 'pillar', 5, 0);
collision.addOrientedBox('car-1', 3, 3, 2, 4.4, 0.6, 'vehicle', 1.5, 0);

const res = collision.resolveCircle(px, pz, 0.55); // wall sliding
const swept = collision.resolveSweptCircle(px, pz, res.x + 3, res.z, 0.55); // no tunnelling
const hit = collision.raycast(swept.x, swept.z, dirX, dirZ, 45);
if (hit) console.info(hit.dist, hit.normalX, hit.normalZ, hit.hitTag);
const hit3 = collision.raycast3D(px, 1.6, pz, dirX, -0.1, dirZ, 60, ['wall', 'vehicle']); // respects heights
```

Every query takes an optional `tags` filter and an optional `out` object, so it need not allocate.
`blocks(ax, ay, az, bx, by, bz, tags?, minHeight?)` only says whether anything stands on the line between two points, and
makes no objects: for sight and sound tested every frame. `minHeight` leaves out low things such as rails.

**Vertical extent.** A collider registered with `baseY` spans `[baseY, baseY + height]`, so `raycast3D` and
`resolveHitscan` pass over a 1.2 m wall like the one above. A collider registered without `baseY` keeps the legacy
window `[-2, max(12, height)]` (`LEGACY_COLLIDER_MIN_Y` / `LEGACY_COLLIDER_MAX_Y`) and blocks every shot below 12 m.
Pass `baseY` for low cover.

A ray that starts inside a collider hits at `dist = 0`.

### 5.2 Actors

> **7.0 Split Note:** `CharacterActor` (and humanoid rigs) moved to **`fresnel-engine/characters`**; `VehicleActor` and `BoatActor` moved to **`fresnel-engine/vehicles`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

```ts
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0), /* waterLevel */ 0);
const boat = new BoatActor(scene, (x, z, t, w) => water.waveHeightAt(x, z, t, w), heightAt, new THREE.Vector3(30, 0, 30), 0);
const hiker = new CharacterActor(scene, heightAt, new THREE.Vector3(4, 0, 4));

// Fixed step:
const crashed = car.update(dt, { throttle: 1, steer: 0, handbrake: false, boost: false }, sky.sunDir, sky.sunColor, sky.night, [], collision);
boat.update(dt, time, wind.strength, sky.night, { throttle: 0.6, steer: 0.1, boost: false });
hiker.update(dt, time, { moveX: 0, moveY: 1, cameraYaw: rig.yaw, sprint: false, jump: false }, collision);
if (crashed) hiker.triggerRagdoll(new THREE.Vector3(0, 0.7, 1), 9);
car.setPaintMode('retro-rally white');
```

`cameraYaw` is where the camera looks, so that "forward" on the stick is forward on the screen: give it `rig.yaw` of your
`GameCameraRig`. Don't give it the yaw of a person or a car. At yaw 0 a body faces +Z, but a camera looks toward −Z, and
the walk would go the wrong way.

**`VehicleActor`** is arcade handling, not a rigid-body model:

- **Driving:** speed, acceleration and turn rate are tunable fields; the boost raises the top speed.
- **Terrain:** terrain-following suspension, ramp jumps, and wall sliding against `CollisionWorld`.
- **Paint:** a clearcoat/iridescent `MeshPhysicalNodeMaterial`. `setPaintMode()` selects the metamaterial or
  retroreflective finish; `setPaintColor(hex)` sets a custom colour.
- **Return value:** `update()` returns true on impact.

**`BoatActor`** floats on 4-point buoyancy over a wave function you supply.

**`CharacterActor`** is a 17-joint procedural explorer:

- **IK:** analytic 2-bone leg IK.
- **Ragdoll:** a Verlet ragdoll started with `triggerRagdoll(dir, strength)`; `standUp()` ends it.
- **GLB rig:** `attachSkinnedModel(root, clips)` drives a skinned model, with `setAimClip` and `playActionClip`.

**`DebrisSystem`** spawns instanced rigid chunks that bounce off the terrain and off `CollisionWorld` walls. Their
motion does not depend on the frame rate.

```ts
const rng = new SeededRandom(99);
const debris = new DebrisSystem(scene, { maxChunks: 256, heightAt, rng });
debris.spawnExplosion({ x: 0, y: 1, z: 0, count: 16, color: 0x626c76 });
debris.update(dt, collision); // chunks bounce off CollisionWorld walls
```

`FluidSmokeSim` (a 3D Stam solver), `ClothSimulation` (Verlet) and `DeformableMudField` (a stamped height texture)
are **CPU** simulations. Their cost grows with grid or mesh size; keep grids small. The WebGPU compute fluid is
`buildFluid3D` in the TSL library, which falls back to the CPU on WebGL 2 and iOS.

### 5.3 Arcade vehicle physics and hybrid traffic

> **7.0 Split Note:** Arcade vehicle physics (`arcadeVehicle`, `vehicleContacts`, `vehicleDamage`, `twoWheelers`, `ramps`, `stunts`, `nitro`, `stinger`) moved to **`fresnel-engine/vehicles`**; urban traffic/crowd modules moved to **`fresnel-engine/urban`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

`src/physics/arcadeVehicle.ts` is one vehicle integrator for the player, police, scene cars and woken traffic, ported
from Curbside's `stepVehicle`: speed-sensitive steering capped by the cornering limit (`latAccel / speed`) with
understeer scrub, handbrake drifts with forward carry, burnout launches, nitro (`BOOST_ACCEL`, `BOOST_TOP_SPEED`),
burst tyres and spin-outs, loose-ground grip, airborne arcs, and bikes that lean and throw their rider.
`src/physics/vehicleContacts.ts` resolves collisions for the multi-circle `CarBody`: `collideVehicleStatic` against
`CollisionWorld` (wall scrub and bounce, glancing alignment, a sub-stepped sweep for fast moves) and `collideVehicles`
(mass-weighted impulse with twist; a rear-quarter hit that spins the other car reports a PIT through `contact.spinB`,
and `PitCredit` scores them). Handling tables per archetype are game data: Curbside's live in
`examples/curbside-city/vehicles.ts` and spread `ARCADE_SEDAN`.

```ts
const truck = { ...ARCADE_SEDAN, maxSpeed: 25, accel: 8, latAccel: 13, mass: 3 };
const s = createVehicleState(0, 0, 0);
s.body = makeBody(1.28, -3.36, 3.44, 5, 1.31); // five 1.28 m circles along the chassis

// Each fixed step: integrate, then resolve against static colliders and other cars.
const from = { x: s.x, z: s.z };
stepVehicle(s, controls, truck, dt);
const wallImpact = collideVehicleStatic(s, collision, undefined, from);
const contact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };
const carImpact = collideVehicles(s, other, contact, truck.mass, ARCADE_SEDAN.mass);
```

**Hybrid traffic.** `TrafficSystem` cars follow their lanes kinematically (cheap) but carry a persistent `agent.sim`
(`VehicleState`) mirrored every frame. After a collision moves or shoves `agent.sim`, call `traffic.wake(agent)`: the
car runs `stepVehicle` with its archetype's handling (pass `physics: { specFor, bodyFor, healthFor }` to the
constructor; archetypes missing from those tables fall back to a generic sedan), slides on what the hit gave it, then
a recovery driver steers it back and it rejoins its lane once settled. Empty, parked and wrecked cars come to rest where
they were shoved; woken cars collide with the rest of the traffic and wake what they hit.

```ts
agent.sim.vx += impulseX;
agent.sim.vz += impulseZ;
traffic.wake(agent);
```

### 5.4 Combat

> **7.0 Split Note:** Combat helpers (`weapons`, `playerHealth`, `shieldDome`) moved to **`fresnel-engine/combat`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

`src/combat/weapons.ts` provides the data shapes `WeaponSpec` and `RoleSpec`, and the two resolvers. Weapon tables
belong to your game: Tethered's 8 weapons and 4 roles are in
[`examples/tether-arena/arsenal.ts`](../examples/tether-arena/arsenal.ts).

```ts
const shot = resolveHitscan(shooter.x, shooter.y + 1.5, shooter.z, 0, 0, 1, 80, shooter.id, shooter.team, targets, collision);
if (shot.hitKind === 'target') console.info('hit', shot.targetId, shot.dist);

const p: BallisticProjectile = {
  ownerId: shooter.id, team: shooter.team, weapon: rocket,
  x: shooter.x, y: shooter.y + 1.5, z: shooter.z, vx: 0, vy: 2, vz: rocket.speed,
  life: 4, bouncesLeft: rocket.bounces, exploded: false,
};
// Swept against targets and walls; splash damage needs line of sight. Returns hits when it explodes.
const splash = stepProjectile(p, dt, heightAt, targets, collision);
for (const h of splash ?? []) console.info(h.targetId, h.damage);
```

Hitscan respects collider heights for colliders that have a `baseY` (§5.1). Rockets are swept, so they cannot
tunnel through walls.

### 5.5 `PhysicsWorld`: rigid bodies in 3D

`createPhysicsWorld` (`fresnel-engine/experimental`) simulates boxes, spheres, capsules, convex hulls, height fields and
meshes, with joints, casts, sensors, water and a walking character. It keeps `CollisionWorld` company, it doesn't replace
it: use this one for things that tumble, stack, hang or float.

```ts
const world = createPhysicsWorld({ water: { heightAt: (x, _z, time) => 0.3 * Math.sin(x + time) - 2 } });
world.addBody({ kind: 'static', shape: { kind: 'box', size: [40, 1, 40] }, position: [0, -0.5, 0] });
const crate = world.addBody({ shape: { kind: 'box', size: [1, 1, 1] }, position: [0, 4, 0], hitImpulse: 200 });
const walker = world.addCharacter({ position: [3, 0, 0] });
world.on('hit', (e) => console.info('hit with', e.impulse, 'N·s'));

// every frame:
walker.walk(stick.x * 4, stick.y * 4);
world.step(dt);
world.pose(crate, mesh.position, mesh.quaternion);
```

The same calls run on Rapier with `await createRapierWorld(import('@dimforge/rapier3d-deterministic-compat'))`.
[Physics world](roadmap/physics-world.md) compares the two and says when to pick which.

To break a crate, a pane or a statue into its own pieces where it is hit, see [Things that break](roadmap/fracture.md).

For an animal with fur that bends under a finger, blows in the wind and gets wet, see [Fur](roadmap/fur.md).

---

## 6. AI

### 6.1 Roads, traffic and crowds

> **7.0 Split Note:** `RoadGraph`, `TrafficSystem`, `CrowdSystem`, and `SidewalkCrowdSim` (sidewalks, crosswalks, kerbs) are urban-genre systems and moved to **`fresnel-engine/urban`** in 7.0. Generic AI primitives (`FlowFieldGrid`, `SpatialHash2D`, steering) stay in core. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

```ts
const graph = RoadGraph.createGrid({ cols: 6, rows: 6, spacing: 48 });
const path = graph.findPath(0, graph.nodes.length - 1); // A* node ids
const route = graph.findRoutePoints(player.x, player.z, 120, 80); // polyline for a GPS line

const rng = new SeededRandom(42);
const traffic = new TrafficSystem(scene, graph, 24, heightAt, { parkedCount: 6, rng: () => rng.next() });
const crowd = new SidewalkCrowdSim(graph, 60, { seed: 7 });
traffic.crossingBusyPredicate = (edgeId) => crowd.isEdgeCrossingBusy(edgeId); // cars yield to crossings

traffic.update(dt, simTime, player, /* night */ 0, collision);
const events = crowd.update(dt, simTime, 17.5, 0, { x: player.x, z: player.z, inCar: false, alive: true }, [], null, collision);
for (const ev of traffic.consumeEvents()) console.info(ev);
```

**`RoadGraph`** builds a road network with `createGrid(opts)`, or `fromNetwork(nodes, edges)` for map data. It has
signalled junctions (`getSignalState`) and A* pathfinding on a binary heap. Empty graphs and dead ends are handled.
`nearestLane` finds the carriageway at a place, and `edgesNear` every road within a distance, both without trying every road.
Map data can shut a road: give an edge `access: 'closed'` or `'pedestrian'`, or a dead end `barrier: true` (without a
`link` to another map). Such a road is in `graph.shut`, not in `graph.edges`: no route, lane, parking spot or new car is
on it. The radar, the maps, the paving and the pavements read both lists. Placing the barriers and making them solid is up to the game.

**`TrafficSystem`** drives cars along lanes:

- **Driving:** corner slow-down, traffic signals, following-gap braking, junction arbitration (right-of-way),
  overtaking that checks oncoming traffic, and pulling over for sirens within 40 m.
- **Where a road ends:** a car that meets a barrier or a dead end turns round in the road, one at a time, forwards and
  back on full lock as its size and the road's width ask for. Few cars go up such a road, long ones none.
- **Cars at the kerb:** on a road 13 m wide or less, a vehicle too wide for the room beside a parked car keeps nearer the
  middle of the road as it passes.
- **Data:** all of it comes from a **`TrafficProfile`**: archetypes, spawn mix, parkable set, paints and driver-trait
  tunings. `DEFAULT_TRAFFIC_PROFILE` is a neutral single-archetype profile; Curbside's is in
  `examples/curbside-city/trafficProfile.ts`.
- **GLB cars:** `attachVehicleArchetypes(geometries, decals)` swaps the procedural boxes for GLB archetypes, one
  draw per archetype.

**`SidewalkCrowdSim`** runs pedestrians on a sidewalk network that `buildSidewalkNetwork(graph)` derives from the
roads:

- **Behaviour:** crosswalks, a day/night/rain mood (`CityMood`), separation through a spatial hash, dodging cars,
  stagger/knockdown/KO states, and calm/fighter/armed responses.
- **Data:** a **`CrowdProfile`** supplies district densities, temper odds and loot (`DEFAULT_CROWD_PROFILE`, or
  Curbside's `examples/curbside-city/crowdProfile.ts`).
- **Rendering:** the sim draws nothing. Render pedestrians with `CharacterBodies` (§7.2).

`CrowdSystem` is the simpler crowd that draws its own stick figures and is driven by the road graph.

### 6.2 Autopilot, flow fields, steering

> **7.0 Split Note:** `FlowFieldGrid`, `SpatialHash2D`, and steering stay in core; `AutopilotDriver` moved to **`fresnel-engine/vehicles`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

`AutopilotDriver` steers a vehicle toward a target using 11 context-steering rays, holds its chosen direction to
avoid dithering, and reverses out when stuck. It returns a `VehicleInput`:

```ts
const autopilot = new AutopilotDriver({ rayRange: 17, cruiseThrottle: 0.86, allowBoost: true });
const input = autopilot.update({ dt, x: car.position.x, z: car.position.z, yaw: car.yaw, speed: car.speed, targetX: goalX, targetZ: goalZ, collision });
car.update(dt, input, sunDir, sunColor, 0, [], collision);
```

`FlowFieldGrid` is a breadth-first field over a grid: compute it once per goal, then every agent samples it
bilinearly. `SpatialHash2D` and `steerSeparation` keep agents apart without O(n²) neighbour checks:

```ts
const flow = new FlowFieldGrid({ minX: -80, minZ: -80, maxX: 80, maxZ: 80, cellSize: 2 });
flow.bakeFromCollision(collision, 0.65);
flow.computeField(goalX, goalZ); // once per goal change, not per agent
const near: { x: number; z: number }[] = [];
const hash = new SpatialHash2D(3);
hash.rebuild(bots);
for (const b of bots) {
  const dir = flow.sample(b.x, b.z);
  const push = steerSeparation(b.x, b.z, hash.queryInto(b.x, b.z, 3, near, b), 3, 6);
  b.x += (dir.x * 4 + push.x) * (1 / 60);
  b.z += (dir.z * 4 + push.z) * (1 / 60);
}
```

The other steering primitives are `steerSeek`, `steerArrive`, `steerFlee` and `steerPursuit`.

### 6.3 Unexpected events: `EventDirector`

`EventDirector` decides which surprise comes next and when. It knows nothing about three.js or your game: you register
events with a `weight` for this moment and a `start` that stages them.

```ts
const events = new EventDirector<Game>({
  seed: 7,
  tracks: [{ name: 'big', gap: [70, 160] }, { name: 'small', gap: [40, 90] }],
});
events.register({
  id: 'power-cut', track: 'big', group: 'utilities', cooldown: 1200,
  weight: (game) => (game.night ? 1 : 0),
  start: (game, rand) => (game.hasDistrict() ? new PowerCut(game, rand) : null), // null: nowhere for it, try another
});

events.held = game.missionRunning;   // the clocks stand still
events.excite(0.8);                  // a chase: no big surprise on top of it
events.step(dt, game);               // every frame; an event's own `step` returns false when it is over
music.set(events.intensity);
const memory = events.save();        // restore() it on the next map
```

An event keeps off for its `cooldown`, one of the same `group` is unlikely straight after another, and one never seen
is favoured. `end` is called exactly once however an event stops, so put everything back there. `force(id, ctx)` starts
one now, for a debug menu. [Curbside's 35 events](curbside-events.md) are built on it.

To keep cars out of a road while something goes on, add its edges to `TrafficSystem.closedRoads`. To darken a district,
call `setPowerCut(x, z, radius)` from `fresnel-engine/urban`: windows, neon, signals and lamps within it go out, and
`hasPower(x, z)` tells you which. For a cut of any shape, `setPowerGrid(minX, minZ, cell, cols, rows, bytes)` takes a
byte for each square: 0 dark, 255 lit, between the two flickering. `clearPowerGrid()` lights everything again, and
`setCityGlow(0..1)` is how much of the city's light is left on the sky.

#### Cars' headlights

`HeadlightSlots` (`fresnel-engine/urban`) lights the world with up to six cars' headlights: the player's and the nearest
others'. Moving, switching and swapping them only writes uniforms, so nothing compiles.

```ts
import { HeadlightShadow, HeadlightSlots, addWorldLightTo, deferredHeadlightsNode, headlightMode, setHeadlightMode, worldLight } from 'fresnel-engine/urban';

setHeadlightMode(tier === 'high' || tier === 'ultra' ? 'deferred' : 'surface'); // before the materials are made
addWorldLightTo(scene);

const lights = new HeadlightSlots();
lights.setCap(tier === 'phone' ? 3 : 6);
// each frame, with worldLight.night above 0:
lights.begin(player.x, player.z);
lights.offer({ key: player, x, y, z, fx, fy, fz, rx, rz, strength: 1, mode: 1, priority: true }); // mode 1: high beams
for (const car of traffic) lights.offer({ key: car, ... });
lights.end(dt);
```

| `HeadlightMode` | Where the light is worked out | For |
|---|---|---|
| `off` (default) | Nowhere. No shader has any code for it | Games without them |
| `surface` | In every material with `addWorldLight` | Tiers without the normals pre-pass |
| `deferred` | Once for the whole picture, at half size | `high` and `ultra` |

`deferred` needs the pipeline's help. The callback is asked again whenever the post chain is built, and returns null when
the materials have the light:

```ts
const shadow = new HeadlightShadow(scene); // optional: what stands in slot 0's beams throws a shadow
await GamePipeline.create(scene, camera, {
  deferredLightNode: (depth, normal, projInv, camWorld, camPos) =>
    headlightMode() === 'deferred' ? { light: deferredHeadlightsNode(depth, normal, projInv, camWorld, camPos, { shadow }), white } : null,
});
```

`white` (optional) is a colour uniform: what a white wall looks like in the scene's own light. The surface's colour is
guessed from the picture, and without it a green tree under a blue night sky turns grey in the beam. Changing the mode
later gives every lit material new code, so do it with the quality tier, behind a card. Curbside's
`carHeadlights.ts` is a whole example.

---

### 6.3 Navigation mesh, senses and behaviour trees

`NavMesh`, `NavAgents`, `Senses`, `findCover` and `BehaviorTree` (`fresnel-engine/experimental`) are for people who walk
through a level with stairs, bridges and streamed tiles, look for somebody and decide what to do. Start with
[Navigation and behaviour](roadmap/navigation.md). For cars keep the road graph, for a flat square `CrowdNavigation`.

### 6.4 Animated people

`Animator`, `AnimCharacter` and `AnimPhysics` (`fresnel-engine/experimental`) play a state machine with blends, carry a
character over the ground to an exact spot, keep hands and feet where they belong, take over motions of other skeletons
and hand the body to DMS and back, all without a jump. Start with [Animation](roadmap/animation.md).
`AnimationStateMachine` below is enough for one model with a few clips, `CharacterBatch` draws crowds.

### 6.5 Several players

`ReplicationServer` and `ReplicationClient` (`fresnel-engine/experimental`) keep a game's components in step over any
connection: the own entity answers at once, the others move evenly, and the server believes nobody. Start with
[Replication](roadmap/replication.md).

### 6.6 Flocks of birds and shoals of fish

`Flock` (`fresnel-engine/experimental`) keeps up to a hundred thousand starlings in one draw, worked out on the graphics chip;
with WebGL 2 it is up to 12,000 on the page. They part before what frightens them, come when called and settle where they can sit. See
[Flocks](roadmap/flocks.md).

### 6.7 Faces that move

`faces: { count: 4 }` for `CharacterBodies` gives the nearest people eyes that blink and look, a mouth that opens with their
speech, a mood and one of eight cuts of hair; `LivelyFace` and `FaceMotion` (`fresnel-engine/characters`, experimental) do it for a player. See
[Lively faces](roadmap/faces.md).

### 6.8 Ropes and cables

`RopeSim` (`fresnel-engine/experimental`) hangs mooring lines, power lines and strings of lights between things that may move, and
`RopeView` draws them all at once. `TowRope` pulls one physics body behind another. See [Ropes and cables](roadmap/ropes.md).

### 6.9 A body measured from a real shape

`BodyModel` (`fresnel-engine/characters`, experimental) reads one file of 416 KB (135 KB gzipped), Meta's Momentum Human Rig made small, and gives a
body of any build. `MeasuredPerson` takes the build in a few numbers and hangs it on the 21 parts of DMS; `measureBody` works out what each
part weighs from the shape, 0.1 to 0.2 s the first time, so make the people while the game loads.

```ts
import bodyUrl from 'fresnel-engine/human.body?url'; // Vite; elsewhere copy the file and fetch it
import {
  ArticulatedHumanoid, BodyModel, bodyMeasures, ClothesMaterial, DmsSupervisor, LivelyFace, LivelyFaces, MEASURED_BODY_TUNE, MeasuredPerson, MeasuredSkin, measureBody,
} from 'fresnel-engine/characters';

const model = new BodyModel(await (await fetch(bodyUrl)).arrayBuffer()); // one for everybody
const person = new MeasuredPerson(model, { height: 1.86, weight: 0.8, muscle: 1 }), shape = measureBody(person);
const rig = new ArticulatedHumanoid(undefined, undefined, bodyMeasures(person, shape)), dms = new DmsSupervisor(rig);
dms.tunables.load(MEASURED_BODY_TUNE); // DMS's own settings are for its old weights

const faces = new LivelyFaces(8, 'standard'); // one draw for all the heads
const face = faces.add(new LivelyFace({ skin: 0xc08a66, hair: 0x2b1c14, hairStyle: 'parted' }));
const skin = new MeasuredSkin(person, shape, new ClothesMaterial(), { skin: 0xc08a66, face });
scene.add(skin.mesh, faces.mesh);

dms.step(1 / 60, ground); // each step
skin.follow(rig, alpha); // each frame
faces.update();
```

`height` is in meters. `weight`, `pear` (broad shoulders or broad hips), `muscle` and `legs` count in standard deviations: 0 is average, 2 is
one person in forty. Strength goes with the build: lean weight and long bones add to it, fat hardly does. A body made without measures is
exactly the one it always was. The face is made to the head's size, and the old head makes room under it. Page:
`examples/features/measured-body/`.

`feminine`, from -1 (masculine) over 0 to 1, moves face, neck, shoulders, waist, hips and bones together, and the height unless you give one;
everything else counts on top. `someBody(seed)` makes people nobody described, each with a head of their own:

```ts
const build = someBody(12, 1); // a woman; without the second number, anybody
const someone = new MeasuredPerson(model, build), faces = new LivelyFaces(8, 'standard', true); // true: heads keep their own jaw, nose and brow
const face = faces.add(new LivelyFace({ skin: 0xc08a66, hair: 0x2b1c14, hairStyle: 'tied', ...feminineLook(build.feminine, someFace(12)) }));
```

The face lies on that person's own head: eyes, nose, mouth and chin where the head has them. `feminineLook` also gives the lids
their usual rest (`lids: 0.2` covers the top of the iris) and a woman lashes, more color on the lips and arched brows; whatever you
set yourself wins. Making one takes about 0.1 s on a small PC, once a person.

Heights and proportions are the means of 1,986 women and 4,082 men (ANSUR II, 2012). `scripts/mhr/women.ts` works the shape out from them.

### 6.10 Cloth

`ClothSim` (`fresnel-engine/experimental`) lets flags, washing, awnings, sails and tarpaulins wave in the wind and lean on what they
touch, and `ClothView` draws them all at once. See [Cloth](roadmap/cloth.md).

### 6.11 Clothes

What lies on a measured body (6.9) is a list of garments, from the skin outward: `top`, `bottom`, `shoes`, `gloves`, `collar` and `belt`.
Each is the body's own skin, lifted off and cut along its hems, so it bends with the body and needs no draw of its own. What hangs is
cloth: `HungClothes` measures posts off the body, pins a `skirt` or a `coat`'s tails at the waist or a `scarf` about the neck, and one
`ClothView` draws all there are.

```ts
import { ClothesMaterial, HungClothes, MeasuredSkin } from 'fresnel-engine/characters';
import { ClothSim, ClothView } from 'fresnel-engine/experimental';

const fabric = new ClothesMaterial(); // one for everybody
const skin = new MeasuredSkin(person, shape, fabric, { clothes: [
  { kind: 'bottom', colour: 0x2d3036 }, { kind: 'shoes', colour: 0x1b1a19 },
  { kind: 'top', colour: 0x4b4335, thick: 0.016, sleeve: 1, hem: 0.03, neck: 0.5 }, { kind: 'belt', colour: 0x2a241b }] });
const cloths = new ClothSim({ capacity: 8, columns: 28, rows: 12, ground: () => 0 }), view = new ClothView(cloths);
const hung = new HungClothes(cloths, skin, shape);
view.dress(hung.hang({ kind: 'coat', length: 0.62 }), { colours: [0x4b4335] });
view.dress(hung.hang({ kind: 'scarf' }), { colours: [0xa8432f, 0xe3d6b8] });

skin.follow(rig, alpha); // each frame, or skin.take(bones) for the engine's clips
hung.follow();
cloths.setWind(3, 1);
cloths.update(dt);
view.update(dt, camera);
fabric.wet = view.wet = rain; // 0 to 1; fabric.dirt is mud from the ground up
```

The elbows and knees crease as they bend. For the engine's own clips build the rig with `measuredDims(person)`. With a skirt,
give the skin `under: 0.24`, so that the hips aren't drawn beneath it, and turn both upper arms outward by `hung.armsOut` on top of
the motion: the hands then swing past it. Running in a long, narrow skirt still lets a heel through now and then. A skirt keeps clear of the
trunk, thighs and shins of its own body and of other people; its hands push it aside a little, its arms go through it. Page: `examples/features/clothes/`.

## 7. Assets and animation

### 7.1 `AssetLibrary`, animation, viewmodels

```ts
const assets = new AssetLibrary();
const loaded = await assets.loadManifest('./assets/models/', ['hero', 'crate', 'rifle']); // missing files are skipped
if (!loaded.includes('hero')) return;

const crate = assets.clone('crate', { cloneMaterials: true, castShadow: true });
const hero = assets.cloneSkinned('hero'); // SkeletonUtils clone: its own skeleton
if (!crate || !hero) return;
scene.add(crate, hero);
AssetLibrary.applySilhouetteRim(AssetLibrary.findMaterials(hero, 'body'), 0x62c8ff, 'team-blue', 0.45);

const anim = new AnimationStateMachine(hero, assets.getAnimations('hero'));
anim.addEvent('walk', 0.25, 'footstep', () => console.info('step'));
anim.fadeTo('walk', { loop: true, fadeSec: 0.12 });
anim.update(dt);

const rifle = assets.clone('rifle');
const vm = new FirstPersonViewModelRig(camera, 0.38);
if (rifle) vm.setSlots([{ group: rifle, hipOffset: [0.22, -0.22, -0.45], adsOffset: [0, -0.16, -0.35] }]);
vm.setActiveSlot(0);
vm.triggerRecoil(0.9, 0x66e8ff);
vm.update({ dt, moveSpeed: 0, onGround: true, ads: false, lookDeltaX: 0, lookDeltaY: 0, visible: true });
```

Notes:

- **Loading.** `loadManifest` loads `<name>.glb` files in parallel. It never rejects: files that fail are logged
  and missing from the returned list, so the game can fall back to procedural models.
- **Rigged models.** Use `cloneSkinned` for anything with a skeleton; a plain clone shares the skeleton between
  instances.
- **Materials.** `GLTFLoader` returns classic materials (§2.5). Convert them with `toNodeMaterial` before adding
  features.
- **Disposal.** `dispose()` frees the source models, and clones share their geometry. Dispose the library only after
  its clones are gone.
- **Viewmodel.** `FirstPersonViewModelRig` keeps the weapon as ordinary geometry parented to the camera, scaled to
  fit inside the player's collision radius. It therefore receives the scene's shadows and IBL and writes consistent
  depth for the post chain; no separate viewmodel pass is needed.
- **Animation events.** `AnimationStateMachine` fires an event once each time playback crosses its time, once per loop for looping clips. An event at `at = 0` fires once on entry, and a clamped one-shot clip never fires again.

### 7.2 Vehicle GLBs and character batches

> **7.0 Split Note:** `VehicleGlbLibrary` / `carWear` / `carShading` moved to **`fresnel-engine/vehicles`**; `CharacterBatch` and `humanoid/*` moved to **`fresnel-engine/characters`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

`VehicleGlbLibrary.load(url, decalsUrl?)` loads a pack of several vehicles. If the file is missing it resolves to an
empty library (`isEmpty`, `loadError`) instead of rejecting, so the game keeps its procedural cars. The library
provides:

- `instancedGeometries`: one geometry per archetype, with part tags interleaved in a single vertex buffer.
  `TrafficSystem.attachVehicleArchetypes` takes these.
- `createInstance(archetype, paintHex)`: a hero car instance with steerable wheels.

`CharacterBodies(scene, assetBaseUrl, opts)` draws GPU-skinned crowds, **one draw per body kind** (two with a split
distance LOD):

- **Data texture.** The vertex shader reads bone matrices, palette, look bits and the instance transform from a data
  texture, indexed by `instanceIndex`.
- **Shared batches.** Held weapons and contact shadows are one batch each.
- **Game data.** Body ids, outfits and held weapons come from `CharacterBodiesOptions`; Curbside's are in
  `examples/curbside-city/characterProfile.ts`.
- **Per frame:** `model.update(dt, speed, down, downLeft, visible)` per character, then one
  `bodies.flushAll(viewBounds, undefined, camera.position)` (the eye drives the LOD).
- **Bodies.** Any GLB of rigid parts parented to bones works; the engine's own person is `src/assets/humanoid`: the
  18-bone `HUMANOID_BONES` rig (knees, elbows, spine, neck, hands, feet; held items on its `gripR` node), a low-poly
  body with near / far LOD parts and crowd-variety parts, the 26 standard clips authored with IK, and a GLB writer.
  `buildHumanoid(name, spec)` + `humanoidGlb(asset, spec)` make a file; Curbside's script is `npm run build:people`.
- **LOD.** `opts.lod` / `setLod({ distance, split })`: near people draw the near model, far ones the far model;
  `split: false` keeps one draw per body (all near while anyone is within `distance`).
- **Player model.** `CharacterActor.attachSkinnedModel` takes a cloned humanoid GLB (`keepHumanoidLod(root, 0)`,
  `mergeRigidParts(root)` for a draw per material); its ragdoll then bends every joint of the skeleton.
- **One of them by hand.** `model.cloneRig()` gives a rig to pose yourself and `model.followRig(rig, fade)` draws the
  person as that rig stands, still in the batch's one draw; `followRig(null)` goes back to the clips.
  `model.boneMatrix(name, out)` says where a clip has a bone, to start from there. See
  [Hands and feet on things that move](#hands-and-feet-on-things-that-move).

---

## 8. Audio

> **7.0 Split Note:** `AudioBus`, `ProceduralMusicEngine`, and `MusicDirector` stay in core; `CarEngineAudio` moved to **`fresnel-engine/vehicles`** and `FormantVoice` moved to **`fresnel-engine/stylized`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

Browsers start Web Audio only inside a user gesture. Create or resume the audio context in a click or key handler.

```ts
const sfx = new AudioBus();
const music = new MusicDirector({ boss: BOSS_THEME });
playButton.addEventListener('click', () => {
  sfx.toggle(); // Web Audio starts only inside a user gesture
  music.enable(); // ditto
});
sfx.playImpact(0.6);
music.updateAdaptive(simTime, daylight01); // picks title/day/night/tension moods; crossfades with hysteresis
music.reportCombat(simTime); // repeated combat escalates to a 'tension' mood
music.setMuffled(true); // low-pass, e.g. music heard through a wall
music.setLayer('drums', chased); // one layer on or off from game state; safe every frame (toggleLayer flips it)

const ctx = music.audioContext;
const out = music.outputNode;
if (ctx && out) {
  const voice = new FormantVoice(ctx, out);
  voice.say(0, { pitch: 145, tract: 1.05, breath: 0.3, grit: 0.2 }, 'effort', 0.6);
}
```

**`AudioBus`** synthesizes ambient wind, an engine hum (`update(wind, speed, driving)`), impacts, chimes and weapon
sounds (`playWeaponSfx(kind)`). It uses no audio files.
`setVolume(v)` (6.19, 0–2, 1 as before) sets its master level, voices a game mixes into `output` included. Both
`AudioBus` and `MusicDirector` suspend their context while the page is hidden (`suspendWhenHidden`, 6.19) and resume
it when it's shown, if sound is on. It also brings sound back after a phone call or Siri (Safari's `interrupted`
state), and tries again on the next touch when the browser refuses. Use it for any context you make yourself. [`docs/archive/engine/AUDIO_REVIEW.md`](archive/engine/AUDIO_REVIEW.md) reviewed the whole audio stack and
listed what was next; the mixer, sample playback, voice limits and [3D sound](#3d-sound) have come since.

**`MusicDirector`** plays moods (`MusicDef`) through `ProceduralMusicEngine`:

- **Selection:** it picks a mood by `use` (`'title' | 'day' | 'night' | 'tension'`), crossfades between moods, and
  escalates to `tension` after repeated `reportCombat` calls.
- **Control:** `holdMood(id)` / `releaseHold()` pin a mood; `toggleLayer(layer)` mutes a stem.
- **Scheduling:** the scheduler does not burst after main-thread stalls.

Moods are game data. Exo Genesis and Sign Off keep theirs in `examples/<game>/musicPresets.ts`. A minimal
chord-based mood:

```ts
/** A chord-driven mood. Required fields: name, use, swell, release, pad, padTone, brightness, bass, bells, bellTone, pulse, air, echo, space, level. */
export const BOSS_THEME: MusicDef = {
  name: 'Reactor Core',
  use: 'tension',
  chords: [
    { notes: 'D3 A3 D4 F4', bass: 'D2', bells: 'D5 F5 A5' },
    { notes: 'Bb2 F3 Bb3 D4', bass: 'Bb1', bells: 'D5 F5 Bb5' },
  ],
  order: 'cycle',
  chordMin: 3.7,
  chordMax: 3.7,
  swell: 1.6,
  release: 2,
  pad: 0.5,
  padTone: 'strings',
  brightness: 0.55,
  bass: 0.4,
  bells: 0.2,
  bellTone: 'metal',
  pulse: 0,
  drums: 0.8,
  drumTracks: [
    { sound: 'kick', steps: 'x... x... x.x. ....', level: 0.9 },
    { sound: 'snare', steps: '.... x... .... x..o', level: 0.7 },
    { sound: 'hat', steps: 'x.o. x.o. x.o. x.xx', level: 0.35 },
  ],
  air: 0.1,
  echo: 0.28,
  space: 0.32,
  level: 0.8,
};
```

The notation:

- **Notes:** scientific pitch (`C4`, `F#3`, `Bb2`); see `parseNotes` and `noteMidi`.
- **Drum steps:** `x` is a hit, `o` a ghost hit, `.` or `-` a rest, and spaces and `|` are ignored (`parseSteps`).
- **Drum sounds:** the 15 synthesized drums are listed in `DRUMS`, and a kit rendered in script (`punch`, `snap`, `conga`, `timbale` and others) in `KIT_DRUMS`.
- **Melodies:** a note name starts a note, `-` holds it, and `.` rests (`parsePhrase`).
- **Written scores:** use `score` sections of `bars` (`MusicBar`) instead of `chords`. Each bar names its `chord`,
  `bass`, `melody` and `bells` by note. [Storm Rescue's score](../external/storm-rescue/src/music.ts) is written this way.
  `song()` makes the bars from chord names, scale degrees and patterns;
  [Curbside's music](roadmap/curbside-music.md#writing-a-piece) shows a sheet.

**`AdaptiveScore`** follows a game with one piece at a time: `play(piece)` changes on a bar line (and at the same bar for
another version of the same theme), `setTension(0…1)` brings the piece's `overlays` in and out, and
`sting((key, bpm) => piece)` lands on the next beat in key. Call `step()` several times a second; raise `lookahead`
before a long stall. **`Mixer`** gives it a channel:

```ts
const mixer = new Mixer(context, context.destination, { channels: { music: 0.8, effects: 1 } });
const score = new AdaptiveScore(context, mixer.channel('music'), { engine: { lite: phone, maxVoices: phone ? 40 : undefined } });
score.play(THEMES.harbour.day);
setInterval(() => score.step(), 60);
mixer.duck('music', 0.5, 2); // room for a two second line
```

`measureLoudness`, `measureSpectrum` and `guessKeys` measure a rendered buffer (LUFS, true peak, balance, key).

### A desk for sound

**`Mixer`** is a mixing desk. Channels can gather in groups and groups in groups. Every one has a volume, a side, mute,
solo and a rack for effects, and can send a part of itself to other groups. Try it on the page
[Sound studio](https://deeek.org/fresnel-engine/features/sound-studio/index.html).

```ts
const mixer = new Mixer(context, context.destination, {
  channels: { score: { into: 'music' }, radio: { into: 'music' }, engine: 1, rain: 0.6 },
  groups: { music: 0.8 },
});
sound.connect(mixer.channel('engine'));

// Less of what drones, and a band that steps back only while there is too much of it.
mixer.rackOf('engine').add(new Equalizer(context, [
  { kind: 'low cut', hz: 45, slope: 24 },
  { kind: 'bell', hz: 320, gain: -5 },
  { kind: 'bell', hz: 2400, follow: { above: -24, most: 6 } },
]));
// The music makes room for the engine, and comes back.
mixer.rackOf('music').add(new Compressor(context, { threshold: -30, ratio: 4, release: 0.35, side: mixer.tap('engine') }));
// The whole mix, louder but never over -1 dB.
mixer.rack.add(new Limiter(context, { gain: 4, ceiling: -1 }));
```

| Effect | What for |
| --- | --- |
| `Equalizer` | Up to eight bands: `bell`, `low shelf`, `high shelf`, `low cut`, `high cut` (12, 24 or 48 dB an octave) and `notch`. `follow` makes a bell or a shelf step back by itself. |
| `Compressor` | Evens out loud and quiet. `side` listens to another sound, `mix` leaves some of it as it was, `ahead` sees peaks coming. |
| `Gate`, `Expander` | Hiss and rumble between the sounds: gone, or quieter. |
| `Limiter` | Nothing gets over its ceiling, between the samples either. The sound comes about 4 ms later. |
| `TransientShaper` | Sharper or softer strokes, longer or drier ones. |
| `ThreeBands` | Low, middle and high compressed each by itself, for a whole mix. |

| `Reverb` | A room: made in code from its length and brightness, or from a recording (`impulse`). |
| `Delay` | Echoes, by seconds or in `beats` of the music's `bpm`, on one side or from side to side. |
| `Chorus`, `Flanger`, `Phaser`, `Tremolo` | What sways: thicker, a jet passing over, wandering notches, louder and quieter or from side to side. |
| `Drive`, `Tape`, `Crusher` | Dirt: warm to broken, a worn tape machine, an old game. |
| `PitchShift` | Higher or lower at the same speed, up to two octaves. |
| `StereoWidth`, `Sweep` | Narrower or wider with the lows in the middle; a filter that moves. |

A rack takes them in any order: `add(effect, place)`, `move`, `turn(effect, false)`, `remove`. What is off isn't in the
chain and costs nothing. Every change is a short crossfade, and every knob (`equalizer.band(1, { gain: -3 })`,
`compressor.set({ ratio: 6 })`) glides, so nothing clicks. Anything with an `input`, an `output` and `dispose()` fits in
beside them.

For a room that many sounds share, give a group a `Reverb` with `mix: 1` and send to it:
`mixer.setSend('engine', 'hall', 0.3)`. That costs one reverb, not one a sound.

**`SoundDesk`** has the whole desk as data (`desk.state` is plain JSON) and moves it while the game runs:

```ts
const desk = new SoundDesk(mixer, {
  strips: { engine: { rack: [{ id: 'tone', effect: 'sweep', settings: { hz: 4000 } }] } },
}, {
  // Snapshots say only what is different. What they leave out stays.
  menu: { strips: { music: { volume: 0.5, rack: SOUND_CHAINS.nextRoom }, engine: { volume: 0 } } },
  tunnel: { strips: { engine: { rack: SOUND_CHAINS.tunnel }, rain: { volume: 0 } } },
}, phone ? 'low' : 'high');

desk.go('tunnel', 0.8); // softly, in 0.8 s; desk.go('') comes back
desk.follow('engine/tone/hz', () => car.speed, [[0, 900], [50, 9000]]); // m/s to Hz
desk.play('music/volume', [[0, 0.8], [2, 0.2], [6, 0.8]]); // a curve over time
function eachFrame(dt: number) {
  desk.step(dt);
}
```

`SOUND_CHAINS` has `telephone`, `radio`, `megaphone`, `underWater`, `tunnel` and `nextRoom` ready. `EFFECTS` lists every
effect with its knobs, their ends and units, for an editor. On `'low'` no more than two reverbs run at once, whatever the
desk asks for, and rooms are shorter.

**`SoundMeter`** listens at one point. Call `read()` once a frame for level, peak, true peak, loudness (LUFS) and width,
and `readSpectrum()` for a picture. `measureSoundCost((context) => new Limiter(context))` says what share of a processor
core an effect takes on this device.

**Recipe: a mix that isn't mud**

1. Give each kind of sound a channel, and what belongs together a group.
2. Cut the lows of everything that isn't a bass, a drum or an engine: `low cut` at 100 to 200 Hz.
3. Where two sounds are in each other's way, take 3 to 5 dB off one of them there (often 200 to 500 Hz) rather than
   turning the other up.
4. Let the music step back for what matters now, with `side` or with `mixer.duck`.
5. Watch `integrated` on a meter at `mixer.output` over a minute of play. About -16 LUFS suits a phone's loudspeaker,
   about -23 a living room.

`Gate`, `Expander`, `Limiter`, `TransientShaper`, `Flanger`, `Crusher`, `PitchShift` and a compressor with `side` or `ahead` run in an `AudioWorklet`, which
browsers have only on `https` pages and `localhost`. Elsewhere, and until their code is loaded, sound goes past them
unchanged; `await effect.ready` tells which. The other effects are the browser's own nodes.

### 3D sound

*Experimental.* **`SoundKit`** plays recordings from a pack, and **`SoundSpace`** under it puts each one where it comes
from. You hear the side, the distance and the height. A wall between dulls a sound, and it opens up again without a
click. A siren that drives past falls in pitch.

```ts
const kit = new SoundKit({ siren: { near: 14, far: 230 }, horn: { near: 9, far: 120 }, sea: {} }, Math.random, {
  voices: 24, // sounds at once; the least audible goes first
  walls: { blocked: (ax, ay, az, bx, by, bz) => city.blocks(ax, ay, az, bx, by, bz, ['building'], 2.5) },
});
const coast = new WideSound([12, 32, 60], [0.16, 0.1, 0.05]); // looks for the sea this far out, m
const siren = { x: 0, z: 0, vx: 0, vz: 0 };
function eachFrame(dt: number) {
  Object.assign(kit.ear, camera);
  kit.step(context, output, dt); // null, null, 0 while paused or muted: everything fades out
  siren.x = car.x;
  siren.z = car.z;
  siren.vx = car.vx; // m/s; its pitch falls as it passes
  siren.vz = car.vz;
  kit.loop(car.id, 'siren', siren); // for as long as you call it
  coast.look(kit.ear, isSea, kit.options.walls ?? null);
  kit.wide('sea', 'sea', coast);
  kit.space?.room(0.2 * kit.space.enclosed); // a small echo between walls
}
```

`car` here is a `VehicleState`, the arcade car of `stepVehicle`. A `VehicleActor` keeps the same things elsewhere: its place
is `car.position.x` and `car.position.z`, and its speed over the ground is `Math.sin(car.yaw) * car.speed` along x and
`Math.cos(car.yaw) * car.speed` along z.

- **The listener** is `kit.ear`. Its direction is what is "ahead" on the screen, so what you see on the right is heard
  on the right. For a chase camera use the player's place and the camera's direction. `ease` (seconds) keeps the sound
  from swinging with a camera that shakes; `behind` makes sounds at your back a little duller.
- **Walls** are any test you like. `CollisionWorld.blocks` makes no objects. Two lines are tested a frame, however many
  sounds play, plus up to four for new ones.
- **Voices.** When all are taken, a louder sound takes the voice of the least audible one. A loop that lost its voice
  keeps its place in the recording and comes back when there is room. Sounds without a place (your own steps, the rain,
  a beep) are not placed, muffled or counted.
- **Whole sides.** `WideSound` is for a coast, a river or a road: `look` samples a field round you, or `begin`, `add`
  and `end` take a list. It costs two voices.
- **Echo** is two short delays by default. `echo: { hall: 1.5 }` makes a real hall, which costs more.
- **`kit.plain = true`** leaves only left, right, louder and quieter: the setting for people who don't want the rest.
- **`binaural: true`** places sounds round the head for headphones (HRTF). It costs several times as much a voice: never
  on phones. Low notes lose their side in it, so place an engine with `binaural: false`.

Sounds a game makes itself go into a place of their own. `space` is `kit.space`, or a `SoundSpace` you made:

```ts
const hum = context.createOscillator();
const placed = space.place({ x: 10, z: -4, loop: true, near: 5, far: 60 });
// null: too far to hear, or louder sounds have all the voices
if (placed) hum.connect(placed.input);
hum.start();
placed?.move(12, NaN, -4); // every frame while it moves. NaN: at the ear's height
```

- **`place` returns a `PlacedSound`**, or null when no voice is free. `keep(time)` says when a source ends. After the
  last of them the voice is free. A loop has `release(seconds)`.
- **`space.wide(sound)`** is the coast for noise you make yourself: a `WidePlace` with two `inputs`, which want two
  different noises. `new WeatherSound(context, output, 1, space.wide(wind).inputs)` gives the wind a side, and
  `thunder(distance, undefined, placed)` puts a strike where it hit.
- **`law`** replaces how sides and distances are heard. It is a `SoundLaw`, like the engine's own `locate`. TETHER's
  shots carry across the whole arena; Storm Rescue takes only the side and works out the loudness itself.
- **Small rooms.** `walls.ends` and `walls.beside` say how close to a wall people stand. Smaller numbers suit corridors.
- **A hall that tells distance.** `echo: { hall: 1.15, each: true }` gives every sound its own share of the hall: what
  the `law` writes into `echo`.

Walk through it on the [3D sound page](https://deeek.org/fresnel-engine/features/sound-space/index.html). `npm run
test:sound-space` renders it in Chromium and measures sides, pitch, walls, clicks and the voice limit.

### Voices and noise

**`FormantVoice`** generates vocal sounds without samples: a glottal buzz shaped by three formant filters. Each
`say(slot, profileOrId, kind, intensity)` call interrupts only the previous sound in the same slot. Named voices,
such as Sign Off's in `examples/signoff/voices.ts`, are passed as the fourth constructor argument, as a record of
`VoiceProfile` (`pitch`, `tract`, `breath`, `grit`).

For sounds of your own, build Web Audio nodes on the same context. `getNoiseBuffer(ctx)` returns one second of white
noise, shared by everything on that context: the start of most wind, water and engine sounds.

---

## 9. UI and tools

> **7.0 Split Note:** `EngineProfiler`, `DebugDiagnostics`, `TouchControls`, `BenchmarkRunner`, and `FirstPersonViewModelRig` stay in core; `MinimapRadar` and `WorldMapOverlay` move to **`fresnel-engine/urban`** in 7.0. See [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

```ts
const radar = new MinimapRadar(graph, { size: 164, worldRadius: 110 });
document.body.appendChild(radar.canvas);
radar.render({ playerX: player.x, playerZ: player.z, playerYaw: player.yaw, blips: [{ x: 10, z: 4, color: '#ff4d4d' }] });

const profiler = new EngineProfiler({ pipeline, sky }); // F3 / ` toggles it
profiler.recordFrame(emaMs);

const diag = new DebugDiagnostics({ appName: 'My Game', version: ENGINE_VERSION, pipeline, getState: () => ({ tier: pipeline.tier }) });
diag.recordFrame(1 / 60, emaMs);

const bench = new BenchmarkRunner(ENGINE_VERSION);
bench.start(
  (['phone', 'medium', 'high'] as const).map((t) => ({ id: t, label: t, setup: () => pipeline.setQuality(t) })),
  { onComplete: (report) => console.table(report.rows) },
);
// Each frame while running: bench.recordFrame(frameMs, pipeline.stats.draws)
```

| Tool | What it does |
| --- | --- |
| `MinimapRadar` | Canvas 2D radar, heading-up by default. Roads (and lakes and rivers, given `water` outlines) are drawn once into a cached canvas; route, blips and a search circle are drawn on top. |
| `WorldMapOverlay` | Full-screen map with districts, roads, markers, click-to-waypoint and fast travel. |
| `TouchControls` | Virtual stick and action buttons (§3.5). |
| `VirtualController`, `ActionInput` | The full virtual-controller system: floating sticks, point-to-steer, pedal pad, per-device bindings, tuning (§3.5). |
| `EngineProfiler` | F3 (or `` ` ``) overlay: frame-time sparkline, FPS, draws and triangles from `pipeline.stats`, GPU memory, a photo-mode DoF toggle, and PNG capture (`captureSnapshot`). |
| `DebugDiagnostics` | Collects console errors and frame p50/p95, and produces a clipboard or downloadable report: backend, device limits, draws, your `getState()`. With a `GamePipeline` it reads the raw frame intervals from `pipeline.perf` and also reports hitches (> 50 / 250 / 1000 ms) and pipelines compiled since start and after warm-up, with the worst hitches attributed (§11.3), and what was found of the textures the lighting depends on (§11.7). Give it `where: () => ({ map, x, z, … })` and the report and the saved session also say where: the place of each long frame, and the 64 m squares of the map with the most time in slow frames (over 40 ms). On touch it lists the presses on the display's `onTap` buttons and on the menu controls that lost most, why some did nothing, and where near misses fell. `copyReport()` and `saveSession()` say what became of them, so a game can offer both in its own settings: call them straight from a `click` (`needsClick` on a `SettingsSheet` action), the only event a phone opens the clipboard and the share sheet for. Nothing is sent anywhere. |
| `GameBenchmark` | **Benchmark mode** for games: scripted scenarios, warm-up / prewarm, hitches with attribution, pipelines compiled after warm-up, post rebuilds; overlay, report, `?bench` (§11.3). |
| `BenchmarkRunner` | Legacy frame-time runner: warm-up plus measurement per scenario. Reports avg/1% low FPS, p50/p95/max ms and average draws, formatted by `formatBenchmarkTable`. |

The TSL library has its own `Diagnostics` and preset `BenchmarkRunner`, which Render Lab uses with `?diag` and
`?bench`: a renderer-settings sweep over Render Lab's scene with GPU pass timings, specific to that demo. All three
measuring tools share the statistics in `core/frameStats` (percentiles, histograms, hitch buckets); use `GameBenchmark`
to find stutters in a game.

---

## 10. Reference games (recipes)

Each demo is a complete game on the engine. They all accept `?backend=webgl`. All except Render Lab render through
`GamePipeline`, and most read `?tier=`. Sign Off picks its tier from the device; Render Lab takes `?preset=`.

| Recipe | Source | What to copy from it |
| --- | --- | --- |
| Minimal setup | [`examples/gpu-starter/main.ts`](../examples/gpu-starter/main.ts) | `GamePipeline` + `GameSky` + `EngineLoop` + `QualityManager`, cloud shadows on a node material, the `__fresnel` automation hook |
| Open-world sandbox | [`examples/alpine-sandbox/main.ts`](../examples/alpine-sandbox/main.ts) | Terrain, lake, boat, car and character with interpolation; weather driving sky, terrain and SSR; `setQuality(tier, keep)`; exposure bias over auto-exposure; `hideFromPrePass` / `hideInReflection` |
| Broadcast fighter | [`examples/signoff/main.ts`](../examples/signoff/main.ts) | A bare pipeline (`toneMap: 'none'`) with `BroadcastPost` as a post effect; `setView` for the TV room; `renderToTarget`; banded rim, outlines, planar reflections; `FormantVoice` |
| Open-world city | [`examples/curbside-city/main.ts`](../examples/curbside-city/main.ts) | `MapCityBuilder`, `TrafficProfile` / `CrowdProfile` / species tables kept in the game folder, `CharacterBodies`, `VehicleGlbLibrary`, `CrestOcean`, radar and world map, `?tier=phone` budgets, load-time `prewarm` with a pool of combat FX, `GameBenchmark` scenarios (`bench.ts`, `?bench`) |
| Boat rescue, as its own project | [`external/storm-rescue/`](../external/storm-rescue/README.md) | A game built only from the installed package: `StormSea`, `FoamField`, `BuoyantHull`, biomes on an island, `CharacterBodies` riding a boat, a `MusicDirector` score that follows the story, `SaveStore` checkpoints, offline play and updates |
| Arena FPS | [`examples/tether-arena/main.ts`](../examples/tether-arena/main.ts) | `FirstPersonViewModelRig`, game-owned arsenal (`arsenal.ts`), hitscan and swept rockets, bots, `createWorldQuery` for height-aware fog |
| Colony RTS | [`examples/exogenesis/main.ts`](../examples/exogenesis/main.ts) | GLB materials converted to node twins so `print-cut` and `flash-lights` stack; `PrintedConstruction`, `ShieldDomes`, `MusicDirector` |
| Collision lab | [`examples/collision-arena/main.ts`](../examples/collision-arena/main.ts) | `CollisionWorld` raycasts, `AutopilotDriver`, `EventBus`, `SceneManager` |
| Render Lab | [`examples/render-lab/`](../examples/render-lab/) | Every TSL technique wired to a scene through `WorldQuery`, `buildPost` driven directly, `?diag`, `?bench` |

---

## 11. Performance and verification

### 11.1 Verifying a game

Run these steps in order before you ship or merge. CI runs all of them.

1. **`npm run typecheck`.** This checks `src/` with `tsconfig.json`, then `src + examples + tests` with
   `tsconfig.examples.json`. Demo code and the samples in this guide are type-checked, not only the engine.
2. **`npm test`.** The Vitest suite runs in Node:
   - Unit tests.
   - Seeded golden snapshots: the Curbside simulation is checked against recorded traces in
     `tests/examples/__fixtures__`.
   - Node-material compilation to WGSL and GLSL, with limit checks (§2.8).
3. **`npm run build`.** The library build: ESM with `.js` specifiers, all ten entry points, and declarations.
4. **`npm run build:demo`.** Runs typecheck again, then builds every page listed in `vite.config.ts` `input`.
5. **`npm run test:smoke`.** Needs `npx playwright install chromium` once, and runs after `build:demo`. It serves
   `dist-demo/` with `vite preview` and opens each page in headless Chromium, on WebGPU (SwiftShader) and on
   WebGL 2. It drives a short scripted key sequence and **fails on any console error, uncaught exception, failed
   request or WebGPU validation error**. Options:
   - `--backend=webgpu|webgl|both`
   - `--only=<name>`
   - `--seconds=10`
   - `--shots=DIR` (screenshots per page and backend)

   SwiftShader is slow; WEBGPU_MODULES.md cites about 0.1 fps. Pages that need warm-up set `waitFrames`.
6. **The games and the editors.** The [support matrix](roadmap/support.md) lists a command for each claim: touch, sound,
   offline play, updates, Studio, worlds, Director and Curbside's maps. They need `build:demo` too, except the Scenes
   and Worlds editors, and draw in software. Options:
   - `FRESNEL_GPU=1` opens a window on the machine's own Vulkan GPU instead.
   - `CHECK_RESULTS=DIR` saves a picture of each page as the check ends (not the offline checks). CI keeps them when a
     job fails.
   - `ROADMAP_SHOTS=DIR` saves the pictures a check takes on the way, at full resolution. Without it the checks draw
     at half the resolution, which is much quicker.

   In your own check, use `launchGpuBrowser()` from `scripts/headless-gpu.mjs`, and `checkScale` as the
   page's `deviceScaleFactor`.

6. **`npm run test:external`.** After `npm run build`. Packs the library, installs it in a copy of Storm Rescue outside
   the repository and builds, plays, updates and rolls back that game
   ([what it checks](roadmap/external-game.md)).

To put a new game under the smoke test:

1. Add its `index.html` to `build.rollupOptions.input` in `vite.config.ts`.
2. Add an entry to `PAGES` in `scripts/smoke.mjs` with `name`, `path`, an optional `query` and `keys`, plus
   `vulkan: true, waitFrames: 2` for WebGPU pages. With `--use-angle=swiftshader`, SwiftShader WebGPU only presents
   one frame; the Vulkan ANGLE launch is needed for anything more.
3. Expose the hook the script waits on:

```ts
// scripts/smoke.mjs waits for `stats().frames` to reach `waitFrames` and logs the object.
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames: frameCounter(), tier: pipeline.tier, ...pipeline.stats }),
};
```

A clean smoke run proves only that the page runs without errors on both backends. It does not check that the output
looks right. Check screenshots (`--shots`) and real hardware for visual changes, and for 1:1 ports follow
`docs/PORTING_1TO1_GUIDELINES.md`.

### 11.2 Where the frame time goes

`pipeline.stats` reports draws and triangles across **all** passes. Read it on a real device at each tier. Settings
that add whole passes:

- **A depth/normal pre-pass**, i.e. a second scene draw. It runs when AO, SSR or GI need normals, or whenever
  `mobileBandwidth` is false.
- **The water mirror**, which renders the scene again at half resolution. Use `reflections: false`, or
  `hideInReflection` for the expensive objects.
- **Shadow maps**, which draw every caster once per map.
- **`ctx.toTexture()` in a post effect**, when the input is not already a texture: one extra full-screen pass.
- **Volumetric clouds, froxel fog, SSR and SSGI**, which are ray-marching passes. Their cost scales with resolution;
  the catalogue rates them, and the presets drop them on Phone and Low.

Hitches have different causes from frame time (§11.3 shows how to find them):

- A change to a `CHAIN_KEYS` setting, `setQuality`, `setView`, `hideFromPrePass` or a post-effect change **rebuilds
  the chain** and compiles shader variants. (Window / viewport resizes do not: the chain sizes its targets per frame;
  only TAA / TAAU chains rebuild, once, 250 ms after the size settles.)
- The first draw of a material / geometry / pass combination **compiles a pipeline**: pooled objects shown for the
  first time, objects created per spawn, a material change (`needsUpdate`, `transparent`, a new map). Prewarm them.
- Adding a shaderfx feature recompiles that material.
- `GameSky` re-bakes its PMREM every `envRefreshDegrees` of sun motion, into the same target (no material rebuild), at most a step a frame, and none before the GPU has finished the last.

Make these changes at loading screens or menus, not mid-action.

### 11.3 Hitches: frame probe, prewarm and benchmark mode

On mobile WebGPU (and on iOS especially) a render or compute pipeline compiled mid-game is a freeze of hundreds of
milliseconds to seconds, and a post-chain rebuild recompiles dozens of them at once. The frame-time average hides
this. The engine has three tools for it:

**`pipeline.perf` (`PerfProbe`), always on.** `GamePipeline` attaches it to its renderer: frame intervals, main-thread
time, render / compute pipeline creations, shader stages and node-material builds (wrapping `renderer.backend`'s
`createRenderPipeline` / `createComputePipeline` / `createProgram` and `createNodeBuilder`, sync and async paths, on
WebGPU and WebGL 2), post-chain rebuilds with the settings that caused them, texture and buffer uploads, resizes,
your `perf.mark(label)` events and, where the browser has it, `PerformanceObserver('longtask')`. A frame interval
over 50 ms is a **hitch** and gets a `HitchRecord`: what that frame and the two before it did (GPU work is pipelined,
so a compile stalls the next frame or the one after), with the `material@object` names of the pipelines.
`perf.markWarm()` (called by `prewarm`, else after 120 frames) starts the "after warm-up" counters: `perf.sinceWarm()`
is what play compiled. Pass it to `EngineLoop({ probe: pipeline.perf })` to split hitch frames into JS time and
waiting. `DebugDiagnostics` shows these counts, so a normal diagnostics report already reveals mid-game compiles.
A hitch also says what was given to the GPU in it (`behindGpu` for a world got ready beside the game, `uploadBytes`),
which pipelines were being compiled beside the game and the longest of them (`compiling`), and how long the main thread
answered nothing at all (`heldMs`): `page held` is the browser or the system at work in the page, not a wait for the GPU.
Work of your own between two frames counts as built behind them once you say so: `perf.noteBehind(ms, 'what')`.

**`pipeline.prewarm()`.** Renders the real post chain with frustum culling off, objects registered with
`registerPrewarm()` (and with `includeHidden`, every hidden object in the scene) visible and in the scene, and
empty instanced meshes drawn with one instance — then restores them. `runtimeEffects` latches the runtime effects
(`setSsr`, `setMotionBlur`) the tier allows, at strength 0 (DoF has no fade: switch it at a menu).

It compiles **in parallel** (since 6.5.1): "record" frames walk the whole chain — shadow maps, pre-passes, the scene
pass's MRT targets, the post quads — preparing each object exactly as for drawing but drawing nothing, and hand every
pipeline to the backend's async creation (`createRenderPipelineAsync`; WebGL 2: `KHR_parallel_shader_compile`), so the
GPU process compiles them on its worker threads while the main thread stays free. Where WebGL 2 lacks that extension
(`pipeline.parallelCompile` is false), every program is asked for first and its result only after, so the browser can
compile while the page builds. The objects are added over
`batches` record frames (default 6) with a yield between them, which splits the main-thread part (node builds, WGSL)
into several tasks so a loading bar repaints; `onProgress(done, total, phase)` reports `'build'` then `'compile'`.
Then `frames` normal frames draw with every pipeline ready, and (`awaitGpu`, default) it waits for the GPU to finish
(on WebGL 2 by a fence). It resolves with `{ ms, pipelines, postRebuilds, buildMs, compileWaitMs }`. `parallel: false` is the old
all-synchronous path.

To warm a second world while the first is played (`pipeline.fork()`, `worldSlot.ts`), pass `pace`: a function that
resolves to the milliseconds the next slice may take (`FramePacer.next`). At most two pipelines then compile at once.
Pass `frames: 0` as well, put the waiting world's camera where play will start, and call `pipeline.rehearse({ pace })`:
it draws one triangle with each pipeline that camera sees, a few per frame, then two whole frames, all unseen, and waits
for the GPU between frames. Many drivers finish compiling only at a pipeline's first draw. The world is ready then;
`pipeline.rehearseRest({ pace })` does the same for everything out of view until it goes on screen.

Where a picture covers the screen and nothing is being played, the second world needn't wait for frames. Set
`next.alone = true` on the waiting pipeline (everything compiles at once, first draws come many at a time, the sky is lit
in one go) and call `pacer.nonstop()`: steps follow each other, and a frame is let through every 100 ms so that the
picture keeps moving. `pacer.hurry(share)` goes back to working between frames; set `alone` to false with it.
`onProgress` of `prewarm` and `rehearse` tell a loading bar how far along they are.

**Building beside a running game.** Write long work once, as a generator that yields the name of each piece it has done
(`Steps<T>`, `core/steps`), and run it either way: `allAtOnce(steps)` behind a loading screen, or
`await inSteps(steps, rest)`, which calls `rest(name)` after each piece and waits if it gets a promise back.

```ts
const pacer = new FramePacer({ share: 0.3 });
const rest = (done: string) => (pacer.hasTime ? undefined : pacer.next().then(() => {}));
await pacer.next();
const city = await inSteps(MapCityBuilder.build(scene, map, collision, opts), rest);
```

`pacer.hasTime` says whether the step under way has some of its time left, so pieces of a millisecond cost no frame
each. The large builders come in both forms: `GameSky.build`, `MapCityBuilder.build`, `PropInstancer.build`, `FoliageField.build`,
`mountainReliefSteps`, `kerbSteps`, `finishBuildingSteps`, `foliageTileSteps`. `VehicleGlbLibrary.load(…, { rest })` and
`PropInstancer.upgradeFromGlb(urls, rest)` take their models in the same way. Keep a piece under a few milliseconds, and
keep what it makes out of the running game until the last one is done: another build may run between two of them.

Why not `renderer.compileAsync(scene, camera)`: in three r186 it skips invisible and frustum-culled objects, compiles
for the canvas's render context while the game draws into the post chain's targets, and never reaches the shadow and
pre-passes (they render from node `updateBefore`, which it skips) — other pipelines. Call `prewarm` behind a loading
screen, after your assets load, and again after a tier change, and **do not render your own frames until it
resolves**: a frame rendered meanwhile skips the objects whose pipeline is still compiling (and the player would see
a half-drawn scene). Mark objects that must never be forced visible with `userData.noPrewarm = true`. Things it cannot
catch: objects or materials created after it runs (pool them, share materials), materials changed later
(`needsUpdate`, new features), and new light setups (adding or removing a light, toggling `castShadow`) — design
those out. Also design out instance buffers that change size: an `InstancedMesh` whose `instanceMatrix` is swapped for
a bigger one rebuilds its material (a compile) and, with motion blur on, crashes three r186's velocity path (it keeps a
same-size copy of the old buffer); allocate instance buffers at their maximum capacity and vary `count`.

Most of a load is spent building shaders on the main thread, and most of those builds are of instanced meshes: three
builds one for each mesh. `GamePipeline` reuses the first one for every mesh that draws the same material alike, on both
renderers, with motion vectors too. So keep materials shared, and give meshes that share one the same settings (shadows,
colours or none). Two materials of three's own classes without nodes of their own count as one where only colours,
numbers or pictures of the same kind differ. Two materials with nodes or shader features normally do not, even if they
were made by the same code: three tells them apart by their node objects, and each has its own. That goes for
`addWorldLight` too. For such materials, one shared material is the way to save builds. (A feature's `shape` text
is a condition for sharing, but does not bring it about: the slots must also return the very same node objects. The
engine's own cars and crowds are the exception.) On WebGL 2 the matrices are then vertex attributes, 4 or with motion
vectors 8 of the 16 many devices have; a shader with no room left is built once per mesh again. The normals pre-pass is
built without lights.
`?instanceTwins=0` turns the reuse off, and `=check` also builds every shader as three does and logs any difference.

A world got ready behind another (`fork()`, `prewarm({ pace })`) has each of its shaders built in pieces, a few to a
turn, instead of one shader however long it takes. `?buildPieces=0` turns that off, and `=check` builds each once more
in one go and logs any difference (`MOVED`: the same lines, some elsewhere; three's own later builds do that to a few
materials, such as one that reads a shadow inside an `If`). Numbers that differ from world to world belong in uniforms: written into the code, they make every
pipeline that reads them a new one to compile.

**Downloads that fail.** `retryFetch()`, called once before any loader runs, tries a GET to the page's own origin again
when the server is busy or the connection is lost, and goes on with a download that broke off from the byte where it
stopped. Waits of 0.4, 1.5 and 4 s by default. A try that sends no answer and no new byte for 20 s (`stall`) counts as
failed too; a slow download that keeps coming is left alone. Textures loaded through an image element are not covered.

**Loading progress.** `LoadProgress` (core) folds weighted stages into one bar (`begin`, `set(id, fraction, detail)`,
`finish`, `onChange`); `trackFetchProgress(progress, stage, filter)` counts the bytes three's loaders fetch;
`yieldToPaint()` lets the page repaint between long synchronous steps. Curbside (`examples/curbside-city/loader.ts`)
shows its overlay from the HTML before any JS runs, advances it through the map, renderer, city build, downloads,
shader build and parallel compile, and removes it only when `prewarm` resolves — the game loop starts then.

**`GameBenchmark`, benchmark mode.** A game registers named scenarios — scripted steps on a scenario clock
(`steps: [{ at, label, run }]`, `update(ctx, t, dt)`, `setup`, `teardown`, `duration`) — and the engine runs them:
tier → setup → warm-up (`ready()`, then `prewarm()`) → settle frames → measure → teardown. The scenario clock advances
by each frame's interval capped at 100 ms, so a phone, a desktop and a 1 fps software renderer play the same script.

```ts
const bench = new GameBenchmark(pipeline, {
  ctx: game,
  appName: 'My Game',
  ready: () => assetsLoaded,
  prewarm: () => pipeline.prewarm({ includeHidden: true }),
});
bench.register({
  name: 'explosion',
  duration: 6,
  setup: (g) => g.teleport(0, 0),
  steps: [
    { at: 1, label: 'boom', run: (g) => g.spawnExplosion() },
    { at: 3, label: 'rain', run: (g) => g.setRain(true) },
  ],
  teardown: (g) => g.setRain(false),
});
const report = await bench.runFromUrl(); // null without ?bench
```

URL switches: `?bench` (all), `?bench=a,b`, `&benchTiers=phone,medium,high` (switching tiers in-page, prewarming
each), `&benchQuick` (durations × 0.4), `&benchNoWarm` (skip prewarm: measure a cold start). Per run it reports fps
avg / p50 / p95 / p99 / max, a frame-time histogram, hitches by bucket and by cause, the worst hitches with
attribution, **pipelines compiled after warm-up** (with their `material@object` names) and **post rebuilds during
play** — both should be 0 — plus draws, triangles, backend, adapter and device. An overlay shows progress (tap to
cancel); the final panel has Copy / Share / .txt / .json, and the report is on `globalThis.__fresnel.bench`
(`phase`, `done`, `report`, `text`, `run()`).

Headless: `node scripts/bench.mjs --page=curbside-city --backend=webgpu|webgl|both --tiers=phone,medium,high
[--scenarios=idle,drive] [--isolate] [--quick] [--ci --budget=0]` serves `dist-demo/`, runs the page in Chromium on
SwiftShader and prints the report (`--isolate`: one page load per scenario × tier, so no scenario inherits another's
compiles). Absolute times under SwiftShader mean nothing, but compiles after warm-up, rebuilds and the attribution
do not depend on the GPU. `npm run bench:ci` runs a short Curbside benchmark on both backends (phone tier), plus one
WebGPU `high`-tier pass (`--extra=webgpu:high:idle`: SSR, motion blur and the instancing velocity path, with a crowd
surge that grows a character batch), and fails when play compiles a pipeline or builds a node material, rebuilds the
chain, reports 0 draws or logs an error. CI runs the same, and at `high` City and Northridge on both backends, where
`--load-builds` and `--load-pipelines` also limit what is built and compiled before the first measured frame. Intervals in which the page was paused (tab
hidden; or a ≥ 5 s gap with no main-thread or compile work, `isPausedInterval`) are left out of every number and
reported as `paused (tab hidden) N s` (`paused`, `trustworthy: false` in the JSON).

Habits that keep frames fast:

1. **Instance.** Use `PropInstancer` for props, the instanced systems (foliage, particles, decals, debris, weather,
   wildlife), `CharacterBodies` (one draw per body kind) and traffic batches (one draw per archetype).
2. **Use uniforms, not recompiles.** Change values through TSL `uniform(...).value`, flash-light slots and `set()` on
   non-chain keys.
3. **Do not allocate in `onFixedUpdate` / `onRender`.** Reuse scratch vectors, and use `queryInto`, `each`, the `out`
   parameters of `CollisionWorld` queries and `SpatialHash2D.queryInto`.
4. **Keep transparent things out of the pre-pass** (`hideFromPrePass`). Otherwise AO and SSR treat them as solid.
5. **Stay inside the 16-texture / 8-buffer limits by construction** (§2.8). Test the counts in Node rather than
   finding out on a user's GPU.
6. **Respect GLB axes.** glTF assets may face +Z or −Z; check before driving limbs or wheels.
7. **Dispose.** Every engine system that owns GPU resources has an idempotent `dispose()`; scenes should call them in
   `onExit` / `dispose`.

---

### 11.4 Occlusion culling (WebGPU, 6.16; pooled, terrain and grass in 7.2)

`OcclusionCuller` (`src/webgpu/core/occlusion.ts`) skips instances hidden behind nearer geometry, on the GPU:

```ts
const occlusion = new OcclusionCuller(pipeline.renderer);
occlusion.register(trees, { pad: 1.2 });   // an InstancedMesh: write instanceMatrix / count as usual
occlusion.register(bigBlock);              // a plain mesh: drawn or not, as a whole
occlusion.register(grassChunk, { whole: true, pad: 1 });   // one box round every instance: all of them or none
occlusion.register(terrain.mesh, { instanceBounds: terrain.occlusionBounds });   // boxes the game writes per instance
pipeline.setDeps({ ...deps, occlusion });  // buildPost(…, { …deps, occlusion }) without GamePipeline
pipeline.set('occlusion', true);           // on by default from Medium up; Phone and Low default off
```

Each frame it works in two steps, around the depth pre-pass:

1. A compute pass picks the instances visible last frame that are inside the view now. The pre-pass draws them.
2. A farthest-depth pyramid is built from that depth. Every instance's box is tested against it, and only the
   visible ones reach the main pass (compacted on the GPU, indirect draws).

Nothing pops: the depth is this frame's real geometry from this camera. A newly visible instance is drawn the frame
it appears; it is missing only from that frame's pre-pass depth (AO / SSR, one frame).

What to know:

- **Only the culled camera's passes skip instances.** Shadow maps, mirrors, probes, other cameras and orthographic
  (top-down) views draw the whole batch. Each batch gets a twin child mesh for the culled view
  (`setRenderObjectFunction`).
- **Bounds must hold the mesh**, after the vertex shader. Three kinds:
  - default: the geometry's bounding box per instance, grown by `pad` (5 cm, 55 cm when the material moves vertices);
  - `whole: true`: one box round all the instances (recomputed when `instanceMatrix` changes), and the batch is drawn
    whole or not at all. No per-instance work: for dense batches of small things, such as Render Lab's 24 m grass
    chunks (`grass.occlusionBatches`). A plain mesh is always whole. The batch may swap its index buffer (near / far
    blades) without a rebuild;
  - `instanceBounds`: a `BufferAttribute` of 6 floats an instance (min xyz, max xyz, mesh-local) that the game writes
    with the instances, for geometry a shader places. The quadtree terrain provides one (`occlusionBounds`): each
    leaf's box with the exact height range of the baked map its vertex shader samples, skirts included.
  GPU-placed particles, skinned and morphing meshes can't be registered; multi-material meshes are skipped.
- **Cost (7.2):** batches share one pool: one decision dispatch for all of them, one copy pass per per-instance
  layout, one previous-matrix copy and one counter read-back, plus the pyramid. Render Lab's 32 batches (trees,
  flowers, reeds, the terrain, 25 grass chunks) take 19 dispatches a frame (8 of them the pyramid at 640×360); 6.16
  took 5 per batch. This needs `indirect-first-instance` (most desktop GPUs; check `occlusion.merged`): without it every
  batch is a pool of its own: 2 dispatches a frame for a whole batch, 5 for the others (93 for Render Lab). Register or unregister at
  load time: either rebuilds the culler's kernels.
- **Draws don't go down:** each batch still issues its indirect draw (empty when everything is culled). Triangles
  and vertex/shading work do.
- **A depth pre-pass is required.** With `occlusion` on, the chain keeps the pre-pass even where `mobileBandwidth`
  would drop it. That's why Phone and Low default off.
- **WebGL 2:** off. There are no compute shaders, storage buffers or indirect draws there.
- **Debug:** Show → `occlusion culling` draws the culled instances in pink through everything. `occlusion.stats`
  holds the live counters (instances culled by frustum vs occlusion, drawn, triangles occluded), read back every 30
  frames. Render Lab prints them in its stats line.
- **Where it pays:** dense, layered scenes. In Render Lab's forest it removes 700+ hidden trees and flowers (~130k
  triangles) and 1.3–2.4 ms of ~20 ms in the densest views. Curbside's City is open streets with props in front of
  façades: occlusion saves nothing measurable there (`docs/OCCLUSION_STUDY.md`), so Curbside doesn't register its
  batches.
- **Check it** with `scripts/occlusion-check.mjs` (real GPU). It compares screenshots with culling on and off,
  standing and along a moving path, and times both. `scripts/occlusion-headless-check.mjs` runs the same comparison
  and the counters on SwiftShader, on any box (no timings). To measure a new scene first, use
  `scripts/occlusion-probe.mjs`.

### 11.5 View culling of instanced batches (6.17)

three culls whole objects against the view, not the instances of an `InstancedMesh`. A batch spread across the map
(traffic, street-light orbs, roofs, props) is drawn whole wherever the camera looks. `InstanceCuller`
(`src/webgpu/core/instanceCuller.ts`) fixes that on the CPU, on WebGPU and WebGL 2. `GamePipeline` makes one and runs
it every frame:

```ts
const cull = pipeline.instanceCuller;
cull.register(signalOrbs);                          // an InstancedMesh: write instanceMatrix / count as usual
cull.watch(city.group);                             // every batch under a subtree, as they come and go
cull.watch(scene, (m) => m.name.startsWith('traffic'), { depth: 1 });
cull.watch(props.group, () => ({ pad: 0.6 }));      // a filter can return options
cull.enabled = false;                               // A/B
```

- **Only the camera's own passes are culled** (its pre-pass and scene pass). Shadow maps, reflections, probes and
  other cameras draw the whole batch. Each batch gets a twin child mesh with the visible instances, and a
  render-object function decides which of the two a render draws.
- **Bounds:** each instance's sphere is the geometry's bounding sphere through its matrix, plus `pad` (default
  0.25 m). Leave out batches whose vertices a shader moves further (GPU-placed particles, wind on tall trees without
  a pad), skinned and morphing batches, and batches registered with the `OcclusionCuller`.
- **Cost:** one sphere test per instance per frame. The visible instances are copied and uploaded only when the
  visible set or the game's data changed. In Curbside it is ~0.2 ms of CPU for ~56 batches and ~4,200 instances,
  less than three saves by issuing fewer draws.
- **Without `GamePipeline`:** call `cull.begin(camera)` right before the frame renders (after the game has written
  its batches and placed the camera) and `cull.end()` after it. Outside that window every camera draws the originals.
- **Prewarm:** `GamePipeline.prewarm` draws the twins as well, so their pipelines compile behind the loading screen.
- `cull.stats` holds the last frame's counters: batches, instances, drawn, culled, triangles culled, uploads and CPU
  ms. `scripts/view-cull-check.mjs` checks Curbside on a real GPU: GPU and CPU time on and off, and frozen screenshots.
- A plain mesh doesn't need this: give it a bounding sphere that fits and leave `frustumCulled` on. `GroundRibbons`
  now does that for its live marks.

### 11.6 Uniform uploads (6.17.1)

`createGpuRenderer` merges each uniform buffer's dirty ranges that lie up to 1 KB apart into one upload, on both
backends (`src/webgpu/core/uniformUploads.ts`). three would otherwise make one `writeBuffer` / `bufferSubData` call
per gap between changed uniforms: ~1,500 calls a frame in Render Lab, ~300 after. `mergeUniformUploads: false` in
the renderer options turns it off; `uniformUploadMerge.enabled` switches it live. `scripts/uniform-upload-check.mjs`
measures it. Measure at a canvas size the GPU keeps up with: when the GPU is the bottleneck, the main thread waits
inside these calls and their time is the GPU's.

### 11.7 Textures the lighting depends on

Every standard and physical material is lit through two textures: `scene.environment`, and a 16 × 16 table (`DFG_LUT`)
three sends to the GPU once per page. If either holds nothing usable, those materials are drawn black, with no error.
Safari can drop GPU work without saying so, so the engine looks:

- `createGpuRenderer` reads the table back after it was sent and sends it again if it isn't there. Until then the
  shaders use the table's average (`src/webgpu/core/dfgGuard.ts`).
- `GameSky` and `buildProbe` bake each new environment into a spare target, read it back without waiting, and only then
  copy it over the one in use (`src/webgpu/core/checkedEnvironment.ts`). So a re-bake shows a few frames after it was
  asked for. A bad one is refused and made again. The very first is used at once, and wiped if it was bad.

`pipeline.lighting` has the counts. The debug panel and a saved session show them, with each fault and when it
happened. `npm run test:lighting` breaks both on purpose, on both renderers.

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

---

## 13. 6.1–6.10 Systems Reference (Core vs. Kits)

Every code sample in this section is extracted into [`tests/docs/`](../tests/docs/) and typechecked by
[`tests/docsSnippets.test.ts`](../tests/docsSnippets.test.ts). Each subsection is tagged with its `7.0`
layer (`core` or `kit:<name>`, see [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md)).

### 13.1 AgX Colour Grade, `toneMapNode` and Threshold Bloom (`core`)

`src/webgpu/grade/agxGrade.ts` implements a custom AgX tone curve followed by a 7-uniform colour grade (exposure,
dark/bright saturation, pink mids, contrast, shadow tint, highlight tint). Pass it into `GamePipeline` via
`toneMapNode` and enable `bloomThreshold: true` so `EnergyBloomNode` runs in additive threshold mode (all parameters
are uniforms — zero shader recompiles across a day/night cycle). Compiled snippet: [`tests/docs/renderingAndLook.ts`](../tests/docs/renderingAndLook.ts).

```ts
const gradeU = createAgxGradeUniforms(AGX_GRADE_PRESETS.default);
const pipeline = await GamePipeline.create(scene, camera, {
  toneMapNode: (hdr) => agxGradeNode(hdr, gradeU),
  bloomThreshold: true,
  exposure: 1.0,
});
pipeline.setBloomThreshold(0.82);
pipeline.setBloomStrength(0.62);
gradeU.setExposure(1.38);
```

### 13.2 Background Settings Apply (`core`)

Quality-tier and post-chain switches previously blocked rendering for several seconds on WebGPU while pipelines
recompiled. Wrap any `CHAIN_KEYS` or `setQuality()` mutation in `pipeline.applySettingsAsync(...)`: the old chain
keeps rendering smoothly behind a short *"Applying graphics settings…"* badge and swaps only after the new pipelines
are ready. Compiled snippet: [`tests/docs/renderingAndLook.ts`](../tests/docs/renderingAndLook.ts).

```ts
onBadge(true);
try {
  await pipeline.applySettingsAsync(() => {
    pipeline.setQuality(nextTier);
  });
} finally {
  onBadge(false);
}
```

### 13.3 Neon Reflections on Wet Roads (`fresnel-engine/urban`)

`NeonReflectRenderer` (`src/webgpu/grade/neonReflect.ts`) projects packed emissive rooftop/sign sources
(`packNeonSources`) onto wet road planes in **1 additive instanced draw** at night (`0` draws by day), masked to
roads by `onGridRoad` (or a custom `isOnRoad` predicate). Compiled snippet: [`tests/docs/renderingAndLook.ts`](../tests/docs/renderingAndLook.ts).

```ts
const neonReflect = new NeonReflectRenderer(128);
const packed = packNeonSources(sources);
scene.add(neonReflect.mesh);
neonReflect.update(packed, camera.position, 1.0, 0.85);
```

Lay the streaks over whatever writes depth on your road (`y`, 0.05 m unless told otherwise). For a camera low over the
road beside big signs, `near: { within: 20, keep: 0.35 }` softens the light and its grain close by.

### 13.4 Water Systems and Map Water (`core`)

The engine ships three complementary water layers:
- `WaterSurface` (`src/world/water.ts`): single shared Gerstner wave table for CPU buoyancy + GPU displacement.
- `CrestOcean` (`src/webgpu/water/ocean.ts`): open-sea surface with Snell's window, subsurface scatter, Fresnel sky
  reflection, CPU `sample(x, z, t)`, and optional `OceanWakeSource` wake input.
- Multi-resolution lake (`src/webgpu/water/water.ts`): 4 Gerstner cascades (`256²`), CDClipmap mesh, geometric
  refracted caustics (`addCausticsTo`), rain ripples (`rainRippleSlope`), and `WakeField` wakes.
- *Map water integration (6.9.0 / `ext/map-fidelity`)* applies these to map `water` polygons (Test Lake basin, Low
  Key sea/harbor) with tier-scaled cascades and zero mid-game compiles. Compiled snippet: [`tests/docs/renderingAndLook.ts`](../tests/docs/renderingAndLook.ts).

### 13.5 Humanoid Rig and People LODs (`kit:characters`)

`src/assets/humanoid/` provides a standard 18-bone articulated rig (`rig.ts`, `HUMANOID_RAGDOLL` mapping every bone
to the 17 ragdoll particles), procedural body & clothing geometry with near/far LODs (`body.ts`, `shapes.ts`),
26 procedural clips (`clips.ts`), IK/FK posing (`pose.ts`), and deterministic GLB export (`humanoidGlb`,
`scripts/build-people.ts`). Crowds draw in one GPU-skinned instanced batch per body type via `CharacterBatch`
(`src/assets/characterBatch.ts`). Compiled snippet: [`tests/docs/humanoidAndInput.ts`](../tests/docs/humanoidAndInput.ts).

#### Hands and feet on things that move

A baked clip knows nothing of the rail a hand is on. For climbing into a boat, sitting in one that heaves or stepping
up onto a quay, say where hands, feet and hips are instead, on what, and when:

- **`HumanoidStance`** is one moment: hips, back, head and gaze, and each hand (`armL`, `armR`) and foot (`legL`,
  `legR`) in the world, with a `hold` of 0 to 1. Two stances blend (`mix`), and one can be `carry`-ed by something that
  moves.
- **`HumanoidPuppet(rig, size)`** bends a rig to a stance: `pose(stance, dt)`. With `hold` 1 the hand is exactly there, and
  the body gives way to keep it so (`gave` says how far). `read(bone, stance)` takes the pose over from a clip.
- **`CharacterActor.poseAs(rig)`** shows a player's own model as a puppet's rig stands, for one rendered frame: call it after
  `interpolate`. The next `update` gives the body back to its clips.
- **`HumanoidFrame`** is a thing to hold on to: `from(object)` or `set(position, quaternion)`, every frame.
- **`HumanoidMove`** is a timed movement. `body`, `back`, `hand`, `foot`, `look` and `rest` write keys, each in a named
  frame, and `walk` plants steps through a list of `HumanoidWalkPoint`s. `sample(t, frames, puppet, stance)` works the stance out
  from where the frames are now, so a hand stays on a rail that heaves. Points are `HumanoidPoint`s, in metres; bones go by
  their `HumanoidBone` names.
- **Passages** write the keys for you, for any size of person and for a `ClimbRail`, `ClimbLedge` or `ClimbSeat` you
  describe: `hangOnLine` (on a grab line in the water), `moveAlongLine` (hand over hand), `haulOut` (out of the water, over the
  rail, onto the feet), `stepOver`, `stepUp`, `sitDown`, `standUp` and `dropIntoWater` (a jump, or sitting on the edge first with
  `careful`). `tempo`, `lead` and `breath` make two people do the same thing differently.
- **`HumanoidSwimmer`** swims, treads water and waves; **`HumanoidSitter`** sits on a seat that moves, leans against it,
  takes hold when it gets rough and looks about.
- **`HumanoidHandover`** goes from what the body was doing to the next stance without a jump: `start(stance, frame,
  seconds, drift)`, then `apply(dt, frame, stance)` before `pose`.

```ts
import { haulOut, HumanoidFrame, HumanoidMove, HumanoidPuppet, HumanoidStance } from 'fresnel-engine/characters';

const puppet = new HumanoidPuppet(model.cloneRig()!, 1), stance = new HumanoidStance(), move = new HumanoidMove();
const frames = { rail: new HumanoidFrame(), water: new HumanoidFrame() };
haulOut(move, 0, puppet, { on: 'rail', water: 'water', floor: 0.45, top: 0.37, radius: 0.28, grips: { L: [0.25, 0, -0.27], R: [-0.25, 0, -0.27] } });
model.followRig(puppet.rig);
// Every frame: +Z of both frames leads inboard, the rail's origin is on the floor under the rail.
frames.rail.from(railObject);
frames.water.from(waterObject);
move.sample(t, frames, puppet, stance);
puppet.pose(stance, dt);
```

Nothing here allocates per frame. Storm Rescue's `external/storm-rescue/src/boarding.ts` uses all of it for eight people
and a boat in a storm; `tests/stormRescueBoarding.test.ts` measures that no hip, hand or foot jumps and no hold slips.

### 13.6 Active Ragdolls and `RagdollBudgetPool` (`kit:characters`)

`CharacterActor` (`src/physics/character.ts`) drives the 18-bone humanoid skeleton with 2-bone leg IK during locomotion
and a 17-particle Verlet ragdoll on knockdown (`triggerRagdoll`, `RAGDOLL_REST_HEIGHT` so bodies never sink into the
road). `ActiveRagdollController` (`src/physics/activeRagdoll.ts`) layers PD posture drives, soft joint limits, impact
whip, muscle weakening/recovery, airborne bracing/head-tuck, hand/foot/head twist, and self-collision on top.

To keep crowds affordable, share one `RagdollBudgetPool` across the player (highest priority) and pedestrians, capped
by `RAGDOLL_ACTIVE_LIMIT` (`phone: 2`, `low: 3`, `medium: 4`, `high: 6`, `ultra: 8`). Bodies past the active cap fall
back to simple Verlet ragdolls (and then fall clips), and resting bodies release their slot automatically. Compiled
snippet: [`tests/docs/release6100.ts`](../tests/docs/release6100.ts).

```ts
const pool = new RagdollBudgetPool(tier);
pool.acquire(playerOwner, playerCtrl, 100);
pool.acquire(pedOwner, pedCtrl, 1);
```

### 13.7 Input Layer: Steer Shaping, Handling Tuning, 1P and Chase Look (`core` + `kit:vehicles`)

- **Input (`core`, `src/input/`):** `ActionInput` binds physical key codes to held/pressed actions; `VirtualController`
  and `TouchControls` provide floating sticks, steer shaping, pedal zones, and haptics on touch devices.
- **Handling tuning (`kit:vehicles`, `src/physics/handlingTuning.ts`):** `tuneSpec(baseSpec, tuning)` applies live
  `HandlingTuning` sliders (grip, etc.) without mutating base vehicle specs.
- **Camera (`core`, `src/core/camera.ts`):** `GameCameraRig` supports `chase` (vehicle-scaled framing), `thirdPerson`,
  `firstPerson` (eye-locked to interpolated render pose with cockpit offset), and `orbit` views. Compiled snippet:
  [`tests/docs/humanoidAndInput.ts`](../tests/docs/humanoidAndInput.ts).

### 13.8 UI Kit and HUD Screens (`core` + `kit:urban`)

`src/ui/` provides an engine-generic, DOM-light UI kit (`core`):
- Navigation & overlays: `MenuStack`, `MenuNav`, `ConfirmArm`, `RotateOverlay`, `CountdownOverlay`, `TitleScreenShell`,
  `PauseOverlayShell`, `SettingsSheet`, `ToastBanner`, `SpeechBubbleOverlay`.
- Game HUD & flow screens (`src/ui/hudScreens.ts`): `WantedHudModel` / `WantedHudWidget`, `ScoreHudWidget`,
  `RadioToastWidget`, `AreaCardWidget`, `MomentCardWidget`, `CharacterPickerScreen`, `HowToPlaySheet`,
  `EndRunOverlay` (WASTED / BUSTED), `JobCompleteCard`, `PerkPickerOverlay`, `StampBanner`, `FullMapOverlay`.
- Urban map widgets (`kit:urban`): `radar.ts`, `worldMap.ts`, `mapProjection.ts`. Compiled snippet:
  [`tests/docs/uiAndStory.ts`](../tests/docs/uiAndStory.ts).

### 13.9 Story State Machines (`core`)

`src/core/storyState.ts` decouples game-flow state from rendering and DOM:
- `LifeCycleStateMachine`: WASTED (`3.0 s` → `hospitalSteps`), BUSTED (`3.5 s` pull-out → `policeSteps`), and
  post-opening save load (`safeHouse`).
- `ColdOpenMachine`: timed chase/crash/fallback sequencing (`COLD_OPEN_CHASE_WAIT`, `COLD_OPEN_CRASH_BY`,
  `COLD_OPEN_GIVE_UP`).
- Arc & job progression helpers: `storyArcOf`, `storyArcRings` (day/night split), `nextStoryJobInArc`,
  `storyReplayJob`. Compiled snippet: [`tests/docs/uiAndStory.ts`](../tests/docs/uiAndStory.ts).

### 13.10 Tier-Sized Pools (`core` + `kit:urban`)

`QualityManager` (`src/core/qualityManager.ts`) selects and adapts `QualityTier` (`phone` → `ultra`). Games size
their instanced pools per tier (for example, Curbside has fewer cars, people and effects on `phone` than on
`high`/`ultra`, set in `examples/curbside-city/tierSizes.ts`, and scales `PropInstancer`, `CharacterBatch`, and shadow/bloom passes) so every tier stays inside
its draw and triangle budget without mid-game reallocations. Compiled snippet: [`tests/docs/perfAndBench.ts`](../tests/docs/perfAndBench.ts).

### 13.11 `EffectsSystem`, Late Layer and `CurbsideFx` (`core` + game VFX)

- **`EffectsSystem` & late layer (`src/vfx/effects.ts`, `core`):** unified explosion, fireball, shockwave, fire, smoke,
  sparks, and debris renderer attached to `GamePipeline`'s dedicated late transparent pass (*after* TAA and motion blur,
  *before* bloom and the AgX grade) with zero velocity-buffer writes — eliminating temporal smearing behind burning
  vehicles.
- **`CurbsideFx` & KTX2 SFX Lab flipbooks (`examples/curbside-city/curbsideFx.ts` + `src/vfx/sfxFlipbook.ts`):**
  combines offline-baked KTX2/Basis flipbook atlases (MIT, `octopus7/rustlab`, credited in `ASSETS_CREDITS.md` —
  `flashover` fireballs, `inferno` flames, `airburst` shockwaves, `spiral-flare` sparks, `catalyst-flare` muzzle
  flashes) with procedural sky-lit rising smoke columns. Compiled snippet:
  [`tests/docs/release6100.ts`](../tests/docs/release6100.ts).

### 13.12 Asset-Credits Rules and `bench:ci` Budgets (`core`)

- **Asset credits (`ASSETS_CREDITS.md` + `tests/assetCredits.test.ts`):** Every file under `examples/public/assets/`
  must be listed (by exact path or glob in backticks) in [`ASSETS_CREDITS.md`](../ASSETS_CREDITS.md) with author,
  licence, and source or generator script. `npm test` fails if any asset is undocumented or any backticked asset path
  does not exist.
- **`bench:ci` budgets (`scripts/bench.mjs` + `BenchScenarioRunner`):** `npm run bench:ci` runs Curbside across
  `idle`, `combat`, `chase`, `fpview`, `hoodview`, `chaseview`, `fpboom` and `eventview` on `phone` (WebGPU + WebGL 2) plus
  `webgpu:high:idle`, enforcing:
  - **Phone draw budget:** `<= 165` draws (`--draw-budget=165`).
  - **Phone triangle budget:** `<= 310,000` tris (`--tri-budget=310000`).
  - **Zero mid-game compiles:** `0` pipelines, `0` node builds, `0` post rebuilds after warm-up (`--budget=0`).
  - **What a load builds** (at `high`, in CI): shaders written and pipelines compiled before the first measured frame
    (`--load-builds`, `--load-pipelines`). Counts, so the same on a slow machine.
- **Adding a scenario:** Define a `BenchScenarioDef<Ctx>` (`name`, `duration`, `setup`, `steps`, `update`, `teardown`),
  register it with `BenchScenarioRunner`, and include its name in `--scenarios=...` in `package.json`. Compiled
  snippet: [`tests/docs/perfAndBench.ts`](../tests/docs/perfAndBench.ts).

### 13.13 Island Builders (`examples/curbside-city/island/`)

Curbside's 1:1 map look is assembled from pure, fixture-pinned builders under `examples/curbside-city/island/`
(composed by `buildIslandLook` in `islandLook.ts`):
- **`islandPaving.ts`:** `buildPavingGeometry` + `buildDecks` + `pavingMaterial` (roads, curved junctions, sidewalks,
  car parks, driveways, raised bridges/overpasses, crosswalks and lane markings in a handful of batched draws).
- **`islandBuildings.ts`:** `planIslandBuildings` + `createIslandBuildings` (Key West pitched-roof cottages, porches,
  shutters, motels, boathouses, shops, and roof/facade signage).
- **`islandGround.ts`:** `bakeMapField` + `createIslandGround` (baked signed-distance coast/sand/rural field driving
  patchy grass, wet shoreline, animated swash/foam, turquoise shallows with caustics, and country lawns/verges).
- **`forest.ts`:** `forestIsland` + `scatterForest` + `dressMountainFoot` (Northridge conifer/hardwood forest canopy
  and mountain-foot undergrowth).
- **`relief.ts`:** `bakeRelief` (3D mountain and gorge relief meshes replacing flat ground polygons).
Compiled snippet: [`tests/docs/release6100.ts`](../tests/docs/release6100.ts).

### 13.14 `MapCityBuilder` Skip Options and `PropInstancer` `modelPaints` (`kit:urban`)

When a game renders its own specialized geometry (such as Curbside's 1:1 island builders) while keeping `MapCityBuilder`'s
collision registration, road graph, and breach metadata, pass the granular skip flags in `MapCityBuilderOptions`
(`src/world/cityMap.ts`):
- `skipPaving`, `skipLotBuildings`, `skipGround`, `skipWaterfront`, `skipCityZones`, `skipFlatMountains`,
  `styledLotDressing: false`, and `propModelPaints: true`.
- `PropInstancer` (`src/world/propInstancer.ts`) accepts `{ modelPaints: true }` so GLB props render in their authored
  matte vertex/material paints at each prop's exact `scale` (instead of overriding them with unit-scale procedural PBR
  detail maps). Compiled snippet: [`tests/docs/release6100.ts`](../tests/docs/release6100.ts).
