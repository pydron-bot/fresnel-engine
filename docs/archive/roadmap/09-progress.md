# 09 · Shared surface presets

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Import and export shared surfaces with generated base color and roughness maps. See `cadf55f` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/studioMaterials.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes external texture catalog and typed shader graph.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/09-progress.md`.

Shared roughness edits and undo passed in Chromium. An independent override and rejection of inconsistent imports are covered by scene history validation.

Run `npm test -- tests/editorState.test.ts && node tools/editor/smoke.mjs`.

Only primitive and prop surfaces are linked. Next add texture references.
