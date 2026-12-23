# 06 · Prop checkpoints

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.50 integration

Commit `5728f83` adds touch controls for hiding and restoring props. The Studio smoke test exercises both buttons at a 390-pixel viewport width, checks that hiding is disabled on pause and compares the exported scene before and after Play.

## 7.49 integration

Save prop visibility to disk and restore in another Play session with revision checks. See `d83ed4c` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/interest.test.ts tests/streaming.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes streaming source data from disk and measuring dense-cell work.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/06-progress.md`.

Versioned JSON persists hidden IDs across reconstruction with caller-supplied revision matching. Nine streaming and interest tests passed.

Run `npm test -- tests/interest.test.ts tests/streaming.test.ts`.

Load before mounting cells. Next add an external cell store. Play edits remain isolated.
