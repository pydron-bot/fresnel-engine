# 05 · Ray inspection

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/05-progress.md`.

Captured contact ID, point, normal and footprint independently from live collision state. Both panel tests pass including a rotated beam.

Run `npm test -- tests/panel.test.ts`.

Next draw captured rays in the paused editor.
