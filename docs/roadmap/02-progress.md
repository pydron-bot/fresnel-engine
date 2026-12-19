# 02 · CPU trace export

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/02-progress.md`.

WebGL smoke downloaded traces for update and submission. Ring wrap retained an injected 90 ms stall. The browser records up to 600 frames per scope.

Run `npm test -- tests/editorState.test.ts && node tools/editor/smoke.mjs`.

GPU timing is unavailable. Next measure disabled versus enabled overhead.
