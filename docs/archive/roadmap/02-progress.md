# 02 · CPU trace export

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.50.1 integration

The new `--cycles` option to `npm run test:roadmap -- --cycles` checks desktop renderer resources across six view changes on the high tier. Commit `86a4280` releases unused god-rays textures on both backends. See the [before and after measurements](ENGINE_ROADMAP_PROGRESS.md#resource-lifetime-check).

## 7.49 integration

Report draw counts, memory counters and optional smoothed GPU time alongside bounded CPU samples. See `c212e32` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/editorState.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes measuring overhead and sustained device performance.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/02-progress.md`.

WebGL smoke downloaded traces for update and submission. Ring wrap retained an injected 90 ms stall. The browser records up to 600 frames per scope.

Run `npm test -- tests/editorState.test.ts && node tools/editor/smoke.mjs`.

GPU timing is unavailable. Next measure disabled versus enabled overhead.
