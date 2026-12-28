# Meta's human rig as a body for DMS

Nothing here runs in a build. The engine reads only `src/experimental/people/human.body`, which is in the repository.
Results stand in `docs/roadmap/engine-status.md`, Jobs 28 (the trial) and 35. The trial's corrections for bent joints are on `feat/dms-body`.

1. Download `mhr-assets-v1-common.zip` and `mhr-assets-v1-lod4.zip` of [MHR v1.2.2](https://github.com/facebookresearch/MHR/releases/tag/v1.2.2) to a folder outside the repository, and unpack them into `common/` and `lod4/`. `convert.py` needs NumPy, `truth.py` also PyTorch and the source of MHR.
2. Make the file:

```sh
python -I scripts/mhr/convert.py <data> src/experimental/people/human.body
```

3. Hold it against MHR itself, for 20 bodies and poses:

```sh
python -I scripts/mhr/truth.py <data> <MHR source> <truth>
npx vite-node scripts/mhr/check.ts -- <truth> src/experimental/people/human.body
```

4. `measure.ts` prints weights, inertia and thickness beside DMS's. `judge.ts` runs DMS's scenes and realism score with one body over many seeds, `tune.ts` looks for better settings on other seeds.
