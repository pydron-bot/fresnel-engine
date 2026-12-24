# Storm Rescue: the independent game check

RC53 asks whether the published package is enough to make and ship a game. [Storm Rescue](../../external/storm-rescue/README.md) is the answer: a five-to-ten-minute boat rescue that lives in `external/`, has its own `package.json`, and imports nothing but documented `fresnel-engine` exports.

```sh
npm run build
npm run test:external                      # add --out=<dir> for screenshots, --backend=webgl for one renderer
```

The [check](../../scripts/external-game.mjs) runs on every push and pull request:

1. Packs the engine, copies the game to a temporary directory outside the repository and installs the packed file.
2. Fails on an import that leaves the game, on an entry point the package doesn't export, and on an engine name that no shipped document mentions.
3. Typechecks and builds against the installed package.
4. Plays to the results screen on WebGL 2 and on WebGPU, one ending each, at the size of a phone. Every fifteen seconds of the voyage it must be within the phone budget of 165 draws and 310,000 triangles.
5. Turns the network off, reloads and carries on from the checkpoint.
6. Publishes a second release with a new save format. It downloads behind the first, starts on the next launch and keeps the checkpoint.
7. Puts the first release back, finds the checkpoint it left, then releases the second again and finds that one too.

The site carries the game too: `npm run build:storm-rescue` builds it the same way, on the packed engine, into `dist-demo/storm-rescue`, and `npm run test:pwa` starts it from there without a network before anything is published. Its address is `https://deeek.org/fresnel-engine/storm-rescue/`. No page links to it yet.

The story, the chart and the boat are also [unit tested](../../tests/stormRescue.test.ts): both endings can be sailed without a browser, no line is too long for its box, and nobody is stranded where the boat can't float.

## What the game was missing

Each of these stopped Storm Rescue from being built on the package as it was. All are closed.

| Gap | Now |
|---|---|
| Offline play, installation and updates were scripts inside this repository | `fresnel-engine/offline` and `fresnel-engine/vite`. Curbside and TETHER use the same code. |
| No sea that changes from calm to storm, knows a coast, or takes light at night | `StormSea` |
| No wake for an open sea | `FoamField` |
| Boats were bound to one sample boat on a flat lake | `BuoyantHull`: any size, any water with a height, contacts from any collision system |
| A phone had an empty sky without the volumetric clouds | `CloudSheet`: one dome lit by the sky's own colours |
| Terrain colours, snow and the seabed were fixed | `palette`, `snowLine`, `rockAt` and `floor` on `TerrainSystem` |
| The new foliage was exported but not described anywhere | [Biomes](../WEBGPU_MODULES.md#biomes-hyper-foliage) |
| A music layer could only be flipped, so game state couldn't drive it | `MusicDirector.setLayer` |
| Any cast of characters asked for `weapons.glb`, and logged a missing file | Fetched only for a cast that can hold something |

## What it doesn't show

- The engine isn't on npm. The check installs the packed file, and so does anyone else who builds the game ([how](../../external/storm-rescue/README.md#play)).
- It is played by software rendering in Chromium. Nobody has measured it on a phone, or heard it on one.
- It lives in this repository. The [roadmap](production-plan.md#independent-game-test--storm-rescue) wants it in one of its own, made with Studio, and changed by somebody else.
- The island is one piece, not several streamed tiles.
