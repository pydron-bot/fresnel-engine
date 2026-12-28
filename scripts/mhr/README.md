# Meta's human rig as a body for DMS: the scripts of the trial

Nothing here runs in a build. The page `examples/features/measured-body/` reads only `human.body`, which is in the repository.
Results and advice stand in `docs/roadmap/engine-status.md`, Job 28.

1. Download `mhr-assets-v1-common.zip` and `mhr-assets-v1-lod4.zip` of [MHR v1.2.2](https://github.com/facebookresearch/MHR/releases/tag/v1.2.2) to a folder outside the repository, and unpack them into `common/` and `lod4/`. `convert.py` needs NumPy, `truth.py` also PyTorch and the source of MHR.
2. Make the file, find the poses DMS reaches, make it again with the 32 corrections that matter most in them:

```sh
python -I scripts/mhr/convert.py <data> plain.body
npx vite-node scripts/mhr/poses.ts -- plain.body poses.bin
python -I scripts/mhr/convert.py <data> examples/features/measured-body/human.body --modes 32 --poses poses.bin
```

3. Hold it against MHR itself, for 20 bodies and poses:

```sh
python -I scripts/mhr/truth.py <data> <MHR source> <truth>
npx vite-node scripts/mhr/check.ts -- <truth> examples/features/measured-body/human.body
```

4. `measure.ts` prints weights, inertia and thickness beside DMS's. `batch.ts` runs DMS's own batch and realism runs with them.
