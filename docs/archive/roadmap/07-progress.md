# 07 · Panel collision

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Pool visual shards separately from persistent panel damage. See `8c29f1c` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/destructionMilestone.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes arbitrary geometry and authoring support graphs.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/07-progress.md`.

Two panel checks pass. A threshold impact removes the door and unsupported lintel in one tick. The side piece survives checkpoint restore.

Run `npm test -- tests/panel.test.ts`.

The owner must reserve collider IDs for the panel lifetime. Next pool visual debris.
