# 14 · Interest and resync

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.49 integration

Acknowledge per-client baselines and recover after missing deltas. See `a9908f2` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/replication.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes real transport, interpolation and latency trials.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/14-progress.md`.

Two clients converge on different cell sets after 16 drops, 12 duplicates and one reliable snapshot each. The seeded test averaged 849.5 source bytes per tick across clients before loss and duplication, peaking at 14 queued packets.

Run `npm test -- tests/interest.test.ts`.

Only static leaf props are culled. Next add acknowledged delta baselines.
