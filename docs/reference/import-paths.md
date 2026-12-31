# Import paths and what is promised

<!-- Made by scripts/docs/entry-points.mjs. Change the sentences there, then run npm run docs:sync. -->

The engine is one package with 10 import paths. You take each name from the path it lives in. A bundler such as Vite leaves the rest out of your game.

```ts
import { EngineLoop, InputManager, CollisionWorld } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';
import { CharacterActor } from 'fresnel-engine/characters';
import { VehicleActor, BoatActor } from 'fresnel-engine/vehicles';
import { RoadGraph, TrafficSystem } from 'fresnel-engine/urban';
import { PlayerHealth, resolveHitscan } from 'fresnel-engine/combat';
import { applyBandedRimShader, BroadcastPost } from 'fresnel-engine/stylized';
import { installOffline } from 'fresnel-engine/offline';
```

Two are missing there on purpose. `fresnel-engine/vite` belongs in `vite.config.ts`, and names from `fresnel-engine/experimental` may change in any release.

## What each path is for

- **`fresnel-engine`** Start here. The loop, input, camera, saves, terrain, weather, particles, walls and rays, sound, and parts for menus and a HUD.
- **`fresnel-engine/webgpu`** Everything that draws: the renderer, the sky, quality settings, effects, water, plants and materials.
- **`fresnel-engine/characters`** People: a body with bones, walking, falling over, and a crowd in few draws.
- **`fresnel-engine/vehicles`** Cars, motorcycles and boats, with damage, engine sound and a driver that finds its own way.
- **`fresnel-engine/urban`** Towns: roads, sidewalks, traffic, people on foot, street furniture, a radar and a map.
- **`fresnel-engine/combat`** Shots, blasts, health and shields.
- **`fresnel-engine/stylized`** Looks that are not realistic: outlines, banded light, a television picture, and voices without words.
- **`fresnel-engine/offline`** Runs in the page. The game starts without a network, updates itself and goes on the Home Screen.
- **`fresnel-engine/vite`** Runs in Node, in your `vite.config.ts`, and never in the page. It writes the files that offline play needs.
- **`fresnel-engine/experimental`** New work: rigid bodies, animation, navigation, several players, worlds of tiles, Studio projects, and more.

There is no way into a file behind these paths. An import such as `fresnel-engine/dist/core/loop` fails, so a file can move without breaking your game.

## How many names, and how sure

Counted from the [export list](../../scripts/api/api.json) that ships with the package. Types count too.

| Import path | Supported | Experimental |
| --- | --- | --- |
| `fresnel-engine` | 924 | 19 |
| `fresnel-engine/webgpu` | 506 | 126 |
| `fresnel-engine/characters` | 436 | 19 |
| `fresnel-engine/vehicles` | 412 | 0 |
| `fresnel-engine/urban` | 524 | 5 |
| `fresnel-engine/combat` | 39 | 0 |
| `fresnel-engine/stylized` | 36 | 0 |
| `fresnel-engine/offline` | 21 | 0 |
| `fresnel-engine/vite` | 7 | 0 |
<<<<<<< HEAD
| `fresnel-engine/experimental` | 0 | 1,130 |
=======
| `fresnel-engine/experimental` | 0 | 1,104 |
>>>>>>> origin/feat/sound-complete

**Supported** means that the name stays. Before it goes, a release marks it deprecated and says what to use instead. It then keeps working until the next major version. A test fails when a supported name disappears without that notice.

**Experimental** means that the name may change or go in any release, without notice. You can build a game on it. Keep the engine's version fixed when you do, and read the release notes before you move.

Everything in `fresnel-engine/experimental` is experimental. So are some names in 4 other paths: `fresnel-engine`, `fresnel-engine/webgpu`, `fresnel-engine/characters`, `fresnel-engine/urban`. The [API reference](../../examples/learn/index.html) marks each of them, and [`standing.mjs`](../../scripts/api/standing.mjs) says why.

## What the promise does not cover

- **Parameters and members.** The test knows names and what kind of thing each is. A changed parameter is meant to be treated like a removal, but no test sees it.
- **The look of a picture, and its cost.** Both change as the renderer gets better.
- **Release candidates.** Until 9.0.0, a candidate may remove what an earlier candidate deprecated.

[Compatibility](../roadmap/compatibility.md) has the whole policy, for saved files too.

## three.js comes from you

`three` is a peer dependency: your project installs it, version 0.186.0 or newer. Newer ones are not all tested. The engine is built and tested with the exact version in its lockfile, 0.186.1.

In code that draws, import from `three/webgpu` and `three/tsl`. Add-ons that import plain `three` still work beside them, because both share one core. Do not make `three` an alias of `three/webgpu`.

## If an import fails

| Message | What to do |
| --- | --- |
| `has no exported member` | The name lives in another path. Search for it in the API reference. |
| `Cannot find module`, for a path above | Set `"moduleResolution": "Bundler"` or `"NodeNext"` in `tsconfig.json`. |
| `No "exports" main defined` | Something calls `require`. The package has only ES modules, so use `import`. |
| `is not defined by "exports"` | The import goes to a file inside the package. Use one of the paths above. |
| `Multiple instances of Three.js` | Two copies of three are installed. `npm ls three` shows who brings the second. |
