# 03 · Source manifests

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Inspect GLB hierarchy, bounds, materials, animations and dependencies in Studio. See `2c6949d` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/assetPipeline.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes offline texture and LOD derivatives.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/03-progress.md`.

Embedded assets now include counts, size and a deterministic FNV change marker. Renames preserve IDs and mismatches reject the whole import. Four project tests passed.

Run `npm test -- tests/project.test.ts`.

The marker is for accidental drift only. Next collect geometry bounds and benchmark derivatives.
