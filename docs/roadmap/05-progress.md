# 05 · Ray inspection

## 7.50 integration

Commit `5728f83` filters paused outlines and JSON by selection or current ray hit. Run `npm run build:demo` and `xvfb-run -a npm run test:roadmap -- --webgpu` to check that the 15 exported blocks become one selected outline. Run the Studio smoke test to check tick and hit consistency across Step.

## 7.49 integration

Pause Play and export world outlines and a ray hit at a fixed tick. See `c212e32` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/panel.test.ts`. For the browser workflow see the [acceptance checks](README.md).

Remaining work includes visual editing handles and contact displays.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/05-progress.md`.

Captured contact ID, point, normal and footprint independently from live collision state. Both panel tests pass including a rotated beam.

Run `npm test -- tests/panel.test.ts`.

Next draw captured rays in the paused editor.
