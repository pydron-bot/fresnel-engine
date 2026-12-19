# 13 · Lighting and road adapter

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/13-progress.md`.

Rain drives existing lighting functions. Wetness affects the ground only when requested. All three checks pass including matching samples across 30, 60 and 120 Hz display schedules.

Run `npm test -- tests/roadConditions.test.ts`.

Next connect the lighting sample to a renderer and compare cycle transitions.
