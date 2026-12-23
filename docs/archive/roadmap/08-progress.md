# 08 · Synchronized locomotion

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Choose authored contact events and exponential speed blending. See `acb7818` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/motionTargets.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes directional blend spaces and layer masks.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/08-progress.md`.

Dedicated Three mixer with shared phase emitted six alternating contacts over two seconds at each of three rates. Both locomotion checks passed.

Run `npm test -- tests/locomotion.test.ts`.

Clips require aligned contact phases. Next add authored markers and transitions.
