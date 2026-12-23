# 13 · Lighting and road adapter

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.51 integration

Use the [third-person driving comparison](../../roadmap/games.md#compare-phone-rendering) to check the phone-tier pixel budget. The [recorded results](ENGINE_ROADMAP_PROGRESS.md#curbside-third-person-driving) include the drawing-buffer dimensions and readout changes. Check sustained frame pacing on physical hardware before setting a mobile frame-rate target.

## 7.49 integration

Restore seeded weather and apply wetness to Curbside visuals and grip on request. See `488dfc5` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/roadmapGames.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes calibrating local zones against rendered surfaces.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/13-progress.md`.

Rain drives existing lighting functions. Wetness affects the ground only when requested. All three checks pass including matching samples across 30, 60 and 120 Hz display schedules.

Run `npm test -- tests/roadConditions.test.ts`.

Next connect the lighting sample to a renderer and compare cycle transitions.
