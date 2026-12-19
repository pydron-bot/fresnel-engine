# 11 · Stance lock

## 7.49 integration

Stabilize bend direction and constrain end-effector orientation. See `acb7818` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/motionTargets.test.ts`. For the browser workflow see the [acceptance checks](README.md).

Remaining work includes rig-specific joint limits and asymmetric twist.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/11-progress.md`.

Position pass held a reachable foot within 1e-9 world units through a pole crossing and released on physics ownership. Both locomotion checks passed.

Run `npm test -- tests/locomotion.test.ts`.

No live rig writes. Next evaluate orientation limits and unreachable anchors.
