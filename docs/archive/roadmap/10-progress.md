# 10 · Authored tile gates

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Check a swept disc against thin obstacles along each gate segment. See `cc0ced0` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/navigationClearance.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes baked polygon meshes, alternate corridors and steering.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/10-progress.md`.

Two tests pass with shared-edge clearance, unloaded tiles and a gate blocked until panel removal.

Run `npm test -- tests/panel.test.ts`.

Routes are tile IDs. Next compute safe waypoints and budget larger searches.
