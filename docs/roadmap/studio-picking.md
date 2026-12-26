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
