# 09 · Shared surface presets

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/09-progress.md`.

Shared roughness edits and undo passed in Chromium. An independent override and rejection of inconsistent imports are covered by scene history validation.

Run `npm test -- tests/editorState.test.ts && node tools/editor/smoke.mjs`.

Only primitive and prop surfaces are linked. Next add texture references.
