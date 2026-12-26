# Detailed model picking in Studio

## Baseline before adding a dependency

Measured on 5ecc03f2. Run `node scripts/studio-picking-bench.mjs` from the repository root. Chromium 153.0.8010.12 on a Core i5-8500T, no rendering or disk access inside the timings. Each cell gives the median and p95 in milliseconds across 60 calls after eight warm-ups. Each scene uses a fresh page.

| Trail valley plus imported GLB | Click | Surface drag | Four-dab brush stroke | Surface limit |
| --- | ---: | ---: | ---: | ---: |
| Starter alone | 0.1 / 0.1 | 2.2 / 2.6 | 8.7 / 8.9 | 0/60 |
| 10,000 triangles | 1.1 / 1.4 | 3.7 / 4.1 | 11.4 / 11.7 | 0/60 |
| 100,000 triangles | 10.4 / 10.9 | 25.5 / 26.7 | 11.2 / 11.6 | 0/60 |
| 500,000 triangles | 51.9 / 54.6 | 42.4 / 43.2 | 11.7 / 12.0 | 60/60 |

The regular 3 × 3 starter uses the real WorldView and marker post. The other scenes add one 28 m relief, an indexed height mesh exported to GLB in memory and imported with ModelCatalog. Files were 226,080, 2,215,692 and 14,033,304 bytes, within Studio's 32 MiB per-model limit. These are reproducible examples of detailed imports. They do not establish how often people use meshes this large.

- **Click** runs WorldView.pick on the scene. Cold clicks took 1.7, 5.5, 15.2 and 56 ms respectively.
- **Surface drag** measures placement setup and the first solved position with Lean on. The marker starts on the relief. The solver looks up both the destination and its initial support. At 500,000 triangles the times measure work before a refusal, with no pose returned. The limit is 4,096 work units per selected body.
- **Brush** measures a short classic terrain stroke including four raycasts, stamps and Ground.sync calls. The brush ignores the imported model. The normal and bounds updates are part of this time.

The relief exceeds four milliseconds at a practical import size of 2.2 MB. A spatial index is worth testing for these models. Keep changing ground and small props cheap.

## Release size baseline

`npm run build` produced 1,967 files in dist, 25,947,571 bytes including the 4,870,637-byte CLI. The following offline game was 1,779,402 bytes.

```sh
node dist/cli.mjs export tests/fixtures/formats/studio-mission-v1.fresnel.zip --preset single --out /tmp/picking.html
```


## Trial on the same machine

Kept the same fixtures, sample count and queries. The benchmark now waits for the background build after the cold click and requires a worker-built index before measuring a detailed model. Each cell gives median / p95 in ms.

| Trail valley plus imported GLB | Click | Surface drag | Four-dab brush stroke | Surface limit |
| --- | ---: | ---: | ---: | ---: |
| Starter alone | 0.1 / 0.1 | 2.3 / 2.6 | 9.3 / 9.6 | 0/60 |
| 10,000 triangles | 0.1 / 0.8 | 1.7 / 2.6 | 12.7 / 13.2 | 0/60 |
| 100,000 triangles | 0.1 / 0.2 | 1.7 / 2.1 | 12.4 / 12.8 | 0/60 |
| 500,000 triangles | 0.1 / 0.3 | 1.8 / 2.9 | 13.1 / 13.9 | 0/60 |

| Imported triangles | First click in ms | Background preparation in ms | Longest interval on a 4 ms timer during preparation |
| --- | ---: | ---: | ---: |
| None | 2.1 | 0 | — |
| 10,000 | 9.0 | 131 | 5.4 ms |
| 100,000 | 17.1 | 133 | 5.1 ms |
| 500,000 | 59.1 | 317 | 6.0 ms |

Cold clicks still use the original raycast. A first tap on the largest model can still cost several frames. While the worker runs the same full scan remains available, so an immediate drag can still reach the limit. The timer measures responsiveness during the build only. It excludes the first raycast and cannot predict real phone frame rates. The terrain brush has no demonstrated speedup. Its per-dab terrain update changes the mesh, so the prototype leaves that path alone.

## How it works

Classic, Worlds and the Studio shell opt into an editor raycaster. No prototype changes. A local module worker builds a tree on the first qualifying query, one geometry at a time, from copies of the position and index buffers. The renderer keeps its buffers. A weak cache shares the result across instances of an imported model. Attribute replacement, position or index version changes and geometry disposal invalidate it. Disposing a replaced model also prevents a pending reply from attaching to its successor. As for rendering, a caller that edits an array in place must mark the attribute for update.

The tree narrows the candidates. Three performs the actual mesh hits using the original transforms and face order, including near/far, side, normals and texture coordinates. The Surface solver tests the same ordered candidates with its own face and support rules. Its hard limit remains 4,096 units per selected root, charging each group of up to 128 triangles tested. Dense overlap falls back to the ordinary scan. The original time allowance on a transient preview is separate from this count. Neither the index nor the placement work limit consults a clock.

Meshes below 10,000 triangles, skinned or instanced models, morph positions, custom raycasts, material arrays and incompatible attribute layouts use the ordinary path. Ordinary moving and mirrored rigid objects reuse a local tree. Missing worker support leaves the editor usable. The worker ends three seconds after its last model and a new one starts for the next. A worker that failed is not tried again on that page. Every box of the index is widened by a millionth of the model's size and distance, because Three can meet an edge a little outside its box once the ray is turned and stretched into the model's space.

## Dependency and release checks

Inspected the published [three-mesh-bvh 0.10.1](https://github.com/gkjohnson/three-mesh-bvh) archive before installation. It has no install hook. The optional worker wrappers contain relative fetches for bundled workers. Studio uses its own worker. No requests to a third-party host surfaced in the source review. Installed with scripts disabled and checked that the installed directory matched the inspected archive. The exact development dependency and [MIT notice](../../ASSETS_CREDITS.md) are in the repository.

An initial shared import added roughly 51 KB to the test game. The editor now passes its own raycaster to the shared viewport. The normal player uses the original Three raycaster. The parameter changes the bundled text and its compression. The CLI packs the four players together.

| Output | Before, bytes | After, bytes |
| --- | ---: | ---: |
| dist, 1,967 files including CLI | 25,947,571 | 25,947,911 |
| CLI | 4,870,637 | 4,870,977 |
| Offline mission | 1,779,402 | 1,779,402 |

All 1,966 other dist files matched by SHA-256. The exported HTML has the same size and a different hash. The bundle check examines the actual input graph for each player and the command line. It fails if the editor picker or the dependency enters any of them.

```sh
npm run test:studio-picking
node scripts/studio-picking-bench.mjs
npm test -- tests/studioPicking.test.ts tests/surfaceSnap.test.ts tests/surfaceReview.test.ts
npm run test:studio-snapping
```
