# 12 · Wheel slip and baseline

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Compute wheel loads and compare traces at fractional display rates. See `776c216` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/vehiclesWeatherRoadmap.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes full wheel solver integration and handling validation.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/12-progress.md`.

Three checks passed. In the eight-second sedan replay stock final heading was −1.964 rad and wet final heading was −1.382 rad. The standalone wheel model covers reverse, air and symmetric cornering.

Run `npm test -- tests/roadConditions.test.ts`.

Wet replay uses the stock ground adapter. Wheel forces are experimental and still need suspension loads and integration.
