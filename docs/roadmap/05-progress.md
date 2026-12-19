# 05 · Ray inspection

## 7.49 integration

Pause Play and export world outlines and a ray hit at a fixed tick. See `c212e32` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/panel.test.ts`. For the browser workflow see the [acceptance checks](README.md).

Remaining work includes selectable collider filters and visual editing handles.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/05-progress.md`.

Captured contact ID, point, normal and footprint independently from live collision state. Both panel tests pass including a rotated beam.

Run `npm test -- tests/panel.test.ts`.

Next draw captured rays in the paused editor.
