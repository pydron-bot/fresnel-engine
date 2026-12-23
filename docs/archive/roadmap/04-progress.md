# 04 · Project replacement

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Use draggable dividers, keyboard shortcuts, tier switching, mobile panels and a movement pad. See `c212e32` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/roadmapLab.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes large-scene editing, multi-tile terrain and physical device tests.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/04-progress.md`.

New, discard confirmation and export markers passed Chromium WebGL checks including cancelled replacement and undo to a clean state.

Run `node tools/editor/smoke.mjs`.

Export tracks download initiation. Next exercise panel dragging and high pixel density.
